const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('micdeck', {
  platform: process.platform,
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  setAutostart: (on) => ipcRenderer.invoke('autostart:set', on),
  obsCollections: () => ipcRenderer.invoke('obs:collections'),
  reportBypass: (v) => ipcRenderer.send('bypass:state', v),
  reportLang: (l) => ipcRenderer.send('lang:set', l),
  onToggleBypass: (cb) => ipcRenderer.on('toggle-bypass', () => cb()),
  loadState: () => ipcRenderer.sendSync('state:load'),
  appInfo: () => ipcRenderer.sendSync('app:info'),
  setHotkeys: (h) => ipcRenderer.invoke('hotkeys:set', h),
  onHotkey: (cb) => ipcRenderer.on('hotkey', (_e, action) => cb(action)),
  onToggleMute: (cb) => ipcRenderer.on('toggle-mute', () => cb()),
  reportMute: (v) => ipcRenderer.send('mute:state', v),
  notify: (text) => ipcRenderer.send('notify', String(text)),
  openExternal: (url) => ipcRenderer.send('open-external', String(url)),
  saveState: (json) => ipcRenderer.send('state:save', json),
  setTheme: (name) => ipcRenderer.send('theme:set', String(name)),
});
