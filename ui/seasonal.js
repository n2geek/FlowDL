// Lightweight seasonal overlays (keeps FlowDL's base palette intact)
(function () {
  function detectSeasonalTheme(date = new Date()) {
    const params = new URLSearchParams(window.location.search);
    const preview = params.get('theme') || window.localStorage?.getItem('flowdl_preview_theme');
    if (preview === 'christmas' || preview === 'newyear') return preview;
    if (preview === 'none') return null;

    const month = date.getMonth(); // 0 = Jan, 11 = Dec
    const day = date.getDate();

    // Christmas: December 1 through December 25 inclusive (turns off Dec 26)
    if (month === 11 && day >= 1 && day <= 25) return 'christmas';

    // New Year: December 31 and January 1 only
    if ((month === 11 && day === 31) || (month === 0 && day === 1)) return 'newyear';

    return null;
  }

  function startParticles(theme) {
    const canvas = document.getElementById('seasonal-canvas');
    if (!canvas || !canvas.getContext) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = canvas.getContext('2d');
    const isSnow = theme === 'christmas';
    const count = isSnow ? 24 : 20;
    const palette = isSnow
      ? ['rgba(235, 244, 255, 0.36)', 'rgba(219, 234, 254, 0.24)', 'rgba(255, 255, 255, 0.30)']
      : ['rgba(245, 215, 150, 0.38)', 'rgba(226, 232, 240, 0.28)', 'rgba(165, 180, 252, 0.30)'];

    let width = 0;
    let height = 0;
    let rafId = null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    const particles = Array.from({ length: count }, (_, idx) => ({
      x: Math.random() * 1200,
      y: Math.random() * 800,
      r: isSnow ? 1.1 + Math.random() * 1.8 : 1.0 + Math.random() * 1.5,
      vy: isSnow ? 0.28 + Math.random() * 0.42 : 0.22 + Math.random() * 0.32,
      vx: (Math.random() - 0.5) * 0.25,
      phase: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.04,
      color: palette[idx % palette.length],
    }));

    function drawFrame() {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.phase += isSnow ? 0.014 : 0.03;
        p.y += p.vy;
        p.x += p.vx + Math.sin(p.phase) * (isSnow ? 0.22 : 0.14);
        if (p.y > height + 8) {
          p.y = -8;
          p.x = Math.random() * width;
        }
        if (p.x < -8) p.x = width + 8;
        if (p.x > width + 8) p.x = -8;

        ctx.fillStyle = p.color;
        if (isSnow) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const twinkle = 0.55 + 0.45 * Math.sin(p.phase * 1.8);
          ctx.save();
          ctx.globalAlpha = twinkle;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.phase * 0.7);
          ctx.fillRect(-p.r, -p.r * 0.55, p.r * 2, p.r * 1.1);
          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(drawFrame);
    }

    resize();
    for (const p of particles) {
      p.x = Math.random() * width;
      p.y = Math.random() * height;
    }

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      } else if (!document.hidden && !rafId) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    });

    rafId = window.requestAnimationFrame(drawFrame);
  }

  function applySeasonalTheme() {
    const theme = detectSeasonalTheme();
    document.documentElement.classList.remove('theme-christmas', 'theme-newyear');
    if (!theme) return;
    document.documentElement.classList.add(`theme-${theme}`);
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => startParticles(theme));
    } else {
      startParticles(theme);
    }
  }

  window.flowdlSeasonal = { detectSeasonalTheme, applySeasonalTheme };
  applySeasonalTheme();
})();
