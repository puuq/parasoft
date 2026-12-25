const { documentParts, literalSpans } = require('./copyedit.cjs');
const { reflowPastedText } = require('./ui/paste-text.js');

const PROTECTED = /“[^“”]*”|‘(?:[^‘’]|(?<=\p{L})’(?=\p{L}))*’(?!\p{L})|"[^"]*"|(?<![\p{L}\p{M}\p{N}])'(?:[^'\r\n]|(?<=\p{L})'(?=\p{L}))+'(?!\p{L})|(?<!`)`+[^`\r\n]+`+|\([^()]*\)|\[[^\[\]]*\]|https?:\/\/\S+/gu;
const SIMPLIFICATIONS = [
  [/\bin order to\b/gi, 'to'],
  [/\bprior to\b/gi, 'before'],
  [/\bsubsequent to\b/gi, 'after'],
  [/\bdespite the fact that\b/gi, 'although'],
  [/\bin the event that\b/gi, 'if'],
  [/\bon a regular basis\b/gi, 'regularly'],
  [/\bon a daily basis\b/gi, 'daily']
];
const REPEATED_WORD = /(?<![\p{L}\p{M}\p{N}'’-])(the|an|of|for|with)(?: +\1)+(?![\p{L}\p{M}\p{N}'’-])/giu;
const FIRST_PERSON_CONTRACTION = /\bI(?:['’](?:m|ll|ve|d)\b| (?:don|can|won)['’]t\b)/;
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

function protectedText(text) {
  return JSON.stringify([literalSpans(text), text.match(PROTECTED) || []]);
}

function repairWraps(source) {
  if (/^[ \t]*(?:```|~~~)/m.test(source)) return source;
  // Run the existing wrap heuristic within blocks, keeping blank lines exact.
  return source.split(/((?:\r?\n|\r(?!\n))(?:[ \t]*(?:\r?\n|\r(?!\n)))+)/)
    .map((block, index) => {
      if (index % 2) return block;
      const lineEnding = block.match(/\r\n|\r|\n/)?.[0] || '\n';
      const reflowed = reflowPastedText(block).replaceAll('\n', lineEnding);
      return protectedText(reflowed) === protectedText(block) ? reflowed : block;
    }).join('');
}

function polishProse(text, apostrophe) {
  const originalLiterals = protectedText(text);
  let result = '';
  let start = 0;

  for (const match of text.matchAll(PROTECTED)) {
    result += cleanFragment(text.slice(start, match.index), apostrophe) + match[0];
    start = match.index + match[0].length;
  }
  result += cleanFragment(text.slice(start), apostrophe);
  return protectedText(result) === originalLiterals ? result : text;
}

function cleanFragment(text, apostrophe) {
  return text.split(/(\r\n|\r|\n)/).map(line => {
    // Spacing can encode columns in pasted text.
    if (line.includes('\t') || (line.match(/(?<=\S) {3,}(?=\S)/g) || []).length > 1) return line;
    let edited = line.replace(/(?<=\S) {2,}(?=\S)/g, ' ')
      .replace(/(\p{L}) +([,.;!?])(?=\s|$)/gu, '$1$2')
      .replace(REPEATED_WORD, '$1');
    for (const [pattern, replacement] of SIMPLIFICATIONS) {
      edited = edited.replace(pattern, match => {
        if (match === match.toUpperCase()) return match;
        return /^[A-Z]/.test(match) ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
      });
    }
    return apostrophe ? edited.replace(/\bI will\b/g, 'I' + apostrophe + 'll') : edited;
  }).join('');
}

function repeatedOpening(text) {
  const counts = new Map();
  for (const { segment } of sentenceSegmenter.segment(text)) {
    const opening = segment.trim().match(/^[\p{L}\p{M}'’]+ +[\p{L}\p{M}'’]+\b/u)?.[0].toLowerCase();
    if (opening) counts.set(opening, (counts.get(opening) || 0) + 1);
  }
  return [...counts].find(([, count]) => count >= 3)?.[0];
}

function polishText(source) {
  const parts = documentParts(repairWraps(source));
  const voice = parts.find(part => part.prose && FIRST_PERSON_CONTRACTION.test(part.text.replace(PROTECTED, '')));
  const contraction = voice?.text.replace(PROTECTED, '').match(FIRST_PERSON_CONTRACTION)?.[0];
  const apostrophe = contraction?.includes('’') ? '’' : contraction && "'";
  const notes = [];
  let paragraph = 0;
  const text = parts.map(part => {
    if (!part.prose) return part.text;
    paragraph += 1;
    const edited = polishProse(part.text, apostrophe);
    const opening = repeatedOpening(edited);
    if (opening) notes.push({ paragraph, detail: 'Several sentences begin with “' + opening + '.”' });
    return edited;
  }).join('');
  if (protectedText(text) !== protectedText(source)) return { text: source, notes: [], changed: false };
  return { text, notes, changed: text !== source };
}

module.exports = { polishText };
