// Batch tabs for phase 1c: Kits, Results (external tests/courses), Follow-ups & placement support.
import { h, clear, pill, fmtDate, toast, confirmDialog, formDialog, spinner, emptyState } from '../ui.js?v=0.10.0';
import { icon } from '../icons.js?v=0.10.0';
import { api } from '../api.js?v=0.10.0';
import { can } from '../state.js?v=0.10.0';
import { signatureDialog } from '../signature.js?v=0.10.0';
import { parseTable } from './studentImport.js?v=0.10.0';

const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const loading = (body, text) => clear(body).append(h('div', { style: { padding: '20px' } }, spinner(), ' ' + text));
const failed = (body, e) => clear(body).append(emptyState('Could not load', e.message));
const table = (head, rows) => h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
  h('thead', null, h('tr', null, head.map((t) => h('th', null, t)))), h('tbody', null, rows))));

/* ====================================================================== */
/* Kits                                                                   */
/* ====================================================================== */
export async function kitsTab(body, batchId) {
  loading(body, 'Loading kits…');
  let d;
  try { d = await api.kitBatch(batchId); } catch (e) { failed(body, e); return; }
  draw();

  function draw() {
    clear(body);
    if (!d.kit.length) { body.append(h('div', { class: 'card' }, emptyState('This course has no kit', 'Add kit items on the course (Courses → Kit given to each student).'))); return; }
    const issued = d.students.filter((s) => s.kit?.status === 'issued').length;
    const selected = new Set();
    const pending = d.students.filter((s) => s.kit?.status !== 'issued' && s.enrol_status === 'active');
    body.append(
      h('div', { class: 'stock-chips' },
        h('span', { class: 'muted', style: { marginRight: '4px' } }, 'Centre stock:'),
        d.stock.map((s) => pill(`${s.name}: ${s.balance}`, s.balance < s.qty_per_student ? 'red' : s.balance < s.qty_per_student * pending.length ? 'orange' : 'green'))),
      h('div', { class: 'muted', style: { marginBottom: '10px' } }, `Kit per student: ${d.kit.map((k) => `${k.qty} × ${k.name}`).join(', ')}. Issued to ${issued} of ${d.students.length}.`));
    const issueSelected = h('button', { class: 'btn btn-green', disabled: true, onclick: () => issue([...selected], 'tick') }, 'Issue to selected');
    const updateBtn = () => { issueSelected.disabled = !selected.size; issueSelected.textContent = selected.size ? `Issue to ${selected.size} selected (tick)` : 'Issue to selected'; };
    const all = h('input', { type: 'checkbox', class: 'row-check', title: 'Select all pending', disabled: !d.can_issue || !pending.length, onchange: (e) => {
      body.querySelectorAll('input[data-sid]').forEach((cb) => { cb.checked = e.target.checked; e.target.checked ? selected.add(cb.dataset.sid) : selected.delete(cb.dataset.sid); });
      updateBtn();
    } });
    const rows = d.students.map((s) => {
      const k = s.kit;
      const canPick = d.can_issue && k?.status !== 'issued' && s.enrol_status === 'active';
      const cb = canPick ? h('input', { type: 'checkbox', class: 'row-check', dataset: { sid: s.student_id }, onchange: (e) => { e.target.checked ? selected.add(s.student_id) : selected.delete(s.student_id); updateBtn(); } }) : null;
      return h('tr', { style: { cursor: 'default' } },
        h('td', null, cb),
        h('td', null, h('b', null, s.name), h('div', { class: 'cell-sub' }, s.phone + (s.enrol_status === 'dropped' ? ' · dropped out' : ''))),
        h('td', null, k?.status === 'issued' ? pill('Issued', 'green') : k?.status === 'not_issued' ? pill('Not issued', 'red') : pill('Pending', 'grey'),
          k?.status === 'not_issued' ? h('div', { class: 'cell-sub' }, k.reason) : null),
        h('td', { class: 'muted' }, k?.issued_on ? fmtDate(k.issued_on) : ''),
        h('td', null, k?.ack_type === 'signature' && k.ack_data ? h('img', { class: 'sig-img', src: k.ack_data, alt: `Signature of ${s.name}` }) : k?.ack_type === 'tick' ? h('span', { class: 'muted' }, 'Confirmed by trainer') : ''),
        h('td', { style: { textAlign: 'right', whiteSpace: 'nowrap' } }, canPick ? [
          h('button', { class: 'btn btn-light btn-sm', onclick: () => sign(s) }, 'Issue + sign'), ' ',
          h('button', { class: 'btn btn-text btn-sm', onclick: () => notIssued(s) }, 'Not issued…')
        ] : null));
    });
    body.append(table([all, 'Student', 'Kit', 'Issued on', 'Acknowledgement', ''], rows));
    if (d.can_issue && pending.length) body.append(h('div', { style: { marginTop: '12px', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } }, issueSelected,
      h('span', { class: 'muted', style: { fontSize: '12px' } }, '“Issue + sign” takes the student’s signature on screen. Ticking several confirms on their behalf.')));
  }

  async function sign(s) {
    const data = await signatureDialog({ title: `Kit received: ${s.name}`, text: `I have received my kit: ${d.kit.map((k) => `${k.qty} × ${k.name}`).join(', ')}. Please sign below.` });
    if (data) issue([s.student_id], 'signature', data);
  }

  async function issue(ids, ack, sig, allowNegative = false) {
    try {
      d = await api.kitIssue({ batch_id: batchId, student_ids: ids, ack_type: ack, ack_data: sig || '', date: today(), allow_negative: allowNegative });
      toast(`Kit issued to ${ids.length}`, 'success'); draw();
    } catch (e) {
      if (e.code === 'stock') {
        if (await confirmDialog({ title: 'Not enough stock recorded', text: e.message + ' Issue anyway? (Record the stock received on the Kits & inventory page to keep counts right.)', okLabel: 'Issue anyway' })) issue(ids, ack, sig, true);
      } else toast(e.message, 'error');
    }
  }

  async function notIssued(s) {
    const v = await formDialog({ title: `Kit not issued: ${s.name}`, okLabel: 'Save', fields: [{ key: 'reason', label: 'Reason', required: true, placeholder: 'e.g. absent on kit day, dropped out' }] });
    if (!v) return;
    try { d = await api.kitNotIssued({ batch_id: batchId, student_id: s.student_id, reason: v.reason }); draw(); } catch (e) { toast(e.message, 'error'); }
  }
}

/* ====================================================================== */
/* Results: external tests & courses                                      */
/* ====================================================================== */
const STATUS_PILL = { Taken: 'green', Completed: 'green', Enrolled: 'blue', Exempt: 'grey', 'Not taken': 'red', 'Not enrolled': 'red' };

export async function resultsTab(body, batchId) {
  loading(body, 'Loading results…');
  let d;
  try { d = await api.externalBatch(batchId); } catch (e) { failed(body, e); return; }
  draw();

  function draw() {
    clear(body);
    if (!d.items.length) { body.append(h('div', { class: 'card' }, emptyState('No external tests or courses', 'Link them on the course (Courses → Linked external tests & courses).'))); return; }
    for (const item of d.items) {
      const key = item.kind + '|' + item.name;
      const done = d.students.filter((s) => ['Taken', 'Completed', 'Enrolled'].includes(s.results[key]?.status)).length;
      body.append(h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', margin: '6px 0 10px', flexWrap: 'wrap' } },
        h('h3', { style: { margin: 0, fontSize: '16px' } }, item.name), pill(item.kind === 'course' ? 'Online course' : 'Test', 'blue'),
        h('span', { class: 'muted' }, `${done} of ${d.students.length} ${item.kind === 'course' ? 'enrolled / completed' : 'taken'}`),
        h('span', { style: { flex: 1 } }),
        d.can_edit ? h('button', { class: 'btn btn-light btn-sm', onclick: () => importDialog(item) }, icon('reports', 14), 'Import results') : null));
      const head = item.kind === 'course' ? ['Student', 'Status', 'Date', 'Certificate ref.', ''] : ['Student', 'Status', 'Date', 'Score', 'Result', 'Recommendation', ''];
      body.append(table(head, d.students.map((s) => {
        const r = s.results[key] || {};
        const cells = item.kind === 'course'
          ? [h('td', null, r.certificate_ref || '')]
          : [h('td', null, r.score || ''), h('td', null, r.result || ''), h('td', { class: 'muted' }, r.recommendation || '')];
        return h('tr', { style: { cursor: 'default' } },
          h('td', null, h('b', null, s.name), s.enrol_status === 'dropped' ? h('div', { class: 'cell-sub' }, 'Dropped out') : null),
          h('td', null, r.status ? pill(r.status, STATUS_PILL[r.status] || 'grey') : pill('Not recorded', 'grey'), r.reason ? h('div', { class: 'cell-sub' }, r.reason) : null, r.source === 'import' ? h('div', { class: 'cell-sub' }, 'imported') : null),
          h('td', { class: 'muted' }, r.date ? fmtDate(r.date) : ''),
          cells,
          h('td', { style: { textAlign: 'right' } }, d.can_edit ? h('button', { class: 'btn btn-text btn-sm', onclick: () => edit(item, s, r) }, 'Edit') : null));
      })));
      body.append(h('div', { style: { height: '18px' } }));
    }
  }

  async function edit(item, s, r) {
    const statuses = d.statuses[item.kind];
    const fields = [
      { key: 'status', label: 'Status', type: 'select', required: true, options: statuses.map((x) => ({ value: x, label: x })), value: r.status || '' },
      { key: 'date', label: 'Date', type: 'date', value: r.date || '' }
    ].concat(item.kind === 'course'
      ? [{ key: 'certificate_ref', label: 'Certificate reference', value: r.certificate_ref || '' }]
      : [{ key: 'score', label: 'Score', value: r.score || '' }, { key: 'result', label: 'Result', value: r.result || '' }, { key: 'recommendation', label: 'Recommendation', value: r.recommendation || '' }])
      .concat([{ key: 'reason', label: 'Reason (if not taken / not enrolled)', value: r.reason || '' }]);
    const v = await formDialog({ title: `${item.name}: ${s.name}`, fields });
    if (!v) return;
    try { d = await api.externalSave({ batch_id: batchId, student_id: s.student_id, kind: item.kind, name: item.name, ...v }); toast('Saved', 'success'); draw(); }
    catch (e) { toast(e.message, 'error'); }
  }

  async function importDialog(item) {
    const v = await formDialog({
      title: `Import ${item.name} results`, okLabel: 'Check',
      text: 'Paste the export from the other platform (with its header row), or a CSV. Students are matched by registration no., phone or exact name. Recognised columns: name, phone/mobile, reg no, score, result, recommendation, date, status, completed, certificate.',
      fields: [{ key: 'text', label: 'Rows', type: 'textarea', required: true }]
    });
    if (!v) return;
    const rows = mapRows(parseTable(v.text));
    if (!rows.length) { toast('No rows found. Include the header row.', 'error'); return; }
    let rep;
    try { rep = await api.externalImport({ batch_id: batchId, kind: item.kind, name: item.name, rows }); } catch (e) { toast(e.message, 'error'); return; }
    const msg = [`${rep.matched.length} matched`, rep.unmatched.length && `${rep.unmatched.length} not found in this batch (${rep.unmatched.slice(0, 5).map((u) => u.label).join(', ')}${rep.unmatched.length > 5 ? '…' : ''})`,
      rep.duplicates.length && `${rep.duplicates.length} repeated`, rep.errors.length && `${rep.errors.length} with errors (${rep.errors.slice(0, 3).map((e) => `row ${e.row}: ${e.message}`).join('; ')})`].filter(Boolean).join(' · ');
    if (!rep.matched.length) { toast('Nothing matched: ' + msg, 'error'); return; }
    if (!(await confirmDialog({ title: `Import ${rep.matched.length} result(s)?`, text: msg, okLabel: 'Import' }))) return;
    try {
      await api.externalImport({ batch_id: batchId, kind: item.kind, name: item.name, rows, commit: true });
      d = await api.externalBatch(batchId); toast('Results imported', 'success'); draw();
    } catch (e) { toast(e.message, 'error'); }
  }
}

const COLS = [
  [/reg(istration)?\.?\s*(no|number)|exchange|ee\s*no/i, 'ee_reg_no'],
  [/student\s*id|^id$/i, 'student_id'],
  [/mobile|phone|contact/i, 'phone'],
  [/recommend|suggest|suitable\s*for|job\s*role/i, 'recommendation'],
  [/score|marks|percent/i, 'score'],
  [/result|grade|band|level/i, 'result'],
  [/certif/i, 'certificate_ref'],
  [/complet/i, 'completed'],
  [/status/i, 'status'],
  [/\bdate\b|taken\s*on/i, 'date'], // whole word: "Candidate" must not match
  [/name|candidate/i, 'name']
];
function mapRows(table) {
  if (table.length < 2) return [];
  const map = table[0].map((hd) => { for (const [re, f] of COLS) if (re.test(hd)) return f; return ''; });
  return table.slice(1).map((r) => {
    const o = {};
    map.forEach((f, i) => {
      if (!f || o[f]) return;
      let v = String(r[i] ?? '').trim();
      if (f === 'date') { const m = v.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/); if (m) v = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
      o[f] = v;
    });
    return o;
  }).filter((o) => Object.values(o).some(Boolean));
}

/* ====================================================================== */
/* Follow-ups & placement support                                         */
/* ====================================================================== */
export async function peopleTab(body, batchId) {
  loading(body, 'Loading…');
  let d;
  try { d = await api.peopleLog(batchId); } catch (e) { failed(body, e); return; }
  draw();

  function draw() {
    clear(body);
    const flagged = d.students.filter((s) => s.needs_followup);
    body.append(h('div', { class: 'form-note' + (flagged.length ? ' form-warn' : '') }, icon('info', 16),
      flagged.length ? `${flagged.length} student(s) need follow-up: dropped out, or absent 2+ days in a row. Log each call or visit; the Final Report lists these attempts.` : 'No one needs follow-up right now (dropped out, or absent 2+ days in a row).'));
    const rows = d.students.slice().sort((a, b) => Number(b.needs_followup) - Number(a.needs_followup) || a.name.localeCompare(b.name)).map((s) => h('tr', { style: { cursor: 'default' } },
      h('td', null, h('b', null, s.name), h('div', { class: 'cell-sub' }, s.phone)),
      h('td', null,
        s.enrol_status === 'dropped' ? pill('Dropped out', 'red') : s.absent_streak >= 2 ? pill(`Absent ${s.absent_streak} days`, 'orange') : pill('OK', 'green'),
        s.enrol_status === 'dropped' ? h('div', { class: 'cell-sub' }, s.reason) : s.last_present ? h('div', { class: 'cell-sub' }, 'Last present ' + fmtDate(s.last_present)) : null),
      h('td', null, s.followups.length ? h('div', { class: 'mini-log' }, s.followups.slice(0, 3).map((f) => h('div', null, `${fmtDate(f.date)} · ${f.mode}: ${f.outcome}`))) : h('span', { class: 'muted' }, '—')),
      h('td', null, s.support.length ? h('div', { class: 'mini-log' }, s.support.slice(0, 3).map((f) => h('div', null, `${fmtDate(f.date)} · ${f.type}${f.employer ? ' (' + f.employer + ')' : ''}`))) : h('span', { class: 'muted' }, '—')),
      h('td', { style: { textAlign: 'right', whiteSpace: 'nowrap' } },
        d.can_followup ? h('button', { class: 'btn btn-light btn-sm', onclick: () => followup(s) }, 'Log follow-up') : null, ' ',
        d.can_support ? h('button', { class: 'btn btn-text btn-sm', onclick: () => support(s) }, 'Add support') : null)));
    body.append(table(['Student', 'Status', 'Follow-ups', 'Placement support', ''], rows));
  }

  async function followup(s) {
    const v = await formDialog({
      title: `Follow-up: ${s.name}`, okLabel: 'Save',
      fields: [
        { key: 'date', label: 'Date', type: 'date', value: today(), required: true },
        { key: 'mode', label: 'How', type: 'select', required: true, options: d.followup_modes.map((x) => ({ value: x, label: x })) },
        { key: 'outcome', label: 'Outcome', required: true, placeholder: 'e.g. unwell, will return Monday' },
        { key: 'note', label: 'Notes', type: 'textarea' }
      ]
    });
    if (!v) return;
    try { d = await api.followupAdd({ batch_id: batchId, student_id: s.student_id, ...v }); toast('Follow-up logged', 'success'); draw(); } catch (e) { toast(e.message, 'error'); }
  }

  async function support(s) {
    const v = await formDialog({
      title: `Placement support: ${s.name}`, okLabel: 'Save',
      fields: [
        { key: 'date', label: 'Date', type: 'date', value: today(), required: true },
        { key: 'type', label: 'Type', type: 'select', required: true, options: d.support_types.map((x) => ({ value: x, label: x })) },
        { key: 'employer', label: 'Employer / organisation' },
        { key: 'details', label: 'Details', type: 'textarea' },
        { key: 'outcome', label: 'Outcome' }
      ]
    });
    if (!v) return;
    try { d = await api.supportAdd({ batch_id: batchId, student_id: s.student_id, ...v }); toast('Support logged', 'success'); draw(); } catch (e) { toast(e.message, 'error'); }
  }
}
