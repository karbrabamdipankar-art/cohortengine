// Batch Final Report → one self-contained HTML document (A4, print-ready).
// Kept to simple tables/blocks so both browsers ("Save as PDF") and Google's HTML→PDF converter render it well.

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dt = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : esc(v); };
const tm = (v) => { if (!v) return ''; const d = new Date(v); return isNaN(d) ? '' : d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }); };
const dtm = (v) => { if (!v) return ''; const d = new Date(v); return isNaN(d) ? esc(v) : `${dt(new Date(d.getTime() + 330 * 60000).toISOString())}, ${tm(v)} IST`; };
const nl = (v) => esc(v).replace(/\n/g, '<br>');
const pct = (v) => (v === null || v === undefined ? '—' : v + '%');

/**
 * d: result of api.reportData; opts: { draft, reportNo, logo (data URL), appUrl }
 */
export function renderReport(d, opts = {}) {
  const s = d.summary;
  const reportNo = opts.reportNo || 'DRAFT';
  const title = `Final Report · ${d.batch.code}`;
  const unitTitle = (n) => d.course.units.find((u) => String(u.seq) === String(n))?.title || `Unit ${n}`;
  const held = d.days.filter((x) => x.status === 'Held');
  let n = 0;
  const sec = (name, body, opt = {}) => `<div class="section${opt.newPage ? ' np' : ''}"><h2>${++n}. ${esc(name)}</h2>${body}</div>`;
  const kv = (rows) => `<table class="kv">${rows.filter((r) => r[1] !== undefined && r[1] !== null && r[1] !== '').map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</table>`;
  const table = (head, rows, cls = '') => `<table class="grid ${cls}"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${head.length}" class="muted">None</td></tr>`}</tbody></table>`;

  const ext = d.course.external;
  const sections = [];

  /* 1. At a glance */
  sections.push(sec('Batch at a glance', table(['Measure', 'Target / planned', 'Actual'], [
    `<tr><td>Students</td><td>${s.target}</td><td>Enrolled ${s.enrolled} · ${s.training_over ? `completed ${s.completed}` : `on track ${s.on_track} (training in progress)`} · dropped out ${s.dropped}</td></tr>`,
    `<tr><td>Training days</td><td>${s.days_planned}</td><td>Held ${s.days_held}${s.days_cancelled ? ` · cancelled ${s.days_cancelled}` : ''}</td></tr>`,
    `<tr><td>Units of the course</td><td>${s.units_planned}</td><td>Covered ${s.units_covered}</td></tr>`,
    `<tr><td>Training hours</td><td>${s.days_planned * Number(d.course.hours_per_day || 0) || '—'}</td><td>${s.hours || '—'}</td></tr>`,
    `<tr><td>Average attendance</td><td>Minimum ${d.course.min_attendance_pct}%</td><td>${pct(s.avg_attendance)}${s.below_min ? ` · ${s.below_min} below minimum` : ''}</td></tr>`,
    d.course.kit.length ? `<tr><td>Kits distributed</td><td>${s.enrolled}</td><td>${s.kits_issued}</td></tr>` : '',
    ...s.external.map((x) => `<tr><td>${esc(x.name)}</td><td>${s.enrolled}</td><td>${x.kind === 'course' ? `Enrolled ${x.done} · completed ${x.completed}` : `Taken ${x.done}`}</td></tr>`),
    `<tr><td>Placement support given</td><td>—</td><td>${s.support_sessions} entries · ${s.placed} placed / self-employed</td></tr>`,
    `<tr><td>Class photos (evidence)</td><td>${d.min_photos} per day</td><td>${s.photos}</td></tr>`,
    `<tr><td>Gender</td><td>—</td><td>${Object.entries(s.gender).map(([g, c]) => `${esc(g)} ${c}`).join(' · ')}</td></tr>`
  ])));

  /* 2. Context */
  sections.push(sec('Project context', kv([
    ['Project', esc(d.project.name)], ['Reference', `${esc(d.project.ref_no)}${d.project.ref_date ? ' dated ' + dt(d.project.ref_date) : ''}`],
    ['Funded by', esc(d.project.funder)], ['Objective', nl(d.project.description)],
    ['Course', `${esc(d.course.name)} (${esc(d.course.duration_days)} days${d.course.hours_per_day ? ', ' + esc(d.course.hours_per_day) + ' hours/day' : ''})`],
    ['About the course', nl(d.course.description)]
  ]) + `<p class="sub">Course units</p><ol class="units">${d.course.units.map((u) => `<li>${esc(u.title)}</li>`).join('')}</ol>`));

  /* 3. Venue & team */
  sections.push(sec('Venue & team', kv([
    ['Centre / Employment Exchange', `${esc(d.centre.code)} — ${esc(d.centre.name)}`], ['District', esc(d.centre.district)],
    ['Venue', esc(d.batch.venue)], ['Address', nl(d.notes.venue_address || d.centre.address)],
    ['Location (GPS)', d.centre.lat ? `${esc(d.centre.lat)}, ${esc(d.centre.lng)}` : ''],
    ['Exchange officer coordinated with', esc(d.notes.ee_officer || d.centre.contact_person)],
    ['Timing', `${esc(d.batch.start_time)}–${esc(d.batch.end_time)} · ${esc(d.batch.working_days)}`],
    ['Support staff', nl(d.notes.support_staff)]
  ]) + table(['Trainer', 'Role', 'Qualifications', 'Experience'], d.trainers.map((t, i) => `<tr><td>${esc(t.name)}</td><td>${i === 0 ? 'Lead trainer' : 'Assistant'}</td><td>${nl(t.qualifications)}</td><td>${t.experience_years ? esc(t.experience_years) + ' years' : ''}</td></tr>`))));

  /* 4. Schedule planned vs actual */
  sections.push(sec('Training schedule: planned vs. actual', table(['Day', 'Date', 'Units planned', 'Units delivered', 'Trainer', 'Trainer in / out', 'Status'], d.days.map((x) => `<tr>
      <td>${x.day_no}</td><td>${dt(x.date)}</td><td>${x.planned_units.join(', ')}</td><td>${x.covered_units.join(', ') || '—'}</td>
      <td>${esc(x.trainer?.name || '')}</td><td>${x.checkin ? `${tm(x.checkin.in_at)}${x.checkin.out_at ? '–' + tm(x.checkin.out_at) : ''}${x.checkin.in_m !== '' && x.checkin.in_m !== undefined ? `<br><span class="muted">${esc(x.checkin.in_m)} m from centre</span>` : ''}` : '—'}</td>
      <td>${esc(x.status)}${x.notes ? `<br><span class="muted">${esc(x.notes)}</span>` : ''}</td></tr>`), 'small')));

  /* 5. Participant register */
  sections.push(sec('Participant register', table(['#', 'Name', 'Gender', 'Age', 'Exchange reg. no.', 'ID', 'Qualification', 'Phone', 'District', 'Category', 'Attendance', 'Status', 'Kit'],
    d.students.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${esc(p.gender)}</td><td>${esc(p.age)}</td><td>${esc(p.ee_reg_no)}</td>
      <td>${esc(p.id_type)}${p.id_masked ? '<br>' + esc(p.id_masked) : ''}</td><td>${esc(p.qualification)}</td><td>${esc(p.phone)}</td><td>${esc(p.district)}</td><td>${esc(p.category)}</td>
      <td>${pct(p.pct)}</td><td>${p.enrol_status === 'dropped' ? 'Dropped out' : p.completed ? 'Completed' : !s.training_over ? (p.on_track ? 'In training' : 'In training (below minimum)') : 'Below minimum'}</td><td>${p.kit?.status === 'issued' ? '✓' : p.kit ? '✗' : '—'}</td></tr>`), 'small') +
    '<p class="muted">ID numbers are shown masked; full numbers are held encrypted and available on request.</p>', { newPage: true }));

  /* 6. Attendance register */
  const regHead = ['Name'].concat(d.days.map((x) => `D${x.day_no}`)).concat(['Present', '%']);
  sections.push(sec('Attendance register', table(regHead, d.students.map((p) => `<tr><td class="nm">${esc(p.name)}</td>${p.marks.map((m) => `<td class="mk ${m || 'none'}">${m || '·'}</td>`).join('')}<td>${p.present}/${p.days}</td><td>${pct(p.pct)}</td></tr>`)
    .concat([`<tr class="tot"><td>Present that day</td>${d.days.map((x) => `<td>${x.marked ? x.present : '·'}</td>`).join('')}<td></td><td></td></tr>`]), 'register') +
    `<p class="muted">P present · L late (counted as present) · A absent. Dates: ${d.days.map((x) => `D${x.day_no} ${dt(x.date)}`).join(' · ')}.</p>`, { newPage: true }));

  /* 7. Daily log with photos */
  sections.push(sec('Daily session log with photo evidence', d.days.map((x) => `<div class="day">
      <h3>Day ${x.day_no} · ${dt(x.date)} · ${esc(x.status)}</h3>
      ${kv([
        ['Units covered', x.covered_units.map((u) => `${esc(u)}. ${esc(unitTitle(u))}`).join('<br>')],
        ['Attendance', x.marked ? `${x.present} present of ${x.marked} marked` : ''],
        ['Trainer', esc(x.trainer?.name || '')],
        ['Summary', nl(x.report?.summary)], ['Issues', nl(x.report?.issues)], ['Materials', nl(x.report?.materials)],
        ['Report submitted', x.report?.submitted_at ? dtm(x.report.submitted_at) : '']
      ])}
      ${x.photos.length ? `<table class="photos"><tr>${x.photos.slice(0, 4).map((p) => `<td>${p.thumb ? `<img src="${p.thumb}" alt="">` : '<div class="nophoto">photo in Drive</div>'}<div class="cap">${dtm(p.taken_at)}${p.lat ? `<br>${esc(p.lat)}, ${esc(p.lng)}` : ''}${p.distance_m !== '' && p.distance_m !== undefined ? ` · ${esc(p.distance_m)} m` : ''}</div></td>`).join('')}${'<td></td>'.repeat(Math.max(0, 4 - x.photos.length))}</tr></table>${x.photos.length > 4 ? `<p class="muted">+${x.photos.length - 4} more photo(s) in Annexure A.</p>` : ''}` : '<p class="muted">No photos.</p>'}
    </div>`).join(''), { newPage: true }));

  /* 8. Learning delivery */
  sections.push(sec('Learning delivery: unit coverage', table(['#', 'Unit', 'Delivered on'], d.units_coverage.map((u) => `<tr><td>${esc(u.seq)}</td><td>${esc(u.title)}</td><td>${u.dates.length ? u.dates.map(dt).join(', ') : '<b>Not recorded</b>'}</td></tr>`))));

  /* 9. Kits */
  if (d.course.kit.length) {
    sections.push(sec('Kit distribution', `<p>Each participant receives: ${d.course.kit.map((k) => `${esc(k.qty)} × ${esc(k.name)}`).join(', ')}.</p>` +
      table(['#', 'Name', 'Status', 'Date', 'Acknowledgement'], d.students.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name)}</td>
        <td>${p.kit?.status === 'issued' ? 'Received' : p.kit?.status === 'not_issued' ? 'Not issued: ' + esc(p.kit.reason) : 'Not recorded'}</td>
        <td>${p.kit?.issued_on ? dt(p.kit.issued_on) : ''}</td>
        <td>${p.kit?.ack_type === 'signature' && p.kit.ack_data ? `<img class="sig" src="${p.kit.ack_data}" alt="signature">` : p.kit?.ack_type === 'tick' ? 'Confirmed by trainer' : ''}</td></tr>`)) +
      `<p>Total kits distributed: <b>${s.kits_issued}</b> of ${s.enrolled} participants.</p>`, { newPage: true }));
  }

  /* 10-11. External tests and courses + support */
  ext.forEach((x) => {
    const key = `${x.kind}|${x.name}`;
    const head = x.kind === 'course' ? ['#', 'Name', 'Status', 'Date', 'Certificate ref.', 'Reason (if not)'] : ['#', 'Name', 'Status', 'Date', 'Score', 'Result', 'Recommendation', 'Reason (if not)'];
    sections.push(sec(x.kind === 'course' ? `${x.name} (online course)` : `${x.name}`, table(head, d.students.map((p, i) => {
      const r = p.results[key] || {};
      return x.kind === 'course'
        ? `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${esc(r.status || 'Not recorded')}</td><td>${r.date ? dt(r.date) : ''}</td><td>${esc(r.certificate_ref)}</td><td>${esc(r.reason)}</td></tr>`
        : `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${esc(r.status || 'Not recorded')}</td><td>${r.date ? dt(r.date) : ''}</td><td>${esc(r.score)}</td><td>${esc(r.result)}</td><td>${esc(r.recommendation)}</td><td>${esc(r.reason)}</td></tr>`;
    }), 'small')));
  });
  const supportRows = d.students.flatMap((p) => p.support.map((r) => `<tr><td>${esc(p.name)}</td><td>${dt(r.date)}</td><td>${esc(r.type)}</td><td>${esc(r.employer)}</td><td>${nl(r.details)}</td><td>${esc(r.outcome)}</td></tr>`));
  const plRows = (d.placements || []).map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.type)}</td><td>${esc(x.employer || '')}</td><td>${esc(x.role || '')}</td><td>${x.salary_monthly ? '₹' + Number(x.salary_monthly).toLocaleString('en-IN') : ''}</td><td>${dt(x.joining_date)}</td><td>${esc(x.status)}</td></tr>`);
  sections.push(sec('Placement support', (plRows.length ? `<p><b>Placements recorded: ${plRows.length}</b></p>` + table(['Name', 'Type', 'Employer / business', 'Role', 'Monthly income', 'Joined', 'Status'], plRows, 'small') + '<p class="muted" style="margin-top:10px">Support given</p>' : '') + table(['Name', 'Date', 'Support', 'Employer', 'Details', 'Outcome'], supportRows, 'small')));

  /* Certification */
  sections.push(sec('Assessment & certification', `<p>Certificates for this course are issued by ${d.course.certificate_issuer === 'External' ? esc(d.course.certificate_body || 'an external body') : esc(d.org.name || 'the training organisation')}. ${s.training_over ? `Participants meeting the minimum attendance of ${d.course.min_attendance_pct}% and completing the course: <b>${s.completed}</b>.` : `Training is still in progress; ${s.on_track} participant(s) are currently at or above the ${d.course.min_attendance_pct}% attendance minimum.`}</p>
    ${d.students.some((p) => p.assessment || p.certificate)
      ? `<p>Final assessment: <b>${d.students.filter((p) => p.assessment?.result === 'Pass').length}</b> passed, ${d.students.filter((p) => p.assessment?.result === 'Fail').length} failed, ${d.students.filter((p) => p.assessment?.result === 'Absent').length} absent. Certificates issued: <b>${d.students.filter((p) => p.certificate).length}</b>.</p>` + table(['Name', 'Final assessment', 'Score', 'Result', 'Grade', 'Certificate no.', 'Issued on'], d.students.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.assessment?.name || '')}</td><td>${p.assessment && p.assessment.pct !== null ? p.assessment.pct + '%' : ''}</td><td>${esc(p.assessment?.result || '')}</td><td>${esc(p.assessment?.grade || '')}</td><td>${esc(p.certificate?.cert_no || '')}</td><td>${p.certificate ? dt(p.certificate.issued_on) : ''}</td></tr>`), 'small')
      : '<p class="muted">No assessment results or certificates recorded yet.</p>'}`));

  /* Drop-outs */
  const drops = d.students.filter((p) => p.enrol_status === 'dropped');
  const flagged = d.students.filter((p) => p.enrol_status !== 'dropped' && p.followups.length);
  sections.push(sec('Drop-outs, absentees & follow-up', table(['Name', 'Last day', 'Reason', 'Follow-up attempts'], drops.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.left_on ? dt(p.left_on) : ''}</td><td>${esc(p.dropout_reason)}</td><td>${p.followups.map((f) => `${dt(f.date)} · ${esc(f.mode)}: ${esc(f.outcome)}`).join('<br>') || '—'}</td></tr>`)) +
    (flagged.length ? `<p class="sub">Follow-ups with continuing participants</p>` + table(['Name', 'Follow-ups'], flagged.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.followups.map((f) => `${dt(f.date)} · ${esc(f.mode)}: ${esc(f.outcome)}`).join('<br>')}</td></tr>`)) : '')));

  const fbBlocks = (d.feedback || []).filter((f) => f.responses).map((f) => `<p><b>${esc(f.form)}</b>: ${f.responses} of ${s.enrolled} participant(s) answered${f.score !== null ? `; average rating <b>${f.score.toFixed(1)} / 5</b>` : ''}.</p>` +
    table(['Question', 'Result'], f.questions.filter((q) => q.type !== 'text').map((q) => `<tr><td>${esc(q.text)}</td><td>${q.type === 'rating' ? (q.avg === null ? '—' : q.avg.toFixed(1) + ' / 5') : q.type === 'yesno' ? (q.yes + q.no ? Math.round(q.yes * 100 / (q.yes + q.no)) + '% yes (' + q.yes + ' of ' + (q.yes + q.no) + ')' : '—') : q.options.map((o) => esc(o.label) + ': ' + o.count).join(', ')}</td></tr>`), 'small') +
    f.questions.filter((q) => q.type === 'text' && q.texts.length).map((q) => `<p class="muted" style="margin-bottom:2px">${esc(q.text)}</p><ul>${q.texts.slice(0, 8).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`).join('')).join('');
  sections.push(sec('Participant feedback', (fbBlocks || '') + (d.notes.feedback_summary ? `<p>${nl(d.notes.feedback_summary)}</p>` : '') || '<p class="muted">No feedback collected.</p>'));
  const cmp = d.complaints || [];
  sections.push(sec('Complaints & grievances',
    (cmp.length ? table(['Ticket', 'Date', 'Category', 'Status', 'Resolution'], cmp.map((c) => `<tr><td>${esc(c.ticket_no)}</td><td>${dt(c.date)}</td><td>${esc(c.category)}</td><td>${esc(c.status)}</td><td>${esc(c.resolution)}${c.resolved_at ? `<br><span class="muted">${dtm(c.resolved_at)}</span>` : ''}</td></tr>`)) : '') +
    (d.notes.complaints_summary ? `<p>${nl(d.notes.complaints_summary)}</p>` : cmp.length ? '' : '<p>No complaints or grievances were raised during this batch.</p>')));
  sections.push(sec('Outcomes, observations & recommendations', kv([
    ['Outcomes & observations', nl(d.notes.observations) || '<span class="muted">Not written</span>'],
    ['Challenges & how they were handled', nl(d.notes.challenges)],
    ['Recommendations', nl(d.notes.recommendations)]
  ])));

  /* Billing reference */
  if ((d.billing || []).length) {
    sections.push(sec('Billing reference', table(['Bill no.', 'Bill date', 'Particulars', 'Amount', 'Submitted'],
      d.billing.map((x) => `<tr><td>${esc(x.bill_no)}</td><td>${dt(x.bill_date)}</td><td>${esc(x.description)}</td><td>₹${Number(x.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td><td>${x.submitted_on ? dt(x.submitted_on) : ''}</td></tr>`))));
  }

  /* Declaration */
  sections.push(sec('Declaration & sign-off', `<p>We certify that the information in this report is true and correct, that the training was conducted as described, and that the attendance records, photographs and acknowledgements were captured at the time through CohortEngine.</p>
    <table class="sign"><tr>
      <td><div class="line"></div>${esc(d.trainers[0]?.name || 'Lead trainer')}<br><span class="muted">Lead trainer</span></td>
      <td><div class="line"></div>Centre coordinator<br><span class="muted">${esc(d.centre.code)}</span></td>
      <td><div class="line"></div>${esc(d.org.signatory_name || 'Authorized signatory')}<br><span class="muted">${esc(d.org.signatory_designation || 'Authorized Signatory')}, ${esc(d.org.name)}</span></td>
    </tr><tr><td colspan="3"><div class="line" style="width:45%"></div>Countersigned: Employment Exchange officer (optional)<br><span class="muted">${esc(d.notes.ee_officer)}</span></td></tr></table>
    <p class="muted">Date: ____________ &nbsp; Place: ____________</p>`, { newPage: true }));

  /* Annexures */
  const allPhotos = d.days.flatMap((x) => x.photos.map((p) => ({ ...p, day: x.day_no })));
  const gallery = allPhotos.length ? `<table class="photos gallery">${chunk(allPhotos, 3).map((row) => `<tr>${row.map((p) => `<td>${p.thumb ? `<img src="${p.thumb}" alt="">` : '<div class="nophoto">photo in Drive</div>'}<div class="cap">Day ${p.day} · ${dtm(p.taken_at)}${p.lat ? `<br>${esc(p.lat)}, ${esc(p.lng)}` : ''}</div></td>`).join('')}${'<td></td>'.repeat(3 - row.length)}</tr>`).join('')}</table><p class="muted">Full-resolution, stamped originals are stored in the batch’s Google Drive folder.</p>` : '<p class="muted">No photos.</p>';
  const annexA = `<div class="section np"><h2>Annexure A · Photo gallery (${allPhotos.length})</h2>${gallery}</div>`;
  const annexB = `<div class="section"><h2>Annexure B · Completeness check at generation</h2>${table(['Check', 'Level', 'Status'], d.checks.map((c) => `<tr><td>${esc(c.label)}</td><td>${esc(c.level)}</td><td>${c.ok ? '✓ Complete' : `✗ ${c.count} item(s): ${esc(c.problems.slice(0, 5).join('; '))}${c.count > 5 ? '…' : ''}`}</td></tr>`))}${opts.exceptions ? `<p><b>${esc(opts.exceptions)}</b></p>` : ''}</div>`;

  const contents = sections.map((x) => x.match(/<h2>(.*?)<\/h2>/)[1]).concat(['Annexure A · Photo gallery', 'Annexure B · Completeness check']);

  const cover = `<div class="cover">
    ${opts.draft ? '<div class="draft">DRAFT — not for submission</div>' : ''}
    ${opts.logo ? `<img class="logo" src="${opts.logo}" alt="">` : ''}
    <div class="org">${esc(d.org.name)}</div><div class="tag">${esc(d.org.tagline)}</div>
    <h1>Final Report</h1>
    <div class="ptitle">${esc(d.project.name)}</div>
    ${kv([
      ['Batch', esc(d.batch.code)], ['Centre', `${esc(d.centre.name)} (${esc(d.centre.district)})`], ['Course', esc(d.course.name)],
      ['Training dates', `${dt(d.batch.start_date)} – ${dt(d.batch.end_date)}`], ['Project reference', esc(d.project.ref_no)],
      ['Submitted to', nl(d.project.funder_address || d.project.funder)], ['Report no.', esc(reportNo)], ['Generated', dtm(d.generated_at)]
    ])}
    <div class="from">${esc(d.org.name)} · ${esc(d.org.address)}${d.org.phone ? ' · ' + esc(d.org.phone) : ''}${d.org.email ? ' · ' + esc(d.org.email) : ''}</div>
  </div>`;

  const toc = `<div class="section np"><h2>Contents</h2><ol class="toc">${contents.map((c) => `<li>${c.replace(/^\d+\.\s*/, '')}</li>`).join('')}</ol></div>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>
    ${opts.toolbar ? '<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button><span>Use A4, portrait. In the print dialog choose “Save as PDF”.</span></div>' : ''}
    ${cover}${toc}${sections.join('')}${annexA}${annexB}
    <div class="foot">${esc(reportNo)} · ${esc(d.batch.code)} · ${esc(d.org.name)} · generated by CohortEngine ${esc(d.version)}${opts.draft ? ' · DRAFT' : ''}</div>
  </body></html>`;
}

function chunk(a, n) { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; }

const CSS = `
@page { size: A4; margin: 14mm 12mm 16mm; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #222; margin: 0; }
h1 { font-size: 26pt; margin: 18px 0 6px; color: #1e1b6e; }
h2 { font-size: 13pt; color: #1e1b6e; border-bottom: 2px solid #a8281f; padding-bottom: 3px; margin: 18px 0 8px; }
h3 { font-size: 10.5pt; margin: 10px 0 4px; color: #333; }
.section { margin-bottom: 8px; }
.np { page-break-before: always; }
.day { page-break-inside: avoid; border-top: 1px solid #ddd; padding-top: 4px; }
table { border-collapse: collapse; width: 100%; margin: 4px 0 8px; }
.grid th, .grid td { border: 1px solid #c9ccd0; padding: 4px 5px; text-align: left; vertical-align: top; }
.grid th { background: #eef2f4; font-weight: bold; }
.small td, .small th { font-size: 8.5pt; }
.kv th { width: 30%; text-align: left; vertical-align: top; padding: 3px 8px 3px 0; color: #525c69; font-weight: normal; }
.kv td { padding: 3px 0; vertical-align: top; }
.register td, .register th { font-size: 7.5pt; padding: 2px 3px; text-align: center; }
.register .nm { text-align: left; white-space: nowrap; }
.mk.P { background: #dff3e4; } .mk.L { background: #fff1d6; } .mk.A { background: #ffe3e2; font-weight: bold; }
.tot td { font-weight: bold; background: #f5f7f8; }
.photos { table-layout: fixed; }
.photos td { width: 25%; vertical-align: top; padding: 3px; border: 0; }
.gallery td { width: 33%; }
.photos img { width: 100%; border: 1px solid #ccc; }
.nophoto { height: 90px; border: 1px dashed #bbb; color: #999; font-size: 8pt; text-align: center; padding-top: 38px; }
.cap { font-size: 7pt; color: #666; }
.sig { height: 30px; }
.muted { color: #828b95; font-size: 8.5pt; }
.sub { font-weight: bold; margin: 8px 0 2px; }
ol.units, ol.toc { margin: 4px 0 0 18px; padding: 0; }
ol.toc li { padding: 3px 0; }
.cover { text-align: left; padding-top: 30px; }
.cover .logo { width: 120px; }
.cover .org { font-size: 15pt; font-weight: bold; margin-top: 8px; }
.cover .tag { color: #a8281f; font-size: 9pt; letter-spacing: 1px; text-transform: uppercase; }
.cover .ptitle { font-size: 14pt; margin-bottom: 18px; color: #333; }
.cover .kv th { width: 28%; }
.cover .from { margin-top: 40px; font-size: 9pt; color: #525c69; border-top: 1px solid #ddd; padding-top: 8px; }
.draft { border: 3px solid #ff5752; color: #ff5752; font-weight: bold; font-size: 16pt; padding: 8px 12px; display: table; margin-bottom: 16px; }
.cover .logo { display: block; }
.sign td { width: 33%; padding: 36px 10px 6px 0; vertical-align: bottom; border: 0; }
.sign .line { border-top: 1px solid #333; width: 90%; margin-bottom: 4px; }
.foot { position: fixed; bottom: 0; left: 0; right: 0; font-size: 7.5pt; color: #828b95; text-align: center; }
.toolbar { position: sticky; top: 0; background: #1e1b6e; color: #fff; padding: 10px 16px; font-size: 13px; z-index: 5; }
.toolbar button { background: #29ad49; color: #fff; border: 0; border-radius: 8px; padding: 8px 14px; font-weight: bold; margin-right: 12px; cursor: pointer; }
@media screen { body { background: #e9ebf0; } .cover, .section { background: #fff; max-width: 186mm; margin: 0 auto; padding: 10mm 12mm; } .section { margin-top: 6px; } .foot { display: none; } }
@media print { .toolbar { display: none; } }
`;

/** Opens the report in a new window with a Print button. Must be called from a click handler (pop-up rules). */
export function openPrintable(html) {
  const w = window.open('', '_blank');
  if (!w) throw new Error('Your browser blocked the report window. Allow pop-ups for this site and try again.');
  w.document.open();
  w.document.write(html);
  w.document.close();
  return w;
}

/** Loads the logo as a data URL so the report is fully self-contained. */
export async function logoDataUrl(src = 'assets/logo.png') {
  try {
    const blob = await (await fetch(src)).blob();
    return await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(blob); });
  } catch (_) { return ''; }
}
