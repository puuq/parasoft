const assert = require('node:assert/strict');
const { test } = require('node:test');
const { reflowPdfPage } = require('../src/pdf-text.cjs');
const { reflowPastedText } = require('../src/ui/paste-text.js');

function glyph(str, x, y, { height = 12, width = str.length * 5, hasEOL = false, fontName = 'regular' } = {}) {
  return { str, transform: [12, 0, 0, 12, x, y], height, width, hasEOL, fontName, dir: 'ltr' };
}

const start = id => ({ type: 'beginMarkedContentProps', id });
const end = { type: 'endMarkedContent' };
const content = id => ({ type: 'content', id });

test('tagged PDF joins visual wraps and keeps headings, links, and untagged text', () => {
  const structure = { role: 'Root', children: [
    { role: 'H1', children: [content('title')] },
    { role: 'P', children: [content('first'), { role: 'Link', children: [content('link')] }, content('second')] },
    { role: 'P', children: [content('third')] }
  ] };
  const items = [
    start('title'), glyph('Results', 72, 700), end,
    start('first'), glyph('See ', 72, 675), end,
    start('link'), glyph('Appendix A', 92, 675), end,
    start('second'), glyph('', 72, 658, { height: 0, hasEOL: true }),
    glyph('for the recorded measurements.', 72, 658), end,
    start('third'), glyph('The next paragraph starts here.', 72, 642), end,
    glyph('Visible footer.', 72, 30)
  ];
  assert.equal(reflowPdfPage(items, structure),
    'Results\n\nSee Appendix A for the recorded measurements.\n\nThe next paragraph starts here.\n\nVisible footer.');
});

test('untagged PDF uses glyph line height to retain paragraph spacing', () => {
  const items = [
    glyph('The first line wraps', 72, 700),
    glyph('', 72, 683, { height: 0, hasEOL: true }),
    glyph('onto the next line.', 72, 683),
    glyph('', 72, 658, { height: 0, hasEOL: true }),
    glyph('A separate paragraph.', 72, 658)
  ];
  assert.equal(reflowPdfPage(items, null), 'The first line wraps onto the next line.\n\nA separate paragraph.');
});

test('plain-text paste joins single and double visual wraps without deleting words', () => {
  const lines = [
    'Overview',
    'The team made a separate record of every instrument reading so the',
    'researchers could verify the measurements against the notes taken in',
    'each of the separate rooms.',
    'Results',
    'The first room was quieter.'
  ];
  for (const gap of ['\n', '\n\n']) {
    assert.equal(reflowPastedText(lines.join(gap)), [
      lines[0], lines.slice(1, 4).join(' '), lines[4], lines[5]
    ].join(gap));
  }
});

test('paste preserves completed paragraphs and preformatted content', () => {
  const document = 'Heading\nThis paragraph is long enough to reach the apparent margin but is already complete.\n' +
    'A separate paragraph can also be long, and its line break still needs to be preserved.\n\n- List item.';
  assert.equal(reflowPastedText(document), document);
  const preformatted = 'Notes\n```\n    key: value\n    another: value\n```';
  assert.equal(reflowPastedText(preformatted), preformatted);
});

test('clipboard citation fragments rejoin even when the visual line is short', () => {
  const pasted = [
    'The technicians gathered in the control room and described their work in detail,',
    'including the results of earlier tests',
    '(Rao, 2024, Appendix 2)',
    ". It's a",
    'useful example of how the team checked and recorded its measurements.',
    'Nguyen (1998)',
    ' describes five ways to record the measurements and review the data. Lim et al.',
    '(2008)',
    ' explain how to check for mistakes.'
  ].join('\n');
  const expected = 'The technicians gathered in the control room and described their work in detail, ' +
    "including the results of earlier tests (Rao, 2024, Appendix 2). It's a " +
    'useful example of how the team checked and recorded its measurements.\n\n' +
    'Nguyen (1998) describes five ways to record the measurements and review the data. ' +
    'Lim et al. (2008) explain how to check for mistakes.';
  assert.equal(reflowPastedText(pasted), expected);
});

test('a selection from the open PDF restores exact paragraph spacing without including nearby text', () => {
  const pdf = 'Background\n\nThe team checked the equipment (Ali, 2024). The lights turned on.\n\n' +
    'Chen (2022) recorded the results in the log. The test ended.\n\nReferences';
  const excerpt = '(Ali, 2024). The lights turned on.\n\nChen (2022) recorded the results';
  const pasted = '(Ali, 2024)\n. The lights turned on.\nChen (2022)\n recorded the results';
  assert.equal(reflowPastedText(pasted, pdf), excerpt);
  const different = pasted.replace('lights', 'meters');
  assert.match(reflowPastedText(different, pdf), /meters turned on/);
  assert.doesNotMatch(reflowPastedText(different, pdf), /lights/);
});

test('paste joins short wrapped fragments, hyphenated words, and split author citations', () => {
  const lines = [
    'Rao (1998) lists self-',
    'awareness,',
    'managing emotions and social skills. Another explanation comes from Lau and',
    'Chen (2005)',
    ' which states that the',
    'development of authentic leadership is based on self-awareness.',
    'Patel et al. (2008) describe the same idea in more detail.'
  ];
  const expected = 'Rao (1998) lists self-awareness, managing emotions and social skills. ' +
    'Another explanation comes from Lau and Chen (2005) which states that the development of authentic leadership ' +
    'is based on self-awareness. Patel et al. (2008) describe the same idea in more detail.';
  assert.equal(reflowPastedText(lines.join('\n')), expected);
  const withoutSentenceBoundary = lines.slice(0, -1);
  assert.equal(reflowPastedText(withoutSentenceBoundary.join('\n\n')), expected.slice(0, expected.lastIndexOf(' Patel')));
});

test('manual line joining preserves explicit paragraph and list breaks', () => {
  const text = 'Overview\nThe first sentence ends here.\nA second sentence belongs next to it.' +
    '\n\nA separate paragraph stays separate.\n\n- A list item.';
  assert.equal(reflowPastedText(text), text);
  assert.equal(reflowPastedText(text, '', { joinWithinParagraph: true }), text.replace('here.\nA', 'here. A'));
});
