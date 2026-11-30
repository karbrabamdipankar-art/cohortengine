// Public feedback form (no sign-in): feedback.html?c=CODE. Students confirm their registered mobile number.
import { h, clear } from './ui.js?v=0.20.1';
import { call } from './api.js?v=0.20.1';

const box = document.getElementById('box');
const code = new URLSearchParams(location.search).get('c') || '';
const RATING_WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

function choiceRow(name, opts, on) {
  const wrap = h('div', { class: 'fb-opts', role: 'radiogroup' });
  const btns = opts.map(([v, label]) => h('button', { type: 'button', class: 'fb-opt', 'aria-pressed': 'false', title: label, onclick: () => {
    btns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn(v))));
    on(v);
  } }, label));
  const btn = (v) => btns[opts.findIndex((o) => o[0] === v)];
  wrap.append(...btns);
  return wrap;
}

async function start() {
  let d;
  try { d = await call('public.feedbackForm', { code }); }
  catch (e) { clear(box).append(h('div', { class: 'login-err' }, e.message)); return; }
  document.getElementById('title').textContent = d.form.name;
  document.getElementById('sub').textContent = `${d.org || ''} · ${d.batch.course} (${d.batch.code})`;
  if (!d.open) { clear(box).append(h('div', { class: 'login-msg' }, 'This feedback form is closed. Thank you.')); return; }
  const answers = {};
  const phone = h('input', { class: 'input', type: 'tel', inputmode: 'numeric', autocomplete: 'tel', placeholder: '10-digit mobile number', maxlength: 14 });
  const website = h('input', { tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
  const err = h('div', { class: 'login-err', style: { display: 'none' } });
  const qEls = d.form.questions.map((q, i) => {
    let ctl;
    if (q.type === 'rating') ctl = choiceRow(q.id, [1, 2, 3, 4, 5].map((n) => [String(n), `${n} · ${RATING_WORDS[n]}`]), (v) => { answers[q.id] = v; });
    else if (q.type === 'yesno') ctl = choiceRow(q.id, [['yes', 'Yes'], ['no', 'No']], (v) => { answers[q.id] = v; });
    else if (q.type === 'choice') ctl = choiceRow(q.id, String(q.options).split(',').map((o) => o.trim()).filter(Boolean).map((o) => [o, o]), (v) => { answers[q.id] = v; });
    else ctl = h('textarea', { class: 'input', style: { height: '80px', padding: '8px 11px' }, maxlength: 2000, oninput: (e) => { answers[q.id] = e.target.value; } });
    return h('div', { class: 'fb-q' }, h('div', { class: 'fb-qt' }, `${i + 1}. ${q.text}`, q.required === 'yes' ? h('span', { class: 'req' }, ' *') : null), ctl);
  });
  const btn = h('button', { class: 'btn btn-green', type: 'submit', style: { width: '100%', justifyContent: 'center', marginTop: '6px' } }, 'Submit feedback');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    err.style.display = 'none';
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await call('public.feedbackSubmit', { code, phone: phone.value, answers, website: website.value });
      clear(box).append(h('div', { class: 'login-msg', style: { fontSize: '16px', color: 'var(--text)' } }, r.message || 'Thank you!'));
      window.scrollTo(0, 0);
    } catch (ex) {
      err.textContent = ex.message; err.style.display = ''; err.scrollIntoView({ behavior: 'smooth', block: 'center' });
      btn.disabled = false; btn.textContent = 'Submit feedback';
    }
  } },
    d.form.intro ? h('p', { class: 'login-msg', style: { textAlign: 'left' } }, d.form.intro) : null,
    h('div', { class: 'fb-q' }, h('div', { class: 'fb-qt' }, 'Your mobile number (the one you registered with)', h('span', { class: 'req' }, ' *')), phone,
      h('div', { class: 'field-help' }, d.anonymous ? 'Used only to check you are in this batch. Staff do not see who gave which answers.' : 'Used to check you are in this batch. You can submit again to change your answers.')),
    ...qEls,
    h('div', { style: { position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden' } }, h('label', null, 'Website', website)),
    err, btn);
  clear(box).append(form);
}

start();
