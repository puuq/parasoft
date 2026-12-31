const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net } = require('electron');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir, totalmem } = require('node:os');
const { basename, join } = require('node:path');
const { FORMATS, MAX_TEXT, importDocument, validateText, createDocx, printHtml } = require('./documents.cjs');
const { MODELS, LocalEngine, findModel, downloadModel } = require('./rewrite.cjs');
const { copyedit } = require('./copyedit.cjs');
const { existsSync } = require('node:fs');
const { openScorer, compare } = require('./compare.cjs');
const { improve } = require('./generalize.cjs');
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
    const runtimeFolder = app.isPackaged ? join(process.resourcesPath, 'llama') : join(__dirname, '../vendor/llama');
    const scoringPath = join(runtimeFolder, '..', 'scoring', 'scoring.exe');
    engine = new LocalEngine(join(runtimeFolder, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'));

    const activeModel = () => findModel(modelFolder);
    const modelStatus = async () => ({
      scoring: existsSync(scoringPath),
      active: await activeModel(),
      memory: Math.round(totalmem() / 2 ** 30),
      models: await Promise.all(Object.entries(MODELS).map(async ([id, { label, name, size, memory }]) => ({
        id, label, name, size, memory, ready: await findModel(modelFolder, id) === id
      })))
    });
    const prepareModel = async (id, signal) => {
      if (!Object.hasOwn(MODELS, id)) throw new Error('Unknown rewrite model.');
      const progress = fraction => notify('rewrite:progress', { stage: 'download', fraction, size: MODELS[id].size });
      await downloadModel(modelFolder, MODELS[id], net.fetch, progress, signal, {
        verifying: () => notify('rewrite:progress', { stage: 'verify' })
      });
      notify('model:changed', await modelStatus());
    };
    const exclusive = async task => {
      if (active) throw new Error('ParaSoft is already working on something. Wait for it to finish or cancel it.');
      active = new AbortController();
      const { signal } = active;
      try {
        return await task(signal);
      } catch (error) {
        if (signal.aborted) return { canceled: true };
        throw error;
      } finally {
        active = null;
      }
    };

    protectedHandler('model:status', modelStatus);
    protectedHandler('model:prepare', id => exclusive(async signal => {
      await prepareModel(id, signal);
      return {};
    }));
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
    protectedHandler('document:drop', path => {
      if (typeof path !== 'string' || !path) throw new Error('Drop a PDF, DOCX, or TXT file.');
      return importDocument(path);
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
    protectedHandler('rewrite:start', (text, compareScores) => {
      validateText(text);
      return exclusive(async signal => {
        const id = await activeModel();
        if (!id) throw new Error('Download a local model to start rewriting.');
        engine.use(join(modelFolder, MODELS[id].file));
        notify('rewrite:progress', { stage: 'load' });
        let scorer;
        try {
          await engine.start(signal);
          const progress = detail => notify('rewrite:progress', detail);
          const select = compareScores === true ? async (original, draft) => {
            scorer ??= openScorer(scoringPath, signal);
            const prior = await compare(original, draft, scorer.score);
            return improve(original, prior, scorer.score, engine, signal, progress);
          } : undefined;
          return await copyedit(text, engine, signal, progress, select);
        } finally {
          scorer?.close();
          engine.rest();
        }
      });
    });
    createWindow();
  });
}

app.on('before-quit', () => {
  active?.abort();
  engine?.stop();
});
app.on('window-all-closed', () => app.quit());
