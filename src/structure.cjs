const { sentenceRows } = require('./copyedit.cjs');

// Clause-level alternatives for short, declarative English paragraphs.
// Each rule retains the source's subjects, quantities and qualifications.
const cap = s => s[0].toUpperCase() + s.slice(1);
const months = 'January February March April May June July August September October November December'.split(' ');

function frames(text) {
  const options = new Set([text]);
  const add = (pattern, fn) => {
    const m = text.match(pattern);
    if (m) for (const form of fn(...m.slice(1))) options.add(form);
  };
  add(/^The purpose of (?:this|the) (study|project|trial|survey|programme|pilot programme) was to investigate the (?:impact|effect) of ([a-z -]+) on ([a-z -]+)\.$/,
    (study, factor, outcome) => {
      if (/\b(?:and|or)\b|s$/.test(factor)) return [];
      return ['How does ', 'Does '].map(start =>
        start + factor + ' affect ' + outcome + '? That was the question behind the ' + study + '.');
    });
  add(/^The purpose of (?:this|the) (study|project|trial|survey|programme|pilot programme) was to investigate whether ([a-z -]+) (could|would|might) ([a-z -]+)\.$/,
    (study, subject, modal, verb) => [
      cap(modal) + ' ' + subject + ' ' + verb + '? That was the question the ' + study + ' set out to answer.',
      cap(modal) + ' ' + subject + ' ' + verb + '? That was the question behind the ' + study + '.'
    ]);
  add(/^In order to (make [a-z -]+ more [a-z]+), the ([a-z]+) made a decision to (install|add|build|provide) ([a-z0-9 -]+)\.$/,
    (purpose, actor, verb, object) => [
      'What did the ' + actor + ' decide to do to ' + purpose + '? ' + cap(verb) + ' ' + object + '.',
      'How did the ' + actor + ' decide to ' + purpose + '? ' + cap(verb) + ' ' + object + '.'
    ]);
  add(/^The (?:project|work|scheme) is expected to cost ([£$€][\d,.]+)\.$/,
    amount => ['The estimated cost is ' + amount + '.', 'The expected cost is ' + amount + '.']);
  add(/^([A-Z][a-z]+s) recorded ([a-z]+) on a daily basis, but they did not ([a-z ]+)\.$/,
    (who, what, action) => [
      who + ' recorded ' + what + " every day but didn't " + action + '.',
      who + ' recorded daily ' + what + " but didn't " + action + '.'
    ]);
  add(/^(?:A total of )?(\d+) ([a-z]+s) (recorded|measured|tracked|monitored) ([a-z ]+) for ([a-z0-9-]+ (?:hours|days|weeks|months|years))\.$/,
    (count, group, verb, what, duration) => [
      'For ' + duration + ' the ' + count + ' ' + group + ' ' + verb + ' ' + what + '.',
      'For ' + duration + ', ' + count + ' ' + group + ' ' + verb + ' ' + what + '.'
    ]);
  add(/^It is worth noting that the (study|survey|trial) did not measure ([a-z ]+)\.$/,
    (study, item) => /s$| and /.test(item) ? [] :
      [cap(item) + " wasn't measured.", 'The ' + study + " didn't measure " + item + '.']);
  add(/^We ([a-z]+ed [^,.]+) in ([A-Z][a-z]+)\.$/,
    (action, month) => months.includes(month) && !/\b(?:that|who|when|and|or|which|before|after)\b/.test(action)
      ? ['In ' + month + ' we ' + action + '.'] : []);
  add(/^We could not tell whether (the [a-z ]+) had ([a-z]+ed [a-z ]+)\.$/,
    (who, action) => [
      'Had ' + who + ' ' + action + "? We couldn't tell.",
      'Whether ' + who + ' had ' + action + ", we couldn't tell."
    ]);
  add(/^In the event that (your [a-z -]+), please contact us within (\d+ (?:hours|days|weeks))\.$/,
    (condition, time) => [
      'What if ' + condition + '? Please get in touch with us within ' + time + '.',
      'What if ' + condition + '? Please contact us within ' + time + '.'
    ]);
  add(/^Due to the fact that (the [a-z -]+) is out of service, visitors can only reach (the [a-z -]+) by taking (the [a-z -]+)\.$/,
    (facility, destination, route) => [
      "What if you're visiting " + destination + '? With ' + facility + ' out of service, the only way there is by ' + route + '.',
      'With ' + facility + ' out of service, visitors have to take ' + route + ' to reach ' + destination + '.'
    ]);
  add(/^The introduction of (the [a-z -]+) reduced the average (?:journey|trip|travel) time from (\d+ minutes) to (\d+ minutes)\.$/,
    (service, before, after) => [
      'The trip used to take ' + before + ' on average. Introducing ' + service + ' brought that down to ' + after + '.'
    ]);
  return [...options];
}

// Convert adjacent sentences to a question and answer only when their
// referents align. The remaining sentences keep their original order.
function reorder(rows) {
  const variants = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    const first = rows[i].text;
    const second = rows[i+1].text;
    function replacePair(form, includePrevious = false) {
      const start = i - Number(includePrevious);
      variants.push(rows.map(({text, gap}, n) => n < start || n > i+1 ? text + gap : n === i+1 ? form + gap : '').join(''));
    }
    const action = first.match(/^Users can ([a-z -]+) by selecting (“[^”]+”) (in|from) (the [a-z ]+)\.$/);
    const window = second.match(/^This (?:option|feature|service) is available for (\d+ (?:days|hours|weeks))\.$/);
    if (action && window) {
      const [, verb, label, prep, menu] = action;
      const instruction = '? You have ' + window[1] + '. Select ' + label + ' ' + prep + ' ' + menu + '.';
      const lead = rows[i-1]?.text.match(/^(?:It is important to note that t|T)he (update|upgrade|patch) does not delete existing ([a-z]+s)\.$/);
      const goal = verb.replace(/^restore (?:a previous|an earlier) version$/, 'go back to an earlier version');
      replacePair('Want to ' + goal + instruction);
      if (lead && goal === 'go back to an earlier version') {
        const [, change, files] = lead;
        replacePair('Want to ' + goal + ' after the ' + change + instruction +
          ' And your existing ' + files + '? The ' + change + " won't delete them.", true);
      }
    }
    const trend = first.match(/^In recent years, ([a-z ]+ ([a-z]+s)) have (?:played an increasingly important role in|become increasingly important to) ([a-z ]+)\.$/);
    const benefits = second.match(/^In addition to (?:providing|offering) ([a-z ]+), these ([a-z]+s) (give|offer|provide) ([a-z ]+)\.$/);
    if (trend && benefits && trend[2] === benefits[2]) {
      const [, subject, noun, context] = trend;
      const [, benefit, , verb, object] = benefits;
      const question = 'What do ' + subject + ' offer besides ' + benefit + '? They ' + verb + ' ';
      const closing = '. These ' + noun + ' have come to matter more and more to ' + context + ' in recent years.';
      replacePair(question + object.replace(' a place to ', ' somewhere to ') + closing);
      replacePair(question + object + closing);
    }
  }
  return variants;
}

function structures(source, draft, limit = 64) {
  if (source.length > 1000 || /[\r\n\x60()[\]]|https?:/.test(source)) return [];
  const rows = sentenceRows(source);
  const segments = sentenceRows(draft);
  if (rows.length > 6) return [];
  // Segmenters sometimes join a sentence starting with a number to its
  // predecessor. Never splice mismatched rows into a new paragraph.
  const edited = rows.length === segments.length ? segments : rows;
  const groups = rows.map(({text}, i) => [...new Set([...frames(text), edited[i].text])]);
  const extra = reorder(rows);
  if (groups.every((g,i) => g.length === new Set([rows[i].text, edited[i].text]).size)) return extra;
  const count = groups.reduce((n, g) => n * g.length, 1);
  return extra.concat(Array.from({length: Math.min(count,limit)}, (_, i) => {
    let k = Math.floor(i * count / Math.min(count,limit));
    return groups.map((group,j) => {
      const option = group[k % group.length];
      k = Math.floor(k / group.length);
      return option + rows[j].gap;
    }).join('');
  })).slice(0, limit);
}

module.exports = {structures};
