const assert = require('node:assert/strict');
const { test } = require('node:test');
const { copyedit } = require('../src/copyedit.cjs');

function run(source, rewrite, review = async () => '', retry = async () => ({}), mergeRepeats = async () => ({})) {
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
    },
    retry,
    mergeRepeats
  }, new AbortController().signal, () => {});
}

test('preserves negation and distinguishes planned actions from results', async () => {
  for (const [source, unsafe] of [
    ['They did not change the process.', 'They changed the process.'],
    ['They didn’t approve it.', 'They approved it.'],
    ['They made a decision to cut delays by 15%.', 'They cut delays by 15%.'],
    ['We plan to visit.', 'We visited.'],
    ['We intend to visit.', 'We visited.']
  ]) {
    const output = await run(source, () => unsafe, () => '', () => ({ s1: unsafe }));
    assert.equal(output.text, source);
  }
  const concise = 'They decided to cut delays by 15%.';
  assert.equal((await run('They made a decision to cut delays by 15%.', () => concise)).text, concise);
  assert.equal((await run('They did not approve it.', () => 'They didn’t approve it.')).text, 'They didn’t approve it.');
});

test('targets mechanical openings and retains safe first edits on a bad retry', async () => {
  const source = 'Furthermore, we conducted a survey of 20 people.';
  const first = 'Furthermore, we surveyed 20 people.';
  for (const people of [20, 21]) {
    let focus;
    const result = await run(source, () => first, () => '', (_, pending) => {
      focus = pending.s1.focus;
      return { s1: 'We surveyed ' + people + ' people.' };
    });
    assert.match(focus, /point/);
    assert.equal(result.text, people === 20 ? 'We surveyed 20 people.' : first);
  }
});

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
    { paragraph: 1, detail: 'Original wording kept in 1 sentence after the editing checks.' },
    { paragraph: 2, detail: 'Original wording kept in 1 sentence after the editing checks.' }
  ]);
});

test('rejects stronger certainty or added chronology while keeping valid edits', async () => {
  const source = 'The change could help the team.\n\nThe team used the prototype.';
  const output = await run(source, async text => text.replace('could help', 'helps').replace('used', 'finally used'));
  assert.equal(output.text, source);
  assert.equal(output.notes.length, 2);
  const restated = await run(source, async text => text.replace('could help the team', 'might improve how the team works'));
  assert.match(restated.text, /might improve/);
  assert.deepEqual(restated.notes.map(note => note.paragraph), [2]);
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

test('retries only copied, rejected, and sensitive sentences with their protected text', async () => {
  const source = 'The survey closed. Before the vote, the team looked over the findings on psychological safety (Rao, 2024). ' +
    'The extra week could help the team. The findings were clear.';
  const output = await run(source, async text => text.replace('survey closed', 'survey ended').replace('could help', 'helps'),
    async () => '', async (_paragraph, pending) => {
      assert.deepEqual(Object.keys(pending), ['s2', 's3', 's4']);
      assert.ok(pending.s2.keep.includes('Before the vote, the team'));
      assert.ok(pending.s2.keep.includes('(Rao, 2024)'));
      assert.ok(pending.s2.keep.includes('psychological safety'));
      return {
        s2: 'Before the vote, the team reviewed the findings on psychological safety (Rao, 2024).',
        s3: 'The team might benefit from the extra week.',
        s4: 'The findings were easy to understand.'
      };
    });
  assert.equal(output.text, 'The survey ended. Before the vote, the team reviewed the findings on psychological safety (Rao, 2024). ' +
    'The team might benefit from the extra week. The findings were easy to understand.');
  assert.deepEqual(output.notes, []);
});

test('keeps original wording when the retry changes timing, citation format, or meaning', async () => {
  const timing = 'Before the vote, the team checked the results.';
  const citation = 'The team confirmed the results in its report [1–3].';
  const source = timing + ' ' + citation;
  const rejected = await run(source, async text => text, async () => '', async () => ({
    s1: 'The team reviewed the results from before the vote.',
    s2: 'The report from the team confirmed the results [1-3].'
  }));
  assert.equal(rejected.text, source);
  assert.match(rejected.notes[0].detail, /2 sentences/);

  const roles = 'The editors sent the draft to the reviewers.';
  const reversed = await run(roles, async text => text, async () => 'The sender and recipient changed.',
    async () => ({ s1: 'The reviewers sent the draft to the editors.' }));
  assert.equal(reversed.text, roles);
});

test('rejects newly introduced em dashes and keeps a valid first edit if retry fails', async () => {
  const source = 'The results were clear. We discussed the report.';
  const failed = await run(source, async text => text.replace('results were clear', 'results were easy to understand'),
    async () => '', async () => { throw new Error('Local model response failed'); });
  assert.equal(failed.text, 'The results were easy to understand. We discussed the report.');
  const punctuation = await run(source, async text => text, async () => '', async () => ({
    s2: 'We discussed the report — a discussion took place.'
  }));
  assert.equal(punctuation.text, source);
});

test('guards narration and emphasis during the retry', async () => {
  const source = 'Before the meeting, Sam says that the test failed. Keeping a secret is a burden.';
  const output = await run(source, async text => text, async () => '', async () => ({
    s1: 'Before the meeting, Sam explained that the test had failed.',
    s2: 'Keeping a secret is a heavy burden.'
  }));
  assert.equal(output.text, source);
});

test('combines a repeated lead and its examples as part of Rewrite', async () => {
  const examples = 'planting trees, saving water and energy, managing waste properly, and raising awareness in our communities';
  const source = 'Solutions\nIndividuals can also contribute. We can contribute by ' + examples + '.';
  const merged = 'As individuals, we can also contribute by ' + examples + '.';
  let reviewed = false;
  const output = await run(source, async text => text, async (original, revision) => {
    reviewed = original.includes('Individuals can also contribute. We can contribute') && revision === merged;
    return '';
  }, undefined, async (_paragraph, pairs) => {
    assert.deepEqual(Object.keys(pairs), ['s1']);
    return { s1: merged };
  });
  assert.equal(output.text, 'Solutions\n' + merged);
  assert.equal(reviewed, true);
  assert.deepEqual(output.notes, []);

  const repeated = await run('It works. It works.', async text => text, undefined, undefined,
    async () => ({ s1: 'It works.' }));
  assert.equal(repeated.text, 'It works.');
});

test('allows a merge when the first rewrite changes additive too to also', async () => {
  const source = 'Individuals can contribute too. We can plant trees and save water.';
  const output = await run(source, async text => text.startsWith('Individuals')
    ? 'Individuals can also contribute.'
    : 'We can contribute by planting trees and saving water.',
  undefined, undefined, async () => ({ s1: 'As individuals, we can also contribute by planting trees and saving water.' }));
  assert.equal(output.text, 'As individuals, we can also contribute by planting trees and saving water.');
});

test('merges overlapping cited claims only when the cited detail stays exact', async () => {
  const source = 'The team can develop psychological safety. The team can develop psychological safety by reviewing mistakes (Rao, 2024).';
  const combined = 'The team can develop psychological safety by reviewing mistakes (Rao, 2024).';
  const output = await run(source, async text => text, undefined, undefined, async () => ({ s1: combined }));
  assert.equal(output.text, combined);
  for (const proposal of [
    combined.replace('(Rao, 2024)', '(Rao, 2025)'),
    combined.replace('psychological safety', 'workplace trust'),
    combined.replace('can develop', 'cannot develop')
  ]) {
    const blocked = await run(source, async text => text, undefined, undefined, async () => ({ s1: proposal }));
    assert.equal(blocked.text, source);
  }
});

test('keeps separate groups and paragraph breaks during repetition cleanup', async () => {
  const source = 'Staff can help. Families can help by sorting supplies.';
  const blocked = await run(source, async text => text, async () => 'Staff are omitted.', undefined,
    async () => ({ s1: 'Families can help by sorting supplies.' }));
  assert.equal(blocked.text, source);

  let sent = false;
  const separated = 'Individuals can help.\n\nWe can help by planting trees.';
  const distinct = await run(separated, async text => text, undefined, undefined, async () => {
    sent = true;
    return {};
  });
  assert.equal(distinct.text, separated);
  assert.equal(sent, false);
});
