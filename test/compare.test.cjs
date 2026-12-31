const { test } = require('node:test');
const assert = require('node:assert/strict');
const { choose, compare, optionsFor } = require('../src/compare.cjs');
const { copyedit } = require('../src/copyedit.cjs');
const { phrasing } = require('../src/phrasing.cjs');
const { structures } = require('../src/structure.cjs');

test('priority pass never trades a higher GPT-2 score for a lower first score', async () => {
  const source = 'We measured rainfall in May. They did not report it.';
  const draft = 'We tracked rainfall in May. They did not report it.';
  const previous = "We measured rainfall in May. They didn't report it.";
  const run = other => compare(source, draft, async texts => texts.map(text =>
    text === source ? [85, 65] : text === draft ? [80, 52] : text === previous ? [75, 31]
      : text.startsWith('In May') ? [8, other] : [85, 65]));
  for (const score of [31.001, null]) {
    const result = await run(score);
    assert.equal(result.text, previous);
  }
  const result = await run(31);
  assert.match(result.text, /^In May we measured rainfall\./);
  assert.deepEqual(result.previous, [75,31]);
  assert.deepEqual(result.scores[2], [8,31]);
});

test('priority leaves a result below 20 alone', async () => {
  const source = 'We measured rainfall in May.';
  const seen = [];
  await compare(source, source, async texts => {
    seen.push(...texts);
    return texts.map(() => [19.99, 30]);
  });
  assert.deepEqual(seen, [source]);
});

test('structural alternatives preserve research uncertainty and avoid protected passages', () => {
  const question = 'The purpose of the trial was to investigate whether smaller groups might help readers.';
  const variants = structures(question, question);
  assert.ok(variants.some(text => text.startsWith('Might smaller groups help readers?')));
  assert.ok(variants.every(text => /might/i.test(text)));
  for (const tail of [' [4]', ' (Jones, 2017)', ' https://example.com', '\n# Appendix']) {
    assert.deepEqual(structures(question + tail, question), []);
  }
});

test('a high-scoring alternative must improve both scores against both inputs', async () => {
  const source = 'We did not finish the work.';
  const draft = 'We did not complete the work.';
  const evaluate = async pair => compare(source, draft, async texts =>
    texts.map(text => text === source ? [99, 80] : text === draft ? [95, 20] : pair));
  for (const pair of [[2, 21], [95, 10], [99, 0], [42, null]]) {
    const result = await evaluate(pair);
    assert.equal(result.text, draft);
    assert.equal(result.improved, false);
  }
  const accepted = await evaluate([70, 10]);
  assert.ok(accepted.improved);
  assert.deepEqual(accepted.scores, [[99, 80], [95, 20], [70, 10]]);
});

test('unsafe initial drafts can set the benchmark but never replace a safe original', async () => {
  const source = 'We need a photo of the packaging.';
  const draft = 'We need an image of the packaging.';
  const result = await compare(source, draft, async texts => texts.map(text => text === draft ? [5, 5] : [98, 99]));
  assert.equal(result.text, source);
  assert.equal(result.improved, false);
});

test('extra phrasing keeps quotations and avoids moving a reason across negation', () => {
  for (const source of [
    'We thought “they left” was the title.',
    'Due to the fact that school closed, we did not leave.',
    'In recent years, we worked until the light faded.',
    'We heard the door.',
    'I knew that address.'
  ]) assert.deepEqual(phrasing(source), []);
});

test('a new wording is considered even when the initial draft is unchanged', async () => {
  const source = 'We will check it within three days.';
  const target = 'Within three days, we will check it.';
  const result = await compare(source, source, async texts => texts.map(text => text === target ? [4, 6] : [96, 30]));
  assert.equal(result.text, target);
  assert.ok(result.improved);
});

test('an over-limit draft cannot be treated as a successful comparison', async () => {
  const result = await compare('They worked.', 'They finished.', async () => [[94, 91], [null, null]]);
  assert.equal(result.text, 'They worked.');
  assert.match(result.detail, /limit/);
});

test('keeps source on ties, disagreement, or incomplete scores', () => {
  for (const pair of [[10, 3], [11, 0], [0, 11], [null, 1]]) {
    assert.equal(choose(['a', 'b'], [[10, 10], pair]).winner, 0);
  }
  assert.equal(choose(['a', 'b', 'c'], [[20, 20], [0, 21], [10, 12]]).winner, 2);
});

test('prevents unsupported attribution and retains unrelated edits', () => {
  const original = 'The work is expected to cost £400. We tested the unit.';
  const draft = 'The council estimates the cost at £400. We checked the unit.';
  const options = optionsFor(original, draft);
  assert.ok(options.includes('The work is expected to cost £400. We checked the unit.'));
  assert.ok(!options.some(text => text.includes('council')));
});

test('comparison rejects scope, intent, modal, direction and citation changes', () => {
  for (const [original, draft] of [
    ['The study may help participants.', 'The study may help people.'],
    ['You may be asked for proof.', 'You might be required to submit proof.'],
    ['The feature is available for 30 days.', 'The feature is valid for 30 days.'],
    ['I arrived at ten past.', 'I arrived ten past.'],
    ['They decided to close.', 'They closed.'],
    ['We must leave.', 'We should leave.'],
    ['Prices rose from 4 to 6.', 'Prices fell from 6 to 4.'],
    ['According to Lee (2018), it worked.', 'Lee (2018) found it worked.'],
    ['I went home by bus.', 'I left by bus.']
  ]) assert.ok(!optionsFor(original, draft).includes(draft));
});

test('copyedits leave quoted, parenthetical and code text untouched', () => {
  for (const text of ['“We did not go.”', 'She wrote (I will go).', 'Use `do not` here.', 'Did we not agree?']) {
    assert.deepEqual(optionsFor(text, text), [text]);
  }
});

test('a long paragraph is retained without truncation or scoring', async () => {
  const source = 'word '.repeat(401);
  assert.equal((await compare(source, 'short', assert.fail)).text, source);
});

test('the high-score pass keeps timing, quotes, and requests distinct from obligations', async () => {
  const original = 'The option is available for 30 days. You may be asked for proof.';
  const initial = 'The option is valid for 30 days. You might be required to show proof.';
  const result = await compare(original, initial, async texts => texts.map(text =>
    text === original ? [99, 99] : text === initial ? [96, 95] : [2, 1]));
  assert.equal(result.text, original);
  assert.equal(result.improved, false);
  assert.deepEqual(phrasing('“We will check it within two days.”'), []);
  assert.deepEqual(phrasing('If you call, leave the note in “Inbox”.'), []);
});

test('comparison runs after model review and before the paragraph preview', async () => {
  const engine = {rewrite: async () => ({s1:'They used the tool.'}), review: async () => ({s1:''})};
  const updates = [];
  const original = '# Notes\nThey utilised the tool.';
  const output = await copyedit(original, engine, new AbortController().signal, event => updates.push(event),
    (source, draft) => compare(source, draft, async () => [[50, 60], [25, 20]]));
  assert.equal(output.text, '# Notes\nThey used the tool.');
  assert.match(output.notes[0].detail, /50.00.*25.00/);
  assert.equal(updates.at(-1).text, output.text);
});
