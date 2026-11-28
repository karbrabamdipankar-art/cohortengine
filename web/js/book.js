// Public appointment booking (no sign-in): book.html?c=CODE — pick a free time, give name and mobile number.
import { h, clear } from './ui.js?v=0.13.0';
import { call } from './api.js?v=0.13.0';

const box = document.getElementById('box');
const code = new URLSearchParams(location.search).get('c') || '';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (d) => { const x = new Date(d + 'T00:00:00Z'); return `${DAYS[x.getUTCDay()]} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`; };

async function start() {
  let d;
  try { d = await call('public.bookSlots', { code }); }
  catch (e) { clear(box).append(h('div', { class: 'login-err' }, e.message)); return; }
  document.getElementById('title').textContent = d.name;
  document.getElementById('sub').textContent = [d.org, d.with_name && 'with ' + d.with_name].filter(Boolean).join(' · ');
  let pick = null, day = d.slots[0]?.date || null;
  const info = h('div', { class: 'login-msg', style: { textAlign: 'left' } },
    d.location ? h('div', null, '📍 ', d.location) : null, h('div', null, `⏱ ${d.slot_minutes} minutes`), d.note ? h('div', { style: { marginTop: '6px' } }, d.note) : null);
  if (!d.slots.length) { clear(box).append(info, h('div', { class: 'login-err' }, `No free times right now.${d.org_phone ? ' Please call ' + d.org_phone + '.' : ''}`)); return; }
  const days = h('div', { class: 'fb-opts' });
  const times = h('div', { class: 'fb-opts' });
  const name = h('input', { class: 'input', autocomplete: 'name', maxlength: 120 });
  const phone = h('input', { class: 'input', type: 'tel', inputmode: 'numeric', autocomplete: 'tel', maxlength: 14 });
  const purpose = h('textarea', { class: 'input', style: { height: '70px', padding: '8px 11px' }, maxlength: 500, placeholder: 'What would you like to discuss? (optional)' });
  const website = h('input', { tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
  const err = h('div', { class: 'login-err', style: { display: 'none' } });
  const btn = h('button', { class: 'btn btn-green', type: 'submit', style: { width: '100%', justifyContent: 'center' } }, 'Book');
  function drawDays() {
    clear(days).append(...d.slots.map((s) => h('button', { type: 'button', class: 'fb-opt', 'aria-pressed': String(s.date === day), onclick: () => { day = s.date; pick = null; drawDays(); } }, label(s.date))));
    clear(times).append(...(d.slots.find((s) => s.date === day)?.times || []).map((t) => h('button', { type: 'button', class: 'fb-opt', 'aria-pressed': String(pick === t), onclick: () => { pick = t; drawDays(); } }, t)));
  }
  drawDays();
  const field = (l, el, req) => h('div', { class: 'fb-q' }, h('div', { class: 'fb-qt' }, l, req ? h('span', { class: 'req' }, ' *') : null), el);
  clear(box).append(info, h('form', { onsubmit: async (e) => {
    e.preventDefault(); err.style.display = 'none';
    if (!pick) { err.textContent = 'Choose a time.'; err.style.display = ''; return; }
    btn.disabled = true; btn.textContent = 'Booking…';
    try {
      const r = await call('public.book', { code, date: day, start_time: pick, name: name.value, phone: phone.value, purpose: purpose.value, website: website.value });
      clear(box).append(h('div', { class: 'login-msg', style: { fontSize: '16px', color: 'var(--text)' } }, '✓ ', r.message));
    } catch (ex) {
      err.textContent = ex.message; err.style.display = ''; btn.disabled = false; btn.textContent = 'Book';
      if (ex.code === 'taken') { try { d = await call('public.bookSlots', { code }); pick = null; if (!d.slots.some((s) => s.date === day)) day = d.slots[0]?.date || null; drawDays(); } catch (_) { /* keep */ } }
    }
  } },
    field('Day', days, true), field('Time', times, true), field('Your name', name, true), field('Mobile number', phone, true), field('Purpose', purpose),
    h('div', { style: { position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden' } }, h('label', null, 'Website', website)),
    err, btn));
}

start();
