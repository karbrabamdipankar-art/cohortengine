// DOM + UI helpers: element builder, toasts, slide-over panel, confirm dialog, skeletons, formatting.
import { icon } from './icons.js?v=0.20.1';

/** h('div', {class:'x', onclick}, child, [children]) — text children are always escaped. */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  let deferredValue;
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') deferredValue = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly') el[k] = !!v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  if (deferredValue !== undefined) el.value = deferredValue;
  return el;
}

// Pages write `cond ? node : null` inside el.append(...); the browser would print "null".
// Skip null / undefined / false everywhere instead (one place, all screens).
for (const proto of [Element.prototype, DocumentFragment.prototype]) {
  const native = proto.append;
  proto.append = function (...kids) { return native.apply(this, kids.filter((k) => k !== null && k !== undefined && k !== false)); };
}

export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/* ---------- Toasts ---------- */
export function toast(message, type = 'info') {
  let box = document.querySelector('.toasts');
  if (!box) box = document.body.appendChild(h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const t = h('div', { class: `toast toast-${type}` }, message);
  box.append(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
}

/* ---------- Slide-over panel ---------- */
let openPanelRef = null;

/**
 * openPanel({ title, subtitle, body, footer, width, link, onClose })
 * Returns { el, close, setBody, setFooter, setTitle }.
 */
export function openPanel(opts) {
  if (openPanelRef) openPanelRef.close(true);
  const titleEl = h('h2', { class: 'panel-title' }, opts.title || '');
  const subEl = h('div', { class: 'panel-sub' }, opts.subtitle || '');
  const bodyEl = h('div', { class: 'panel-body' });
  const footEl = h('div', { class: 'panel-foot' });
  const close = (silent) => {
    overlay.classList.add('closing');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => overlay.remove(), 180);
    openPanelRef = null;
    if (!silent && opts.onClose) opts.onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const tabs = h('div', { class: 'panel-tabs' },
    h('button', { class: 'panel-tab', title: 'Close (Esc)', 'aria-label': 'Close', onclick: () => close() }, icon('close', 16)),
    opts.link ? h('button', {
      class: 'panel-tab', title: 'Copy link', 'aria-label': 'Copy link',
      onclick: () => { navigator.clipboard?.writeText(opts.link); toast('Link copied'); }
    }, icon('link', 16)) : null
  );
  const panel = h('div', { class: 'panel', style: { width: opts.width || 'min(760px, 94vw)' }, role: 'dialog', 'aria-modal': 'true' },
    tabs,
    h('div', { class: 'panel-head' }, titleEl, subEl),
    bodyEl,
    footEl
  );
  const overlay = h('div', { class: 'panel-overlay', onmousedown: (e) => { if (e.target === overlay) close(); } }, panel);
  document.body.append(overlay);
  document.addEventListener('keydown', onKey);
  const ref = {
    el: panel,
    close,
    setBody: (n) => { clear(bodyEl); append(bodyEl, [n]); },
    setFooter: (n) => { clear(footEl); append(footEl, [n]); footEl.style.display = n ? '' : 'none'; },
    setTitle: (t, s) => { titleEl.textContent = t; if (s !== undefined) subEl.textContent = s; }
  };
  if (opts.body) ref.setBody(opts.body);
  ref.setFooter(opts.footer || null);
  openPanelRef = ref;
  return ref;
}
export const closePanel = () => openPanelRef && openPanelRef.close(true);
export const panelIsOpen = () => !!openPanelRef;

/* ---------- Confirm dialog ---------- */
export function confirmDialog({ title = 'Are you sure?', text = '', okLabel = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    const done = (v) => { wrap.remove(); resolve(v); };
    const wrap = h('div', { class: 'modal-overlay' },
      h('div', { class: 'modal', role: 'alertdialog', 'aria-modal': 'true' },
        h('h3', null, title),
        text ? h('p', null, text) : null,
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn btn-text', onclick: () => done(false) }, 'Cancel'),
          h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-blue'}`, onclick: () => done(true) }, okLabel)
        )
      )
    );
    document.body.append(wrap);
    wrap.querySelector('.btn-blue, .btn-danger').focus();
  });
}

/**
 * Small form in a modal. fields: [{ key, label, type: text|date|number|select|textarea, options: [{value,label}], value, required }]
 * Resolves with { key: value } or null when cancelled.
 */
export function formDialog({ title, text = '', fields = [], okLabel = 'Save', danger = false }) {
  return new Promise((resolve) => {
    const inputs = {};
    const err = h('div', { class: 'field-error', style: { display: 'none', marginBottom: '8px' } });
    const body = fields.map((f) => {
      let el;
      if (f.type === 'select') el = h('select', { class: 'input' }, h('option', { value: '' }, f.placeholder || 'Choose…'), (f.options || []).map((o) => h('option', { value: o.value }, o.label)));
      else if (f.type === 'textarea') el = h('textarea', { class: 'input', style: { height: '70px', padding: '8px 11px' } });
      else el = h('input', { class: 'input', type: f.type || 'text' });
      if (f.value !== undefined && f.value !== null) el.value = f.value;
      inputs[f.key] = el;
      return h('div', { class: 'field' }, h('label', null, f.label, f.required ? h('span', { class: 'req' }, ' *') : null), el, f.help ? h('div', { class: 'field-help' }, f.help) : null);
    });
    const done = (v) => { wrap.remove(); resolve(v); };
    const ok = () => {
      const out = {};
      for (const f of fields) {
        out[f.key] = inputs[f.key].value.trim();
        if (f.required && !out[f.key]) { err.textContent = `${f.label} is required.`; err.style.display = ''; inputs[f.key].focus(); return; }
      }
      done(out);
    };
    const wrap = h('div', { class: 'modal-overlay', onmousedown: (e) => { if (e.target === wrap) done(null); } },
      h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', style: { width: 'min(460px, 92vw)' } },
        h('h3', null, title), text ? h('p', null, text) : null, err, body,
        h('div', { class: 'modal-actions' },
          h('button', { class: 'btn btn-text', onclick: () => done(null) }, 'Cancel'),
          h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-blue'}`, onclick: ok }, okLabel))));
    document.body.append(wrap);
    (Object.values(inputs)[0] || wrap.querySelector('.btn-blue')).focus();
  });
}

/* ---------- Skeleton / empty / loading ---------- */
export function skeletonRows(cols = 5, rows = 7) {
  const r = () => h('tr', { class: 'sk-row' },
    Array.from({ length: cols }, (_, i) => h('td', null, h('span', { class: 'sk', style: { width: i === 0 ? '70%' : `${40 + ((i * 17) % 40)}%` } }))));
  return Array.from({ length: rows }, r);
}

export function emptyState(title, text, action) {
  return h('div', { class: 'empty' }, icon('empty', 56, 'empty-ic'), h('div', { class: 'empty-title' }, title),
    text ? h('div', { class: 'empty-text' }, text) : null, action || null);
}

export function spinner() { return h('span', { class: 'spinner', 'aria-label': 'Loading' }); }

/* ---------- Formatting ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtDate(v) {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(v);
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

export function fmtDateTime(v) {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d)) return String(v);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

export function fmtMoney(v) {
  if (v === '' || v === null || v === undefined || isNaN(Number(v))) return '—';
  return '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function fmtNum(v) {
  return Number(v || 0).toLocaleString('en-IN');
}

export const isTrue = (v) => v === true || v === 'TRUE' || v === 'true';

export function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join('') || '?';
}

export function avatar(name, picture, size = 32) {
  if (picture) return h('img', { class: 'avatar', src: picture, alt: '', style: { width: size + 'px', height: size + 'px' }, referrerpolicy: 'no-referrer' });
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return h('span', { class: 'avatar', style: { width: size + 'px', height: size + 'px', background: `hsl(${hue} 55% 55%)`, fontSize: size * 0.4 + 'px' } }, initials(name));
}

export function pill(text, kind = 'grey') {
  return h('span', { class: `pill pill-${kind}` }, text);
}
