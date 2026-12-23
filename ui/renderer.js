// FlowDL UI logic

let currentSettings = {};
let appHistory = [];
let activeTab = 'tab-video';
let activeHistoryFilter = 'all';
let currentAppVersion = '2.4.0';
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const UPDATE_CHECK_MIN_GAP_MS = 10 * 60 * 1000;
let isCheckingAppUpdate = false;
let lastAppUpdateCheckAt = 0;
let dismissedUpdateVersion = null;
let notifiedUpdateVersion = null;
let queuedUpdatePayload = null;
let pendingWhatsNewTimer = null;
const activeTasks = new Map();
const downloadQueueOrder = [];
const tabOrder = ['tab-video', 'tab-audio', 'tab-thumbnail', 'tab-history', 'tab-settings'];

function svgIcon(name, cls = 'icon') {
  return `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

const elements = {
  splashScreen: document.getElementById('splash-screen'),
  appShell: document.getElementById('app-shell'),
  navIndicator: document.getElementById('nav-indicator'),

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
  rnCountChip: document.getElementById('rn-count-chip'),
  rnListContainer: document.getElementById('rn-list-container'),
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
  settingMaxConcurrent: document.getElementById('setting-max-concurrent'),
  settingCookiesBrowser: document.getElementById('setting-cookies-browser'),
  settingCookiesHint: document.getElementById('setting-cookies-hint'),
  settingCookiesRow: document.getElementById('setting-cookies-row'),
  settingMinimizeTray: document.getElementById('setting-minimize-tray'),
  settingEnableTray: document.getElementById('setting-enable-tray'),
  settingHideDock: document.getElementById('setting-hide-dock'),
  settingLaunchAtLogin: document.getElementById('setting-launch-at-login'),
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
// MOTION DESIGN STARTUP SPLASH
// --------------------------------------------------
function runStartupSplash() {
  const splash = elements.splashScreen;
  if (!splash) return;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const holdMs = reduced ? 160 : 1080;
  const leaveMs = reduced ? 180 : 460;

  window.setTimeout(() => {
    splash.classList.add('is-leaving');
    if (elements.appShell && !reduced) {
      elements.appShell.classList.add('app-shell-enter');
      window.setTimeout(() => elements.appShell.classList.remove('app-shell-enter'), 520);
    }
    window.setTimeout(() => {
      splash.remove();
    }, leaveMs);
  }, holdMs);
}

// --------------------------------------------------
// SLIDING NAV INDICATOR & DIRECTIONAL TAB TRANSITIONS
// --------------------------------------------------
function positionNavIndicator(tabEl, immediate = false) {
  const ind = elements.navIndicator;
  if (!ind || !tabEl) return;
  if (immediate) ind.classList.add('no-transition');
  ind.style.width = `${tabEl.offsetWidth}px`;
  ind.style.transform = `translate3d(${tabEl.offsetLeft - 3}px, 0, 0)`;
  if (immediate) {
    void ind.offsetWidth;
    ind.classList.remove('no-transition');
  }
}

window.addEventListener('resize', () => {
  const activeBtn = document.querySelector(`.nav-tab[data-tab="${activeTab}"]`);
  positionNavIndicator(activeBtn, true);
});

function clearPanelTransitionTimer(panel) {
  if (panel && panel.__transTimer) {
    window.clearTimeout(panel.__transTimer);
    panel.__transTimer = null;
  }
}

function switchTab(tabId) {
  if (tabId === activeTab) return;
  const prevIdx = tabOrder.indexOf(activeTab);
  const nextIdx = tabOrder.indexOf(tabId);
  const goingRight = nextIdx >= prevIdx;

  const prevPanel = document.getElementById(activeTab);
  const nextPanel = document.getElementById(tabId);
  activeTab = tabId;

  elements.navTabs.forEach((t) => {
    const isActive = t.getAttribute('data-tab') === tabId;
    t.classList.toggle('active', isActive);
    if (isActive) positionNavIndicator(t);
  });

  if (prevPanel) {
    clearPanelTransitionTimer(prevPanel);
    prevPanel.classList.remove('active', 'enter-from-right', 'enter-from-left', 'exit-to-left', 'exit-to-right');
    void prevPanel.offsetWidth;
    prevPanel.classList.add(goingRight ? 'exit-to-left' : 'exit-to-right');
    prevPanel.__transTimer = window.setTimeout(() => {
      prevPanel.classList.remove('exit-to-left', 'exit-to-right');
      prevPanel.__transTimer = null;
    }, 160);
  }

  if (nextPanel) {
    clearPanelTransitionTimer(nextPanel);
    nextPanel.classList.remove('exit-to-left', 'exit-to-right', 'enter-from-right', 'enter-from-left');
    void nextPanel.offsetWidth;
    nextPanel.classList.add('active', goingRight ? 'enter-from-right' : 'enter-from-left');
    nextPanel.__transTimer = window.setTimeout(() => {
      nextPanel.classList.remove('enter-from-right', 'enter-from-left');
      nextPanel.__transTimer = null;
    }, 240);
  }

  if (tabId === 'tab-history') reloadHistoryUI();
  else if (tabId === 'tab-video' || tabId === 'tab-audio' || tabId === 'tab-thumbnail') refreshFinishedFilesStatus();
}

// --------------------------------------------------
// SEGMENTED RELEASE NOTES & VERSION HISTORY
// --------------------------------------------------
let rnMode = 'history'; // 'whats-new' | 'history' | 'update'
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

function buildReleaseSection(notes, idx, mode) {
  const section = document.createElement('article');
  section.className = 'rn-release';

  const ver = notes.version || '';
  const dateStr = formatReleaseDate(notes.date);
  let stateTag = '';
  if (mode === 'update') {
    stateTag = '<span class="rn-state-tag">Nouvelle</span>';
  } else if (ver && ver === currentAppVersion && idx === 0) {
    stateTag = '<span class="rn-state-tag">Actuelle</span>';
  }

  const heroHtml = notes.heroImage
    ? `<div class="rn-hero"><img src="${escapeHtml(notes.heroImage)}" alt="FlowDL v${escapeHtml(ver)}" onerror="this.parentElement.remove()"></div>`
    : '';

  const highlights = Array.isArray(notes.highlights) ? notes.highlights : [];
  const highlightsHtml = highlights.length
    ? `<div class="rn-highlights">${highlights
        .map((h) => {
          const hasImg = Boolean(h.image && h.image.trim());
          const tagCls = ['new', 'improved', 'fix'].includes(h.tagType) ? h.tagType : 'new';
          return `
            <div class="rn-highlight-item">
              <div class="rn-highlight-head">
                ${h.tag ? `<span class="rn-tag ${tagCls}">${escapeHtml(h.tag)}</span>` : ''}
                <h4>${escapeHtml(h.title)}</h4>
              </div>
              ${h.description ? `<p>${escapeHtml(h.description)}</p>` : ''}
              ${hasImg ? `<img src="${escapeHtml(h.image)}" class="rn-highlight-img" alt="${escapeHtml(h.title)}" onerror="this.remove()">` : ''}
            </div>
          `;
        })
        .join('')}</div>`
    : '';

  const imps = Array.isArray(notes.improvements) ? notes.improvements : [];
  const impsHtml = imps.length
    ? `<div class="rn-list"><h4>Améliorations</h4><ul>${imps.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul></div>`
    : '';

  const fixes = Array.isArray(notes.fixes) ? notes.fixes : [];
  const fixesHtml = fixes.length
    ? `<div class="rn-list"><h4>Corrections</h4><ul>${fixes.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul></div>`
    : '';

  section.innerHTML = `
    <div class="rn-release-meta">
      <span class="version-pill">v${escapeHtml(ver)}</span>
      ${dateStr ? `<span class="rn-date">${escapeHtml(dateStr)}</span>` : ''}
      ${stateTag}
    </div>
    ${heroHtml}
    <h3 class="rn-title">${escapeHtml(notes.title || `FlowDL v${ver}`)}</h3>
    ${notes.subtitle ? `<p class="rn-subtitle">${escapeHtml(notes.subtitle)}</p>` : ''}
    ${highlightsHtml}
    ${impsHtml}
    ${fixesHtml}
  `;

  return section;
}

function showReleaseNotesModal(notesOrList, mode = 'history', updatePayload = null) {
  const list = (Array.isArray(notesOrList) ? notesOrList : [notesOrList]).filter(Boolean);
  if (list.length === 0 || !elements.rnModal) return;

  rnMode = mode;
  pendingAppUpdate = updatePayload;

  const isUpdate = mode === 'update';
  elements.rnModeBadge.classList.toggle('update', isUpdate);
  if (isUpdate) {
    elements.rnModeBadge.textContent = list.length > 1 ? 'Mises à jour disponibles' : 'Mise à jour disponible';
    elements.rnCountChip.textContent = list.length > 1 ? `${list.length} versions` : `v${updatePayload.latestVersion}`;
  } else if (mode === 'history') {
    elements.rnModeBadge.textContent = 'Historique des versions';
    elements.rnCountChip.textContent = list.length > 1 ? `${list.length} versions` : `v${list[0].version || currentAppVersion}`;
  } else {
    elements.rnModeBadge.textContent = list.length > 1 ? 'Nouveautés depuis votre dernière version' : 'Nouveautés';
    elements.rnCountChip.textContent = list.length > 1 ? `${list.length} versions` : `v${list[0].version || currentAppVersion}`;
  }

  elements.rnListContainer.innerHTML = '';
  list.forEach((entry, idx) => {
    elements.rnListContainer.appendChild(buildReleaseSection(entry, idx, mode));
  });
  elements.rnListContainer.scrollTop = 0;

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

if (elements.btnRnClose) {
  elements.btnRnClose.addEventListener('click', () => {
    if (rnMode === 'update' && pendingAppUpdate && pendingAppUpdate.latestVersion) {
      dismissedUpdateVersion = pendingAppUpdate.latestVersion;
    }
    closeReleaseNotesModal();
  });
}
if (elements.btnRnSecondary) {
  elements.btnRnSecondary.addEventListener('click', () => {
    if (rnMode === 'update' && pendingAppUpdate && pendingAppUpdate.latestVersion) {
      dismissedUpdateVersion = pendingAppUpdate.latestVersion;
    }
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
        elements.appUpdateProgressModal.classList.add('hidden');
        await customAlert('Erreur', res.error);
      }
      return;
    }
    await closeReleaseNotesModal();
  });
}

if (elements.btnOpenWhatsNew) {
  elements.btnOpenWhatsNew.addEventListener('click', async () => {
    const history = await window.api.getReleaseHistory();
    showReleaseNotesModal(history, 'history');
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
  runStartupSplash();

  const initialTab = document.querySelector('.nav-tab.active');
  requestAnimationFrame(() => positionNavIndicator(initialTab, true));
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      positionNavIndicator(document.querySelector(`.nav-tab[data-tab="${activeTab}"]`), true);
    });
  }

  currentSettings = await window.api.getSettings();
  applySettingsToUI(currentSettings);

  const defaultDir = currentSettings.downloadDir || (await window.api.getDefaultDownloadDir());
  syncDownloadDirectories(defaultDir);

  await reloadHistoryUI();
  await loadInstalledBrowsersUI();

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

  try {
    currentAppVersion = await window.api.getAppVersion();
    const vEl = document.getElementById('settings-app-version');
    const bEl = document.getElementById('settings-version-badge');
    if (vEl) vEl.innerText = currentAppVersion;
    if (bEl) bEl.innerText = 'v' + currentAppVersion;
  } catch (e) {
    console.error(e);
  }

  // Show all release notes since lastSeenVersion (or full history on first launch), after splash finishes
  if (currentSettings.lastSeenVersion !== currentAppVersion) {
    pendingWhatsNewTimer = window.setTimeout(async () => {
      pendingWhatsNewTimer = null;
      if (rnMode === 'update' && elements.rnModal && !elements.rnModal.classList.contains('hidden')) {
        return;
      }
      try {
        const missed = await window.api.getReleaseNotesSince(currentSettings.lastSeenVersion || null);
        if (rnMode === 'update' && elements.rnModal && !elements.rnModal.classList.contains('hidden')) {
          return;
        }
        if (Array.isArray(missed) && missed.length > 0) {
          showReleaseNotesModal(missed, 'whats-new');
        }
      } catch (e) {
        console.error(e);
      }
    }, 1250);
  }

  checkAppUpdateSmart({ force: true });
  window.setInterval(() => {
    checkAppUpdateSmart({ reason: 'interval' });
  }, UPDATE_CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      flushQueuedUpdateModal();
      checkAppUpdateSmart({ reason: 'visibility' });
    }
  });
});

function buildUpdateNotesList(update) {
  if (Array.isArray(update.releaseNotesList) && update.releaseNotesList.length > 0) {
    return update.releaseNotesList;
  }
  if (update.releaseNotes) {
    return [update.releaseNotes];
  }
  return [{
    version: update.latestVersion,
    title: `FlowDL v${update.latestVersion}`,
    subtitle: 'Une nouvelle version est disponible.',
    highlights: [],
    improvements: [],
    fixes: [],
  }];
}

function isBlockingModalOpen() {
  const overlays = [
    elements.customDialogModal,
    elements.playlistModal,
    elements.appUpdateProgressModal,
    elements.updateModal,
  ];
  if (overlays.some((el) => el && !el.classList.contains('hidden'))) {
    return true;
  }
  return Boolean(rnMode === 'update' && elements.rnModal && !elements.rnModal.classList.contains('hidden'));
}

function flushQueuedUpdateModal() {
  if (!queuedUpdatePayload || document.hidden || isBlockingModalOpen()) return;
  const { list, update } = queuedUpdatePayload;
  if (update.latestVersion && update.latestVersion === dismissedUpdateVersion) {
    queuedUpdatePayload = null;
    return;
  }
  queuedUpdatePayload = null;
  showReleaseNotesModal(list, 'update', update);
}

async function checkAppUpdateSmart({ force = false, reason = 'auto' } = {}) {
  if (isCheckingAppUpdate) return;
  const now = Date.now();
  if (!force && lastAppUpdateCheckAt > 0 && now - lastAppUpdateCheckAt < UPDATE_CHECK_MIN_GAP_MS) {
    return;
  }
  isCheckingAppUpdate = true;
  lastAppUpdateCheckAt = now;
  try {
    const update = await window.api.checkAppUpdate();
    if (!update || !update.updateAvailable || !update.downloadUrl) return;
    if (pendingWhatsNewTimer) {
      window.clearTimeout(pendingWhatsNewTimer);
      pendingWhatsNewTimer = null;
    }
    if (update.latestVersion && update.latestVersion === dismissedUpdateVersion) return;

    const list = buildUpdateNotesList(update);
    if (document.hidden || isBlockingModalOpen()) {
      queuedUpdatePayload = { list, update };
      if (
        document.hidden &&
        update.latestVersion &&
        notifiedUpdateVersion !== update.latestVersion &&
        window.api.notifyUpdateAvailable
      ) {
        notifiedUpdateVersion = update.latestVersion;
        window.api.notifyUpdateAvailable(update.latestVersion).catch(() => {});
      }
      return;
    }
    queuedUpdatePayload = null;
    showReleaseNotesModal(list, 'update', update);
  } catch (e) {
    if (reason === 'startup' || force) console.error(e);
  } finally {
    isCheckingAppUpdate = false;
  }
}

function syncDownloadDirectories(dir) {
  if (!dir) return;
  currentSettings.downloadDir = dir;
  elements.settingDefaultDir.value = dir;
  elements.videoDir.value = dir;
  elements.audioDir.value = dir;
  elements.thumbDir.value = dir;
}

function updateCookiesHint(browserValue) {
  if (!elements.settingCookiesHint) return;
  if (!browserValue || browserValue === 'none') {
    elements.settingCookiesHint.textContent = 'Utilisée uniquement en secours si un lien exige une connexion.';
  } else {
    elements.settingCookiesHint.textContent = 'Essai sans session d\'abord, puis lecture locale uniquement si nécessaire.';
  }
}

async function loadInstalledBrowsersUI() {
  if (!elements.settingCookiesBrowser || !window.api.getInstalledBrowsers) return;
  try {
    const browsers = await window.api.getInstalledBrowsers();
    if (!Array.isArray(browsers) || browsers.length === 0) return;
    const saved = currentSettings.cookiesBrowser || 'none';
    elements.settingCookiesBrowser.innerHTML = '';
    const sorted = [
      ...browsers.filter((b) => b.id === 'none'),
      ...browsers.filter((b) => b.id !== 'none' && b.detected),
      ...browsers.filter((b) => b.id !== 'none' && !b.detected),
    ];
    sorted.forEach((b) => {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = b.id === 'none' ? b.label : (b.detected ? b.label : `${b.label} (non détecté)`);
      elements.settingCookiesBrowser.appendChild(opt);
    });
    elements.settingCookiesBrowser.value = sorted.some((b) => b.id === saved) ? saved : 'none';
    updateCookiesHint(elements.settingCookiesBrowser.value);
  } catch (e) {
    console.error(e);
  }
}

function focusCookiesSetting() {
  switchTab('tab-settings');
  window.setTimeout(() => {
    const row = elements.settingCookiesRow;
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.remove('is-highlighted');
    void row.offsetWidth;
    row.classList.add('is-highlighted');
    if (elements.settingCookiesBrowser) elements.settingCookiesBrowser.focus();
  }, 240);
}

function applySettingsToUI(settings) {
  elements.settingDefaultDir.value = settings.downloadDir || '';
  if (elements.settingCleanAccents) elements.settingCleanAccents.checked = settings.cleanFilenamesAccents !== false;
  elements.settingAutoMetadata.checked = settings.autoEmbedMetadata !== false;
  elements.settingAutoThumbnail.checked = settings.autoEmbedThumbnail !== false;
  if (elements.settingMaxConcurrent) {
    const val = Math.max(1, Math.min(5, Number(settings.maxConcurrentDownloads) || 2));
    elements.settingMaxConcurrent.value = String(val);
  }
  if (elements.settingCookiesBrowser) {
    const browserVal = settings.cookiesBrowser || 'none';
    if (Array.from(elements.settingCookiesBrowser.options).some((o) => o.value === browserVal)) {
      elements.settingCookiesBrowser.value = browserVal;
    }
    updateCookiesHint(browserVal);
  }
  elements.settingMinimizeTray.checked = settings.minimizeToTrayOnClose !== false;
  elements.settingEnableTray.checked = settings.enableTrayIcon !== false;
  if (elements.settingHideDock) elements.settingHideDock.checked = Boolean(settings.hideDockIconWhenHidden);
  if (elements.settingLaunchAtLogin) elements.settingLaunchAtLogin.checked = Boolean(settings.launchAtLogin);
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
  if (elements.settingMaxConcurrent) {
    currentSettings.maxConcurrentDownloads = Math.max(1, Math.min(5, Number(elements.settingMaxConcurrent.value) || 2));
  }
  if (elements.settingCookiesBrowser) {
    currentSettings.cookiesBrowser = elements.settingCookiesBrowser.value || 'none';
    updateCookiesHint(currentSettings.cookiesBrowser);
  }
  currentSettings.minimizeToTrayOnClose = elements.settingMinimizeTray.checked;
  currentSettings.enableTrayIcon = elements.settingEnableTray.checked;
  const prevLaunchAtLogin = Boolean(currentSettings.launchAtLogin);
  if (elements.settingHideDock) currentSettings.hideDockIconWhenHidden = elements.settingHideDock.checked;
  if (elements.settingLaunchAtLogin) currentSettings.launchAtLogin = elements.settingLaunchAtLogin.checked;
  currentSettings.showConsoleLog = elements.settingShowConsole.checked;
  elements.logPanel.classList.toggle('collapsed', !currentSettings.showConsoleLog);
  const saveRes = await window.api.saveSettings(currentSettings);
  if (saveRes && saveRes.success === false) {
    currentSettings.launchAtLogin = prevLaunchAtLogin;
    if (elements.settingLaunchAtLogin) elements.settingLaunchAtLogin.checked = prevLaunchAtLogin;
    await customAlert('Erreur', saveRes.error || 'Impossible d\'enregistrer le réglage.');
  }
  processQueue();
}

window.api.onSettingsUpdated((updated) => {
  if (updated) {
    currentSettings = { ...currentSettings, ...updated };
    applySettingsToUI(currentSettings);
  }
});

// --------------------------------------------------
// NAVIGATION & CONTROLS
// --------------------------------------------------
elements.navTabs.forEach((tab) => {
  tab.addEventListener('click', () => switchTab(tab.getAttribute('data-tab')));
});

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
  elements.settingMaxConcurrent,
  elements.settingCookiesBrowser,
  elements.settingMinimizeTray,
  elements.settingEnableTray,
  elements.settingHideDock,
  elements.settingLaunchAtLogin,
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
    else if (/(?:soundcloud\.com|snd\.sc)/i.test(hostLower)) platform = { key: 'soundcloud', name: 'SoundCloud', color: '#fb923c' };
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

function getQueueContainer(mode) {
  return mode === 'video' ? elements.videoQueueList : mode === 'audio' ? elements.audioQueueList : elements.thumbQueueList;
}

function getMaxConcurrent() {
  return Math.max(1, Math.min(5, Number(currentSettings.maxConcurrentDownloads) || 2));
}

function updateQueueHeaders() {
  ['video', 'audio', 'thumbnail'].forEach((mode) => {
    const key = mode === 'thumbnail' ? 'thumb' : mode;
    const summaryEl = document.getElementById(`${key}-queue-summary`);
    const clearBtn = document.getElementById(`btn-clear-${key}-queue`);
    const tasks = Array.from(activeTasks.values()).filter((t) => t.mode === mode && t.inDom !== false);
    const running = tasks.filter((t) => t.status === 'downloading' || t.status === 'preparing').length;
    const queued = tasks.filter((t) => t.status === 'queued').length;
    const done = tasks.filter((t) => t.status === 'finished' || t.status === 'missing' || t.status === 'failed' || t.status === 'cancelled').length;

    if (summaryEl) {
      const parts = [];
      if (running > 0) parts.push(`${running} en cours`);
      if (queued > 0) parts.push(`${queued} en attente`);
      if (parts.length > 0) {
        summaryEl.textContent = parts.join(' · ');
        summaryEl.classList.remove('hidden');
      } else {
        summaryEl.classList.add('hidden');
      }
    }
    if (clearBtn) {
      clearBtn.classList.toggle('hidden', done === 0);
    }
  });
}

function clearFinishedInPane(mode) {
  const container = getQueueContainer(mode);
  if (!container) return;
  Array.from(activeTasks.values())
    .filter((t) => t.mode === mode && (t.status === 'finished' || t.status === 'missing' || t.status === 'failed' || t.status === 'cancelled'))
    .forEach((t) => {
      const card = document.getElementById(t.id);
      if (card) removeTaskCardElement(card, container, t.id);
      else activeTasks.delete(t.id);
    });
  updateQueueHeaders();
}

function removeTaskCardElement(card, container, taskId) {
  const task = activeTasks.get(taskId);
  if (task) task.inDom = false;
  if (window.api.cleanupTaskCache) {
    window.api.cleanupTaskCache(taskId).catch(() => {});
  }
  card.classList.add('is-removing');
  window.setTimeout(() => {
    card.remove();
    activeTasks.delete(taskId);
    if (container && container.querySelectorAll('.download-item').length === 0) {
      const emptyState = container.querySelector('.empty-state');
      if (emptyState) emptyState.classList.remove('hidden');
    }
    updateQueueHeaders();
  }, 200);
}

['video', 'audio', 'thumbnail'].forEach((mode) => {
  const key = mode === 'thumbnail' ? 'thumb' : mode;
  const btn = document.getElementById(`btn-clear-${key}-queue`);
  if (btn) btn.addEventListener('click', () => clearFinishedInPane(mode));
});

function setCardVisualState(taskId, stateName, statusText, opts = {}) {
  const card = document.getElementById(taskId);
  if (!card) return;
  const dot = card.querySelector('.status-live-dot');
  const statusEl = card.querySelector('.item-status');
  const pb = card.querySelector('.item-progress-bar');
  const pctEl = card.querySelector('.item-percent');

  card.classList.toggle('is-active', stateName === 'preparing' || stateName === 'downloading');
  card.classList.toggle('is-failed', stateName === 'error');
  card.classList.toggle('is-missing', stateName === 'missing');

  if (dot) {
    dot.className = 'status-live-dot';
    if (stateName === 'preparing' || stateName === 'downloading') dot.classList.add('pulsing');
    else dot.classList.add(stateName);
  }
  if (statusEl) {
    if (statusText !== undefined) statusEl.innerText = statusText;
    if (stateName === 'finished') statusEl.style.color = '#34d399';
    else if (stateName === 'error') statusEl.style.color = '#f43f5e';
    else if (stateName === 'cancelled' || stateName === 'missing') statusEl.style.color = '#fbbf24';
    else if (stateName === 'queued') statusEl.style.color = 'var(--text-muted)';
    else statusEl.style.color = '';
  }
  if (pb) {
    pb.classList.remove('indeterminate', 'active', 'queued', 'finished', 'error', 'cancelled', 'missing');
    if (opts.indeterminate) {
      pb.classList.add('indeterminate');
      pb.style.width = '38%';
    } else if (stateName === 'downloading') {
      pb.classList.add('active');
    } else if (stateName === 'queued') {
      pb.classList.add('queued');
      pb.style.width = '100%';
    } else if (stateName === 'finished') {
      pb.classList.add('finished');
      pb.style.width = '100%';
    } else if (stateName === 'error') {
      pb.classList.add('error');
      pb.style.width = '100%';
    } else if (stateName === 'cancelled') {
      pb.classList.add('cancelled');
      pb.style.width = '100%';
    } else if (stateName === 'missing') {
      pb.classList.add('missing');
      pb.style.width = '100%';
    }
  }
  if (pctEl && opts.percentText !== undefined) {
    pctEl.innerText = opts.percentText;
  }
}

async function launchQueuedDownload(task) {
  checkAppUpdateSmart({ reason: 'download' });
  task.status = 'downloading';
  updateQueueHeaders();
  const card = document.getElementById(task.id);
  const bc = card?.querySelector('.btn-cancel-task');
  if (bc) bc.style.display = '';
  const initialMsg = task.isResume ? 'Reprise du téléchargement...' : 'Préparation du flux...';
  setCardVisualState(task.id, 'downloading', initialMsg, { indeterminate: true, percentText: '' });

  let res = null;
  try {
    res = await window.api.startDownload({
      taskId: task.id,
      url: task.url,
      mode: task.mode,
      format: task.format,
      quality: task.quality,
      destDir: task.destDir,
      conflictAction: task.conflictAction || 'replace',
      thumbnailUrl: task.thumbnail || extractYouTubeThumbnail(task.url),
      embedMetadata: task.options?.embedMetadata,
      embedThumbnail: task.options?.embedThumbnail,
      isResume: Boolean(task.isResume),
    });
  } catch (e) {
    logMsg(`[ERR] Démarrage impossible : ${e?.message || e}`);
    updateTaskCardError(task.id, 'Impossible de démarrer le téléchargement.', 'generic', false);
    processQueue();
    return;
  }
  if (!res || !res.started) {
    updateTaskCardError(task.id, 'Impossible de démarrer le téléchargement.', 'generic', false);
    processQueue();
  }
}

function enqueueDownload(taskId) {
  const task = activeTasks.get(taskId);
  if (!task || task.cancelledBeforeStart || task.inDom === false) return;
  if (!downloadQueueOrder.includes(taskId)) downloadQueueOrder.push(taskId);
  task.status = 'queued';
  setCardVisualState(taskId, 'queued', 'En attente dans la file...', { percentText: '' });
  updateQueueHeaders();
  processQueue();
}

function processQueue() {
  const maxSlots = getMaxConcurrent();
  let runningCount = 0;
  for (const t of activeTasks.values()) {
    if (t.status === 'downloading') runningCount += 1;
  }
  while (runningCount < maxSlots && downloadQueueOrder.length > 0) {
    const nextId = downloadQueueOrder.shift();
    const task = activeTasks.get(nextId);
    if (!task || task.status !== 'queued' || task.inDom === false || task.cancelledBeforeStart) continue;
    runningCount += 1;
    launchQueuedDownload(task);
  }
  updateQueueHeaders();
}

function retryTask(taskId) {
  const task = activeTasks.get(taskId);
  if (!task) return;
  const card = document.getElementById(taskId);
  if (card) {
    const oldActions = card.querySelector('.item-actions');
    if (oldActions) oldActions.remove();
    const bc = card.querySelector('.btn-cancel-task');
    if (bc) bc.style.display = '';
    card.querySelector('.meta-speed').innerText = '';
    card.querySelector('.meta-eta').innerText = '';
  }
  task.cancelledBeforeStart = false;
  task.isResume = true;
  enqueueDownload(taskId);
}

function stopCardStatusTicker(taskId) {
  const task = activeTasks.get(taskId);
  if (task && task.statusTimer) {
    window.clearTimeout(task.statusTimer);
    task.statusTimer = null;
  }
}

function startMetadataStatusTicker(taskId, mode, platformKey) {
  stopCardStatusTicker(taskId);
  const task = activeTasks.get(taskId);
  if (!task) return;
  const artLabel = mode === 'audio' || platformKey === 'soundcloud'
    ? 'Récupération de la pochette...'
    : 'Récupération de la miniature...';
  task.statusTimer = window.setTimeout(() => {
    const cur = activeTasks.get(taskId);
    if (cur && cur.status === 'preparing' && !cur.cancelledBeforeStart) {
      updateTaskCardStatus(taskId, artLabel);
    }
  }, 850);
}

function buildProvisionalTitle(platform, mode) {
  const platName = platform && platform.key !== 'generic' && platform.key !== 'invalid' ? platform.name : '';
  if (platName) {
    if (mode === 'audio' || platform.key === 'soundcloud') return `Nouveau titre ${platName}`;
    if (mode === 'thumbnail') return `Miniature ${platName}`;
    return `Nouvelle vidéo ${platName}`;
  }
  if (mode === 'audio') return 'Nouvel audio';
  if (mode === 'thumbnail') return 'Nouvelle miniature';
  return 'Nouvelle vidéo';
}

async function resolveAndEnqueueTask(taskId, mode, url, format, quality, destDir, options = {}, trackMetadata = null, platform = null) {
  const task = activeTasks.get(taskId);
  if (!task || task.cancelledBeforeStart) return;
  const pKey = platform?.key || 'generic';
  const artWord = mode === 'audio' || pKey === 'soundcloud' ? 'de la pochette' : 'de la miniature';
  const fetchMsg = trackMetadata?.title
    ? `Récupération ${artWord}...`
    : 'Récupération du titre...';

  setCardVisualState(taskId, 'preparing', fetchMsg, { indeterminate: true, percentText: '' });
  startMetadataStatusTicker(taskId, mode, pKey);

  let conflictAction = 'replace';
  let meta = null;
  try {
    meta = await window.api.getMetadata(url);
  } catch (e) {
    logMsg(`[INFO] Analyse métadonnées ignorée : ${e?.message || e}`);
  }
  stopCardStatusTicker(taskId);
  if (!activeTasks.has(taskId) || activeTasks.get(taskId).cancelledBeforeStart) return;

  if (meta && !meta.success && meta.errorKind === 'drm') {
    updateTaskCardError(taskId, meta.error || 'Contenu protégé par le diffuseur, téléchargement impossible.', 'drm', false);
    processQueue();
    return;
  }

  let resolvedThumbUrl = null;
  if (meta && meta.success) {
    if (meta.title) {
      updateTaskCardMetadata(taskId, meta);
      if (mode === 'audio') attachSuggestionButton(taskId, meta);
      let check = null;
      try {
        check = await window.api.checkExistingFile({ title: meta.title, mode, format, destDir, url });
      } catch (e) {
        logMsg(`[INFO] Vérification fichier existant ignorée : ${e?.message || e}`);
      }
      if (!activeTasks.has(taskId) || activeTasks.get(taskId).cancelledBeforeStart) return;
      if (check && check.exists) {
        setCardVisualState(taskId, 'queued', 'En attente de confirmation...', { percentText: '' });
        const choice = await showConflictModal(check.fileName || `${check.title}.${check.ext}`);
        if (!activeTasks.has(taskId) || activeTasks.get(taskId).cancelledBeforeStart) return;
        if (choice === 'ignore') {
          updateTaskCardCancelled(taskId, 'Ignoré');
          return;
        }
        conflictAction = choice;
      }
    }
    if (meta.thumbnail) resolvedThumbUrl = meta.thumbnail;
  }
  if (!resolvedThumbUrl) resolvedThumbUrl = extractYouTubeThumbnail(url);

  const cur = activeTasks.get(taskId);
  if (!cur || cur.cancelledBeforeStart) return;
  cur.conflictAction = conflictAction;
  cur.thumbnail = cur.thumbnail || resolvedThumbUrl;
  cur.format = format;
  cur.quality = quality;
  cur.destDir = destDir;
  cur.options = options;
  enqueueDownload(taskId);
}

async function startSingleDownload(mode, url, format, quality, destDir, options = {}, trackMetadata = null) {
  const parsed = normalizeAndDetectUrl(url);
  const platform = parsed.platform;
  const container = getQueueContainer(mode);
  const taskId = `task_${mode}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const emptyState = container.querySelector('.empty-state');
  if (emptyState) emptyState.classList.add('hidden');
  createTaskCard(mode, taskId, url, container, { platform, format, quality, destDir, options, trackMetadata });
  if (trackMetadata) updateTaskCardMetadata(taskId, { title: trackMetadata.title, artist: trackMetadata.uploader });
  updateQueueHeaders();
  resolveAndEnqueueTask(taskId, mode, url, format, quality, destDir, options, trackMetadata, platform);
}

async function handleDownloadTrigger(mode, rawUrl, format, quality, destDir, options = {}) {
  const parsedUrl = normalizeAndDetectUrl(rawUrl);
  if (!parsedUrl.valid) return;
  const url = parsedUrl.url;
  const platform = parsedUrl.platform;
  if (mode === 'video' && platform.key === 'soundcloud') {
    logMsg('[INFO] SoundCloud : extraction audio.');
  }

  // Create the task card INSTANTLY before any network call so slow connections never look frozen.
  const container = getQueueContainer(mode);
  const taskId = `task_${mode}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const emptyState = container.querySelector('.empty-state');
  if (emptyState) emptyState.classList.add('hidden');
  createTaskCard(mode, taskId, url, container, { platform, format, quality, destDir, options });
  const connectMsg = platform && platform.key !== 'generic'
    ? `Connexion à ${platform.name}...`
    : 'Analyse du lien...';
  setCardVisualState(taskId, 'preparing', connectMsg, { indeterminate: true, percentText: '' });
  updateQueueHeaders();

  const looksLikeList = /[?&]list=|\/sets\/|\/playlists?\//i.test(url);
  if (looksLikeList) {
    updateTaskCardStatus(taskId, 'Récupération de la playlist...');
  }

  logMsg('[INFO] Analyse du lien...');
  let playlistInfo = null;
  try {
    playlistInfo = await window.api.getPlaylistInfo(url);
  } catch (e) {
    logMsg(`[INFO] Vérification playlist ignorée : ${e?.message || e}`);
  }
  const placeholderTask = activeTasks.get(taskId);
  if (!placeholderTask || placeholderTask.cancelledBeforeStart) return;

  if (playlistInfo && !playlistInfo.success && playlistInfo.errorKind === 'drm') {
    updateTaskCardError(taskId, playlistInfo.error || 'Contenu protégé par le diffuseur, téléchargement impossible.', 'drm', false);
    processQueue();
    return;
  }

  if (playlistInfo && playlistInfo.success && playlistInfo.isPlaylist && playlistInfo.items && playlistInfo.items.length > 1) {
    const placeholderCard = document.getElementById(taskId);
    if (placeholderCard) {
      placeholderCard.remove();
      activeTasks.delete(taskId);
    }
    if (container.querySelectorAll('.download-item').length === 0 && emptyState) {
      emptyState.classList.remove('hidden');
    }
    updateQueueHeaders();
    const selectedItems = await showPlaylistModal(playlistInfo);
    if (selectedItems && selectedItems.length > 0) {
      selectedItems.forEach((item) => startSingleDownload(mode, item.url, format, quality, destDir, options, item));
    }
    return;
  }

  // Never abort before trying metadata + startDownload (avoids false positives on SoundCloud secret links / transient 403)
  if (playlistInfo && !playlistInfo.success) {
    logMsg(`[INFO] Vérification playlist ignorée : ${playlistInfo.error}`);
  }
  resolveAndEnqueueTask(taskId, mode, url, format, quality, destDir, options, null, platform);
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
function createTaskCard(mode, taskId, url, container, metaInit = {}) {
  const initialThumb = extractYouTubeThumbnail(url);
  const platform = metaInit.platform || normalizeAndDetectUrl(url).platform;
  activeTasks.set(taskId, {
    id: taskId,
    url,
    mode,
    platform,
    format: metaInit.format,
    quality: metaInit.quality,
    destDir: metaInit.destDir,
    options: metaInit.options || {},
    status: 'preparing',
    inDom: true,
    cancelledBeforeStart: false,
    isResume: false,
    thumbnail: initialThumb,
  });

  const placeholderTitle = metaInit.trackMetadata?.title || buildProvisionalTitle(platform, mode);
  const thumbIcon = mode === 'audio' || platform?.key === 'soundcloud' ? 'music' : mode === 'thumbnail' ? 'image' : 'video';
  const card = document.createElement('div');
  card.className = 'download-item is-active';
  card.id = taskId;
  const thumbInner = initialThumb
    ? `<img src="${escapeHtml(initialThumb)}" class="item-thumb fade-in" alt="" onerror="this.src='icone.png'">`
    : `<div class="thumb-skeleton">${svgIcon(thumbIcon)}</div>`;
  card.innerHTML = `
    <div class="item-thumb-wrap">${thumbInner}</div>
    <div class="item-details">
      <div class="item-title-row">
        <div class="item-title${metaInit.trackMetadata?.title ? '' : ' is-placeholder'}" title="${escapeHtml(url)}">${escapeHtml(placeholderTitle)}</div>
        <button class="btn-cancel-task" title="Annuler" type="button">Annuler</button>
        <button class="btn-hide-queue" title="Retirer" aria-label="Retirer" type="button">${svgIcon('x')}</button>
      </div>
      <div class="item-status-row">
        <span class="status-live-wrap">
          <span class="status-live-dot pulsing"></span>
          <span class="item-status">Analyse du lien...</span>
        </span>
        <span class="item-percent"></span>
      </div>
      <div class="item-progress-track"><div class="item-progress-bar indeterminate"></div></div>
      <div class="item-meta"><span class="meta-speed"></span><span class="meta-eta"></span></div>
      <div class="suggestion-slot"></div>
    </div>
  `;
  card.querySelector('.btn-cancel-task').addEventListener('click', async () => {
    const task = activeTasks.get(taskId);
    if (!task) return;
    stopCardStatusTicker(taskId);
    if (task.status === 'preparing' || task.status === 'queued') {
      task.cancelledBeforeStart = true;
      updateTaskCardCancelled(taskId, 'Annulé');
      processQueue();
      return;
    }
    task.status = 'cancelled';
    updateTaskCardCancelled(taskId, 'Annulation...');
    await window.api.cancelDownload(taskId);
    processQueue();
  });
  card.querySelector('.btn-hide-queue').addEventListener('click', async () => {
    const task = activeTasks.get(taskId);
    if (task) {
      stopCardStatusTicker(taskId);
      task.cancelledBeforeStart = true;
      if (task.status === 'downloading') await window.api.cancelDownload(taskId);
    }
    removeTaskCardElement(card, container, taskId);
    processQueue();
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
    const wrap = card.querySelector('.item-thumb-wrap');
    const existingImg = wrap?.querySelector('img.item-thumb');
    if (wrap && (!existingImg || existingImg.getAttribute('src') !== thumbUrl)) {
      const img = document.createElement('img');
      img.className = 'item-thumb fade-in';
      img.alt = '';
      img.src = thumbUrl;
      img.onerror = () => { img.src = 'icone.png'; };
      wrap.innerHTML = '';
      wrap.appendChild(img);
    }
  }
  if (metadata.title) {
    const titleEl = card.querySelector('.item-title');
    titleEl.innerText = metadata.title;
    titleEl.title = metadata.title;
    titleEl.classList.remove('is-placeholder');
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
    const exists = await window.api.checkFileExists(task.filePath).catch(() => ({ exists: true }));
    if (exists && exists.exists === false) {
      markTaskCardMissing(taskId);
      reloadHistoryUI();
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
  setCardVisualState(taskId, 'cancelled', msg, { percentText: '' });
  const bc = card.querySelector('.btn-cancel-task');
  if (bc) bc.style.display = 'none';
  card.querySelector('.meta-speed').innerText = '';
  card.querySelector('.meta-eta').innerText = '';

  const details = card.querySelector('.item-details');
  if (details && !card.querySelector('.item-actions') && msg !== 'Ignoré' && msg !== 'Annulation...') {
    const actionsRow = document.createElement('div');
    actionsRow.className = 'item-actions';
    actionsRow.innerHTML = `<button class="btn-action btn-retry" type="button">${svgIcon('refresh')}<span>Reprendre</span></button>`;
    actionsRow.querySelector('.btn-retry').addEventListener('click', () => retryTask(taskId));
    details.appendChild(actionsRow);
  }
  updateQueueHeaders();
}

function updateTaskCardError(taskId, msg, errorKind = 'generic', needsUpdate = false) {
  const card = document.getElementById(taskId);
  if (!card) return;
  const task = activeTasks.get(taskId);
  if (task) {
    task.status = 'failed';
    task.errorKind = errorKind;
  }
  setCardVisualState(taskId, 'error', msg || 'Échec', { percentText: '' });
  const bc = card.querySelector('.btn-cancel-task');
  if (bc) bc.style.display = 'none';
  card.querySelector('.meta-speed').innerText = '';
  card.querySelector('.meta-eta').innerText = '';

  const details = card.querySelector('.item-details');
  if (details) {
    const oldActions = card.querySelector('.item-actions');
    if (oldActions) oldActions.remove();
    const actionsRow = document.createElement('div');
    actionsRow.className = 'item-actions';

    if (errorKind !== 'drm') {
      const retryBtn = document.createElement('button');
      retryBtn.className = 'btn-action btn-retry';
      retryBtn.type = 'button';
      retryBtn.innerHTML = `${svgIcon('refresh')}<span>Réessayer</span>`;
      retryBtn.addEventListener('click', () => retryTask(taskId));
      actionsRow.appendChild(retryBtn);
    }

    if (errorKind === 'age_or_login' && (!currentSettings.cookiesBrowser || currentSettings.cookiesBrowser === 'none')) {
      const sessionBtn = document.createElement('button');
      sessionBtn.className = 'btn-action btn-warn-action';
      sessionBtn.type = 'button';
      sessionBtn.innerHTML = `${svgIcon('user')}<span>Utiliser ma session</span>`;
      sessionBtn.addEventListener('click', focusCookiesSetting);
      actionsRow.appendChild(sessionBtn);
    } else if (errorKind === 'cookies_error') {
      const sessionBtn = document.createElement('button');
      sessionBtn.className = 'btn-action btn-warn-action';
      sessionBtn.type = 'button';
      sessionBtn.innerHTML = `${svgIcon('user')}<span>Changer de navigateur</span>`;
      sessionBtn.addEventListener('click', focusCookiesSetting);
      actionsRow.appendChild(sessionBtn);
    }

    if (needsUpdate || errorKind === 'needs_update') {
      const updBtn = document.createElement('button');
      updBtn.className = 'btn-action btn-warn-action';
      updBtn.type = 'button';
      updBtn.innerHTML = `${svgIcon('cloud-dl')}<span>Mettre à jour</span>`;
      updBtn.addEventListener('click', triggerYtdlpUpdate);
      actionsRow.appendChild(updBtn);
    }

    if (actionsRow.children.length > 0) details.appendChild(actionsRow);
  }
  updateQueueHeaders();
}

function markTaskCardMissing(taskId) {
  const card = document.getElementById(taskId);
  const task = activeTasks.get(taskId);
  if (!card || !task || task.status === 'missing') return;
  task.status = 'missing';
  activeTasks.set(taskId, task);
  setCardVisualState(taskId, 'missing', 'Fichier déplacé ou supprimé', { percentText: '' });
  const sug = card.querySelector('.btn-suggest-rename');
  if (sug) sug.remove();
  const details = card.querySelector('.item-details');
  if (details) {
    const oldActions = card.querySelector('.item-actions');
    if (oldActions) oldActions.remove();
    const actionsRow = document.createElement('div');
    actionsRow.className = 'item-actions';
    actionsRow.innerHTML = `
      <button class="btn-action btn-retry" type="button">${svgIcon('refresh')}<span>Retélécharger</span></button>
    `;
    actionsRow.querySelector('.btn-retry').addEventListener('click', () => {
      task.isResume = false;
      task.cancelledBeforeStart = false;
      const oldA = card.querySelector('.item-actions');
      if (oldA) oldA.remove();
      enqueueDownload(taskId);
    });
    details.appendChild(actionsRow);
  }
  updateQueueHeaders();
}

async function refreshFinishedFilesStatus() {
  const candidates = Array.from(activeTasks.values()).filter(
    (t) => t.inDom !== false && t.filePath && (t.status === 'finished' || t.status === 'missing')
  );
  await Promise.all(
    candidates.map(async (t) => {
      try {
        const res = await window.api.checkFileExists(t.filePath);
        if (res && res.exists === false && t.status === 'finished') {
          markTaskCardMissing(t.id);
        } else if (res && res.exists === true && t.status === 'missing') {
          setCardVisualState(t.id, 'finished', 'Terminé', { percentText: '100%' });
          const card = document.getElementById(t.id);
          const oldA = card?.querySelector('.item-actions');
          if (oldA) oldA.remove();
          makeTaskCardInteractive(t.id, t.filePath);
        }
      } catch (_) {}
    })
  );
}

window.addEventListener('focus', () => {
  refreshFinishedFilesStatus();
  if (activeTab === 'tab-history') reloadHistoryUI();
  flushQueuedUpdateModal();
  checkAppUpdateSmart({ reason: 'focus' });
});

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
  updateQueueHeaders();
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
    const t = activeTasks.get(taskId);
    const exists = await window.api.checkFileExists(t.filePath).catch(() => ({ exists: true }));
    if (exists && exists.exists === false) {
      markTaskCardMissing(taskId);
      reloadHistoryUI();
      return;
    }
    const res = await window.api.openFile(t.filePath);
    if (!res.success) {
      markTaskCardMissing(taskId);
      reloadHistoryUI();
    }
  });
  actionsRow.querySelector('.btn-show-folder').addEventListener('click', async () => {
    const t = activeTasks.get(taskId);
    const exists = await window.api.checkFileExists(t.filePath).catch(() => ({ exists: true }));
    if (exists && exists.exists === false) {
      markTaskCardMissing(taskId);
      reloadHistoryUI();
      return;
    }
    const res = await window.api.showInFolder(t.filePath);
    if (!res.success) {
      markTaskCardMissing(taskId);
      reloadHistoryUI();
    }
  });
  actionsRow.querySelector('.btn-rename').addEventListener('click', async () => {
    const t = activeTasks.get(taskId);
    const exists = await window.api.checkFileExists(t.filePath).catch(() => ({ exists: true }));
    if (exists && exists.exists === false) {
      markTaskCardMissing(taskId);
      reloadHistoryUI();
      return;
    }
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
        refreshFinishedFilesStatus();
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
window.api.onDownloadProgress(({ taskId, percent, speed, eta, status, stage }) => {
  const card = document.getElementById(taskId);
  if (!card) return;
  const task = activeTasks.get(taskId);
  if (task && (task.status === 'cancelled' || task.status === 'failed' || task.status === 'finished')) return;

  const isIndeterminate = stage === 'starting' || stage === 'retrying' || stage === 'resuming';
  if (percent !== undefined) {
    setCardVisualState(taskId, 'downloading', status, { percentText: `${Math.round(percent)}%` });
    const pb = card.querySelector('.item-progress-bar');
    if (pb) pb.style.width = `${Math.max(2, percent)}%`;
  } else if (isIndeterminate) {
    setCardVisualState(taskId, 'downloading', status, { indeterminate: true, percentText: '' });
  } else if (status) {
    card.querySelector('.item-status').innerText = status;
  }
  if (speed) card.querySelector('.meta-speed').innerText = speed;
  if (eta) card.querySelector('.meta-eta').innerText = `Restant : ${eta}`;
});

window.api.onDownloadStatus(({ taskId, success, cancelled, error, errorKind, needsUpdate, filePath }) => {
  const card = document.getElementById(taskId);
  if (!card) {
    const t = activeTasks.get(taskId);
    if (t) t.status = cancelled ? 'cancelled' : success ? 'finished' : 'failed';
    processQueue();
    return;
  }
  if (cancelled) {
    updateTaskCardCancelled(taskId);
    processQueue();
    return;
  }
  if (success) {
    setCardVisualState(taskId, 'finished', 'Terminé', { percentText: '100%' });
    card.querySelector('.meta-speed').innerText = '';
    card.querySelector('.meta-eta').innerText = '';
    makeTaskCardInteractive(taskId, filePath);
    processQueue();
  } else {
    updateTaskCardError(taskId, error || 'Échec', errorKind || 'generic', Boolean(needsUpdate));
    processQueue();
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
      ? '<span class="status-dot exists" title="Le fichier est présent dans votre dossier">Présent</span>'
      : '<span class="status-dot missing" title="Le fichier a été déplacé ou supprimé">Déplacé ou supprimé</span>';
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
        if (!res.success) {
          reloadHistoryUI();
          refreshFinishedFilesStatus();
        }
      });
      row.querySelector('.btn-folder-history').addEventListener('click', async () => {
        const res = await window.api.showInFolder(item.filePath);
        if (!res.success) {
          reloadHistoryUI();
          refreshFinishedFilesStatus();
        }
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
window.api.onAppUpdateProgress(({ percent, status, done }) => {
  elements.appUpdateProgressBar.style.width = `${percent}%`;
  elements.appUpdateProgressStatus.innerText = status;
  if (done) {
    setTimeout(() => {
      elements.appUpdateProgressModal.classList.add('hidden');
    }, 600);
  }
});

const btnCheckUpdateSettings = document.getElementById('btn-check-app-update-settings');
if (btnCheckUpdateSettings) {
  btnCheckUpdateSettings.addEventListener('click', async () => {
    btnCheckUpdateSettings.disabled = true;
    btnCheckUpdateSettings.innerHTML = '<span>Vérification...</span>';
    try {
      const currentVer = await window.api.getAppVersion();
      const update = await window.api.checkAppUpdate();
      lastAppUpdateCheckAt = Date.now();
      if (update && update.updateAvailable && update.downloadUrl) {
        dismissedUpdateVersion = null;
        queuedUpdatePayload = null;
        const list = buildUpdateNotesList(update);
        showReleaseNotesModal(list, 'update', update);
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
