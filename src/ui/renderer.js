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
let resultEdited = false;
let originalNumbers = '';
let reviewNotes = [];

function numberSignature(text) {
  const numbers = text.match(/[−+-]?\d+(?:,\d{3})*(?:\.\d+)?%?/g) || [];
  return [...new Set(numbers.map(number => number.replaceAll(',', '').replace('−', '-')))].sort().join('|');
}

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
  let numbersChanged = false;
  const showReview = hasResult && !rewriting && source.value === resultOrigin && reviewNotes.length > 0;
  $('result-review').hidden = !showReview;
  $('result-review').disabled = busy;
  $('result-review').textContent = `Review ${reviewNotes.length} ${reviewNotes.length === 1 ? 'paragraph' : 'paragraphs'}`;
  if (hasResult && !rewriting) {
    if (source.value !== resultOrigin) state = 'Original changed';
    else if (numberSignature(result.value) !== originalNumbers) {
      state = 'Check changed numbers';
      numbersChanged = true;
    } else if (!showReview) state = resultEdited ? 'Edited' : 'Ready to export';
  }
  $('result-status').hidden = !state;
  $('result-status').textContent = state;
  $('result-status').classList.toggle('review', numbersChanged);
}

function showNotice(message, error = false) {
  notice.textContent = message;
  notice.title = message;
  notice.classList.toggle('error', error);
}

function setModelStatus(available) {
  ready = available;
  modelStatus.textContent = ready ? 'Model ready' : 'Model setup required';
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
      if ((source.value || result.value) && !window.confirm('Replace the current draft and rewrite with this document?')) return;
      documentName = document.name;
      openedPdfText = document.format === 'pdf' ? document.text : '';
      source.value = document.text;
      $('source-name').textContent = document.name;
      result.value = '';
      resultOrigin = '';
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
      result.value = response.text;
      resultOrigin = original;
      originalNumbers = numberSignature(original);
      resultEdited = false;
      reviewNotes = response.notes;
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
    const file = await bridge.saveDocument(result.value, $('format').value, documentName);
    if (file) showNotice(`Saved ${file}`);
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    operation = '';
    render();
  }
}

$('open-file').addEventListener('click', openDocument);
$('rewrite').addEventListener('click', rewrite);
$('export').addEventListener('click', exportResult);
$('result-review').addEventListener('click', () => {
  const items = reviewNotes.map(({ paragraph, detail }) => {
    const item = document.createElement('li');
    item.textContent = `Paragraph ${paragraph}. ${detail}`;
    return item;
  });
  $('review-notes').replaceChildren(...items);
  reviewDialog.showModal();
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
    showNotice('Rewrite copied.');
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
  const commands = { o: openDocument, Enter: rewrite, s: exportResult };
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
