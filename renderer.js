// ----------------------------------------------------
// FLOWDL - LOGIQUE RENDU (INTERFACE UTILISATEUR)
// ----------------------------------------------------

const elements = {
  initOverlay: document.getElementById('init-overlay'),
  initStatusText: document.getElementById('init-status-text'),
  initProgressBar: document.getElementById('init-progress-bar'),
  
  inputUrl: document.getElementById('input-url'),
  btnPaste: document.getElementById('btn-paste'),
  btnUpdateYtdlp: document.getElementById('btn-update-ytdlp'),
  
  toggleVideo: document.getElementById('toggle-video'),
  toggleAudio: document.getElementById('toggle-audio'),
  selectFormat: document.getElementById('select-format'),
  selectQuality: document.getElementById('select-quality'),
  
  inputDir: document.getElementById('input-dir'),
  btnBrowseDir: document.getElementById('btn-browse-dir'),
  btnDownload: document.getElementById('btn-download'),
  
  queueList: document.getElementById('queue-list'),
  queueEmpty: document.getElementById('queue-empty'),
  
  btnToggleLogs: document.getElementById('btn-toggle-logs'),
  logPanel: document.getElementById('log-panel'),
  logOutput: document.getElementById('log-output'),
  btnClearLogs: document.getElementById('btn-clear-logs'),
  
  updateModal: document.getElementById('update-modal'),
  btnModalCancel: document.getElementById('btn-modal-cancel'),
  btnModalUpdate: document.getElementById('btn-modal-update'),
  
  updateProgressModal: document.getElementById('update-progress-modal'),
  updateProgressBar: document.getElementById('update-progress-bar'),
  updateModalStatus: document.getElementById('update-modal-status'),
  updateModalTitle: document.getElementById('update-modal-title'),

  // App updates
  appUpdateModal: document.getElementById('app-update-modal'),
  btnAppUpdateCancel: document.getElementById('btn-app-update-cancel'),
  btnAppUpdateConfirm: document.getElementById('btn-app-update-confirm'),
  appNewVersionTag: document.getElementById('app-new-version-tag'),
  appUpdateProgressModal: document.getElementById('app-update-progress-modal'),
  appUpdateProgressBar: document.getElementById('app-update-progress-bar'),
  appUpdateProgressStatus: document.getElementById('app-update-progress-status')
};

// Variables globales
let activeMode = 'video'; // 'video' ou 'audio'
let downloadDir = '';
const tasks = new Map();

// Formats disponibles
const formats = {
  video: [
    { value: 'mp4', label: 'MP4 (Standard / Compatible)' },
    { value: 'mkv', label: 'MKV (Matroska Container)' },
    { value: 'webm', label: 'WebM (Moderne / Léger)' }
  ],
  audio: [
    { value: 'mp3', label: 'MP3 (MPEG Audio)' },
    { value: 'wav', label: 'WAV (Non compressé)' },
    { value: 'm4a', label: 'M4A (AAC Audio)' },
    { value: 'flac', label: 'FLAC (Lossless)' }
  ]
};

// Qualités disponibles
const qualities = {
  video: [
    { value: 'best', label: 'Meilleure disponible' },
    { value: 'video-1080p', label: '1080p (Full HD)' },
    { value: 'video-720p', label: '720p (HD)' },
    { value: 'video-480p', label: '480p (Standard)' }
  ],
  audio: [
    { value: 'audio-high', label: 'Haute Qualité (320 kbps)' },
    { value: 'audio-low', label: 'Qualité Standard (192 kbps)' },
    { value: 'audio-light', label: 'Qualité Économique (128 kbps)' }
  ]
};

// ----------------------------------------------------
// INITIALISATION DE L'APPLICATION
// ----------------------------------------------------
window.addEventListener('DOMContentLoaded', async () => {
  // 1. Configurer le sélecteur de format et qualité par défaut
  updateFormatAndQualitySelectors();
  
  // 2. Récupérer le dossier de téléchargement par défaut
  downloadDir = await window.api.getDefaultDownloadDir();
  elements.inputDir.value = downloadDir;

  // 3. Vérifier les outils requis (yt-dlp, FFmpeg)
  const check = await window.api.checkBinaries();
  if (!check.ready) {
    elements.initOverlay.classList.remove('hidden');
    const result = await window.api.downloadBinaries();
    if (result.success) {
      elements.initOverlay.classList.add('hidden');
    } else {
      elements.initStatusText.innerText = "Erreur fatale : " + result.error;
      elements.initStatusText.style.color = '#f43f5e';
    }
  } else {
    elements.initOverlay.classList.add('hidden');
  }

  // 4. Vérifier les mises à jour de l'application
  window.api.checkAppUpdate().then(update => {
    if (update && update.updateAvailable && update.downloadUrl) {
      showAppUpdateModal(update);
    }
  }).catch(err => {
    console.error("Erreur vérification mise à jour app:", err);
  });
});

// ----------------------------------------------------
// GESTIONNAIRES D'ÉVÉNEMENTS FRONT
// ----------------------------------------------------

// Changement de format (Vidéo vs Audio)
elements.toggleVideo.addEventListener('click', () => {
  if (activeMode !== 'video') {
    activeMode = 'video';
    elements.toggleVideo.classList.add('active');
    elements.toggleAudio.classList.remove('active');
    updateFormatAndQualitySelectors();
  }
});

elements.toggleAudio.addEventListener('click', () => {
  if (activeMode !== 'audio') {
    activeMode = 'audio';
    elements.toggleAudio.classList.add('active');
    elements.toggleVideo.classList.remove('active');
    updateFormatAndQualitySelectors();
  }
});

// Changement de format dropdown
elements.selectFormat.addEventListener('change', () => {
  updateFormatAndQualitySelectors(true);
});

function updateFormatAndQualitySelectors(preserveFormat = false) {
  const currentFormat = elements.selectFormat.value;
  
  // 1. Peupler les formats si non préservé
  if (!preserveFormat) {
    elements.selectFormat.innerHTML = '';
    formats[activeMode].forEach(f => {
      const opt = document.createElement('option');
      opt.value = f.value;
      opt.innerText = f.label;
      elements.selectFormat.appendChild(opt);
    });
  }
  
  // 2. Peupler les qualités basées sur le mode et le format
  const selectedFormat = elements.selectFormat.value;
  elements.selectQuality.innerHTML = '';
  
  if (activeMode === 'video') {
    qualities.video.forEach(q => {
      const opt = document.createElement('option');
      opt.value = q.value;
      opt.innerText = q.label;
      elements.selectQuality.appendChild(opt);
    });
    elements.selectQuality.disabled = false;
  } else {
    // Mode Audio
    if (selectedFormat === 'wav' || selectedFormat === 'flac') {
      const opt = document.createElement('option');
      opt.value = 'lossless';
      opt.innerText = 'Qualité d\'origine (Sans perte)';
      elements.selectQuality.appendChild(opt);
      elements.selectQuality.disabled = true;
    } else {
      qualities.audio.forEach(q => {
        const opt = document.createElement('option');
        opt.value = q.value;
        opt.innerText = q.label;
        elements.selectQuality.appendChild(opt);
      });
      elements.selectQuality.disabled = false;
    }
  }
}

// Coller l'URL
elements.btnPaste.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      elements.inputUrl.value = text.trim();
    }
  } catch (err) {
    console.error('Erreur d\'accès au presse-papier:', err);
  }
});

// Parcourir les répertoires
elements.btnBrowseDir.addEventListener('click', async () => {
  const chosen = await window.api.selectDownloadDir();
  if (chosen) {
    downloadDir = chosen;
    elements.inputDir.value = chosen;
  }
});

// Basculer l'affichage de la console logs
elements.btnToggleLogs.addEventListener('click', () => {
  elements.logPanel.classList.toggle('collapsed');
});

// Effacer la console
elements.btnClearLogs.addEventListener('click', () => {
  elements.logOutput.innerHTML = '';
});

// Fermer les modals
elements.btnModalCancel.addEventListener('click', () => {
  elements.updateModal.classList.add('hidden');
});

// ----------------------------------------------------
// OPÉRATIONS DE MISE À JOUR YT-DLP
// ----------------------------------------------------
async function triggerYtdlpUpdate() {
  elements.updateModal.classList.add('hidden');
  elements.updateProgressModal.classList.remove('hidden');
  elements.updateModalTitle.innerText = "Mise à jour de yt-dlp";
  elements.updateModalStatus.innerText = "Téléchargement en cours...";
  elements.updateProgressBar.style.width = '0%';
  
  const res = await window.api.updateYtdlp();
  
  if (res.success) {
    elements.updateModalStatus.innerText = "Mise à jour effectuée avec succès !";
    elements.updateProgressBar.style.width = '100%';
    setTimeout(() => {
      elements.updateProgressModal.classList.add('hidden');
    }, 1500);
  } else {
    elements.updateModalTitle.innerText = "Échec de la mise à jour";
    elements.updateModalStatus.innerText = "Erreur : " + res.error;
    elements.updateModalStatus.style.color = '#f43f5e';
    setTimeout(() => {
      elements.updateProgressModal.classList.add('hidden');
      elements.updateModalStatus.style.color = '';
    }, 4000);
  }
}

elements.btnUpdateYtdlp.addEventListener('click', triggerYtdlpUpdate);
elements.btnModalUpdate.addEventListener('click', triggerYtdlpUpdate);

// ----------------------------------------------------
// PROCESSUS DE TÉLÉCHARGEMENT
// ----------------------------------------------------
elements.btnDownload.addEventListener('click', async () => {
  const url = elements.inputUrl.value.trim();
  if (!url) {
    elements.inputUrl.focus();
    return;
  }

  // Création ID unique pour la tâche
  const taskId = 'task_' + Date.now();
  elements.inputUrl.value = ''; // Vider le champ

  // Cacher le message de file vide
  elements.queueEmpty.classList.add('hidden');

  // 1. Ajouter l'élément UI initial dans la file
  createTaskCard(taskId, url);

  // Écrire dans le log
  logMsg(`[SYS] Initialisation de la tâche ${taskId} pour l'URL: ${url}`);

  // 2. Lancer la récupération asynchrone des métadonnées (titre, miniature...)
  window.api.getMetadata(url).then(metadata => {
    if (metadata.success) {
      updateTaskCardMetadata(taskId, metadata);
      logMsg(`[SYS] Métadonnées reçues pour ${taskId} : "${metadata.title}"`);
    } else {
      logMsg(`[WARN] Échec de la récupération des détails pour ${taskId} : ${metadata.error}`);
    }
  });

  // 3. Démarrer le téléchargement effectif
  const format = elements.selectFormat.value;
  const quality = elements.selectQuality.value;
  const mode = activeMode;

  const result = await window.api.startDownload({
    taskId,
    url,
    mode,
    format,
    quality,
    destDir: downloadDir
  });

  if (!result.started) {
    updateTaskCardError(taskId, "Échec du lancement");
  }
});

// ----------------------------------------------------
// HELPERS UI : CARTES DE TÉLÉCHARGEMENT
// ----------------------------------------------------
function createTaskCard(taskId, url) {
  const card = document.createElement('div');
  card.className = 'download-item';
  card.id = taskId;
  card.innerHTML = `
    <div class="item-thumb-container">
      <div class="item-thumb-fallback">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather"><path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"></path><polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"></polygon></svg>
      </div>
    </div>
    <div class="item-details">
      <div class="item-title-row">
        <div class="item-title" title="${url}">${url}</div>
        <button class="btn-cancel" title="Annuler le téléchargement">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
      </div>
      <div class="item-status-row">
        <span class="item-status">Analyse du lien...</span>
        <span class="item-percent">0%</span>
      </div>
      <div class="item-progress-bar-container">
        <div class="item-progress-bar"></div>
      </div>
      <div class="item-meta-info">
        <span class="meta-speed">-</span>
        <span class="meta-eta">-</span>
        <span class="meta-size">-</span>
      </div>
    </div>
  `;

  // Événement d'annulation
  card.querySelector('.btn-cancel').addEventListener('click', async () => {
    logMsg(`[SYS] Demande d'annulation pour ${taskId}`);
    await window.api.cancelDownload(taskId);
    updateTaskCardCancelled(taskId);
  });

  elements.queueList.insertBefore(card, elements.queueList.firstChild);
  tasks.set(taskId, { id: taskId, status: 'starting' });
}

function updateTaskCardMetadata(taskId, metadata) {
  const card = document.getElementById(taskId);
  if (!card) return;

  // Remplacer la miniature par défaut
  if (metadata.thumbnail) {
    const thumbContainer = card.querySelector('.item-thumb-container');
    thumbContainer.innerHTML = `<img src="${metadata.thumbnail}" class="item-thumb" alt="Miniature">`;
  }

  // Remplacer le titre
  if (metadata.title) {
    const titleEl = card.querySelector('.item-title');
    titleEl.innerText = metadata.title;
    titleEl.title = metadata.title;
  }
}

function updateTaskCardCancelled(taskId) {
  const card = document.getElementById(taskId);
  if (!card) return;

  card.querySelector('.item-status').innerText = 'Annulé';
  card.querySelector('.item-status').style.color = '#f43f5e';
  card.querySelector('.item-percent').innerText = '';
  
  const pb = card.querySelector('.item-progress-bar');
  pb.style.width = '100%';
  pb.className = 'item-progress-bar error';
  
  card.querySelector('.meta-speed').innerText = '';
  card.querySelector('.meta-eta').innerText = '';
  
  // Désactiver bouton cancel
  const cancelBtn = card.querySelector('.btn-cancel');
  if (cancelBtn) cancelBtn.remove();
}

function updateTaskCardError(taskId, errorMsg) {
  const card = document.getElementById(taskId);
  if (!card) return;

  card.querySelector('.item-status').innerText = 'Échoué';
  card.querySelector('.item-status').style.color = '#f43f5e';
  card.querySelector('.item-percent').innerText = '';
  
  const pb = card.querySelector('.item-progress-bar');
  pb.style.width = '100%';
  pb.className = 'item-progress-bar error';
  
  card.querySelector('.meta-speed').innerText = '';
  card.querySelector('.meta-eta').innerText = '';
  
  const cancelBtn = card.querySelector('.btn-cancel');
  if (cancelBtn) cancelBtn.remove();
}

function makeTaskCardInteractive(taskId, filePath) {
  const card = document.getElementById(taskId);
  if (!card) return;

  const task = tasks.get(taskId) || {};
  task.status = 'finished';
  task.filePath = filePath;
  tasks.set(taskId, task);

  const itemDetails = card.querySelector('.item-details');
  const titleEl = card.querySelector('.item-title');

  if (card.querySelector('.item-actions')) return;

  // Créer la ligne de boutons d'action
  const actionsRow = document.createElement('div');
  actionsRow.className = 'item-actions';
  actionsRow.innerHTML = `
    <button class="btn-action btn-open" title="Ouvrir le fichier">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
      <span>Ouvrir</span>
    </button>
    <button class="btn-action btn-show-folder" title="Afficher dans le dossier">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
      <span>Dossier</span>
    </button>
    <button class="btn-action btn-rename" title="Renommer le fichier">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>
      <span>Renommer</span>
    </button>
  `;

  // Créer le conteneur du renommage inline
  const renameContainer = document.createElement('div');
  renameContainer.className = 'rename-container hidden';
  renameContainer.innerHTML = `
    <input type="text" class="input-rename" />
    <button class="btn-rename-save" title="Enregistrer">✓</button>
    <button class="btn-rename-cancel" title="Annuler">✗</button>
  `;

  itemDetails.insertBefore(renameContainer, card.querySelector('.item-status-row'));
  itemDetails.appendChild(actionsRow);

  // Événement d'ouverture
  actionsRow.querySelector('.btn-open').addEventListener('click', async () => {
    const t = tasks.get(taskId);
    if (t && t.filePath) {
      const res = await window.api.openFile(t.filePath);
      if (!res.success) {
        alert("Erreur lors de l'ouverture du fichier : " + res.error);
      }
    }
  });

  // Événement d'affichage dossier
  actionsRow.querySelector('.btn-show-folder').addEventListener('click', async () => {
    const t = tasks.get(taskId);
    if (t && t.filePath) {
      const res = await window.api.showInFolder(t.filePath);
      if (!res.success) {
        alert("Impossible de trouver le dossier : " + res.error);
      }
    }
  });

  // Événement du renommage
  const renameBtn = actionsRow.querySelector('.btn-rename');
  const inputRename = renameContainer.querySelector('.input-rename');

  renameBtn.addEventListener('click', () => {
    const t = tasks.get(taskId);
    if (t && t.filePath) {
      const parts = t.filePath.split(/[/\\]/);
      const filename = parts[parts.length - 1];
      const extIndex = filename.lastIndexOf('.');
      const nameWithoutExt = extIndex > 0 ? filename.substring(0, extIndex) : filename;

      inputRename.value = nameWithoutExt;
      titleEl.classList.add('hidden');
      renameContainer.classList.remove('hidden');
      inputRename.focus();
      inputRename.select();
    }
  });

  // Sauvegarder renommage
  const saveRename = async () => {
    const newName = inputRename.value.trim();
    const t = tasks.get(taskId);
    if (newName && t && t.filePath) {
      const res = await window.api.renameFile({ oldPath: t.filePath, newName });
      if (res.success) {
        t.filePath = res.newPath;
        tasks.set(taskId, t);

        titleEl.innerText = res.newName;
        titleEl.title = res.newName;
        titleEl.classList.remove('hidden');
        renameContainer.classList.add('hidden');
        logMsg(`[SYS] Fichier renommé : "${res.newName}"`);
      } else {
        alert("Erreur : " + res.error);
        inputRename.focus();
      }
    }
  };

  renameContainer.querySelector('.btn-rename-save').addEventListener('click', saveRename);
  
  inputRename.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveRename();
    if (e.key === 'Escape') {
      titleEl.classList.remove('hidden');
      renameContainer.classList.add('hidden');
    }
  });

  renameContainer.querySelector('.btn-rename-cancel').addEventListener('click', () => {
    titleEl.classList.remove('hidden');
    renameContainer.classList.add('hidden');
  });
}

// ----------------------------------------------------
// ECOUTEURS D'EVENEMENTS IPC (PROGRES DU TELECHARGEMENT)
// ----------------------------------------------------

// Progression
window.api.onDownloadProgress(({ taskId, percent, size, speed, eta, status }) => {
  const card = document.getElementById(taskId);
  if (!card) return;

  if (percent !== undefined) {
    card.querySelector('.item-percent').innerText = `${Math.round(percent)}%`;
    card.querySelector('.item-progress-bar').style.width = `${percent}%`;
  }

  if (status) {
    card.querySelector('.item-status').innerText = status;
  }

  if (speed) card.querySelector('.meta-speed').innerText = speed;
  if (eta) card.querySelector('.meta-eta').innerText = `Restant : ${eta}`;
  if (size) card.querySelector('.meta-size').innerText = size;
});

// Changement d'état final (Succès / Échec)
window.api.onDownloadStatus(({ taskId, success, error, needsUpdate, status, filePath }) => {
  const card = document.getElementById(taskId);
  if (!card) return;

  const cancelBtn = card.querySelector('.btn-cancel');
  if (cancelBtn) cancelBtn.remove();

  if (success) {
    card.querySelector('.item-status').innerText = 'Terminé';
    card.querySelector('.item-status').style.color = '#10b981';
    card.querySelector('.item-percent').innerText = '100%';
    
    const pb = card.querySelector('.item-progress-bar');
    pb.style.width = '100%';
    pb.className = 'item-progress-bar finished';
    
    card.querySelector('.meta-speed').innerText = '';
    card.querySelector('.meta-eta').innerText = '';
    
    logMsg(`[SYS] Téléchargement de la tâche ${taskId} terminé avec succès !`);
    makeTaskCardInteractive(taskId, filePath);
  } else {
    card.querySelector('.item-status').innerText = 'Échoué';
    card.querySelector('.item-status').style.color = '#f43f5e';
    card.querySelector('.item-percent').innerText = '';
    
    const pb = card.querySelector('.item-progress-bar');
    pb.style.width = '100%';
    pb.className = 'item-progress-bar error';
    
    card.querySelector('.meta-speed').innerText = '';
    card.querySelector('.meta-eta').innerText = '';

    logMsg(`[SYS] Échec de la tâche ${taskId} : ${error}`);

    if (needsUpdate) {
      elements.updateModal.classList.remove('hidden');
    }
  }
});

// Logs brute
window.api.onDownloadRawLog(({ taskId, log }) => {
  logMsg(`[${taskId}] ${log.trim()}`);
});

// ----------------------------------------------------
// UTILS LOGS DE CONSOLE APP
// ----------------------------------------------------
function logMsg(text) {
  if (!text) return;
  const isScrolledToBottom = elements.logOutput.scrollHeight - elements.logOutput.clientHeight <= elements.logOutput.scrollTop + 30;
  
  const span = document.createElement('div');
  span.innerText = text;
  elements.logOutput.appendChild(span);
  
  if (isScrolledToBottom) {
    elements.logOutput.scrollTop = elements.logOutput.scrollHeight;
  }
}

// Mises à jour d'initialisation de dépendances
window.api.onInitProgress(({ task, progress, status }) => {
  elements.initProgressBar.style.width = `${progress}%`;
  elements.initStatusText.innerText = status;
});

// Mises à jour d'actualisation manuelle
window.api.onUpdateProgress(({ status, progress }) => {
  elements.updateProgressBar.style.width = `${progress}%`;
  elements.updateModalStatus.innerText = status;
});

// ----------------------------------------------------
// SYSTEME DE MISE A JOUR DE L'APPLICATION
// ----------------------------------------------------
let pendingAppUpdate = null;

function showAppUpdateModal(update) {
  pendingAppUpdate = update;
  elements.appNewVersionTag.innerText = update.latestVersion;
  elements.appUpdateModal.classList.remove('hidden');
}

elements.btnAppUpdateCancel.addEventListener('click', () => {
  elements.appUpdateModal.classList.add('hidden');
  pendingAppUpdate = null;
});

elements.btnAppUpdateConfirm.addEventListener('click', async () => {
  if (!pendingAppUpdate || !pendingAppUpdate.downloadUrl) return;
  
  elements.appUpdateModal.classList.add('hidden');
  elements.appUpdateProgressModal.classList.remove('hidden');
  elements.appUpdateProgressStatus.innerText = "Téléchargement de la mise à jour...";
  elements.appUpdateProgressBar.style.width = '0%';
  
  const res = await window.api.downloadAppUpdate({ downloadUrl: pendingAppUpdate.downloadUrl });
  if (!res.success) {
    alert("Erreur lors du téléchargement de la mise à jour : " + res.error);
    elements.appUpdateProgressModal.classList.add('hidden');
  }
});

// Écouter la progression du téléchargement de l'update de l'application
window.api.onAppUpdateProgress(({ percent, status }) => {
  elements.appUpdateProgressBar.style.width = `${percent}%`;
  elements.appUpdateProgressStatus.innerText = status;
});
