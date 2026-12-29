const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('equilibragrow', {
  loadState: () => ipcRenderer.invoke('equilibragrow:load-state'),
  saveState: (state) => ipcRenderer.invoke('equilibragrow:save-state', state),
  loadSettings: () => ipcRenderer.invoke('equilibragrow:load-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('equilibragrow:save-settings', settings),
  exportFile: (options) => ipcRenderer.invoke('equilibragrow:export-file', options),
  importFile: () => ipcRenderer.invoke('equilibragrow:import-file'),
  openDataFolder: () => ipcRenderer.invoke('equilibragrow:open-data-folder'),
  aiComplete: (options) => ipcRenderer.invoke('equilibragrow:ai-complete', options),
  appInfo: () => ipcRenderer.invoke('equilibragrow:app-info'),
  authSession: () => ipcRenderer.invoke('equilibragrow:auth-session'),
  authRegister: (payload) => ipcRenderer.invoke('equilibragrow:auth-register', payload),
  authLogin: (payload) => ipcRenderer.invoke('equilibragrow:auth-login', payload),
  authLogout: () => ipcRenderer.invoke('equilibragrow:auth-logout'),
});
