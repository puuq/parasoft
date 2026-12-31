const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { phrasing } = require('./phrasing.cjs');
const { structures } = require('./structure.cjs');
const { refinements } = require('./refine.cjs');
const { sentenceRows, protectsContent, protectedPhrases, namedTerms } = require('./copyedit.cjs');

// One offline process per document. Keep the text off the command line and disk.
function openScorer(executable, signal) {
  const child = spawn(executable, [], { windowsHide: true, signal, stdio: ['pipe', 'pipe', 'ignore'] });
  let pending;
  let stopped = false;
  function fail() {
    if (stopped) return;
    stopped = true;
    pending?.reject(new Error('Local comparison failed. Turn off Compare scores to use the initial rewrite.'));
    if (!child.killed && child.exitCode === null && child.pid) child.kill();
  }
  child.on('error', fail);
  child.stdin.on('error', fail);
  child.once('close', fail);
  createInterface({ input: child.stdout }).on('line', line => {
    try { pending?.resolve(JSON.parse(line)); } catch { fail(); }
  });
  return {
    async score(texts) {
      signal.throwIfAborted();
      if (stopped) throw new Error('Local comparison stopped. Try again or turn off Compare scores.');
      const timer = setTimeout(fail, 90000);
      try {
        const rows = await new Promise((resolve, reject) => {
          pending = { resolve, reject };
          if (!child.stdin.writable) return fail();
          child.stdin.write(JSON.stringify(texts) + '\n');
        });
        if (rows.length !== texts.length || rows.some(pair => !Array.isArray(pair) || pair.length !== 2 ||
          pair.some(value => value !== null && (!Number.isFinite(value) || value < 0 || value > 100)))) {
          throw new Error('Invalid local comparison result.');
        }
        return rows;
      } finally { clearTimeout(timer); pending = null; }
    },
    close() { child.kill(); }
  };
}

// Stay conservative when the model assigns an estimate to someone, changes a
// population or drops time units. A better detector score cannot override this.
function equivalent(source, edit) {
  const anchors = /\b(?:participants?|respondents?|expected|estimated|suggests?|reported|working days?|within|at least|up to|approximately|average|only|each|all|some|most|both|still|yet|per|every|later|earlier|more|less|fewer|minutes?|hours?|weeks?|months?|years?)\b|[£€$]/gi;
  const signature = text => (text.match(anchors) || []).map(s => s.toLowerCase().replace(/^suggests$/, 'suggest')).sort().join('|');
  if (/^according to\b/i.test(source) !== /^according to\b/i.test(edit)) return false;
  if (/\bhome\b/i.test(source) && !/\bhome\b/i.test(edit)) return false;
  if (/\bphoto(?:graph)?s?\b/i.test(source) && !/\bphoto(?:graph)?s?\b/i.test(edit)) return false;
  if (/\bavailable\b/i.test(source) && /\bvalid\b/i.test(edit) && !/\bvalid\b/i.test(source)) return false;
  const clockTime = /\bat (?:\d+|five|ten|quarter|twenty|half) (?:past|to)\b/i;
  if (source.match(clockTime)?.[0].toLowerCase() !== edit.match(clockTime)?.[0].toLowerCase()) return false;
  if (/\b(?:required|mandatory|compulsory|obliged)\b/i.test(source) !==
      /\b(?:required|mandatory|compulsory|obliged)\b/i.test(edit)) return false;
  const modals = text => (text.toLowerCase().replace(/['’]ll\b/g, ' will').replace(/['’]d\b/g, ' would')
    .match(/\b(?:must|should|would|will)\b/g) || []).sort().join('|');
  if (modals(source) !== modals(edit) || !intact(source, edit)) return false;
  if (/\b(?:from|between) \d/i.test(source)) {
    const order = text => (text.match(/\d+(?:\.\d+)?/g) || []).join('|');
    if (order(source) !== order(edit)) return false;
  }
  return signature(source) === signature(edit) &&
    protectsContent(source, edit, namedTerms(source), protectedPhrases(source), false);
}

// Only apply fixed copyedits outside quotations, links and inline code.
function concise(text) {
  if (/["“”‘\x60()[\]]|(?:^|\s)'|https?:/i.test(text)) return text;
  return text.replace(/^In order to /, 'To ')
    .replace(/^In the event that /, 'If ')
    .replace(/^A total of (\d+ )/, '$1')
    .replace(/^Due to the fact that /, 'Because ')
    .replace(/^Despite the fact that /, 'Although ')
    .replace(/^It is (?:important to note|worth noting) that ([a-z])/, (_, c) => c.toUpperCase())
    .replace(/\bon a daily basis(?=[,.!?]|$)/g, 'daily')
    .replace(/\bmade a decision to\b/g, 'decided to');
}

function contractions(text) {
  if (/["“”‘\x60]|(?:^|\s)'|https?:/i.test(text)) return text;
  if (/\b(?:what|where|when|why|how|who|which)\b/i.test(text) || text.endsWith('?')) return text;
  return text.replace(/\b(did|do|does|is|are|was|were|has|have|had|could|should|would) not (?!only\b|just\b|merely\b|even\b)/g, "$1n't ")
    .replace(/\b(I|[Ww]e|[Yy]ou|[Tt]hey) have (?=(?:been|seen|done|made|\w+ed)\b)/g, "$1've ")
    .replace(/\b(I|[Ww]e|[Yy]ou|[Tt]hey) will (?!not\b)/g, "$1'll ");
}

function optionsFor(source, draft) {
  const rows = sentenceRows(source);
  const edits = sentenceRows(draft);
  const options = new Set([source]);
  if (rows.length !== edits.length || source.length > 2000) return [...options];
  const changes = [];
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].text !== edits[i].text && equivalent(rows[i].text, edits[i].text)) changes.push(i);
  }
  function add(indices) {
    const selected = new Set(indices);
    const candidate = rows.map(({text, gap}, i) => (selected.has(i) ? edits[i].text : text) + gap).join('');
    if (intact(source, candidate)) options.add(candidate);
  }
  add(changes);
  for (const i of changes.slice(0, 5)) {
    add([i]);
    add(changes.filter(index => index !== i));
  }
  for (const candidate of [...options].slice(0, 4)) {
    const lines = sentenceRows(candidate);
    for (const edit of [concise, contractions, text => contractions(concise(text))]) {
      const alternative = lines.map(({text, gap}) => edit(text) + gap).join('');
      if (intact(candidate, alternative)) options.add(alternative);
    }
  }
  return [...options];
}

function intact(source, candidate) {
  const spans = text => text.match(/\([^()]*\)|\[[^\]]*\]|"[^"]*"|“[^”]*”|‘[^’]*’|\x60[^\x60]*\x60|https?:\/\/\S+/gu) || [];
  return JSON.stringify(spans(source)) === JSON.stringify(spans(candidate));
}

// Generate alternatives from individual, reviewed sentences. Only combine
// sentences that still line up with the source. Bound work on long paragraphs.
function combinations(source, draft, limit = 160) {
  const rows = sentenceRows(source);
  const edits = sentenceRows(draft);
  if (rows.length !== edits.length || rows.length > 8 || source.length > 1200) return [];
  const choices = rows.map(({text}, index) => {
    const values = new Set([text]);
    const edit = edits[index].text;
    if (edit !== text && equivalent(text, edit)) values.add(edit);
    for (const value of [...values]) {
      for (const variant of [concise(value), contractions(value), contractions(concise(value))]) {
        if (intact(value, variant)) values.add(variant);
      }
    }
    for (const value of [...values]) {
      for (const variant of phrasing(value)) {
        if (!intact(value, variant)) continue;
        values.add(variant);
        values.add(contractions(variant));
      }
    }
    return [...values];
  });
  const count = choices.reduce((n, list) => n * list.length, 1);
  const candidates = new Set();
  for (let i = 0; i < Math.min(limit, count); i++) {
    let k = Math.floor(i * count / Math.min(limit, count));
    const text = choices.map((list, j) => {
      const value = list[k % list.length];
      k = Math.floor(k / list.length);
      return value + rows[j].gap;
    }).join('');
    if (intact(source, text)) candidates.add(text);
  }
  return [...candidates];
}

function choose(texts, scores) {
  const base = scores[0];
  let winner = 0;
  let best = 0;
  if (!base.includes(null)) {
    for (let i = 1; i < scores.length; i++) {
      if (scores[i].includes(null)) continue;
      const [a, b] = scores[i].map((value, j) => base[j] - value);
      if (a <= 0 || b <= 0) continue;
      const gain = Math.min(a, b) + (a + b) / 4;
      if (gain > best) { best = gain; winner = i; }
    }
  }
  return { text: texts[winner], winner };
}

async function compare(source, draft, score) {
  if (source.length > 2000) return { text: source, detail: 'Original kept. Paragraph exceeds 2,000 characters.' };
  const texts = optionsFor(source, draft);
  // An unsafe draft is still a benchmark, never a fallback candidate.
  const draftIndex = texts.indexOf(draft);
  const scores = await score(draftIndex === -1 ? [...texts, draft] : texts);
  const initial = draftIndex === -1 ? scores.pop() : scores[draftIndex];
  const original = scores[0];
  if (original.includes(null) || initial.includes(null)) {
    return { text: source, detail: 'Original kept. Paragraph exceeds the local score limit.' };
  }
  const first = choose(texts, scores);
  const high = Math.max(...original, ...scores[first.winner], ...initial) > 90;
  const target = original.map((n, i) => Math.min(n, initial[i]));
  function pick() {
    return choose(texts, [target, ...scores.slice(1)]);
  }
  async function extend(candidates) {
    const fresh = candidates.filter(t => !texts.includes(t));
    for (let i = 0; i < fresh.length; i += 12) {
      const batch = fresh.slice(i, i + 12);
      scores.push(...await score(batch));
      texts.push(...batch);
    }
  }
  let result = first;
  if (high) {
    await extend(combinations(source, draft));
    result = pick();
  }
  if (high && !result.winner && draftIndex !== -1 && initial.every((value, i) => value < original[i])) {
    result = { text: draft, winner: draftIndex };
  }
  const previous = scores[result.winner];
  if (previous[0] >= 20 && (result.winner || source === draft)) {
    const numbers = text => (text.match(/[£€$]?\d+(?:[.,]\d+)*%?/g) || []).join('|');
    const quantities = numbers(source);
    await extend([...new Set(structures(source, result.text))].filter(t =>
      intact(source, t) && numbers(t) === quantities));
    for (let i = 1; i < scores.length; i++) {
      const [chat, other] = scores[i];
      if (chat === null || other === null || chat >= scores[result.winner][0] || other > previous[1]) continue;
      if (chat < target[0] && other < target[1]) result = {text: texts[i], winner: i};
    }
  }
  // Compare against the actual Priority selection, including structural
  // edits. A gain on the first detector cannot offset a rise on the second.
  const priority = scores[result.winner];
  const priorityText = result.text;
  if (priority[0] >= 20) {
    const candidates = refinements(priorityText).filter(t => intact(source, t));
    await extend(candidates);
    for (const text of candidates) {
      const i = texts.indexOf(text);
      const [chat, other] = scores[i];
      if (chat === null || other === null || other > priority[1] || chat >= scores[result.winner][0]) continue;
      if (chat < target[0] && other < target[1]) result = {text, winner: i};
    }
  }
  const final = scores[result.winner];
  const improved = final.every((n, i) => n < target[i]);
  const format = values => values.map(n => n.toFixed(2)).join(' / ');
  const detail = 'ChatGPT / GPT-2 detector scores (0–100). Original ' + format(original) +
    '. Initial rewrite ' + format(initial) + '. ' +
    (final !== previous ? 'Before restructuring ' + format(previous) + '. ' : '') +
    (final !== priority ? 'Before final edit ' + format(priority) + '. ' : '') +
    (!result.winner ? 'Original kept.' : result.winner === draftIndex ? 'Initial rewrite kept.' : 'Selected ' + format(final) + '.');
  return { ...result, detail, improved, previous, priority, priorityText, scores: [original, initial, final], count: texts.length };
}

module.exports = { openScorer, optionsFor, choose, compare, equivalent, contractions, concise };
