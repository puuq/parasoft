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
