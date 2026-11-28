// Fees: dues (with reminders), daily collection, fee plans, approvals.
import { h, clear, pill, fmtDate, toast, spinner, emptyState, openPanel, isTrue } from '../ui.js?v=0.17.0';
import { icon } from '../icons.js?v=0.17.0';
import { api } from '../api.js?v=0.17.0';
import { state, can, me, centreOptions, courseName } from '../state.js?v=0.17.0';
import { setTopTabs } from '../shell.js?v=0.17.0';
import { buildForm } from '../form.js?v=0.17.0';
import { inr } from '../bill.js?v=0.17.0';
import { openFeeAccount, STATE_PILL, printReceipt } from './feeAccount.js?v=0.17.0';

export const MODULE = 'fees';
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export function mount(view, args) {
  const body = h('div');
  view.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Fees')), body);
  function route(a) {
    const mode = ['dues', 'collection', 'plans', 'approvals'].includes(a[0]) ? a[0] : 'dues';
    const tabs = [['dues', 'Dues'], ['collection', 'Collection'], ['plans', 'Fee plans'], ['super_admin', 'centre_manager'].includes(me().role) && ['approvals', 'Approvals']].filter(Boolean);
    setTopTabs(tabs.map(([k, l]) => ({ label: l, href: '#/fees/' + k, active: k === mode })));
    clear(body);
    if (mode === 'dues') dues(body, 'due');
    if (mode === 'approvals') dues(body, 'approvals');
    if (mode === 'collection') collection(body);
    if (mode === 'plans') plans(body);
  }
  route(args);
  return { update: route };
}

async function dues(body, start) {
  let filter = start === 'approvals' ? 'all' : start, centre = '', rows = [];
  const box = h('div'), bar = h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px', alignItems: 'center' } });
  body.append(bar, box);
  async function load() {
    clear(bar).append(
      start === 'approvals' ? h('div', { class: 'muted', style: { color: 'rgba(255,255,255,.85)' } }, 'Discounts and refunds waiting for your approval. Open an account to approve or reject.')
        : h('div', { class: 'chips' }, [['due', 'Not fully paid'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['all', 'All']].map(([k, l]) => h('button', { class: 'chip' + (filter === k ? ' active' : ''), onclick: () => { filter = k; load(); } }, l))),
      state.meta.centres.length > 1 ? (() => { const s = h('select', { class: 'input', style: { width: 'auto' }, onchange: (e) => { centre = e.target.value; load(); } }, h('option', { value: '' }, 'All centres'), centreOptions().map((o) => h('option', { value: o.value }, o.label))); s.value = centre; return s; })() : null);
    clear(box).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    try { rows = await api.feeDues({ filter, centre_id: centre }); } catch (e) { clear(box).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
    if (start === 'approvals') rows = rows.filter((r) => r.discount_status === 'pending' || r.pending_refund > 0);
    const owing = rows.filter((r) => r.balance > 0);
    clear(box).append(
      start !== 'approvals' && owing.length && can('messaging', 'create') ? h('div', { style: { marginBottom: '10px' } },
        h('a', { class: 'btn btn-light', href: '#/messaging/compose/students/' + owing.map((r) => r.student_id).join('/') }, `Send reminder to ${owing.length} student(s)`),
        h('span', { class: 'muted', style: { color: 'rgba(255,255,255,.8)', marginLeft: '8px' } }, 'Use the “Fee reminder” template; it fills in each person’s amount.')) : null,
      h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Student', 'Batch', 'Fee', 'Paid', 'Balance', 'Overdue', 'Next due', 'Status'].map((x) => h('th', null, x)))),
        h('tbody', null, rows.map((r) => h('tr', { onclick: () => openFeeAccount(r.id, load) },
          h('td', null, h('b', null, r.student_name), h('div', { class: 'cell-sub' }, r.phone), r.discount_status === 'pending' ? h('div', { class: 'cell-sub due-over' }, 'Discount to approve') : null, r.pending_refund ? h('div', { class: 'cell-sub due-over' }, `Refund ${inr(r.pending_refund)} to approve`) : null),
          h('td', null, r.batch_code), h('td', null, inr(r.net)), h('td', null, inr(r.paid - r.refunded)), h('td', null, h('b', null, inr(r.balance))),
          h('td', { class: r.overdue ? 'due-over' : '' }, r.overdue ? inr(r.overdue) : '—'), h('td', null, r.next_due_date ? fmtDate(r.next_due_date) : ''),
          h('td', null, pill(r.state, STATE_PILL[r.state])))))))
        : emptyState(start === 'approvals' ? 'Nothing to approve' : 'Nothing here', 'Fee accounts are created from each paid batch (Batches → open batch → Fees).')));
  }
  load();
}

async function collection(body) {
  let from = today(), to = today();
  const box = h('div');
  const fromI = h('input', { class: 'input', type: 'date', value: from, style: { width: 'auto' } });
  const toI = h('input', { class: 'input', type: 'date', value: to, style: { width: 'auto' } });
  body.append(h('div', { class: 'card card-pad', style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '12px' } },
    'From', fromI, 'to', toI, h('button', { class: 'btn btn-blue btn-sm', onclick: () => { from = fromI.value; to = toI.value; load(); } }, 'Show'),
    h('button', { class: 'btn btn-light btn-sm', onclick: () => { fromI.value = toI.value = today(); from = to = today(); load(); } }, 'Today')), box);
  async function load() {
    clear(box).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    let d;
    try { d = await api.feeCollection({ from, to }); } catch (e) { clear(box).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
    const csv = [['Date', 'Receipt no.', 'Student', 'Batch', 'Type', 'Mode', 'Reference', 'Amount'], ...d.rows.map((r) => [r.date, r.receipt_no, r.student_name, r.batch_code, r.kind, r.mode, r.reference, (r.kind === 'refund' ? -1 : 1) * r.amount])]
      .map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    clear(box).append(
      h('div', { class: 'kpis' }, ...[['Collected', d.collected], ['Refunded', d.refunded], ['Net', d.net], ...Object.entries(d.by_mode)].map(([l, v]) =>
        h('div', { class: 'card kpi' }, h('div', null, h('div', { class: 'kpi-val', style: { fontSize: '20px' } }, inr(v)), h('div', { class: 'kpi-label' }, l))))),
      h('div', { class: 'card', style: { marginTop: '12px' } }, d.rows.length ? h('div', null,
        h('div', { style: { padding: '10px 16px', textAlign: 'right' } }, h('a', { class: 'btn btn-light btn-sm', href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv), download: `fee-collection-${from}-to-${to}.csv` }, 'Download CSV')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
          h('thead', null, h('tr', null, ['Date', 'Receipt no.', 'Student', 'Batch', 'Mode', 'Amount', ''].map((x) => h('th', null, x)))),
          h('tbody', null, d.rows.map((r) => h('tr', null, h('td', null, fmtDate(r.date)), h('td', null, h('b', null, r.receipt_no)), h('td', null, r.student_name), h('td', null, r.batch_code),
            h('td', null, r.mode, r.reference ? h('div', { class: 'cell-sub' }, r.reference) : null), h('td', { class: r.kind === 'refund' ? 'due-over' : '' }, (r.kind === 'refund' ? '− ' : '') + inr(r.amount)),
            h('td', null, h('button', { class: 'btn btn-text btn-sm', onclick: () => printReceipt(r.id) }, 'Print'))))))))
        : emptyState('No collections', 'No receipts in this period.')));
  }
  load();
}

async function plans(body) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let rows;
  try { rows = await api.list('feeplans'); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  const editable = can(MODULE, 'edit') || can(MODULE, 'create');
  function open(p) {
    const form = buildForm([{ title: 'Fee plan', note: 'Due dates are counted from each batch’s start date (0 = on the first day).', fields: [
      { key: 'course_id', label: 'Course', type: 'select', required: true, options: () => (state.meta.courses || []).map((c) => ({ value: c.id, label: c.name })) },
      { key: 'name', label: 'Plan name', required: true, placeholder: 'e.g. Two instalments' },
      { key: 'instalments', label: 'Instalments', type: 'rows', addLabel: 'Add instalment', columns: [{ key: 'label', label: 'Label' }, { key: 'amount', label: 'Amount (₹)', type: 'number', width: '140px' }, { key: 'due_days', label: 'Days after start', type: 'number', width: '140px' }] }] }],
      p || { instalments: JSON.stringify([{ label: 'Full fee', amount: '', due_days: 0 }]) }, { readOnly: !editable });
    const panel = openPanel({ title: p ? p.name : 'New fee plan', width: 'min(760px, 96vw)', body: form.el });
    panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', width: '100%' } },
      editable ? h('button', { class: 'btn btn-blue', onclick: async () => {
        form.showError(''); if (!form.validate()) return;
        try { await api.save('feeplans', p ? { ...form.get(), id: p.id } : form.get()); toast('Saved', 'success'); panel.close(true); clear(body); plans(body); } catch (e) { form.showError(e.message); }
      } }, 'Save') : null, h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close')));
  }
  clear(body).append(
    h('div', { style: { display: 'flex', marginBottom: '12px' } }, h('span', { style: { flex: 1 } }), editable ? h('button', { class: 'btn btn-green', onclick: () => open(null) }, icon('plus', 16), 'New fee plan') : null),
    h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Plan', 'Course', 'Total', 'Instalments', 'Status'].map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((p) => h('tr', { onclick: () => open(p) }, h('td', null, h('b', null, p.name)), h('td', null, courseName(p.course_id)), h('td', null, inr(p.total)),
        h('td', null, JSON.parse(p.instalments || '[]').map((x) => `${x.label}: ${inr(x.amount)} (day ${x.due_days})`).join(' · ')),
        h('td', null, isTrue(p.active) || p.active === true ? pill('Active', 'green') : pill('Off', 'grey')))))))
      : emptyState('No fee plans', 'A paid course without a plan uses its single course fee. Add a plan for instalments.')));
}
