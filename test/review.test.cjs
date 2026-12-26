const assert = require('node:assert/strict');
const { test } = require('node:test');
const { reviewChanges } = require('../src/review.cjs');

test('highlights edited words and reconstructs both drafts with their exact spacing', () => {
  const original = 'Introduction\nThe team recorded two readings.\n';
  const result = 'Introduction\nThe group recorded 2 readings.\n';
  const { changes } = reviewChanges(original, result);
  assert.equal(changes.filter(part => !part.added).map(part => part.value).join(''), original);
  assert.equal(changes.filter(part => !part.removed).map(part => part.value).join(''), result);
  assert.ok(changes.some(part => part.removed && part.value.includes('team')));
  assert.ok(changes.some(part => part.added && part.value.includes('group')));
});

test('flags missing citation occurrences and changed numbers without counting citation years twice', () => {
  const original = 'Rao et al. (2024) found 230 cases [1–3]. Another report found 230 cases (Lee, 2023).';
  const result = 'Rao et al. (2025) found 231 cases. Another report found 230 cases (Lee, 2023).';
  const review = reviewChanges(original, result);
  assert.deepEqual(review.missingCitations, ['Rao et al. (2024)', '[1–3]']);
  assert.deepEqual(review.removedNumbers, ['230']);
  assert.deepEqual(review.addedNumbers, ['231']);
  assert.deepEqual(reviewChanges('The work is cited [1]. Again [1].', 'It is cited [1].').missingCitations, ['[1]']);
});

test('accepts reordered values, grouping separators, and intact citations', () => {
  const review = reviewChanges('The counts were 1,000 and 0.05%. See (Lee, 2024).',
    'See (Lee, 2024). The counts were 0.05% and 1000.');
  assert.deepEqual([review.missingCitations, review.removedNumbers, review.addedNumbers], [[], [], []]);
  assert.equal(reviewChanges('No edits.', 'No edits.').changes.some(part => part.added || part.removed), false);
});
