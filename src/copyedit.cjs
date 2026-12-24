const { splitText } = require('./rewrite.cjs');
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const CONSEQUENTIAL = /\b(?:because|due to|as a result|everyone|everybody|no one|nobody|before|afterwards|earlier)\b/i;
const SPELLINGS = [
  ['analyse', 'analyze'], ['learnt', 'learned'], ['practise', 'practice'],
  ['organisation', 'organization'], ['behaviour', 'behavior'],
  ['colour', 'color'], ['favour', 'favor'], ['centre', 'center']
];

function isStructuralLine(line, documentHasMultipleLines) {
  if (!line.trim() || /^(?: {4}|\t)/.test(line)) return true;
  const trimmed = line.trim();
  if (/^(?:#{1,6}\s|[-*+•]\s|\d+[.)]\s|>|\|)/.test(trimmed)) return true;
  return documentHasMultipleLines && trimmed.length <= 85 && trimmed.split(/\s+/).length <= 12 &&
    !/[.!?。！？]["”')\]]*$/.test(trimmed);
}

function documentParts(source) {
  const parts = [];
  const hasMultipleLines = /[\r\n]/.test(source.trim());
  let prose = '';
  let fence = '';
  function flush() {
    if (!prose) return;
    const [leading, body, trailing] = prose.match(/^(\s*)([\s\S]*?)(\s*)$/).slice(1);
    if (leading) parts.push({ text: leading });
    if (body) parts.push({ text: body, prose: true });
    if (trailing) parts.push({ text: trailing });
    prose = '';
  }

  for (const line of source.match(/[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$/g) || []) {
    const marker = line.trim().match(/^(?:```+|~~~+)/)?.[0];
    if (marker || fence || isStructuralLine(line, hasMultipleLines)) {
      flush();
      parts.push({ text: line });
      if (fence && marker?.startsWith(fence)) fence = '';
      else if (!fence && marker) fence = marker;
    } else {
      prose += line;
      // A full-width soft wrap can contain several sentences. Keep short wrapped
      // lines together while separating complete paragraphs pasted on single lines.
      if (line.trim().length >= 140 && /[.!?。！？]["”')\]]*\s*$/.test(line)) flush();
    }
  }
  flush();
  return parts;
}

function literalSpans(text) {
  return text.match(/\b\p{Lu}[\p{L}\p{M}’'-]+(?: (?:and|&) \p{Lu}[\p{L}\p{M}’'-]+| et al\.)? \((?:1[5-9]|20|21)\d{2}[a-z]?\)|\([^()\r\n]*\b(?:1[5-9]|20|21)\d{2}[a-z]?\b[^()\r\n]*\)|“[^”\r\n]+”|"[^"\r\n]+"|https?:\/\/[^\s]+/gu) || [];
}

function numbers(text) {
  return (text.match(/[−+-]?\d+(?:,\d{3})*(?:\.\d+)?%?/g) || [])
    .map(number => number.replaceAll(',', '').replace('−', '-')).sort();
}

function namedTerms(text) {
  const terms = new Set();
  const sentences = sentenceSegmenter.segment(text);
  const titleWords = /\b\p{Lu}[\p{L}\p{M}]*(?:[ \t]+\p{Lu}[\p{L}\p{M}]*)*\b/gu;
  for (const { segment } of sentences) {
    for (const match of segment.matchAll(titleWords)) {
      const words = match[0].split(/[ \t]+/);
      if (match.index === segment.search(/\p{L}/u) && !/^\p{Lu}{2,}$/u.test(words[0])) words.shift();
      if (words.length && words[0] !== 'I') terms.add(words.join(' '));
    }
  }
  return [...terms];
}

function sentenceGroups(text) {
  const spans = [];
  for (const { segment, index } of sentenceSegmenter.segment(text)) {
    if (!literalSpans(segment).length && !CONSEQUENTIAL.test(segment)) continue;
    const previous = spans.at(-1);
    if (previous?.end === index) previous.end += segment.length;
    else spans.push({ start: index, end: index + segment.length });
  }
  const groups = [];
  let start = 0;
  for (const span of spans) {
    if (span.start > start) groups.push({ text: text.slice(start, span.start), editable: true });
    groups.push({ text: text.slice(span.start, span.end) });
    start = span.end;
  }
  if (start < text.length) groups.push({ text: text.slice(start), editable: true });
  return groups;
}

function preserveSpelling(original, edited) {
  for (const [first, second] of SPELLINGS) {
    const firstWord = new RegExp(`\\b${first}\\b`, 'gi');
    const secondWord = new RegExp(`\\b${second}\\b`, 'gi');
    const hasFirst = firstWord.test(original);
    const hasSecond = secondWord.test(original);
    if (hasFirst === hasSecond) continue;
    const matcher = hasFirst ? secondWord : firstWord;
    const spelling = hasFirst ? first : second;
    edited = edited.replace(matcher, match => /^[A-Z]/.test(match)
      ? spelling[0].toUpperCase() + spelling.slice(1) : spelling);
  }
  return edited;
}

function containsTerm(text, term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{M}])${escaped}(?![\\p{L}\\p{M}])`, 'u').test(text);
}

function protectsContent(original, edited, names) {
  if (!edited || /[\r\n]/.test(edited) || /^\s*(?:#|\*\*|>)/.test(edited)) return false;
  if (JSON.stringify(numbers(original)) !== JSON.stringify(numbers(edited))) return false;
  if (JSON.stringify(literalSpans(original)) !== JSON.stringify(literalSpans(edited))) return false;
  return names.every(name => containsTerm(edited, name));
}

const REVIEW_LABELS = {
  scope: 'Check who or what the statement applies to.',
  timing: 'Check the order or timing of events.',
  roles: 'Check who did or said what.',
  meaning: 'Check whether a claim, qualification, or detail changed.'
};

async function copyedit(source, engine, signal, progress) {
  const parts = documentParts(source);
  const total = parts.filter(part => part.prose).length;
  const notes = [];
  let paragraph = 0;
  let output = '';

  for (const part of parts) {
    signal.throwIfAborted();
    if (!part.prose) {
      output += part.text;
      continue;
    }
    paragraph += 1;
    progress({ stage: 'rewrite', current: paragraph, total });
    let edited = '';
    let rejected = false;
    const paragraphNames = namedTerms(part.text);
    for (const group of sentenceGroups(part.text)) {
      if (!group.editable || !group.text.trim()) {
        edited += group.text;
        continue;
      }
      const [leading, body, trailing] = group.text.match(/^(\s*)([\s\S]*?)(\s*)$/).slice(1);
      edited += leading;
      for (const chunk of splitText(body, 1600)) {
        const names = paragraphNames.filter(name => containsTerm(chunk.text, name));
        const suggestion = await engine.rewrite(chunk.text, names, signal);
        const candidate = preserveSpelling(chunk.text, suggestion);
        const accepted = protectsContent(chunk.text, candidate, names);
        if (!accepted) rejected = true;
        edited += (accepted ? candidate : chunk.text) + chunk.gap.replace(/\s+/g, ' ');
      }
      edited += trailing;
    }
    if (JSON.stringify(literalSpans(part.text)) !== JSON.stringify(literalSpans(edited))) {
      edited = part.text;
      rejected = true;
    }
    let warning = rejected ? 'Original wording kept where a rewrite changed a name, citation, quote, number, or paragraph boundary.' : '';
    if (edited !== part.text) {
      const finding = await engine.review(part.text.slice(0, 2400), edited.slice(0, 2400), signal);
      const review = REVIEW_LABELS[finding];
      if (review) warning = warning ? `${warning} ${review}` : review;
    }
    if (warning) notes.push({ paragraph, detail: warning });
    output += edited;
    progress({ stage: 'preview', text: output });
  }
  return { text: output, notes };
}

module.exports = { copyedit, documentParts, literalSpans };
