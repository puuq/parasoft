const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, ...args) {
  const response = await ipcRenderer.invoke(channel, ...args);
  if (response.error) throw new Error(response.error);
  return response.value;
}

contextBridge.exposeInMainWorld('parasoft', {
  modelReady: () => call('model:status'),
  copy: text => call('document:copy', text),
  openDocument: () => call('document:open'),
  saveDocument: (text, format, name, operation) => call('document:save', text, format, name, operation),
  polish: text => call('document:polish', text),
  review: (original, result) => call('document:review', original, result),
  rewrite: (text, download) => call('rewrite:start', text, download),
  cancel: () => call('operation:cancel'),
  onProgress: callback => ipcRenderer.on('rewrite:progress', (_event, update) => callback(update)),
  onModelReady: callback => ipcRenderer.on('model:ready', () => callback())
});
