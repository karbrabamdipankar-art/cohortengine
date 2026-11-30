// Stipends: all monthly runs (with approvals), register, rules.
import { h, clear, pill, fmtDate, toast, spinner, emptyState, openPanel, isTrue } from '../ui.js?v=0.20.2';
import { icon } from '../icons.js?v=0.20.2';
import { api } from '../api.js?v=0.20.2';
import { state, can, courseName } from '../state.js?v=0.20.2';
import { setTopTabs } from '../shell.js?v=0.20.2';
import { buildForm } from '../form.js?v=0.20.2';
import { inr } from '../bill.js?v=0.20.2';
import { runView, RUN_PILL, monthLabel } from './batchStipends.js?v=0.20.2';

export const MODULE = 'stipends';
const BASIS = [{ value: 'per_day', label: 'Per day attended' }, { value: 'per_month', label: 'Per month (if attendance is enough)' }, { value: 'lump_sum', label: 'Once, when training is completed' }];
const thisMonth = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7);

export function mount(view, args) {
  const body = h('div');
  view.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Stipends')), body);
  function route(a) {
    const mode = ['runs', 'register', 'rules'].includes(a[0]) ? a[0] : 'runs';
    setTopTabs([['runs', 'Monthly runs'], ['register', 'Register'], ['rules', 'Rules']].map(([k, l]) => ({ label: l, href: '#/stipends/' + k, active: k === mode })));
    clear(body);
    if (mode === 'runs') runs(body);
    if (mode === 'register') register(body);
    if (mode === 'rules') rules(body);
  }
  route(args);
  return { update: route };
}

async function runs(body) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let rows;
  try { rows = await api.stpRuns({}); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  const open = async (r) => {
    const box = h('div', { style: { padding: '4px' } }, spinner());
    const panel = openPanel({ title: `${r.batch_code} · ${monthLabel(r.period)}`, width: 'min(1000px, 96vw)', body: box });
    panel.setFooter(h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close'));
    try { clear(box); runView(box, await api.stpRun(r.id), () => { clear(body); runs(body); }); } catch (e) { clear(box).append(emptyState('Could not load', e.message)); }
  };
  const waiting = rows.filter((r) => r.status === 'Submitted').length;
  clear(body).append(
    h('div', { class: 'muted', style: { color: 'rgba(255,255,255,.85)', marginBottom: '10px' } }, `Calculate each month from the batch (Batches → open batch → Stipends).${waiting ? ` ${waiting} run(s) waiting for approval.` : ''}`),
    h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Month', 'Batch', 'Eligible', 'Amount', 'Paid', 'Status'].map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((r) => h('tr', { onclick: () => open(r) }, h('td', null, h('b', null, monthLabel(r.period))), h('td', null, r.batch_code),
        h('td', null, r.eligible), h('td', null, inr(r.amount)), h('td', null, inr(r.paid)), h('td', null, pill(r.status, RUN_PILL[r.status])))))))
      : emptyState('No stipend runs yet', 'Add a stipend rule for the course, then calculate a month from the batch.')));
}

async function register(body) {
  let from = thisMonth().slice(0, 4) + '-01', to = thisMonth(), status = '';
  const fromI = h('input', { class: 'input', type: 'month', value: from, style: { width: 'auto' } }), toI = h('input', { class: 'input', type: 'month', value: to, style: { width: 'auto' } });
  const st = h('select', { class: 'input', style: { width: 'auto' } }, ['', 'Pending', 'Approved', 'Paid', 'Withheld', 'Not eligible'].map((s) => h('option', { value: s }, s || 'Any status')));
  const box = h('div');
  body.append(h('div', { class: 'card card-pad', style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '12px' } },
    'From', fromI, 'to', toI, st, h('button', { class: 'btn btn-blue btn-sm', onclick: () => { from = fromI.value; to = toI.value; status = st.value; load(); } }, 'Show')), box);
  async function load() {
    clear(box).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    let rows;
    try { rows = await api.stpRegister({ from, to, status }); } catch (e) { clear(box).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
    const total = rows.filter((r) => ['Pending', 'Approved', 'Paid'].includes(r.status)).reduce((a, r) => a + Number(r.amount || 0), 0);
    const paid = rows.filter((r) => r.status === 'Paid').reduce((a, r) => a + Number(r.amount || 0), 0);
    const csv = [['Month', 'Batch', 'Student ID', 'Name', 'Days present', 'Days held', 'Attendance %', 'Amount', 'Status', 'Paid on', 'Mode', 'Reference', 'Reason'],
      ...rows.map((r) => [r.period, r.batch_code, r.student_id, r.name, r.days_present, r.days_held, r.pct, r.amount, r.status, r.paid_on, r.mode, r.reference, r.reason])]
      .map((l) => l.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    clear(box).append(h('div', { class: 'card' }, rows.length ? h('div', null,
      h('div', { style: { display: 'flex', padding: '10px 16px', alignItems: 'center', gap: '10px' } }, h('b', null, `Due ${inr(total)} · paid ${inr(paid)}`), h('span', { style: { flex: 1 } }),
        h('a', { class: 'btn btn-light btn-sm', href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv), download: `stipend-register-${from}-to-${to}.csv` }, 'Download CSV')),
      h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Month', 'Batch', 'Student', 'Present', 'Amount', 'Status', 'Paid'].map((x) => h('th', null, x)))),
        h('tbody', null, rows.map((r) => h('tr', null, h('td', null, monthLabel(r.period)), h('td', null, r.batch_code), h('td', null, h('b', null, r.name), r.reason ? h('div', { class: 'cell-sub' }, r.reason) : null),
          h('td', null, `${r.days_present}/${r.days_held}`), h('td', null, r.amount ? inr(r.amount) : '—'), h('td', null, pill(r.status, r.status === 'Paid' ? 'green' : r.status === 'Withheld' ? 'red' : r.status === 'Approved' ? 'blue' : 'grey')),
          h('td', { class: 'muted' }, r.paid_on ? `${fmtDate(r.paid_on)} · ${r.reference}` : ''))))))) : emptyState('Nothing in this period', '')));
  }
  load();
}

async function rules(body) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let rows;
  try { rows = await api.list('stipendrules'); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  const editable = can(MODULE, 'edit') || can(MODULE, 'create');
  function open(r) {
    const form = buildForm([{ title: 'Stipend rule', fields: [
      { key: 'course_id', label: 'Course', type: 'select', required: true, options: () => (state.meta.courses || []).map((c) => ({ value: c.id, label: c.name })) },
      { key: 'name', label: 'Name', required: true, placeholder: 'e.g. ₹100 per day attended' },
      { key: 'basis', label: 'How it is paid', type: 'select', required: true, options: BASIS },
      { key: 'rate', label: 'Amount (₹)', type: 'number', required: true },
      { key: 'min_attendance_pct', label: 'Minimum attendance that month (%)', type: 'number', help: 'For “once on completion”, the course’s completion rule applies.' },
      { key: 'require_bank', label: 'Bank account and IFSC required', type: 'select', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
      { key: 'notes', label: 'Notes (scheme, sanction order…)', type: 'textarea' }] }],
      r || { basis: 'per_day', min_attendance_pct: 75, require_bank: 'yes' }, { readOnly: !editable });
    const panel = openPanel({ title: r ? r.name : 'New stipend rule', width: 'min(720px, 96vw)', body: form.el });
    panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', width: '100%' } },
      editable ? h('button', { class: 'btn btn-blue', onclick: async () => {
        form.showError(''); if (!form.validate()) return;
        try { await api.save('stipendrules', r ? { ...form.get(), id: r.id } : form.get()); toast('Saved', 'success'); panel.close(true); clear(body); rules(body); } catch (e) { form.showError(e.message); }
      } }, 'Save') : null, h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close')));
  }
  clear(body).append(
    h('div', { style: { display: 'flex', marginBottom: '12px' } }, h('span', { style: { flex: 1 } }), editable ? h('button', { class: 'btn btn-green', onclick: () => open(null) }, icon('plus', 16), 'New rule') : null),
    h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Rule', 'Course', 'Amount', 'Min. attendance', 'Bank details', 'Status'].map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((r) => h('tr', { onclick: () => open(r) }, h('td', null, h('b', null, r.name)), h('td', null, courseName(r.course_id)),
        h('td', null, `${inr(r.rate)} ${BASIS.find((b) => b.value === r.basis)?.label.toLowerCase() || ''}`), h('td', null, r.min_attendance_pct + '%'), h('td', null, r.require_bank === 'yes' ? 'Required' : '—'),
        h('td', null, isTrue(r.active) || r.active === true ? pill('Active', 'green') : pill('Off', 'grey')))))))
      : emptyState('No stipend rules', 'Add a rule for each course that pays a stipend.')));
}
