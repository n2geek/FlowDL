const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  checkBinaries: () => ipcRenderer.invoke('check-binaries'),
  downloadBinaries: () => ipcRenderer.invoke('download-binaries'),
  updateYtdlp: () => ipcRenderer.invoke('update-ytdlp'),
  getDefaultDownloadDir: () => ipcRenderer.invoke('get-default-download-dir'),
  selectDownloadDir: () => ipcRenderer.invoke('select-download-dir'),
  getMetadata: (url) => ipcRenderer.invoke('get-metadata', url),
  startDownload: (args) => ipcRenderer.invoke('start-download', args),
  cancelDownload: (taskId) => ipcRenderer.invoke('cancel-download', taskId),
  
  // File operations
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
  showInFolder: (filePath) => ipcRenderer.invoke('show-in-folder', filePath),
  renameFile: (args) => ipcRenderer.invoke('rename-file', args),
  
  // App updates
  checkAppUpdate: () => ipcRenderer.invoke('check-app-update'),
  downloadAppUpdate: (args) => ipcRenderer.invoke('download-app-update', args),
  
  // Ecouteurs d'évènements du Main
  onInitProgress: (callback) => ipcRenderer.on('init-progress', (event, data) => callback(data)),
  onUpdateProgress: (callback) => ipcRenderer.on('update-progress', (event, data) => callback(data)),
  onDownloadProgress: (callback) => ipcRenderer.on('download-progress', (event, data) => callback(data)),
  onDownloadStatus: (callback) => ipcRenderer.on('download-status', (event, data) => callback(data)),
  onDownloadRawLog: (callback) => ipcRenderer.on('download-raw-log', (event, data) => callback(data)),
  onAppUpdateProgress: (callback) => ipcRenderer.on('app-update-progress', (event, data) => callback(data)),
  
  // Nettoyage d'écouteurs
  removeAllListeners: () => {
    ipcRenderer.removeAllListeners('init-progress');
    ipcRenderer.removeAllListeners('update-progress');
    ipcRenderer.removeAllListeners('download-progress');
    ipcRenderer.removeAllListeners('download-status');
    ipcRenderer.removeAllListeners('download-raw-log');
    ipcRenderer.removeAllListeners('app-update-progress');
  }
});
