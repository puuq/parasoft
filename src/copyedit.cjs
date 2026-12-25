const { splitText } = require('./rewrite.cjs');
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const CONSEQUENTIAL = /\b(?:because|due to|as a result|everyone|everybody|no one|nobody|before|afterwards|earlier)\b/i;
const MEANING_CUES = /\b(?:not very|not necessarily|can(?:not|['’]t)?|could(?:n['’]t)?|may|might|always|never|sometimes|finally|eventually|initially|already|alone|only|directly|becomes?)\b/g;
const FIRST_PERSON = /\b(?:i|me|my|mine|we|us|our|ours)\b/i;
const ROLE_RELATION = /\b(?:my|your|his|her|their|our) (?:coach|leader|manager|supervisor|teacher|colleague|employee|player|patient)s?\b/gi;
const THEORY_TERM = /\b(?=(\p{L}[\p{L}-]{2,} (?:intelligence|leadership|safety|theor(?:y|ies)|hypothesis|principle))\b)/giu;
const GENERIC_DESCRIPTOR = /^(?:all|any|different|each|good|his|its|new|other|our|own|same|some|the|their|this|those|various|your) /i;
const LITERAL_SPAN = /\b\p{Lu}[\p{L}\p{M}’'-]+(?: (?:and|&) \p{Lu}[\p{L}\p{M}’'-]+| et al\.)? \((?:1[5-9]|20|21)\d{2}[a-z]?\)|\([^()\r\n]*\b(?:1[5-9]|20|21)\d{2}[a-z]?\b[^()\r\n]*\)|“[^”\r\n]+”|"[^"\r\n]+"|https?:\/\/[^\s]+/gu;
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
  return text.match(LITERAL_SPAN) || [];
}

function theoryTerms(text) {
  const terms = [...text.matchAll(THEORY_TERM)].map(match => match[1].toLowerCase());
  return [...new Set(terms.filter(term => !GENERIC_DESCRIPTOR.test(term)))];
}

function numbers(text) {
  return (text.match(/[−+-]?\d+(?:,\d{3})*(?:\.\d+)?%?/g) || [])
    .map(number => number.replaceAll(',', '').replace('−', '-')).sort();
}

function meaningCues(text) {
  const normalized = text.toLowerCase().replaceAll('’', "'").replace(/n't (?=(?:very|necessarily)\b)/g, ' not ');
  return (normalized.match(MEANING_CUES) || []).map(cue => {
    if (cue === 'could' || cue === 'may' || cue === 'might') return 'possibly';
    if (cue === 'cannot' || cue === "can't") return 'cannot';
    return cue;
  }).sort().join('|');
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

function sentenceRows(text) {
  const literals = [...text.matchAll(LITERAL_SPAN)];
  const segments = [];
  for (const { segment, index } of sentenceSegmenter.segment(text)) {
    if (literals.some(literal => literal.index < index && index < literal.index + literal[0].length)) {
      segments[segments.length - 1] += segment;
    } else {
      segments.push(segment);
    }
  }
  return segments.map((segment, index) => {
    const text = segment.trimEnd();
    return {
      key: 's' + (index + 1),
      text,
      gap: segment.slice(text.length),
      locked: CONSEQUENTIAL.test(text)
    };
  });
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

function containsTerm(text, term, flags = 'u') {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{M}])${escaped}(?![\\p{L}\\p{M}])`, flags).test(text);
}

function protectsContent(original, edited, names) {
  if (!edited || /[\r\n]/.test(edited) || /^\s*(?:#|\*\*|>|[-*+•]\s|\d+[.)]\s)/.test(edited)) return false;
  if (JSON.stringify(numbers(original)) !== JSON.stringify(numbers(edited))) return false;
  if (JSON.stringify(literalSpans(original)) !== JSON.stringify(literalSpans(edited))) return false;
  if (meaningCues(original) !== meaningCues(edited)) return false;
  if (FIRST_PERSON.test(original) !== FIRST_PERSON.test(edited) || CONSEQUENTIAL.test(edited)) return false;
  if (/^by \p{L}+ing\b/iu.test(edited) && !/^by \p{L}+ing\b/iu.test(original)) return false;
  return names.every(name => containsTerm(edited, name)) &&
    (original.match(ROLE_RELATION) || []).every(role => containsTerm(edited, role, 'iu')) &&
    theoryTerms(original).every(term => containsTerm(edited, term, 'iu'));
}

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
    let reviewed = false;
    const paragraphNames = namedTerms(part.text);
    for (const chunk of splitText(part.text, 1600)) {
      const rows = sentenceRows(chunk.text);
      const editable = Object.fromEntries(rows.filter(row => !row.locked).map(row => [row.key, row.text]));
      if (!Object.keys(editable).length) {
        edited += chunk.text + chunk.gap;
        continue;
      }
      const suggestions = await engine.rewrite(chunk.text, editable, theoryTerms(chunk.text), signal);
      const pairs = {};
      for (const { key, text, locked } of rows) {
        if (locked) continue;
        const suggestion = preserveSpelling(text, suggestions[key]?.trim() || text);
        if (suggestion === text) continue;
        const names = paragraphNames.filter(name => containsTerm(text, name));
        if (protectsContent(text, suggestion, names)) {
          pairs[key] = { original: text, revision: suggestion };
        } else {
          rejected = true;
        }
      }
      const issues = Object.keys(pairs).length ? await engine.review(chunk.text, pairs, signal) : {};
      for (const { key, text, gap } of rows) {
        const accepted = pairs[key] && issues[key] === '';
        if (pairs[key] && !accepted) reviewed = true;
        edited += (accepted ? pairs[key].revision : text) + gap;
      }
      edited += chunk.gap;
    }
    if (JSON.stringify(literalSpans(part.text)) !== JSON.stringify(literalSpans(edited))) {
      edited = part.text;
      rejected = true;
    }
    if (rejected || reviewed) {
      notes.push({ paragraph, detail: 'Original wording kept where a rewrite could change a claim or a protected detail.' });
    }
    output += edited;
    progress({ stage: 'preview', text: output });
  }
  return { text: output, notes };
}

module.exports = { copyedit, documentParts, literalSpans };
