// Printable bill (A4) — used for "Print" and for the PDF stored when a bill is submitted.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dt = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };
export const inr = (v) => { const n = Number(v || 0); return (n < 0 ? '−' : '') + '₹' + Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function two(n) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : ''); }
function three(n) { return (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? two(n % 100) : ''); }

/** Indian-system words: 1790400 → "Seventeen Lakh Ninety Thousand Four Hundred". */
export function rupeesInWords(amount) {
  const total = Math.round(Number(amount || 0) * 100);
  let r = Math.floor(total / 100);
  const p = total % 100;
  if (r === 0 && p === 0) return 'Rupees Zero Only';
  const parts = [];
  const crore = Math.floor(r / 10000000); r %= 10000000;
  const lakh = Math.floor(r / 100000); r %= 100000;
  const thousand = Math.floor(r / 1000); r %= 1000;
  if (crore) parts.push(three(crore) + ' Crore');
  if (lakh) parts.push(two(lakh) + ' Lakh');
  if (thousand) parts.push(two(thousand) + ' Thousand');
  if (r) parts.push(three(r));
  return 'Rupees ' + (parts.join(' ') || 'Zero') + (p ? ' and ' + two(p) + ' Paise' : '') + ' Only';
}

/** o: finance overview (org, project); bv: { bill, lines, status }; batches: [{ batch_id, code, report_no }] */
export function renderBill(o, bv, { logo = '', draft = false, toolbar = false } = {}) {
  const b = bv.bill;
  const byBatch = Object.fromEntries((o.batches || []).map((x) => [x.batch_id, x]));
  const rows = bv.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.description)}${l.batch_id && byBatch[l.batch_id] && !String(l.description).includes(byBatch[l.batch_id].code) ? `<br><span class="muted">Batch ${esc(byBatch[l.batch_id].code)}${byBatch[l.batch_id].report_no ? ' · Final Report ' + esc(byBatch[l.batch_id].report_no) : ''}</span>` : ''}</td><td class="r">${esc(l.qty)}</td><td class="r">${inr(l.rate)}</td><td class="r">${inr(l.amount)}</td></tr>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(b.bill_no)}</title><style>
    @page { size: A4; margin: 16mm; }
    body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #222; margin: 0; }
    .wrap { max-width: 180mm; margin: 0 auto; }
    .head td { vertical-align: top; border: 0; }
    .logo { width: 90px; }
    .org { font-size: 15pt; font-weight: bold; } .tag { color: #a8281f; font-size: 8pt; letter-spacing: 1px; text-transform: uppercase; }
    h1 { font-size: 18pt; color: #1e1b6e; margin: 18px 0 4px; letter-spacing: 1px; }
    table { border-collapse: collapse; width: 100%; }
    .meta td { padding: 3px 0; border: 0; } .meta th { text-align: left; color: #525c69; font-weight: normal; padding: 3px 10px 3px 0; width: 28%; }
    .items th, .items td { border: 1px solid #c9ccd0; padding: 6px; } .items th { background: #eef2f4; text-align: left; }
    .r { text-align: right; } .muted { color: #828b95; font-size: 8.5pt; }
    .tot td { border: 0; padding: 4px 6px; } .tot .lbl { text-align: right; color: #525c69; } .grand td { font-weight: bold; font-size: 12pt; border-top: 2px solid #1e1b6e; }
    .words { margin: 10px 0; padding: 8px 10px; background: #f5f7f8; border-left: 3px solid #a8281f; }
    .sign { margin-top: 50px; text-align: right; } .sign .line { border-top: 1px solid #333; width: 220px; margin: 0 0 4px auto; }
    .draft { color: #ff5752; border: 2px solid #ff5752; display: inline-block; padding: 4px 10px; font-weight: bold; }
    .toolbar { position: sticky; top: 0; background: #1e1b6e; color: #fff; padding: 10px 16px; font-size: 13px; }
    .toolbar button { background: #29ad49; color: #fff; border: 0; border-radius: 8px; padding: 8px 14px; font-weight: bold; margin-right: 12px; cursor: pointer; }
    @media print { .toolbar { display: none; } }
    @media screen { body { background: #e9ebf0; } .wrap { background: #fff; padding: 14mm; margin: 10px auto; } }
  </style></head><body>
  ${toolbar ? '<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button>A4 portrait</div>' : ''}
  <div class="wrap">
    <table class="head"><tr>
      <td>${logo ? `<img class="logo" src="${logo}" alt="">` : ''}</td>
      <td style="text-align:right"><div class="org">${esc(o.org.name)}</div><div class="tag">${esc(o.org.tagline || '')}</div>
        <div class="muted">${esc(o.org.address)}${o.org.phone ? '<br>' + esc(o.org.phone) : ''}${o.org.email ? ' · ' + esc(o.org.email) : ''}${o.org.pan ? '<br>PAN: ' + esc(o.org.pan) : ''}${o.org.gstin ? ' · GSTIN: ' + esc(o.org.gstin) : ''}</div></td>
    </tr></table>
    ${draft ? '<div class="draft">DRAFT</div>' : ''}
    <h1>BILL</h1>
    <table class="meta">
      <tr><th>Bill no.</th><td><b>${esc(b.bill_no)}</b></td></tr>
      <tr><th>Date</th><td>${dt(b.bill_date)}</td></tr>
      <tr><th>To</th><td>${esc(o.project.funder_address || o.project.funder).replace(/\n/g, '<br>')}</td></tr>
      <tr><th>Project</th><td>${esc(o.project.name)}${o.project.ref_no ? ' (Ref. ' + esc(o.project.ref_no) + ')' : ''}</td></tr>
      ${b.period_from || b.period_to ? `<tr><th>Period</th><td>${dt(b.period_from)} – ${dt(b.period_to)}</td></tr>` : ''}
      ${b.revises_bill_id ? `<tr><th>Note</th><td>Revised bill</td></tr>` : ''}
    </table>
    <table class="items" style="margin-top:14px">
      <thead><tr><th style="width:30px">#</th><th>Particulars</th><th class="r" style="width:50px">Qty</th><th class="r" style="width:100px">Rate</th><th class="r" style="width:110px">Amount</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <table class="tot">
      <tr><td class="lbl">Total</td><td class="r" style="width:130px">${inr(b.gross)}</td></tr>
      ${Number(b.advance_adjusted) ? `<tr><td class="lbl">Less: advance adjusted</td><td class="r">− ${inr(b.advance_adjusted)}</td></tr>` : ''}
      <tr class="grand"><td class="lbl">Amount claimed</td><td class="r">${inr(b.net)}</td></tr>
    </table>
    <div class="words">${esc(rupeesInWords(b.net))}</div>
    ${b.notes ? `<p>${esc(b.notes).replace(/\n/g, '<br>')}</p>` : ''}
    ${o.org.bank_details ? `<p><b>Bank details for payment</b><br>${esc(o.org.bank_details).replace(/\n/g, '<br>')}</p>` : ''}
    <div class="sign"><div class="line"></div>${esc(o.org.signatory_name || 'Authorized signatory')}<br><span class="muted">${esc(o.org.signatory_designation || 'Authorized Signatory')}, ${esc(o.org.name)}</span></div>
  </div></body></html>`;
}
