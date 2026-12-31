const { splitText } = require('./rewrite.cjs');
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
const CONSEQUENTIAL = /\b(?:because|due to|as a result|everyone|everybody|no one|nobody|before|afterwards?|earlier)\b/gi;
const LEADING_TIME_CLAUSE = /^(?:before|after)\b[^,;.!?]*,(?:[ \t]+\p{L}[\p{L}\p{M}’'-]*){0,2}/iu;
const CAUSE_OR_SCOPE = /\b(?:(?:not )?because|due to|everyone|everybody|no one|nobody)\b[^,;.!?]*/gi;
const MEANING_CUES = /\b(?:not very|not necessarily|can(?:not|['’]t)?|could(?:n['’]t)?|may|might|always|never|sometimes|finally|eventually|initially|already|alone|only|directly|becomes?|heav(?:y|ily)|extremely|severe(?:ly)?|completely)\b/g;
const FIRST_PERSON = /\b(?:i|me|my|mine|we|us|our|ours)\b/i;
const ROLE_RELATION = /\b(?:my|your|his|her|their|our) (?:coach|leader|manager|supervisor|teacher|colleague|employee|player|patient)s?\b/gi;
const THEORY_TERM = /\b(?=(\p{L}[\p{L}-]{2,} (?:intelligence|leadership|safety|theor(?:y|ies)|hypothesis|principle))\b)/giu;
const GENERIC_DESCRIPTOR = /^(?:all|any|different|each|good|his|its|new|other|our|own|same|some|the|their|this|those|various|your) /i;
const LITERAL_SPAN = /\b\p{Lu}[\p{L}\p{M}’'-]+(?: (?:and|&) \p{Lu}[\p{L}\p{M}’'-]+| et al\.)? \((?:1[5-9]|20|21)\d{2}[a-z]?\)|\([^()\r\n]*\b(?:1[5-9]|20|21)\d{2}[a-z]?\b[^()\r\n]*\)|\[\d+(?:[ \t]*[,;–-][ \t]*\d+)*\]|“[^”\r\n]+”|"[^"\r\n]+"|https?:\/\/[^\s]+/gu;
const SHORT_LEAD = /^.{1,55}?\b(can|could|may|might|should|must|will) (?:also )?(\p{L}+)\.$/iu;
const COMMON_WORDS = new Set('about also and are been but can could did does from had has have how into its may might must our should than that the their them then these they this those through was were what when where which who will with would you your'.split(' '));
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

function meaningCues(text, merge) {
  const normalized = text.toLowerCase().replaceAll('’', "'").replace(/n't (?=(?:very|necessarily)\b)/g, ' not ');
  const cues = (normalized.match(MEANING_CUES) || []).map(cue => {
    if (cue === 'could' || cue === 'may' || cue === 'might') return 'possibly';
    if (cue === 'cannot' || cue === "can't") return 'cannot';
    return cue;
  });
  const expanded = normalized.replace(/\bcannot\b|n't\b/g, ' not');
  cues.push(...(expanded.match(/\b(?:no|not|without|neither|nor)\b/g) || []));
  // A decision or plan to do something is not evidence it happened.
  for (const match of expanded.matchAll(/\b(decid(?:e[sd]?|ing)|decisions?|plan(?:s|ned|ning)?|intend(?:s|ed|ing)?|intentions?) to\b/g)) {
    cues.push(/^dec/.test(match[1]) ? 'decision' : /^plan/.test(match[1]) ? 'plan' : 'intent');
  }
  if (merge && /\balso\b|\b(?:too|as well)(?=\s*(?:[.!?]|$))/.test(expanded)) cues.push('also');
  return (merge ? [...new Set(cues)] : cues).sort().join('|');
}

function relationshipCues(text) {
  return (text.match(CONSEQUENTIAL) || []).map(cue => {
    cue = cue.toLowerCase();
    return cue === 'afterwards' ? 'afterward' : cue;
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
      sensitive: Boolean(relationshipCues(text))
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

function protectedPhrases(text) {
  return [
    ...(text.match(ROLE_RELATION) || []),
    ...theoryTerms(text),
    ...(text.match(CAUSE_OR_SCOPE) || []).map(phrase => phrase.trimEnd())
  ];
}

function protectsContent(original, edited, names, phrases, merge) {
  if (!edited || /[\r\n]/.test(edited) || /^\s*(?:#|\*\*|>|[-*+•]\s|\d+[.)]\s)/.test(edited)) return false;
  if (JSON.stringify(numbers(original)) !== JSON.stringify(numbers(edited))) return false;
  if (JSON.stringify(literalSpans(original)) !== JSON.stringify(literalSpans(edited))) return false;
  if (meaningCues(original, merge) !== meaningCues(edited, merge)) return false;
  if (FIRST_PERSON.test(original) !== FIRST_PERSON.test(edited)) return false;
  if (relationshipCues(original) !== relationshipCues(edited)) return false;
  const timing = original.match(LEADING_TIME_CLAUSE)?.[0];
  if (timing && edited.match(LEADING_TIME_CLAUSE)?.[0].toLowerCase() !== timing.toLowerCase()) return false;
  if ((edited.match(/—/g) || []).length > (original.match(/—/g) || []).length) return false;
  if (/^by \p{L}+ing\b/iu.test(edited) && !/^by \p{L}+ing\b/iu.test(original)) return false;
  return names.every(name => containsTerm(edited, name)) && phrases.every(phrase => containsTerm(edited, phrase, 'iu'));
}

async function checkSuggestions(engine, paragraph, rows, suggestions, signal, { merge = false } = {}) {
  const pairs = {};
  for (const { key, text, names, phrases } of rows) {
    if (typeof suggestions?.[key] !== 'string') continue;
    const revision = preserveSpelling(text, suggestions[key].trim());
    if (revision === text || (merge && sentenceRows(revision).length !== 1)) continue;
    if (protectsContent(text, revision, names, phrases, merge)) pairs[key] = { original: text, revision };
  }
  if (!Object.keys(pairs).length) return {};
  const findings = await engine.review(paragraph, pairs, signal);
  return Object.fromEntries(Object.entries(pairs).flatMap(([key, pair]) => findings?.[key] === ''
    ? [[key, pair.revision]] : []));
}

function opening(text) {
  return text.match(/^\p{L}+\s+\p{L}+/u)?.[0].toLowerCase();
}

function styleFocus(text, previous) {
  if (/^(?:it is (?:important|essential|worth) (?:to note|noting) that |moreover,|furthermore,|additionally,)/i.test(text)) {
    return 'Start with the point. Keep any meaningful link to the previous sentence.';
  }
  if (previous && opening(text) && opening(text) === opening(previous)) {
    return 'Try a different opening from the previous sentence.';
  }
  return '';
}

function contentWords(text) {
  const words = text.replace(LITERAL_SPAN, ' ').toLowerCase().match(/\p{L}{3,}/gu) || [];
  return new Set(words.filter(word => !COMMON_WORDS.has(word)));
}

function suggestsRepetition(left, right) {
  if (left === right) return true;
  const lead = left.match(SHORT_LEAD);
  if (lead && new RegExp('\\b' + lead[1] + ' (?:also )?' + lead[2] + '\\b', 'iu').test(right)) return true;
  const first = contentWords(left);
  const second = contentWords(right);
  const shared = [...first].filter(word => second.has(word)).length;
  return shared >= 2 && shared >= Math.min(first.size, second.size) * 0.75;
}

async function mergeRepeatedIdeas(engine, paragraph, rows, accepted, signal, progress) {
  const candidates = [];
  for (let index = 0; index + 1 < rows.length; index += 1) {
    const left = rows[index];
    const right = rows[index + 1];
    if (/[\r\n]/.test(left.gap)) continue;
    const first = accepted[left.key] ?? left.text;
    const second = accepted[right.key] ?? right.text;
    if (!suggestsRepetition(left.text, right.text) && !suggestsRepetition(first, second)) continue;
    candidates.push({
      key: left.key,
      text: left.text + left.gap + right.text,
      current: first + left.gap + second,
      names: [...left.names, ...right.names],
      phrases: [...left.phrases, ...right.phrases]
    });
  }
  if (!candidates.length) return {};
  progress();
  const input = Object.fromEntries(candidates.map(({ key, text, current, names, phrases }) => [key, {
    original: text,
    current,
    keep: [...new Set([...literalSpans(text), ...names, ...phrases])]
  }]));
  try {
    const proposals = await engine.mergeRepeats(paragraph, input, signal);
    return await checkSuggestions(engine, paragraph, candidates, proposals, signal, { merge: true });
  } catch {
    // Leave the existing edits usable if the optional merge pass fails.
    signal.throwIfAborted();
    return {};
  }
}

async function copyedit(source, engine, signal, progress, select) {
  const parts = documentParts(source);
  const total = parts.filter(part => part.prose).length;
  const notes = [];
  let paragraph = 0;
  let output = '';
  let sections = 0;
  let failed = 0;
  let failure;

  for (const part of parts) {
    signal.throwIfAborted();
    if (!part.prose) {
      output += part.text;
      continue;
    }
    paragraph += 1;
    progress({ stage: 'rewrite', current: paragraph, total });
    let edited = '';
    let kept = 0;
    const paragraphNames = namedTerms(part.text);
    for (const chunk of splitText(part.text, 1600)) {
      const rows = sentenceRows(chunk.text).map(row => ({
        ...row,
        names: paragraphNames.filter(name => containsTerm(row.text, name)),
        phrases: protectedPhrases(row.text)
      }));
      const first = rows.filter(row => !row.sensitive);
      const editable = Object.fromEntries(first.map(row => [row.key, row.text]));
      const terms = theoryTerms(chunk.text);
      sections += 1;
      let accepted;
      try {
        const suggestions = first.length ? await engine.rewrite(chunk.text, editable, terms, signal) : {};
        accepted = await checkSuggestions(engine, chunk.text, first, suggestions, signal);
      } catch (error) {
        // Keep this section as written so one bad answer cannot discard the document.
        signal.throwIfAborted();
        failure ??= error;
        failed += 1;
        kept += rows.length;
        edited += chunk.text + chunk.gap;
        continue;
      }
      // Give a safe but still formulaic edit one more chance. Keep it as a
      // fallback if the second pass changes meaning or misses the same issue.
      const pending = rows.filter((row, index) => {
        const previous = rows[index - 1];
        row.previous = previous && (accepted[previous.key] ?? previous.text);
        row.focus = styleFocus(accepted[row.key] ?? row.text, row.previous);
        return row.focus || !Object.hasOwn(accepted, row.key);
      });
      if (pending.length) {
        progress({ stage: 'retry', current: paragraph, total });
        const retry = Object.fromEntries(pending.map(({ key, text, names, phrases, focus }) => [key, {
          text,
          ...(focus && { focus }),
          keep: [...new Set([...literalSpans(text), ...names, ...phrases, ...(text.match(LEADING_TIME_CLAUSE) || [])])]
        }]));
        try {
          const alternatives = await engine.retry(chunk.text, retry, signal);
          const checked = await checkSuggestions(engine, chunk.text, pending, alternatives, signal);
          for (const { key, previous } of pending) {
            if (checked[key] && (!accepted[key] || !styleFocus(checked[key], previous))) accepted[key] = checked[key];
          }
        } catch {
          // A failed optional pass still leaves the validated edits available.
          signal.throwIfAborted();
        }
      }
      const merged = await mergeRepeatedIdeas(engine, chunk.text, rows, accepted, signal,
        () => progress({ stage: 'merge', current: paragraph, total }));
      for (let index = 0; index < rows.length; index += 1) {
        const { key, text, gap } = rows[index];
        if (Object.hasOwn(merged, key)) {
          index += 1;
          edited += merged[key] + rows[index].gap;
          continue;
        }
        if (!Object.hasOwn(accepted, key)) kept += 1;
        edited += (accepted[key] ?? text) + gap;
      }
      edited += chunk.gap;
    }
    if (JSON.stringify(literalSpans(part.text)) !== JSON.stringify(literalSpans(edited))) {
      edited = part.text;
      kept = sentenceRows(part.text).length;
    }
    if (select) {
      progress({ stage: 'compare', current: paragraph, total });
      const choice = await select(part.text, edited);
      edited = choice.text;
      notes.push({ paragraph, detail: choice.detail });
    } else if (kept) {
      const label = kept === 1 ? 'sentence' : 'sentences';
      notes.push({ paragraph, detail: 'Original wording kept in ' + kept + ' ' + label + ' after the editing checks.' });
    }
    output += edited;
    progress({ stage: 'preview', text: output });
  }
  if (failed && failed === sections) throw failure;
  return { text: output, notes, failed };
}

module.exports = { copyedit, documentParts, literalSpans, sentenceRows, protectsContent, namedTerms, protectedPhrases };
