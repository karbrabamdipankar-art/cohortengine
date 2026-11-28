// Signature pad in a modal. Resolves with a small PNG data URL, or null if cancelled.
import { h } from './ui.js?v=0.11.0';

export function signatureDialog({ title = 'Signature', text = '' } = {}) {
  return new Promise((resolve) => {
    const W = 600, H = 220;
    const canvas = h('canvas', { width: W, height: H, class: 'sig-pad', 'aria-label': 'Sign here' });
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1a1a2e';
    let drawing = false, drawn = false, last = null;
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) }; };
    canvas.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = pos(e);
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      last = p; drawn = true; e.preventDefault();
    });
    const stop = () => { drawing = false; };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    const err = h('div', { class: 'field-error', style: { display: 'none' } }, 'Please sign in the box first.');
    const done = (v) => { wrap.remove(); resolve(v); };
    const ok = () => {
      if (!drawn) { err.style.display = ''; return; }
      // Downscale to keep it small enough for one spreadsheet cell.
      const s = h('canvas', { width: 300, height: 110 });
      const sx = s.getContext('2d');
      sx.fillStyle = '#fff'; sx.fillRect(0, 0, 300, 110);
      sx.drawImage(canvas, 0, 0, 300, 110);
      done(s.toDataURL('image/png'));
    };
    const wrap = h('div', { class: 'modal-overlay' },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', style: { width: 'min(660px, 96vw)' } },
        h('h3', null, title), text ? h('p', null, text) : null,
        canvas, err,
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn btn-text', onclick: () => { ctx.clearRect(0, 0, W, H); drawn = false; } }, 'Clear'),
          h('span', { style: { flex: 1 } }),
          h('button', { class: 'btn btn-text', onclick: () => done(null) }, 'Cancel'),
          h('button', { class: 'btn btn-blue', onclick: ok }, 'Confirm'))));
    document.body.append(wrap);
  });
}
