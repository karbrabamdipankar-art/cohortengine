// Form builder: sections of fields → DOM, with get/validate.
import { h, isTrue } from './ui.js?v=0.15.0';

/**
 * sections: [{ title, note?, fields: [field] }]
 * field: { key, label, type: text|email|tel|number|date|textarea|select|multi|check|custom,
 *          required, options: [{value,label}] | () => [...], help, full, placeholder, readOnly,
 *          render(value, readOnly) => { el, get() }  (type custom) }
 */
export function buildForm(sections, values = {}, { readOnly = false } = {}) {
  const fields = {};
  const root = h('div', { class: 'form' });
  const errorBox = h('div', { class: 'form-error-box', style: { display: 'none' } });
  root.append(errorBox);

  for (const s of sections) {
    const grid = h('div', { class: 'form-grid' });
    for (const f of s.fields) {
      const ro = readOnly || f.readOnly;
      const ctl = control(f, values[f.key], ro);
      const errEl = h('div', { class: 'field-error', style: { display: 'none' } });
      const wrap = h('div', { class: 'field' + (f.full || ['textarea', 'multi', 'custom', 'rows', 'lines', 'days'].includes(f.type) ? ' full' : '') },
        f.type === 'check' ? null : h('label', { for: 'f_' + f.key }, f.label, f.required && !ro ? h('span', { class: 'req' }, ' *') : null),
        ctl.el,
        f.help ? h('div', { class: 'field-help' }, f.help) : null,
        errEl);
      fields[f.key] = { def: f, ctl, wrap, errEl };
      grid.append(wrap);
    }
    root.append(h('div', { class: 'form-section' },
      s.title ? h('div', { class: 'form-section-title' }, s.title) : null,
      s.note ? h('div', { class: 'form-note' + (s.warn ? ' form-warn' : '') }, s.note) : null,
      grid));
  }

  return {
    el: root,
    get() {
      const out = {};
      for (const [k, f] of Object.entries(fields)) if (!f.def.readOnly) out[k] = f.ctl.get();
      return out;
    },
    validate() {
      let ok = true;
      for (const f of Object.values(fields)) {
        const v = f.ctl.get();
        let msg = '';
        const empty = v === '' || v === null || v === undefined || (Array.isArray(v) && !v.length);
        if (f.def.required && empty && f.def.type !== 'check') msg = 'Required';
        else if (!empty && f.def.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) msg = 'Enter a valid email';
        else if (!empty && f.def.type === 'number' && isNaN(Number(v))) msg = 'Enter a number';
        else if (!empty && f.def.validate) msg = f.def.validate(v) || '';
        f.wrap.classList.toggle('has-error', !!msg);
        f.errEl.textContent = msg;
        f.errEl.style.display = msg ? '' : 'none';
        if (msg) ok = false;
      }
      if (!ok) root.querySelector('.has-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return ok;
    },
    showError(message) {
      errorBox.textContent = message || '';
      errorBox.style.display = message ? '' : 'none';
      if (message) errorBox.scrollIntoView({ block: 'nearest' });
    }
  };
}

/**
 * Editable table stored as a JSON array. f.columns: [{ key, label, type: text|number, width, placeholder }].
 * f.numbered: adds a "#" column bound to `seq`. Rows can be added, removed and moved.
 */
function rowsEditor(f, value, ro) {
  let rows = [];
  try { rows = typeof value === 'string' ? JSON.parse(value || '[]') : (value || []); } catch (_) { rows = []; }
  if (!Array.isArray(rows)) rows = [];
  const body = h('tbody');
  const wrap = h('div', { class: 'table-wrap' },
    h('table', { class: 'grid rows-editor' },
      h('thead', null, h('tr', null, f.numbered ? h('th', { style: { width: '40px' } }, '#') : null, f.columns.map((c) => h('th', { style: { width: c.width || '' } }, c.label)), ro ? null : h('th', { style: { width: '96px' } }))),
      body));
  const inputs = [];
  function draw() {
    body.replaceChildren();
    inputs.length = 0;
    rows.forEach((r, i) => {
      const cells = f.columns.map((c) => {
        if (c.type === 'select') {
          const sel = h('select', { class: 'input', disabled: ro, onchange: (e) => { r[c.key] = e.target.value; f.onRowChange && f.onRowChange(r, c.key, draw); } },
            h('option', { value: '' }, c.placeholder || '—'), (typeof c.options === 'function' ? c.options() : c.options || []).map((o) => h('option', { value: o.value }, o.label)));
          sel.value = r[c.key] ?? '';
          return h('td', null, sel);
        }
        const inp = h('input', { class: 'input', type: c.type === 'number' ? 'number' : 'text', value: r[c.key] ?? '', readOnly: ro, placeholder: c.placeholder || '', step: c.type === 'number' ? 'any' : null,
          oninput: (e) => { r[c.key] = e.target.value; f.onRowInput && f.onRowInput(rows); } });
        return h('td', null, inp);
      });
      body.append(h('tr', { style: { cursor: 'default' } },
        f.numbered ? h('td', { class: 'muted' }, String(i + 1)) : null,
        cells,
        ro ? null : h('td', { style: { whiteSpace: 'nowrap' } },
          h('button', { type: 'button', class: 'btn btn-text btn-sm', title: 'Move up', disabled: i === 0, onclick: () => { [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; draw(); } }, '↑'),
          h('button', { type: 'button', class: 'btn btn-text btn-sm', title: 'Move down', disabled: i === rows.length - 1, onclick: () => { [rows[i + 1], rows[i]] = [rows[i], rows[i + 1]]; draw(); } }, '↓'),
          h('button', { type: 'button', class: 'btn btn-text btn-sm', title: 'Remove', onclick: () => { rows.splice(i, 1); draw(); } }, '✕'))));
    });
  }
  draw();
  const add = ro ? null : h('button', { type: 'button', class: 'btn btn-light btn-sm', style: { marginTop: '8px' }, onclick: () => { rows.push({}); draw(); body.lastChild?.querySelector('input')?.focus(); } }, '+ ' + (f.addLabel || 'Add row'));
  return {
    el: h('div', null, wrap, add),
    get: () => JSON.stringify(rows
      .filter((r) => f.columns.some((c) => String(r[c.key] ?? '').trim() !== ''))
      .map((r, i) => {
        const o = f.numbered ? { seq: i + 1 } : {};
        f.columns.forEach((c) => { const val = String(r[c.key] ?? '').trim(); o[c.key] = c.type === 'number' && val !== '' ? Number(val) : val; });
        return o;
      }))
  };
}

function opts(f) {
  return (typeof f.options === 'function' ? f.options() : f.options) || [];
}

function control(f, value, ro) {
  const id = 'f_' + f.key;
  const v = value === undefined || value === null ? '' : value;
  switch (f.type) {
    case 'textarea': {
      const el = h('textarea', { id, placeholder: f.placeholder || '', readOnly: ro, value: v });
      return { el, get: () => el.value.trim() };
    }
    case 'select': {
      const options = opts(f);
      const known = options.some((o) => String(o.value) === String(v));
      const el = h('select', { id, disabled: ro, value: v },
        h('option', { value: '' }, f.placeholder || 'Not selected'),
        options.map((o) => h('option', { value: o.value }, o.label)),
        v && !known ? h('option', { value: v }, v) : null);
      return { el, get: () => el.value };
    }
    case 'multi': {
      const selected = new Set(String(v).split(',').map((s) => s.trim()).filter(Boolean));
      const boxes = opts(f).map((o) => {
        const cb = h('input', { type: 'checkbox', value: o.value, checked: selected.has(String(o.value)), disabled: ro });
        return { cb, el: h('label', { class: 'check' }, cb, o.label) };
      });
      const el = h('div', { class: 'multi', id }, boxes.length ? boxes.map((b) => b.el) : h('div', { class: 'muted' }, 'Nothing to choose from yet.'));
      return { el, get: () => boxes.filter((b) => b.cb.checked).map((b) => b.cb.value).join(',') };
    }
    case 'check': {
      const cb = h('input', { type: 'checkbox', id, checked: isTrue(v), disabled: ro });
      const el = h('label', { class: 'check' }, cb, f.label);
      return { el, get: () => cb.checked };
    }
    case 'custom':
      return f.render(v, ro);
    case 'rows':
      return rowsEditor(f, v, ro);
    case 'lines': {
      let arr = [];
      try { arr = typeof v === 'string' ? JSON.parse(v || '[]') : (v || []); } catch (_) { arr = []; }
      const el = h('textarea', { id, readOnly: ro, placeholder: f.placeholder || 'One per line', value: arr.join('\n'), style: { minHeight: '64px' } });
      return { el, get: () => JSON.stringify(el.value.split('\n').map((s) => s.trim()).filter(Boolean)) };
    }
    case 'days': {
      const all = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const sel = new Set(String(v || 'Mon,Tue,Wed,Thu,Fri,Sat').split(',').map((s) => s.trim()));
      const boxes = all.map((d) => { const cb = h('input', { type: 'checkbox', value: d, checked: sel.has(d), disabled: ro }); return { cb, el: h('label', { class: 'check', style: { marginRight: '12px' } }, cb, d) }; });
      return { el: h('div', { id, style: { display: 'flex', flexWrap: 'wrap', minHeight: '38px', alignItems: 'center' } }, boxes.map((b) => b.el)), get: () => boxes.filter((b) => b.cb.checked).map((b) => b.cb.value).join(',') };
    }
    case 'secret': {
      // Shows the masked value; typing replaces it; "Show" decrypts for allowed roles (audited server-side).
      const masked = f.masked || '';
      const input = h('input', { id, class: 'input', type: 'text', autocomplete: 'off', readOnly: ro, placeholder: masked ? `${masked}  (type to replace)` : (f.placeholder || '') });
      const shown = h('span', { class: 'mono', style: { marginLeft: '8px' } });
      const btn = f.reveal && masked ? h('button', {
        type: 'button', class: 'btn btn-light btn-sm', style: { marginTop: '6px' },
        onclick: async () => {
          btn.disabled = true;
          try { shown.textContent = (await f.reveal()).value || '—'; btn.textContent = 'Shown (logged)'; }
          catch (e) { shown.textContent = e.message; btn.disabled = false; }
        }
      }, 'Show full number') : null;
      const el = h('div', null, input, btn ? h('div', null, btn, shown) : null);
      return { el, get: () => input.value.replace(/\s+/g, '') };
    }
    default: {
      const type = ['email', 'tel', 'number', 'date'].includes(f.type) ? f.type : 'text';
      const el = h('input', {
        id, class: 'input', type, placeholder: f.placeholder || '', readOnly: ro,
        value: type === 'date' ? String(v).slice(0, 10) : v, step: type === 'number' ? 'any' : null, autocomplete: 'off'
      });
      return { el, get: () => el.value.trim() };
    }
  }
}
