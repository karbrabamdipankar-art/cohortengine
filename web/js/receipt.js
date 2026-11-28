// Fee receipt (A5-sized block on an A4 page): browser printing and the PDF filed in Drive.
import { inr, rupeesInWords } from './bill.js?v=0.16.0';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dt = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : esc(v); };

export function renderReceipt(r, { logo = '', toolbar = false } = {}) {
  const refund = r.kind === 'refund';
  const void_ = r.status === 'cancelled';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(r.receipt_no)}</title><style>
@page { size: A4 portrait; margin: 14mm; }
body { font-family: Arial, Helvetica, sans-serif; color: #1f2a37; font-size: 10.5pt; margin: 0; }
.box { border: 2px solid #353493; padding: 14px 18px; max-width: 170mm; margin: 0 auto; position: relative; }
.top { width: 100%; border-collapse: collapse; }
.top td { vertical-align: top; }
.logo { width: 70px; }
.org { font-size: 15pt; font-weight: bold; color: #353493; }
.small { font-size: 8.5pt; color: #525c69; line-height: 1.4; }
h1 { font-size: 13pt; text-align: center; letter-spacing: 1px; margin: 12px 0 8px; color: ${refund ? '#c21b16' : '#a8281f'}; }
.kv { width: 100%; border-collapse: collapse; margin: 8px 0; }
.kv td { padding: 5px 6px; border-bottom: 1px solid #e2e6ea; }
.kv td:first-child { color: #525c69; width: 38%; }
.amt { font-size: 15pt; font-weight: bold; }
.words { font-style: italic; }
.sign { margin-top: 34px; text-align: right; }
.sign .line { display: inline-block; border-top: 1px solid #1f2a37; padding-top: 4px; min-width: 200px; text-align: center; }
.void { position: absolute; top: 40%; left: 10%; right: 10%; text-align: center; font-size: 34pt; color: rgba(194,27,22,.25); transform: rotate(-12deg); font-weight: bold; }
.toolbar { background: #353493; color: #fff; padding: 10px 16px; display: flex; gap: 12px; align-items: center; }
.toolbar button { background: #fff; color: #353493; border: 0; border-radius: 6px; padding: 7px 14px; font-weight: bold; cursor: pointer; }
@media print { .toolbar { display: none; } }
@media screen { body { background: #e9ecef; } .box { background: #fff; margin: 18px auto; } }
</style></head><body>
${toolbar ? '<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button><span>A4. Give the original to the student; keep the copy in Drive.</span></div>' : ''}
<div class="box">
  ${void_ ? '<div class="void">CANCELLED</div>' : ''}
  <table class="top"><tr>
    <td style="width:80px">${logo ? `<img class="logo" src="${logo}" alt="">` : ''}</td>
    <td><div class="org">${esc(r.org?.name)}</div><div class="small">${esc(r.org?.address || '')}${r.org?.phone ? '<br>Phone ' + esc(r.org.phone) : ''}${r.org?.email ? ' · ' + esc(r.org.email) : ''}${r.org?.gstin ? '<br>GSTIN ' + esc(r.org.gstin) : r.org?.pan ? '<br>PAN ' + esc(r.org.pan) : ''}</div></td>
    <td style="text-align:right"><div class="small">${refund ? 'Refund voucher' : 'Receipt'} no.</div><b>${esc(r.receipt_no)}</b><div class="small" style="margin-top:6px">Date</div><b>${dt(r.date)}</b></td>
  </tr></table>
  <h1>${refund ? 'FEE REFUND VOUCHER' : 'FEE RECEIPT'}</h1>
  <table class="kv">
    <tr><td>${refund ? 'Refunded to' : 'Received from'}</td><td><b>${esc(r.student?.name)}</b>${r.student?.guardian_name ? ' (guardian: ' + esc(r.student.guardian_name) + ')' : ''}<div class="small">Student ID ${esc(r.student?.id)} · ${esc(r.student?.phone || '')}</div></td></tr>
    <tr><td>Course / batch</td><td>${esc(r.course)} · ${esc(r.batch)}<div class="small">${esc(r.centre)}</div></td></tr>
    <tr><td>Amount</td><td><span class="amt">${inr(r.amount)}</span><div class="words">${esc(rupeesInWords(r.amount))}</div></td></tr>
    <tr><td>${refund ? 'Paid by' : 'Payment mode'}</td><td>${esc(r.mode)}${r.reference ? ' · Ref. ' + esc(r.reference) : ''}</td></tr>
    <tr><td>Fee account</td><td>Total fee ${inr(r.fee?.net)} · paid so far ${inr(r.fee?.paid)} · <b>balance ${inr(r.fee?.balance)}</b></td></tr>
  </table>
  <div class="sign"><span class="line">${esc(r.org?.signatory_name || 'Authorised signatory')}<br><span class="small">${esc(r.org?.signatory_designation || '')}</span></span></div>
  <div class="small" style="margin-top:12px">This is a computer-generated receipt. Recorded by ${esc(r.received_by || '')}.</div>
</div>
</body></html>`;
}
