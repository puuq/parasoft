const BLOCK_ROLES = /^(?:P|H[1-6]?|LI|TR|Caption|Code)$/;
const LIST_ITEM = /^(?:[-*+•▪◦]\s|\(?\d+[.)]\s)/;

function blockMap(tree) {
  const blocks = new Map();
  function visit(node, parent) {
    if (node.type === 'content' && parent) blocks.set(node.id, parent);
    const block = BLOCK_ROLES.test(node.role) && !['LI', 'TR'].includes(parent?.role) ? node : parent;
    for (const child of node.children || []) visit(child, block);
  }
  if (tree) visit(tree);
  return blocks;
}

function textLines(items, blocks) {
  const lines = [];
  const marked = [];
  let line;
  function flush() {
    if (line?.text.trim()) lines.push({ ...line, text: line.text.trim() });
    line = undefined;
  }
  for (const item of items) {
    if (!('str' in item)) {
      if (item.type === 'beginMarkedContentProps' || item.type === 'beginMarkedContent') {
        marked.push(blocks.get(item.id) || marked.at(-1));
      } else if (item.type === 'endMarkedContent') {
        marked.pop();
      }
      continue;
    }
    // Some PDF producers emit empty EOL items at the next line's baseline.
    // Only real glyphs establish a baseline and font height.
    if (!item.str) continue;
    const [, , , , x, y] = item.transform;
    const height = Math.max(item.height || 0, 1);
    const block = marked.at(-1);
    if (line && item.str.trim() && (line.eol || Math.abs(line.y - y) > Math.max(1, line.height * 0.5) ||
        (block && line.block && block !== line.block))) {
      flush();
    }
    if (!line) {
      if (!item.str.trim()) continue;
      line = { text: '', x, y, height, end: x, font: item.fontName, block };
    }
    if (!line.block) line.block = block;
    if (line.text && item.dir !== 'rtl' && x - line.end > Math.max(1.2, line.height * 0.14) &&
        !/\s$/.test(line.text) && !/^\s/.test(item.str)) {
      line.text += ' ';
    }
    line.text += item.str;
    line.end = x + item.width;
    line.eol = item.hasEOL;
  }
  flush();
  return lines;
}

function joinWrapped(left, right) {
  if (left.endsWith('\u00ad')) return left.slice(0, -1) + right;
  if (/\p{L}[-\u2010]$/u.test(left) && /^\p{Ll}/u.test(right)) return left + right;
  if (/\p{Script=Han}$/u.test(left) && /^\p{Script=Han}/u.test(right)) return left + right;
  return left + ' ' + right;
}

function typicalLineGap(lines) {
  const gaps = [];
  for (let index = 1; index < lines.length; index += 1) {
    const previous = lines[index - 1];
    const next = lines[index];
    const distance = previous.y - next.y;
    if (previous.font === next.font && Math.abs(next.x - previous.x) < previous.height &&
        distance >= previous.height * 0.85 && distance <= previous.height * 1.85) {
      gaps.push(distance / previous.height);
    }
  }
  gaps.sort((left, right) => left - right);
  return gaps[Math.floor(gaps.length / 2)] || 1.35;
}

function paragraphBreak(previous, next, lineGap) {
  if (previous.block && next.block) return previous.block !== next.block;
  const height = Math.max(previous.height, next.height);
  const distance = previous.y - next.y;
  return distance <= 0 || distance > height * Math.max(1.65, lineGap * 1.3) ||
    (previous.font !== next.font && (previous.text.length < 65 || next.text.length < 65)) ||
    LIST_ITEM.test(next.text) || next.x - previous.x > height * 0.8;
}

function reflowPdfPage(items, tree) {
  const lines = textLines(items, blockMap(tree));
  if (!lines.length) return '';
  const lineGap = typicalLineGap(lines);
  const paragraphs = [];
  let text = lines[0].text;
  for (let index = 1; index < lines.length; index += 1) {
    const previous = lines[index - 1];
    const next = lines[index];
    if (paragraphBreak(previous, next, lineGap)) {
      paragraphs.push(text);
      text = next.text;
    } else if (next.block?.role === 'Code') {
      text += '\n' + next.text;
    } else {
      text = joinWrapped(text, next.text);
    }
  }
  paragraphs.push(text);
  return paragraphs.join('\n\n');
}

module.exports = { reflowPdfPage };
