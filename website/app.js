// FlowDL v2 Website — Smart OS/Arch Detection, Live GitHub Releases & Visual Install Guide

const REPO = 'n2geek/FlowDL';
const FALLBACK_VERSION = '2.0.0';
const BASE_DL = `https://github.com/${REPO}/releases/latest/download`;

const ASSETS = {
  'mac-arm64': {
    label: 'macOS Apple Silicon',
    short: 'macOS ARM64',
    dmgName: 'FlowDL-macOS-arm64.dmg',
    zipName: 'FlowDL-macOS-arm64.zip',
    dmgUrl: `${BASE_DL}/FlowDL-macOS-arm64.dmg`,
    zipUrl: `${BASE_DL}/FlowDL-macOS-arm64.zip`,
    size: null,
    archLabel: 'Apple Silicon ARM64',
    ffmpegLabel: 'ffmpeg-macos-arm64',
    chromeOs: 'mac',
  },
  'mac-x64': {
    label: 'macOS Intel',
    short: 'macOS Intel',
    dmgName: 'FlowDL-macOS-x64.dmg',
    zipName: 'FlowDL-macOS-x64.zip',
    dmgUrl: `${BASE_DL}/FlowDL-macOS-x64.dmg`,
    zipUrl: `${BASE_DL}/FlowDL-macOS-x64.zip`,
    size: null,
    archLabel: 'Intel x86_64',
    ffmpegLabel: 'ffmpeg-macos-x64',
    chromeOs: 'mac',
  },
  'win-x64': {
    label: 'Windows 10 / 11',
    short: 'Windows x64',
    dmgName: 'FlowDL_Setup_x64.exe',
    zipName: 'FlowDL-Windows-x64-portable.zip',
    dmgUrl: `${BASE_DL}/FlowDL_Setup_x64.exe`,
    zipUrl: `${BASE_DL}/FlowDL-Windows-x64-portable.zip`,
    size: null,
    archLabel: 'Windows x64',
    ffmpegLabel: 'ffmpeg.exe (x64)',
    chromeOs: 'win',
  },
};

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} Mo` : `${Math.round(bytes / 1024)} Ko`;
}

async function detectPlatformKey() {
  const ua = (navigator.userAgent || '').toLowerCase();
  const plat = (navigator.platform || '').toLowerCase();

  // Check modern User-Agent Client Hints first
  if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
    try {
      const hints = await navigator.userAgentData.getHighEntropyValues(['architecture', 'platform']);
      const p = (hints.platform || '').toLowerCase();
      const arch = (hints.architecture || '').toLowerCase();
      if (p.includes('mac')) {
        return arch.includes('arm') ? 'mac-arm64' : 'mac-x64';
      }
      if (p.includes('win')) {
        return 'win-x64';
      }
    } catch (_) {}
  }

  // macOS fallback with WebGL Apple GPU detection (identifies Apple Silicon even in Safari!)
  if (plat.includes('mac') || ua.includes('mac os x')) {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
        if (/apple\s*m\d|apple\s*gpu/i.test(renderer)) {
          return 'mac-arm64';
        }
        if (/intel/i.test(renderer)) {
          return 'mac-x64';
        }
      }
    } catch (_) {}
    // Modern Macs are overwhelmingly Apple Silicon
    return 'mac-arm64';
  }

  return 'win-x64';
}

function applySelectedPlatform(key, isAutoDetected = false) {
  const info = ASSETS[key] || ASSETS['win-x64'];

  // Hero button
  const heroBtn = document.getElementById('hero-download-btn');
  const heroLabel = document.getElementById('hero-download-label');
  const heroMeta = document.getElementById('hero-download-meta');
  const detectedPill = document.getElementById('detected-device-pill');

  if (heroBtn) heroBtn.href = info.dmgUrl;
  if (heroLabel) heroLabel.textContent = `Télécharger pour ${info.label}`;
  if (heroMeta) heroMeta.textContent = info.size ? `${info.short} · ${info.size}` : info.short;
  if (detectedPill && isAutoDetected) {
    detectedPill.textContent = `Détecté : ${info.label}`;
  }

  // Highlight recommended card
  document.querySelectorAll('[data-platform-card]').forEach((card) => {
    const isRec = card.getAttribute('data-platform-card') === key;
    card.classList.toggle('recommended', isRec);
    const btn = card.querySelector('a.btn');
    if (btn) {
      btn.classList.toggle('btn-primary', isRec);
      btn.classList.toggle('btn-secondary', !isRec);
    }
  });

  // Update window chrome OS preview
  const winFrame = document.getElementById('app-window-frame');
  const osLbl = document.getElementById('preview-os-label');
  if (winFrame) winFrame.setAttribute('data-os', info.chromeOs);
  if (osLbl) osLbl.textContent = info.chromeOs === 'mac' ? 'macOS' : 'Windows';

  // Sync installation guide
  selectGuide(key);
}

function selectGuide(key) {
  document.querySelectorAll('.guide-tab').forEach((tab) => {
    const active = tab.getAttribute('data-guide') === key;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  const isMac = key === 'mac-arm64' || key === 'mac-x64';
  document.getElementById('guide-panel-mac')?.classList.toggle('active', isMac);
  document.getElementById('guide-panel-win')?.classList.toggle('active', !isMac);

  if (isMac) {
    const info = ASSETS[key];
    const dmgNameEl = document.getElementById('guide-dmg-name');
    const archLblEl = document.getElementById('guide-mac-arch-label');
    const ffmpegLblEl = document.getElementById('guide-ffmpeg-label');
    if (dmgNameEl) dmgNameEl.textContent = info.dmgName;
    if (archLblEl) archLblEl.textContent = info.archLabel;
    if (ffmpegLblEl) ffmpegLblEl.textContent = info.ffmpegLabel;
  }
}

function updateCardDom(key) {
  const info = ASSETS[key];
  const fileEl = document.getElementById(`file-${key}`);
  const sizeEl = document.getElementById(`size-${key}`);
  const btnEl = document.getElementById(`btn-${key}`);
  const zipEl = document.getElementById(`zip-${key}`);

  if (fileEl) fileEl.textContent = info.dmgName;
  if (sizeEl) sizeEl.textContent = info.size || '—';
  if (btnEl) btnEl.href = info.dmgUrl;
  if (zipEl) zipEl.href = info.zipUrl;
}

async function hydrateLatestRelease(activeKey) {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return;
    const data = await res.json();
    const rawTag = String(data.tag_name || '').replace(/^[vV]/, '').trim();
    const ver = rawTag || FALLBACK_VERSION;

    const navVer = document.getElementById('nav-version');
    if (navVer) navVer.textContent = `v${ver}`;
    document.querySelectorAll('.gh-version').forEach((el) => {
      el.textContent = `v${ver}`;
    });

    const assets = Array.isArray(data.assets) ? data.assets : [];
    for (const a of assets) {
      const lower = String(a.name || '').toLowerCase();
      if (lower.endsWith('.dmg') && (lower.includes('arm64') || lower.includes('aarch64'))) {
        ASSETS['mac-arm64'].dmgName = a.name;
        ASSETS['mac-arm64'].dmgUrl = a.browser_download_url;
        ASSETS['mac-arm64'].size = formatBytes(a.size);
      } else if (lower.endsWith('.zip') && (lower.includes('arm64') || lower.includes('aarch64'))) {
        ASSETS['mac-arm64'].zipName = a.name;
        ASSETS['mac-arm64'].zipUrl = a.browser_download_url;
      } else if (lower.endsWith('.dmg') && (lower.includes('x64') || lower.includes('x86_64') || lower.includes('intel'))) {
        ASSETS['mac-x64'].dmgName = a.name;
        ASSETS['mac-x64'].dmgUrl = a.browser_download_url;
        ASSETS['mac-x64'].size = formatBytes(a.size);
      } else if (lower.endsWith('.zip') && (lower.includes('x64') || lower.includes('x86_64') || lower.includes('intel')) && lower.includes('mac')) {
        ASSETS['mac-x64'].zipName = a.name;
        ASSETS['mac-x64'].zipUrl = a.browser_download_url;
      } else if (lower.endsWith('.exe') && !lower.includes('arm64')) {
        ASSETS['win-x64'].dmgName = a.name;
        ASSETS['win-x64'].dmgUrl = a.browser_download_url;
        ASSETS['win-x64'].size = formatBytes(a.size);
      } else if (lower.endsWith('.zip') && lower.includes('win')) {
        ASSETS['win-x64'].zipName = a.name;
        ASSETS['win-x64'].zipUrl = a.browser_download_url;
      } else if (lower === 'sha256sums.txt') {
        const sha = document.getElementById('link-sha256');
        if (sha) sha.href = a.browser_download_url;
      }
    }

    ['mac-arm64', 'mac-x64', 'win-x64'].forEach(updateCardDom);
    applySelectedPlatform(activeKey, true);
  } catch (_) {
    // Graceful fallback keeps direct /releases/latest/download/ links working
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const detectedKey = await detectPlatformKey();
  applySelectedPlatform(detectedKey, true);
  hydrateLatestRelease(detectedKey);

  // Guide tab switching
  document.querySelectorAll('.guide-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const key = tab.getAttribute('data-guide');
      if (key) selectGuide(key);
    });
  });

  // Jump links from download cards into specific guide tab
  document.querySelectorAll('[data-jump-guide]').forEach((link) => {
    link.addEventListener('click', () => {
      const key = link.getAttribute('data-jump-guide');
      if (key) selectGuide(key);
    });
  });

  // Preview mockup tabs
  const mockupImg = document.getElementById('mockup-img');
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      const src = btn.getAttribute('data-mockup');
      if (mockupImg && src) {
        mockupImg.style.opacity = '0.25';
        setTimeout(() => {
          mockupImg.src = src;
          mockupImg.style.opacity = '1';
        }, 120);
      }
    });
  });

  // Copy terminal command buttons
  document.querySelectorAll('.btn-copy').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetId = btn.getAttribute('data-copy-target');
      const el = targetId ? document.getElementById(targetId) : null;
      if (!el) return;
      try {
        await navigator.clipboard.writeText(el.textContent.trim());
        btn.textContent = 'Copié ✓';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = 'Copier';
          btn.classList.remove('copied');
        }, 2000);
      } catch (_) {}
    });
  });
});
