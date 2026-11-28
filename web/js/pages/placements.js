// Placements: placement records, drives (with candidates), employers, 3/6/12-month follow-ups, outcomes.
import { h, clear, pill, fmtDate, fmtMoney, toast, confirmDialog, formDialog, spinner, emptyState, openPanel, isTrue } from '../ui.js?v=0.20.0';
import { icon } from '../icons.js?v=0.20.0';
import { api, saveBase64 } from '../api.js?v=0.20.0';
import { state, can, centreCode, centreOptions } from '../state.js?v=0.20.0';
import { setTopTabs } from '../shell.js?v=0.20.0';
import { buildForm } from '../form.js?v=0.20.0';

export const MODULE = 'placements';
const STATUS_PILL = { Offered: 'orange', Joined: 'green', Left: 'grey' };
const STAGE_PILL = { Shortlisted: 'blue', Interviewed: 'orange', Selected: 'green', Joined: 'green', Rejected: 'grey', 'Did not attend': 'grey' };
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const opt = (list) => list.map((x) => ({ value: x, label: x }));

export function mount(view, args) {
  const body = h('div');
  const ctx = { students: null, employers: null, batches: null };
  view.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Placements')), body);
  function route(a) {
    const mode = ['list', 'drives', 'employers', 'due', 'outcomes'].includes(a[0]) ? a[0] : 'list';
    setTopTabs([['list', 'Placements'], ['drives', 'Drives'], ['employers', 'Employers'], ['due', 'Follow-ups due'], ['outcomes', 'Outcomes']]
      .map(([k, l]) => ({ label: l, href: '#/placements/' + k, active: k === mode })));
    clear(body).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    loadCtx(ctx).then(() => {
      clear(body);
      if (mode === 'list') listTab(body, ctx, a[1]);
      if (mode === 'drives') drivesTab(body, ctx, a[1]);
      if (mode === 'employers') employersTab(body, ctx);
      if (mode === 'due') dueTab(body, ctx);
      if (mode === 'outcomes') outcomesTab(body);
    }).catch((e) => clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))));
  }
  route(args);
  return { update: route };
}

async function loadCtx(ctx, force) {
  if (ctx.students && !force) return;
  [ctx.students, ctx.employers, ctx.batches] = await Promise.all([api.list('students'), api.list('employers'), can('batches') ? api.list('batches') : []]);
}
const studentOptions = (ctx) => ctx.students.slice().sort((a, b) => a.name.localeCompare(b.name)).map((s) => ({ value: s.id, label: `${s.name} · ${s.phone || s.id}` }));
const employerOptions = (ctx) => ctx.employers.filter((e) => isTrue(e.active) || e.active === true).sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ value: e.id, label: e.name }));
const studentName = (ctx, id) => ctx.students.find((s) => s.id === id)?.name || id;
const batchCode = (ctx, id) => ctx.batches.find((b) => b.id === id)?.code || '';

function readFile(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 5 * 1024 * 1024) { reject(new Error('The file is larger than 5 MB.')); return; }
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('Could not read the file.'));
    r.readAsDataURL(file);
  });
}
function uploadButton(label, onFile) {
  const input = h('input', { type: 'file', accept: 'application/pdf,image/jpeg,image/png', style: { display: 'none' }, onchange: async () => {
    const f = input.files[0]; if (!f) return;
    try { await onFile(f, await readFile(f)); } catch (e) { toast(e.message, 'error'); } finally { input.value = ''; }
  } });
  return h('span', null, input, h('button', { type: 'button', class: 'btn btn-light btn-sm', onclick: () => input.click() }, label));
}

/* ====================================================================== */
/* Placement records                                                      */
/* ====================================================================== */
async function listTab(body, ctx, openId) {
  let rows = await api.list('placements');
  let q = '', filter = 'all';
  const box = h('div');
  const search = h('input', { type: 'search', placeholder: 'Search name, employer, role', oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } });
  body.append(h('div', { style: { display: 'flex', gap: '10px', marginBottom: '12px', flexWrap: 'wrap', alignItems: 'center' } },
    h('label', { class: 'search' }, icon('search', 16), search),
    h('div', { class: 'chips' }, [['all', 'All'], ['Joined', 'Working'], ['Offered', 'Offered'], ['Left', 'Left'], ['Self-employed', 'Self-employed']].map(([k, l]) =>
      h('button', { class: 'chip' + (filter === k ? ' active' : ''), onclick: (e) => { filter = k; e.target.parentNode.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === e.target)); draw(); } }, l))),
    h('span', { style: { flex: 1 } }),
    can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => openPlacement(ctx, null, {}, reload) }, icon('plus', 16), 'Record placement') : null), box);
  async function reload() { rows = await api.list('placements'); draw(); }
  function draw() {
    const list = rows.filter((r) => (filter === 'all' || r.status === filter || r.type === filter) && (!q || [studentName(ctx, r.student_id), r.employer_name, r.role].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => String(b.joining_date || b.created_at).localeCompare(String(a.joining_date || a.created_at)));
    clear(box).append(h('div', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Student', 'Batch', 'Employer / business', 'Role', 'Monthly income', 'Joined', 'Status'].map((t) => h('th', null, t)))),
      h('tbody', null, list.map((r) => h('tr', { onclick: () => openPlacement(ctx, r.id, null, reload) },
        h('td', null, h('b', null, studentName(ctx, r.student_id)), h('div', { class: 'cell-sub' }, centreCode(r.centre_id))),
        h('td', null, batchCode(ctx, r.batch_id)),
        h('td', null, r.type === 'Self-employed' ? h('span', null, pill('Self-employed', 'blue'), ' ', r.employer_name || '') : r.employer_name),
        h('td', null, r.role), h('td', null, r.salary_monthly ? fmtMoney(r.salary_monthly) : ''), h('td', null, fmtDate(r.joining_date)),
        h('td', null, pill(r.status, STATUS_PILL[r.status] || 'grey')))))))
      : emptyState(rows.length ? 'Nothing matches' : 'No placements yet', 'Record each job offer, joining or self-employment here. Follow-ups at 3, 6 and 12 months are scheduled automatically.')));
  }
  draw();
  if (openId) openPlacement(ctx, openId, null, reload);
}

/** id = existing placement, or null with prefill values. */
async function openPlacement(ctx, id, prefill, onDone) {
  let d = id ? await api.plcDetail(id).catch((e) => { toast(e.message, 'error'); return null; }) : null;
  if (id && !d) return;
  const editable = can(MODULE, id ? 'edit' : 'create');
  const values = d ? d.placement : { type: 'Wage employment', joining_date: istToday(), ...prefill };
  const form = buildForm([
    { title: 'Placement', fields: [
      { key: 'student_id', label: 'Student', type: 'select', required: true, readOnly: !!d, options: () => studentOptions(ctx) },
      { key: 'type', label: 'Type', type: 'select', required: true, options: opt(state.meta.placement_types || ['Wage employment', 'Self-employed', 'Apprenticeship']) },
      { key: 'employer_id', label: 'Employer', type: 'select', options: () => employerOptions(ctx), help: 'Not in the list? Add it on the Employers tab, or type the name below.' },
      { key: 'employer_name', label: 'Employer / business name (if not in the list)' },
      { key: 'role', label: 'Job role / business', required: true },
      { key: 'salary_monthly', label: 'Monthly salary / income (₹)', type: 'number' },
      { key: 'joining_date', label: 'Joining / start date', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', options: opt(state.meta.placement_statuses || ['Offered', 'Joined', 'Left']), help: 'Offered = not joined yet.' },
      { key: 'notes', label: 'Notes', type: 'textarea' }] }
  ], values, { readOnly: !editable });
  const fuBox = h('div');
  const panel = openPanel({ title: d ? `${d.student.name} · ${d.placement.employer_name || d.placement.role}` : 'Record a placement', subtitle: d ? `${d.placement.type}${d.batch ? ' · ' + d.batch.code : ''}` : '', width: 'min(860px, 96vw)', body: h('div', null, form.el, fuBox) });
  function drawFollowups() {
    clear(fuBox);
    if (!d) return;
    const p = d.placement;
    fuBox.append(h('div', { class: 'form-section' }, h('div', { class: 'form-section-title' }, 'Offer letter & follow-ups'),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap' } },
        p.offer_file_id ? h('button', { class: 'btn btn-light btn-sm', onclick: async () => { try { saveBase64(await api.plcFile('placement', p.id)); } catch (e) { toast(e.message, 'error'); } } }, 'Download offer letter') : h('span', { class: 'muted' }, 'No offer letter uploaded.'),
        editable ? uploadButton(p.offer_file_id ? 'Replace offer letter' : 'Upload offer letter (PDF / photo)', async (f, data) => { d = await api.plcUpload({ owner: 'placement', id: p.id, name: f.name, mime: f.type, data }); toast('Uploaded', 'success'); drawFollowups(); }) : null),
      d.followups.length ? h('table', { class: 'grid' }, h('thead', null, h('tr', null, ['Check', 'Due', 'Result', 'Income', 'Proof', ''].map((t) => h('th', null, t)))),
        h('tbody', null, d.followups.map((f) => h('tr', null,
          h('td', null, h('b', null, `${f.due_month} months`)), h('td', { class: !f.checked_on && f.due_date < istToday() ? 'due-over' : '' }, fmtDate(f.due_date)),
          h('td', null, f.checked_on ? h('span', null, pill(f.still_employed === 'yes' ? 'Still working' : 'Left', f.still_employed === 'yes' ? 'green' : 'grey'), h('div', { class: 'cell-sub' }, `Checked ${fmtDate(f.checked_on)}${f.notes ? ' · ' + f.notes : ''}`)) : h('span', { class: 'muted' }, 'Not checked')),
          h('td', null, f.salary ? fmtMoney(f.salary) : ''),
          h('td', null, f.proof_file_id ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => { try { saveBase64(await api.plcFile('followup', f.id)); } catch (e) { toast(e.message, 'error'); } } }, 'Download')
            : editable ? uploadButton('Upload slip', async (file, data) => { d = await api.plcUpload({ owner: 'followup', id: f.id, name: file.name, mime: file.type, data }); toast('Uploaded', 'success'); drawFollowups(); }) : ''),
          h('td', null, editable ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => { const r = await recordFollowup(f); if (r) { d = r; drawFollowups(); onDone && onDone(); } } }, f.checked_on ? 'Edit' : 'Record') : null)))))
        : h('div', { class: 'muted' }, 'Follow-ups are scheduled once a joining date is entered.')));
  }
  drawFollowups();
  const save = editable ? h('button', { class: 'btn btn-blue', onclick: async () => {
    form.showError('');
    if (!form.validate()) return;
    save.disabled = true;
    try {
      const v = form.get();
      const saved = await api.save('placements', d ? { ...v, id: d.placement.id } : { ...v, student_id: v.student_id || values.student_id, drive_id: values.drive_id || '' });
      toast('Saved', 'success');
      d = await api.plcDetail(saved.id); drawFollowups();
      onDone && onDone();
      if (!id) panel.close(true);
    } catch (e) { form.showError(e.message); } finally { save.disabled = false; }
  } }, 'Save') : null;
  panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', width: '100%' } }, save,
    d && can(MODULE, 'delete') ? h('button', { class: 'btn btn-text', onclick: async () => {
      if (!(await confirmDialog({ title: 'Delete this placement?', text: 'Its follow-ups will no longer be tracked.', danger: true, okLabel: 'Delete' }))) return;
      try { await api.remove('placements', d.placement.id); panel.close(true); onDone && onDone(); } catch (e) { toast(e.message, 'error'); }
    } }, 'Delete') : null,
    h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close')));
}

async function recordFollowup(f) {
  const v = await formDialog({
    title: `${f.due_month}-month follow-up${f.student_name ? ': ' + f.student_name : ''}`, okLabel: 'Save',
    text: 'Call the person and record what you found. Upload a salary slip from the placement record if you have one.',
    fields: [
      { key: 'checked_on', label: 'Checked on', type: 'date', required: true, value: f.checked_on || istToday() },
      { key: 'still_employed', label: 'Still working there / still running the business?', type: 'select', required: true, value: f.still_employed || '', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No (left)' }] },
      { key: 'salary', label: 'Current monthly income (₹)', type: 'number', value: f.salary || '' },
      { key: 'notes', label: 'Notes', type: 'textarea', value: f.notes || '' }
    ]
  });
  if (!v) return null;
  try { const r = await api.plcFollowup({ followup_id: f.id, ...v }); toast('Recorded', 'success'); return r; } catch (e) { toast(e.message, 'error'); return null; }
}

/* ====================================================================== */
/* Follow-ups due                                                         */
/* ====================================================================== */
async function dueTab(body, ctx) {
  const rows = await api.plcDue({ days: 30 });
  body.append(h('div', { class: 'muted', style: { color: 'rgba(255,255,255,.8)', marginBottom: '10px' } }, 'Checks due in the next 30 days or overdue. You also get a task when one falls due.'),
    h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Due', 'Check', 'Person', 'Phone', 'Employer / business', 'Joined', ''].map((t) => h('th', null, t)))),
      h('tbody', null, rows.map((f) => h('tr', null,
        h('td', { class: f.due_date < istToday() ? 'due-over' : '' }, fmtDate(f.due_date)), h('td', null, `${f.due_month} months`),
        h('td', null, h('b', null, f.student_name)), h('td', null, f.phone ? h('a', { href: 'tel:' + f.phone }, f.phone) : ''),
        h('td', null, [f.employer_name, f.role].filter(Boolean).join(' · ')), h('td', null, fmtDate(f.joining_date)),
        h('td', null, can(MODULE, 'edit') || can(MODULE, 'create') ? h('button', { class: 'btn btn-light btn-sm', onclick: async () => { if (await recordFollowup(f)) { clear(body); dueTab(body, ctx); } } }, 'Record') : null))))))
      : emptyState('Nothing due', 'No placement follow-ups are due in the next 30 days.')));
}

/* ====================================================================== */
/* Drives                                                                 */
/* ====================================================================== */
async function drivesTab(body, ctx, openId) {
  let rows = await api.list('drives');
  const empName = (id) => ctx.employers.find((e) => e.id === id)?.name || '';
  const box = h('div');
  body.append(h('div', { style: { display: 'flex', marginBottom: '12px' } }, h('span', { style: { flex: 1 } }),
    can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => openDrive(null) }, icon('plus', 16), 'New drive') : null), box);
  function draw() {
    const list = rows.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    clear(box).append(h('div', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Date', 'Drive', 'Employer', 'Role', 'Salary', 'Openings', 'Centre', 'Status'].map((t) => h('th', null, t)))),
      h('tbody', null, list.map((r) => h('tr', { onclick: () => openDrive(r) },
        h('td', null, fmtDate(r.date)), h('td', null, h('b', null, r.title || r.role)), h('td', null, empName(r.employer_id)), h('td', null, r.role),
        h('td', null, [r.salary_min, r.salary_max].filter(Boolean).map(fmtMoney).join(' – ')), h('td', null, r.openings), h('td', null, centreCode(r.centre_id)),
        h('td', null, pill(r.status, r.status === 'Done' ? 'green' : r.status === 'Cancelled' ? 'grey' : 'blue')))))))
      : emptyState('No drives yet', 'Record placement drives and job openings, then shortlist students and track interviews and selections.')));
  }
  async function openDrive(r) {
    const editable = can(MODULE, r ? 'edit' : 'create');
    const form = buildForm([{ title: 'Drive / job opening', fields: [
      { key: 'employer_id', label: 'Employer', type: 'select', required: true, options: () => employerOptions(ctx) },
      { key: 'centre_id', label: 'Centre', type: 'select', required: true, options: centreOptions },
      { key: 'title', label: 'Title', placeholder: 'e.g. Retail hiring drive' }, { key: 'role', label: 'Job role' },
      { key: 'salary_min', label: 'Salary from (₹/month)', type: 'number' }, { key: 'salary_max', label: 'Salary to (₹/month)', type: 'number' },
      { key: 'openings', label: 'Openings', type: 'number' }, { key: 'date', label: 'Date', type: 'date' }, { key: 'venue', label: 'Venue' },
      { key: 'status', label: 'Status', type: 'select', options: opt(state.meta.drive_statuses || ['Planned', 'Open', 'Done', 'Cancelled']) },
      { key: 'notes', label: 'Notes', type: 'textarea' }] }],
      r || { centre_id: state.meta.centres.length === 1 ? state.meta.centres[0].id : '', status: 'Planned', date: istToday() }, { readOnly: !editable });
    const cand = h('div');
    const panel = openPanel({ title: r ? (r.title || r.role || 'Drive') : 'New drive', subtitle: r ? empName(r.employer_id) : '', width: 'min(980px, 96vw)', body: h('div', null, form.el, cand) });
    if (r) candidates(cand, r.id);
    panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', width: '100%' } },
      editable ? h('button', { class: 'btn btn-blue', onclick: async () => {
        form.showError(''); if (!form.validate()) return;
        try { const saved = await api.save('drives', r ? { ...form.get(), id: r.id } : form.get()); toast('Saved', 'success'); rows = await api.list('drives'); draw(); if (!r) { panel.close(true); openDrive(saved); } }
        catch (e) { form.showError(e.message); }
      } }, 'Save') : null,
      h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close')));
  }
  async function candidates(box, driveId) {
    let d = await api.plcDrive(driveId).catch((e) => { toast(e.message, 'error'); return null; });
    if (!d) return;
    function draw2() {
      clear(box);
      const pick = h('select', { class: 'input', style: { maxWidth: '320px' } }, h('option', { value: '' }, 'Add a student…'), studentOptions(ctx).filter((o) => !d.candidates.some((c) => c.student_id === o.value)).map((o) => h('option', { value: o.value }, o.label)));
      const fromBatch = h('select', { class: 'input', style: { maxWidth: '260px' } }, h('option', { value: '' }, 'Add a whole batch…'), ctx.batches.map((b) => h('option', { value: b.id }, b.code)));
      const add = async (ids) => { if (!ids.length) return; try { d = await api.plcCandidates({ id: driveId, add: ids }); draw2(); } catch (e) { toast(e.message, 'error'); } };
      box.append(h('div', { class: 'form-section' }, h('div', { class: 'form-section-title' }, `Candidates (${d.candidates.length})`),
        d.can_edit ? h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
          pick, h('button', { class: 'btn btn-light btn-sm', onclick: () => add(pick.value ? [pick.value] : []) }, 'Add'),
          fromBatch, h('button', { class: 'btn btn-light btn-sm', onclick: async () => {
            if (!fromBatch.value) return;
            try { const det = await api.batchDetail(fromBatch.value); add(det.students.filter((s) => s.status !== 'dropped' && s.status !== 'removed').map((s) => s.student_id || s.id)); } catch (e) { toast(e.message, 'error'); }
          } }, 'Add batch')) : null,
        d.candidates.length ? h('table', { class: 'grid' }, h('thead', null, h('tr', null, ['Student', 'Batch', 'Stage', 'Notes', ''].map((t) => h('th', null, t)))),
          h('tbody', null, d.candidates.map((c) => {
            const stage = h('select', { class: 'input', disabled: !d.can_edit, onchange: async () => { try { d = await api.plcCandidates({ id: driveId, updates: [{ candidate_id: c.id, stage: stage.value }] }); draw2(); } catch (e) { toast(e.message, 'error'); } } },
              d.stages.map((s) => h('option', { value: s }, s)));
            stage.value = c.stage;
            return h('tr', null, h('td', null, h('b', null, c.name), h('div', { class: 'cell-sub' }, c.phone)), h('td', null, c.batch_code), h('td', null, stage),
              h('td', null, d.can_edit ? h('input', { class: 'input', value: c.notes || '', onchange: async (e) => { try { d = await api.plcCandidates({ id: driveId, updates: [{ candidate_id: c.id, notes: e.target.value }] }); } catch (err) { toast(err.message, 'error'); } } }) : c.notes),
              h('td', { style: { whiteSpace: 'nowrap' } },
                c.placement_id ? h('a', { class: 'btn btn-text btn-sm', href: '#/placements/list/' + c.placement_id }, 'Placement')
                  : ['Selected', 'Joined'].includes(c.stage) && can(MODULE, 'create') ? h('button', { class: 'btn btn-green btn-sm', onclick: () => openPlacement(ctx, null, { student_id: c.student_id, employer_id: d.drive.employer_id, role: d.drive.role, salary_monthly: d.drive.salary_min || '', drive_id: driveId }, () => candidates(box, driveId)) }, 'Record placement') : null,
                d.can_edit ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => { try { d = await api.plcCandidates({ id: driveId, remove: [c.id] }); draw2(); } catch (e) { toast(e.message, 'error'); } } }, 'Remove') : null));
          }))) : h('div', { class: 'muted' }, 'No candidates yet.')));
    }
    draw2();
  }
  draw();
  if (openId) { const r = rows.find((x) => x.id === openId); if (r) openDrive(r); }
}

/* ====================================================================== */
/* Employers                                                              */
/* ====================================================================== */
async function employersTab(body, ctx) {
  const placements = await api.list('placements').catch(() => []);
  const hired = (id) => placements.filter((p) => p.employer_id === id).length;
  async function edit(e) {
    const v = await formDialog({ title: e ? e.name : 'New employer', okLabel: 'Save', fields: [
      { key: 'name', label: 'Name', required: true, value: e?.name || '' }, { key: 'sector', label: 'Sector', value: e?.sector || '' },
      { key: 'contact_person', label: 'Contact person', value: e?.contact_person || '' }, { key: 'phone', label: 'Phone', type: 'tel', value: e?.phone || '' },
      { key: 'email', label: 'Email', type: 'email', value: e?.email || '' }, { key: 'district', label: 'District', value: e?.district || '' },
      { key: 'address', label: 'Address', type: 'textarea', value: e?.address || '' }, { key: 'notes', label: 'Notes', type: 'textarea', value: e?.notes || '' }] });
    if (!v) return;
    try { await api.save('employers', e ? { ...v, id: e.id } : v); toast('Saved', 'success'); await loadCtx(ctx, true); clear(body); employersTab(body, ctx); } catch (err) { toast(err.message, 'error'); }
  }
  body.append(h('div', { style: { display: 'flex', marginBottom: '12px' } }, h('span', { style: { flex: 1 } }),
    can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => edit(null) }, icon('plus', 16), 'New employer') : null),
    h('div', { class: 'card' }, ctx.employers.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Employer', 'Sector', 'Contact', 'District', 'Placed so far', ''].map((t) => h('th', null, t)))),
      h('tbody', null, ctx.employers.slice().sort((a, b) => a.name.localeCompare(b.name)).map((e) => h('tr', { onclick: () => can(MODULE, 'edit') && edit(e) },
        h('td', null, h('b', null, e.name)), h('td', null, e.sector), h('td', null, [e.contact_person, e.phone].filter(Boolean).join(' · ')), h('td', null, e.district),
        h('td', null, hired(e.id)), h('td', null, isTrue(e.active) || e.active === true ? '' : pill('Inactive', 'grey')))))))
      : emptyState('No employers yet', 'Add the companies and businesses that hire your students.')));
}

/* ====================================================================== */
/* Outcomes                                                               */
/* ====================================================================== */
async function outcomesTab(body) {
  let by = 'batch';
  const bar = h('div', { class: 'chips', style: { marginBottom: '12px' } });
  const box = h('div');
  body.append(h('div', { class: 'muted', style: { color: 'rgba(255,255,255,.8)', marginBottom: '8px' } }, 'Placement % = students placed (job, apprenticeship or self-employment) ÷ students who completed training. Retention = still working at the 3, 6 and 12-month checks.'), bar, box);
  async function load() {
    clear(bar).append(...[['batch', 'By batch'], ['course', 'By course'], ['centre', 'By centre']].map(([k, l]) => h('button', { class: 'chip' + (by === k ? ' active' : ''), onclick: () => { by = k; load(); } }, l)));
    clear(box).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    let rows;
    try { rows = await api.plcStats({ by }); } catch (e) { clear(box).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
    const pc = (v) => v === null ? '—' : v + '%';
    clear(box).append(h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, [by === 'batch' ? 'Batch' : by === 'course' ? 'Course' : 'Centre', 'Completed', 'Placed', 'Placement %', 'Wage / self / apprentice', 'Avg. monthly income', '3 m', '6 m', '12 m'].map((t) => h('th', null, t)))),
      h('tbody', null, rows.map((r) => h('tr', null, h('td', null, h('b', null, r.label)), h('td', null, r.completed), h('td', null, r.placed),
        h('td', null, r.placed_pct === null ? '—' : pill(r.placed_pct + '%', r.placed_pct >= 70 ? 'green' : r.placed_pct >= 40 ? 'orange' : 'red')),
        h('td', null, `${r.wage} / ${r.self} / ${r.apprenticeship}`), h('td', null, r.avg_salary ? fmtMoney(r.avg_salary) : '—'),
        h('td', null, pc(r.retained_3)), h('td', null, pc(r.retained_6)), h('td', null, pc(r.retained_12)))))))
      : emptyState('No outcomes yet', 'Outcomes appear once batches finish training and placements are recorded.')));
  }
  load();
}
