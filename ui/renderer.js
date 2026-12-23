// FlowDL UI logic

let currentSettings = {};
let appHistory = [];
let activeTab = 'tab-video';
let activeHistoryFilter = 'all';
const activeTasks = new Map();

function svgIcon(name, cls = 'icon') {
  return `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

const elements = {
  initOverlay: document.getElementById('init-overlay'),
  initStatusText: document.getElementById('init-status-text'),
  initProgressBar: document.getElementById('init-progress-bar'),

  updateModal: document.getElementById('update-modal'),
  btnModalCancel: document.getElementById('btn-modal-cancel'),
  btnModalUpdate: document.getElementById('btn-modal-update'),
  updateProgressModal: document.getElementById('update-progress-modal'),
  updateProgressBar: document.getElementById('update-progress-bar'),
  updateModalStatus: document.getElementById('update-modal-status'),
  updateModalTitle: document.getElementById('update-modal-title'),

  rnModal: document.getElementById('release-notes-modal'),
  rnModeBadge: document.getElementById('rn-mode-badge'),
  rnVersionChip: document.getElementById('rn-version-chip'),
  rnDate: document.getElementById('rn-date'),
  rnHeroWrap: document.getElementById('rn-hero-wrap'),
  rnHeroImg: document.getElementById('rn-hero-img'),
  rnTitle: document.getElementById('rn-title'),
  rnSubtitle: document.getElementById('rn-subtitle'),
  rnHighlights: document.getElementById('rn-highlights'),
  rnImprovementsBlock: document.getElementById('rn-improvements-block'),
  rnImprovementsList: document.getElementById('rn-improvements-list'),
  rnFixesBlock: document.getElementById('rn-fixes-block'),
  rnFixesList: document.getElementById('rn-fixes-list'),
  btnRnClose: document.getElementById('btn-rn-close'),
  btnRnSecondary: document.getElementById('btn-rn-secondary'),
  btnRnPrimary: document.getElementById('btn-rn-primary'),
  btnRnPrimaryLabel: document.getElementById('btn-rn-primary-label'),

  appUpdateProgressModal: document.getElementById('app-update-progress-modal'),
  appUpdateProgressBar: document.getElementById('app-update-progress-bar'),
  appUpdateProgressStatus: document.getElementById('app-update-progress-status'),

  customDialogModal: document.getElementById('custom-dialog-modal'),
  customDialogTitle: document.getElementById('custom-dialog-title'),
  customDialogMessage: document.getElementById('custom-dialog-message'),
  customDialogInput: document.getElementById('custom-dialog-input'),
  btnCustomDialogCancel: document.getElementById('btn-custom-dialog-cancel'),
  btnCustomDialogConfirm: document.getElementById('btn-custom-dialog-confirm'),

  logPanel: document.getElementById('log-panel'),
  logOutput: document.getElementById('log-output'),
  btnClearLogs: document.getElementById('btn-clear-logs'),

  navTabs: document.querySelectorAll('.nav-tab'),
  tabPanels: document.querySelectorAll('.tab-panel'),

  videoUrl: document.getElementById('video-url'),
  videoFormat: document.getElementById('video-format'),
  videoQuality: document.getElementById('video-quality'),
  videoDir: document.getElementById('video-dir'),
  btnDownloadVideo: document.getElementById('btn-download-video'),
  videoQueueList: document.getElementById('video-queue-list'),

  audioUrl: document.getElementById('audio-url'),
  audioFormat: document.getElementById('audio-format'),
  audioQuality: document.getElementById('audio-quality'),
  audioDir: document.getElementById('audio-dir'),
  checkEmbedMetadata: document.getElementById('check-embed-metadata'),
  checkEmbedThumbnail: document.getElementById('check-embed-thumbnail'),
  btnDownloadAudio: document.getElementById('btn-download-audio'),
  audioQueueList: document.getElementById('audio-queue-list'),

  thumbUrl: document.getElementById('thumb-url'),
  thumbFormat: document.getElementById('thumb-format'),
  thumbDir: document.getElementById('thumb-dir'),
  btnDownloadThumb: document.getElementById('btn-download-thumb'),
  thumbQueueList: document.getElementById('thumb-queue-list'),
  thumbPreviewBox: document.getElementById('thumb-preview-box'),
  thumbPreviewImg: document.getElementById('thumb-preview-img'),
  thumbInfoTitle: document.getElementById('thumb-info-title'),

  historySearchInput: document.getElementById('history-search-input'),
  historyFilterChips: document.querySelectorAll('.segmented .chip'),
  historyList: document.getElementById('history-list'),

  settingDefaultDir: document.getElementById('setting-default-dir'),
  btnSettingBrowseDir: document.getElementById('btn-setting-browse-dir'),
  settingCleanAccents: document.getElementById('setting-clean-accents'),
  settingAutoMetadata: document.getElementById('setting-auto-metadata'),
  settingAutoThumbnail: document.getElementById('setting-auto-thumbnail'),
  settingMinimizeTray: document.getElementById('setting-minimize-tray'),
  settingEnableTray: document.getElementById('setting-enable-tray'),
  settingHideDock: document.getElementById('setting-hide-dock'),
  settingShowConsole: document.getElementById('setting-show-console'),
  btnSettingsClearHistory: document.getElementById('btn-settings-clear-history'),
  btnManualUpdateYtdlp: document.getElementById('btn-manual-update-ytdlp'),
  btnOpenWhatsNew: document.getElementById('btn-open-whats-new'),

  playlistModal: document.getElementById('playlist-modal'),
  playlistModalTitle: document.getElementById('playlist-modal-title'),
  playlistModalSubtitle: document.getElementById('playlist-modal-subtitle'),
  btnClosePlaylistModal: document.getElementById('btn-close-playlist-modal'),
  btnPlaylistDownloadAll: document.getElementById('btn-playlist-download-all'),
  playlistCountBadge: document.getElementById('playlist-count-badge'),
  btnPlaylistToggleSelect: document.getElementById('btn-playlist-toggle-select'),
  playlistSearchInput: document.getElementById('playlist-search-input'),
  btnPlaylistSelectAll: document.getElementById('btn-playlist-select-all'),
  btnPlaylistDeselectAll: document.getElementById('btn-playlist-deselect-all'),
  playlistSelectedCount: document.getElementById('playlist-selected-count'),
  playlistItemsList: document.getElementById('playlist-items-list'),
  btnPlaylistCancel: document.getElementById('btn-playlist-cancel'),
  btnPlaylistConfirmDownload: document.getElementById('btn-playlist-confirm-download'),
  btnPlaylistConfirmLabel: document.getElementById('btn-playlist-confirm-label'),
};

// Window controls (Windows only)
const btnWinMin = document.getElementById('btn-win-min');
const btnWinMax = document.getElementById('btn-win-max');
const btnWinClose = document.getElementById('btn-win-close');
if (btnWinMin) btnWinMin.addEventListener('click', () => window.api.windowMinimize());
if (btnWinMax) btnWinMax.addEventListener('click', () => window.api.windowToggleMaximize());
if (btnWinClose) btnWinClose.addEventListener('click', () => window.api.windowClose());

// --------------------------------------------------
// RELEASE NOTES
// --------------------------------------------------
let rnMode = 'whats-new';
let pendingAppUpdate = null;

function formatReleaseDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch (_) {
    return iso;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showReleaseNotesModal(notes, mode = 'whats-new', updatePayload = null) {
  if (!notes || !elements.rnModal) return;
  rnMode = mode;
  pendingAppUpdate = updatePayload;

  const isUpdate = mode === 'update';
  elements.rnModeBadge.textContent = isUpdate ? 'Mise à jour' : 'Nouveautés';
  elements.rnModeBadge.classList.toggle('update', isUpdate);
  elements.rnVersionChip.textContent = `v${notes.version || (updatePayload && updatePayload.latestVersion) || ''}`;
  elements.rnDate.textContent = formatReleaseDate(notes.date);

  if (notes.heroImage) {
    elements.rnHeroImg.src = notes.heroImage;
    elements.rnHeroWrap.classList.remove('hidden');
    elements.rnHeroImg.onerror = () => elements.rnHeroWrap.classList.add('hidden');
  } else {
    elements.rnHeroWrap.classList.add('hidden');
  }

  elements.rnTitle.textContent = notes.title || `FlowDL v${notes.version}`;
  elements.rnSubtitle.textContent = notes.subtitle || '';
  elements.rnSubtitle.classList.toggle('hidden', !notes.subtitle);

  elements.rnHighlights.innerHTML = '';
  const highlights = Array.isArray(notes.highlights) ? notes.highlights : [];
  highlights.forEach((h) => {
    const item = document.createElement('div');
    const hasImg = Boolean(h.image && h.image.trim());
    const tagCls = ['new', 'improved', 'fix'].includes(h.tagType) ? h.tagType : 'new';
    item.className = 'rn-highlight-item';
    item.innerHTML = `
      <div class="rn-highlight-head">
        ${h.tag ? `<span class="rn-tag ${tagCls}">${escapeHtml(h.tag)}</span>` : ''}
        <h4>${escapeHtml(h.title)}</h4>
      </div>
      ${h.description ? `<p>${escapeHtml(h.description)}</p>` : ''}
      ${hasImg ? `<img src="${escapeHtml(h.image)}" class="rn-highlight-img" alt="${escapeHtml(h.title)}" onerror="this.remove()">` : ''}
    `;
    elements.rnHighlights.appendChild(item);
  });

  const imps = Array.isArray(notes.improvements) ? notes.improvements : [];
  if (imps.length > 0) {
    elements.rnImprovementsList.innerHTML = imps.map((i) => `<li>${escapeHtml(i)}</li>`).join('');
    elements.rnImprovementsBlock.classList.remove('hidden');
  } else {
    elements.rnImprovementsBlock.classList.add('hidden');
  }

  const fixes = Array.isArray(notes.fixes) ? notes.fixes : [];
  if (fixes.length > 0) {
    elements.rnFixesList.innerHTML = fixes.map((f) => `<li>${escapeHtml(f)}</li>`).join('');
    elements.rnFixesBlock.classList.remove('hidden');
  } else {
    elements.rnFixesBlock.classList.add('hidden');
  }

  if (isUpdate) {
    elements.btnRnSecondary.classList.remove('hidden');
    elements.btnRnPrimaryLabel.textContent = `Mettre à jour (v${updatePayload.latestVersion})`;
  } else {
    elements.btnRnSecondary.classList.add('hidden');
    elements.btnRnPrimaryLabel.textContent = 'Fermer';
  }

  elements.rnModal.classList.remove('hidden');
}

async function closeReleaseNotesModal() {
  elements.rnModal.classList.add('hidden');
  if (rnMode === 'whats-new') {
    const ver = await window.api.getAppVersion();
    currentSettings.lastSeenVersion = ver;
    await window.api.markReleaseNotesSeen(ver);
  }
  pendingAppUpdate = null;
}

if (elements.btnRnClose) elements.btnRnClose.addEventListener('click', closeReleaseNotesModal);
if (elements.btnRnSecondary) {
  elements.btnRnSecondary.addEventListener('click', () => {
    elements.rnModal.classList.add('hidden');
    pendingAppUpdate = null;
  });
}
if (elements.btnRnPrimary) {
  elements.btnRnPrimary.addEventListener('click', async () => {
    if (rnMode === 'update' && pendingAppUpdate && pendingAppUpdate.downloadUrl) {
      const target = pendingAppUpdate;
      elements.rnModal.classList.add('hidden');
      pendingAppUpdate = null;
      elements.appUpdateProgressModal.classList.remove('hidden');
      elements.appUpdateProgressStatus.innerText = 'Téléchargement...';
      elements.appUpdateProgressBar.style.width = '0%';
      const res = await window.api.downloadAppUpdate({
        downloadUrl: target.downloadUrl,
        assetName: target.assetName || null,
      });
      if (!res.success) {
        customAlert('Erreur', res.error);
        elements.appUpdateProgressModal.classList.add('hidden');
      }
      return;
    }
    await closeReleaseNotesModal();
  });
}

if (elements.btnOpenWhatsNew) {
  elements.btnOpenWhatsNew.addEventListener('click', async () => {
    const notes = await window.api.getReleaseNotes();
    showReleaseNotesModal(notes, 'whats-new');
  });
}

// --------------------------------------------------
// DIALOGS
// --------------------------------------------------
function customAlert(title, message) {
  return new Promise((resolve) => {
    elements.customDialogTitle.innerText = title;
    elements.customDialogMessage.innerText = message;
    elements.customDialogInput.classList.add('hidden');
    elements.btnCustomDialogCancel.classList.add('hidden');
    elements.btnCustomDialogConfirm.innerText = 'OK';
    elements.customDialogModal.classList.remove('hidden');

    const onConfirm = () => {
      elements.customDialogModal.classList.add('hidden');
      cleanup();
      resolve();
    };
    const cleanup = () => elements.btnCustomDialogConfirm.removeEventListener('click', onConfirm);
    elements.btnCustomDialogConfirm.addEventListener('click', onConfirm);
  });
}

function customConfirm(title, message) {
  return new Promise((resolve) => {
    elements.customDialogTitle.innerText = title;
    elements.customDialogMessage.innerText = message;
    elements.customDialogInput.classList.add('hidden');
    elements.btnCustomDialogCancel.classList.remove('hidden');
    elements.btnCustomDialogCancel.innerText = 'Annuler';
    elements.btnCustomDialogConfirm.innerText = 'Confirmer';
    elements.customDialogModal.classList.remove('hidden');

    const onConfirm = () => { elements.customDialogModal.classList.add('hidden'); cleanup(); resolve(true); };
    const onCancel = () => { elements.customDialogModal.classList.add('hidden'); cleanup(); resolve(false); };
    const cleanup = () => {
      elements.btnCustomDialogConfirm.removeEventListener('click', onConfirm);
      elements.btnCustomDialogCancel.removeEventListener('click', onCancel);
    };
    elements.btnCustomDialogConfirm.addEventListener('click', onConfirm);
    elements.btnCustomDialogCancel.addEventListener('click', onCancel);
  });
}

function customPrompt(title, message, defaultValue = '') {
  return new Promise((resolve) => {
    elements.customDialogTitle.innerText = title;
    elements.customDialogMessage.innerText = message;
    elements.customDialogInput.value = defaultValue;
    elements.customDialogInput.classList.remove('hidden');
    elements.btnCustomDialogCancel.classList.remove('hidden');
    elements.btnCustomDialogCancel.innerText = 'Annuler';
    elements.btnCustomDialogConfirm.innerText = 'Enregistrer';
    elements.customDialogModal.classList.remove('hidden');
    elements.customDialogInput.focus();
    elements.customDialogInput.select();

    const onConfirm = () => {
      const val = elements.customDialogInput.value.trim();
      elements.customDialogModal.classList.add('hidden');
      cleanup();
      resolve(val);
    };
    const onCancel = () => {
      elements.customDialogModal.classList.add('hidden');
      cleanup();
      resolve(null);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Enter') onConfirm();
      if (e.key === 'Escape') onCancel();
    };
    const cleanup = () => {
      elements.btnCustomDialogConfirm.removeEventListener('click', onConfirm);
      elements.btnCustomDialogCancel.removeEventListener('click', onCancel);
      elements.customDialogInput.removeEventListener('keydown', onKeyDown);
    };
    elements.btnCustomDialogConfirm.addEventListener('click', onConfirm);
    elements.btnCustomDialogCancel.addEventListener('click', onCancel);
    elements.customDialogInput.addEventListener('keydown', onKeyDown);
  });
}

function showConflictModal(fileName) {
  return new Promise((resolve) => {
    const modal = document.getElementById('file-conflict-modal');
    const msg = document.getElementById('file-conflict-message');
    const btnIgnore = document.getElementById('btn-conflict-ignore');
    const btnReplace = document.getElementById('btn-conflict-replace');
    const btnKeepBoth = document.getElementById('btn-conflict-keep-both');
    msg.innerHTML = fileName
      ? `<strong>${escapeHtml(fileName)}</strong> existe déjà dans ce dossier.`
      : 'Un fichier du même nom existe déjà dans ce dossier.';
    modal.classList.remove('hidden');

    const cleanup = () => {
      modal.classList.add('hidden');
      btnIgnore.removeEventListener('click', onIgnore);
      btnReplace.removeEventListener('click', onReplace);
      btnKeepBoth.removeEventListener('click', onKeepBoth);
    };
    const onIgnore = () => { cleanup(); resolve('ignore'); };
    const onReplace = () => { cleanup(); resolve('replace'); };
    const onKeepBoth = () => { cleanup(); resolve('keep_both'); };
    btnIgnore.addEventListener('click', onIgnore);
    btnReplace.addEventListener('click', onReplace);
    btnKeepBoth.addEventListener('click', onKeepBoth);
  });
}

function showPlaylistModal(playlistData) {
  return new Promise((resolve) => {
    const items = playlistData.items || [];
    elements.playlistModalTitle.innerText = playlistData.playlistTitle || 'Playlist';
    elements.playlistModalSubtitle.innerText = `${items.length} titre(s)${playlistData.uploader ? ' · ' + playlistData.uploader : ''}`;
    elements.playlistCountBadge.innerText = items.length;
    const selectedItemIds = new Set(items.map((i) => i.id));
    elements.playlistSearchInput.value = '';

    const updateCountBadge = () => {
      const count = selectedItemIds.size;
      elements.playlistSelectedCount.innerText = `${count} / ${items.length}`;
      elements.btnPlaylistConfirmLabel.innerText = count > 0 ? `Télécharger (${count})` : 'Sélectionnez des titres';
      elements.btnPlaylistConfirmDownload.disabled = count === 0;
    };

    const renderPlaylistItems = () => {
      const search = elements.playlistSearchInput.value.toLowerCase().trim();
      elements.playlistItemsList.innerHTML = '';
      const filtered = items.filter((item, idx) =>
        !search ||
        (item.title && item.title.toLowerCase().includes(search)) ||
        (item.uploader && item.uploader.toLowerCase().includes(search)) ||
        `piste ${idx + 1}`.includes(search)
      );

      if (filtered.length === 0) {
        elements.playlistItemsList.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-muted); font-size: 12px;">Aucun résultat</div>';
      } else {
        filtered.forEach((item) => {
          const originalIdx = items.findIndex((i) => i.id === item.id) + 1;
          const isChecked = selectedItemIds.has(item.id);
          const row = document.createElement('div');
          row.className = `playlist-item-row${isChecked ? ' selected' : ''}`;
          row.innerHTML = `
            <input type="checkbox" class="playlist-item-checkbox" ${isChecked ? 'checked' : ''}>
            <span class="playlist-item-idx">${originalIdx}</span>
            <div class="playlist-item-info">
              <div class="playlist-item-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
              <div class="playlist-item-meta">${escapeHtml(item.uploader || playlistData.uploader || '')}</div>
            </div>
            ${item.duration ? `<span class="playlist-item-duration">${escapeHtml(item.duration)}</span>` : ''}
          `;
          const cb = row.querySelector('.playlist-item-checkbox');
          row.addEventListener('click', (e) => {
            if (e.target !== cb) cb.checked = !cb.checked;
            if (cb.checked) { selectedItemIds.add(item.id); row.classList.add('selected'); }
            else { selectedItemIds.delete(item.id); row.classList.remove('selected'); }
            updateCountBadge();
          });
          elements.playlistItemsList.appendChild(row);
        });
      }
      updateCountBadge();
    };

    renderPlaylistItems();
    elements.playlistModal.classList.remove('hidden');

    const cleanup = () => {
      elements.playlistModal.classList.add('hidden');
      elements.btnClosePlaylistModal.removeEventListener('click', onCancel);
      elements.btnPlaylistCancel.removeEventListener('click', onCancel);
      elements.btnPlaylistConfirmDownload.removeEventListener('click', onConfirm);
      elements.btnPlaylistDownloadAll.removeEventListener('click', onDownloadAll);
      elements.playlistSearchInput.removeEventListener('input', renderPlaylistItems);
      elements.btnPlaylistSelectAll.removeEventListener('click', onSelectAll);
      elements.btnPlaylistDeselectAll.removeEventListener('click', onDeselectAll);
    };
    const onCancel = () => { cleanup(); resolve(null); };
    const onConfirm = () => { const selectedItems = items.filter((i) => selectedItemIds.has(i.id)); cleanup(); resolve(selectedItems); };
    const onDownloadAll = () => { cleanup(); resolve(items); };
    const onSelectAll = () => {
      const search = elements.playlistSearchInput.value.toLowerCase().trim();
      items.forEach((item) => {
        if (!search || item.title.toLowerCase().includes(search) || (item.uploader && item.uploader.toLowerCase().includes(search))) {
          selectedItemIds.add(item.id);
        }
      });
      renderPlaylistItems();
    };
    const onDeselectAll = () => {
      const search = elements.playlistSearchInput.value.toLowerCase().trim();
      items.forEach((item) => {
        if (!search || item.title.toLowerCase().includes(search) || (item.uploader && item.uploader.toLowerCase().includes(search))) {
          selectedItemIds.delete(item.id);
        }
      });
      renderPlaylistItems();
    };

    elements.btnClosePlaylistModal.addEventListener('click', onCancel);
    elements.btnPlaylistCancel.addEventListener('click', onCancel);
    elements.btnPlaylistConfirmDownload.addEventListener('click', onConfirm);
    elements.btnPlaylistDownloadAll.addEventListener('click', onDownloadAll);
    elements.playlistSearchInput.addEventListener('input', renderPlaylistItems);
    elements.btnPlaylistSelectAll.addEventListener('click', onSelectAll);
    elements.btnPlaylistDeselectAll.addEventListener('click', onDeselectAll);
  });
}

// --------------------------------------------------
// INIT
// --------------------------------------------------
window.addEventListener('DOMContentLoaded', async () => {
  currentSettings = await window.api.getSettings();
  applySettingsToUI(currentSettings);

  const defaultDir = currentSettings.downloadDir || (await window.api.getDefaultDownloadDir());
  syncDownloadDirectories(defaultDir);

  await reloadHistoryUI();

  const check = await window.api.checkBinaries();
  if (!check.ready) {
    elements.initOverlay.classList.remove('hidden');
    const res = await window.api.downloadBinaries();
    if (res.success) {
      elements.initOverlay.classList.add('hidden');
    } else {
      elements.initStatusText.innerText = 'Erreur : ' + res.error;
      elements.initStatusText.style.color = '#f43f5e';
    }
  } else {
    elements.initOverlay.classList.add('hidden');
  }

  let currentVer = '2.1.0';
  try {
    currentVer = await window.api.getAppVersion();
    const vEl = document.getElementById('settings-app-version');
    const bEl = document.getElementById('settings-version-badge');
    if (vEl) vEl.innerText = currentVer;
    if (bEl) bEl.innerText = 'v' + currentVer;
  } catch (e) {
    console.error(e);
  }

  if (currentSettings.lastSeenVersion !== currentVer) {
    try {
      const notes = await window.api.getReleaseNotes();
      if (notes && (notes.title || (notes.highlights && notes.highlights.length))) {
        showReleaseNotesModal(notes, 'whats-new');
      }
    } catch (e) {
      console.error(e);
    }
  }

  window.api
    .checkAppUpdate()
    .then((update) => {
      if (update && update.updateAvailable && update.downloadUrl) {
        const notes = update.releaseNotes || {
          version: update.latestVersion,
          title: `FlowDL v${update.latestVersion}`,
          subtitle: 'Une nouvelle version est disponible.',
          highlights: [],
          improvements: [],
          fixes: [],
        };
        showReleaseNotesModal(notes, 'update', update);
      }
    })
    .catch(console.error);
});

function syncDownloadDirectories(dir) {
  if (!dir) return;
  currentSettings.downloadDir = dir;
  elements.settingDefaultDir.value = dir;
  elements.videoDir.value = dir;
  elements.audioDir.value = dir;
  elements.thumbDir.value = dir;
}

function applySettingsToUI(settings) {
  elements.settingDefaultDir.value = settings.downloadDir || '';
  if (elements.settingCleanAccents) elements.settingCleanAccents.checked = settings.cleanFilenamesAccents !== false;
  elements.settingAutoMetadata.checked = settings.autoEmbedMetadata !== false;
  elements.settingAutoThumbnail.checked = settings.autoEmbedThumbnail !== false;
  elements.settingMinimizeTray.checked = settings.minimizeToTrayOnClose !== false;
  elements.settingEnableTray.checked = settings.enableTrayIcon !== false;
  if (elements.settingHideDock) elements.settingHideDock.checked = Boolean(settings.hideDockIconWhenHidden);
  elements.settingShowConsole.checked = Boolean(settings.showConsoleLog);
  elements.checkEmbedMetadata.checked = settings.autoEmbedMetadata !== false;
  elements.checkEmbedThumbnail.checked = settings.autoEmbedThumbnail !== false;
  elements.logPanel.classList.toggle('collapsed', !settings.showConsoleLog);
}

async function saveCurrentSettings() {
  currentSettings.downloadDir = elements.settingDefaultDir.value;
  if (elements.settingCleanAccents) currentSettings.cleanFilenamesAccents = elements.settingCleanAccents.checked;
  currentSettings.autoEmbedMetadata = elements.settingAutoMetadata.checked;
  currentSettings.autoEmbedThumbnail = elements.settingAutoThumbnail.checked;
  currentSettings.minimizeToTrayOnClose = elements.settingMinimizeTray.checked;
  currentSettings.enableTrayIcon = elements.settingEnableTray.checked;
  if (elements.settingHideDock) currentSettings.hideDockIconWhenHidden = elements.settingHideDock.checked;
  currentSettings.showConsoleLog = elements.settingShowConsole.checked;
  elements.logPanel.classList.toggle('collapsed', !currentSettings.showConsoleLog);
  await window.api.saveSettings(currentSettings);
}

window.api.onSettingsUpdated((updated) => {
  if (updated) {
    currentSettings = { ...currentSettings, ...updated };
    applySettingsToUI(currentSettings);
  }
});

// --------------------------------------------------
// NAVIGATION
// --------------------------------------------------
elements.navTabs.forEach((tab) => {
  tab.addEventListener('click', () => switchTab(tab.getAttribute('data-tab')));
});

function switchTab(tabId) {
  activeTab = tabId;
  elements.navTabs.forEach((t) => t.classList.toggle('active', t.getAttribute('data-tab') === tabId));
  elements.tabPanels.forEach((p) => p.classList.toggle('active', p.id === tabId));
  if (tabId === 'tab-history') reloadHistoryUI();
}

document.querySelectorAll('.btn-paste-target').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const targetId = btn.getAttribute('data-target');
    const input = document.getElementById(targetId);
    if (!input) return;
    try {
      const text = (await window.api.getClipboardText()) || '';
      if (text.trim()) {
        input.value = text.trim();
        input.dispatchEvent(new Event('input'));
        if (targetId === 'thumb-url') triggerThumbPreview(text.trim());
      }
    } catch (e) {
      console.error(e);
    }
  });
});

document.querySelectorAll('.btn-browse-target').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const chosen = await window.api.selectDownloadDir();
    if (chosen) { syncDownloadDirectories(chosen); saveCurrentSettings(); }
  });
});

elements.btnSettingBrowseDir.addEventListener('click', async () => {
  const chosen = await window.api.selectDownloadDir();
  if (chosen) { syncDownloadDirectories(chosen); saveCurrentSettings(); }
});

[
  elements.settingCleanAccents,
  elements.settingAutoMetadata,
  elements.settingAutoThumbnail,
  elements.settingMinimizeTray,
  elements.settingEnableTray,
  elements.settingHideDock,
  elements.settingShowConsole,
].filter(Boolean).forEach((toggle) => {
  toggle.addEventListener('change', () => {
    if (toggle === elements.settingHideDock && elements.settingHideDock.checked) {
      elements.settingMinimizeTray.checked = true;
      elements.settingEnableTray.checked = true;
    } else if (
      elements.settingHideDock &&
      elements.settingHideDock.checked &&
      (!elements.settingMinimizeTray.checked || !elements.settingEnableTray.checked)
    ) {
      elements.settingHideDock.checked = false;
    }
    saveCurrentSettings();
  });
});

elements.btnSettingsClearHistory.addEventListener('click', async () => {
  const ok = await customConfirm("Vider l'historique", 'Effacer toute la liste sans supprimer les fichiers ?');
  if (ok) {
    await window.api.clearHistory();
    reloadHistoryUI();
  }
});

// --------------------------------------------------
// PLATFORM DETECTION
// --------------------------------------------------
function normalizeAndDetectUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, url: '', platform: { key: 'invalid', name: 'Lien invalide', color: '#64748b' } };
  }
  let trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, url: '', platform: { key: 'invalid', name: 'Lien invalide', color: '#64748b' } };
  }
  if (!/^https?:\/\//i.test(trimmed)) trimmed = 'https://' + trimmed;
  try {
    const urlObj = new URL(trimmed);
    const hostLower = urlObj.hostname.toLowerCase();
    const normalizedUrl = `${urlObj.protocol.toLowerCase()}//${hostLower}${urlObj.pathname}${urlObj.search}${urlObj.hash}`;
    let platform = { key: 'generic', name: 'Lien web', color: '#60a5fa' };
    if (/(?:youtube\.com|youtu\.be)/i.test(hostLower)) platform = { key: 'youtube', name: 'YouTube', color: '#ef4444' };
    else if (/tiktok\.com/i.test(hostLower)) platform = { key: 'tiktok', name: 'TikTok', color: '#22d3ee' };
    else if (/twitch\.tv/i.test(hostLower)) platform = { key: 'twitch', name: 'Twitch', color: '#a78bfa' };
    else if (/(?:instagram\.com|instagr\.am)/i.test(hostLower)) platform = { key: 'instagram', name: 'Instagram', color: '#f472b6' };
    else if (/soundcloud\.com/i.test(hostLower)) platform = { key: 'soundcloud', name: 'SoundCloud', color: '#fb923c' };
    else if (/vimeo\.com/i.test(hostLower)) platform = { key: 'vimeo', name: 'Vimeo', color: '#38bdf8' };
    else if (/(?:twitter\.com|x\.com)/i.test(hostLower)) platform = { key: 'twitter', name: 'X / Twitter', color: '#94a3b8' };
    else if (/(?:dailymotion\.com|dai\.ly)/i.test(hostLower)) platform = { key: 'dailymotion', name: 'Dailymotion', color: '#60a5fa' };
    return { valid: true, url: normalizedUrl, rawUrl: trimmed, host: hostLower, platform };
  } catch (_) {
    return { valid: false, url: trimmed, rawUrl: trimmed, platform: { key: 'invalid', name: 'Lien invalide', color: '#f43f5e' } };
  }
}

function updateInputPlatformBadge(inputEl, badgeEl, mode) {
  if (!inputEl || !badgeEl) return;
  const raw = inputEl.value.trim();
  if (!raw) { badgeEl.classList.add('hidden'); return; }
  const res = normalizeAndDetectUrl(raw);
  if (!res.valid) { badgeEl.classList.add('hidden'); return; }
  const p = res.platform;
  let note = '';
  if (p.key === 'soundcloud' && mode === 'video') note = '<span class="badge-note">Audio uniquement</span>';
  else if ((p.key === 'tiktok' || p.key === 'twitch') && mode === 'thumbnail') note = '<span class="badge-note">Selon disponibilité</span>';
  badgeEl.innerHTML = `<span class="platform-dot" style="background:${p.color}"></span><span>${p.name}</span>${note}`;
  badgeEl.classList.remove('hidden');
}

function extractYouTubeThumbnail(url) {
  if (!url || typeof url !== 'string') return null;
  const match = url.match(/^.*(?:youtu\.be\/|v\/|u\/\w\/|embed\/|shorts\/|watch\?v=|&v=)([^#&?]*).*/i);
  if (match && match[1] && match[1].trim().length === 11) {
    return `https://i.ytimg.com/vi/${match[1].trim()}/hqdefault.jpg`;
  }
  return null;
}

const videoBadgeEl = document.getElementById('video-platform-badge');
const audioBadgeEl = document.getElementById('audio-platform-badge');
const thumbBadgeEl = document.getElementById('thumb-platform-badge');
elements.videoUrl.addEventListener('input', () => updateInputPlatformBadge(elements.videoUrl, videoBadgeEl, 'video'));
elements.audioUrl.addEventListener('input', () => updateInputPlatformBadge(elements.audioUrl, audioBadgeEl, 'audio'));
elements.thumbUrl.addEventListener('input', () => updateInputPlatformBadge(elements.thumbUrl, thumbBadgeEl, 'thumbnail'));

const platformsModal = document.getElementById('platforms-modal');
document.querySelectorAll('.btn-info-platforms').forEach((btn) => btn.addEventListener('click', () => platformsModal.classList.remove('hidden')));
document.getElementById('btn-close-platforms-modal').addEventListener('click', () => platformsModal.classList.add('hidden'));
document.getElementById('btn-platforms-modal-confirm').addEventListener('click', () => platformsModal.classList.add('hidden'));

// --------------------------------------------------
// TITLE PARSER & DOWNLOADS
// --------------------------------------------------
function extractTrackAndArtist(metadata) {
  const rawTitle = metadata.title || '';
  let artist = metadata.artist || '';
  let track = metadata.track || '';
  const cleanTitle = rawTitle
    .replace(/[\(\[\{](?:Official|Officiel|Audio|Video|Vidéo|Lyric|Lyrics|HD|4K|8K|MV|Music Video|Clip|Visualizer|Live|Full Track|Remastered|Topic).*?[\)\]\}]/gi, '')
    .replace(/(?:Official|Officiel|Audio|Video|Vidéo|Lyric|Lyrics|HD|4K|8K|MV|Music Video|Clip|Visualizer|Live|Full Track|Remastered)\s*/gi, '')
    .trim();
  if (!track || !artist || artist.toLowerCase().includes('topic')) {
    const parts = cleanTitle.split(/\s*[-\u2013\u2014|:]\s*/);
    if (parts.length >= 2) {
      artist = parts[0].trim();
      track = parts.slice(1).join(' - ').trim();
    } else {
      track = cleanTitle;
      if (!artist || artist.toLowerCase().includes('topic')) {
        artist = (metadata.uploader || metadata.channel || '').replace(/ - Topic$/i, '').trim();
      }
    }
  }
  track = track.replace(/\s*\(?ft\.?.*?\)?$/gi, '').trim();
  artist = artist.trim();
  return { track: track || cleanTitle, artist: artist || 'Artiste', suggestedTitle: track && artist ? `${track} - ${artist}` : cleanTitle };
}

async function startSingleDownload(mode, url, format, quality, destDir, options = {}, trackMetadata = null) {
  const container = mode === 'video' ? elements.videoQueueList : mode === 'audio' ? elements.audioQueueList : elements.thumbQueueList;
  const taskId = `task_${mode}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const emptyState = container.querySelector('.empty-state');
  if (emptyState) emptyState.classList.add('hidden');
  createTaskCard(mode, taskId, url, container);
  if (trackMetadata) updateTaskCardMetadata(taskId, { title: trackMetadata.title, artist: trackMetadata.uploader });

  let conflictAction = 'replace';
  updateTaskCardStatus(taskId, 'Analyse...');
  const meta = await window.api.getMetadata(url);
  let resolvedThumbUrl = null;
  if (meta && meta.success) {
    if (meta.title) {
      updateTaskCardMetadata(taskId, meta);
      if (mode === 'audio') attachSuggestionButton(taskId, meta);
      const check = await window.api.checkExistingFile({ title: meta.title, mode, format, destDir, url });
      if (check && check.exists) {
        const choice = await showConflictModal(check.fileName || `${check.title}.${check.ext}`);
        if (choice === 'ignore') { updateTaskCardCancelled(taskId, 'Ignoré'); return; }
        conflictAction = choice;
      }
    }
    if (meta.thumbnail) resolvedThumbUrl = meta.thumbnail;
  }
  if (!resolvedThumbUrl) resolvedThumbUrl = extractYouTubeThumbnail(url);

  const res = await window.api.startDownload({
    taskId, url, mode, format, quality, destDir, conflictAction,
    thumbnailUrl: resolvedThumbUrl,
    embedMetadata: options.embedMetadata,
    embedThumbnail: options.embedThumbnail,
  });
  if (!res.started) {
    updateTaskCardError(taskId, 'Échec');
  } else {
    const existing = activeTasks.get(taskId) || {};
    activeTasks.set(taskId, { ...existing, id: taskId, url, mode, format, quality, destDir, thumbnail: existing.thumbnail || resolvedThumbUrl });
  }
}

async function handleDownloadTrigger(mode, rawUrl, format, quality, destDir, options = {}) {
  const parsedUrl = normalizeAndDetectUrl(rawUrl);
  if (!parsedUrl.valid) return;
  const url = parsedUrl.url;
  if (mode === 'video' && parsedUrl.platform.key === 'soundcloud') {
    logMsg('[INFO] SoundCloud : extraction audio.');
  }
  logMsg('[INFO] Analyse du lien...');
  const playlistInfo = await window.api.getPlaylistInfo(url);
  if (playlistInfo && playlistInfo.success && playlistInfo.isPlaylist && playlistInfo.items && playlistInfo.items.length > 1) {
    const selectedItems = await showPlaylistModal(playlistInfo);
    if (selectedItems && selectedItems.length > 0) {
      selectedItems.forEach((item) => startSingleDownload(mode, item.url, format, quality, destDir, options, item));
    }
    return;
  }
  if (playlistInfo && !playlistInfo.success && /privé|private|login|403|401/i.test(playlistInfo.error || '')) {
    elements.updateModal.classList.remove('hidden');
    logMsg(`[ERR] ${playlistInfo.error}`);
    return;
  }
  startSingleDownload(mode, url, format, quality, destDir, options);
}

elements.btnDownloadVideo.addEventListener('click', () => {
  const raw = elements.videoUrl.value.trim();
  if (!raw) { elements.videoUrl.focus(); return; }
  elements.videoUrl.value = '';
  videoBadgeEl.classList.add('hidden');
  handleDownloadTrigger('video', raw, elements.videoFormat.value, elements.videoQuality.value, elements.videoDir.value || currentSettings.downloadDir);
});

elements.btnDownloadAudio.addEventListener('click', () => {
  const raw = elements.audioUrl.value.trim();
  if (!raw) { elements.audioUrl.focus(); return; }
  elements.audioUrl.value = '';
  audioBadgeEl.classList.add('hidden');
  handleDownloadTrigger('audio', raw, elements.audioFormat.value, elements.audioQuality.value, elements.audioDir.value || currentSettings.downloadDir, {
    embedMetadata: elements.checkEmbedMetadata.checked,
    embedThumbnail: elements.checkEmbedThumbnail.checked,
  });
});

async function triggerThumbPreview(rawUrl) {
  if (!rawUrl) return;
  const parsed = normalizeAndDetectUrl(rawUrl);
  if (!parsed.valid) return;
  updateInputPlatformBadge(elements.thumbUrl, thumbBadgeEl, 'thumbnail');
  const meta = await window.api.getMetadata(parsed.url);
  if (meta && meta.success && meta.thumbnail) {
    elements.thumbPreviewImg.src = meta.thumbnail;
    elements.thumbInfoTitle.innerText = meta.title || 'Miniature';
    elements.thumbPreviewBox.classList.remove('hidden');
  } else {
    const defaultYt = extractYouTubeThumbnail(parsed.url);
    if (defaultYt) {
      elements.thumbPreviewImg.src = defaultYt;
      elements.thumbInfoTitle.innerText = 'Aperçu YouTube';
      elements.thumbPreviewBox.classList.remove('hidden');
    }
  }
}

elements.thumbUrl.addEventListener('change', () => triggerThumbPreview(elements.thumbUrl.value.trim()));
elements.btnDownloadThumb.addEventListener('click', () => {
  const raw = elements.thumbUrl.value.trim();
  if (!raw) { elements.thumbUrl.focus(); return; }
  elements.thumbUrl.value = '';
  elements.thumbPreviewBox.classList.add('hidden');
  thumbBadgeEl.classList.add('hidden');
  handleDownloadTrigger('thumbnail', raw, elements.thumbFormat.value, 'best', elements.thumbDir.value || currentSettings.downloadDir);
});

// --------------------------------------------------
// TASK CARDS
// --------------------------------------------------
function createTaskCard(mode, taskId, url, container) {
  const initialThumb = extractYouTubeThumbnail(url);
  activeTasks.set(taskId, { id: taskId, url, mode, status: 'downloading', thumbnail: initialThumb });
  const card = document.createElement('div');
  card.className = 'download-item';
  card.id = taskId;
  const thumbInner = initialThumb
    ? `<img src="${escapeHtml(initialThumb)}" class="item-thumb" alt="" onerror="this.src='icone.png'">`
    : '<div class="spinner" style="width:16px;height:16px;border-width:2px;margin:0"></div>';
  card.innerHTML = `
    <div class="item-thumb-wrap">${thumbInner}</div>
    <div class="item-details">
      <div class="item-title-row">
        <div class="item-title" title="${escapeHtml(url)}">${escapeHtml(url)}</div>
        <button class="btn-cancel-task" title="Annuler" type="button">Annuler</button>
        <button class="btn-hide-queue" title="Retirer" aria-label="Retirer" type="button">${svgIcon('x')}</button>
      </div>
      <div class="item-status-row"><span class="item-status">Analyse...</span><span class="item-percent">0%</span></div>
      <div class="item-progress-track"><div class="item-progress-bar"></div></div>
      <div class="item-meta"><span class="meta-speed"></span><span class="meta-eta"></span></div>
      <div class="suggestion-slot"></div>
    </div>
  `;
  card.querySelector('.btn-cancel-task').addEventListener('click', async () => {
    const task = activeTasks.get(taskId);
    if (task) task.status = 'cancelled';
    updateTaskCardCancelled(taskId, 'Annulation...');
    await window.api.cancelDownload(taskId);
  });
  card.querySelector('.btn-hide-queue').addEventListener('click', async () => {
    const task = activeTasks.get(taskId);
    if (task && task.status === 'downloading') await window.api.cancelDownload(taskId);
    card.style.opacity = '0';
    card.style.transform = 'translateY(-4px)';
    setTimeout(() => {
      card.remove();
      if (container.querySelectorAll('.download-item').length === 0) {
        const emptyState = container.querySelector('.empty-state');
        if (emptyState) emptyState.classList.remove('hidden');
      }
    }, 180);
  });
  container.insertBefore(card, container.firstChild);
}

function updateTaskCardMetadata(taskId, metadata) {
  const card = document.getElementById(taskId);
  if (!card) return;
  const task = activeTasks.get(taskId) || { id: taskId };
  if (metadata.title) task.title = metadata.title;
  if (metadata.thumbnail) task.thumbnail = metadata.thumbnail;
  else if (!task.thumbnail) task.thumbnail = extractYouTubeThumbnail(task.url);
  if (metadata.artist) task.artist = metadata.artist;
  if (metadata.track) task.track = metadata.track;
  activeTasks.set(taskId, task);
  const thumbUrl = task.thumbnail || extractYouTubeThumbnail(task.url);
  if (thumbUrl) {
    card.querySelector('.item-thumb-wrap').innerHTML = `<img src="${escapeHtml(thumbUrl)}" class="item-thumb" alt="" onerror="this.src='icone.png'">`;
  }
  if (metadata.title) {
    const titleEl = card.querySelector('.item-title');
    titleEl.innerText = metadata.title;
    titleEl.title = metadata.title;
  }
}

function attachSuggestionButton(taskId, metadata) {
  const card = document.getElementById(taskId);
  if (!card) return;
  const slot = card.querySelector('.suggestion-slot');
  if (!slot || slot.children.length > 0) return;
  const parsed = extractTrackAndArtist(metadata);
  if (!parsed.suggestedTitle) return;
  const btn = document.createElement('button');
  btn.className = 'btn-suggest-rename';
  btn.type = 'button';
  btn.innerHTML = `${svgIcon('edit')}<span>Renommer : ${escapeHtml(parsed.suggestedTitle)}</span>`;
  btn.addEventListener('click', async () => {
    const task = activeTasks.get(taskId);
    if (!task || !task.filePath) {
      customAlert('En cours', 'Attendez la fin du téléchargement pour renommer.');
      return;
    }
    const res = await window.api.renameFile({ oldPath: task.filePath, newName: parsed.suggestedTitle });
    if (res.success) {
      task.filePath = res.newPath;
      task.title = res.newName;
      activeTasks.set(taskId, task);
      const titleEl = card.querySelector('.item-title');
      titleEl.innerText = res.newName;
      titleEl.title = res.newName;
      btn.classList.add('done');
      btn.innerHTML = `${svgIcon('check')}<span>${escapeHtml(res.newName)}</span>`;
      await window.api.addHistoryItem({
        id: taskId, title: res.newName, url: task.url, filePath: res.newPath,
        mode: task.mode, format: task.format, quality: task.quality,
        thumbnail: task.thumbnail || extractYouTubeThumbnail(task.url),
      });
      reloadHistoryUI();
    } else {
      customAlert('Erreur', res.error);
    }
  });
  slot.appendChild(btn);
}

function updateTaskCardStatus(taskId, txt) {
  const el = document.getElementById(taskId)?.querySelector('.item-status');
  if (el) el.innerText = txt;
}

function updateTaskCardCancelled(taskId, msg = 'Annulé') {
  const card = document.getElementById(taskId);
  if (!card) return;
  const task = activeTasks.get(taskId);
  if (task) task.status = 'cancelled';
  const s = card.querySelector('.item-status');
  s.innerText = msg;
  s.style.color = '#fbbf24';
  card.querySelector('.item-percent').innerText = '';
  const pb = card.querySelector('.item-progress-bar');
  pb.style.width = '100%';
  pb.className = 'item-progress-bar cancelled';
  const bc = card.querySelector('.btn-cancel-task');
  if (bc) bc.style.display = 'none';
  card.querySelector('.meta-speed').innerText = '';
  card.querySelector('.meta-eta').innerText = '';
}

function updateTaskCardError(taskId, msg) {
  const card = document.getElementById(taskId);
  if (!card) return;
  const task = activeTasks.get(taskId);
  if (task) task.status = 'failed';
  const s = card.querySelector('.item-status');
  s.innerText = msg || 'Échec';
  s.style.color = '#f43f5e';
  const pb = card.querySelector('.item-progress-bar');
  pb.style.width = '100%';
  pb.className = 'item-progress-bar error';
  const bc = card.querySelector('.btn-cancel-task');
  if (bc) bc.style.display = 'none';
}

function makeTaskCardInteractive(taskId, filePath) {
  const card = document.getElementById(taskId);
  if (!card) return;
  const bc = card.querySelector('.btn-cancel-task');
  if (bc) bc.style.display = 'none';
  const task = activeTasks.get(taskId) || {};
  task.status = 'finished';
  task.filePath = filePath;
  if (!task.thumbnail) task.thumbnail = extractYouTubeThumbnail(task.url);
  activeTasks.set(taskId, task);
  if (card.querySelector('.item-actions')) return;
  const titleEl = card.querySelector('.item-title');
  const actionsRow = document.createElement('div');
  actionsRow.className = 'item-actions';
  actionsRow.innerHTML = `
    <button class="btn-action btn-open" type="button">${svgIcon('play')}<span>Ouvrir</span></button>
    <button class="btn-action btn-show-folder" type="button">${svgIcon('folder')}<span>Dossier</span></button>
    <button class="btn-action btn-rename" type="button">${svgIcon('edit')}<span>Renommer</span></button>
  `;
  actionsRow.querySelector('.btn-open').addEventListener('click', async () => {
    const res = await window.api.openFile(activeTasks.get(taskId).filePath);
    if (!res.success) customAlert('Erreur', res.error);
  });
  actionsRow.querySelector('.btn-show-folder').addEventListener('click', async () => {
    const res = await window.api.showInFolder(activeTasks.get(taskId).filePath);
    if (!res.success) customAlert('Erreur', res.error);
  });
  actionsRow.querySelector('.btn-rename').addEventListener('click', async () => {
    const t = activeTasks.get(taskId);
    const newName = await customPrompt('Renommer', 'Nouveau nom du fichier :', titleEl.innerText);
    if (newName && newName.trim()) {
      const res = await window.api.renameFile({ oldPath: t.filePath, newName: newName.trim() });
      if (res.success) {
        t.filePath = res.newPath;
        t.title = res.newName;
        activeTasks.set(taskId, t);
        titleEl.innerText = res.newName;
        titleEl.title = res.newName;
        await window.api.addHistoryItem({
          id: taskId, title: res.newName, url: t.url, filePath: res.newPath,
          mode: t.mode, format: t.format, quality: t.quality,
          thumbnail: t.thumbnail || extractYouTubeThumbnail(t.url),
        });
        reloadHistoryUI();
      } else {
        customAlert('Erreur', res.error);
      }
    }
  });
  card.querySelector('.item-details').appendChild(actionsRow);
  window.api.addHistoryItem({
    id: taskId, title: task.title || titleEl.innerText, url: task.url, filePath,
    mode: task.mode || 'video', format: task.format, quality: task.quality,
    thumbnail: task.thumbnail || extractYouTubeThumbnail(task.url),
  }).then(() => reloadHistoryUI());
}

// --------------------------------------------------
// BACKEND EVENTS
// --------------------------------------------------
window.api.onDownloadProgress(({ taskId, percent, speed, eta, status }) => {
  const card = document.getElementById(taskId);
  if (!card) return;
  if (percent !== undefined) {
    card.querySelector('.item-percent').innerText = `${Math.round(percent)}%`;
    card.querySelector('.item-progress-bar').style.width = `${percent}%`;
  }
  if (status) card.querySelector('.item-status').innerText = status;
  if (speed) card.querySelector('.meta-speed').innerText = speed;
  if (eta) card.querySelector('.meta-eta').innerText = `Restant : ${eta}`;
});

window.api.onDownloadStatus(({ taskId, success, cancelled, error, needsUpdate, filePath }) => {
  const card = document.getElementById(taskId);
  if (!card) return;
  if (cancelled) { updateTaskCardCancelled(taskId); return; }
  if (success) {
    const s = card.querySelector('.item-status');
    s.innerText = 'Terminé';
    s.style.color = '#34d399';
    card.querySelector('.item-percent').innerText = '100%';
    const pb = card.querySelector('.item-progress-bar');
    pb.style.width = '100%';
    pb.className = 'item-progress-bar finished';
    card.querySelector('.meta-speed').innerText = '';
    card.querySelector('.meta-eta').innerText = '';
    makeTaskCardInteractive(taskId, filePath);
  } else {
    updateTaskCardError(taskId, error || 'Échec');
    if (needsUpdate) elements.updateModal.classList.remove('hidden');
  }
});

window.api.onDownloadRawLog(({ taskId, log }) => logMsg(`[${taskId}] ${String(log).trim()}`));
window.api.onTrayDownloadUrl((url) => {
  switchTab('tab-video');
  elements.videoUrl.value = url;
  elements.videoUrl.focus();
  updateInputPlatformBadge(elements.videoUrl, videoBadgeEl, 'video');
});

// --------------------------------------------------
// HISTORY
// --------------------------------------------------
async function reloadHistoryUI() {
  appHistory = await window.api.getHistory();
  renderHistoryList();
}

function renderHistoryList() {
  const searchQuery = elements.historySearchInput.value.toLowerCase().trim();
  elements.historyList.innerHTML = '';
  const filtered = appHistory.filter((item) => {
    const matchesFilter = activeHistoryFilter === 'all' || item.mode === activeHistoryFilter;
    const matchesSearch = !searchQuery ||
      (item.title && item.title.toLowerCase().includes(searchQuery)) ||
      (item.url && item.url.toLowerCase().includes(searchQuery));
    return matchesFilter && matchesSearch;
  });
  if (filtered.length === 0) {
    elements.historyList.innerHTML = `<div class="empty-state">${svgIcon('history', 'empty-icon')}<p>Historique vide</p></div>`;
    return;
  }
  filtered.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'history-row';
    const modeLabel = item.mode === 'audio' ? 'Audio' : item.mode === 'thumbnail' ? 'Miniature' : 'Vidéo';
    const fmt = item.format ? ` · ${item.format.toUpperCase()}` : '';
    const statusHtml = item.fileExists
      ? '<span class="status-dot exists">Présent</span>'
      : '<span class="status-dot missing">Introuvable</span>';
    const thumbSrc = item.thumbnail && item.thumbnail !== 'icone.png'
      ? item.thumbnail
      : extractYouTubeThumbnail(item.url) || 'icone.png';
    row.innerHTML = `
      <img src="${escapeHtml(thumbSrc)}" class="history-thumb" alt="" onerror="if(this.src!=='icone.png') this.src='icone.png';">
      <div class="history-info">
        <div class="history-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
        <div class="history-meta"><span>${escapeHtml(modeLabel + fmt)}</span>${statusHtml}</div>
      </div>
      <div class="history-actions">
        <button class="btn-action btn-redownload" title="Retélécharger" aria-label="Retélécharger" type="button">${svgIcon('refresh')}</button>
        <button class="btn-action btn-open-history" ${!item.fileExists ? 'disabled' : ''} title="Ouvrir" aria-label="Ouvrir" type="button">${svgIcon('play')}</button>
        <button class="btn-action btn-folder-history" ${!item.fileExists ? 'disabled' : ''} title="Afficher dans le dossier" aria-label="Afficher dans le dossier" type="button">${svgIcon('folder')}</button>
        <button class="btn-action btn-delete-history" title="Supprimer" aria-label="Supprimer" type="button">${svgIcon('x')}</button>
      </div>
    `;
    row.querySelector('.btn-redownload').addEventListener('click', () => {
      if (item.mode === 'audio') { switchTab('tab-audio'); elements.audioUrl.value = item.url; elements.btnDownloadAudio.click(); }
      else if (item.mode === 'thumbnail') { switchTab('tab-thumbnail'); elements.thumbUrl.value = item.url; elements.btnDownloadThumb.click(); }
      else { switchTab('tab-video'); elements.videoUrl.value = item.url; elements.btnDownloadVideo.click(); }
    });
    if (item.fileExists) {
      row.querySelector('.btn-open-history').addEventListener('click', async () => {
        const res = await window.api.openFile(item.filePath);
        if (!res.success) customAlert('Erreur', res.error);
      });
      row.querySelector('.btn-folder-history').addEventListener('click', async () => {
        const res = await window.api.showInFolder(item.filePath);
        if (!res.success) customAlert('Erreur', res.error);
      });
    }
    row.querySelector('.btn-delete-history').addEventListener('click', async () => {
      await window.api.removeHistoryItem(item.id);
      reloadHistoryUI();
    });
    elements.historyList.appendChild(row);
  });
}

elements.historySearchInput.addEventListener('input', renderHistoryList);
elements.historyFilterChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    elements.historyFilterChips.forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    activeHistoryFilter = chip.getAttribute('data-filter');
    renderHistoryList();
  });
});

// --------------------------------------------------
// LOGS & UPDATES
// --------------------------------------------------
function logMsg(text) {
  if (!text) return;
  const div = document.createElement('div');
  div.innerText = text;
  elements.logOutput.appendChild(div);
  elements.logOutput.scrollTop = elements.logOutput.scrollHeight;
}
elements.btnClearLogs.addEventListener('click', () => { elements.logOutput.innerHTML = ''; });

async function triggerYtdlpUpdate() {
  elements.updateModal.classList.add('hidden');
  elements.updateProgressModal.classList.remove('hidden');
  elements.updateModalTitle.innerText = 'Mise à jour...';
  elements.updateModalStatus.innerText = 'Téléchargement...';
  elements.updateProgressBar.style.width = '0%';
  const res = await window.api.updateYtdlp();
  if (res.success) {
    elements.updateModalStatus.innerText = 'Terminé';
    elements.updateProgressBar.style.width = '100%';
    setTimeout(() => elements.updateProgressModal.classList.add('hidden'), 1200);
  } else {
    elements.updateModalTitle.innerText = 'Échec';
    elements.updateModalStatus.innerText = res.error;
    setTimeout(() => elements.updateProgressModal.classList.add('hidden'), 3000);
  }
}

elements.btnManualUpdateYtdlp.addEventListener('click', triggerYtdlpUpdate);
elements.btnModalUpdate.addEventListener('click', triggerYtdlpUpdate);
elements.btnModalCancel.addEventListener('click', () => elements.updateModal.classList.add('hidden'));

window.api.onInitProgress(({ progress, status }) => {
  elements.initProgressBar.style.width = `${progress}%`;
  elements.initStatusText.innerText = status;
});
window.api.onUpdateProgress(({ status, progress }) => {
  elements.updateProgressBar.style.width = `${progress}%`;
  elements.updateModalStatus.innerText = status;
});
window.api.onAppUpdateProgress(({ percent, status }) => {
  elements.appUpdateProgressBar.style.width = `${percent}%`;
  elements.appUpdateProgressStatus.innerText = status;
});

const btnCheckUpdateSettings = document.getElementById('btn-check-app-update-settings');
if (btnCheckUpdateSettings) {
  btnCheckUpdateSettings.addEventListener('click', async () => {
    btnCheckUpdateSettings.disabled = true;
    btnCheckUpdateSettings.innerHTML = '<span>Vérification...</span>';
    try {
      const currentVer = await window.api.getAppVersion();
      const update = await window.api.checkAppUpdate();
      if (update && update.updateAvailable && update.downloadUrl) {
        const notes = update.releaseNotes || {
          version: update.latestVersion,
          title: `FlowDL v${update.latestVersion}`,
          subtitle: 'Une nouvelle version est disponible.',
          highlights: [],
          improvements: [],
          fixes: [],
        };
        showReleaseNotesModal(notes, 'update', update);
      } else {
        customAlert('Mise à jour', `FlowDL est à jour (v${currentVer}).`);
      }
    } catch (e) {
      customAlert('Erreur', 'Vérification impossible : ' + e.message);
    } finally {
      btnCheckUpdateSettings.disabled = false;
      btnCheckUpdateSettings.innerHTML = `${svgIcon('cloud-dl')}<span>Vérifier</span>`;
    }
  });
}
