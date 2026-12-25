const assert = require('node:assert/strict');
const { test } = require('node:test');
const { polishText } = require('../src/polish.cjs');

test('polishes unambiguous filler, duplicate words, and spacing in prose', () => {
  const source = 'Prior to the trial, the the team  met in order to check the results .';
  const output = polishText(source);
  assert.equal(output.text, 'Before the trial, the team met to check the results.');
  assert.equal(output.changed, true);
  assert.deepEqual(polishText(output.text), { text: output.text, changed: false, notes: [] });
});

test('keeps quotations, citations, lists, headings, and numbers exactly', () => {
  const source = [
    'Trial Overview',
    'I don’t think I will change the theory of psychological safety (Rao et al., 2024, p. 12).',
    'The speaker said ‘I don’t think I will change the the rule’ and used “in order to” for 30.5% of the draft.',
    'The file was moved in order to archive the results at https://example.com/prior-to.',
    '',
    '- Keep the the original entry',
    '```text',
    'Keep the the sample as entered.',
    '```'
  ].join('\r\n');
  const result = polishText(source);
  assert.equal(result.text, source.replace('I don’t think I will change the theory', 'I don’t think I’ll change the theory')
    .replace('moved in order to archive', 'moved to archive'));
});

test('reports repeated openings without rewriting them and respects formal voice', () => {
  const source = 'I will open the file. I will check the first page. I will save the result.';
  const result = polishText(source);
  assert.equal(result.text, source);
  assert.match(result.notes[0].detail, /i will/);
  assert.equal(result.notes[0].paragraph, 1);
});

test('joins a clear line wrap while keeping paragraph spacing', () => {
  const source = 'The coaches agreed to review the new feedback from the players and\r\n' +
    'discuss their concerns prior to the next match.\r\n\r\nThe players met later.';
  assert.equal(polishText(source).text, 'The coaches agreed to review the new feedback from the players and ' +
    'discuss their concerns before the next match.\r\n\r\nThe players met later.');
});
