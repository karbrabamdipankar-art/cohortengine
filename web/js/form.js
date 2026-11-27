// Form builder: sections of fields → DOM, with get/validate.
import { h, isTrue } from './ui.js';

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
      const wrap = h('div', { class: 'field' + (f.full || ['textarea', 'multi', 'custom'].includes(f.type) ? ' full' : '') },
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
