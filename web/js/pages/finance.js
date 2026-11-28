// Project finance: overview & reconciliation, bills, payments, ledger, setup (sanction, budget, billing rule).
import { h, clear, pill, fmtDate, toast, confirmDialog, formDialog, openPanel, spinner, emptyState } from '../ui.js?v=0.11.0';
import { icon } from '../icons.js?v=0.11.0';
import { api } from '../api.js?v=0.11.0';
import { state, centreCode } from '../state.js?v=0.11.0';
import { setTopTabs } from '../shell.js?v=0.11.0';
import { buildForm } from '../form.js?v=0.11.0';
import { renderBill, inr } from '../bill.js?v=0.11.0';
import { logoDataUrl } from '../report.js?v=0.11.0';

export const MODULE = 'finance';
const TABS = [['overview', 'Overview'], ['bills', 'Bills'], ['payments', 'Payments'], ['ledger', 'Ledger'], ['setup', 'Setup']];
const BILL_PILL = { draft: 'grey', submitted: 'blue', part_paid: 'orange', paid: 'green', rejected: 'red', cancelled: 'grey' };
const BILL_LABEL = { draft: 'Draft', submitted: 'Submitted', part_paid: 'Part-paid', paid: 'Paid', rejected: 'Rejected', cancelled: 'Cancelled' };
const BATCH_PILL = { 'In training': 'grey', 'Report pending': 'orange', 'Ready to bill': 'purple', 'Bill drafted': 'blue', Billed: 'blue', 'Part-paid': 'orange', Paid: 'green' };
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
let projectId = null;

export function mount(view, args) {
  projectId = projectId || state.meta.projects[0]?.id || null;
  const body = h('div');
  let tab = 'overview';
  let o = null;

  function route(a) {
    tab = TABS.some(([k]) => k === a[0]) ? a[0] : 'overview';
    setTopTabs(TABS.map(([k, l]) => ({ label: l, href: '#/finance/' + k, active: k === tab })));
    if (o) draw(); else load();
  }

  const sel = h('select', { class: 'select-ghost', onchange: (e) => { projectId = e.target.value; load(); } }, state.meta.projects.map((p) => h('option', { value: p.id }, `${p.code} · ${p.name}`)));
  if (projectId) sel.value = projectId;
  view.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Project finance'), sel,
    h('div', { class: 'page-sub' }, 'How and when the funder pays is not fixed: raise any bills you need; everything is reconciled to the sanctioned amount.')), body);

  async function load() {
    if (!projectId) { clear(body).append(h('div', { class: 'card' }, emptyState('No project', 'Add a project first.'))); return; }
    clear(body).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    try { o = await api.finOverview(projectId); draw(); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); }
  }
  const apply = (res, msg) => { o = res; if (msg) toast(msg, 'success'); draw(); };

  function draw() {
    clear(body);
    ({ overview, bills, payments, ledger, setup })[tab]();
  }

  /* ---------------- Overview ---------------- */
  function overview() {
    const t = o.totals;
    const tiles = [
      ['Sanctioned', t.sanctioned, '#1e1b6e', 'projects'], ['Billed', t.billed, '#39a8ef', 'reports'],
      ['Received (net)', t.received_net, '#29ad49', 'finance', t.deductions ? `+ ${inr(t.deductions)} deducted (TDS etc.)` : ''],
      ['Outstanding', t.outstanding, t.outstanding > 0 ? '#ffa900' : '#47c2a0', 'audit'], ['Not yet billed', t.unbilled, '#8e52ec', 'expenses']
    ];
    body.append(h('div', { class: 'kpis' }, tiles.map(([l, v, c, ic, sub]) => h('div', { class: 'card kpi' }, h('span', { class: 'kpi-ic', style: { background: c } }, icon(ic, 20)),
      h('div', null, h('div', { class: 'kpi-val', style: { fontSize: '19px' } }, inr(v)), h('div', { class: 'kpi-label' }, l), sub ? h('div', { class: 'cell-sub' }, sub) : null)))));
    if (o.warnings.length) {
      body.append(h('div', { class: 'card card-pad', style: { marginBottom: '14px' } }, h('div', { class: 'card-title' }, icon('complaints', 16), 'Needs attention'),
        h('ul', { class: 'checklist' }, o.warnings.map((w) => h('li', null, pill(w.level === 'error' ? 'Check' : 'Note', w.level === 'error' ? 'red' : 'orange'), h('span', null, w.text))))));
    }
    body.append(h('div', { class: 'card' }, h('div', { class: 'card-pad', style: { paddingBottom: 0 } }, h('div', { class: 'card-title' }, 'Batches'),
      h('div', { class: 'muted', style: { fontSize: '13px' } }, o.rule ? `Current billing rule: ${o.rule.name}${o.rule.unit === 'batch' ? ` (${inr(o.rule.amount)} per batch)` : ''}. Change it any time under Setup.` : 'No billing rule set (Setup). Bills can still be raised freely.')),
      o.batches.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Batch', 'Centre', 'Final Report', 'Expected', 'Billed', 'Received', 'Status', ''].map((x) => h('th', null, x)))),
        h('tbody', null, o.batches.map((b) => h('tr', { style: { cursor: 'default' } },
          h('td', null, h('a', { href: '#/batches/' + encodeURIComponent(b.batch_id), style: { color: 'var(--text)', fontWeight: 600 } }, b.code)),
          h('td', null, centreCode(b.centre_id)), h('td', { class: 'muted' }, b.report_no || '—'),
          h('td', null, b.expected ? inr(b.expected) : '—'), h('td', null, inr(b.billed)), h('td', null, inr(b.received)),
          h('td', null, pill(b.status, BATCH_PILL[b.status] || 'grey'), b.bills.length ? h('div', { class: 'cell-sub' }, b.bills.join(', ')) : null),
          h('td', { style: { textAlign: 'right' } }, o.can_edit && ['Ready to bill', 'Report pending', 'In training'].includes(b.status) && b.billed === 0
            ? h('button', { class: 'btn btn-light btn-sm', onclick: () => billEditor({ fromBatch: b }) }, 'Bill this batch') : null)))))) :
        h('div', { class: 'card-pad muted' }, 'No batches in this project yet.')));
  }

  /* ---------------- Bills ---------------- */
  function bills() {
    body.append(h('div', { class: 'toolbar' }, o.can_edit ? h('button', { class: 'btn btn-green', onclick: () => billEditor({}) }, icon('plus', 15), 'New bill') : null));
    body.append(h('div', { class: 'card' }, o.bills.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Bill no.', 'Date', 'Type', 'Amount', 'Received', 'Balance', 'Status'].map((x) => h('th', null, x)))),
      h('tbody', null, o.bills.map((x) => h('tr', { onclick: () => billView(x) },
        h('td', null, h('b', null, x.bill.bill_no), x.bill.override_reason ? h('div', null, pill('over limit: reason given', 'red')) : null),
        h('td', { class: 'muted' }, fmtDate(x.bill.bill_date)), h('td', null, x.bill.type), h('td', null, inr(x.bill.net)),
        h('td', null, inr(x.allocated)), h('td', null, ['draft', 'rejected', 'cancelled'].includes(x.status) ? '—' : inr(x.balance)),
        h('td', null, pill(BILL_LABEL[x.status] || x.status, BILL_PILL[x.status] || 'grey'))))))) :
      emptyState('No bills yet', 'Raise a bill for a batch whose Final Report is filed, an advance, or anything the department asks for.')));
  }

  function billEditor({ bill, fromBatch }) {
    const b = bill?.bill;
    const batchOpts = o.batches.map((x) => ({ value: x.batch_id, label: x.code }));
    const lines = bill ? bill.lines.map((l) => ({ batch_id: l.batch_id, description: l.description, qty: l.qty, rate: l.rate }))
      : fromBatch ? [{ batch_id: fromBatch.batch_id, description: `Training charges for batch ${fromBatch.code}${fromBatch.report_no ? ' (Final Report ' + fromBatch.report_no + ')' : ''}`, qty: 1, rate: o.rule?.unit === 'batch' ? o.rule.amount : '' }]
        : [{ description: '', qty: 1, rate: '' }];
    const total = h('b');
    const form = buildForm([
      {
        title: b ? `Edit draft ${b.bill_no}` : 'New bill',
        note: 'The bill number is assigned automatically (per financial year). Drafts are not counted as billed until you submit them.',
        fields: [
          { key: 'bill_date', label: 'Bill date', type: 'date', required: true },
          { key: 'type', label: 'Type', type: 'select', required: true, options: o.bill_types.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) })) },
          { key: 'period_from', label: 'Period from (optional)', type: 'date' },
          { key: 'period_to', label: 'Period to (optional)', type: 'date' }
        ]
      },
      {
        title: 'Lines',
        fields: [{
          key: 'lines', label: 'Lines', type: 'rows', addLabel: 'Add line',
          columns: [{ key: 'batch_id', label: 'Batch (optional)', type: 'select', options: batchOpts, width: '170px' }, { key: 'description', label: 'Particulars' },
            { key: 'qty', label: 'Qty', type: 'number', width: '80px' }, { key: 'rate', label: 'Rate / amount (₹)', type: 'number', width: '150px' }],
          onRowInput: (rows) => { total.textContent = inr(rows.reduce((s, r) => s + (Number(r.qty || 1) * Number(r.rate || 0)), 0)); }
        }]
      },
      {
        title: 'Totals & notes',
        fields: [
          { key: 'advance_adjusted', label: 'Less: advance adjusted (₹)', type: 'number', help: 'If an advance was received earlier, deduct it here.' },
          { key: 'notes', label: 'Notes (printed on the bill)', type: 'textarea' }
        ]
      }
    ], { bill_date: b?.bill_date || today(), type: b?.type || (fromBatch ? 'batch' : 'batch'), period_from: b?.period_from || '', period_to: b?.period_to || '', advance_adjusted: b?.advance_adjusted || '', notes: b?.notes || '', lines: JSON.stringify(lines) });
    total.textContent = inr(lines.reduce((s, r) => s + Number(r.qty || 1) * Number(r.rate || 0), 0));
    const panel = openPanel({ title: b ? b.bill_no : 'New bill', subtitle: o.project.name, body: h('div', null, form.el, h('div', { class: 'muted' }, 'Total before advance: ', total)), width: 'min(900px, 96vw)' });
    const save = h('button', { class: 'btn btn-blue', onclick: () => go('') }, 'Save draft');
    panel.setFooter(h('div', { style: { display: 'flex', gap: '10px' } }, save, h('button', { class: 'btn btn-text', onclick: () => panel.close(true) }, 'Cancel')));
    async function go(override) {
      form.showError('');
      if (!form.validate()) return;
      const v = form.get();
      save.disabled = true;
      try {
        const res = await api.finBillSave({ ...v, id: b?.id, project_id: o.project.id, lines: JSON.parse(v.lines || '[]') }, override);
        panel.close(true); apply(res, 'Draft saved');
        if (tab !== 'bills') location.hash = '#/finance/bills';
      } catch (e) {
        save.disabled = false;
        if (e.code === 'over_limit') {
          const r = await formDialog({ title: 'Above the limit', text: e.message, danger: true, okLabel: 'Save anyway', fields: [{ key: 'reason', label: 'Reason (recorded and audited)', type: 'textarea', required: true }] });
          if (r) go(r.reason);
        } else form.showError(e.message);
      }
    }
  }

  async function billView(x) {
    const b = x.bill;
    const lines = h('table', { class: 'grid' }, h('thead', null, h('tr', null, ['Particulars', 'Batch', 'Qty', 'Rate', 'Amount'].map((t) => h('th', null, t)))),
      h('tbody', null, x.lines.map((l) => h('tr', { style: { cursor: 'default' } }, h('td', null, l.description), h('td', null, o.batches.find((bb) => bb.batch_id === l.batch_id)?.code || '—'), h('td', null, l.qty), h('td', null, inr(l.rate)), h('td', null, inr(l.amount))))));
    const allocs = o.payments.flatMap((p) => p.allocations.filter((a) => a.bill_id === b.id).map((a) => h('li', null, `${fmtDate(p.received_on)} · ${inr(a.amount)}${p.reference ? ' · ' + p.reference : ''}`)));
    const adj = o.adjustments.filter((a) => a.bill_id === b.id).map((a) => h('li', null, `${fmtDate(a.date)} · ${a.type.replace('_', ' ')} ${inr(a.amount)}: ${a.reason}`));
    const content = h('div', null,
      h('dl', { class: 'kv', style: { marginBottom: '12px' } },
        h('dt', null, 'Status'), h('dd', null, pill(BILL_LABEL[x.status], BILL_PILL[x.status])),
        h('dt', null, 'Date / type'), h('dd', null, `${fmtDate(b.bill_date)} · ${b.type}`),
        h('dt', null, 'Amount claimed'), h('dd', null, `${inr(b.net)}${Number(b.advance_adjusted) ? ` (total ${inr(b.gross)} less advance ${inr(b.advance_adjusted)})` : ''}`),
        h('dt', null, 'Received / balance'), h('dd', null, `${inr(x.allocated)} / ${inr(x.balance)}`),
        b.submitted_on ? [h('dt', null, 'Submitted'), h('dd', null, `${fmtDate(b.submitted_on)}${b.submitted_to ? ' to ' + b.submitted_to : ''}${b.ack_ref ? ' · ack ' + b.ack_ref : ''}`)] : null,
        b.override_reason ? [h('dt', null, 'Over-limit reason'), h('dd', null, b.override_reason)] : null,
        b.notes ? [h('dt', null, 'Notes'), h('dd', { style: { whiteSpace: 'pre-wrap' } }, b.notes)] : null),
      h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, lines)),
      allocs.length ? h('div', { style: { marginTop: '12px' } }, h('b', null, 'Payments matched'), h('ul', null, allocs)) : null,
      adj.length ? h('div', { style: { marginTop: '8px' } }, h('b', null, 'Adjustments'), h('ul', null, adj)) : null);
    const panel = openPanel({ title: b.bill_no, subtitle: o.project.name, body: content, width: 'min(860px, 96vw)' });
    const btn = (label, cls, fn) => h('button', { class: 'btn ' + cls, onclick: fn }, label);
    const acts = [btn('Print / preview', 'btn-light', () => printBill(x, x.status === 'draft'))];
    if (x.status !== 'draft' && b.file_id) acts.push(btn('Download PDF', 'btn-light', () => download(b.id)));
    if (o.can_edit) {
      if (x.status === 'draft') {
        acts.push(btn('Edit', 'btn-light', () => { panel.close(true); billEditor({ bill: x }); }));
        acts.push(btn('Submit to funder…', 'btn-blue', () => submit(x, panel)));
        acts.push(btn('Delete draft', 'btn-text', async () => { if (await confirmDialog({ title: 'Delete this draft?', danger: true, okLabel: 'Delete' })) act(x, 'delete', '', panel); }));
      }
      if (['submitted', 'part_paid', 'paid'].includes(x.status)) {
        if (x.balance > 0) acts.push(btn('Credit note / write-off…', 'btn-light', () => adjust(x, panel)));
        if (!x.allocated) acts.push(btn('Rejected by funder…', 'btn-text', () => reason(x, 'reject', panel)));
      }
      if (x.status === 'rejected') acts.push(btn('Revise (new draft)', 'btn-blue', () => act(x, 'revise', 'Revision', panel)));
    }
    panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' } }, acts));
  }

  async function printBill(x, draft) {
    const w = window.open('', '_blank');
    if (!w) { toast('Allow pop-ups for this site to print.', 'error'); return; }
    w.document.write(renderBill(o, x, { logo: await logoDataUrl(), draft, toolbar: true }));
    w.document.close();
  }

  async function submit(x, panel) {
    const v = await formDialog({
      title: `Submit ${x.bill.bill_no}`, okLabel: 'Mark as submitted',
      text: 'The bill is locked and a PDF copy is stored in Drive (Projects › Bills). Print it first if you need a paper copy.',
      fields: [
        { key: 'submitted_on', label: 'Submitted on', type: 'date', required: true, value: today() },
        { key: 'submitted_to', label: 'Submitted to', value: 'Director, DECT' },
        { key: 'ack_ref', label: 'Acknowledgement / diary no. (optional)' }
      ]
    });
    if (!v) return;
    try {
      const html = renderBill(o, x, { logo: await logoDataUrl() });
      const res = await api.finBillSubmit({ bill_id: x.bill.id, ...v, html });
      panel.close(true); apply(res, 'Bill submitted');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function reason(x, action, panel) {
    const v = await formDialog({ title: action === 'reject' ? 'Rejected by the funder' : 'Cancel bill', danger: true, okLabel: 'Save', fields: [{ key: 'reason', label: 'Reason', type: 'textarea', required: true }] });
    if (v) act(x, action, v.reason, panel);
  }

  async function act(x, action, why, panel) {
    try { const res = await api.finBillAction({ bill_id: x.bill.id, action, reason: why }); panel.close(true); apply(res, 'Done'); }
    catch (e) { toast(e.message, 'error'); }
  }

  async function adjust(x, panel) {
    const v = await formDialog({
      title: `Adjust ${x.bill.bill_no}`, okLabel: 'Save',
      text: `Balance due ${inr(x.balance)}. A credit note reduces what was billed (e.g. the department pays less for a valid reason). A write-off keeps the bill but records an amount that will not be received.`,
      fields: [
        { key: 'type', label: 'Type', type: 'select', required: true, options: [{ value: 'credit_note', label: 'Credit note' }, { value: 'write_off', label: 'Write-off' }] },
        { key: 'amount', label: 'Amount (₹)', type: 'number', required: true },
        { key: 'date', label: 'Date', type: 'date', value: today(), required: true },
        { key: 'reason', label: 'Reason', type: 'textarea', required: true }
      ]
    });
    if (!v) return;
    try { const res = await api.finAdjust({ project_id: o.project.id, bill_id: x.bill.id, ...v }); panel.close(true); apply(res, 'Adjustment saved'); }
    catch (e) { toast(e.message, 'error'); }
  }

  async function download(billId) {
    try {
      const f = await api.finBillDownload(billId);
      const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: f.mime }));
      const a = h('a', { href: url, download: f.name }); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { toast(e.message, 'error'); }
  }

  /* ---------------- Payments ---------------- */
  function payments() {
    body.append(h('div', { class: 'toolbar' }, o.can_edit ? h('button', { class: 'btn btn-green', onclick: () => paymentEditor() }, icon('plus', 15), 'Record payment') : null));
    body.append(h('div', { class: 'card' }, o.payments.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Date', 'Reference', 'Gross', 'Deductions', 'Net received', 'Matched to bills', ''].map((x) => h('th', null, x)))),
      h('tbody', null, o.payments.map((p) => h('tr', { style: { cursor: 'default' } },
        h('td', null, fmtDate(p.received_on)), h('td', null, p.reference || '—', h('div', { class: 'cell-sub' }, p.mode)),
        h('td', null, inr(p.gross)), h('td', null, inr(Number(p.tds) + Number(p.gst_withheld) + Number(p.other_deductions)), p.deduction_notes ? h('div', { class: 'cell-sub' }, p.deduction_notes) : Number(p.tds) ? h('div', { class: 'cell-sub' }, 'TDS ' + inr(p.tds)) : null),
        h('td', null, inr(p.net)),
        h('td', null, p.allocations.map((a) => h('div', { class: 'cell-sub' }, `${o.bills.find((x) => x.bill.id === a.bill_id)?.bill.bill_no || a.bill_id}: ${inr(a.amount)}`)), p.unallocated > 0 ? pill(`${inr(p.unallocated)} unmatched`, 'orange') : null),
        h('td', { style: { textAlign: 'right' } }, o.can_edit && p.unallocated > 0 ? h('button', { class: 'btn btn-light btn-sm', onclick: () => paymentEditor(p) }, 'Match to bills') : null)))))) :
      emptyState('No payments recorded', 'Record each amount the department pays, with TDS or other deductions, and match it to bills.')));
  }

  function paymentEditor(existing) {
    const open = o.bills.filter((x) => ['submitted', 'part_paid'].includes(x.status) && x.balance > 0);
    const inputs = {};
    const allocTable = h('table', { class: 'grid' }, h('thead', null, h('tr', null, ['Bill', 'Balance due', 'Amount to match'].map((t) => h('th', null, t)))),
      h('tbody', null, open.length ? open.map((x) => { inputs[x.bill.id] = h('input', { class: 'input', type: 'number', step: 'any', placeholder: '0', style: { width: '140px' } }); return h('tr', { style: { cursor: 'default' } }, h('td', null, h('b', null, x.bill.bill_no), h('div', { class: 'cell-sub' }, fmtDate(x.bill.bill_date))), h('td', null, inr(x.balance)), h('td', null, inputs[x.bill.id])); })
        : h('tr', null, h('td', { colspan: 3, class: 'muted' }, 'No submitted bills with a balance.'))));
    const form = existing ? null : buildForm([{
      title: 'Payment received',
      note: 'Gross = the amount the bill is settled by. If TDS or other amounts were deducted, enter them; Net received is calculated.',
      fields: [
        { key: 'received_on', label: 'Date received', type: 'date', required: true },
        { key: 'mode', label: 'Mode', type: 'select', options: o.pay_modes.map((m) => ({ value: m, label: m })) },
        { key: 'reference', label: 'UTR / cheque no.' },
        { key: 'gross', label: 'Gross amount (₹)', type: 'number', required: true },
        { key: 'tds', label: 'TDS deducted (₹)', type: 'number' },
        { key: 'gst_withheld', label: 'GST withheld (₹)', type: 'number' },
        { key: 'other_deductions', label: 'Other deductions (₹)', type: 'number' },
        { key: 'deduction_notes', label: 'Deduction notes' },
        { key: 'notes', label: 'Notes', type: 'textarea' }
      ]
    }], { received_on: today(), mode: o.pay_modes[0] });
    const avail = () => existing ? Number(existing.unallocated) : Number(form.get().gross || 0);
    const auto = h('button', { class: 'btn btn-light btn-sm', onclick: () => {
      let left = avail();
      open.slice().reverse().forEach((x) => { const a = Math.min(left, x.balance); inputs[x.bill.id].value = a > 0 ? a : ''; left -= Math.max(0, a); }); // oldest bills first
    } }, 'Auto-match oldest first');
    const panel = openPanel({
      title: existing ? `Match payment ${existing.reference || ''}` : 'Record payment', subtitle: o.project.name, width: 'min(820px, 96vw)',
      body: h('div', null, form ? form.el : h('div', { class: 'form-note' }, `${inr(existing.unallocated)} of this payment is not yet matched.`),
        h('div', { class: 'form-section' }, h('div', { class: 'form-section-title' }, 'Match to bills'), h('div', { style: { marginBottom: '8px' } }, auto), allocTable))
    });
    const save = h('button', { class: 'btn btn-blue', onclick: async () => {
      const allocations = Object.entries(inputs).map(([bill_id, el]) => ({ bill_id, amount: el.value })).filter((a) => Number(a.amount) > 0);
      if (form) { form.showError(''); if (!form.validate()) return; }
      save.disabled = true;
      try {
        const res = existing ? await api.finAllocate(existing.id, allocations) : await api.finPayment({ ...form.get(), project_id: o.project.id }, allocations);
        panel.close(true); apply(res, existing ? 'Payment matched' : 'Payment recorded');
      } catch (e) { save.disabled = false; if (form) form.showError(e.message); else toast(e.message, 'error'); }
    } }, 'Save');
    panel.setFooter(h('div', { style: { display: 'flex', gap: '10px' } }, save, h('button', { class: 'btn btn-text', onclick: () => panel.close(true) }, 'Cancel')));
  }

  /* ---------------- Ledger ---------------- */
  function ledger() {
    const csv = [['Date', 'Entry', 'Amount', 'Deductions', 'Balance owed'], ...o.ledger.map((e) => [e.date, e.text, e.amount, e.deductions ?? '', e.balance])]
      .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const t = o.totals;
    body.append(h('div', { class: 'toolbar' }, h('a', { class: 'btn btn-ghost', href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv), download: `${o.project.code}-ledger.csv` }, 'Download CSV')),
      h('div', { class: 'card card-pad', style: { marginBottom: '14px' } }, h('div', { class: 'card-title' }, 'Reconciliation'),
        h('table', { class: 'grid' }, h('tbody', null,
          [['Sanctioned', t.sanctioned], ['Billed (submitted bills, less credit notes)', t.billed], ['Received gross (incl. deductions)', t.received_gross], ['  of which deducted (TDS etc.)', t.deductions],
            ['  of which matched to bills', t.allocated], ['Written off', t.written_off], ['Outstanding (billed − matched − written off)', t.outstanding], ['Not yet billed (sanctioned − billed)', t.unbilled], ['Received but not matched to a bill', t.unallocated]]
            .map(([l, v]) => h('tr', { style: { cursor: 'default' } }, h('td', null, l), h('td', { class: 'right' }, inr(v))))))),
      h('div', { class: 'card' }, o.ledger.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Date', 'Entry', 'Amount', 'Balance owed'].map((x) => h('th', null, x)))),
        h('tbody', null, o.ledger.map((e) => h('tr', { style: { cursor: 'default' } }, h('td', { class: 'muted' }, fmtDate(e.date)), h('td', null, e.text, e.deductions ? h('div', { class: 'cell-sub' }, 'deductions ' + inr(e.deductions)) : null),
          h('td', null, (e.amount > 0 ? '+' : '') + inr(e.amount)), h('td', null, inr(e.balance))))))) : emptyState('Nothing yet', 'Submitted bills, payments and adjustments appear here in date order.')));
  }

  /* ---------------- Setup ---------------- */
  function setup() {
    const ed = o.can_edit;
    // Sanction
    body.append(h('div', { class: 'card card-pad', style: { marginBottom: '14px' } }, h('div', { class: 'card-title' }, 'Sanctioned amount'),
      h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' } }, h('div', { class: 'kpi-val' }, inr(o.totals.sanctioned)),
        ed ? h('button', { class: 'btn btn-light btn-sm', onclick: async () => {
          const v = await formDialog({ title: 'Set / revise sanctioned amount', okLabel: 'Save', fields: [
            { key: 'amount', label: 'Sanctioned amount (₹)', type: 'number', required: true, value: o.totals.sanctioned || '' },
            { key: 'sanction_ref', label: 'Sanction order / letter no.' }, { key: 'sanction_date', label: 'Sanction date', type: 'date' },
            { key: 'reason', label: o.sanctions.length ? 'Reason for the change' : 'Note', required: !!o.sanctions.length }] });
          if (v) { try { apply(await api.finSanction({ project_id: o.project.id, ...v }), 'Sanction saved'); } catch (e) { toast(e.message, 'error'); } }
        } }, o.totals.sanctioned ? 'Revise' : 'Set amount') : null),
      o.sanctions.length ? h('ul', { class: 'mini-log', style: { marginTop: '8px' } }, o.sanctions.map((s) => h('li', null, `v${s.version} · ${inr(s.amount)}${s.sanction_ref ? ' · ' + s.sanction_ref : ''}${s.sanction_date ? ' · ' + fmtDate(s.sanction_date) : ''} — ${s.reason}`))) : null));

    // Billing rule
    body.append(h('div', { class: 'card card-pad', style: { marginBottom: '14px' } }, h('div', { class: 'card-title' }, 'Billing rule (a suggestion only)'),
      h('div', { class: 'muted', style: { fontSize: '13px', marginBottom: '8px' } }, 'It pre-fills “Bill this batch” and powers the reminders. It never blocks a different bill. Change it whenever the department changes how it pays; earlier bills keep their history.'),
      o.rule ? h('div', null, h('b', null, o.rule.name), o.rule.unit === 'batch' ? ` — ${inr(o.rule.amount)} per batch` : '', o.rule.trigger === 'final_report' ? ' · after the Final Report is filed' : '', o.rule.note ? h('div', { class: 'cell-sub' }, o.rule.note) : null) : h('div', { class: 'muted' }, 'No rule set.'),
      ed ? h('button', { class: 'btn btn-light btn-sm', style: { marginTop: '10px' }, onclick: async () => {
        const v = await formDialog({ title: 'Billing rule', okLabel: 'Save', fields: [
          { key: 'name', label: 'Describe it', required: true, value: o.rule?.name || 'One bill per batch after the Final Report' },
          { key: 'unit', label: 'Basis', type: 'select', required: true, value: o.rule?.unit || 'batch', options: [{ value: 'batch', label: 'Fixed amount per batch' }, { value: 'custom', label: 'Other / as agreed' }] },
          { key: 'amount', label: 'Amount per batch (₹)', type: 'number', value: o.rule?.amount || '' },
          { key: 'trigger', label: 'Bill when', type: 'select', value: o.rule?.trigger || 'final_report', options: [{ value: 'final_report', label: 'The batch Final Report is filed' }, { value: 'none', label: 'Any time' }] },
          { key: 'note', label: 'Note (e.g. letter where the department said so)', type: 'textarea', value: o.rule?.note || '' }] });
        if (v) { try { apply(await api.finRule({ project_id: o.project.id, ...v }), 'Billing rule saved'); } catch (e) { toast(e.message, 'error'); } }
      } }, o.rule ? 'Change rule' : 'Set rule') : null,
      o.rules.length > 1 ? h('details', { style: { marginTop: '8px' } }, h('summary', { class: 'muted' }, 'Earlier rules'), h('ul', { class: 'mini-log' }, o.rules.filter((r) => !(r.active === true || r.active === 'TRUE')).map((r) => h('li', null, `${fmtDate(String(r.created_at).slice(0, 10))} · ${r.name}${r.unit === 'batch' ? ' (' + inr(r.amount) + ')' : ''}`)))) : null));

    // Budget lines
    const bform = buildForm([{ title: 'Budget lines (how the sanction is built up)', note: 'Optional. Used for reference and as bill line suggestions.', fields: [{
      key: 'lines', label: 'Lines', type: 'rows', addLabel: 'Add budget line',
      columns: [{ key: 'name', label: 'Item' }, { key: 'basis', label: 'Basis', type: 'select', width: '150px', options: [{ value: 'per_student', label: 'Per student' }, { value: 'per_batch', label: 'Per batch' }, { value: 'lump_sum', label: 'Lump sum' }] },
        { key: 'rate', label: 'Rate (₹)', type: 'number', width: '120px' }, { key: 'qty', label: 'Qty', type: 'number', width: '90px' }]
    }] }], { lines: JSON.stringify(o.budget.map((b) => ({ id: b.id, name: b.name, basis: b.basis, rate: b.rate, qty: b.qty }))) }, { readOnly: !ed });
    const btotal = o.budget.reduce((s, b) => s + Number(b.amount || 0), 0);
    body.append(bform.el, h('div', { class: 'muted', style: { margin: '-6px 0 10px' } }, `Budget total: ${inr(btotal)}${o.totals.sanctioned && btotal && Math.abs(btotal - o.totals.sanctioned) > 0.5 ? ` (sanction is ${inr(o.totals.sanctioned)})` : ''}`),
      ed ? h('button', { class: 'btn btn-light', onclick: async () => {
        try { apply(await api.finBudget(o.project.id, JSON.parse(bform.get().lines || '[]')), 'Budget saved'); } catch (e) { toast(e.message, 'error'); }
      } }, 'Save budget lines') : null,
      h('p', { class: 'muted', style: { fontSize: '13px' } }, 'Bill number prefix, bank details and signatory for bills are set in Settings → Organisation.'));
  }

  route(args);
  return { update: route };
}
