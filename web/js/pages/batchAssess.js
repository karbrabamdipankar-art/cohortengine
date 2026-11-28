// Batch tabs for 2a: Assessments (marks grid) and Certificates (eligibility, issue, print, file PDFs).
import { h, clear, pill, fmtDate, toast, confirmDialog, formDialog, spinner, emptyState } from '../ui.js?v=0.12.0';
import { api, saveBase64 } from '../api.js?v=0.12.0';
import { can } from '../state.js?v=0.12.0';
import { renderCertificates } from '../certificate.js?v=0.12.0';
import { logoDataUrl } from '../report.js?v=0.12.0';

const RESULT_PILL = { Pass: 'green', Fail: 'red', Absent: 'grey' };
const parseComps = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
  const [name, max] = x.split(':').map((y) => y.trim());
  return { name, max: Number(max) };
});
const compsText = (list) => (list || []).map((c) => `${c.name}:${c.max}`).join(', ');

/* ====================================================================== */
/* Assessments & marks                                                    */
/* ====================================================================== */
export function assessTab(body, batchId) {
  let d = null;
  let open = null; // assessment id whose marks grid is shown
  let showAll = false;
  load();

  async function load() {
    clear(body).append(h('div', { style: { padding: '20px' } }, spinner(), ' Loading assessments…'));
    try { d = await api.assessBatch(batchId); draw(); } catch (e) { clear(body).append(emptyState('Could not load', e.message)); }
  }

  async function edit(a) {
    const v = await formDialog({
      title: a ? `Edit ${a.name}` : 'New assessment', okLabel: 'Save',
      text: 'Components are parts of the test with their maximum marks, e.g. “Theory:50, Practical:30, Viva:20”. The latest Final or Re-test result decides certificate eligibility.',
      fields: [
        { key: 'name', label: 'Name', required: true, value: a?.name || 'Final assessment' },
        { key: 'type', label: 'Type', type: 'select', required: true, options: d.types.map((t) => ({ value: t, label: t })), value: a?.type || (d.has_final ? 'Re-test' : 'Final') },
        { key: 'date', label: 'Date', type: 'date', required: true, value: a?.date || d.batch.end_date || '' },
        { key: 'components', label: 'Components (name:max marks)', required: true, value: a ? compsText(a.components) : 'Theory:50, Practical:50' },
        { key: 'pass_pct', label: 'Pass mark (%)', type: 'number', value: a?.pass_pct ?? 40 },
        { key: 'assessor_type', label: 'Assessed by', type: 'select', options: [{ value: 'Internal', label: 'Our trainer / staff' }, { value: 'External', label: 'External assessor' }], value: a?.assessor_type || 'Internal' },
        { key: 'assessor_name', label: 'Assessor name', value: a?.assessor_name || '' }
      ]
    });
    if (!v) return;
    const comps = parseComps(v.components);
    if (comps.some((c) => !c.name || !(c.max > 0))) { toast('Write components like “Theory:50, Practical:50”.', 'error'); return; }
    try {
      await api.save('assessments', { ...(a ? { id: a.id } : { batch_id: batchId }), ...v, components: JSON.stringify(comps) });
      toast('Saved', 'success'); await load();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function remove(a) {
    const n = Object.keys(a.marks).length;
    if (!(await confirmDialog({ title: `Delete ${a.name}?`, text: n ? `Marks for ${n} student(s) will no longer count.` : '', danger: true, okLabel: 'Delete' }))) return;
    try { await api.remove('assessments', a.id); if (open === a.id) open = null; await load(); } catch (e) { toast(e.message, 'error'); }
  }

  function draw() {
    clear(body);
    const head = h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' } },
      h('div', { class: 'muted' }, 'Internal tests are for practice; the latest Final or Re-test result is the one that counts for the certificate.'),
      h('span', { style: { flex: 1 } }),
      d.can_edit ? h('button', { class: 'btn btn-green', onclick: () => edit(null) }, '+ New assessment') : null);
    body.append(head);
    if (!d.assessments.length) { body.append(h('div', { class: 'card' }, emptyState('No assessments yet', 'Add the final assessment to record marks and grades. Certificates can still be issued on attendance alone if there is none.'))); }
    for (const a of d.assessments) {
      const isOpen = open === a.id;
      const maxTotal = a.components.reduce((s, c) => s + c.max, 0);
      body.append(h('div', { class: 'card card-pad', style: { marginBottom: '12px' } },
        h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } },
          h('b', { style: { fontSize: '15px' } }, a.name), pill(a.type, a.type === 'Internal' ? 'grey' : 'blue'), pill(a.status, a.status === 'Done' ? 'green' : 'orange'),
          h('span', { class: 'muted' }, `${fmtDate(a.date)} · ${a.components.map((c) => `${c.name} ${c.max}`).join(' + ')} = ${maxTotal} · pass ${a.pass_pct}%${a.assessor_name ? ' · ' + a.assessor_name : ''}`),
          h('span', { style: { flex: 1 } }),
          h('span', { class: 'muted' }, `Pass ${a.counts.Pass || 0} · Fail ${a.counts.Fail || 0} · Absent ${a.counts.Absent || 0}`),
          h('button', { class: 'btn btn-light btn-sm', onclick: () => { open = isOpen ? null : a.id; showAll = false; draw(); } }, isOpen ? 'Close marks' : (d.can_edit ? 'Enter marks' : 'View marks')),
          d.can_edit ? h('button', { class: 'btn btn-text btn-sm', onclick: () => edit(a) }, 'Edit') : null,
          can('assessments', 'delete') ? h('button', { class: 'btn btn-text btn-sm', onclick: () => remove(a) }, 'Delete') : null),
        isOpen ? grid(a) : null));
    }
    if (d.assessments.some((a) => a.type !== 'Internal')) {
      body.append(h('div', { class: 'card card-pad' }, h('div', { class: 'card-title' }, 'Final results (count for certificates)'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
          h('thead', null, h('tr', null, ['Student', 'Assessment', 'Score', 'Result', 'Grade'].map((t) => h('th', null, t)))),
          h('tbody', null, d.students.map((s) => {
            const f = d.final[s.student_id];
            return h('tr', null, h('td', null, s.name, s.enrol_status === 'dropped' ? h('div', { class: 'cell-sub' }, 'Dropped out') : null),
              h('td', null, f ? `${f.name} (${fmtDate(f.date)})` : '—'), h('td', null, f && f.pct !== null ? f.pct + '%' : ''),
              h('td', null, f ? pill(f.result, RESULT_PILL[f.result]) : ''), h('td', null, f?.grade || ''));
          }))))));
    }
  }

  function grid(a) {
    const box = h('div', { style: { marginTop: '12px' } });
    const editable = d.can_edit;
    // A re-test normally covers only students who have not passed yet.
    let students = d.students.filter((s) => s.enrol_status !== 'dropped' || a.marks[s.student_id]);
    if (a.type === 'Re-test' && !showAll) students = students.filter((s) => a.marks[s.student_id] || d.final[s.student_id]?.result !== 'Pass' || d.final[s.student_id]?.assessment_id === a.id);
    const maxTotal = a.components.reduce((s, c) => s + c.max, 0);
    const rows = students.map((s) => {
      const m = a.marks[s.student_id] || {};
      const inputs = a.components.map((c) => h('input', { class: 'input', type: 'number', min: 0, max: c.max, step: 'any', value: m.scores?.[c.name] ?? '', disabled: !editable || m.absent, style: { width: '80px' }, oninput: () => calc() }));
      const absent = h('input', { type: 'checkbox', checked: !!m.absent, disabled: !editable, onchange: () => { inputs.forEach((i) => { i.disabled = absent.checked; if (absent.checked) i.value = ''; }); calc(); } });
      const tot = h('td'), res = h('td');
      function calc() {
        if (absent.checked) { tot.textContent = '—'; clear(res).append(pill('Absent', 'grey')); return; }
        const vals = inputs.map((i) => i.value.trim());
        if (vals.every((v) => v === '')) { tot.textContent = ''; clear(res); return; }
        const over = inputs.some((i, k) => Number(i.value) > a.components[k].max || Number(i.value) < 0);
        inputs.forEach((i, k) => i.classList.toggle('invalid', Number(i.value) > a.components[k].max || Number(i.value) < 0));
        if (vals.some((v) => v === '') || over) { tot.textContent = over ? 'Check marks' : 'Incomplete'; clear(res); return; }
        const total = vals.reduce((x, v) => x + Number(v), 0), pct = Math.round(total * 1000 / maxTotal) / 10;
        tot.textContent = `${total}/${maxTotal} (${pct}%)`;
        clear(res).append(pill(pct >= Number(a.pass_pct) ? 'Pass' : 'Fail', pct >= Number(a.pass_pct) ? 'green' : 'red'));
      }
      calc();
      return { s, inputs, absent, tr: h('tr', null, h('td', null, h('b', null, s.name), h('div', { class: 'cell-sub' }, s.pct === null ? '' : `Attendance ${s.pct}%`)),
        inputs.map((i) => h('td', null, i)), h('td', { style: { textAlign: 'center' } }, absent), tot, res, h('td', null, m.grade || '')) };
    });
    const save = h('button', { class: 'btn btn-blue', onclick: async () => {
      const payload = rows.map((r) => ({ student_id: r.s.student_id, absent: r.absent.checked, scores: Object.fromEntries(a.components.map((c, k) => [c.name, r.inputs[k].value.trim()])) }));
      save.disabled = true;
      try { d = await api.assessMarks(a.id, payload); toast('Marks saved', 'success'); draw(); }
      catch (e) { toast(e.message, 'error'); } finally { save.disabled = false; }
    } }, 'Save marks');
    box.append(
      h('div', { class: 'table-wrap' }, h('table', { class: 'grid marks' },
        h('thead', null, h('tr', null, h('th', null, 'Student'), a.components.map((c) => h('th', null, `${c.name} (/${c.max})`)), h('th', null, 'Absent'), h('th', null, 'Total'), h('th', null, 'Result'), h('th', null, 'Grade'))),
        h('tbody', null, rows.length ? rows.map((r) => r.tr) : h('tr', null, h('td', { colspan: a.components.length + 5, class: 'muted' }, 'Everyone has already passed.'))))),
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px', alignItems: 'center', flexWrap: 'wrap' } },
        editable ? save : null,
        a.type === 'Re-test' ? h('label', { class: 'muted', style: { display: 'flex', gap: '6px', alignItems: 'center' } },
          h('input', { type: 'checkbox', checked: showAll, onchange: (e) => { showAll = e.target.checked; draw(); } }), 'Show students who already passed') : null,
        h('span', { class: 'muted' }, 'Leave a row blank to clear it. Grades: ' + d.grade_bands.map((g) => `${g.grade} ≥ ${g.min}%`).join(', ') + '.')));
    return box;
  }
}

/* ====================================================================== */
/* Certificates                                                           */
/* ====================================================================== */
export function certTab(body, batchId) {
  let d = null;
  const picked = new Set();
  let progress = null;
  load();

  async function load() {
    clear(body).append(h('div', { style: { padding: '20px' } }, spinner(), ' Loading…'));
    try {
      d = await api.certBatch(batchId);
      picked.clear();
      d.students.forEach((s) => { if (s.eligible && !s.certificate) picked.add(s.student_id); });
      draw();
    } catch (e) { clear(body).append(emptyState('Could not load', e.message)); }
  }

  async function openPrint(certIds) {
    const w = window.open('', '_blank');
    if (!w) { toast('Your browser blocked the new tab. Allow pop-ups for this site.', 'error'); return; }
    w.document.write('<p style="font-family:sans-serif;padding:20px">Preparing certificates…</p>');
    try {
      const list = [];
      for (const id of certIds) list.push(await api.certData(id));
      const html = renderCertificates(list, { logo: await logoDataUrl(), toolbar: true });
      w.document.open(); w.document.write(html); w.document.close();
    } catch (e) { w.close(); toast(e.message, 'error'); }
  }

  /** Builds each certificate's PDF in Drive, one at a time (Google takes a few seconds per file). */
  async function filePdfs(certs) {
    const logo = await logoDataUrl();
    let done = 0, failed = 0;
    for (const c of certs) {
      progress = `Saving PDFs to Drive… ${done + 1} of ${certs.length}`; draw();
      try { await api.certFile(c.id, renderCertificates([c], { logo })); } catch (e) { failed++; toast(`${c.cert_no}: ${e.message}`, 'error'); }
      done++;
    }
    progress = null;
    if (!failed) toast(`${done} PDF(s) saved in Drive`, 'success');
    await load();
  }

  async function issue() {
    const ids = [...picked];
    if (!ids.length) return;
    const blocked = d.students.filter((s) => picked.has(s.student_id) && !s.eligible && !s.certificate);
    let override_reason = '';
    if (blocked.length) {
      if (!d.can_override) { toast(`${blocked.length} selected student(s) are not eligible. Only a Super Admin can override.`, 'error'); return; }
      const v = await formDialog({ title: 'Issue to students who are not eligible?', danger: true, okLabel: 'Issue anyway',
        text: blocked.map((s) => `${s.name}: ${s.reasons.join(', ')}`).join(' · ') + '. The reason is recorded with the certificate and in the audit log.',
        fields: [{ key: 'reason', label: 'Reason', type: 'textarea', required: true }] });
      if (!v) return;
      override_reason = v.reason;
    } else if (!(await confirmDialog({ title: `Issue ${ids.length} certificate(s)?`, text: 'Each gets the next certificate number and a verification code. A PDF of each is then saved in the batch’s Certificates folder in Drive.', okLabel: 'Issue' }))) return;
    try {
      progress = 'Issuing…'; draw();
      const res = await api.certIssue({ batch_id: batchId, student_ids: ids, override_reason });
      toast(`${res.certificates.length} certificate(s) issued`, 'success');
      await filePdfs(res.certificates.filter((c) => !c.file_id));
    } catch (e) { progress = null; toast(e.message, 'error'); draw(); }
  }

  async function revoke(s) {
    const v = await formDialog({ title: `Revoke ${s.certificate.cert_no}?`, danger: true, okLabel: 'Revoke',
      text: 'The public verification page will show it as revoked. You can issue a new certificate (with a new number) afterwards.',
      fields: [{ key: 'reason', label: 'Reason', type: 'textarea', required: true }] });
    if (!v) return;
    try { await api.certRevoke(s.certificate.id, v.reason); toast('Revoked', 'success'); await load(); } catch (e) { toast(e.message, 'error'); }
  }

  function draw() {
    clear(body);
    if (d.issuer === 'External') {
      body.append(h('div', { class: 'card card-pad' }, h('b', null, `Certificates for this course are issued by ${d.body || 'an external body'}.`),
        h('p', { class: 'muted' }, 'Record their certificate numbers in the Results tab (certificate reference). They appear in the Final Report.')));
      return;
    }
    const withCert = d.students.filter((s) => s.certificate);
    const eligible = d.students.filter((s) => s.eligible).length;
    body.append(h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' } },
      h('div', { class: 'muted' }, `${eligible} of ${d.students.filter((s) => s.enrol_status !== 'dropped').length} eligible · ${withCert.length} issued. Rule: training finished, attendance ≥ ${d.min_pct}%${d.has_final ? ', passed the final assessment' : ''}.`),
      h('span', { style: { flex: 1 } }),
      progress ? h('span', { class: 'muted' }, spinner(), ' ', progress) : null,
      d.can_issue && !progress ? h('button', { class: 'btn btn-green', disabled: !picked.size, onclick: issue }, `Issue for selected (${picked.size})`) : null,
      withCert.length && !progress ? h('button', { class: 'btn btn-light', onclick: () => openPrint(withCert.map((s) => s.certificate.id)) }, 'Print all issued') : null,
      d.can_issue && !progress && withCert.some((s) => !s.certificate.file_id) ? h('button', { class: 'btn btn-light', onclick: async () => {
        const list = [];
        for (const s of withCert.filter((x) => !x.certificate.file_id)) list.push(await api.certData(s.certificate.id));
        filePdfs(list);
      } }, 'Save missing PDFs') : null));
    body.append(h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, h('th', null, ''), ['Student', 'Attendance', 'Final result', 'Eligibility', 'Certificate', ''].map((t) => h('th', null, t)))),
      h('tbody', null, d.students.map((s) => {
        const c = s.certificate;
        const canPick = d.can_issue && !c && s.enrol_status !== 'dropped' && (s.eligible || d.can_override);
        return h('tr', null,
          h('td', null, canPick ? h('input', { type: 'checkbox', checked: picked.has(s.student_id), onchange: (e) => { e.target.checked ? picked.add(s.student_id) : picked.delete(s.student_id); draw(); } }) : null),
          h('td', null, h('b', null, s.name), s.enrol_status === 'dropped' ? h('div', { class: 'cell-sub' }, 'Dropped out') : null),
          h('td', null, s.pct === null ? '—' : s.pct + '%'),
          h('td', null, s.final ? h('span', null, pill(s.final.result, RESULT_PILL[s.final.result]), s.final.grade ? ' ' + s.final.grade : '') : h('span', { class: 'muted' }, d.has_final ? 'No result' : 'No final test')),
          h('td', null, s.eligible ? pill('Eligible', 'green') : h('span', { class: 'muted', style: { fontSize: '12px' } }, s.reasons.join(' · '))),
          h('td', null, c ? h('div', null, h('b', null, c.cert_no), h('div', { class: 'cell-sub' }, `Issued ${fmtDate(c.issued_on)}${c.override_reason ? ' · override' : ''}${c.file_id ? ' · PDF in Drive' : ''}`))
            : s.revoked.length ? h('span', { class: 'muted' }, `Revoked: ${s.revoked.map((r) => r.cert_no).join(', ')}`) : ''),
          h('td', { style: { whiteSpace: 'nowrap' } }, c ? [
            h('button', { class: 'btn btn-text btn-sm', onclick: () => openPrint([c.id]) }, 'View'),
            c.file_id ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => { try { saveBase64(await api.certDownload(c.id)); } catch (e) { toast(e.message, 'error'); } } }, 'PDF') : null,
            d.can_revoke ? h('button', { class: 'btn btn-text btn-sm', onclick: () => revoke(s) }, 'Revoke') : null
          ] : null));
      }))))));
  }
}
