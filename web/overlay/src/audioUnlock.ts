import { Howler } from 'howler';

/** OBS tarayıcı kaynağı sesi jestsiz çalar: orada düğme asla gösterilmez. */
export function isObs(): boolean {
  return typeof (window as unknown as { obsstudio?: unknown }).obsstudio !== 'undefined' || /obsstudio|OBS\//i.test(navigator.userAgent);
}

/**
 * Normal tarayıcıda ses kilitliyse (autoplay politikası) küçük "🔊 sesi aç" düğmesi gösterir; tıklanınca
 * AudioContext devam eder ve düğme kaybolur. Ses çalışıyorsa hiçbir şey görünmez.
 */
export function installAudioUnlock(): void {
  if (isObs()) return;
  let btn: HTMLButtonElement | null = null;
  const locked = () => {
    const ctx = Howler.ctx as AudioContext | undefined;
    return !!ctx && ctx.state !== 'running';
  };
  const unlock = () => {
    const ctx = Howler.ctx as AudioContext | undefined;
    void ctx?.resume().catch(() => undefined);
    btn?.remove();
    btn = null;
  };
  const check = () => {
    if (locked()) {
      if (btn) return;
      btn = document.createElement('button');
      btn.textContent = '🔊 sesi aç';
      btn.setAttribute('aria-label', 'Sesi aç');
      Object.assign(btn.style, {
        position: 'fixed',
        right: '12px',
        bottom: '12px',
        zIndex: '10',
        padding: '6px 12px',
        font: '600 14px system-ui, sans-serif',
        color: '#fff4d6',
        background: 'rgba(26,6,20,0.82)',
        border: '1px solid #ffd54f',
        borderRadius: '16px',
        cursor: 'pointer',
      });
      btn.addEventListener('click', unlock);
      document.body.appendChild(btn);
    } else if (btn) {
      btn.remove();
      btn = null;
    }
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
  setTimeout(check, 1200);
  setInterval(check, 3000);
}
