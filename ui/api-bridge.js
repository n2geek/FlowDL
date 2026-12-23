// FlowDL desktop IPC bridge
(function () {
  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core) {
    console.error('Desktop bridge unavailable');
    return;
  }

  const invoke = tauri.core.invoke;
  const listen = tauri.event.listen;
  const unlisteners = [];

  function trackListen(eventName, cb) {
    listen(eventName, (event) => cb(event.payload)).then((fn) => unlisteners.push(fn));
  }

  function applyPlatformClass(plat) {
    const isMac = plat === 'darwin';
    document.documentElement.classList.toggle('is-mac', isMac);
    document.documentElement.classList.toggle('is-win', !isMac);
  }

  function applyFullscreenClass(fs) {
    document.documentElement.classList.toggle('is-fullscreen', Boolean(fs));
  }

  const guessedPlatform = navigator.userAgent.toLowerCase().includes('mac') ? 'darwin' : 'win32';
  applyPlatformClass(guessedPlatform);

  invoke('get_platform')
    .then((plat) => {
      window.api.platform = plat;
      applyPlatformClass(plat);
    })
    .catch(() => {});

  function syncFullscreen() {
    if (document.documentElement.classList.contains('is-mac')) {
      const likelyFs =
        window.innerWidth >= window.screen.width - 2 &&
        window.innerHeight >= window.screen.height - 60;
      if (!likelyFs && document.documentElement.classList.contains('is-fullscreen')) {
        applyFullscreenClass(false);
      }
    }
    invoke('is_fullscreen')
      .then((fs) => applyFullscreenClass(fs))
      .catch(() => {});
  }

  syncFullscreen();
  window.addEventListener('resize', syncFullscreen);
  window.addEventListener('focus', syncFullscreen);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncFullscreen();
  });

  trackListen('window-fullscreen', (fs) => applyFullscreenClass(fs));

  window.api = {
    platform: guessedPlatform,

    isFullscreen: () => invoke('is_fullscreen'),
    checkBinaries: () => invoke('check_binaries'),
    downloadBinaries: () => invoke('download_binaries'),
    updateYtdlp: () => invoke('update_ytdlp'),

    getDefaultDownloadDir: () => invoke('get_default_download_dir'),
    selectDownloadDir: () => invoke('select_download_dir'),

    getMetadata: (url) => invoke('get_metadata', { url }),
    getPlaylistInfo: (url) => invoke('get_playlist_info', { url }),
    getInstalledBrowsers: () => invoke('get_installed_browsers'),
    startDownload: (args) => invoke('start_download', { args }),
    cancelDownload: (taskId) => invoke('cancel_download', { taskId }),
    cleanupTaskCache: (taskId) => invoke('cleanup_task_cache', { taskId }),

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

    getSettings: () => invoke('get_settings'),
    saveSettings: (settings) => invoke('save_settings', { settings }),
    getHistory: () => invoke('get_history'),
    addHistoryItem: (item) => invoke('add_history_item', { item }),
    removeHistoryItem: (id) => invoke('remove_history_item', { id }),
    clearHistory: () => invoke('clear_history'),
    getClipboardText: () => invoke('get_clipboard_text'),

    getAppVersion: () => invoke('get_app_version'),
    getPlatformLabel: () => invoke('get_platform_label'),
    getReleaseNotes: () => invoke('get_release_notes'),
    getReleaseHistory: () => invoke('get_release_history'),
    getReleaseNotesSince: (lastSeen) => invoke('get_release_notes_since', { lastSeen: lastSeen || null }),
    markReleaseNotesSeen: (version) => invoke('mark_release_notes_seen', { version }),
    checkAppUpdate: () => invoke('check_app_update'),
    notifyUpdateAvailable: (version) => invoke('notify_update_available', { version }),
    downloadAppUpdate: (args) =>
      invoke('download_app_update', {
        downloadUrl: args.downloadUrl,
        assetName: args.assetName || null,
      }),

    windowMinimize: () => invoke('window_minimize'),
    windowToggleMaximize: () => invoke('window_toggle_maximize'),
    windowClose: () => invoke('window_close'),

    onInitProgress: (cb) => trackListen('init-progress', cb),
    onUpdateProgress: (cb) => trackListen('update-progress', cb),
    onDownloadProgress: (cb) => trackListen('download-progress', cb),
    onDownloadStatus: (cb) => trackListen('download-status', cb),
    onDownloadRawLog: (cb) => trackListen('download-raw-log', cb),
    onAppUpdateProgress: (cb) => trackListen('app-update-progress', cb),
    onTrayDownloadUrl: (cb) => trackListen('tray-download-url', cb),
    onSettingsUpdated: (cb) => trackListen('settings-updated', cb),
    onFullscreenChange: (cb) => trackListen('window-fullscreen', cb),

    removeAllListeners: () => {
      while (unlisteners.length) {
        const fn = unlisteners.pop();
        if (typeof fn === 'function') fn();
      }
    },
  };
})();
