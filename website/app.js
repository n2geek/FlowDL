// FlowDL website interactions

const REPO = 'n2geek/FlowDL';
const BASE_DL = `https://github.com/${REPO}/releases/latest/download`;

const ASSETS = {
  'mac-arm64': {
    label: 'macOS',
    short: 'Apple Silicon',
    dmgName: 'FlowDL-macOS-arm64.dmg',
    dmgUrl: `${BASE_DL}/FlowDL-macOS-arm64.dmg`,
    zipUrl: `${BASE_DL}/FlowDL-macOS-arm64.zip`,
    size: '',
    guide: 'mac',
  },
  'mac-x64': {
    label: 'macOS',
    short: 'Intel',
    dmgName: 'FlowDL-macOS-x64.dmg',
    dmgUrl: `${BASE_DL}/FlowDL-macOS-x64.dmg`,
    zipUrl: `${BASE_DL}/FlowDL-macOS-x64.zip`,
    size: '',
    guide: 'mac',
  },
  'win-x64': {
    label: 'Windows',
    short: '10 / 11',
    dmgName: 'FlowDL_Setup_x64.exe',
    dmgUrl: `${BASE_DL}/FlowDL_Setup_x64.exe`,
    zipUrl: `${BASE_DL}/FlowDL-Windows-x64-portable.zip`,
    size: '',
    guide: 'win',
  },
};

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} Mo` : `${Math.round(bytes / 1024)} Ko`;
}

async function detectPlatformKey() {
  const ua = (navigator.userAgent || '').toLowerCase();
  const plat = (navigator.platform || '').toLowerCase();

  if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
    try {
      const hints = await navigator.userAgentData.getHighEntropyValues(['architecture', 'platform']);
      const p = (hints.platform || '').toLowerCase();
      const arch = (hints.architecture || '').toLowerCase();
      if (p.includes('mac')) return arch.includes('arm') ? 'mac-arm64' : 'mac-x64';
      if (p.includes('win')) return 'win-x64';
    } catch (_) {}
  }

  if (plat.includes('mac') || ua.includes('mac os x')) {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
        if (/apple\s*m\d|apple\s*gpu/i.test(renderer)) return 'mac-arm64';
        if (/intel/i.test(renderer)) return 'mac-x64';
      }
    } catch (_) {}
    return 'mac-arm64';
  }

  return 'win-x64';
}

function selectGuideTab(osKey) {
  const isMac = osKey === 'mac' || osKey === 'mac-arm64' || osKey === 'mac-x64';
  const target = isMac ? 'mac' : 'win';

  document.querySelectorAll('.guide-tab').forEach((tab) => {
    const active = tab.getAttribute('data-guide') === target;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  document.getElementById('guide-mac')?.classList.toggle('active', isMac);
  document.getElementById('guide-win')?.classList.toggle('active', !isMac);

  if (osKey === 'mac-arm64' || osKey === 'mac-x64') {
    const dmgNameEl = document.getElementById('guide-dmg-name');
    if (dmgNameEl) dmgNameEl.textContent = ASSETS[osKey].dmgName;
  }
}

function applySelectedPlatform(key) {
  const info = ASSETS[key] || ASSETS['mac-arm64'];
  const heroBtn = document.getElementById('hero-download-btn');
  const heroLabel = document.getElementById('hero-download-label');
  const heroMeta = document.getElementById('hero-download-meta');

  if (heroBtn) heroBtn.href = info.dmgUrl;
  if (heroLabel) heroLabel.textContent = `Télécharger pour ${info.label}`;
  if (heroMeta) heroMeta.textContent = info.size ? `${info.short} · ${info.size}` : info.short;

  document.querySelectorAll('[data-platform-card]').forEach((card) => {
    const isRec = card.getAttribute('data-platform-card') === key;
    card.classList.toggle('recommended', isRec);
    const btn = card.querySelector('a.btn');
    if (btn) {
      btn.classList.toggle('btn-primary', isRec);
      btn.classList.toggle('btn-secondary', !isRec);
    }
  });

  selectGuideTab(key);
}

function updateCardDom(key) {
  const info = ASSETS[key];
  const fileEl = document.getElementById(`file-${key}`);
  const sizeEl = document.getElementById(`size-${key}`);
  const btnEl = document.getElementById(`btn-${key}`);
  const zipEl = document.getElementById(`zip-${key}`);

  if (fileEl) fileEl.textContent = info.dmgName;
  if (sizeEl) sizeEl.textContent = info.size;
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
    const ver = String(data.tag_name || '').replace(/^[vV]/, '').trim();
    if (ver) {
      document.querySelectorAll('.gh-version').forEach((el) => {
        el.textContent = `v${ver}`;
      });
    }

    const assets = Array.isArray(data.assets) ? data.assets : [];
    for (const a of assets) {
      const lower = String(a.name || '').toLowerCase();
      if (lower.endsWith('.dmg') && (lower.includes('arm64') || lower.includes('aarch64'))) {
        ASSETS['mac-arm64'].dmgName = a.name;
        ASSETS['mac-arm64'].dmgUrl = a.browser_download_url;
        ASSETS['mac-arm64'].size = formatBytes(a.size);
      } else if (lower.endsWith('.zip') && (lower.includes('arm64') || lower.includes('aarch64'))) {
        ASSETS['mac-arm64'].zipUrl = a.browser_download_url;
      } else if (lower.endsWith('.dmg') && (lower.includes('x64') || lower.includes('x86_64') || lower.includes('intel'))) {
        ASSETS['mac-x64'].dmgName = a.name;
        ASSETS['mac-x64'].dmgUrl = a.browser_download_url;
        ASSETS['mac-x64'].size = formatBytes(a.size);
      } else if (lower.endsWith('.zip') && (lower.includes('x64') || lower.includes('x86_64') || lower.includes('intel')) && lower.includes('mac')) {
        ASSETS['mac-x64'].zipUrl = a.browser_download_url;
      } else if (lower.endsWith('.exe') && !lower.includes('arm64')) {
        ASSETS['win-x64'].dmgName = a.name;
        ASSETS['win-x64'].dmgUrl = a.browser_download_url;
        ASSETS['win-x64'].size = formatBytes(a.size);
      } else if (lower.endsWith('.zip') && lower.includes('win')) {
        ASSETS['win-x64'].zipUrl = a.browser_download_url;
      }
    }

    ['mac-arm64', 'mac-x64', 'win-x64'].forEach(updateCardDom);
    applySelectedPlatform(activeKey);
  } catch (_) {}
}

function setupScrollReveal() {
  const nodes = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('js-ready');
  const markVisible = (el) => el.classList.add('is-visible');
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          markVisible(entry.target);
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.05, rootMargin: '0px 0px 40px 0px' }
  );
  nodes.forEach((n) => {
    const rect = n.getBoundingClientRect();
    if (rect.top < window.innerHeight * 1.1) {
      markVisible(n);
    } else {
      io.observe(n);
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  setupScrollReveal();

  const detectedKey = await detectPlatformKey();
  applySelectedPlatform(detectedKey);
  hydrateLatestRelease(detectedKey);

  // Real screenshot switcher
  const img = document.getElementById('showcase-img');
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      const src = btn.getAttribute('data-shot');
      const alt = btn.getAttribute('data-alt') || 'FlowDL';
      if (img && src && img.getAttribute('src') !== src) {
        img.style.opacity = '0.25';
        setTimeout(() => {
          img.src = src;
          img.alt = alt;
          img.style.opacity = '1';
        }, 120);
      }
    });
  });

  // Install guide tabs
  document.querySelectorAll('.guide-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.getAttribute('data-guide');
      if (target) selectGuideTab(target);
    });
  });

  document.querySelectorAll('[data-jump-guide]').forEach((link) => {
    link.addEventListener('click', () => {
      const key = link.getAttribute('data-jump-guide');
      if (key) selectGuideTab(key);
    });
  });

  // Copy button
  document.querySelectorAll('.btn-copy').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetId = btn.getAttribute('data-copy-target');
      const el = targetId ? document.getElementById(targetId) : null;
      if (!el) return;
      try {
        await navigator.clipboard.writeText(el.textContent.trim());
        btn.textContent = 'Copié';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = 'Copier';
          btn.classList.remove('copied');
        }, 1800);
      } catch (_) {}
    });
  });
});
