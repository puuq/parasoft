const YEAR = '(?:1[5-9]|20|21)\\d{2}[a-z]?';
const PARENTHETICAL_CITATION = new RegExp(`^\\([^()]*\\b${YEAR}\\b[^()]*\\)$`, 'u');
const AUTHOR_CITATION = new RegExp(
  `^\\p{Lu}[\\p{L}\\p{M}’'-]*(?: (?:\\p{Lu}[\\p{L}\\p{M}’'-]*|and|&|et|al\\.|de|van|von)){0,8} \\(${YEAR}\\)$`, 'u'
);
const LEADING_PUNCTUATION = /^[,.;:!?%…\])}。！？]/u;
const SENTENCE_END = /[.!?。！？]["”')\]]*$/;
const CONTINUING_WORD = /^\p{Ll}/u;
const DANGLING_WORD = /\b(?:a|an|the|to|and|or|but|of|for|from|with|as|in|on|by|that|which|can|could|will|would)$/i;
const SPLIT_WORD = /\p{L}[-\u2010\u00ad]$/u;
const NON_TEXT_SPACING = /[\s\u00ad\u200b\ufeff]/g;

function isCitation(text) {
  return PARENTHETICAL_CITATION.test(text) || AUTHOR_CITATION.test(text);
}

function restorePdfExcerpt(text, pdfText) {
  if (!pdfText) return null;
  const selected = text.replace(NON_TEXT_SPACING, '');
  if (selected.length < 24) return null;
  const searchable = pdfText.replace(NON_TEXT_SPACING, '');
  const start = searchable.indexOf(selected);
  if (start < 0 || searchable.indexOf(selected, start + 1) !== -1) return null;
  const end = start + selected.length - 1;
  let position = 0;
  let first;
  for (const match of pdfText.matchAll(/[^\s\u00ad\u200b\ufeff]/g)) {
    if (position === start) first = match.index;
    if (position === end) return pdfText.slice(first, match.index + 1);
    position += 1;
  }
  return null;
}

function reflowPastedText(value, pdfText, { joinWithinParagraph = false } = {}) {
  const text = value.replace(/\r\n?/g, '\n');
  if (!text.includes('\n')) return text;
  const restored = restorePdfExcerpt(text, pdfText);
  if (restored !== null) return restored;

  const lines = text.split(/(\n(?:[ \t]*\n)*)/);
  const protectedLine = line => /^(?: {4,}|\t|\s*(?:[#>|]|[-*+•]\s|\(?\d+[.)]\s))/.test(line) ||
    /\t| {3,}\S|^\s*(?:```|~~~)/.test(line);
  const heading = line => /^\p{Lu}/u.test(line) && line.length < 60 &&
    line.split(/\s+/).length <= 10 && !/[.!?;:,。！？]["”')\]]*$/.test(line) &&
    !DANGLING_WORD.test(line) && !SPLIT_WORD.test(line) && !isCitation(line);

  // Leave fenced code and other preformatted document excerpts alone.
  if (lines.some((line, index) => index % 2 === 0 && /^\s*(?:```|~~~)/.test(line))) return text;
  const proseRows = lines.filter((line, index) =>
    index % 2 === 0 && line.trim().length >= 50 && line.trim().length <= 160 && !protectedLine(line)
  ).map(line => line.trim().length).sort((left, right) => left - right);
  const nearMargin = Math.max(48, (proseRows[Math.floor(proseRows.length * 0.65)] || 70) * 0.8);
  const proseExcerpt = proseRows.length > 0 || lines.some(line => isCitation(line.trim()));
  const linkedFragments = lines.some((line, index) => {
    if (index % 2 !== 0 || !isCitation(line.trim())) return false;
    const following = lines[index + 2]?.trim() || '';
    return LEADING_PUNCTUATION.test(following) || CONTINUING_WORD.test(following);
  });

  let result = lines[0];
  let previousJoined = false;
  for (let index = 1; index < lines.length; index += 2) {
    const gap = lines[index];
    const next = lines[index + 1];
    const previousLine = lines[index - 1];
    const left = previousLine.trim();
    const right = next.trim();
    const endsSentence = SENTENCE_END.test(left);
    const prosePair = left && right && !heading(left) && !heading(right) &&
      !protectedLine(previousLine) && !protectedLine(next);
    const punctuation = LEADING_PUNCTUATION.test(right);
    const newLine = gap === '\n';
    const citation = isCitation(right);
    const citationTail = citation && (!endsSentence || /\bet al\.$/i.test(left));
    const wordBreak = SPLIT_WORD.test(left) && CONTINUING_WORD.test(right);
    const clauseBreak = /[,;]$/.test(left) || DANGLING_WORD.test(left);
    const continuesSentence = !endsSentence && CONTINUING_WORD.test(right);
    const hasMatchingWrap = proseRows.length >= 2 && newLine && !endsSentence &&
      left.length >= nearMargin && right.length >= nearMargin * 0.65;
    const splitFragment = continuesSentence && (isCitation(left) || left.length >= nearMargin ||
      (proseExcerpt && newLine) || (linkedFragments && previousJoined));
    const clearParagraph = endsSentence && AUTHOR_CITATION.test(right);
    const wrappedSentenceEnd = newLine && linkedFragments && previousJoined && endsSentence &&
      !clearParagraph && left.length >= nearMargin && right.length >= nearMargin * 0.65;
    const wrap = prosePair && (wordBreak || splitFragment || hasMatchingWrap ||
      ((newLine || linkedFragments) && (punctuation || citationTail || (!endsSentence && clauseBreak))) ||
      wrappedSentenceEnd || (joinWithinParagraph && newLine && !clearParagraph));
    if (wrap) {
      result = result.trimEnd();
      if (result.endsWith('\u00ad')) result = result.slice(0, -1) + next.trimStart();
      else if (punctuation) result += next.trimStart();
      else if (/\p{L}[-\u2010]$/u.test(result) && /^\p{Ll}/u.test(right)) result += next.trimStart();
      else result += ' ' + next.trimStart();
    } else {
      const paragraph = linkedFragments && gap === '\n' && prosePair && endsSentence &&
        /^\p{Lu}/u.test(right) && (AUTHOR_CITATION.test(right) || (previousJoined && left.length < nearMargin));
      result += (paragraph ? '\n\n' : gap) + next;
    }
    previousJoined = Boolean(wrap);
  }
  return result;
}

if (typeof module !== 'undefined') module.exports = { reflowPastedText };
