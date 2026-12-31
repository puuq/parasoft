const { test } = require('node:test');
const assert = require('node:assert/strict');
const { refinements } = require('../src/refine.cjs');
const { compare } = require('../src/compare.cjs');

test('the final pass rejects even a small increase in the unrounded second score', async () => {
  const text = 'You may be asked for proof of ownership.';
  const candidate = 'You might be asked for proof of ownership.';
  const run = value => compare(text, text, async texts =>
    texts.map(t => t === candidate ? [12, value] : [54, 0.04501]));
  assert.equal((await run(0.04502)).text, text);
  assert.equal((await run(null)).text, text);
  // With the same source and initial draft the existing stricter gate applies.
  assert.equal((await run(0.045)).text, candidate);
});

test('does not revisit a paragraph below target', async () => {
  const text = 'You may be asked for proof of ownership.';
  const result = await compare(text,text,async texts => texts.map(t=>t===text?[19.9,2]:[3,1]));
  assert.equal(result.text,text);
});

test('preserves quotation, sequence and unrelated actions', () => {
  for (const text of [
    'Keep the key and photograph the locked door.',
    'Keep the box and then photograph the damaged item.',
    '“You may be asked for proof of residency.”',
    'I thought the shop closed at noon.',
    'What if you\'re visiting the office? Please sign in first.'
  ]) assert.deepEqual(refinements(text), []);
});

test('retains quantities, the subject and direction of a time change', () => {
  const text = 'Introducing a shuttle brought that down to 12 minutes.';
  assert.deepEqual(refinements(text), [
    'Introducing a shuttle cut that to 12 minutes.',
    'Introducing a shuttle reduced that to 12 minutes.'
  ]);
});
