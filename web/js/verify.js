// Public certificate verification (no sign-in): verify.html?c=CODE
import { h, clear } from './ui.js?v=0.16.0';
import { call } from './api.js?v=0.16.0';

const box = document.getElementById('box');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dt = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };

const input = h('input', { class: 'input', placeholder: 'e.g. K7M2QX9PLA', maxlength: 14, autocomplete: 'off', style: { textTransform: 'uppercase', letterSpacing: '2px', fontSize: '16px' } });
const result = h('div', { style: { marginTop: '16px' } });
const btn = h('button', { class: 'btn btn-blue', type: 'submit' }, 'Verify');
box.append(h('form', { style: { display: 'flex', gap: '8px' }, onsubmit: (e) => { e.preventDefault(); check(input.value); } }, input, btn), result);

async function check(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return;
  input.value = code;
  history.replaceState(null, '', '?c=' + code);
  clear(result).append(h('div', { class: 'login-msg' }, 'Checking…'));
  btn.disabled = true;
  try {
    const r = await call('public.verify', { code });
    if (r.org) document.getElementById('org').textContent = r.org;
    clear(result);
    if (!r.found) {
      result.append(h('div', { class: 'login-err' }, h('b', null, 'No certificate found'), h('div', null, 'Check the code and try again. If you still cannot find it, contact the issuing organisation.')));
      return;
    }
    const row = (k, v) => v ? h('tr', null, h('th', { style: { textAlign: 'left', color: 'var(--text-3)', fontWeight: 'normal', padding: '5px 12px 5px 0', verticalAlign: 'top' } }, k), h('td', { style: { padding: '5px 0' } }, v)) : null;
    result.append(
      r.valid
        ? h('div', { style: { background: '#e5f7d6', color: '#2c6b06', borderRadius: '10px', padding: '12px 14px', fontWeight: 600, marginBottom: '12px' } }, '✓ Valid certificate')
        : h('div', { class: 'login-err' }, h('b', null, `✗ This certificate has been ${String(r.status).toLowerCase()} and is not valid.`)),
      h('table', { style: { width: '100%', fontSize: '14px', borderCollapse: 'collapse' } }, h('tbody', null,
        row('Name', h('b', null, r.student_name)), row('Course', r.course_name),
        row('Training dates', [dt(r.start_date), dt(r.end_date)].filter(Boolean).join(' – ')),
        row('Centre', [r.centre, r.district].filter(Boolean).join(', ')), row('Grade', r.grade),
        row('Certificate no.', r.cert_no), row('Issued on', dt(r.issued_on)), row('Issued by', r.org))));
  } catch (e) {
    clear(result).append(h('div', { class: 'login-err' }, e.message));
  } finally { btn.disabled = false; }
}

const start = new URLSearchParams(location.search).get('c');
if (start) check(start); else input.focus();
