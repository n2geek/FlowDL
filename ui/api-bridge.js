// FlowDL Tauri v2 IPC Bridge — exposes the exact same `window.api` contract to the original UI.
(function () {
  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core) {
    console.error('Tauri global API not available');
    return;
  }

  const invoke = tauri.core.invoke;
  const listen = tauri.event.listen;
  const unlisteners = [];

  function trackListen(eventName, cb) {
    listen(eventName, (event) => cb(event.payload)).then((fn) => unlisteners.push(fn));
  }

  // Detect platform immediately so macOS traffic-light padding applies before first paint
  invoke('get_platform')
    .then((plat) => {
      window.api.platform = plat;
      if (plat === 'darwin') {
        document.documentElement.classList.add('is-mac');
      } else {
        document.documentElement.classList.add('is-win');
      }
    })
    .catch(() => {});

  window.api = {
    platform: navigator.userAgent.toLowerCase().includes('mac') ? 'darwin' : 'win32',

    // Binaries & yt-dlp updates
    checkBinaries: () => invoke('check_binaries'),
    downloadBinaries: () => invoke('download_binaries'),
    updateYtdlp: () => invoke('update_ytdlp'),

    // Directories
    getDefaultDownloadDir: () => invoke('get_default_download_dir'),
    selectDownloadDir: () => invoke('select_download_dir'),

    // Metadata & downloads
    getMetadata: (url) => invoke('get_metadata', { url }),
    getPlaylistInfo: (url) => invoke('get_playlist_info', { url }),
    startDownload: (args) => invoke('start_download', { args }),
    cancelDownload: (taskId) => invoke('cancel_download', { taskId }),

    // File operations
    openFile: (filePath) => invoke('open_file', { filePath }),
    showInFolder: (filePath) => invoke('show_in_folder', { filePath }),
    renameFile: (args) => invoke('rename_file', { oldPath: args.oldPath, newName: args.newName }),
    deleteFile: (filePath) => invoke('delete_file', { filePath }),
    checkFileExists: (filePath) => invoke('check_file_exists', { filePath }),
    checkExistingFile: (args) =>
      invoke('check_existing_file', {
        title: args.title,
        mode: args.mode,
        format: args.format || null,
        destDir: args.destDir,
        url: args.url || null,
      }),

    // Settings & history
    getSettings: () => invoke('get_settings'),
    saveSettings: (settings) => invoke('save_settings', { settings }),
    getHistory: () => invoke('get_history'),
    addHistoryItem: (item) => invoke('add_history_item', { item }),
    removeHistoryItem: (id) => invoke('remove_history_item', { id }),
    clearHistory: () => invoke('clear_history'),
    getClipboardText: () => invoke('get_clipboard_text'),

    // App version, updates & release notes
    getAppVersion: () => invoke('get_app_version'),
    getPlatformLabel: () => invoke('get_platform_label'),
    getReleaseNotes: () => invoke('get_release_notes'),
    markReleaseNotesSeen: (version) => invoke('mark_release_notes_seen', { version }),
    checkAppUpdate: () => invoke('check_app_update'),
    downloadAppUpdate: (args) =>
      invoke('download_app_update', {
        downloadUrl: args.downloadUrl,
        assetName: args.assetName || null,
      }),

    // Window controls (frameless Windows chrome)
    windowMinimize: () => invoke('window_minimize'),
    windowToggleMaximize: () => invoke('window_toggle_maximize'),
    windowClose: () => invoke('window_close'),

    // Event listeners from backend core
    onInitProgress: (cb) => trackListen('init-progress', cb),
    onUpdateProgress: (cb) => trackListen('update-progress', cb),
    onDownloadProgress: (cb) => trackListen('download-progress', cb),
    onDownloadStatus: (cb) => trackListen('download-status', cb),
    onDownloadRawLog: (cb) => trackListen('download-raw-log', cb),
    onAppUpdateProgress: (cb) => trackListen('app-update-progress', cb),
    onTrayDownloadUrl: (cb) => trackListen('tray-download-url', cb),
    onSettingsUpdated: (cb) => trackListen('settings-updated', cb),

    removeAllListeners: () => {
      while (unlisteners.length) {
        const fn = unlisteners.pop();
        if (typeof fn === 'function') fn();
      }
    },
  };

  if (window.api.platform === 'darwin') {
    document.documentElement.classList.add('is-mac');
  }
})();
