const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net } = require('electron');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { basename, join } = require('node:path');
const { FORMATS, MAX_TEXT, importDocument, validateText, createDocx, printHtml } = require('./documents.cjs');
const { MODEL, LocalEngine, modelReady, downloadModel } = require('./rewrite.cjs');
const { copyedit } = require('./copyedit.cjs');
const { polishText } = require('./polish.cjs');
const { reviewChanges } = require('./review.cjs');

let window;
let engine;
let active;

function createWindow() {
  window = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 850,
    minHeight: 620,
    backgroundColor: '#090f17',
    title: 'ParaSoft',
    icon: join(__dirname, '../assets/icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0c1522', symbolColor: '#b9ccdf', height: 41 },
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('context-menu', (_event, params) => {
    if (params.isEditable) {
      Menu.buildFromTemplate([
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll }
      ]).popup({ window });
    }
  });
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window.once('ready-to-show', () => window.show());
  window.loadFile(join(__dirname, 'ui/index.html'));
}

function notify(event, detail) {
  if (!window?.isDestroyed()) window?.webContents.send(event, detail);
}

function protectedHandler(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame) {
      return { error: 'This request did not come from ParaSoft.' };
    }
    try {
      return { value: await handler(...args) };
    } catch (error) {
      return { error: error?.message || 'That operation could not be completed.' };
    }
  });
}

async function createPdf(text) {
  const folder = await mkdtemp(join(tmpdir(), 'parasoft-pdf-'));
  let printWindow;
  try {
    const file = join(folder, 'print.html');
    await writeFile(file, printHtml(text), 'utf8');
    printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    await printWindow.loadFile(file);
    return await printWindow.webContents.printToPDF({ preferCSSPageSize: true });
  } finally {
    printWindow?.destroy();
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    const modelFolder = join(app.getPath('userData'), 'models');
    const modelPath = join(modelFolder, MODEL.file);
    const runtimeFolder = app.isPackaged ? join(process.resourcesPath, 'llama') : join(__dirname, '../vendor/llama');
    engine = new LocalEngine(join(runtimeFolder, 'llama-server.exe'), modelPath);

    protectedHandler('model:status', () => modelReady(modelPath));
    protectedHandler('document:polish', text => polishText(validateText(text)));
    protectedHandler('document:review', (original, result) => {
      if ([original, result].some(text => typeof text !== 'string' || text.length > MAX_TEXT)) {
        throw new Error('Use drafts up to 250,000 characters.');
      }
      return reviewChanges(original, result);
    });
    protectedHandler('document:copy', text => clipboard.writeText(validateText(text)));
    protectedHandler('document:open', async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        title: 'Open a document',
        properties: ['openFile'],
        filters: [{ name: 'Documents', extensions: FORMATS }]
      });
      return canceled ? null : importDocument(filePaths[0]);
    });
    protectedHandler('document:save', async (text, format, sourceName, operation) => {
      validateText(text);
      if (!FORMATS.includes(format)) throw new Error('Choose PDF, DOCX, or TXT.');
      const name = typeof sourceName === 'string' ? basename(sourceName).replace(/\.[^.]+$/, '') : '';
      const sanitized = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').slice(0, 100).trim();
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        title: 'Export rewrite',
        defaultPath: `${sanitized || 'document'}-${operation === 'polish' ? 'polished' : 'rewrite'}.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }]
      });
      if (canceled || !filePath) return null;
      let data = text;
      if (format === 'docx') data = await createDocx(text);
      if (format === 'pdf') data = await createPdf(text);
      await writeFile(filePath, data);
      return basename(filePath);
    });
    protectedHandler('operation:cancel', () => {
      active?.abort();
      engine.stop();
    });
    protectedHandler('rewrite:start', async (text, allowDownload) => {
      validateText(text);
      if (active) throw new Error('A rewrite is already running.');
      active = new AbortController();
      const { signal } = active;
      try {
        if (!await modelReady(modelPath)) {
          if (allowDownload !== true) throw new Error('Download the local model to start rewriting.');
          notify('rewrite:progress', { stage: 'download', fraction: 0 });
          await downloadModel(modelFolder, net.fetch, fraction => {
            notify('rewrite:progress', { stage: 'download', fraction });
          }, signal);
          notify('model:ready', true);
        }
        notify('rewrite:progress', { stage: 'load' });
        await engine.start(signal);
        return await copyedit(text, engine, signal, detail => notify('rewrite:progress', detail));
      } catch (error) {
        if (signal.aborted) return { canceled: true };
        throw error;
      } finally {
        active = null;
      }
    });
    createWindow();
  });
}

app.on('before-quit', () => {
  active?.abort();
  engine?.stop();
});
app.on('window-all-closed', () => app.quit());
