// Narrow alternatives for recurring English constructions. Keep the rules
// local to one sentence and leave quoted material alone.
function phrasing(text) {
  const menu = text.match(/^(Users|Customers|Members|Subscribers) can ([a-z][a-z -]+) by selecting (“[^”]+”) (in|from) (the [a-z ]+)\.$/);
  if (menu) {
    const [, group, action, item, prep, place] = menu;
    return [
      'To ' + action + ', ' + group.toLowerCase() + ' can select ' + item + ' ' + prep + ' ' + place + '.',
      'By selecting ' + item + ' ' + prep + ' ' + place + ', ' + group.toLowerCase() + ' can ' + action + '.'
    ];
  }
  if (!text.endsWith('.') || /[;:\r\n\x60“”"‘()[\]]|(?:^|\s)'|https?:/.test(text)) return [];
  const forms = new Set();
  function change(pattern, replacement) {
    const form = text.replace(pattern, replacement);
    if (form !== text) forms.add(form);
  }
  const cap = s => s[0].toUpperCase() + s.slice(1);
  change(/^(I|We) (thought|believed|assumed|noticed|knew|heard) (we|they|she|he|you) /, '$1 $2 that $3 ');
  change(/^(I|We) (thought|believed|assumed|noticed|knew|heard) that (we|they|she|he|you) /, '$1 $2 $3 ');
  change(/^(I|We) got there (at|before|after) /, '$1 arrived there $2 ');
  change(/^(I|We) (thought|assumed|believed) (the \w+ \w+ed) /, '$1 $2 that $3 ');
  change(/^(I|We) (?:got there|arrived) at ([a-z0-9 ]+), but (the [a-z]+) (?:was|were) still (off|on|closed|open|dark|empty|locked)\.$/,
    'Arriving at $2, $1 found $3 still $4.');
  change(/^However, ([a-z])/, 'But $1');
  change(/^However, ([a-z])/, 'Yet $1');
  if (!/\b(?:when|before|after|since|that|while|until|because|if|and|or|but)\b/i.test(text)) {
    change(/^In (today['’]s [^,]+|recent years|the past few years), ([a-z][^,.]+)\.$/,
      (_, time, clause) => cap(clause) + ' in ' + time + '.');
  }
  change(/^We(?: will|'ll) ([a-z]+ (?:it|them|the \w+|your \w+)) within (\w+ (?:working days|business days|hours|days|weeks))\.$/,
    'Within $2, we will $1.');
  change(/^I am writing to let you know that /, "I'm writing to let you know that ");
  change(/^In addition to ([a-z]+ing [^,]+), /, 'As well as $1, ');
  change(/^In addition to ([a-z]+ing [^,]+), /, 'Besides $1, ');
  change(/\bgive ([a-z]+) a place to /, 'offer $1 a place to ');
  change(/^In addition to ([a-z]+ing [^,]+), ([a-z ]+) give ([a-z]+) a place to /, 'Beyond $1, $2 offer $3 a place to ');
  change(/^The purpose of (the|this) (study|pilot programme|project|survey|trial|programme) was to /,
    (_, article, subject) => cap(article) + ' ' + subject + ' aimed to ');
  change(/\baimed to investigate whether\b/, 'set out to examine whether');
  change(/\baimed to investigate whether\b/, 'aimed to find out whether');
  change(/\bwas to investigate whether\b/, 'was to find out whether');
  change(/\bwas to investigate whether\b/, 'was to examine whether');
  change(/\bon a daily basis,/, 'daily,');
  change(/\bon a daily basis,/, 'each day,');
  change(/^([A-Z][a-z]+s [a-z]+ed [a-z]+) on a daily basis, but they (did not|didn't) /, '$1 daily, but $2 ');
  change(/^(We|I) (?:could not|couldn't) (?:tell|determine) (?:if|whether) /, '$1 could not tell whether ');
  change(/^(We|I) (?:could not|couldn't) tell whether /, '$1 could not determine whether ');
  change(/^(We|I) (?:could not|couldn't) tell whether /, '$1 could not tell if ');
  const byMonth = /^By (January|February|March|April|May|June|July|August|September|October|November|December), only (\d+) were still (\w+ed)\.$/;
  change(byMonth, 'By $1, only $2 remained $3.');
  change(byMonth, 'Only $2 remained $3 by $1.');
  if (!/\b(?:no|not|never|without|unless|if|but|nor|and|or|when|their|its|it|they|this)\b|n['’]t\b/i.test(text)) {
    change(/^Due to the fact that ([a-z][^,.]+), (the |we |you |[a-z]+s )([^,.]+)\.$/,
      (_, cause, subject, rest) => cap(subject + rest) + ' because ' + cause + '.');
  }
  change(/\btake a photo of\b/, 'take a photograph of');
  change(/^You may be asked to provide (proof of [a-z ]+)\.$/, 'You may be asked for $1.');
  change(/^You may be asked to provide /, 'You might be asked to provide ');
  change(/^Keep (the [a-z]+) and take a photo of (the [a-z ]+)\.$/, 'Keep $1 and photograph $2.');
  change(/^If ([a-z][^,.]+), (please |)(contact|call|email|notify) ([^,.]+)\.$/,
    (_, condition, polite, verb, rest) => cap(polite + verb) + ' ' + rest + ' if ' + condition + '.');
  change(/^The introduction of (the [^,.]+) reduced (the average [^,.]+) from /, (_, subject, metric) =>
    'Introducing ' + subject + ' reduced ' + metric + ' from ');
  change(/^This (option|feature|service) is available for (\d+ (?:days|hours|weeks|months))\.$/, 'This $1 remains available for $2.');
  change(/^This (option|feature|service) is available for (\d+ (?:days|hours|weeks|months))\.$/, 'This $1 stays available for $2.');
  change(/^This (option|feature|service) is available for (\d+ (?:days|hours|weeks|months))\.$/, 'For $2, this $1 remains available.');
  change(/^This (option|feature|service) is available for (\d+ (?:days|hours|weeks|months))\.$/, 'For $2, this $1 is available.');
  change(/^The ([a-z]+) (?:does not|doesn't) delete existing (\w+s)\.$/, 'Existing $2 are not deleted by the $1.');
  return [...forms];
}

module.exports = { phrasing };
