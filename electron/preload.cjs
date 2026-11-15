const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mikfx', {
  platform: process.platform,
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  setAutostart: (on) => ipcRenderer.invoke('autostart:set', on),
  obsCollections: () => ipcRenderer.invoke('obs:collections'),
  reportBypass: (v) => ipcRenderer.send('bypass:state', v),
  reportLang: (l) => ipcRenderer.send('lang:set', l),
  onToggleBypass: (cb) => ipcRenderer.on('toggle-bypass', () => cb()),
  loadState: () => ipcRenderer.sendSync('state:load'),
  saveState: (json) => ipcRenderer.send('state:save', json),
});
