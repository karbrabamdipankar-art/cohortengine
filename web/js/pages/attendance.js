// Attendance & daily training: day board (#/attendance) and the day screen (#/attendance/<sessionId>)
// with trainer check-in, one-tap attendance, stamped class photos and the daily report.
import { h, clear, pill, fmtDate, fmtDateTime, toast, confirmDialog, spinner, emptyState } from '../ui.js?v=0.20.2';
import { icon } from '../icons.js?v=0.20.2';
import { api, DEMO } from '../api.js?v=0.20.2';
import { state, centreCode, me } from '../state.js?v=0.20.2';
import { setTopTabs } from '../shell.js?v=0.20.2';
import { getPosition, processPhoto, stampLines } from '../photo.js?v=0.20.2';

export const MODULE = 'attendance';
const LABEL = { P: 'Present', A: 'Absent', L: 'Late' };

const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const shiftDate = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const longDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

let boardDate = null;

export function mount(view, args) {
  function route(a) {
    clear(view);
    setTopTabs([{ label: 'Day board', href: '#/attendance', active: !a[0] }]);
    if (a[0]) dayScreen(view, a[0]); else board(view);
  }
  route(args);
  return { update: route };
}

/* ====================================================================== */
/* Day board                                                              */
/* ====================================================================== */
async function board(view) {
  sessionStorage.setItem('ce_day_back', '#/attendance');
  boardDate = boardDate || istToday();
  const dateInput = h('input', { type: 'date', class: 'input', value: boardDate, style: { width: '170px' }, onchange: (e) => { boardDate = e.target.value || istToday(); board(clear(view)); } });
  const go = (n) => { boardDate = shiftDate(boardDate, n); board(clear(view)); };
  view.append(
    h('div', { class: 'page-head' },
      h('h1', { class: 'page-title' }, 'Attendance'),
      h('button', { class: 'btn btn-ghost', onclick: () => go(-1), 'aria-label': 'Previous day' }, '‹'),
      dateInput,
      h('button', { class: 'btn btn-ghost', onclick: () => go(1), 'aria-label': 'Next day' }, '›'),
      boardDate !== istToday() ? h('button', { class: 'btn btn-ghost', onclick: () => { boardDate = istToday(); board(clear(view)); } }, 'Today') : null,
      h('div', { class: 'page-sub' }, longDate(boardDate))));
  const list = h('div', { class: 'session-cards' }, h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  view.append(list);
  let data;
  try { data = await api.sessionsDay(boardDate); } catch (e) { clear(list).append(h('div', { class: 'card' }, emptyState('Could not load', e.code === 'network' ? 'No internet, and this day was not opened on this device before. Open the day board while online once to keep a copy.' : e.message))); return; }
  clear(list);
  if (data._offline) list.append(h('div', { class: 'offline-note' }, 'No internet: showing the copy saved on this device.'));
  if (!data._offline) prefetch(boardDate, data);
  if (!data.sessions.length) {
    list.append(h('div', { class: 'card' }, emptyState('No training on this day', me().role === 'trainer' ? 'Only batches where you are the trainer appear here.' : 'Training days appear here once a batch schedule is generated.')));
    return;
  }
  for (const x of data.sessions) {
    const s = x.session, b = x.batch;
    const attOk = x.marked >= x.roster_count && x.roster_count > 0;
    const photosOk = x.photos >= (data.photos_min || 0);
    list.append(h('a', { class: 'card session-card', href: '#/attendance/' + encodeURIComponent(s.id) },
      h('div', { class: 'sc-head' },
        h('div', null, h('div', { class: 'sc-title' }, b.code), h('div', { class: 'cell-sub' }, `Day ${s.day_no} · ${centreCode(b.centre_id)}${b.venue ? ' · ' + b.venue : ''}${s.start_time ? ' · ' + s.start_time + '–' + s.end_time : ''}`)),
        pill(s.status || 'Scheduled', s.status === 'Held' ? 'green' : 'grey')),
      h('div', { class: 'sc-checks' },
        check(attOk, x.marked ? `Attendance ${x.present}/${x.roster_count}` : 'Attendance not taken'),
        check(x.checked_in, x.checked_in ? (x.checked_out ? 'Checked in & out' : 'Checked in') : 'Trainer not checked in'),
        check(photosOk, `Photos ${x.photos}/${data.photos_min}`),
        check(x.report_submitted, x.report_submitted ? 'Report submitted' : 'Report pending'))));
  }
}

function check(ok, text) {
  return h('span', { class: 'sc-check' + (ok ? ' ok' : '') }, h('span', { class: 'tick' + (ok ? ' done' : '') }, ok ? icon('check', 12) : null), text);
}

/* ====================================================================== */
/* Day screen                                                             */
/* ====================================================================== */
/** With internet: keep today's and the next two days' training days on the device, for offline use at the venue. */
let prefetched = '';
async function prefetch(date, data) {
  if ((DEMO && !window.__ceOfflineTest) || prefetched === date) return;
  prefetched = date;
  try {
    const days = [data];
    for (let i = 1; i <= 2; i++) { const n = new Date(date + 'T00:00:00Z'); n.setUTCDate(n.getUTCDate() + i); days.push(await api.sessionsDay(n.toISOString().slice(0, 10))); }
    for (const d of days) for (const x of d.sessions || []) await api.sessionDetail(x.session.id);
  } catch (_) { /* best effort */ }
}

const QUEUED = 'Saved on this device. It will be sent when you are back online.';
const saved = (d, msg) => toast(d._queued ? QUEUED : msg, d._queued ? 'info' : 'success');
const queuedErr = (e) => { if (e.code === 'queued') { toast(e.message, 'info'); return true; } return false; };

async function dayScreen(view, sessionId) {
  const wrap = h('div', { class: 'day-screen' }, h('div', { class: 'card card-pad' }, spinner(), ' Loading the training day…'));
  view.append(wrap);
  let d;
  let marks = {};
  let dirty = false;

  async function load() {
    try { d = await api.sessionDetail(sessionId); } catch (e) { clear(wrap).append(h('div', { class: 'card' }, emptyState('Could not open this day', e.message, h('a', { class: 'btn btn-light', href: '#/attendance' }, 'Back')))); return; }
    marks = { ...d.attendance };
    dirty = false;
    if (!Object.keys(marks).length && d.can_mark && d.can_record) { d.roster.forEach((r) => { marks[r.student_id] = 'P'; }); dirty = d.roster.length > 0; }
    render();
  }

  function render() {
    const s = d.session;
    const isToday = String(s.date).slice(0, 10) === d.today;
    clear(wrap).append(
      h('div', { class: 'page-head', style: { marginTop: '4px' } },
        sessionStorage.getItem('ce_day_back') === '#/daily' ? h('a', { class: 'btn btn-ghost', href: '#/daily' }, '‹ Daily reports') : h('a', { class: 'btn btn-ghost', href: '#/attendance' }, '‹ Day board'),
        h('h1', { class: 'page-title' }, `${d.batch.code} · Day ${s.day_no} of ${d.days}`),
        h('div', { class: 'page-sub' }, `${longDate(String(s.date).slice(0, 10))}${s.start_time ? ' · ' + s.start_time + '–' + s.end_time : ''} · ${d.centre.code} ${d.centre.name}${d.batch.venue ? ' · ' + d.batch.venue : ''}`)),
      d._offline ? h('div', { class: 'offline-note' }, 'No internet: showing the copy saved on this device. Attendance, photos and the report you add now are kept here and sent later.') : null,
      !d.can_record ? h('div', { class: 'form-note form-warn' }, icon('lock', 16), isFuture(s.date, d.today) ? 'This training day has not started yet. You can look, but recording opens on the day.' : 'This day is closed for trainers. A Centre Manager can still make corrections.') : null,
      isToday && d.can_report ? checkinCard() : null,
      attendanceCard(),
      photosCard(),
      reportCard());
  }

  /* ---------- Check-in ---------- */
  function checkinCard() {
    const c = d.checkin;
    const dist = (m) => (m === '' || m === undefined || m === null ? (d.centre.lat ? 'location not available' : 'centre location not set') : `${m} m from centre`);
    const far = (m) => m !== '' && m !== undefined && Number(m) > 500;
    const btn = (label, mode) => h('button', { class: 'btn btn-blue', onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true; b.replaceChildren(spinner(), ' Getting location…');
      const pos = await getPosition();
      try { d = await api.checkin({ session_id: d.session.id, mode, ...(pos || {}) }); saved(d, mode === 'out' ? 'Checked out' : 'Checked in'); render(); }
      catch (err) { if (!queuedErr(err)) toast(err.message, 'error'); b.disabled = false; b.textContent = label; }
    } }, icon('centres', 15), label);
    return h('div', { class: 'card card-pad day-card' },
      h('div', { class: 'card-title' }, icon('audit', 16), 'Trainer check-in'),
      !c ? h('div', { class: 'day-row' }, h('div', { class: 'muted' }, 'Check in when you reach the venue. Your location is recorded once.'), btn('Check in', 'in'))
        : h('div', null,
          h('div', { class: 'day-row' }, h('div', null, h('b', null, 'In: '), fmtDateTime(c.check_in_at), ' · ', h('span', { class: far(c.check_in_distance_m) ? 'warn-text' : 'muted' }, dist(c.check_in_distance_m)))),
          c.check_out_at
            ? h('div', { class: 'day-row' }, h('div', null, h('b', null, 'Out: '), fmtDateTime(c.check_out_at), ' · ', h('span', { class: 'muted' }, dist(c.check_out_distance_m))))
            : h('div', { class: 'day-row' }, h('div', { class: 'muted' }, 'Check out at the end of the day.'), btn('Check out', 'out'))));
  }

  /* ---------- Attendance ---------- */
  function attendanceCard() {
    const editable = d.can_mark && d.can_record && d.session.status !== 'Cancelled';
    const counts = { P: 0, A: 0, L: 0 };
    Object.values(marks).forEach((m) => { counts[m] = (counts[m] || 0) + 1; });
    const savedCount = Object.keys(d.attendance).length;
    const summary = h('div', { class: 'att-summary' },
      pill(`${counts.P} present`, 'green'), pill(`${counts.L} late`, 'orange'), pill(`${counts.A} absent`, 'red'),
      h('span', { class: 'muted' }, ` of ${d.roster.length}`));
    const list = h('div', { class: 'att-list' }, d.roster.map((r) => {
      const seg = h('div', { class: 'seg', role: 'group', 'aria-label': `Attendance for ${r.name}` }, ['P', 'L', 'A'].map((k) => h('button', {
        type: 'button', class: `seg-btn ${k}${marks[r.student_id] === k ? ' on' : ''}`, disabled: !editable, title: LABEL[k], 'aria-pressed': marks[r.student_id] === k ? 'true' : 'false',
        onclick: () => { marks[r.student_id] = k; dirty = true; render(); }
      }, k)));
      return h('div', { class: 'att-row' }, h('div', { class: 'att-name' }, h('b', null, r.name), h('div', { class: 'cell-sub' }, r.phone + (r.enrol_status === 'dropped' ? ' · dropped out ' + fmtDate(r.left_on) : ''))), seg);
    }));
    const save = h('button', { class: 'btn btn-green', disabled: !dirty, onclick: async () => {
      save.disabled = true; save.replaceChildren(spinner(), ' Saving…');
      try { d = await api.attendanceSave(d.session.id, marks); saved(d, 'Attendance saved'); marks = { ...d.attendance }; dirty = false; render(); }
      catch (e) { if (!queuedErr(e)) toast(e.message, 'error'); save.disabled = false; save.textContent = 'Save attendance'; }
    } }, 'Save attendance');
    return h('div', { class: 'card card-pad day-card' },
      h('div', { class: 'card-title' }, icon('attendance', 16), 'Attendance', savedCount ? h('span', { class: 'pill pill-green', style: { marginLeft: '6px' } }, 'Saved') : null),
      !d.roster.length ? h('div', { class: 'muted' }, 'No students in this batch yet.') : [
        h('div', { class: 'day-row' }, summary, editable ? h('button', { class: 'btn btn-light btn-sm', onclick: () => { d.roster.forEach((r) => { marks[r.student_id] = 'P'; }); dirty = true; render(); } }, 'Mark all present') : null),
        dirty && editable ? h('div', { class: 'form-note' }, savedCount ? 'You have unsaved changes.' : 'Everyone starts as Present. Tap A for absent or L for late, then save.') : null,
        list,
        editable ? h('div', { class: 'sticky-save' }, save) : null
      ]);
  }

  /* ---------- Photos ---------- */
  function photosCard() {
    const editable = d.can_report && d.can_record;
    const min = d.photos_min || 0;
    const input = h('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, style: { display: 'none' }, onchange: () => upload([...input.files]) });
    const status = h('div', { class: 'muted', style: { fontSize: '13px' } });
    async function upload(files) {
      if (!files.length) return;
      status.replaceChildren(spinner(), ' Getting location…');
      const pos = await getPosition();
      if (!pos) toast('Location unavailable: photos are saved without GPS. Allow location for this site in your browser settings.', 'error');
      for (let i = 0; i < files.length; i++) {
        status.replaceChildren(spinner(), ` Stamping and uploading photo ${i + 1} of ${files.length}…`);
        try {
          const p = await processPhoto(files[i], stampLines({ batchCode: d.batch.code, dayNo: d.session.day_no, days: d.days, centre: d.centre.code + ' ' + (d.centre.name || ''), position: pos }));
          d = await api.photoUpload({ session_id: d.session.id, data: p.data, thumb: p.thumb, width: p.width, height: p.height, ...(pos || {}) });
        } catch (e) { if (!queuedErr(e)) toast(e.message, 'error'); }
      }
      saved(d, 'Photos saved');
      render();
    }
    return h('div', { class: 'card card-pad day-card' },
      h('div', { class: 'card-title' }, icon('daily_reports', 16), 'Class photos',
        h('span', { class: `pill ${d.photos.length >= min ? 'pill-green' : 'pill-orange'}`, style: { marginLeft: '6px' } }, `${d.photos.length} / ${min} needed`)),
      h('div', { class: 'muted', style: { fontSize: '13px', marginBottom: '10px' } }, 'Each photo is stamped with the batch, day, date, time and GPS location, and saved to the batch’s Drive folder. They go into the batch Final Report.'),
      d.photos.length ? h('div', { class: 'photo-grid' }, d.photos.map((p) => h('div', { class: 'photo' },
        h('img', { src: p.thumb || '', alt: `Class photo, ${fmtDateTime(p.taken_at)}`, loading: 'lazy', onclick: () => viewPhoto(p) }),
        h('div', { class: 'photo-meta' }, p.pending ? 'Waiting to upload' : fmtDateTime(p.taken_at), p.distance_m !== '' && p.distance_m !== undefined ? ` · ${p.distance_m} m` : ''),
        editable && !p.pending && (p.uploaded_by === me().email || ['super_admin', 'centre_manager'].includes(me().role))
          ? h('button', { class: 'photo-del', title: 'Remove photo', onclick: async () => {
            if (!(await confirmDialog({ title: 'Remove this photo?', text: 'It is removed from the day’s record. The file stays in Drive.', okLabel: 'Remove', danger: true }))) return;
            try { d = await api.photoDelete(p.id); render(); } catch (e) { toast(e.message, 'error'); }
          } }, icon('close', 12)) : null))) : null,
      editable ? h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginTop: '12px', flexWrap: 'wrap' } },
        input, h('button', { class: 'btn btn-blue', onclick: () => input.click() }, icon('daily_reports', 15), 'Take / add photos'), status) : null);
  }

  async function viewPhoto(p) {
    const img = h('img', { src: p.thumb || '', alt: 'Class photo', style: { maxWidth: '100%', maxHeight: '80vh', display: 'block', margin: '0 auto', borderRadius: '8px' } });
    const box = h('div', { class: 'modal-overlay', onclick: () => box.remove() }, h('div', { style: { maxWidth: '92vw' } }, img,
      h('div', { style: { color: '#fff', textAlign: 'center', marginTop: '8px', fontSize: '13px' } }, `${fmtDateTime(p.taken_at)}${p.lat ? ` · ${p.lat}, ${p.lng}` : ''} · tap to close`)));
    document.body.append(box);
    if (p.pending) return; // not uploaded yet: the thumbnail is all there is
    try { const full = await api.photoGet(p.id); if (full.data) img.src = 'data:image/jpeg;base64,' + full.data; } catch (_) { /* keep thumbnail */ }
  }

  /* ---------- Daily report ---------- */
  function reportCard() {
    const r = d.report;
    const editable = d.can_report && d.can_record;
    const planned = String(d.session.planned_units || '').split(',').filter(Boolean);
    const covered = new Set((r ? String(r.units_covered || '').split(',') : planned).filter(Boolean));
    const boxes = d.course.units.map((u) => {
      const cb = h('input', { type: 'checkbox', value: String(u.seq), checked: covered.has(String(u.seq)), disabled: !editable });
      return h('label', { class: 'check unit-check' + (planned.includes(String(u.seq)) ? ' planned' : '') }, cb, `${u.seq}. ${u.title}`, planned.includes(String(u.seq)) ? h('span', { class: 'pill pill-blue', style: { marginLeft: '6px' } }, 'planned today') : null);
    });
    const summary = h('textarea', { class: 'input', readOnly: !editable, placeholder: 'What was taught, activities done, how the class responded…', value: r?.summary || '', style: { minHeight: '90px', padding: '9px 11px', height: 'auto' } });
    const issues = h('textarea', { class: 'input', readOnly: !editable, placeholder: 'Problems faced (venue, attendance, materials…) — leave empty if none', value: r?.issues || '', style: { minHeight: '60px', padding: '9px 11px', height: 'auto' } });
    const materials = h('input', { class: 'input', readOnly: !editable, placeholder: 'e.g. projector, kits, handouts', value: r?.materials || '' });
    const send = async (submit, btn) => {
      btn.disabled = true; const label = btn.textContent; btn.replaceChildren(spinner(), ' Saving…');
      const units = boxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value).join(',');
      try {
        const pos = submit && !r?.lat ? await getPosition(4000) : null;
        d = await api.reportSave({ session_id: d.session.id, units_covered: units, summary: summary.value, issues: issues.value, materials: materials.value, submit, ...(pos || {}) });
        saved(d, submit ? 'Report submitted' : 'Draft saved'); render();
      } catch (e) { if (!queuedErr(e)) toast(e.message, 'error'); btn.disabled = false; btn.textContent = label; }
    };
    return h('div', { class: 'card card-pad day-card' },
      h('div', { class: 'card-title' }, icon('reports', 16), 'Daily report',
        r?.submitted_at ? h('span', { class: 'pill pill-green', style: { marginLeft: '6px' } }, 'Submitted ' + fmtDateTime(r.submitted_at)) : r ? h('span', { class: 'pill pill-orange', style: { marginLeft: '6px' } }, 'Draft') : null),
      h('div', { class: 'field' }, h('label', null, 'Units covered today'), h('div', { class: 'unit-list' }, boxes)),
      h('div', { class: 'field' }, h('label', null, 'Summary of the day *'), summary),
      h('div', { class: 'field' }, h('label', null, 'Issues'), issues),
      h('div', { class: 'field' }, h('label', null, 'Materials used'), materials),
      editable ? h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
        h('button', { class: 'btn btn-light', onclick: (e) => send(false, e.currentTarget) }, 'Save draft'),
        h('button', { class: 'btn btn-blue', onclick: (e) => send(true, e.currentTarget) }, r?.submitted_at ? 'Update submitted report' : 'Submit report')) : null);
  }

  load();
}

function isFuture(date, today) { return String(date).slice(0, 10) > today; }
