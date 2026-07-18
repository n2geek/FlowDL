const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const https = require('https');
const http = require('http');
const urlModule = require('url');
const AdmZip = require('adm-zip');

let mainWindow;
const binDir = path.join(app.getPath('userData'), 'bin');
const activeProcesses = new Map();

function isNewerVersion(current, latest) {
  if (!current || !latest) return false;
  const cParts = current.split('.').map(Number);
  const lParts = latest.split('.').map(Number);
  for (let i = 0; i < Math.max(cParts.length, lParts.length); i++) {
    const c = cParts[i] || 0;
    const l = lParts[i] || 0;
    if (l > c) return true;
    if (l < c) return false;
  }
  return false;
}

// Verrou d'instance unique (Single Instance Lock)
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // Assurer l'existence du dossier bin
  if (!fs.existsSync(binDir)) {
    fs.mkdirSync(binDir, { recursive: true });
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 950,
    height: 700,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'hidden', // Moderne, pas de barre de titre standard
    titleBarOverlay: {
      color: '#0f172a',
      symbolColor: '#94a3b8',
      height: 35
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    backgroundColor: '#0f172a',
    show: false
  });

  mainWindow.loadFile('index.html');

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
}

function killAllActiveProcesses() {
  for (const [taskId, child] of activeProcesses.entries()) {
    try {
      child.kill('SIGKILL');
    } catch (e) {
      console.error(`Erreur lors de l'arrêt du processus ${taskId}:`, e);
    }
  }
  activeProcesses.clear();
}

app.whenReady().then(() => {
  if (!gotTheLock) return;
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  killAllActiveProcesses();
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  killAllActiveProcesses();
});

// Helper pour télécharger un fichier avec redirections et User-Agent
function downloadFile(urlStr, destPath, progressCb) {
  return new Promise((resolve, reject) => {
    let file = null;
    let downloaded = 0;
    let total = 0;

    function get(currentUrl) {
      const parsedUrl = urlModule.parse(currentUrl);
      const reqLib = parsedUrl.protocol === 'https:' ? https : http;

      const options = {
        hostname: parsedUrl.hostname,
        path: parsedUrl.path,
        port: parsedUrl.port,
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) FlowDL/1.0.0'
        }
      };

      const req = reqLib.get(options, (res) => {
        // Gérer les redirections (ex: GitHub releases redirige vers AWS S3)
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume(); // Très important : consomme la réponse pour libérer le socket Node
          return get(res.headers.location);
        }

        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`Erreur de téléchargement: Code ${res.statusCode}`));
        }

        total = parseInt(res.headers['content-length'], 10) || 0;
        
        file = fs.createWriteStream(destPath);
        res.pipe(file);

        res.on('data', (chunk) => {
          downloaded += chunk.length;
          if (progressCb) {
            const percent = total > 0 ? Math.round((downloaded / total) * 100) : 0;
            progressCb(downloaded, total, percent);
          }
        });

        file.on('finish', () => {
          file.close();
          resolve();
        });

        file.on('error', (err) => {
          fs.unlink(destPath, () => {});
          reject(err);
        });
      });

      req.on('error', (err) => {
        reject(err);
      });
    }

    get(urlStr);
  });
}

// Chemins des exécutables
function getBinPaths() {
  const isWin = process.platform === 'win32';
  return {
    ytdlp: path.join(binDir, isWin ? 'yt-dlp.exe' : 'yt-dlp'),
    ffmpeg: path.join(binDir, isWin ? 'ffmpeg.exe' : 'ffmpeg')
  };
}

// Helper pour valider la taille d'un fichier (exclure les fichiers partiels de 0 octet)
function isFileValid(filePath, minSize = 1024 * 1024) {
  if (!fs.existsSync(filePath)) return false;
  try {
    const stats = fs.statSync(filePath);
    return stats.size >= minSize;
  } catch (e) {
    return false;
  }
}

// IPC : Vérification des dépendances
ipcMain.handle('check-binaries', () => {
  const paths = getBinPaths();

  // Si l'exécutable existe mais est incomplet (ex: coupure réseau), on supprime pour forcer le retéléchargement
  if (fs.existsSync(paths.ytdlp) && !isFileValid(paths.ytdlp, 5 * 1024 * 1024)) {
    try { fs.unlinkSync(paths.ytdlp); } catch(e) {}
  }
  if (fs.existsSync(paths.ffmpeg) && !isFileValid(paths.ffmpeg, 10 * 1024 * 1024)) {
    try { fs.unlinkSync(paths.ffmpeg); } catch(e) {}
  }

  const ytdlpExists = fs.existsSync(paths.ytdlp);
  const ffmpegExists = fs.existsSync(paths.ffmpeg);
  return {
    ytdlp: ytdlpExists,
    ffmpeg: ffmpegExists,
    ready: ytdlpExists && ffmpegExists
  };
});

// IPC : Téléchargement des dépendances
ipcMain.handle('download-binaries', async (event) => {
  const isWin = process.platform === 'win32';
  const paths = getBinPaths();

  const urls = {
    ytdlp: isWin 
      ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
      : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp',
    ffmpeg: isWin
      ? 'https://github.com/ffbinaries/ffbinaries-prebuilt/releases/download/v4.4.1/ffmpeg-4.4.1-win-64.zip'
      : 'https://github.com/ffbinaries/ffbinaries-prebuilt/releases/download/v4.4.1/ffmpeg-4.4.1-osx-64.zip'
  };

  try {
    // 1. Téléchargement de yt-dlp
    if (!fs.existsSync(paths.ytdlp)) {
      mainWindow.webContents.send('init-progress', { task: 'yt-dlp', progress: 0, status: 'Téléchargement de yt-dlp...' });
      await downloadFile(urls.ytdlp, paths.ytdlp, (downloaded, total, percent) => {
        mainWindow.webContents.send('init-progress', { task: 'yt-dlp', progress: percent, status: `Téléchargement de yt-dlp : ${percent}%` });
      });
      if (process.platform !== 'win32') {
        fs.chmodSync(paths.ytdlp, 0o755);
      }
    }

    // 2. Téléchargement de FFmpeg
    if (!fs.existsSync(paths.ffmpeg)) {
      const zipPath = path.join(binDir, 'ffmpeg.zip');
      mainWindow.webContents.send('init-progress', { task: 'ffmpeg', progress: 0, status: 'Téléchargement de FFmpeg (requis pour la fusion vidéo/audio)...' });
      
      await downloadFile(urls.ffmpeg, zipPath, (downloaded, total, percent) => {
        mainWindow.webContents.send('init-progress', { task: 'ffmpeg', progress: percent, status: `Téléchargement de FFmpeg : ${percent}%` });
      });

      mainWindow.webContents.send('init-progress', { task: 'ffmpeg', progress: 100, status: 'Extraction de FFmpeg...' });
      
      // Extraction du ZIP
      const zip = new AdmZip(zipPath);
      zip.extractAllTo(binDir, true);
      
      // Supprimer le zip temporaire
      fs.unlinkSync(zipPath);

      if (process.platform !== 'win32') {
        fs.chmodSync(paths.ffmpeg, 0o755);
        // Au cas où ffprobe s'est extrait aussi
        const ffprobePath = path.join(binDir, 'ffprobe');
        if (fs.existsSync(ffprobePath)) {
          fs.chmodSync(ffprobePath, 0o755);
        }
      }
    }

    return { success: true };
  } catch (error) {
    console.error('Erreur lors du téléchargement des dépendances:', error);
    return { success: false, error: error.message };
  }
});

// IPC : Force la mise à jour de yt-dlp
ipcMain.handle('update-ytdlp', async () => {
  const isWin = process.platform === 'win32';
  const paths = getBinPaths();
  const url = isWin 
    ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
    : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';

  try {
    mainWindow.webContents.send('update-progress', { status: 'Téléchargement de la dernière version...', progress: 10 });
    
    // Supprimer l'ancien exécutable si existant
    if (fs.existsSync(paths.ytdlp)) {
      try {
        fs.unlinkSync(paths.ytdlp);
      } catch (e) {
        // En cas de verrouillage, renommer ou écraser directement
        console.warn('Impossible de supprimer le fichier existant, tentative d\'écriture directe.');
      }
    }

    await downloadFile(url, paths.ytdlp, (downloaded, total, percent) => {
      mainWindow.webContents.send('update-progress', { status: `Mise à jour en cours : ${percent}%`, progress: percent });
    });

    if (process.platform !== 'win32') {
      fs.chmodSync(paths.ytdlp, 0o755);
    }

    return { success: true };
  } catch (error) {
    console.error('Erreur lors de la mise à jour de yt-dlp:', error);
    return { success: false, error: error.message };
  }
});

// IPC : Obtenir le répertoire de téléchargement par défaut
ipcMain.handle('get-default-download-dir', () => {
  return app.getPath('downloads');
});

// IPC : Sélectionner un dossier
ipcMain.handle('select-download-dir', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Choisir le dossier de téléchargement'
  });
  if (result.canceled) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('get-metadata', async (event, url) => {
  const paths = getBinPaths();
  return new Promise((resolve) => {
    const processArgs = [
      '--quiet',
      '--no-warnings',
      '--dump-json',
      url
    ];

    // Ajouter binDir au PATH de l'environnement du processus enfant
    const childEnv = {
      ...process.env,
      PATH: `${binDir}${path.delimiter}${process.env.PATH || ''}`
    };

    const child = spawn(paths.ytdlp, processArgs, { env: childEnv });
    let stdoutData = '';
    let stderrData = '';

    child.on('error', (err) => {
      console.error(`[get-metadata error]`, err);
      resolve({ success: false, error: `Impossible de lancer les outils: ${err.message}` });
    });

    child.stdout.on('data', (data) => {
      stdoutData += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderrData += data.toString();
    });

    child.on('close', (code) => {
      if (code === 0) {
        try {
          const json = JSON.parse(stdoutData);
          resolve({
            success: true,
            title: json.title,
            duration: json.duration_string || `${Math.floor(json.duration / 60)}:${String(json.duration % 60).padStart(2, '0')}`,
            thumbnail: json.thumbnail || (json.thumbnails && json.thumbnails.length ? json.thumbnails[json.thumbnails.length - 1].url : null),
            uploader: json.uploader,
            view_count: json.view_count
          });
        } catch (e) {
          resolve({ success: false, error: 'Impossible de parser les métadonnées' });
        }
      } else {
        resolve({ success: false, error: stderrData || 'Erreur lors de la récupération des détails' });
      }
    });
  });
});

// IPC : File operations
ipcMain.handle('open-file', async (event, filePath) => {
  try {
    if (!fs.existsSync(filePath)) {
      return { success: false, error: "Le fichier n'existe pas ou a été déplacé." };
    }
    const err = await shell.openPath(filePath);
    if (err) {
      return { success: false, error: err };
    }
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('show-in-folder', async (event, filePath) => {
  try {
    if (!fs.existsSync(filePath)) {
      return { success: false, error: "Le fichier n'existe pas ou a été déplacé." };
    }
    shell.showItemInFolder(filePath);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('rename-file', async (event, { oldPath, newName }) => {
  try {
    if (!fs.existsSync(oldPath)) {
      return { success: false, error: "Le fichier d'origine n'existe plus." };
    }
    
    const dir = path.dirname(oldPath);
    const ext = path.extname(oldPath);
    
    // Nettoyer les caractères invalides pour un nom de fichier
    let cleanName = newName.replace(/[\\/:*?"<>|]/g, '_').trim();
    if (!cleanName) {
      return { success: false, error: "Le nom de fichier n'est pas valide." };
    }
    
    // S'assurer de conserver l'extension
    if (!cleanName.endsWith(ext)) {
      cleanName += ext;
    }
    
    const newPath = path.join(dir, cleanName);
    
    if (fs.existsSync(newPath) && newPath.toLowerCase() !== oldPath.toLowerCase()) {
      return { success: false, error: "Un fichier portant ce nom existe déjà dans le dossier." };
    }
    
    fs.renameSync(oldPath, newPath);
    return { success: true, newPath, newName: cleanName };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// IPC : Application update checking
ipcMain.handle('check-app-update', async () => {
  const currentVersion = app.getVersion();
  try {
    const data = await new Promise((resolve, reject) => {
      const url = 'http://n2geek-lab.great-site.net/flow-dl/version.json';
      const parsedUrl = urlModule.parse(url);
      const options = {
        hostname: parsedUrl.hostname,
        path: parsedUrl.path,
        port: parsedUrl.port,
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) FlowDL/' + currentVersion,
          'Accept': 'application/json'
        },
        timeout: 6000
      };

      const req = http.get(options, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`Code d'erreur HTTP: ${res.statusCode}`));
        }
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(new Error("Format JSON de version invalide"));
          }
        });
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error("Délai d'attente de connexion dépassé"));
      });

      req.on('error', (err) => reject(err));
    });

    const latestVersion = data.version;
    const isNewer = isNewerVersion(currentVersion, latestVersion);
    
    let downloadUrl = '';
    if (process.platform === 'win32') {
      downloadUrl = data.url_win;
    } else if (process.platform === 'darwin') {
      downloadUrl = data.url_mac;
    }

    return {
      updateAvailable: isNewer,
      currentVersion,
      latestVersion,
      downloadUrl,
      changelog: data.changelog || ''
    };
  } catch (error) {
    console.error('Erreur vérification mise à jour application:', error);
    return { updateAvailable: false, error: error.message };
  }
});

// IPC : Application update downloading
ipcMain.handle('download-app-update', async (event, { downloadUrl }) => {
  const isWin = process.platform === 'win32';
  const ext = isWin ? '.exe' : '.dmg';
  const tempInstallerPath = path.join(app.getPath('temp'), `FlowDL-Update-Setup${ext}`);

  try {
    if (fs.existsSync(tempInstallerPath)) {
      fs.unlinkSync(tempInstallerPath);
    }

    await downloadFile(downloadUrl, tempInstallerPath, (downloaded, total, percent) => {
      mainWindow.webContents.send('app-update-progress', { percent, status: `Téléchargement : ${percent}%` });
    });

    mainWindow.webContents.send('app-update-progress', { percent: 100, status: `Démarrage de l'installation...` });

    setTimeout(() => {
      if (isWin) {
        // Lancer l'installateur Windows et quitter l'app pour éviter le lock
        const child = spawn(tempInstallerPath, [], {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
        app.quit();
      } else {
        // macOS : Ouvrir le DMG
        const child = spawn('open', [tempInstallerPath], {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
        app.quit();
      }
    }, 1500);

    return { success: true };
  } catch (error) {
    console.error('Erreur téléchargement installateur:', error);
    return { success: false, error: error.message };
  }
});

// IPC : Lancer le téléchargement
ipcMain.handle('start-download', (event, { taskId, url, mode, format, quality, destDir }) => {
  const paths = getBinPaths();
  
  // Arguments de yt-dlp
  let processArgs = [
    '--ffmpeg-location', binDir,
    '--newline',
    '--progress'
  ];

  if (mode === 'audio') {
    // Mode Audio
    processArgs.push('-x');
    processArgs.push('--audio-format', format);
    
    if (format === 'mp3' || format === 'm4a') {
      let prefQuality = '192';
      if (quality === 'audio-high') prefQuality = '320';
      else if (quality === 'audio-low') prefQuality = '192';
      else if (quality === 'audio-light') prefQuality = '128';
      processArgs.push('--audio-quality', prefQuality);
    }

    processArgs.push(
      '-o', path.join(destDir, '%(title)s.%(ext)s'),
      url
    );
  } else {
    // Mode Vidéo
    let formatSel = 'bv+ba/b'; // par défaut le meilleur
    if (quality === 'video-1080p') {
      formatSel = 'bv*[height<=1080]+ba/b[height<=1080]';
    } else if (quality === 'video-720p') {
      formatSel = 'bv*[height<=720]+ba/b[height<=720]';
    } else if (quality === 'video-480p') {
      formatSel = 'bv*[height<=480]+ba/b[height<=480]';
    }

    processArgs.push(
      '-f', formatSel,
      '--merge-output-format', format,
      '-o', path.join(destDir, '%(title)s.%(ext)s'),
      url
    );
  }

  // Ajouter binDir au PATH de l'environnement du processus enfant
  const childEnv = {
    ...process.env,
    PATH: `${binDir}${path.delimiter}${process.env.PATH || ''}`
  };

  const child = spawn(paths.ytdlp, processArgs, { env: childEnv });
  activeProcesses.set(taskId, child);

  child.on('error', (err) => {
    console.error(`[start-download error]`, err);
    mainWindow.webContents.send('download-status', {
      taskId,
      success: false,
      error: `Impossible de démarrer yt-dlp: ${err.message}`,
      status: 'Échoué'
    });
  });

  let fullLog = '';
  let finalPath = '';

  child.stdout.on('data', (data) => {
    const output = data.toString();
    fullLog += output;
    
    // Transmettre la sortie brute pour la console si besoin
    mainWindow.webContents.send('download-raw-log', { taskId, log: output });

    // Parser la progression : "[download]  23.4% of  15.54MiB at  2.41MiB/s ETA 00:05"
    const progressRegex = /\[download\]\s+(\d+\.\d+)%\s+of\s+([^\s]+)\s+at\s+([^\s]+)\s+ETA\s+([^\s]+)/;
    const match = output.match(progressRegex);

    if (match) {
      const percent = parseFloat(match[1]);
      const size = match[2];
      const speed = match[3];
      const eta = match[4];
      
      mainWindow.webContents.send('download-progress', {
        taskId,
        percent,
        size,
        speed,
        dash_eta: eta, // change property slightly if needed or map directly
        eta,
        status: 'Téléchargement...'
      });
    } else if (output.includes('[Merger]')) {
      mainWindow.webContents.send('download-progress', {
        taskId,
        percent: 95,
        status: 'Assemblage audio/vidéo (FFmpeg)...'
      });
    } else if (output.includes('[ExtractAudio]')) {
      mainWindow.webContents.send('download-progress', {
        taskId,
        percent: 95,
        status: `Conversion en ${format.toUpperCase()}...`
      });
    }

    // Parser le fichier final
    const lines = output.split(/[\r\n]+/);
    for (let line of lines) {
      line = line.trim();
      if (line.startsWith('[download] ') && line.endsWith('has already been downloaded')) {
        const p = line.substring('[download] '.length, line.length - 'has already been downloaded'.length).trim();
        finalPath = p;
      } else if (line.startsWith('[Merger] Merging formats into "')) {
        const m = line.match(/\[Merger\] Merging formats into "([^"]+)"/);
        if (m) finalPath = m[1];
      } else if (line.startsWith('[ExtractAudio] Destination:')) {
        finalPath = line.substring('[ExtractAudio] Destination:'.length).trim();
      } else if (line.startsWith('[download] Destination:')) {
        const p = line.substring('[download] Destination:'.length).trim();
        if (!p.includes('.f') && !p.includes('.temp') && !p.includes('.part')) {
          finalPath = p;
        }
      }
    }
  });

  child.stderr.on('data', (data) => {
    const errorMsg = data.toString();
    fullLog += errorMsg;
    console.error(`[yt-dlp stderr] ${errorMsg}`);
    mainWindow.webContents.send('download-raw-log', { taskId, log: errorMsg });
  });

  child.on('close', (code) => {
    activeProcesses.delete(taskId);
    
    if (code === 0) {
      // Fallback si finalPath est resté vide
      if (!finalPath) {
        try {
          const files = fs.readdirSync(destDir);
          const now = Date.now();
          let bestFile = '';
          let bestDiff = Infinity;
          for (const file of files) {
            const fp = path.join(destDir, file);
            const stats = fs.statSync(fp);
            const diff = now - stats.mtimeMs;
            if (diff < 30000 && diff < bestDiff) {
              bestDiff = diff;
              bestFile = fp;
            }
          }
          if (bestFile) {
            finalPath = bestFile;
          }
        } catch (e) {
          console.error("Erreur fallback recherche de fichier:", e);
        }
      }

      mainWindow.webContents.send('download-status', {
        taskId,
        success: true,
        status: 'Terminé',
        filePath: finalPath
      });
    } else {
      const needsUpdate = /signature|extractor|403|HTTP Error|Forbidden|youtube|out of date|update/i.test(fullLog);
      
      mainWindow.webContents.send('download-status', {
        taskId,
        success: false,
        error: 'Erreur lors du téléchargement. Vérifiez le lien ou le journal.',
        needsUpdate,
        status: 'Échoué'
      });
    }
  });

  return { started: true };
});

// IPC : Annuler un téléchargement
ipcMain.handle('cancel-download', (event, taskId) => {
  const child = activeProcesses.get(taskId);
  if (child) {
    child.kill('SIGTERM');
    activeProcesses.delete(taskId);
    return true;
  }
  return false;
});
