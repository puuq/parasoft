const assert = require('node:assert/strict');
const { test } = require('node:test');
const { copyedit } = require('../src/copyedit.cjs');

function run(source, rewrite, review = async () => '') {
  return copyedit(source, {
    async rewrite(_paragraph, editable, terms) {
      const suggestions = {};
      for (const [key, text] of Object.entries(editable)) suggestions[key] = await rewrite(text, terms);
      return suggestions;
    },
    async review(_paragraph, pairs) {
      const findings = {};
      for (const [key, pair] of Object.entries(pairs)) findings[key] = await review(pair.original, pair.revision);
      return findings;
    }
  }, new AbortController().signal, () => {});
}

test('keeps adjacent plain-text headings, lists, and paragraph order', async () => {
  const first = 'The team carefully recorded the results after each trial.';
  const second = 'The revised sensor took less time to start in the final trial.';
  const source = `Introduction\r\nTrial results\r\n${first}\r\n\r\n${second}\r\n- Log readings.\r\n`;
  const seen = [];
  const output = await run(source, async text => {
    seen.push(text);
    return text.replace('carefully ', '').replace('took less time to start', 'started faster');
  });
  assert.deepEqual(seen, [first, second]);
  assert.equal(output.text, source.replace('carefully ', '').replace('took less time to start', 'started faster'));
});

test('uses the original when a rewrite alters a protected detail', async () => {
  const source = 'The team at North Clinic reported 12 readings. An earlier report described them as “preliminary” (Rao, 2024).';
  for (const [original, replacement] of [
    ['North Clinic', 'South Clinic'],
    ['12', '13'],
    ['reported', 'reported\nan invented heading']
  ]) {
    const output = await run(source, async text => text.replace(original, replacement));
    assert.equal(output.text, source);
    assert.match(output.notes[0].detail, /Original wording kept/);
  }
  const locked = await run(source, async text => {
    assert.ok(!text.includes('preliminary'));
    return text.replace('reported', 'recorded');
  });
  assert.equal(locked.text, source.replace('reported', 'recorded'));
});

test('restores flagged claims and keeps neighbouring edits', async () => {
  const source = 'Residents usually registered for the service. The registration was simple.\n\nThe superintendent reviewed the requests.';
  const draft = await run(source, async text => text.replace('Residents usually', 'Most residents')
    .replace('was simple', 'was easy').replace('superintendent', 'secretary'),
  async original => original.startsWith('Residents') || original.includes('superintendent') ? 'Specific claim changed.' : '');
  assert.equal(draft.text, source.replace('was simple', 'was easy'));
  assert.deepEqual(draft.notes, [
    { paragraph: 1, detail: 'Original wording kept where a rewrite could change a claim or a protected detail.' },
    { paragraph: 2, detail: 'Original wording kept where a rewrite could change a claim or a protected detail.' }
  ]);
});

test('rejects stronger certainty or added chronology while keeping valid edits', async () => {
  const source = 'The change could help the team.\n\nThe team used the prototype.';
  const output = await run(source, async text => text.replace('could help', 'helps').replace('used', 'finally used'));
  assert.equal(output.text, source);
  assert.equal(output.notes.length, 2);
  const restated = await run(source, async text => text.replace('could help the team', 'might improve how the team works'));
  assert.match(restated.text, /might improve/);
  assert.deepEqual(restated.notes, []);
  const emphasis = await run('They were not very happy about the change.', async () => 'They were unhappy about the change.');
  assert.equal(emphasis.text, 'They were not very happy about the change.');
  assert.equal(emphasis.notes.length, 1);
});

test('keeps explicit causes, timing, and broad scope in place', async () => {
  const source = 'The team finished its task. It worked longer because a sensor failed. Before leaving, the team checked everyone’s results.';
  const seen = [];
  const output = await run(source, async text => {
    seen.push(text);
    return text.replace('finished its task', 'completed the work');
  });
  assert.deepEqual(seen, ['The team finished its task.']);
  assert.equal(output.text, source.replace('finished its task', 'completed the work'));
});

test('rewrites cited prose without splitting an author citation or renaming a theory', async () => {
  const source = 'Rao et al. (2024) connect psychological safety with team learning.';
  const revision = 'Rao et al. (2024) link team learning to psychological safety.';
  const result = await run(source, async (text, terms) => {
    assert.equal(text, source);
    assert.deepEqual(terms, ['psychological safety']);
    return revision;
  });
  assert.equal(result.text, revision);
  for (const proposal of [
    revision.replace('psychological safety', 'mutual trust'),
    revision.replace('Rao et al. (2024)', 'Lee et al. (2024)'),
    'Team learning is linked to psychological safety.'
  ]) {
    const rejected = await run(source, async () => proposal);
    assert.equal(rejected.text, source);
  }
});
