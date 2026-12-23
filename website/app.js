// FlowDL website interactions

const REPO = 'n2geek/FlowDL';
const BASE_DL = `https://github.com/${REPO}/releases/latest/download`;
const INTEL_FINAL_TAG = 'v2.2.1';
const INTEL_DL = `https://github.com/${REPO}/releases/download/${INTEL_FINAL_TAG}`;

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
    short: `Intel · ${INTEL_FINAL_TAG}`,
    dmgName: 'FlowDL-macOS-x64.dmg',
    dmgUrl: `${INTEL_DL}/FlowDL-macOS-x64.dmg`,
    zipUrl: `${INTEL_DL}/FlowDL-macOS-x64.zip`,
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
      } else if (lower.endsWith('.exe') && !lower.includes('arm64')) {
        ASSETS['win-x64'].dmgName = a.name;
        ASSETS['win-x64'].dmgUrl = a.browser_download_url;
        ASSETS['win-x64'].size = formatBytes(a.size);
      } else if (lower.endsWith('.zip') && lower.includes('win')) {
        ASSETS['win-x64'].zipUrl = a.browser_download_url;
      }
    }

    // macOS Intel stays pinned to its final maintained release (v2.2.1).
    try {
      const intelRes = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/${INTEL_FINAL_TAG}`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (intelRes.ok) {
        const intelData = await intelRes.json();
        for (const a of (Array.isArray(intelData.assets) ? intelData.assets : [])) {
          const lower = String(a.name || '').toLowerCase();
          if (lower.endsWith('.dmg') && (lower.includes('x64') || lower.includes('x86_64') || lower.includes('intel'))) {
            ASSETS['mac-x64'].dmgName = a.name;
            ASSETS['mac-x64'].dmgUrl = a.browser_download_url;
            ASSETS['mac-x64'].size = formatBytes(a.size);
          } else if (lower.endsWith('.zip') && (lower.includes('x64') || lower.includes('x86_64') || lower.includes('intel')) && lower.includes('mac')) {
            ASSETS['mac-x64'].zipUrl = a.browser_download_url;
          }
        }
      }
    } catch (_) {}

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

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatFrDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch (_) {
    return iso;
  }
}

function renderReleaseEntry(entry, idx) {
  const details = document.createElement('details');
  details.className = `cl-card${idx === 0 ? ' is-latest' : ''}`;
  if (idx === 0) details.open = true;

  const ver = escapeHtml(entry.version || '');
  const dateStr = formatFrDate(entry.date);
  const title = escapeHtml(entry.title || `FlowDL v${ver}`);
  const subtitle = entry.subtitle ? `<p>${escapeHtml(entry.subtitle)}</p>` : '';
  const latestBadge = idx === 0 ? '<span class="cl-latest-badge">Dernière version</span>' : '';

  const heroHtml = entry.heroImage
    ? `<div class="cl-hero"><img src="${escapeHtml(entry.heroImage)}" alt="${title}" loading="${idx === 0 ? 'eager' : 'lazy'}" onerror="this.parentElement.remove()" /></div>`
    : '';

  const highlights = Array.isArray(entry.highlights) ? entry.highlights : [];
  const highlightsHtml = highlights.length
    ? `<div class="cl-highlights">${highlights
        .map((h) => {
          const tagCls = ['new', 'improved', 'fix'].includes(h.tagType) ? h.tagType : 'new';
          const imgHtml = h.image
            ? `<img class="cl-highlight-img" src="${escapeHtml(h.image)}" alt="${escapeHtml(h.title || '')}" loading="lazy" onerror="this.remove()" />`
            : '';
          return `
            <div class="cl-highlight">
              <div class="cl-highlight-head">
                ${h.tag ? `<span class="cl-tag ${tagCls}">${escapeHtml(h.tag)}</span>` : ''}
                <h4>${escapeHtml(h.title || '')}</h4>
              </div>
              ${h.description ? `<p>${escapeHtml(h.description)}</p>` : ''}
              ${imgHtml}
            </div>
          `;
        })
        .join('')}</div>`
    : '';

  const imps = Array.isArray(entry.improvements) ? entry.improvements : [];
  const fixes = Array.isArray(entry.fixes) ? entry.fixes : [];
  let listsHtml = '';
  if (imps.length || fixes.length) {
    const colCls = imps.length && fixes.length ? 'cl-columns' : 'cl-columns single-col';
    const impCol = imps.length
      ? `<div class="cl-list"><h4>Améliorations</h4><ul>${imps.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul></div>`
      : '';
    const fixCol = fixes.length
      ? `<div class="cl-list"><h4>Corrections</h4><ul>${fixes.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul></div>`
      : '';
    listsHtml = `<div class="${colCls}">${impCol}${fixCol}</div>`;
  }

  details.innerHTML = `
    <summary class="cl-summary">
      <div class="cl-summary-left">
        <div class="cl-meta">
          <span class="version-pill">v${ver}</span>
          ${dateStr ? `<span class="cl-date">${escapeHtml(dateStr)}</span>` : ''}
          ${latestBadge}
        </div>
        <h3>${title}</h3>
        ${subtitle}
      </div>
      <span class="cl-chevron" aria-hidden="true"></span>
    </summary>
    <div class="cl-body">
      ${heroHtml}
      ${highlightsHtml}
      ${listsHtml}
    </div>
  `;
  return details;
}

async function hydrateChangelog() {
  const container = document.getElementById('changelog-list');
  if (!container) return;
  try {
    const res = await fetch('releases.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) return;
    container.innerHTML = '';
    list.forEach((entry, idx) => container.appendChild(renderReleaseEntry(entry, idx)));
  } catch (_) {
    container.innerHTML = '<p class="changelog-loading">Consultez le détail de chaque version sur GitHub.</p>';
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  setupScrollReveal();
  hydrateChangelog();

  const detectedKey = await detectPlatformKey();
  applySelectedPlatform(detectedKey);
  hydrateLatestRelease(detectedKey);

  // Promo video click-to-play
  const promoFrame = document.getElementById('promo-frame');
  const promoVideo = document.getElementById('promo-video');
  const promoPlayBtn = document.getElementById('promo-play-btn');
  if (promoFrame && promoVideo && promoPlayBtn) {
    const startPromo = () => {
      promoFrame.classList.add('is-playing');
      promoVideo.controls = true;
      promoVideo.play().catch(() => {});
    };
    promoPlayBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      startPromo();
    });
    promoFrame.addEventListener('click', () => {
      if (!promoFrame.classList.contains('is-playing')) startPromo();
    });
    promoVideo.addEventListener('play', () => {
      promoFrame.classList.add('is-playing');
      promoVideo.controls = true;
    });
    promoVideo.addEventListener('ended', () => {
      promoFrame.classList.remove('is-playing');
      promoVideo.controls = false;
      promoVideo.currentTime = 0;
    });
  }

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
