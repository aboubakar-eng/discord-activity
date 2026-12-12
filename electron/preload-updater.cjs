const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('presenceUpdater', {
  onProgress: (cb) => {
    const listener = (_event, data) => cb(data);
    ipcRenderer.on('updater:progress', listener);
    return () => ipcRenderer.removeListener('updater:progress', listener);
  },
  skipUpdate: () => ipcRenderer.send('updater:skip'),
});
