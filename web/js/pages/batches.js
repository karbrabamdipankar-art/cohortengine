// Batches: create, allot trainers and students, generate and adjust the day-by-day schedule.
import { h, clear, pill, fmtDate, toast, confirmDialog, formDialog, spinner, emptyState } from '../ui.js?v=0.19.0';
import { icon } from '../icons.js?v=0.19.0';
import { mountList } from '../listPage.js?v=0.19.0';
import { api } from '../api.js?v=0.19.0';
import { buildForm } from '../form.js?v=0.19.0';
import { state, can, listOptions, centreCode, centreOptions, projectOptions, courseOptions, trainerOptions, trainerName, courseName } from '../state.js?v=0.19.0';
import { kitsTab, resultsTab, peopleTab } from './batchOutcomes.js?v=0.19.0';
import { assessTab, certTab } from './batchAssess.js?v=0.19.0';
import { feedbackTab } from './batchFeedback.js?v=0.19.0';
import { feesTab } from './feeAccount.js?v=0.19.0';
import { stipendsTab } from './batchStipends.js?v=0.19.0';
import { costsTab } from './expenses.js?v=0.19.0';
import { reportTab } from './batchReport.js?v=0.19.0';

export const MODULE = 'batches';
const STATUS_PILL = { Planned: 'grey', Enrolling: 'blue', Running: 'purple', Completed: 'green', Closed: 'green', Cancelled: 'red' };
const DONE = ['Completed', 'Closed', 'Cancelled'];

function batchSections(r, isNew, locked) {
  const statuses = state.meta.batch_statuses || [];
  return [
    {
      title: 'About batch',
      note: isNew ? 'The batch code (e.g. JRP-2026-SHL-01) is created automatically from the project and centre.' : null,
      fields: [
        { key: 'project_id', label: 'Project', type: 'select', required: true, options: projectOptions, readOnly: locked },
        { key: 'course_id', label: 'Course', type: 'select', required: true, options: courseOptions, readOnly: locked },
        { key: 'centre_id', label: 'Centre', type: 'select', required: true, options: centreOptions, readOnly: locked, help: locked ? 'Fixed once students are enrolled.' : null },
        { key: 'venue', label: 'Venue (room / hall)', placeholder: 'e.g. Exchange conference hall' },
        { key: 'status', label: 'Status', type: 'select', options: () => statuses.map((s) => ({ value: s, label: s })), readOnly: isNew }
      ]
    },
    {
      title: 'Dates & timing',
      note: 'After saving, generate the schedule in the Schedule tab. It counts the course’s training days on the working days below and skips holidays.',
      fields: [
        { key: 'start_date', label: 'Start date', type: 'date', required: true },
        { key: 'end_date', label: 'End date', type: 'date', readOnly: true, help: 'Set by the generated schedule.' },
        { key: 'start_time', label: 'Starts at', type: 'text', placeholder: '10:00' },
        { key: 'end_time', label: 'Ends at', type: 'text', placeholder: '16:00' },
        { key: 'working_days', label: 'Working days', type: 'days' }
      ]
    },
    {
      title: 'Seats & trainers',
      fields: [
        { key: 'capacity', label: 'Seats', type: 'number' },
        { key: 'lead_trainer_id', label: 'Lead trainer', type: 'select', options: trainerOptions },
        { key: 'assistant_trainer_ids', label: 'Assistant trainers', type: 'multi', options: trainerOptions },
        { key: 'notes', label: 'Notes', type: 'textarea' }
      ]
    }
  ];
}

export function mount(view, args) {
  return mountList(view, args, {
    module: MODULE, entity: 'batches', base: '#/batches', title: 'Batches', createLabel: 'New batch',
    panelWidth: 'min(860px, 94vw)',
    emptyText: 'Create a batch for a centre, then add students and generate its schedule.',
    columns: [
      { label: 'Batch', render: (r) => h('div', null, h('div', { class: 'cell-title' }, r.code), h('div', { class: 'cell-sub' }, courseName(r.course_id))) },
      { label: 'Centre', render: (r) => centreCode(r.centre_id) },
      { label: 'Dates', render: (r) => h('span', { class: 'muted' }, [fmtDate(r.start_date), fmtDate(r.end_date)].filter(Boolean).join(' – ')) },
      { label: 'Lead trainer', render: (r) => trainerName(r.lead_trainer_id) || h('span', { class: 'muted' }, 'Not set') },
      { label: 'Seats', render: (r) => r.capacity || '' },
      { label: 'Status', render: (r) => pill(r.status || 'Planned', STATUS_PILL[r.status] || 'grey') }
    ],
    searchText: (r) => [r.code, r.venue, courseName(r.course_id), trainerName(r.lead_trainer_id), centreCode(r.centre_id)].join(' '),
    chips: [
      { key: 'all', label: 'All' },
      { key: 'upcoming', label: 'Upcoming', test: (r) => ['Planned', 'Enrolling'].includes(r.status) },
      { key: 'running', label: 'Running', test: (r) => r.status === 'Running' },
      { key: 'done', label: 'Completed', test: (r) => ['Completed', 'Closed'].includes(r.status) },
      { key: 'cancelled', label: 'Cancelled', test: (r) => r.status === 'Cancelled' }
    ],
    filters: [
      { key: 'centre', label: 'Centre', options: centreOptions, test: (r, v) => r.centre_id === v },
      { key: 'project', label: 'Project', options: projectOptions, test: (r, v) => r.project_id === v }
    ],
    newRecord: () => {
      const p = state.meta.projects.length === 1 ? state.meta.projects[0] : null;
      const course = p && String(p.course_ids || '').split(',').filter(Boolean)[0];
      return {
        project_id: p ? p.id : '', course_id: course || (state.meta.courses.length === 1 ? state.meta.courses[0].id : ''),
        centre_id: state.meta.centres.length === 1 ? state.meta.centres[0].id : '', capacity: p?.batch_size || '20',
        start_time: '10:00', end_time: '16:00', working_days: 'Mon,Tue,Wed,Thu,Fri,Sat', status: 'Planned'
      };
    },
    heading: (r, isNew) => isNew ? { title: 'New batch' } : { title: r.code },
    sections: (r, isNew) => batchSections(r, isNew, false),
    detail: openBatch
  });
}

/* ====================================================================== */
/* Batch slide-over with tabs                                             */
/* ====================================================================== */
function openBatch(record, ctx) {
  let tab = /\/report$/.test(location.hash) ? 'report' : 'overview'; // #/batches/<id>/report opens the Final report (from Reports)
  let data = null;
  let course = null;
  const panel = ctx.open({ title: record.code, subtitle: 'Loading…', width: 'min(1100px, 96vw)', body: h('div', { style: { padding: '30px' } }, spinner()) });
  const editable = () => can(MODULE, 'edit') && data && !['Closed', 'Cancelled'].includes(data.batch.status);

  refresh();

  async function refresh(silent) {
    try {
      data = await api.batchDetail(record.id);
      if (!course) course = await api.get('courses', data.batch.course_id).catch(() => null);
      render();
      if (!silent) ctx.reload();
    } catch (e) { panel.setBody(emptyState('Could not load the batch', e.message)); }
  }

  function render() {
    const b = data.batch;
    const active = data.students.filter((s) => s.status === 'active').length;
    panel.setTitle(b.code, `${courseName(b.course_id)} · ${centreCode(b.centre_id)} · ${[fmtDate(b.start_date), fmtDate(b.end_date)].filter(Boolean).join(' – ')} · ${b.status}`);
    const tabs = [
      ['overview', 'Overview'],
      ['students', `Students (${active}/${b.capacity || '–'})`],
      ['schedule', `Schedule (${data.sessions.length} days)`]
    ];
    if (can('attendance') && data.sessions.length) tabs.push(['register', 'Attendance register']);
    if (data.students.length) {
      if (can('inventory')) tabs.push(['kits', 'Kits']);
      if (can('assessments')) tabs.push(['assess', 'Assessments'], ['certs', 'Certificates'], ['results', 'External results']);
      if (can('feedback')) tabs.push(['feedback', 'Feedback']);
      if (can('fees')) tabs.push(['fees', 'Fees']);
      if (can('stipends')) tabs.push(['stipends', 'Stipends']);
      if (can('expenses')) tabs.push(['costs', 'Costs']);
      tabs.push(['people', 'Follow-ups & support']);
      if (can('reports')) tabs.push(['report', 'Final report']);
    }
    const bar = h('div', { class: 'ptabs' }, tabs.map(([k, l]) => h('button', { class: 'ptab' + (tab === k ? ' active' : ''), onclick: () => { tab = k; render(); } }, l)),
      can('messaging', 'create') && data.students.length ? h('a', { class: 'btn btn-light btn-sm', style: { marginLeft: 'auto', alignSelf: 'center' }, href: '#/messaging/compose/batch/' + encodeURIComponent(b.id) }, 'Message this batch') : null);
    const body = h('div');
    panel.setBody(h('div', null, bar, body));
    panel.setFooter(null);
    if (tab === 'overview') overview(body);
    if (tab === 'students') students(body);
    if (tab === 'schedule') schedule(body);
    if (tab === 'register') register(body);
    if (tab === 'kits') kitsTab(body, b.id);
    if (tab === 'results') resultsTab(body, b.id);
    if (tab === 'assess') assessTab(body, b.id);
    if (tab === 'certs') certTab(body, b.id);
    if (tab === 'feedback') feedbackTab(body, b.id);
    if (tab === 'fees') feesTab(body, b.id);
    if (tab === 'stipends') stipendsTab(body, b.id);
    if (tab === 'costs') costsTab(body, b.id);
    if (tab === 'people') peopleTab(body, b.id);
    if (tab === 'report') reportTab(body, b.id, (t) => { tab = t; render(); });
  }

  /* ---------- Attendance register ---------- */
  async function register(body) {
    body.append(h('div', { style: { padding: '20px' } }, spinner(), ' Loading register…'));
    let reg;
    try { reg = await api.batchRegister(data.batch.id); } catch (e) { clear(body).append(emptyState('Could not load', e.message)); return; }
    const csv = () => {
      const head = ['Student', ...reg.sessions.map((s) => `Day ${s.day_no} (${s.date})`), 'Present', 'Days held', '%', 'Status'];
      const lines = [head, ...reg.students.map((r) => [r.name, ...r.marks, r.present, r.days, r.pct ?? '', r.status === 'dropped' ? 'Dropped out' : 'Active'])];
      return lines.map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    };
    clear(body).append(
      h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' } },
        h('div', { class: 'muted' }, `P present · L late (counts as present) · A absent. Minimum for completion: ${reg.min_pct}%.`),
        h('span', { style: { flex: 1 } }),
        h('a', { class: 'btn btn-light', href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv()), download: `${reg.batch.code}-attendance.csv` }, 'Download CSV')),
      h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'grid register' },
        h('thead', null, h('tr', null, h('th', null, 'Student'),
          reg.sessions.map((s) => h('th', { title: `${s.date} · ${s.status}` }, `D${s.day_no}`)), h('th', null, 'Present'), h('th', null, '%'))),
        h('tbody', null,
          reg.students.map((r) => h('tr', null,
            h('td', null, h('b', null, r.name), r.status === 'dropped' ? h('div', { class: 'cell-sub' }, 'Dropped out') : null),
            r.marks.map((m) => h('td', null, h('span', { class: 'mk ' + (m || 'none') }, m || '·'))),
            h('td', null, `${r.present}/${r.days}`),
            h('td', { class: r.pct !== null && r.pct < reg.min_pct ? 'low' : '' }, r.pct === null ? '—' : r.pct + '%'))),
          h('tr', null, h('td', null, h('b', null, 'Present that day')), reg.sessions.map((s) => h('td', { class: 'muted' }, s.marked ? s.present : '·')), h('td'), h('td')))))));
  }

  /* ---------- Overview ---------- */
  function overview(body) {
    const b = data.batch;
    const active = data.students.filter((s) => s.status === 'active').length;
    const dropped = data.students.filter((s) => s.status === 'dropped').length;
    const tiles = [
      ['Students', `${active} / ${b.capacity || '–'}`, '#2fc6f6', 'students'],
      ['Dropped out', dropped, '#ff5752', 'complaints'],
      ['Training days', data.sessions.length || 'Not generated', '#47c2a0', 'calendar'],
      ['Lead trainer', trainerName(b.lead_trainer_id) || 'Not set', '#8e52ec', 'trainers']
    ];
    body.append(h('div', { class: 'kpis' }, tiles.map(([l, v, c, ic]) => h('div', { class: 'card kpi' },
      h('span', { class: 'kpi-ic', style: { background: c } }, icon(ic, 20)),
      h('div', null, h('div', { class: 'kpi-val', style: { fontSize: '18px' } }, v), h('div', { class: 'kpi-label' }, l))))));
    const locked = data.students.length > 0;
    const form = buildForm(batchSections(b, false, locked), b, { readOnly: !editable() });
    body.append(form.el);
    if (b.drive_folder_id) body.append(h('a', { class: 'btn btn-light', href: `https://drive.google.com/drive/folders/${encodeURIComponent(b.drive_folder_id)}`, target: '_blank', rel: 'noopener' }, icon('folder', 15), 'Batch Drive folder'));
    if (!editable()) return;
    const save = h('button', { class: 'btn btn-blue', onclick: async () => {
      form.showError('');
      if (!form.validate()) return;
      save.disabled = true; save.replaceChildren(spinner(), ' Saving…');
      try {
        await api.save('batches', { ...form.get(), id: b.id });
        toast('Batch saved', 'success');
        await refresh();
      } catch (e) { form.showError(e.message); save.disabled = false; save.textContent = 'Save'; }
    } }, 'Save');
    panel.setFooter(h('div', { style: { display: 'flex', gap: '10px' } }, save, h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close')));
  }

  /* ---------- Students ---------- */
  function students(body) {
    const b = data.batch;
    const list = data.students.slice().sort((x, y) => (x.status === 'active' ? 0 : 1) - (y.status === 'active' ? 0 : 1) || x.name.localeCompare(y.name));
    const visible = list.filter((s) => s.status !== 'removed');
    const canAdd = editable() && !DONE.includes(b.status);
    body.append(h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px' } },
      h('div', { class: 'muted' }, `${visible.filter((s) => s.status === 'active').length} active of ${b.capacity || '–'} seats${visible.some((s) => s.status === 'dropped') ? ` · ${visible.filter((s) => s.status === 'dropped').length} dropped out` : ''}`),
      h('span', { style: { flex: 1 } }),
      canAdd ? h('button', { class: 'btn btn-green', onclick: () => picker(body) }, icon('plus', 15), 'Add students') : null));
    if (!visible.length) {
      body.append(h('div', { class: 'card' }, emptyState('No students yet', canAdd ? 'Use “Add students” to choose registered students of this centre.' : '')));
      return;
    }
    body.append(h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['#', 'Student', 'Exchange reg. no.', 'Qualification', 'Added on', 'Status', ''].map((t) => h('th', null, t)))),
      h('tbody', null, visible.map((s, i) => h('tr', { style: { cursor: 'default' } },
        h('td', { class: 'muted' }, i + 1),
        h('td', null, h('a', { href: '#/students/' + encodeURIComponent(s.student_id), style: { color: 'var(--text)', fontWeight: 600 } }, s.name), h('div', { class: 'cell-sub' }, `${s.phone}${s.gender ? ' · ' + s.gender : ''}`)),
        h('td', null, s.ee_reg_no || h('span', { class: 'muted' }, '—')),
        h('td', { class: 'muted' }, s.qualification),
        h('td', { class: 'muted' }, fmtDate(s.enrolled_on)),
        h('td', null, s.status === 'active' ? pill('Active', 'blue') : pill(`Dropped out${s.left_on ? ' ' + fmtDate(s.left_on) : ''}`, 'red'), s.status === 'dropped' ? h('div', { class: 'cell-sub' }, s.reason) : null),
        h('td', { style: { whiteSpace: 'nowrap', textAlign: 'right' } }, s.status === 'active' && editable() ? [
          h('button', { class: 'btn btn-light btn-sm', onclick: () => dropout(s) }, 'Drop out'),
          ' ',
          h('button', { class: 'btn btn-text btn-sm', title: 'Remove (only before attendance is taken)', onclick: () => remove(s) }, 'Remove')
        ] : null))))))));
  }

  async function picker(body) {
    const b = data.batch;
    clear(body).append(h('div', { style: { padding: '20px' } }, spinner(), ' Loading registered students…'));
    let all = [];
    try { all = await api.list('students'); } catch (e) { toast(e.message, 'error'); render(); return; }
    const inBatch = new Set(data.students.filter((s) => s.status === 'active').map((s) => s.student_id));
    const candidates = all.filter((s) => !inBatch.has(s.id) && ['Registered', ''].includes(s.status || '') &&
      (!s.centre_id || s.centre_id === b.centre_id) && (!s.project_id || s.project_id === b.project_id));
    const chosen = new Set();
    const search = h('input', { type: 'search', class: 'input', placeholder: 'Search name, phone or registration no.', oninput: draw });
    const count = h('b');
    const tbody = h('tbody');
    const free = Math.max(0, (Number(b.capacity) || 0) - data.students.filter((s) => s.status === 'active').length);
    function draw() {
      const q = search.value.toLowerCase();
      clear(tbody);
      candidates.filter((s) => !q || [s.name, s.phone, s.ee_reg_no].join(' ').toLowerCase().includes(q)).forEach((s) => {
        const cb = h('input', { type: 'checkbox', checked: chosen.has(s.id), onchange: (e) => { e.target.checked ? chosen.add(s.id) : chosen.delete(s.id); count.textContent = chosen.size; } });
        tbody.append(h('tr', { onclick: (e) => { if (e.target !== cb) cb.click(); } }, h('td', null, cb), h('td', null, h('b', null, s.name), h('div', { class: 'cell-sub' }, s.id)), h('td', null, s.phone), h('td', null, s.ee_reg_no || '—'), h('td', { class: 'muted' }, s.qualification || '')));
      });
      if (!tbody.children.length) tbody.append(h('tr', null, h('td', { colspan: 5 }, emptyState(candidates.length ? 'Nothing matches' : 'No registered students available', 'Students must be registered for this centre and project and not already in a batch. Import the referral list from the Students page.'))));
    }
    count.textContent = '0';
    draw();
    clear(body).append(
      h('div', { class: 'form-note' }, `Showing registered students of ${centreCode(b.centre_id)} not yet in a batch. ${free} seat(s) free.`),
      h('div', { style: { marginBottom: '10px' } }, search),
      h('div', { class: 'card' }, h('div', { class: 'table-wrap', style: { maxHeight: '55vh', overflowY: 'auto' } }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Student'), h('th', null, 'Phone'), h('th', null, 'Reg. no.'), h('th', null, 'Qualification'))), tbody))));
    const add = h('button', { class: 'btn btn-green', onclick: () => enroll(false) }, 'Add ', count, ' selected');
    panel.setFooter(h('div', { style: { display: 'flex', gap: '10px' } }, add, h('button', { class: 'btn btn-text', onclick: () => render() }, 'Back')));

    async function enroll(force) {
      if (!chosen.size) { toast('Tick at least one student.', 'error'); return; }
      add.disabled = true;
      try {
        data = await api.batchEnroll(b.id, [...chosen], force);
        toast(`${chosen.size} student(s) added`, 'success');
        ctx.reload();
        render();
      } catch (e) {
        add.disabled = false;
        if (e.code === 'capacity') {
          const ok = await confirmDialog({ title: 'Batch will be over capacity', text: e.message + ' Add them anyway?', okLabel: 'Add anyway' });
          if (ok) enroll(true);
        } else toast(e.message, 'error');
      }
    }
  }

  async function dropout(s) {
    const v = await formDialog({
      title: `Drop out: ${s.name}`, text: 'The student stays on the batch record (needed for the Final Report) and is marked as dropped out.', okLabel: 'Mark as dropped out', danger: true,
      fields: [
        { key: 'reason', label: 'Reason', type: 'select', required: true, options: listOptions('dropout_reason') },
        { key: 'date', label: 'Last day / date left', type: 'date', value: new Date().toISOString().slice(0, 10) }
      ]
    });
    if (!v) return;
    try { data = await api.batchUnenroll({ batch_id: data.batch.id, student_id: s.student_id, mode: 'dropout', reason: v.reason, date: v.date }); toast('Marked as dropped out', 'success'); ctx.reload(); render(); }
    catch (e) { toast(e.message, 'error'); }
  }

  async function remove(s) {
    const ok = await confirmDialog({ title: `Remove ${s.name} from this batch?`, text: 'Use this only for mistakes before training starts. The student goes back to “Registered”.', okLabel: 'Remove' });
    if (!ok) return;
    try { data = await api.batchUnenroll({ batch_id: data.batch.id, student_id: s.student_id, mode: 'remove' }); toast('Removed', 'success'); ctx.reload(); render(); }
    catch (e) { toast(e.message, 'error'); }
  }

  /* ---------- Schedule ---------- */
  function schedule(body) {
    const b = data.batch;
    const units = (() => { try { return JSON.parse(course?.units || '[]'); } catch (_) { return []; } })();
    const unitTitle = (n) => units.find((u) => String(u.seq) === String(n))?.title || `Unit ${n}`;
    const canEdit = editable() && !DONE.includes(b.status);
    if (!data.sessions.length) {
      body.append(h('div', { class: 'card' }, emptyState('No schedule yet',
        `Generates ${course?.duration_days || 'the course’s'} training days from ${fmtDate(b.start_date)} on ${b.working_days || 'Mon–Sat'}, skipping holidays (Settings → Holidays), and spreads the ${units.length} units across them.`,
        canEdit ? h('button', { class: 'btn btn-green', style: { marginTop: '10px' }, onclick: generate }, 'Generate schedule') : null)));
      return;
    }
    body.append(h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px' } },
      h('div', { class: 'muted' }, `${data.sessions.length} training days · ${fmtDate(data.sessions[0].date)} – ${fmtDate(data.sessions[data.sessions.length - 1].date)}`),
      h('span', { style: { flex: 1 } }),
      canEdit ? h('button', { class: 'btn btn-light', disabled: data.hasAttendance, title: data.hasAttendance ? 'Attendance already taken' : '', onclick: async () => {
        if (await confirmDialog({ title: 'Regenerate the schedule?', text: 'All training days are rebuilt from the start date. Manual changes to days will be lost.', okLabel: 'Regenerate' })) generate();
      } }, 'Regenerate') : null));
    const wd = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
    body.append(h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Day', 'Date', 'Units planned', 'Trainer', 'Status', ''].map((t) => h('th', null, t)))),
      h('tbody', null, data.sessions.map((s) => h('tr', { style: { cursor: 'default' } },
        h('td', null, h('b', null, s.day_no)),
        h('td', null, `${wd(s.date)}, ${fmtDate(s.date)}`, s.start_time ? h('div', { class: 'cell-sub' }, `${s.start_time}–${s.end_time}`) : null),
        h('td', null, String(s.planned_units || '').split(',').filter(Boolean).map((n) => h('div', null, h('span', { class: 'muted' }, n + '. '), unitTitle(n)))),
        h('td', null, trainerName(s.trainer_id) || h('span', { class: 'muted' }, '—')),
        h('td', null, pill(s.status || 'Scheduled', s.status === 'Held' ? 'green' : s.status === 'Cancelled' ? 'red' : 'grey'), s.notes ? h('div', { class: 'cell-sub' }, s.notes) : null),
        h('td', { style: { textAlign: 'right' } }, canEdit ? h('button', { class: 'btn btn-text btn-sm', onclick: () => editDay(s, units) }, 'Edit') : null))))))));
  }

  async function generate() {
    try {
      data = await api.batchGenerate(data.batch.id);
      toast(`${data.sessions.length} training days generated${data.skipped?.length ? `; skipped ${data.skipped.join(', ')}` : ''}`, 'success');
      ctx.reload();
      tab = 'schedule';
      render();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function editDay(s, units) {
    const v = await formDialog({
      title: `Day ${s.day_no}`,
      fields: [
        { key: 'date', label: 'Date', type: 'date', value: s.date, required: true },
        { key: 'planned_units', label: 'Units planned (numbers, comma-separated)', value: s.planned_units, help: units.map((u) => `${u.seq}. ${u.title}`).join(' · ') },
        { key: 'trainer_id', label: 'Trainer', type: 'select', options: trainerOptions(), value: s.trainer_id },
        { key: 'status', label: 'Status', type: 'select', options: ['Scheduled', 'Held', 'Cancelled'].map((x) => ({ value: x, label: x })), value: s.status || 'Scheduled' },
        { key: 'notes', label: 'Notes', type: 'textarea', value: s.notes }
      ]
    });
    if (!v) return;
    try { await api.sessionUpdate({ session_id: s.id, ...v }); toast('Day updated', 'success'); refresh(true); }
    catch (e) { toast(e.message, 'error'); }
  }
}
