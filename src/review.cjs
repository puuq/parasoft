const { diffWordsWithSpace } = require('diff');

const CITATION_CANDIDATE = /\b\p{Lu}[\p{L}\p{M}’'-]*(?: (?:and |& )?\p{Lu}[\p{L}\p{M}’'-]*| et al\.){0,8} \((?:1[5-9]|20|21)\d{2}[a-z]?(?:,[^()\r\n]*)?\)|\([^()\r\n]*\)|\[\d+(?:[ \t]*[,;–-][ \t]*\d+)*\]/gu;
const NUMBER = /(?<![\p{L}\p{N}])[−+-]?(?:\d{1,3}(?:[,\u00a0\u202f]\d{3})+|\d+)(?:\.\d+)?%?/gu;

function difference(before, after) {
  const counts = new Map();
  for (const value of after) counts.set(value, (counts.get(value) || 0) + 1);
  const absent = [];
  for (const value of before) {
    const count = counts.get(value) || 0;
    if (count) counts.set(value, count - 1);
    else absent.push(value);
  }
  return absent;
}

function isCitation(value) {
  return !value.startsWith('(') || (/\p{L}/u.test(value) && /\b(?:1[5-9]|20|21)\d{2}[a-z]?\b/i.test(value));
}

function citations(text) {
  return (text.match(CITATION_CANDIDATE) || []).filter(isCitation).map(value => value.replace(/\s+/g, ' '));
}

function numericValues(text) {
  return (text.replace(CITATION_CANDIDATE, value => isCitation(value) ? ' ' : value).match(NUMBER) || [])
    .map(value => value.replace(/[,\u00a0\u202f]/g, '').replace('−', '-'));
}

function reviewChanges(original, result) {
  const before = numericValues(original);
  const after = numericValues(result);
  const changes = diffWordsWithSpace(original, result, { timeout: 250 });
  return {
    changes: changes ?? [{ value: original, removed: true }, { value: result, added: true }],
    detailed: Boolean(changes),
    missingCitations: difference(citations(original), citations(result)),
    removedNumbers: difference(before, after),
    addedNumbers: difference(after, before)
  };
}

module.exports = { reviewChanges };
