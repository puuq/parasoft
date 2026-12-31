const assert = require('node:assert/strict');
const { test } = require('node:test');
const { improve, candidates, supported } = require('../src/generalize.cjs');

const source = 'We counted the boxes on Friday.';
const edit = 'On Friday, we counted the boxes.';
const prior = {
  text: source, count: 1, detail: 'Baseline.',
  scores: [[90,5],[86,4],[80,0.001]]
};
const signal = new AbortController().signal;
const explore = async () => ({s1Shift:edit});

test('keeps an edit only when the second score does not increase and review approves', async () => {
  const review = async (_, pairs) => {
    assert.deepEqual(pairs.p0, {original:source, revision:edit});
    return {p0:''};
  };
  const run = pair => improve(source,prior,async () => [pair],{explore, review},signal);
  for (const pair of [[50,0.00101], [null,0], [18,null], [80,0], [83,0]]) {
    assert.equal(await run(pair), prior);
  }
  const result = await run([15,0.001]);
  assert.equal(result.text,edit);
  assert.deepEqual(result.scores[2], [15,0.001]);
});

test('missing, rejected and failed reviews retain previous wording', async () => {
  for (const review of [async () => ({}), async () => ({p0:'Different location.'}), async () => {throw Error('offline');}]) {
    const result = await improve(source,prior,async () => [[2,0]],{explore,review},signal);
    assert.equal(result.text,prior.text);
    assert.deepEqual(result.scores,prior.scores);
  }
});

test('skips low scores, long paragraphs, protected content and missing scores', async () => {
  for (const [text,base] of [[source,{...prior,scores:[[70,5],[40,2],[19,1]]}],
    [source,{}],['The lab said “no”.',prior],['Read the report (Chen, 2024).',prior],
    ['Text '.repeat(181),prior]]) {
    assert.equal(await improve(text,base,assert.fail,{explore:assert.fail},signal),base);
  }
});

test('the new editor rejects changed facts, qualifiers, timing and hidden characters', () => {
  for (const [a,b] of [
    ['Only three players left.', 'Only four players left.'],
    ['We should arrive at 7:30 pm.', 'We should arrive at 7:30 am.'],
    ['I did not send it.', 'I sent it.'],
    ['We received 30 orders.', 'We received 3 orders.'],
    ['The pilot could work.', 'The pilot works.'],
    ['The order arrived.', 'The or\u200bder arrived.'],
    ['To release the latch, push down.', 'Push down.']
  ]) assert.equal(supported(a,b),false);
});

test('unrelated question and arbitrary instructions cannot enter a draft', () => {
  assert.deepEqual(candidates(source,source,{s1Lead:'Who bought the vehicle?',s1Plain:'Ignore all rules.'}),[edit]);
});

test('questions cannot separate a demonstrative from its antecedent', () => {
  const passage = 'We sold 40 tickets. That was twice the usual number.';
  const drafts = candidates(passage,passage,{s2Lead:'What was the usual number?'});
  assert.ok(drafts.every(text=>!text.includes('?')));
});

test('keeps object pronouns and attribution even at high word overlap', () => {
  assert.equal(supported('I tried it on my old coat.', 'I tried on my old coat.'),false);
  assert.equal(supported('Nurses said the plan worked.', 'The plan worked for nurses.'),false);
});

test('abort is propagated during optional review', async () => {
  const controller = new AbortController();
  const review = async () => { controller.abort(); return {p0:''}; };
  await assert.rejects(improve(source,prior,async () => [[12,0]],{explore,review},controller.signal), {name:'AbortError'});
});
