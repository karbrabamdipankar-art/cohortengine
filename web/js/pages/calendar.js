// Calendar: sessions, assessments, holidays, follow-ups, tasks, drives, placement checks and appointments in one view,
// with clash warnings; appointments list; booking pages (public "open slots" links).
import { h, clear, pill, fmtDate, toast, spinner, emptyState, openPanel, isTrue } from '../ui.js?v=0.15.0';
import { icon } from '../icons.js?v=0.15.0';
import { api, siteUrl } from '../api.js?v=0.15.0';
import { state, can, me, centreOptions, centreCode } from '../state.js?v=0.15.0';
import { setTopTabs } from '../shell.js?v=0.15.0';
import { buildForm } from '../form.js?v=0.15.0';
import { userDirectory } from '../workspace.js?v=0.15.0';

export const MODULE = 'calendar';
const TYPES = {
  session: ['Training', '#2fc6f6'], assessment: ['Assessments', '#8e52ec'], holiday: ['Holidays', '#ff5752'], appointment: ['Appointments', '#29ad49'],
  task: ['Tasks', '#ffa900'], followup: ['Follow-ups', '#3e8ef7'], drive: ['Placement drives', '#a8281f'], placement: ['Placement checks', '#828b95']
};
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const iso = (d) => d.toISOString().slice(0, 10);
const D = (s) => new Date(s + 'T00:00:00Z');
const add = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const monday = (s) => add(s, -((D(s).getUTCDay() + 6) % 7));

export function mount(view, args) {
  const body = h('div');
  view.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Calendar')), body);
  function route(a) {
    const mode = ['appointments', 'booking'].includes(a[0]) ? a[0] : 'calendar';
    setTopTabs([['calendar', 'Calendar'], ['appointments', 'Appointments'], ['booking', 'Booking pages']].map(([k, l]) => ({ label: l, href: '#/calendar/' + k, active: k === mode })));
    clear(body);
    if (mode === 'calendar') calendar(body);
    if (mode === 'appointments') appointments(body, a[1]);
    if (mode === 'booking') bookingPages(body);
  }
  route(args);
  return { update: route };
}

/* ====================================================================== */
/* Calendar                                                               */
/* ====================================================================== */
const calState = { view: 'month', date: null, centre: '', batch: '', trainer: '', off: new Set() };

async function calendar(body) {
  const st = calState;
  st.date = st.date || today();
  const batches = can('batches') ? await api.list('batches').catch(() => []) : [];
  const head = h('div', { class: 'cal-head card card-pad' });
  const banner = h('div');
  const grid = h('div');
  body.append(head, banner, grid);

  function range() {
    if (st.view === 'month') { const first = st.date.slice(0, 8) + '01'; const start = monday(first); return [start, add(start, 41)]; }
    if (st.view === 'week') { const s = monday(st.date); return [s, add(s, 6)]; }
    if (st.view === 'day') return [st.date, st.date];
    return [st.date, add(st.date, 29)];
  }
  function title() {
    const d = D(st.date);
    if (st.view === 'month') return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    if (st.view === 'week') { const [a, b] = range(); return `${fmtDate(a)} – ${fmtDate(b)}`; }
    if (st.view === 'day') return `${DOW[(d.getUTCDay() + 6) % 7]}, ${fmtDate(st.date)}`;
    return `From ${fmtDate(st.date)} (30 days)`;
  }
  function move(n) {
    if (st.view === 'month') { const d = D(st.date.slice(0, 8) + '01'); d.setUTCMonth(d.getUTCMonth() + n); st.date = iso(d); }
    else st.date = add(st.date, n * (st.view === 'week' ? 7 : st.view === 'day' ? 1 : 30));
    load();
  }
  const sel = (opts, val, on) => { const s = h('select', { class: 'input', style: { width: 'auto', maxWidth: '220px' }, onchange: (e) => { on(e.target.value); load(); } }, opts.map(([v, l]) => h('option', { value: v }, l))); s.value = val; return s; };
  function drawHead() {
    clear(head).append(
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        h('button', { class: 'btn btn-light btn-sm', onclick: () => move(-1), title: 'Previous' }, '‹'),
        h('button', { class: 'btn btn-light btn-sm', onclick: () => { st.date = today(); load(); } }, 'Today'),
        h('button', { class: 'btn btn-light btn-sm', onclick: () => move(1), title: 'Next' }, '›'),
        h('b', { style: { fontSize: '17px', margin: '0 8px' } }, title()),
        h('span', { style: { flex: 1 } }),
        h('div', { class: 'seg' }, [['month', 'Month'], ['week', 'Week'], ['day', 'Day'], ['agenda', 'Agenda']].map(([k, l]) =>
          h('button', { class: 'btn btn-sm ' + (st.view === k ? 'btn-blue' : 'btn-light'), onclick: () => { st.view = k; load(); } }, l)))),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '10px' } },
        state.meta.centres.length > 1 ? sel([['', 'All centres'], ...centreOptions().map((o) => [o.value, o.label])], st.centre, (v) => { st.centre = v; }) : null,
        batches.length ? sel([['', 'All batches'], ...batches.filter((b) => b.status !== 'Cancelled' && (!st.centre || b.centre_id === st.centre)).map((b) => [b.id, b.code])], st.batch, (v) => { st.batch = v; }) : null,
        sel([['', 'All trainers'], ...(state.meta.trainers || []).filter((t) => t.active !== false).map((t) => [t.id, t.name])], st.trainer, (v) => { st.trainer = v; }),
        h('div', { class: 'cal-legend' }, Object.entries(TYPES).map(([k, [l, c]]) => h('label', { class: 'cal-key' + (st.off.has(k) ? ' off' : '') },
          h('input', { type: 'checkbox', checked: !st.off.has(k), onchange: (e) => { e.target.checked ? st.off.delete(k) : st.off.add(k); load(); } }),
          h('span', { class: 'cal-dot', style: { background: c } }), l)))));
  }
  async function load() {
    drawHead();
    clear(grid).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    const [from, to] = range();
    let r;
    try { r = await api.calEvents({ from, to, centre_id: st.centre, batch_id: st.batch, trainer_id: st.trainer, types: Object.keys(TYPES).filter((k) => !st.off.has(k)) }); }
    catch (e) { clear(grid).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
    clear(banner);
    // One line per problem (same batches + same issue), with its date range.
    const groups = [];
    r.clashes.forEach((c) => { const k = c.kind + '|' + c.batches + '|' + c.text; let g = groups.find((x) => x.k === k); if (!g) groups.push(g = { k, c, dates: [] }); g.dates.push(c.date); });
    if (groups.length) banner.append(h('div', { class: 'card card-pad cal-clash' }, h('b', null, `⚠ ${groups.length} scheduling problem(s) in this period`),
      h('ul', null, groups.slice(0, 12).map((g) => h('li', null, h('b', null, g.c.batches), ': ', g.c.text, h('span', { class: 'muted' }, ' · ' + (g.dates.length > 1 ? `${fmtDate(g.dates[0])} – ${fmtDate(g.dates[g.dates.length - 1])} (${g.dates.length} days)` : fmtDate(g.dates[0])))))),
      groups.length > 12 ? h('div', { class: 'muted' }, `…and ${groups.length - 12} more`) : null));
    const byDate = {};
    r.events.forEach((e) => { (byDate[e.date] = byDate[e.date] || []).push(e); });
    clear(grid);
    if (st.view === 'month') grid.append(month(byDate, from));
    else if (st.view === 'week') grid.append(week(byDate, from));
    else grid.append(agenda(byDate, from, to));
  }
  const chip = (e, long) => h('a', { class: 'cal-ev' + (e.mine ? ' mine' : ''), href: e.link || null, title: [e.start && `${e.start}${e.end ? '–' + e.end : ''}`, e.title, e.sub].filter(Boolean).join(' · '), style: { borderLeftColor: TYPES[e.type]?.[1] } },
    e.start ? h('span', { class: 'cal-t' }, e.start) : null, h('span', { class: 'cal-ti' }, e.title), long && e.sub ? h('span', { class: 'cal-sub' }, ' · ' + e.sub) : null);
  function month(byDate, from) {
    const m = st.date.slice(0, 7), t = today();
    return h('div', { class: 'card cal-month' }, h('div', { class: 'cal-row cal-dow' }, DOW.map((d) => h('div', null, d))),
      ...Array.from({ length: 6 }, (_, w) => h('div', { class: 'cal-row' }, Array.from({ length: 7 }, (__, i) => {
        const d = add(from, w * 7 + i), ev = byDate[d] || [];
        return h('div', { class: 'cal-cell' + (d.slice(0, 7) !== m ? ' other' : '') + (d === t ? ' today' : '') + (ev.some((e) => e.type === 'holiday') ? ' holiday' : '') },
          h('button', { class: 'cal-num', onclick: () => { st.date = d; st.view = 'day'; load(); } }, String(Number(d.slice(8)))),
          ev.slice(0, 4).map((e) => chip(e)), ev.length > 4 ? h('button', { class: 'cal-more', onclick: () => { st.date = d; st.view = 'day'; load(); } }, `+${ev.length - 4} more`) : null);
      }))));
  }
  function week(byDate, from) {
    const t = today();
    return h('div', { class: 'cal-week' }, Array.from({ length: 7 }, (_, i) => {
      const d = add(from, i), ev = byDate[d] || [];
      return h('div', { class: 'card cal-wday' + (d === t ? ' today' : '') }, h('div', { class: 'cal-wh' }, h('b', null, DOW[i]), ' ', fmtDate(d)),
        ev.length ? ev.map((e) => chip(e, true)) : h('div', { class: 'muted', style: { fontSize: '12px' } }, '—'));
    }));
  }
  function agenda(byDate, from, to) {
    const days = Object.keys(byDate).filter((d) => d >= from && d <= to).sort();
    return h('div', { class: 'card' }, days.length ? days.map((d) => h('div', { class: 'cal-ag' }, h('div', { class: 'cal-agd' }, h('b', null, DOW[(D(d).getUTCDay() + 6) % 7]), ' ', fmtDate(d)),
      h('div', null, byDate[d].map((e) => h('div', { class: 'cal-agi' }, h('span', { class: 'cal-dot', style: { background: TYPES[e.type]?.[1] } }),
        h('span', { class: 'cal-agt' }, e.start ? `${e.start}${e.end ? '–' + e.end : ''}` : 'All day'),
        e.link ? h('a', { href: e.link }, e.title) : h('span', null, e.title), e.sub ? h('span', { class: 'muted' }, ' · ' + e.sub) : null,
        e.type === 'session' && e.status === 'Held' ? h('span', null, ' ', pill('Held', 'green')) : null)))))
      : emptyState('Nothing scheduled', 'Nothing in this period with the current filters.'));
  }
  load();
}

/* ====================================================================== */
/* Appointments                                                           */
/* ====================================================================== */
async function appointments(body, openId) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let rows;
  try { rows = await api.apptList({}); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  const editable = can(MODULE, 'edit');
  const statusPill = { Booked: 'blue', Done: 'green', 'No-show': 'red', Cancelled: 'grey' };
  const t = today();
  clear(body).append(h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
    h('thead', null, h('tr', null, ['When', 'Name', 'Phone', 'Purpose', 'Booking page', 'Status', 'Notes'].map((x) => h('th', null, x)))),
    h('tbody', null, rows.map((a) => {
      const s = h('select', { class: 'input', disabled: !editable, onchange: async () => { try { await api.save('appointments', { id: a.id, status: s.value }); toast('Saved', 'success'); } catch (e) { toast(e.message, 'error'); } } },
        (state.meta.appointment_statuses || ['Booked', 'Done', 'No-show', 'Cancelled']).map((x) => h('option', { value: x }, x)));
      s.value = a.status;
      return h('tr', { class: a.id === openId ? 'hl' : '' },
        h('td', { style: { whiteSpace: 'nowrap' } }, h('b', null, fmtDate(a.date)), ' ', a.start_time, a.date < t && a.status === 'Booked' ? h('div', { class: 'cell-sub due-over' }, 'Update the status') : null),
        h('td', null, a.enquiry_id ? h('a', { href: '#/enquiries/list/' + a.enquiry_id }, a.name) : a.student_id ? h('a', { href: '#/students/' + a.student_id }, a.name) : a.name),
        h('td', null, h('a', { href: 'tel:' + a.phone }, a.phone)), h('td', { class: 'muted' }, a.purpose), h('td', null, a.schedule_name, h('div', { class: 'cell-sub' }, centreCode(a.centre_id))),
        h('td', null, editable ? s : pill(a.status, statusPill[a.status])),
        h('td', null, editable ? h('input', { class: 'input', value: a.notes || '', onchange: async (e) => { try { await api.save('appointments', { id: a.id, notes: e.target.value }); } catch (err) { toast(err.message, 'error'); } } }) : a.notes));
    })))) : emptyState('No appointments', 'Create a booking page and share its link; bookings appear here and on the calendar.')));
}

/* ====================================================================== */
/* Booking pages                                                          */
/* ====================================================================== */
async function bookingPages(body) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let rows, users;
  try { [rows, users] = await Promise.all([api.list('schedules'), userDirectory()]); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  const link = (s) => siteUrl() + 'book.html?c=' + s.code;
  const userName = (id) => users.find((u) => String(u.id) === String(id))?.name || '';
  function edit(s) {
    const editable = can(MODULE, s ? 'edit' : 'create');
    const form = buildForm([{ title: 'Booking page', note: 'People open the link, see the free times and book one. Each booking appears on the calendar, creates (or links) an enquiry, and gives the person below a task.', fields: [
      { key: 'name', label: 'Title shown to visitors', required: true, placeholder: 'e.g. Career counselling at Shillong' },
      { key: 'user_id', label: 'Appointments are with', type: 'select', required: true, options: () => users.filter((u) => u.role !== 'viewer').map((u) => ({ value: u.id, label: u.name })) },
      { key: 'centre_id', label: 'Centre', type: 'select', required: true, options: centreOptions },
      { key: 'location', label: 'Where (shown to visitors)' },
      { key: 'days', label: 'Days', type: 'days' },
      { key: 'start_time', label: 'From', type: 'time', required: true }, { key: 'end_time', label: 'To', type: 'time', required: true },
      { key: 'slot_minutes', label: 'Minutes per appointment', type: 'number' }, { key: 'days_ahead', label: 'Can book up to … days ahead', type: 'number' },
      { key: 'note', label: 'Note for visitors', type: 'textarea', placeholder: 'e.g. Bring your Employment Exchange card.' }] }],
      s || { user_id: me().id, centre_id: state.meta.centres.length === 1 ? state.meta.centres[0].id : '', days: 'Mon,Tue,Wed,Thu,Fri', start_time: '10:00', end_time: '13:00', slot_minutes: 30, days_ahead: 14 }, { readOnly: !editable });
    const panel = openPanel({ title: s ? s.name : 'New booking page', width: 'min(820px, 96vw)', body: form.el });
    panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', width: '100%' } },
      editable ? h('button', { class: 'btn btn-blue', onclick: async () => {
        form.showError(''); if (!form.validate()) return;
        try { await api.save('schedules', s ? { ...form.get(), id: s.id } : form.get()); toast('Saved', 'success'); panel.close(true); clear(body); bookingPages(body); } catch (e) { form.showError(e.message); }
      } }, 'Save') : null,
      h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close')));
  }
  clear(body).append(
    h('div', { style: { display: 'flex', marginBottom: '12px' } }, h('span', { style: { flex: 1 } }), can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => edit(null) }, icon('plus', 16), 'New booking page') : null),
    h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Booking page', 'With', 'When', 'Public link', 'Status'].map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((s) => {
        const on = isTrue(s.active) || s.active === true;
        return h('tr', { onclick: () => edit(s) },
          h('td', null, h('b', null, s.name), h('div', { class: 'cell-sub' }, centreCode(s.centre_id) + (s.location ? ' · ' + s.location : ''))),
          h('td', null, userName(s.user_id)), h('td', null, `${s.days} · ${s.start_time}–${s.end_time} · ${s.slot_minutes} min`),
          h('td', { onclick: (e) => e.stopPropagation() }, on ? h('div', { style: { display: 'flex', gap: '6px' } },
            h('button', { class: 'btn btn-light btn-sm', onclick: async () => { try { await navigator.clipboard.writeText(link(s)); toast('Link copied', 'success'); } catch (e) { toast(link(s), 'info'); } } }, 'Copy link'),
            h('a', { class: 'btn btn-text btn-sm', href: link(s), target: '_blank', rel: 'noopener' }, 'Open')) : h('span', { class: 'muted' }, 'Off')),
          h('td', { onclick: (e) => e.stopPropagation() }, can(MODULE, 'edit') ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => {
            try { await api.setActive('schedules', s.id, !on); clear(body); bookingPages(body); } catch (e) { toast(e.message, 'error'); }
          } }, on ? 'Turn off' : 'Turn on') : pill(on ? 'On' : 'Off', on ? 'green' : 'grey')));
      })))) : emptyState('No booking pages', 'Create one to let people book counselling appointments from a link, like “open slots”.')));
}
