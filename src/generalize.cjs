const {sentenceRows, literalSpans} = require('./copyedit.cjs');
const {equivalent, contractions, concise} = require('./compare.cjs');

// Score bounded groups of alternatives. The previous selection is the
// fallback even when the model returns partial or unusable answers.
const MAX_CANDIDATES = 96;
const MAX_LENGTH = 900;
const BATCH = 8;
const WORD = /[\p{L}\p{M}]+/gu;
const IGNORE = new Set('a an the to for are was were that have has there what why when where which this from into how they will does could would about should their some those each these with more than'.split(' '));
function content(text) {
  return new Set((text.toLowerCase().match(WORD) || []).filter(w => w.length >= 3 && !IGNORE.has(w)));
}
function overlap(lhs, rhs) {
  let n = 0;
  for (const w of lhs) if (rhs.has(w)) n++;
  return n;
}

function supported(original, edit) {
  if (edit === original) return true;
  if (!edit || !/[.!]["”']?$/.test(edit) || /[\u0000-\u001f\u200b-\u200f\u202a-\u202e\ufeff]/u.test(edit)) return false;
  if (sentenceRows(edit).length !== 1 || !equivalent(original, edit)) return false;
  if (/^To [a-z]+ /.test(original) && !edit.toLowerCase().includes(original.split(',')[0].toLowerCase())) return false;
  if (/\b(?:moved|changed|switched|relocated)\b/i.test(original) && !/\b(?:moved|changed|switched|relocated|now)\b/i.test(edit)) return false;
  const a = content(original);
  const b = content(edit);
  const shared = overlap(a,b);
  if (shared < 0.7 * a.size || shared < 0.7 * b.size) return false;
  // Keep personal references and demonstratives. Dropping an object can
  // convert an action performed on an item into an action on the item itself.
  const references = text => (text.toLowerCase().match(/\b(?:i|me|my|mine|we|our|ours|us|you|your|yours|he|she|him|her|his|hers|it|its|they|them|their|theirs|this|those|these)\b/g) || []).sort().join('|');
  if (references(original) !== references(edit)) return false;
  const attribution = text => (text.toLowerCase().match(/\b(?:said|says?|claimed|believes?|believed|indicated|according to|argued|seems?|appears?)\b/g) || []).join('|');
  if (attribution(original) !== attribution(edit)) return false;
  const markers = text => (text.match(/\b(?:first|second|third|last|half|twice|nearly|about|around|before|after|during|between|until|unless|without|possible|likely|once|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|hundred|thousand)\b|\d+(?:[.:,]\d+)*(?:%|\s*(?:am|pm)\b)?/gi) || []).map(x=>x.toLowerCase()).join('|');
  return markers(original) === markers(edit);
}

function question(text, original) {
  if (/^When /.test(text) && !/\b(?:at|during|on|in|yesterday|tomorrow|last|next|today|until|before|after)\b/i.test(original)) return false;
  if (/^(?:this|that|these|those|they|it|such|so|then|but|however|instead|yet)\b/i.test(original)) return false;
  if (!text || text.length > 90 || !/^(?:Who|What|Where|When|Which|How|Why|Can|Could|Did|Do|Does|Is|Are|Was|Were|Will|Would|Should) [\p{L} ,’'-]+\?$/u.test(text)) return false;
  if (/\b(?:not|never|no|always|best|worst|must|obvious|clearly)\b/i.test(text)) return false;
  const a = content(text);
  const shared = overlap(a,content(original));
  return shared >= 1 && shared >= a.size * 0.67;
}

function proseOptions(text) {
  const forms = new Set([text]);
  const add = (pattern, replacement) => forms.add(text.replace(pattern,replacement));
  // Move a trailing time adjunct only on a simple single-clause statement.
  add(/^(The|A|An|We|I|They|He|She|My|Our) ([^,;:.]+) ((?:last|next|this) (?:week|month|year|night|morning|summer|winter|spring|autumn)|yesterday|today|tomorrow|at (?:sunrise|sunset|dawn|dusk|noon|midnight)|on (?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)s?)\.$/,
    (_,start,body,time) => /\b(?:not|and|or|if|to|when|until|before|after|said|that|who|which)\b|n't\b/i.test(body)
      ? text : time[0].toUpperCase()+time.slice(1)+', '+(start==='I' ? start : start.toLowerCase())+' '+body+'.');
  // Keep independent clauses together or let a contrast start a new sentence.
  add(/, (but|yet|so) (the |we |they |he |she |it |you |[a-z]+s )/i,
    (_,link,subject) => '. ' + link[0].toUpperCase() + link.slice(1) + ' ' + subject);
  add(/^(When|If|Once|To|After|Before) ([^,]+), ([a-z][^,.]+)\.$/,
    (_,link,phrase,main) => /\b(?:not|no|never|unless|if|because|when|then|instead|they|it)\b|n't\b/i.test(main + ' ' + phrase)
      ? text : main[0].toUpperCase()+main.slice(1)+' '+link.toLowerCase()+' '+phrase+'.');
  add(/^(I|We|They|You|He|She|It) (have|will|are|am|has|is|had) (?!not\b)([a-z]+ )/,
    (_,subject,verb,word) => {
      if (['have','had','has'].includes(verb) && !/^(?:been|done|seen|made|gone|taken|[a-z]+ed) /.test(word)) return _;
      const suffix = {have:'ve',will:'ll',are:'re',am:'m',has:'s',is:'s',had:'d'}[verb];
      return subject+"'"+suffix+' '+word;
    });
  add(/\b(could|would|should|might|must|did|does|do|is|are|was|were|have|has|had)n['’]t\b/g, '$1 not');
  add(/^(However|Nevertheless), /, 'But ');
  add(/^(But|Yet) ([a-z])/, 'However, $2');
  add(/^(Please )([a-z]+) ([^,.]+)\.$/, (_,please,verb,object) =>
    /^(?:do|be|keep|wait|note|remember|consider|avoid)$/.test(verb) ? text :
    verb[0].toUpperCase() + verb.slice(1) + ' ' + object + ', please.');
  return [...forms];
}

// Try a change of sentence boundaries without moving facts between claims.
// Do not combine a time or condition with an unrelated instruction.
function joins(parts) {
  const options = [];
  for (let i = 1; i < parts.length; i++) {
    const a = parts[i-1].trimEnd();
    const b = parts[i].trimEnd();
    if (a.length+b.length > 175 || !a.endsWith('.') || !b.endsWith('.') ||
        /[,;:]|\b(?:before|after|while|because|when|until|although|unless|if|so|but|and|or|except)\b/i.test(a+' '+b)) continue;
    if (!/^(?:The|This|They|It|We|He|She|I|You|These|There|A|An|My|Our|Their|Those|Your)\b/.test(b)) continue;
    const clause = b.startsWith('I ') ? b : b[0].toLowerCase()+b.slice(1);
    const copy = parts.slice();
    copy.splice(i-1,2,a.slice(0,-1)+', and '+clause+parts[i].slice(b.length));
    options.push(copy.join(''));
  }
  return options;
}

function candidates(source, selected, proposals) {
  const rows = sentenceRows(source);
  const prior = sentenceRows(selected);
  const questions = [];
  const groups = rows.map(({key,text}, index) => {
    const forms = new Set([text]);
    const lead = proposals?.[key+'Lead'];
    if (typeof lead === 'string' && question(lead.trim(), text)) questions.push({index, lead:lead.trim()});
    const choices = [proposals?.[key+'Shift'], proposals?.[key+'Plain']];
    if (rows.length === prior.length) choices.push(prior[index].text);
    for (const edit of choices) {
      if (typeof edit === 'string' && supported(text,edit.trim())) forms.add(edit.trim());
    }
    for (const form of [...forms]) {
      for (const next of [contractions(form), concise(form)]) {
        if (supported(text,next)) forms.add(next);
      }
    }
    for (const form of [...forms]) for (const option of proseOptions(form)) forms.add(option);
    return [...forms];
  });
  const output = new Set();
  const total = groups.reduce((n,g)=>n*g.length,1);
  const rounds = Math.min(total, Math.floor(MAX_CANDIDATES / (questions.length + 1)));
  for (let i=0; i<rounds; i++) {
    // Sample across all sentence positions even when total is a multiple
    // of rounds, instead of always selecting the same first sentence.
    let k = total === rounds ? i : Math.floor(((i * 0.61803398875) % 1) * total);
    const parts = groups.map((forms,j) => {
      const sentence = forms[k % forms.length];
      k = Math.floor(k/forms.length);
      return sentence + rows[j].gap;
    });
    output.add(parts.join(''));
    if (i<12) for (const draft of joins(parts)) output.add(draft);
    for (const {index,lead} of questions) {
      const draft = parts.slice();
      draft[index] = lead + ' ' + draft[index];
      output.add(draft.join(''));
    }
  }
  output.delete(source);
  output.delete(selected);
  return [...output].slice(0,MAX_CANDIDATES);
}

async function search(source, prior, score, engine, signal, progress) {
  if (!prior.scores || prior.scores[2][0] < 20 || source.length > MAX_LENGTH ||
      /[\r\n\x60]|https?:|[“”"‘]|(?:^|\s)'|[()[\]]/.test(source) || literalSpans(source).length) return prior;
  const rows = sentenceRows(source);
  if (!rows.length || rows.length > 6 || !/[a-z]{3}/i.test(source)) return prior;
  signal.throwIfAborted();
  const entries = Object.fromEntries(rows.map(({key,text})=>[key,text]));
  progress({stage:'alternatives'});
  const proposals = await engine.explore(source, entries, signal);
  const options = candidates(source, prior.text, proposals);
  const accepted = [];
  const [first, second] = prior.scores[2];
  for (let i=0; i<options.length; i+=BATCH) {
    signal.throwIfAborted();
    progress({stage:'compare'});
    const texts = options.slice(i,i+BATCH);
    const scores = await score(texts);
    scores.forEach(([a,b],j)=>{
      if (Number.isFinite(a) && Number.isFinite(b) && a < first && b <= second) accepted.push({text:texts[j],scores:[a,b]});
    });
  }
  if (!accepted.length) return prior;
  accepted.sort((a,b) => a.scores[0]-b.scores[0]);
  const top = accepted.slice(0,source.length > 500 ? 1 : 3);
  const pairs = Object.fromEntries(top.map(({text},i)=>['p'+i,{original:source,revision:text}]));
  signal.throwIfAborted();
  progress({stage:'meaning'});
  const checked = await engine.review(source,pairs,signal);
  signal.throwIfAborted();
  const choice = top.find((_,i)=>checked?.['p'+i] === '');
  if (!choice) return prior;
  const pair = values => values.map(n=>n.toFixed(2)).join(' / ');
  return {...prior, text:choice.text, scores:[...prior.scores.slice(0,2),choice.scores],
    count:prior.count + options.length, detail:'ChatGPT / GPT-2 detector scores (0–100). Original ' +
      pair(prior.scores[0]) + '. Before additional review ' + pair(prior.scores[2]) + '. Selected ' + pair(choice.scores) + '.'};
}
async function improve(source, prior, score, engine, signal, progress = () => {}) {
  signal.throwIfAborted();
  try {
    return await search(source,prior,score,engine,signal,progress);
  } catch (error) {
    signal.throwIfAborted();
    return {...prior, detail:prior.detail + ' Additional review was unavailable. Previous wording retained.'};
  }
}
module.exports = {improve,candidates,supported};
