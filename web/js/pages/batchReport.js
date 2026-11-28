// Batch "Final report" tab: completeness checklist, report notes, preview/print, file final PDF, history.
import { h, clear, pill, fmtDate, fmtDateTime, toast, formDialog, spinner, emptyState } from '../ui.js?v=0.14.0';
import { icon } from '../icons.js?v=0.14.0';
import { api } from '../api.js?v=0.14.0';
import { me } from '../state.js?v=0.14.0';
import { buildForm } from '../form.js?v=0.14.0';
import { renderReport, logoDataUrl } from '../report.js?v=0.14.0';

const TAB_LABEL = { schedule: 'Schedule / day screens', register: 'Attendance register', students: 'Students', kits: 'Kits', results: 'Results', people: 'Follow-ups & support', report: 'Report notes below' };

export async function reportTab(body, batchId, goTab) {
  clear(body).append(h('div', { style: { padding: '20px' } }, spinner(), ' Checking the batch…'));
  let d;
  try { d = await api.reportData(batchId); } catch (e) { clear(body).append(emptyState('Could not load', e.message)); return; }
  draw();

  function draw() {
    clear(body);
    const req = d.checks.filter((c) => c.level === 'required');
    const reqOk = req.filter((c) => c.ok).length;
    const complete = reqOk === req.length;

    // Status banner
    body.append(h('div', { class: 'form-note' + (complete ? '' : ' form-warn') }, icon(complete ? 'check' : 'info', 16),
      complete ? 'All required items are complete. You can file the final report.' : `${reqOk} of ${req.length} required items complete. Fix the items marked ✗ before filing the final report. A draft can be previewed any time.`));

    // Checklist
    body.append(h('div', { class: 'card card-pad', style: { marginBottom: '14px' } },
      h('div', { class: 'card-title' }, icon('check', 16), 'Completeness check'),
      h('ul', { class: 'checklist' }, d.checks.map((c) => h('li', null,
        h('span', { class: 'tick' + (c.ok ? ' done' : ''), style: c.ok ? null : { borderColor: c.level === 'required' ? 'var(--danger)' : 'var(--warning)' } }, c.ok ? icon('check', 12) : null),
        h('div', { style: { flex: 1 } },
          h('div', null, c.label, ' ', pill(c.level, c.level === 'required' ? 'grey' : 'orange')),
          !c.ok ? h('div', { class: 'cell-sub' }, c.problems.slice(0, 6).join(' · '), c.count > 6 ? ` … and ${c.count - 6} more` : '') : null),
        !c.ok && c.tab && c.tab !== 'report' ? h('button', { class: 'btn btn-text btn-sm', onclick: () => goTab(c.tab) }, TAB_LABEL[c.tab] ? 'Open ' + TAB_LABEL[c.tab].split(' /')[0] : 'Open') : null)))));

    // Notes
    const notesForm = buildForm([{
      title: 'Report notes',
      note: 'These texts go into the report as written. Be specific — they answer the department’s questions before they are asked.',
      fields: [
        { key: 'observations', label: 'Outcomes & observations *', type: 'textarea', placeholder: 'What participants achieved, engagement, notable progress…' },
        { key: 'challenges', label: 'Challenges & how they were handled', type: 'textarea' },
        { key: 'recommendations', label: 'Recommendations', type: 'textarea' },
        { key: 'feedback_summary', label: 'Participant feedback summary', type: 'textarea', placeholder: 'Response rate, average rating, typical comments' },
        { key: 'complaints_summary', label: 'Complaints & grievances (leave empty if none)', type: 'textarea' },
        { key: 'ee_officer', label: 'Employment Exchange officer (name, designation)' },
        { key: 'support_staff', label: 'Support staff' },
        { key: 'venue_address', label: 'Venue address (if different from the centre)', type: 'textarea' }
      ]
    }], d.notes, { readOnly: !d.can_edit_notes });
    const saveNotes = h('button', { class: 'btn btn-light', onclick: async () => {
      saveNotes.disabled = true;
      try { d = await api.reportNotes({ batch_id: batchId, ...notesForm.get() }); toast('Notes saved', 'success'); draw(); }
      catch (e) { toast(e.message, 'error'); saveNotes.disabled = false; }
    } }, 'Save notes');
    body.append(notesForm.el, d.can_edit_notes ? h('div', { style: { marginBottom: '16px' } }, saveNotes) : null);

    // Actions
    const preview = h('button', { class: 'btn btn-blue', onclick: () => openReport(true) }, icon('reports', 15), 'Preview / print draft');
    const fileBtn = h('button', { class: 'btn btn-green', disabled: !d.can_file || (!complete && me().role !== 'super_admin'), onclick: () => fileFinal(complete) },
      complete ? 'File final report' : me().role === 'super_admin' ? 'File with exceptions…' : 'File final report');
    body.append(h('div', { class: 'card card-pad', style: { marginBottom: '14px' } },
      h('div', { class: 'card-title' }, icon('reports', 16), 'Generate'),
      h('div', { class: 'muted', style: { fontSize: '13px', marginBottom: '10px' } },
        'Preview opens the full report in a new tab, where you can print it or “Save as PDF” (A4). Filing stores a numbered PDF in the batch’s Drive folder; each new filing becomes a new version.'),
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, preview, d.can_file ? fileBtn : null)));

    // History
    body.append(h('div', { class: 'card' }, h('div', { class: 'card-pad', style: { paddingBottom: 0 } }, h('div', { class: 'card-title' }, 'Filed reports')),
      d.reports.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Report no.', 'Filed', 'By', 'Submitted', ''].map((t) => h('th', null, t)))),
        h('tbody', null, d.reports.map((r) => h('tr', { style: { cursor: 'default' } },
          h('td', null, h('b', null, r.report_no), r.exceptions ? h('div', null, pill('with exceptions', 'red')) : null),
          h('td', { class: 'muted' }, fmtDateTime(r.generated_at)),
          h('td', { class: 'muted' }, r.generated_by),
          h('td', null, r.submitted_on ? `${fmtDate(r.submitted_on)}${r.submitted_to ? ' · ' + r.submitted_to : ''}` : d.can_file ? h('button', { class: 'btn btn-text btn-sm', onclick: () => markSubmitted(r) }, 'Mark submitted') : '—'),
          h('td', { style: { textAlign: 'right' } }, r.file_id ? h('button', { class: 'btn btn-light btn-sm', onclick: () => download(r) }, 'Download PDF') : h('span', { class: 'muted' }, 'no file (demo)'))))))) :
        h('div', { class: 'card-pad muted' }, 'No final report filed yet.')));
  }

  async function build(draft, reportNo, exceptions) {
    const logo = await logoDataUrl();
    return renderReport(d, { draft, reportNo, logo, exceptions, toolbar: draft !== null });
  }

  async function openReport(draft) {
    const w = window.open('', '_blank'); // open now (inside the click) so pop-up blockers allow it
    if (!w) { toast('Your browser blocked the report tab. Allow pop-ups for this site.', 'error'); return; }
    w.document.write('<p style="font-family:sans-serif;padding:20px">Preparing the report…</p>');
    try {
      d = await api.reportData(batchId);
      const html = await build(draft, draft ? 'DRAFT' : undefined);
      w.document.open(); w.document.write(html); w.document.close();
      draw();
    } catch (e) { w.close(); toast(e.message, 'error'); }
  }

  async function fileFinal(complete) {
    let reason = '';
    if (!complete) {
      const v = await formDialog({
        title: 'File with exceptions?', danger: true, okLabel: 'File with exceptions',
        text: 'Some required items are missing. The reason you give is printed in the report and recorded in the audit log.',
        fields: [{ key: 'reason', label: 'Reason', type: 'textarea', required: true }]
      });
      if (!v) return;
      reason = v.reason;
    }
    const next = d.reports.length ? Number(d.reports[0].version) + 1 : 1;
    const reportNo = `FR-${d.batch.code}-v${next}`;
    toast('Generating the PDF… this can take a minute', 'info');
    try {
      const html = renderReport(d, { draft: false, reportNo, logo: await logoDataUrl(), exceptions: reason ? `Filed with exceptions: ${reason}` : '' });
      const res = await api.reportFile({ batch_id: batchId, html, override_reason: reason });
      d = res.data;
      toast(`${res.report.report_no} filed`, 'success');
      draw();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function markSubmitted(r) {
    const v = await formDialog({
      title: `Submitted: ${r.report_no}`, okLabel: 'Save',
      fields: [
        { key: 'submitted_on', label: 'Submitted on', type: 'date', required: true, value: new Date().toISOString().slice(0, 10) },
        { key: 'submitted_to', label: 'Submitted to', value: 'Director, DECT' }
      ]
    });
    if (!v) return;
    try { d = await api.reportSubmitted({ report_id: r.id, ...v }); draw(); } catch (e) { toast(e.message, 'error'); }
  }

  async function download(r) {
    try {
      const f = await api.reportDownload(r.id);
      const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: f.mime }));
      const a = h('a', { href: url, download: f.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { toast(e.message, 'error'); }
  }
}
