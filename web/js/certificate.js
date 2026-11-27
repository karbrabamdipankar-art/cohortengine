// Certificate of completion: one HTML document (one A4 page per certificate), used for browser
// printing and, sent to the server, converted by Google into the PDF filed in Drive.
// Layout uses tables and plain borders only, because Google's HTML→PDF conversion ignores most modern CSS.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dt = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : esc(v); };

function page(c, logo) {
  const revoked = c.status === 'Revoked';
  const where = [c.centre_name, c.district].filter(Boolean).join(', ');
  const under = c.project_name ? ` under the <b>${esc(c.project_name)}</b>${c.funder ? `, sponsored by ${esc(c.funder)}` : ''}` : '';
  return `<div class="page">
  <table class="frame" cellspacing="0" cellpadding="0"><tr><td class="frame-in">
    ${revoked ? '<div class="void">REVOKED — NOT VALID</div>' : ''}
    <table class="w"><tr><td class="c">
      ${logo ? `<img class="logo" src="${logo}" alt="">` : ''}
      <div class="org">${esc(c.org?.name || '')}</div>
      ${c.org?.tagline ? `<div class="tag">${esc(c.org.tagline)}</div>` : ''}
      ${c.org?.address ? `<div class="addr">${esc(c.org.address)}</div>` : ''}
    </td></tr></table>
    <div class="title">Certificate of Completion</div>
    <div class="rule"></div>
    <p class="lead">This is to certify that</p>
    <div class="name">${esc(c.student_name)}</div>
    ${c.guardian_name ? `<p class="sub">Son / Daughter / Ward of ${esc(c.guardian_name)}</p>` : ''}
    <p class="body">has successfully completed the ${c.hours ? esc(c.hours) + '-hour ' : ''}training programme</p>
    <div class="course">${esc(c.course_name)}</div>
    <p class="body">held from <b>${dt(c.start_date)}</b> to <b>${dt(c.end_date || c.start_date)}</b>${c.duration_days ? ` (${esc(c.duration_days)} days)` : ''}${where ? ` at <b>${esc(where)}</b>` : ''}${under}.</p>
    ${c.grade || c.attendance_pct !== '' ? `<p class="body">${c.grade ? `Grade awarded: <b class="grade">${esc(c.grade)}</b>` : ''}${c.grade && c.attendance_pct !== '' ? ' &nbsp;·&nbsp; ' : ''}${c.attendance_pct !== '' && c.attendance_pct !== null ? `Attendance: <b>${esc(c.attendance_pct)}%</b>` : ''}</p>` : ''}
    <table class="w foot-t"><tr>
      <td class="qr-cell">
        <img class="qr" src="${c.qr}" alt="QR code">
        <div class="small">Scan or visit to verify<br><span class="url">${esc(c.verify_url)}</span><br>Verification code: <b>${esc(c.verify_code)}</b></div>
      </td>
      <td class="meta-cell">
        <div class="small">Certificate no.</div><div class="no">${esc(c.cert_no)}</div>
        <div class="small" style="margin-top:8px">Date of issue</div><div class="no">${dt(c.issued_on)}</div>
      </td>
      <td class="sign-cell">
        <div class="sign-space"></div>
        <div class="sign-line"></div>
        <div class="signer">${esc(c.org?.signatory_name || 'Authorised signatory')}</div>
        ${c.org?.signatory_designation ? `<div class="small">${esc(c.org.signatory_designation)}</div>` : ''}
        <div class="small">${esc(c.org?.name || '')}</div>
      </td>
    </tr></table>
  </td></tr></table>
</div>`;
}

/** list: certificate render data from the server (cert.issue / cert.data). */
export function renderCertificates(list, { logo = '', toolbar = false } = {}) {
  const title = list.length === 1 ? `${list[0].cert_no} · ${list[0].student_name}` : `${list.length} certificates`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page { size: A4 portrait; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Georgia, 'Times New Roman', serif; color: #1f2a37; background: #fff; }
.page { page-break-after: always; padding: 0; }
.page:last-child { page-break-after: auto; }
.frame { width: 100%; border: 6px double #353493; }
.frame-in { border: 1px solid #a8281f; padding: 26px 34px 22px; text-align: center; position: relative; }
.w { width: 100%; border-collapse: collapse; }
.c { text-align: center; }
.logo { width: 110px; height: auto; }
.org { font-size: 20pt; font-weight: bold; color: #353493; letter-spacing: .5px; margin-top: 4px; }
.tag { font-size: 10pt; color: #a8281f; font-style: italic; }
.addr { font-size: 8.5pt; color: #6a737f; margin-top: 2px; }
.title { font-size: 28pt; color: #a8281f; margin: 26px 0 6px; letter-spacing: 1px; font-variant: small-caps; }
.rule { width: 160px; height: 3px; background: #353493; margin: 0 auto 18px; border-bottom: 1px solid #353493; }
.lead { font-size: 13pt; margin: 8px 0 4px; font-style: italic; }
.name { font-size: 26pt; font-weight: bold; color: #1f2a37; margin: 4px 0 2px; border-bottom: 1px solid #c9ccd0; display: inline-block; padding: 0 24px 4px; }
.sub { font-size: 11pt; color: #525c69; margin: 6px 0; }
.body { font-size: 12.5pt; line-height: 1.6; margin: 8px 14px; }
.course { font-size: 18pt; font-weight: bold; color: #353493; margin: 4px 0; }
.grade { font-size: 14pt; color: #a8281f; }
.foot-t { margin-top: 38px; }
.foot-t td { vertical-align: bottom; }
.qr-cell { width: 34%; text-align: left; }
.qr { width: 104px; height: 104px; display: block; }
.meta-cell { width: 28%; text-align: center; }
.sign-cell { width: 38%; text-align: center; }
.sign-space { height: 46px; }
.sign-line { border-top: 1px solid #1f2a37; width: 80%; margin: 0 auto 4px; }
.signer { font-size: 11pt; font-weight: bold; }
.small { font-size: 8pt; color: #525c69; line-height: 1.45; font-family: Arial, sans-serif; }
.url { word-break: break-all; }
.no { font-size: 10.5pt; font-weight: bold; font-family: Arial, sans-serif; }
.void { color: #c21b16; border: 3px solid #c21b16; font: bold 20pt Arial, sans-serif; padding: 6px; margin-bottom: 10px; }
.toolbar { position: sticky; top: 0; background: #353493; color: #fff; padding: 10px 16px; font: 13px Arial, sans-serif; display: flex; gap: 12px; align-items: center; z-index: 5; }
.toolbar button { background: #fff; color: #353493; border: 0; border-radius: 6px; padding: 7px 14px; font-weight: bold; cursor: pointer; }
@media screen { body { background: #e9ecef; } .page { background: #fff; width: 210mm; margin: 16px auto; padding: 12mm; box-shadow: 0 2px 10px rgba(0,0,0,.15); } }
@media print { .toolbar { display: none; } }
</style></head><body>
${toolbar ? `<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button><span>A4 portrait. In the print dialog turn on “Background graphics”.</span></div>` : ''}
${list.map((c) => page(c, logo)).join('\n')}
</body></html>`;
}
