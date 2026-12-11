const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('presenceDesktop', {
  isElectron: true,
  platform: process.platform,
  getAutoLaunch: () => ipcRenderer.invoke('desktop:get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('desktop:set-auto-launch', Boolean(enabled)),
  minimizeToTray: () => ipcRenderer.invoke('desktop:minimize-to-tray'),
  quitApp: () => ipcRenderer.invoke('desktop:quit'),
});
