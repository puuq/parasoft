function reflowPastedText(value) {
  const text = value.replace(/\r\n?/g, '\n');
  if (!text.includes('\n')) return text;

  const lines = text.split(/(\n(?:[ \t]*\n)*)/);
  const protectedLine = line => /^(?:\s{2,}|\t|\s*(?:[#>|]|[-*+•]\s|\(?\d+[.)]\s))/.test(line) ||
    /\t| {3,}\S|^\s*(?:```|~~~)/.test(line);
  const heading = line => /^\p{Lu}/u.test(line) && line.length < 60 &&
    line.split(/\s+/).length <= 10 && !/[.!?;:,。！？]["”')\]]*$/.test(line);
  const endings = /[.!?。！？]["”')\]]*$/;

  // Leave fenced code and other preformatted document excerpts alone.
  if (lines.some((line, index) => index % 2 === 0 && /^\s*(?:```|~~~)/.test(line))) return text;
  const proseRows = lines.filter((line, index) =>
    index % 2 === 0 && line.trim().length >= 50 && !protectedLine(line)
  ).map(line => line.trim().length).sort((left, right) => left - right);
  const nearMargin = Math.max(48, (proseRows[Math.floor(proseRows.length * 0.65)] || 70) * 0.8);

  let result = lines[0];
  for (let index = 1; index < lines.length; index += 2) {
    const gap = lines[index];
    const next = lines[index + 1];
    const previousLine = lines[index - 1];
    const left = previousLine.trim();
    const right = next.trim();
    const continuesSentence = !endings.test(left) && /^\p{Ll}/u.test(right);
    const hasMatchingWrap = proseRows.length >= 2 && gap === '\n' && !endings.test(left) && right.length > 24 &&
      left.length >= nearMargin && right.length >= nearMargin * 0.65;
    const wrap = left.length >= nearMargin && right && (continuesSentence || hasMatchingWrap) &&
      !heading(left) && !heading(right) && !protectedLine(previousLine) && !protectedLine(next);
    if (wrap) {
      result = result.trimEnd();
      if (result.endsWith('\u00ad')) result = result.slice(0, -1) + next.trimStart();
      else if (/\p{L}[-\u2010]$/u.test(result) && /^\p{Ll}/u.test(right)) result += next.trimStart();
      else result += ' ' + next.trimStart();
    } else {
      result += gap + next;
    }
  }
  return result;
}

if (typeof module !== 'undefined') module.exports = { reflowPastedText };
