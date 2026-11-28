// Student portal (portal.html): sign in with student ID / mobile + date of birth; own data only.
import { h, clear, pill, fmtDate, toast } from './ui.js?v=0.17.0';
import { call, siteUrl } from './api.js?v=0.17.0';
import { renderCertificates } from './certificate.js?v=0.17.0';
import { logoDataUrl } from './report.js?v=0.17.0';
import { inr } from './bill.js?v=0.17.0';

const app = document.getElementById('app');
const KEY = 'ce_portal_token';
let token = sessionStorage.getItem(KEY);
let d = null, tab = 'home';
const MARK = { P: ['Present', 'green'], L: ['Late', 'orange'], A: ['Absent', 'red'] };
const pcall = (action, payload = {}) => call(action, payload, token || '');

async function start() {
  if (token) { try { d = await pcall('portal.home'); draw(); return; } catch (e) { token = null; sessionStorage.removeItem(KEY); } }
  login();
}

async function login(msg) {
  let cfg = { open: true, org: 'The Beginners' };
  try { cfg = await call('portal.config', {}, ''); } catch (e) { /* offline: show the form anyway */ }
  const id = h('input', { class: 'input', autocomplete: 'username', placeholder: 'STU-00012 or 98765 43210' });
  const dob = h('input', { class: 'input', type: 'date', autocomplete: 'bday' });
  const err = h('div', { class: 'login-err', style: { display: msg ? '' : 'none' } }, msg || '');
  const btn = h('button', { class: 'btn btn-blue', type: 'submit', style: { width: '100%', justifyContent: 'center' } }, 'Sign in');
  clear(app).append(h('div', { class: 'login' }, h('div', { class: 'login-card', style: { textAlign: 'left' } },
    h('img', { class: 'login-logo', src: 'assets/logo.png', alt: 'logo' }),
    h('div', { class: 'login-title', style: { textAlign: 'center' } }, 'Student portal'),
    h('div', { class: 'login-org', style: { textAlign: 'center' } }, cfg.org || ''),
    cfg.open ? h('form', { onsubmit: async (e) => {
      e.preventDefault(); err.style.display = 'none'; btn.disabled = true; btn.textContent = 'Signing in…';
      try {
        const r = await call('portal.login', { id: id.value, dob: dob.value }, '');
        token = r.token; sessionStorage.setItem(KEY, token);
        d = await pcall('portal.home'); tab = 'home'; draw();
      } catch (ex) { err.textContent = ex.message; err.style.display = ''; btn.disabled = false; btn.textContent = 'Sign in'; }
    } }, err,
      h('div', { class: 'fb-q' }, h('div', { class: 'fb-qt' }, 'Student ID or registered mobile number'), id),
      h('div', { class: 'fb-q' }, h('div', { class: 'fb-qt' }, 'Date of birth'), dob), btn,
      h('div', { class: 'login-foot' }, 'Your student ID is on your registration slip. Forgot it, or your date of birth is wrong in our records? Ask your trainer or centre.'))
      : h('div', { class: 'login-msg' }, 'The student portal is not open yet.'))));
}

async function printCert(c) {
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups to open the certificate.', 'error'); return; }
  w.document.write('<p style="font-family:sans-serif;padding:20px">Preparing your certificate…</p>');
  try { const r = await pcall('portal.certificate', { certificate_id: c.id, site_url: siteUrl() }); w.document.open(); w.document.write(renderCertificates([r], { logo: await logoDataUrl(), toolbar: true })); w.document.close(); }
  catch (e) { w.close(); toast(e.message, 'error'); }
}

function draw() {
  const p = d.profile, cur = d.batches[0];
  const tabs = [['home', 'My course'], ['timetable', 'Timetable'], ['results', 'Results'], ['money', 'Fees & stipend'], ['messages', 'Messages'], ['complaints', 'Complaints'], d.feedback.length && ['feedback', 'Feedback']].filter(Boolean);
  const body = h('div', { class: 'portal-main' });
  clear(app).append(
    h('header', { class: 'portal-top' }, h('img', { src: 'assets/logo.png', alt: '', class: 'portal-logo' }),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('b', null, p.name), h('div', { class: 'portal-sub' }, `${p.id}${cur ? ' · ' + cur.code : ''}`)),
      h('button', { class: 'btn btn-light btn-sm', onclick: async () => { try { await pcall('portal.logout'); } catch (e) { /* ignore */ } token = null; sessionStorage.removeItem(KEY); login(); } }, 'Sign out')),
    h('nav', { class: 'portal-tabs' }, tabs.map(([k, l]) => h('button', { class: k === tab ? 'active' : '', onclick: () => { tab = k; draw(); window.scrollTo(0, 0); } }, l))),
    body);
  const card = (...kids) => h('div', { class: 'card card-pad portal-card' }, ...kids);
  const none = (t) => card(h('div', { class: 'muted' }, t));

  if (tab === 'home') {
    if (!d.batches.length) body.append(none('You are not in a batch yet. Your centre will contact you.'));
    d.batches.forEach((b) => {
      const next = b.timetable.find((s) => s.date >= new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10) && s.status !== 'Held');
      const a = b.attendance, ok = a.pct === null || a.pct >= a.min_pct;
      const done = b.units.filter((u) => u.done).length;
      body.append(card(
        h('div', { class: 'portal-h' }, b.course), h('div', { class: 'muted' }, `${b.code} · ${b.centre}`),
        h('div', { class: 'portal-kv' },
          h('div', null, h('span', null, 'Dates'), `${fmtDate(b.start_date)} – ${fmtDate(b.end_date)}`),
          h('div', null, h('span', null, 'Time'), `${b.start_time || ''}${b.end_time ? ' – ' + b.end_time : ''}`),
          h('div', null, h('span', null, 'Venue'), b.venue || '—'),
          h('div', null, h('span', null, 'Trainer'), b.trainer ? h('span', null, b.trainer, b.trainer_phone ? h('a', { href: 'tel:' + b.trainer_phone, style: { marginLeft: '6px' } }, '📞') : null) : '—'),
          next ? h('div', null, h('span', null, 'Next class'), h('b', null, `${fmtDate(next.date)}, ${next.start || ''}`)) : null),
        h('div', { class: 'portal-stat' + (ok ? '' : ' bad') }, h('b', null, a.pct === null ? '—' : a.pct + '%'), h('span', null, `attendance (${a.present} of ${a.days} days) · minimum ${a.min_pct}%`)),
        !ok ? h('div', { class: 'form-note form-warn' }, 'Your attendance is below the minimum. Please attend every remaining class to complete the course and get your certificate.') : null,
        b.units.length ? h('div', { style: { marginTop: '10px' } }, h('div', { class: 'muted', style: { marginBottom: '4px' } }, `Course progress: ${done} of ${b.units.length} units covered`),
          h('div', { class: 'fb-bar', style: { width: '100%' } }, h('span', { style: { width: Math.round(done * 100 / b.units.length) + '%', background: '#29ad49' } })),
          h('ul', { class: 'portal-units' }, b.units.map((u) => h('li', { class: u.done ? 'done' : '' }, (u.done ? '✓ ' : '○ ') + u.title)))) : null));
    });
  }
  if (tab === 'timetable') {
    if (!d.batches.length) body.append(none('No timetable yet.'));
    d.batches.forEach((b) => body.append(card(h('div', { class: 'portal-h' }, b.code),
      h('table', { class: 'grid' }, h('thead', null, h('tr', null, ['Day', 'Date', 'Time', 'You'].map((x) => h('th', null, x)))),
        h('tbody', null, b.timetable.map((s) => h('tr', null, h('td', null, s.day_no), h('td', null, fmtDate(s.date)), h('td', null, `${s.start || ''}${s.end ? '–' + s.end : ''}`),
          h('td', null, s.mark ? pill(...MARK[s.mark]) : s.status === 'Held' ? pill('Not marked', 'grey') : h('span', { class: 'muted' }, '—')))))))));
  }
  if (tab === 'results') {
    const res = d.batches.filter((b) => b.result);
    body.append(card(h('div', { class: 'portal-h' }, 'Assessment results'), res.length ? res.map((b) => h('div', { class: 'portal-row' }, h('b', null, b.course),
      h('div', null, pill(b.result.result, b.result.result === 'Pass' ? 'green' : 'red'), b.result.grade ? ` Grade ${b.result.grade}` : '', b.result.pct !== null ? ` · ${b.result.pct}%` : ''))) : h('div', { class: 'muted' }, 'No results yet.')));
    body.append(card(h('div', { class: 'portal-h' }, 'Certificates'), d.certificates.length ? d.certificates.map((c) => h('div', { class: 'portal-row' },
      h('div', null, h('b', null, c.course), h('div', { class: 'muted' }, `${c.cert_no} · issued ${fmtDate(c.issued_on)}${c.grade ? ' · grade ' + c.grade : ''}`)),
      h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, h('button', { class: 'btn btn-blue btn-sm', onclick: () => printCert(c) }, 'View / print'),
        h('a', { class: 'btn btn-light btn-sm', href: 'verify.html?c=' + c.verify_code, target: '_blank', rel: 'noopener' }, 'Verification link')))) : h('div', { class: 'muted' }, 'Your certificate appears here once it is issued.')));
  }
  if (tab === 'money') {
    if (!d.fees.length) body.append(none('No fees: your course is free.'));
    d.fees.forEach((f) => body.append(card(h('div', { class: 'portal-h' }, `Fees · ${f.batch}`),
      h('div', { class: 'portal-kv' }, h('div', null, h('span', null, 'Total fee'), inr(f.net)), h('div', null, h('span', null, 'Paid'), inr(f.paid)), h('div', null, h('span', null, 'Balance'), h('b', null, inr(f.balance))),
        f.next_due_date ? h('div', null, h('span', null, 'Next payment'), `${inr(f.next_due_amount)} by ${fmtDate(f.next_due_date)}`) : null),
      f.overdue ? h('div', { class: 'form-note form-warn' }, `${inr(f.overdue)} is overdue. Please pay at the centre.`) : null,
      f.receipts.length ? h('table', { class: 'grid', style: { marginTop: '8px' } }, h('tbody', null, f.receipts.map((r) => h('tr', null, h('td', null, fmtDate(r.date)), h('td', null, r.receipt_no), h('td', null, (r.kind === 'refund' ? '− ' : '') + inr(r.amount)), h('td', { class: 'muted' }, r.mode))))) : null)));
    body.append(card(h('div', { class: 'portal-h' }, 'Stipend'), d.stipends.length ? h('table', { class: 'grid' }, h('tbody', null, d.stipends.map((s) => h('tr', null,
      h('td', null, s.period), h('td', null, s.amount ? inr(s.amount) : '—'), h('td', null, pill(s.status, s.status === 'Paid' ? 'green' : s.status === 'Processing' ? 'blue' : 'grey'), s.reason ? h('div', { class: 'cell-sub' }, s.reason) : null), h('td', { class: 'muted' }, s.paid_on ? fmtDate(s.paid_on) : '')))))
      : h('div', { class: 'muted' }, 'No stipend records.'),
      d.profile.bank ? h('div', { class: 'muted', style: { marginTop: '8px', fontSize: '12px' } }, `Paid to ${d.profile.bank} · ${d.profile.ifsc}`) : h('div', { class: 'muted', style: { marginTop: '8px', fontSize: '12px' } }, 'If your course pays a stipend, give your bank passbook copy to the centre.')));
  }
  if (tab === 'messages') {
    body.append(d.messages.length ? card(...d.messages.map((m) => h('div', { class: 'tl-item' }, h('div', { class: 'tl-head' }, pill(m.channel === 'email' ? 'Email' : 'WhatsApp', 'blue'), m.to_guardian ? pill('to your guardian', 'grey') : null, h('span', { class: 'muted' }, fmtDate(m.date))),
      m.subject && m.channel === 'email' ? h('b', null, m.subject) : null, h('div', { class: 'tl-text' }, m.body)))) : none('No messages yet.'));
  }
  if (tab === 'complaints') {
    const cat = h('select', { class: 'input' }, (d.complaint_categories.length ? d.complaint_categories : ['Other']).map((c) => h('option', { value: c }, c)));
    const bat = h('select', { class: 'input' }, h('option', { value: '' }, 'Not about a batch'), d.batches.map((b) => h('option', { value: b.id }, b.code)));
    if (d.batches[0]) bat.value = d.batches[0].id;
    const text = h('textarea', { class: 'input', style: { height: '100px', padding: '8px 11px' }, maxlength: 3000, placeholder: 'What happened? When and where?' });
    const btn = h('button', { class: 'btn btn-green', type: 'submit' }, 'Send complaint');
    body.append(card(h('div', { class: 'portal-h' }, 'Raise a complaint'),
      h('form', { onsubmit: async (e) => {
        e.preventDefault(); btn.disabled = true;
        try { const r = await pcall('portal.complaint', { category: cat.value, batch_id: bat.value, description: text.value }); toast(`Complaint ${r.ticket_no} sent`, 'success'); d = await pcall('portal.home'); draw(); }
        catch (ex) { toast(ex.message, 'error'); btn.disabled = false; }
      } }, h('div', { class: 'fb-q' }, h('div', { class: 'fb-qt' }, 'Type'), cat), h('div', { class: 'fb-q' }, h('div', { class: 'fb-qt' }, 'Batch'), bat),
        h('div', { class: 'fb-q' }, h('div', { class: 'fb-qt' }, 'Details'), text), btn,
        h('div', { class: 'muted', style: { fontSize: '12px', marginTop: '6px' } }, 'Complaints about behaviour or harassment are seen only by senior staff.'))));
    body.append(card(h('div', { class: 'portal-h' }, 'My complaints'), d.complaints.length ? d.complaints.map((c) => h('div', { class: 'portal-row' },
      h('div', null, h('b', null, `${c.ticket_no} · ${c.category}`), h('div', { class: 'muted' }, `${fmtDate(c.date)} · ${c.description}`), c.resolution ? h('div', null, 'Answer: ', c.resolution) : null),
      pill(c.status, ['Resolved', 'Closed'].includes(c.status) ? 'green' : 'orange'))) : h('div', { class: 'muted' }, 'None.')));
  }
  if (tab === 'feedback') {
    body.append(card(h('div', { class: 'portal-h' }, 'Tell us what you think'), d.feedback.map((f) => h('div', { class: 'portal-row' }, h('b', null, f.form),
      h('a', { class: 'btn btn-sm ' + (f.answered ? 'btn-light' : 'btn-green'), href: 'feedback.html?c=' + f.code }, f.answered ? 'Change my answers' : 'Give feedback')))));
  }
  body.append(h('div', { class: 'portal-foot' }, `${d.org.name || ''}${d.org.phone ? ' · ' + d.org.phone : ''}`));
}

start();
