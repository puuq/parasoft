const $ = id => document.getElementById(id);
const source = $('source');
const result = $('result');
const notice = $('notice');
const bridge = window.parasoft;
const modelStatus = $('model-status');
const downloadDialog = $('download-dialog');
const reviewDialog = $('review-dialog');
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
let ready = false;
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
  const hasSource = Boolean(source.value.trim());
  const hasResult = Boolean(result.value.trim());
  $('polish').disabled = busy || !hasSource;
  $('rewrite').disabled = busy || !hasSource;
  $('rewrite-label').textContent = rewriting ? 'Rewriting…' : 'Rewrite';
  $('open-file').disabled = busy;
  $('clear').disabled = busy || !source.value;
  $('join-wraps').hidden = !/\S[ \t]*\n[ \t]*\S/.test(source.value);
  $('join-wraps').disabled = busy;
  $('copy-result').disabled = busy || !hasResult;
  $('export').disabled = busy || !hasResult;
  $('format').disabled = busy;
  $('progress').hidden = !rewriting;
  $('cancel').hidden = !rewriting;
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

function setModelStatus(available) {
  ready = available;
  modelStatus.textContent = ready ? 'Gemma ready' : 'Gemma optional';
  modelStatus.classList.toggle('ready', ready);
}

async function openDocument() {
  if (operation) return;
  operation = 'open';
  showNotice('');
  render();
  try {
    const document = await bridge.openDocument();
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
  if (operation || !source.value.trim()) return;
  const original = source.value;
  operation = 'rewrite';
  $('cancel').disabled = false;
  $('progress-bar').removeAttribute('value');
  $('progress-text').textContent = 'Preparing…';
  showNotice('');
  render();
  const previous = result.value;
  try {
    let allowDownload = false;
    if (!ready) {
      downloadDialog.returnValue = 'cancel';
      const selection = new Promise(resolve => {
        downloadDialog.addEventListener('close', () => resolve(downloadDialog.returnValue), { once: true });
      });
      downloadDialog.showModal();
      if (await selection !== 'download') return;
      allowDownload = true;
    }
    const response = await bridge.rewrite(original, allowDownload);
    if (response.canceled) {
      result.value = previous;
      showNotice('Rewrite canceled.');
    } else {
      setResult(response, original, 'rewrite');
      showNotice('Rewrite complete.');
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
    $('review-retained').open = false;
    $('review-retained-label').textContent = resultKind === 'polish' ? 'Polish suggestions' : 'Where Rewrite kept original wording';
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
  $('progress-text').textContent = 'Canceling…';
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
  if (operation !== 'rewrite' || $('cancel').disabled) return;
  const bar = $('progress-bar');
  const detail = $('progress-text');
  if (update.stage === 'preview') {
    result.value = update.text;
    render();
  } else if (update.stage === 'download') {
    bar.value = update.fraction;
    detail.textContent = `Downloading model · ${Math.floor(update.fraction * 100)}%`;
  } else if (update.stage === 'load') {
    bar.removeAttribute('value');
    detail.textContent = 'Loading local model…';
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
bridge.onModelReady(() => setModelStatus(true));
bridge.modelReady().then(setModelStatus).catch(error => {
  modelStatus.textContent = 'Model status unavailable';
  showNotice(error.message, true);
});
render();
