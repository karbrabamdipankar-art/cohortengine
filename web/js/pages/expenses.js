// Expenses: entries with bills and approval, trainer pay from sessions, batch costing (+ batch Costs tab).
import { h, clear, pill, fmtDate, toast, formDialog, confirmDialog, spinner, emptyState, openPanel } from '../ui.js?v=0.16.0';
import { icon } from '../icons.js?v=0.16.0';
import { api, saveBase64 } from '../api.js?v=0.16.0';
import { state, can, me, centreOptions, centreCode } from '../state.js?v=0.16.0';
import { setTopTabs } from '../shell.js?v=0.16.0';
import { buildForm } from '../form.js?v=0.16.0';
import { inr } from '../bill.js?v=0.16.0';

export const MODULE = 'expenses';
const STATUS_PILL = { Submitted: 'orange', Approved: 'blue', Rejected: 'red', Paid: 'green' };
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const isApprover = () => ['super_admin', 'centre_manager'].includes(me().role);
const canEnter = () => can(MODULE, 'create') || can(MODULE, 'edit');
const csvOf = (rows) => rows.map((l) => l.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');

function readFile(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 5 * 1024 * 1024) { reject(new Error('The file is larger than 5 MB.')); return; }
    const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = () => reject(new Error('Could not read the file.')); r.readAsDataURL(file);
  });
}

/** Expense form (new or existing). batches: list for the picker; preset: values for a new one. */
export function openExpense(e, batches, onDone, preset = {}) {
  const locked = e && ['Approved', 'Paid'].includes(e.status) && me().role !== 'super_admin';
  const editable = !locked && (e ? can(MODULE, 'edit') || (can(MODULE, 'create') && e.status !== 'Approved') : can(MODULE, 'create'));
  const form = buildForm([{ title: 'Expense', fields: [
    { key: 'date', label: 'Date', type: 'date', required: true },
    { key: 'category', label: 'Category', type: 'select', required: true, options: (state.meta.expense_categories || []).map((c) => ({ value: c, label: c })) },
    { key: 'batch_id', label: 'Batch (if it belongs to one)', type: 'select', options: () => batches.filter((b) => b.status !== 'Cancelled').map((b) => ({ value: b.id, label: `${b.code} · ${centreCode(b.centre_id)}` })) },
    { key: 'centre_id', label: 'Centre (if not for a batch)', type: 'select', options: centreOptions },
    { key: 'description', label: 'What for', required: true, full: true },
    { key: 'vendor', label: 'Paid to (vendor / person)' }, { key: 'amount', label: 'Amount (₹)', type: 'number', required: true }] }],
    e || { date: today(), centre_id: state.meta.centres.length === 1 ? state.meta.centres[0].id : '', ...preset }, { readOnly: !editable });
  const extra = h('div');
  const panel = openPanel({ title: e ? `${e.id} · ${e.category}` : 'New expense', subtitle: e ? `${e.status}${e.approved_by ? ' · ' + e.approved_by : ''}${e.reject_reason ? ' · rejected: ' + e.reject_reason : ''}${e.paid_on ? ' · paid ' + fmtDate(e.paid_on) + ' ' + (e.reference || '') : ''}` : '', width: 'min(760px, 96vw)', body: h('div', null, form.el, extra) });
  function drawExtra(rec) {
    clear(extra);
    if (!rec) return;
    const input = h('input', { type: 'file', accept: 'application/pdf,image/jpeg,image/png', style: { display: 'none' }, onchange: async () => {
      const f = input.files[0]; if (!f) return;
      try { rec = await api.expUpload({ id: rec.id, name: f.name, mime: f.type, data: await readFile(f) }); toast('Bill uploaded', 'success'); drawExtra(rec); onDone && onDone(); } catch (err) { toast(err.message, 'error'); }
    } });
    extra.append(h('div', { class: 'form-section' }, h('div', { class: 'form-section-title' }, 'Bill / voucher'),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        rec.bill_file_id ? h('button', { class: 'btn btn-light btn-sm', onclick: async () => { try { saveBase64(await api.expFile(rec.id)); } catch (err) { toast(err.message, 'error'); } } }, 'Download bill') : h('span', { class: 'muted' }, 'No bill uploaded yet.'),
        canEnter() ? h('span', null, input, h('button', { class: 'btn btn-light btn-sm', onclick: () => input.click() }, rec.bill_file_id ? 'Replace bill' : 'Upload bill (PDF / photo)')) : null)));
  }
  drawExtra(e);
  panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', width: '100%' } },
    editable ? h('button', { class: 'btn btn-blue', onclick: async () => {
      form.showError(''); if (!form.validate()) return;
      try {
        const saved = await api.save('expenses', e ? { ...form.get(), id: e.id } : form.get());
        toast(e ? 'Saved' : 'Expense submitted for approval', 'success'); onDone && onDone();
        if (!e) { panel.close(true); openExpense(saved, batches, onDone); }
      } catch (err) { form.showError(err.message); }
    } }, e ? 'Save' : 'Submit') : null,
    e && can(MODULE, 'delete') && !locked ? h('button', { class: 'btn btn-text', onclick: async () => {
      if (!(await confirmDialog({ title: 'Delete this expense?', danger: true, okLabel: 'Delete' }))) return;
      try { await api.remove('expenses', e.id); panel.close(true); onDone && onDone(); } catch (err) { toast(err.message, 'error'); }
    } }, 'Delete') : null,
    h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close')));
}

async function decide(ids, approve, after) {
  let reason = '';
  if (!approve) { const v = await formDialog({ title: `Reject ${ids.length} expense(s)?`, okLabel: 'Reject', danger: true, fields: [{ key: 'reason', label: 'Reason (shown to the person who entered it)', required: true }] }); if (!v) return; reason = v.reason; }
  try { await api.expDecide({ ids, approve, reason }); toast(approve ? 'Approved' : 'Rejected', 'success'); after(); } catch (e) { toast(e.message, 'error'); }
}
async function markPaid(ids, after) {
  const v = await formDialog({ title: `Mark ${ids.length} expense(s) paid`, okLabel: 'Mark paid', fields: [
    { key: 'paid_on', label: 'Paid on', type: 'date', required: true, value: today() },
    { key: 'mode', label: 'Paid by', type: 'select', required: true, value: 'Bank transfer', options: ['Bank transfer', 'UPI', 'Cash', 'Cheque', 'Card'].map((m) => ({ value: m, label: m })) },
    { key: 'reference', label: 'Reference (UTR / UPI / cheque no.)' }] });
  if (!v) return;
  try { await api.expPaid({ ids, ...v }); toast('Marked paid', 'success'); after(); } catch (e) { toast(e.message, 'error'); }
}

/** Table of expenses with selection and bulk actions. */
function expenseTable(rows, batches, reload) {
  const picked = new Set();
  const wrap = h('div');
  const batchCode = (id) => batches.find((b) => b.id === id)?.code || '';
  function draw() {
    clear(wrap);
    const sel = rows.filter((r) => picked.has(r.id));
    const canApproveSel = isApprover() && sel.length && sel.every((r) => r.status === 'Submitted');
    const canPaySel = canEnter() && sel.length && sel.every((r) => r.status === 'Approved');
    if (sel.length) wrap.append(h('div', { class: 'card card-pad', style: { marginBottom: '8px', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
      h('b', null, `${sel.length} selected · ${inr(sel.reduce((a, r) => a + Number(r.amount || 0), 0))}`),
      canApproveSel ? h('button', { class: 'btn btn-green btn-sm', onclick: () => decide([...picked], true, reload) }, 'Approve') : null,
      canApproveSel ? h('button', { class: 'btn btn-text btn-sm', onclick: () => decide([...picked], false, reload) }, 'Reject') : null,
      canPaySel ? h('button', { class: 'btn btn-blue btn-sm', onclick: () => markPaid([...picked], reload) }, 'Mark paid') : null,
      !canApproveSel && !canPaySel ? h('span', { class: 'muted' }, 'Select expenses with the same status to approve or pay them together.') : null));
    wrap.append(h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, h('th', null, h('input', { type: 'checkbox', title: 'Select all', checked: rows.length > 0 && rows.every((r) => picked.has(r.id)), onchange: (ev) => { rows.forEach((r) => (ev.target.checked ? picked.add(r.id) : picked.delete(r.id))); draw(); } })), ['Date', 'Category', 'What for', 'Batch / centre', 'Amount', 'Bill', 'Status'].map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((r) => h('tr', { onclick: () => openExpense(r, batches, reload) },
        h('td', { onclick: (ev) => ev.stopPropagation() }, h('input', { type: 'checkbox', checked: picked.has(r.id), onchange: (ev) => { ev.target.checked ? picked.add(r.id) : picked.delete(r.id); draw(); } })),
        h('td', { style: { whiteSpace: 'nowrap' } }, fmtDate(r.date)), h('td', null, r.category),
        h('td', null, r.description, r.vendor ? h('div', { class: 'cell-sub' }, r.vendor) : null, r.reject_reason ? h('div', { class: 'cell-sub due-over' }, 'Rejected: ' + r.reject_reason) : null),
        h('td', null, r.batch_id ? batchCode(r.batch_id) : centreCode(r.centre_id)), h('td', null, h('b', null, inr(r.amount))),
        h('td', null, r.bill_file_id ? '📎' : h('span', { class: 'muted' }, '—')), h('td', null, pill(r.status, STATUS_PILL[r.status]))))))) : emptyState('No expenses here', 'Record every cost with its bill; approved and paid expenses count in batch costing.')));
  }
  draw();
  return wrap;
}

export function mount(view, args) {
  const body = h('div');
  view.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Expenses')), body);
  function route(a) {
    const mode = ['list', 'trainer', 'costing'].includes(a[0]) ? a[0] : 'list';
    setTopTabs([['list', 'Expenses'], ['trainer', 'Trainer pay'], ['costing', 'Batch costing']].map(([k, l]) => ({ label: l, href: '#/expenses/' + k, active: k === mode })));
    clear(body).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    api.list('batches').catch(() => []).then((batches) => {
      clear(body);
      if (mode === 'list') listTab(body, batches);
      if (mode === 'trainer') trainerTab(body, batches);
      if (mode === 'costing') costingTab(body);
    });
  }
  route(args);
  return { update: route };
}

async function listTab(body, batches) {
  let rows = [], status = isApprover() ? 'Submitted' : '', q = '';
  const bar = h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '12px' } });
  const box = h('div');
  body.append(bar, box);
  async function reload() {
    try { rows = await api.list('expenses'); } catch (e) { clear(box).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
    draw();
  }
  function draw() {
    const list = rows.filter((r) => (!status || r.status === status) && (!q || [r.description, r.vendor, r.category, r.id].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => String(b.date + b.id).localeCompare(String(a.date + a.id)));
    const csv = csvOf([['ID', 'Date', 'Category', 'Description', 'Vendor', 'Batch', 'Centre', 'Amount', 'Status', 'Approved by', 'Paid on', 'Reference'],
      ...list.map((r) => [r.id, r.date, r.category, r.description, r.vendor, batches.find((b) => b.id === r.batch_id)?.code || '', centreCode(r.centre_id), r.amount, r.status, r.approved_by, r.paid_on, r.reference])]);
    clear(bar).append(
      h('div', { class: 'chips' }, [['', 'All'], ['Submitted', 'To approve'], ['Approved', 'To pay'], ['Paid', 'Paid'], ['Rejected', 'Rejected']].map(([k, l]) =>
        h('button', { class: 'chip' + (status === k ? ' active' : ''), onclick: () => { status = k; draw(); } }, l, h('span', { class: 'count' }, k ? rows.filter((r) => r.status === k).length : rows.length)))),
      h('label', { class: 'search' }, icon('search', 16), h('input', { type: 'search', placeholder: 'Search', value: q, oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } })),
      h('span', { style: { flex: 1 } }),
      list.length ? h('a', { class: 'btn btn-light', href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv), download: 'expenses.csv' }, 'CSV') : null,
      can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => openExpense(null, batches, reload) }, icon('plus', 16), 'New expense') : null);
    clear(box).append(expenseTable(list, batches, reload));
  }
  reload();
}

async function trainerTab(body, batches) {
  const live = batches.filter((b) => b.status !== 'Cancelled').sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));
  const bSel = h('select', { class: 'input', style: { width: 'auto' } }, live.map((b) => h('option', { value: b.id }, `${b.code} · ${fmtDate(b.start_date)}`)));
  const mIn = h('input', { class: 'input', type: 'month', style: { width: 'auto' }, title: 'Leave empty for the whole batch' });
  const box = h('div');
  const run = async (commit) => {
    if (!bSel.value) return;
    try {
      const d = await api.expTrainerPay({ batch_id: bSel.value, period: mIn.value, commit });
      if (commit) toast('Trainer pay sent for approval as expenses', 'success');
      clear(box).append(h('div', { class: 'card' }, d.lines.length ? h('div', null, h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Trainer', 'Pay basis', 'Days', 'Hours', 'Amount', 'How it was worked out', 'Expense'].map((x) => h('th', null, x)))),
        h('tbody', null, d.lines.map((l) => h('tr', null, h('td', null, h('b', null, l.trainer)), h('td', null, l.basis || '—'), h('td', null, l.days), h('td', null, l.hours),
          h('td', null, h('b', null, inr(l.amount))), h('td', { class: 'muted' }, l.note), h('td', null, l.existing ? pill(`${l.existing.status} · ${inr(l.existing.amount)}`, STATUS_PILL[l.existing.status]) : '—')))))),
        canEnter() ? h('div', { style: { padding: '12px 16px' } }, h('button', { class: 'btn btn-green', onclick: () => run(true) }, 'Create / update the trainer pay expenses'),
          h('span', { class: 'muted', style: { marginLeft: '8px' } }, 'Approved or paid ones are not changed.')) : null)
        : emptyState('No training days held', 'Trainer pay is worked out from the days each trainer took (held sessions).')));
    } catch (e) { toast(e.message, 'error'); }
  };
  body.append(h('div', { class: 'card card-pad', style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '12px' } },
    'Batch', bSel, 'Month (optional)', mIn, h('button', { class: 'btn btn-blue btn-sm', onclick: () => run(false) }, 'Work out'),
    h('span', { class: 'muted' }, 'Uses each trainer’s pay basis and rate from the Trainers page; hourly pay uses check-in/out times when recorded.')), box);
  if (live.length) run(false);
}

async function costingTab(body) {
  let by = 'batch';
  const bar = h('div', { class: 'chips', style: { marginBottom: '12px' } });
  const box = h('div');
  body.append(h('div', { class: 'muted', style: { color: 'rgba(255,255,255,.85)', marginBottom: '8px' } }, 'Counts approved and paid expenses. Income = bills raised for the batch (Project finance) + fees collected. Centre costs not tied to a batch are listed below the table.'), bar, box);
  async function load() {
    clear(bar).append(...[['batch', 'By batch'], ['centre', 'By centre'], ['project', 'By project']].map(([k, l]) => h('button', { class: 'chip' + (by === k ? ' active' : ''), onclick: () => { by = k; load(); } }, l)));
    clear(box).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    let d;
    try { d = await api.expCosting({ by }); } catch (e) { clear(box).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
    const m = (v) => v === null ? '—' : inr(v);
    const csv = csvOf([['Name', 'Batches', 'Enrolled', 'Completed', 'Certified', 'Placed', 'Cost', 'Income', 'Margin', 'Per student', 'Per completed', 'Per certified', 'Per placed'],
      ...d.rows.map((r) => [r.label, r.batches, r.enrolled, r.completed, r.certified, r.placed, r.cost, r.income, r.margin, r.per_student, r.per_completed, r.per_certified, r.per_placed])]);
    clear(box).append(h('div', { class: 'card' }, d.rows.length ? h('div', null,
      h('div', { style: { padding: '10px 16px', textAlign: 'right' } }, h('a', { class: 'btn btn-light btn-sm', href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv), download: `costing-by-${by}.csv` }, 'Download CSV')),
      h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['', 'Students', 'Cost', 'Income', 'Margin', 'Per student', 'Per completed', 'Per certified', 'Per placed'].map((x) => h('th', null, x)))),
        h('tbody', null, d.rows.map((r) => h('tr', { title: Object.entries(r.by_category).map(([k, v]) => `${k}: ${inr(v)}`).join('\n') },
          h('td', null, h('b', null, r.label), by !== 'batch' ? h('div', { class: 'cell-sub' }, `${r.batches} batch(es)`) : null),
          h('td', null, `${r.enrolled}`, h('div', { class: 'cell-sub' }, `${r.completed} completed · ${r.certified} certified · ${r.placed} placed`)),
          h('td', null, h('b', null, inr(r.cost))), h('td', null, inr(r.income)), h('td', { class: r.margin < 0 ? 'due-over' : '' }, inr(r.margin)),
          h('td', null, m(r.per_student)), h('td', null, m(r.per_completed)), h('td', null, m(r.per_certified)), h('td', null, m(r.per_placed)))))))) : emptyState('Nothing to show', 'Costing appears once expenses are approved.')),
      d.centre_costs.length ? h('div', { class: 'card card-pad', style: { marginTop: '12px' } }, h('b', null, 'Centre costs not tied to a batch: '), d.centre_costs.map((c) => `${c.centre} ${inr(c.cost)}`).join(' · ')) : null);
  }
  load();
}

/** Batch → Costs tab. */
export function costsTab(body, batchId) {
  let batches = [];
  load();
  async function load() {
    clear(body).append(h('div', { style: { padding: '20px' } }, spinner(), ' Loading…'));
    try {
      let all, cost;
      [batches, all, cost] = await Promise.all([api.list('batches'), api.list('expenses'), api.expCosting({ by: 'batch' })]);
      const rows = all.filter((e) => e.batch_id === batchId).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const r = cost.rows.find((x) => x.key === batchId);
      clear(body);
      if (r) body.append(h('div', { class: 'kpis', style: { marginBottom: '12px' } }, ...[['Cost', r.cost], ['Income', r.income], ['Margin', r.margin], ['Per student', r.per_student], ['Per certified', r.per_certified], ['Per placed', r.per_placed]].map(([l, v]) =>
        h('div', { class: 'card kpi' }, h('div', null, h('div', { class: 'kpi-val', style: { fontSize: '19px', color: l === 'Margin' && v < 0 ? '#c21b16' : '' } }, v === null ? '—' : inr(v)), h('div', { class: 'kpi-label' }, l))))));
      body.append(h('div', { style: { display: 'flex', gap: '8px', marginBottom: '10px', flexWrap: 'wrap', alignItems: 'center' } },
        h('span', { class: 'muted' }, 'Only approved and paid expenses count in the figures above.'), h('span', { style: { flex: 1 } }),
        can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => openExpense(null, batches, load, { batch_id: batchId }) }, icon('plus', 16), 'Add expense') : null,
        canEnter() ? h('a', { class: 'btn btn-light', href: '#/expenses/trainer' }, 'Trainer pay') : null),
        expenseTable(rows, batches, load));
    } catch (e) { clear(body).append(emptyState('Could not load', e.message)); }
  }
}
