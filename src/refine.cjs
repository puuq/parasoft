const { sentenceRows } = require('./copyedit.cjs');

// Small copyedits on the selected paragraph. Only use the past perfect
// when the following sentence supplies the later event.
function variants(text, next) {
  const forms = new Set([text]);
  if (/["“”‘\x60()[\]]|(?:^|\s)'|https?:/.test(text)) return [...forms];
  function offer(pattern, replacement) {
    const candidate = text.replace(pattern, replacement);
    if (candidate !== text) forms.add(candidate);
  }
  if (/^(?:Arriving|When I arrived|When we arrived|On arrival)\b/.test(next)) {
    offer(/^(I|We) (thought|believed|assumed|expected) (?:that )?(the [a-z]+ [a-z]+ed .+)\.$/, "$1'd $2 $3.");
  }
  if (/\bonly way there\b/.test(next)) {
    offer(/^What if you're visiting (the [a-z -]+)\?$/, 'What if you want to get to $1?');
  }
  offer(/^(Introducing [a-z -]+) brought that down to (\d+ (?:minutes|hours|days|weeks))\.$/, '$1 cut that to $2.');
  offer(/^(Introducing [a-z -]+) brought that down to (\d+ (?:minutes|hours|days|weeks))\.$/, '$1 reduced that to $2.');
  offer(/^(?:Yet |But |However, )?[Pp]assengers on (the [a-z -]+) (?:did not|didn't) see a reduction in travel time\.$/,
    'Passengers on $1 saw no time savings.');
  offer(/^You may be asked for (proof of [a-z ]+)\.$/, 'You might be asked for $1.');
  offer(/^You may be asked for (proof of [a-z ]+)\.$/, 'You might be asked to show $1.');
  // Retaining packaging and photographing an item are independent actions.
  offer(/^Keep (the (?:packaging|box|wrapper|receipt)) and (?:photograph|take a (?:photo|photograph) of) (the [a-z]+ [a-z]+)\.$/,
    'Photograph $2 and keep $1.');
  offer(/\bis vital for ([a-z -]+) (teams|groups|projects|businesses)['’] success\b/,
    (_, type, plural) => 'is key to ' + type + ' ' + (plural === 'businesses' ? 'business' : plural.slice(0,-1)) + ' success');
  offer(/\bcan help (colleagues|staff|residents|visitors|students|readers|users) who /, 'can assist $1 who ');
  offer(/^Yet it is essential to /, 'However, it is essential to ');
  return [...forms];
}

function refinements(text) {
  if (text.length > 1000 || /[\r\n]/.test(text)) return [];
  const rows = sentenceRows(text);
  if (rows.length > 8) return [];
  let drafts = [''];
  for (const [i, row] of rows.entries()) {
    const forms = variants(row.text, rows[i+1]?.text || '');
    drafts = drafts.flatMap(prefix => forms.map(form => prefix + form + row.gap)).slice(0, 33);
  }
  return drafts.filter(candidate => candidate !== text);
}

module.exports = { refinements };
