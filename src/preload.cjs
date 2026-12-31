const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function call(channel, ...args) {
  const response = await ipcRenderer.invoke(channel, ...args);
  if (response.error) throw new Error(response.error);
  return response.value;
}

contextBridge.exposeInMainWorld('parasoft', {
  modelStatus: () => call('model:status'),
  prepareModel: id => call('model:prepare', id),
  copy: text => call('document:copy', text),
  openDocument: () => call('document:open'),
  dropDocument: file => call('document:drop', webUtils.getPathForFile(file)),
  saveDocument: (text, format, name, operation) => call('document:save', text, format, name, operation),
  polish: text => call('document:polish', text),
  review: (original, result) => call('document:review', original, result),
  rewrite: (text, compareScores) => call('rewrite:start', text, compareScores),
  cancel: () => call('operation:cancel'),
  onProgress: callback => ipcRenderer.on('rewrite:progress', (_event, update) => callback(update)),
  onModelChanged: callback => ipcRenderer.on('model:changed', (_event, status) => callback(status))
});
