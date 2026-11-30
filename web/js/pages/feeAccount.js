// Fee account slide-over (shared by the Fees page and the batch's Fees tab).
import { h, clear, pill, fmtDate, toast, formDialog, confirmDialog, openPanel, spinner, emptyState } from '../ui.js?v=0.20.1';
import { api, saveBase64 } from '../api.js?v=0.20.1';
import { state, me } from '../state.js?v=0.20.1';
import { inr } from '../bill.js?v=0.20.1';
import { renderReceipt } from '../receipt.js?v=0.20.1';
import { logoDataUrl } from '../report.js?v=0.20.1';

export const STATE_PILL = { Paid: 'green', 'Part paid': 'blue', Due: 'orange', Overdue: 'red', Cancelled: 'grey' };
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export async function printReceipt(receiptId, w) {
  w = w || window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for this site to print receipts.', 'error'); return; }
  w.document.write('<p style="font-family:sans-serif;padding:20px">Preparing the receipt…</p>');
  try { const r = await api.feeReceipt(receiptId); w.document.open(); w.document.write(renderReceipt(r, { logo: await logoDataUrl(), toolbar: true })); w.document.close(); }
  catch (e) { w.close(); toast(e.message, 'error'); }
}

export function openFeeAccount(id, onChange) {
  const body = h('div', { style: { padding: '20px' } }, spinner(), ' Loading…');
  const panel = openPanel({ title: 'Fee account', width: 'min(900px, 96vw)', body });
  let d = null;
  const changed = () => onChange && onChange();
  load();
  async function load() { try { d = await api.feeDetail(id); draw(); } catch (e) { panel.setBody(emptyState('Could not load', e.message)); } }
  async function act(fn) { try { d = await fn(); draw(); changed(); } catch (e) { toast(e.message, 'error'); } }

  async function pay() {
    const v = await formDialog({ title: `Receive payment · ${d.student_name}`, okLabel: 'Save & make receipt', fields: [
      { key: 'amount', label: `Amount (balance ${inr(d.balance)})`, type: 'number', required: true, value: String(d.overdue || d.next_due_amount || d.balance) },
      { key: 'date', label: 'Date received', type: 'date', required: true, value: today() },
      { key: 'mode', label: 'Mode', type: 'select', required: true, value: 'Cash', options: (state.meta.fee_modes || ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque']).map((m) => ({ value: m, label: m })) },
      { key: 'reference', label: 'Reference no. (UPI / card / bank / cheque)' }] });
    if (!v) return;
    try {
      const r = await api.feePay({ id: d.id, ...v });
      d = r.account; draw(); changed();
      toast(`Receipt ${r.receipt.receipt_no} saved`, 'success');
      api.feeReceiptFile(r.receipt.id, renderReceipt(r.receipt, { logo: await logoDataUrl() })).then(() => load()).catch(() => {});
    } catch (e) { toast(e.message, 'error'); }
  }

  function draw() {
    const canApprove = d.can_approve, canCollect = d.can_collect;
    panel.setTitle(d.student_name, `${d.phone || ''} · ${d.state}`);
    const sched = d.schedule.map((x) => h('tr', null, h('td', null, x.label), h('td', null, fmtDate(x.due_date)), h('td', null, inr(x.amount))));
    const discountLine = d.discount_status ? h('div', { class: 'form-note' + (d.discount_status === 'pending' ? ' form-warn' : '') },
      `Discount ${inr(d.discount)} — ${d.discount_reason} · ${d.discount_status}${d.discount_approved_by ? ' by ' + d.discount_approved_by : ''}`,
      d.discount_status === 'pending' && canApprove ? h('span', null, ' ',
        h('button', { class: 'btn btn-green btn-sm', onclick: () => act(() => api.feeDiscountDecide(d.id, true)) }, 'Approve'), ' ',
        h('button', { class: 'btn btn-text btn-sm', onclick: () => act(() => api.feeDiscountDecide(d.id, false)) }, 'Reject')) : null) : null;
    panel.setBody(h('div', null,
      h('div', { class: 'kpis', style: { marginBottom: '14px' } },
        ...[['Total fee', d.net], ['Paid', d.paid - d.refunded], ['Balance', d.balance], ['Overdue', d.overdue]].map(([l, v]) =>
          h('div', { class: 'card kpi' }, h('div', null, h('div', { class: 'kpi-val', style: { fontSize: '20px', color: l === 'Overdue' && v > 0 ? '#c21b16' : '' } }, inr(v)), h('div', { class: 'kpi-label' }, l))))),
      discountLine,
      d.next_due_date ? h('div', { class: 'muted', style: { marginBottom: '10px' } }, `Next: ${inr(d.next_due_amount)} due ${fmtDate(d.next_due_date)}`) : null,
      h('div', { class: 'form-section' }, h('div', { class: 'form-section-title' }, 'Instalments'),
        h('table', { class: 'grid' }, h('thead', null, h('tr', null, ['Instalment', 'Due', 'Amount'].map((t) => h('th', null, t)))), h('tbody', null, sched)),
        d.discount_status === 'approved' && d.discount ? h('div', { class: 'muted', style: { fontSize: '12px', marginTop: '4px' } }, 'Each instalment is reduced in proportion to the discount.') : null),
      h('div', { class: 'form-section' }, h('div', { class: 'form-section-title' }, 'Receipts & refunds'),
        d.receipts.length ? h('table', { class: 'grid' }, h('thead', null, h('tr', null, ['No.', 'Date', 'Amount', 'Mode', 'Status', ''].map((t) => h('th', null, t)))),
          h('tbody', null, d.receipts.map((r) => h('tr', null,
            h('td', null, h('b', null, r.receipt_no || '(refund request)'), r.reason ? h('div', { class: 'cell-sub' }, r.reason) : null),
            h('td', null, fmtDate(r.date)), h('td', null, (r.kind === 'refund' ? '− ' : '') + inr(r.amount)), h('td', null, r.mode, r.reference ? h('div', { class: 'cell-sub' }, r.reference) : null),
            h('td', null, pill(r.kind === 'refund' ? `Refund ${r.status}` : r.status === 'cancelled' ? 'Cancelled' : 'Paid', r.status === 'cancelled' || r.status === 'rejected' ? 'grey' : r.status === 'pending' ? 'orange' : r.kind === 'refund' ? 'red' : 'green')),
            h('td', { style: { whiteSpace: 'nowrap' } },
              r.receipt_no ? h('button', { class: 'btn btn-text btn-sm', onclick: () => printReceipt(r.id) }, 'Print') : null,
              r.file_id ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => { try { saveBase64(await api.feeReceiptDownload(r.id)); } catch (e) { toast(e.message, 'error'); } } }, 'PDF') : null,
              r.kind === 'refund' && r.status === 'pending' && canApprove ? h('button', { class: 'btn btn-green btn-sm', onclick: async () => {
                const v = await formDialog({ title: `Approve refund of ${inr(r.amount)}?`, okLabel: 'Approve', text: r.reason, fields: [
                  { key: 'date', label: 'Refunded on', type: 'date', value: today() }, { key: 'reference', label: 'Bank / UPI reference' }] });
                if (v) act(() => api.feeRefundDecide({ receipt_id: r.id, approve: true, ...v }));
              } }, 'Approve') : null,
              r.kind === 'refund' && r.status === 'pending' && canApprove ? h('button', { class: 'btn btn-text btn-sm', onclick: () => act(() => api.feeRefundDecide({ receipt_id: r.id, approve: false })) }, 'Reject') : null,
              r.kind === 'payment' && r.status === 'valid' && me().role === 'super_admin' ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => {
                const v = await formDialog({ title: `Cancel receipt ${r.receipt_no}?`, danger: true, okLabel: 'Cancel receipt', text: 'Use only for a receipt entered by mistake. It stays on record, marked cancelled.', fields: [{ key: 'reason', label: 'Reason', required: true }] });
                if (v) act(() => api.feeCancelReceipt(r.id, v.reason));
              } }, 'Cancel') : null))))) : h('div', { class: 'muted' }, 'No payments yet.'))));
    panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', width: '100%', flexWrap: 'wrap' } },
      canCollect && d.balance > 0 && d.status !== 'cancelled' ? h('button', { class: 'btn btn-green', onclick: pay }, 'Receive payment') : null,
      canCollect ? h('button', { class: 'btn btn-light', onclick: async () => {
        const v = await formDialog({ title: 'Discount / scholarship', okLabel: 'Save', text: canApprove ? 'You can approve this yourself.' : 'The Founder & CEO or the Super Admin must approve it before it counts.', fields: [
          { key: 'amount', label: 'Discount amount (₹)', type: 'number', required: true, value: String(d.discount || '') }, { key: 'reason', label: 'Reason', required: true, value: d.discount_reason || '' }] });
        if (v) act(() => api.feeDiscount({ id: d.id, ...v }));
      } }, 'Discount') : null,
      canCollect && d.paid - d.refunded > 0 ? h('button', { class: 'btn btn-light', onclick: async () => {
        const v = await formDialog({ title: 'Request a refund', okLabel: 'Request', text: 'The Founder & CEO or the Super Admin approves it; then it gets a refund voucher number.', fields: [
          { key: 'amount', label: 'Amount (₹)', type: 'number', required: true }, { key: 'reason', label: 'Reason', required: true },
          { key: 'mode', label: 'Refund by', type: 'select', value: 'Bank transfer', options: (state.meta.fee_modes || []).map((m) => ({ value: m, label: m })) }] });
        if (v) act(() => api.feeRefund({ id: d.id, ...v }));
      } }, 'Refund') : null,
      h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close')));
  }
}

/** Batch → Fees tab. */
export function feesTab(body, batchId) {
  let d = null;
  load();
  async function load() {
    clear(body).append(h('div', { style: { padding: '20px' } }, spinner(), ' Loading…'));
    try { d = await api.feeBatch(batchId); draw(); } catch (e) { clear(body).append(emptyState('Could not load', e.message)); }
  }
  function draw() {
    clear(body);
    const t = d.totals;
    body.append(h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' } },
      h('div', { class: 'muted' }, d.accounts.length ? `Fee ${inr(t.net)} · collected ${inr(t.paid - t.refunded)} · balance ${inr(t.balance)} · overdue ${inr(t.overdue)}` : d.course.is_paid ? 'Paid course: create the fee accounts for the enrolled students.' : 'This course is free. Mark it as paid (with a fee or a fee plan) to collect fees.'),
      h('span', { style: { flex: 1 } }),
      d.can_collect && d.missing && (d.course.is_paid || d.plans.length) ? h('button', { class: 'btn btn-green', onclick: async () => { try { d = await api.feeSetup(batchId); toast('Fee accounts ready', 'success'); draw(); } catch (e) { toast(e.message, 'error'); } } },
        `Create fee accounts (${d.missing})${d.plans[0] ? ' · ' + d.plans[0].name : ''}`) : null,
      d.accounts.some((a) => a.balance > 0) ? h('a', { class: 'btn btn-light', href: '#/messaging/compose/students/' + d.accounts.filter((a) => a.balance > 0).map((a) => a.student_id).join('/') }, 'Send fee reminder') : null));
    if (!d.accounts.length) return;
    body.append(h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Student', 'Fee', 'Paid', 'Balance', 'Next due', 'Status'].map((x) => h('th', null, x)))),
      h('tbody', null, d.accounts.map((a) => h('tr', { onclick: () => openFeeAccount(a.id, load) },
        h('td', null, h('b', null, a.student_name), a.discount_status === 'pending' ? h('div', { class: 'cell-sub' }, 'Discount awaiting approval') : null),
        h('td', null, inr(a.net)), h('td', null, inr(a.paid - a.refunded)), h('td', null, h('b', null, inr(a.balance))),
        h('td', null, a.next_due_date ? `${inr(a.next_due_amount)} · ${fmtDate(a.next_due_date)}` : ''),
        h('td', null, pill(a.state, STATE_PILL[a.state])))))))));
  }
}
