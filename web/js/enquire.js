// Public enquiry form (no sign-in). Posts to public.enquiry; closed unless Settings → Public enquiry form is "Yes".
import { h, clear } from './ui.js?v=0.19.0';
import { call } from './api.js?v=0.19.0';

const box = document.getElementById('box');

function field(label, input, req) {
  return h('div', { class: 'field', style: { marginBottom: '12px' } }, h('label', null, label, req ? h('span', { class: 'req' }, ' *') : null), input);
}

async function start() {
  let cfg;
  try { cfg = await call('public.config'); }
  catch (e) { clear(box).append(h('div', { class: 'login-err' }, e.message)); return; }
  if (cfg.org) document.getElementById('org').textContent = cfg.org;
  if (!cfg.enquiry_open) {
    clear(box).append(h('div', { class: 'login-msg', style: { textAlign: 'center' } }, 'Online enquiries are closed right now. Please visit your nearest Employment Exchange or call us.'));
    return;
  }
  const f = {
    name: h('input', { class: 'input', autocomplete: 'name', maxlength: 120 }),
    phone: h('input', { class: 'input', type: 'tel', autocomplete: 'tel', inputmode: 'numeric', maxlength: 14 }),
    email: h('input', { class: 'input', type: 'email', autocomplete: 'email' }),
    district: h('input', { class: 'input', placeholder: 'e.g. East Khasi Hills' }),
    qualification: h('input', { class: 'input', placeholder: 'e.g. Class 12, B.A.' }),
    ee_reg_no: h('input', { class: 'input' }),
    message: h('textarea', { class: 'input', style: { height: '80px', padding: '8px 11px' }, placeholder: 'Which training are you interested in?' }),
    website: h('input', { tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' }) // honeypot
  };
  const err = h('div', { class: 'login-err', style: { display: 'none' } });
  const btn = h('button', { class: 'btn btn-green', type: 'submit', style: { width: '100%', justifyContent: 'center' } }, 'Send enquiry');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    err.style.display = 'none';
    const v = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]));
    if (!v.name || v.phone.replace(/\D/g, '').length < 10) { err.textContent = 'Please give your name and a 10-digit mobile number.'; err.style.display = ''; return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await call('public.enquiry', v);
      clear(box).append(h('div', { class: 'login-msg', style: { textAlign: 'center', fontSize: '15px', color: 'var(--text)' } }, r.message || 'Thank you! Our team will call you soon.'));
    } catch (ex) { err.textContent = ex.message; err.style.display = ''; btn.disabled = false; btn.textContent = 'Send enquiry'; }
  } },
    err,
    field('Full name', f.name, true), field('Mobile number', f.phone, true), field('Email', f.email),
    field('District', f.district), field('Highest qualification', f.qualification), field('Employment Exchange registration no. (if any)', f.ee_reg_no),
    field('Message', f.message),
    h('div', { style: { position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden' } }, h('label', null, 'Website', f.website)),
    btn);
  clear(box).append(form);
}

start();
