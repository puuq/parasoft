const $ = id => document.getElementById(id);
const source = $('source');
const result = $('result');
const notice = $('notice');
const bridge = window.parasoft;
const modelStatus = $('model-status');
const downloadDialog = $('download-dialog');
const reviewDialog = $('review-dialog');
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
let models = null;
let operation = '';
let documentName = '';
let openedPdfText = '';
let resultOrigin = '';
let resultKind = '';
let resultEdited = false;
let reviewNotes = [];

function countWords(text) {
  let count = 0;
  for (const word of segmenter.segment(text)) {
    if (word.isWordLike) count += 1;
  }
  return `${count.toLocaleString()} ${count === 1 ? 'word' : 'words'}`;
}

function render() {
  const busy = Boolean(operation);
  const rewriting = operation === 'rewrite';
  const working = rewriting || operation === 'download';
  const hasSource = Boolean(source.value.trim());
  const hasResult = Boolean(result.value.trim());
  $('polish').disabled = busy || !hasSource;
  $('rewrite').disabled = busy || !hasSource;
  $('compare-control').hidden = !models?.scoring;
  $('compare').disabled = busy;
  $('rewrite-label').textContent = rewriting ? 'Rewriting…' : 'Rewrite';
  $('open-file').disabled = busy;
  $('clear').disabled = busy || !source.value;
  $('join-wraps').hidden = !/\S[ \t]*\n[ \t]*\S/.test(source.value);
  $('join-wraps').disabled = busy;
  $('copy-result').disabled = busy || !hasResult;
  $('export').disabled = busy || !hasResult;
  $('format').disabled = busy;
  $('progress').hidden = !working;
  $('cancel').hidden = !working;
  $('cancel').textContent = operation === 'download' ? 'Pause' : 'Cancel';
  modelStatus.disabled = busy || !models || Boolean(models.active);
  source.readOnly = busy;
  result.readOnly = busy || !resultOrigin;
  $('result-empty').hidden = hasResult || rewriting;
  $('source-count').textContent = countWords(source.value);
  $('result-count').textContent = countWords(result.value);
  let state = '';
  $('result-review').hidden = !resultOrigin || rewriting;
  $('result-review').disabled = busy;
  if (hasResult && !rewriting) {
    if (source.value !== resultOrigin) state = 'Original changed';
    else state = resultEdited ? 'Edited' : 'Ready to export';
  }
  $('result-status').hidden = !state;
  $('result-status').textContent = state;
}

function showNotice(message, error = false) {
  notice.textContent = message;
  notice.title = message;
  notice.classList.toggle('error', error);
}

function setModelStatus(status) {
  models = status;
  const active = status.models.find(model => model.id === status.active);
  modelStatus.textContent = active ? `${active.name} ready` : 'Set up Rewrite';
  modelStatus.classList.toggle('ready', Boolean(active));
  render();
}

function gigabytes(size) {
  return (size / 1e9).toFixed(1) + ' GB';
}

async function chooseModel() {
  const { id, name, size, memory } = models.models[0];
  $('model-file').textContent = name + ' · ' + gigabytes(size);
  $('model-memory').textContent = memory + ' GB RAM recommended. This PC has ' + models.memory + ' GB.';
  $('model-memory').classList.toggle('caution', models.memory < memory - 1);
  downloadDialog.returnValue = 'cancel';
  const closed = new Promise(resolve => downloadDialog.addEventListener('close', resolve, { once: true }));
  downloadDialog.showModal();
  await closed;
  return downloadDialog.returnValue === 'download' ? id : null;
}

function startProgress(name, message) {
  operation = name;
  $('cancel').disabled = false;
  $('progress-bar').removeAttribute('value');
  $('progress-text').textContent = message;
  showNotice('');
  render();
}

// Returns true once a model is downloaded and selected.
async function setUpModel() {
  if (operation || !models) return false;
  operation = 'choose';
  render();
  try {
    const id = await chooseModel();
    if (!id) return false;
    startProgress('download', 'Preparing…');
    const { canceled } = await bridge.prepareModel(id);
    showNotice(canceled ? 'Download paused. It will continue from here next time.' : 'Rewrite is ready.');
    return !canceled;
  } catch (error) {
    showNotice(error.message, true);
    return false;
  } finally {
    operation = '';
    render();
  }
}

async function loadDocument(read) {
  if (operation) return;
  operation = 'open';
  showNotice('');
  render();
  try {
    const document = await read();
    if (document) {
      if ((source.value || result.value) && !window.confirm('Replace the current draft and result with this document?')) return;
      documentName = document.name;
      openedPdfText = document.format === 'pdf' ? document.text : '';
      source.value = document.text;
      $('source-name').textContent = document.name;
      result.value = '';
      resultOrigin = '';
      resultKind = '';
      resultEdited = false;
      reviewNotes = [];
      showNotice(document.warning || `${document.format.toUpperCase()} imported`);
    }
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    operation = '';
    render();
    source.focus();
  }
}

function openDocument() {
  return loadDocument(() => bridge.openDocument());
}

function setResult(response, original, kind) {
  result.value = response.text;
  resultOrigin = original;
  resultKind = kind;
  resultEdited = false;
  reviewNotes = response.notes;
}

async function polish() {
  if (operation || !source.value.trim()) return;
  const original = source.value;
  operation = 'polish';
  showNotice('');
  render();
  try {
    const response = await bridge.polish(original);
    setResult(response, original, 'polish');
    showNotice(response.changed ? 'Polish complete.' : 'No automatic edits found.');
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    operation = '';
    render();
  }
}

async function rewrite() {
  if (operation || !models || !source.value.trim()) return;
  if (!models.active && !await setUpModel()) return;
  const original = source.value;
  const previous = result.value;
  startProgress('rewrite', 'Preparing…');
  try {
    const comparison = models.scoring && $('compare').checked;
    const response = await bridge.rewrite(original, comparison);
    if (response.canceled) {
      result.value = previous;
      showNotice('Rewrite canceled.');
    } else if (response.text === original && !response.failed && previous && resultOrigin === original && (!comparison || resultEdited)) {
      // Nothing changed, so keep the polished or edited result already on screen.
      result.value = previous;
      showNotice('Rewrite found no safe edits, so your current result was kept.');
    } else {
      setResult(response, original, 'rewrite');
      showNotice(response.failed
        ? 'Rewrite finished, but some sections were left as written. See Review changes.'
        : comparison ? (response.text === original ? 'Original kept. See Review changes for scores.' : 'See Review changes for local scores.')
        : response.text === original ? 'Rewrite found no safe edits to make.' : 'Rewrite complete.');
    }
  } catch (error) {
    result.value = previous;
    showNotice(error.message, true);
  } finally {
    operation = '';
    render();
  }
}

async function exportResult() {
  if (operation || !result.value.trim()) return;
  operation = 'export';
  showNotice('');
  render();
  try {
    const file = await bridge.saveDocument(result.value, $('format').value, documentName, resultKind);
    if (file) showNotice(`Saved ${file}`);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    operation = '';
    render();
  }
}

$('open-file').addEventListener('click', openDocument);
$('polish').addEventListener('click', polish);
$('rewrite').addEventListener('click', rewrite);
$('export').addEventListener('click', exportResult);
modelStatus.addEventListener('click', setUpModel);

const holdsFiles = event => event.dataTransfer?.types.includes('Files');
document.addEventListener('dragover', event => {
  if (!holdsFiles(event)) return;
  event.preventDefault();
  const allowed = !operation && !downloadDialog.open && !reviewDialog.open;
  event.dataTransfer.dropEffect = allowed ? 'copy' : 'none';
  document.body.classList.toggle('dropping', allowed);
});
document.addEventListener('dragleave', event => {
  if (!event.relatedTarget) document.body.classList.remove('dropping');
});
document.addEventListener('drop', event => {
  if (!holdsFiles(event)) return;
  event.preventDefault();
  document.body.classList.remove('dropping');
  if (downloadDialog.open || reviewDialog.open) return;
  const [file] = event.dataTransfer.files;
  if (file) loadDocument(() => bridge.dropDocument(file));
});

function renderReviewText(id, changes, side) {
  const pane = $(id);
  const fragment = document.createDocumentFragment();
  for (const part of changes) {
    if (part[side === 'original' ? 'added' : 'removed']) continue;
    if (part.added || part.removed) {
      const highlight = document.createElement(part.added ? 'ins' : 'del');
      highlight.textContent = part.value;
      fragment.append(highlight);
    } else fragment.append(part.value);
  }
  pane.replaceChildren(fragment);
  pane.scrollTop = 0;
}

function reviewItems(id, entries) {
  $(id).replaceChildren(...entries.map(text => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
}

$('result-review').addEventListener('click', async () => {
  if (operation || !resultOrigin) return;
  operation = 'review';
  render();
  try {
    const { changes, detailed, missingCitations, removedNumbers, addedNumbers } = await bridge.review(source.value, result.value);
    $('review-description').textContent = source.value === result.value ? 'Both versions have the same text.'
      : detailed ? 'Removed text is marked in Original. Added text is marked in Result.'
        : 'This comparison is large. Both versions are shown with the changed text grouped together.';
    const alerts = [];
    if (missingCitations.length) alerts.push('Missing citations in Result · ' + missingCitations.join(' · '));
    if (removedNumbers.length || addedNumbers.length) {
      const values = [];
      if (removedNumbers.length) values.push('removed ' + removedNumbers.join(', '));
      if (addedNumbers.length) values.push('added ' + addedNumbers.join(', '));
      alerts.push('Numbers changed · ' + values.join(' · '));
    }
    reviewItems('review-alerts', alerts);
    $('review-alerts').hidden = !alerts.length;
    renderReviewText('review-original', changes, 'original');
    renderReviewText('review-result', changes, 'result');
    const notes = source.value === resultOrigin && !resultEdited ? reviewNotes : [];
    $('review-retained').hidden = !notes.length;
    $('review-retained').open = notes.some(note => note.detail.includes('detector scores'));
    $('review-retained-label').textContent = resultKind === 'polish' ? 'Polish suggestions' : 'Rewrite notes and local scores';
    reviewItems('review-notes', notes.map(({ paragraph, detail }) => 'Paragraph ' + paragraph + '. ' + detail));
    reviewDialog.showModal();
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    operation = '';
    render();
  }
});
$('cancel').addEventListener('click', async () => {
  $('cancel').disabled = true;
  $('progress-text').textContent = operation === 'download' ? 'Pausing…' : 'Canceling…';
  try {
    await bridge.cancel();
  } catch (error) {
    showNotice(error.message, true);
  }
});
$('clear').addEventListener('click', () => {
  source.value = '';
  documentName = '';
  openedPdfText = '';
  $('source-name').textContent = 'Untitled draft';
  showNotice('');
  render();
  source.focus();
});
$('copy-result').addEventListener('click', async () => {
  try {
    await bridge.copy(result.value);
    showNotice('Result copied.');
  } catch (error) {
    showNotice(error.message, true);
  }
});

function insertSourceText(text) {
  const { selectionStart, selectionEnd } = source;
  // Chromium's insertText keeps this edit in the textarea's native undo history.
  if (!document.execCommand('insertText', false, text)) {
    source.setRangeText(text, selectionStart, selectionEnd, 'end');
    render();
  }
}

$('join-wraps').addEventListener('click', () => {
  if (source.readOnly) return;
  const { selectionStart, selectionEnd, value } = source;
  const start = selectionStart === selectionEnd ? 0 : selectionStart;
  const end = selectionStart === selectionEnd ? value.length : selectionEnd;
  const selected = value.slice(start, end);
  const reflowed = reflowPastedText(selected, openedPdfText, { joinWithinParagraph: true });
  if (selected === reflowed) {
    showNotice('No wrapped lines found in this selection.');
    return;
  }
  source.focus();
  source.setSelectionRange(start, end);
  insertSourceText(reflowed);
  showNotice('');
});

source.addEventListener('paste', event => {
  if (source.readOnly || !event.clipboardData) return;
  const text = event.clipboardData.getData('text/plain');
  if (!text) return;
  const reflowed = reflowPastedText(text, openedPdfText);
  const { selectionStart, selectionEnd, maxLength } = source;
  if (reflowed.length + source.value.length - (selectionEnd - selectionStart) > maxLength) {
    event.preventDefault();
    showNotice('The paste would exceed 250,000 characters. Try a smaller selection.', true);
    return;
  }
  if (text.replace(/\r\n?/g, '\n') === reflowed) return;
  event.preventDefault();
  insertSourceText(reflowed);
});
source.addEventListener('input', render);
result.addEventListener('input', () => {
  resultEdited = true;
  render();
});
document.addEventListener('keydown', event => {
  if (!event.ctrlKey || event.altKey || event.repeat || downloadDialog.open || reviewDialog.open) return;
  const commands = { o: openDocument, Enter: event.shiftKey ? rewrite : polish, s: exportResult };
  if (!Object.hasOwn(commands, event.key)) return;
  event.preventDefault();
  commands[event.key]();
});

bridge.onProgress(update => {
  if (!['rewrite', 'download'].includes(operation) || $('cancel').disabled) return;
  const bar = $('progress-bar');
  const detail = $('progress-text');
  if (update.stage === 'preview') {
    result.value = update.text;
    render();
  } else if (update.stage === 'download') {
    bar.value = update.fraction;
    detail.textContent = `Downloading · ${gigabytes(update.fraction * update.size)} of ${gigabytes(update.size)}`;
  } else if (update.stage === 'verify') {
    bar.removeAttribute('value');
    detail.textContent = 'Checking the download…';
  } else if (update.stage === 'load') {
    bar.removeAttribute('value');
    detail.textContent = 'Loading local model…';
  } else if (update.stage === 'compare') {
    detail.textContent = 'Comparing edits locally…';
  } else if (update.stage === 'alternatives') {
    detail.textContent = 'Trying other sentence structures…';
  } else if (update.stage === 'meaning') {
    detail.textContent = 'Checking meaning against the original…';
  } else if (update.stage === 'retry') {
    detail.textContent = 'Trying a second edit…';
  } else if (update.stage === 'merge') {
    detail.textContent = 'Checking repeated ideas…';
  } else {
    bar.value = (update.current - 1) / update.total;
    if (update.total === 1) bar.removeAttribute('value');
    detail.textContent = update.total > 1 ? `Paragraph ${update.current} of ${update.total}` : 'Rewriting locally…';
  }
});
bridge.onModelChanged(setModelStatus);
bridge.modelStatus().then(setModelStatus).catch(error => {
  modelStatus.textContent = 'Model status unavailable';
  showNotice(error.message, true);
});
render();
