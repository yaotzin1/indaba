// Theme switch (system, light, dark), copy buttons, and the hero animation's pause button and act labels. The site works without it.
(() => {
  const root = document.documentElement;
  const order = ['auto', 'light', 'dark'];
  const labels = { auto: 'Auto', light: 'Light', dark: 'Dark' };
  const read = () => {
    try {
      return localStorage.getItem('indaba-theme') || 'auto';
    } catch {
      return 'auto';
    }
  };
  const apply = (mode) => {
    if (mode === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', mode);
    for (const b of document.querySelectorAll('[data-theme-toggle]')) {
      b.textContent = labels[mode];
      b.setAttribute('aria-label', `Colour theme: ${mode === 'auto' ? 'follows the system' : mode}`);
    }
  };
  let mode = read();
  apply(mode);
  document.addEventListener('DOMContentLoaded', () => {
    apply(mode);
    for (const b of document.querySelectorAll('[data-theme-toggle]')) {
      b.addEventListener('click', () => {
        mode = order[(order.indexOf(mode) + 1) % order.length];
        try {
          localStorage.setItem('indaba-theme', mode);
        } catch {}
        apply(mode);
      });
    }

    // Copy buttons: the hero and closing commands, and every code block that is not sample output.
    const copyText = async (text, button) => {
      const before = button.textContent;
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = 'Copied';
      } catch {
        button.textContent = 'Press Ctrl+C';
      }
      setTimeout(() => {
        button.textContent = before;
      }, 1600);
    };
    for (const b of document.querySelectorAll('[data-copy]')) {
      const code = b.parentElement?.querySelector('[data-copy-text]');
      if (!code || !navigator.clipboard) continue;
      b.hidden = false;
      b.addEventListener('click', () => copyText(code.textContent.trim(), b));
    }
    if (navigator.clipboard) {
      for (const pre of document.querySelectorAll('pre:not(.out)')) {
        const code = pre.querySelector('code');
        if (!code || pre.parentElement?.classList.contains('codebox')) continue;
        const box = document.createElement('div');
        box.className = 'codebox';
        pre.replaceWith(box);
        box.append(pre);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'copy';
        b.textContent = 'Copy';
        b.setAttribute('aria-label', 'Copy this code');
        b.addEventListener('click', () => copyText(code.textContent, b));
        box.append(b);
      }
    }

    const art = document.querySelector('.hero-art');
    const pause = document.querySelector('[data-hero-pause]');
    if (!art || !pause || typeof art.pauseAnimations !== 'function') return;
    const set = (paused) => {
      if (paused) art.pauseAnimations();
      else art.unpauseAnimations();
      art.classList.toggle('paused', paused);
      pause.textContent = paused ? 'Play' : 'Pause';
      pause.setAttribute('aria-pressed', String(paused));
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // A still frame that shows the whole story: consensus reached, the gate passed after a retry.
      art.setCurrentTime(11.2);
      set(true);
    }
    pause.addEventListener('click', () => set(!art.animationsPaused()));

    // The two act labels jump to that part of the story; the animation keeps its state (playing or paused).
    for (const label of art.querySelectorAll('[data-hero-seek]')) {
      const go = () => art.setCurrentTime(Number(label.getAttribute('data-hero-seek')));
      label.addEventListener('click', go);
      label.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          go();
        }
      });
    }
  });
})();
