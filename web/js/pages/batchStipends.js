// Stipends for one batch and month: calculate from attendance → submit → approve → pay; bank sheet.
import { h, clear, pill, fmtDate, toast, formDialog, spinner, emptyState } from '../ui.js?v=0.20.2';
import { api } from '../api.js?v=0.20.2';
import { state } from '../state.js?v=0.20.2';
import { inr } from '../bill.js?v=0.20.2';

export const RUN_PILL = { Draft: 'grey', Submitted: 'orange', Approved: 'blue', Paid: 'green' };
const LINE_PILL = { Pending: 'grey', Approved: 'blue', Paid: 'green', Withheld: 'red', 'Not eligible': 'grey' };
const BASIS = { per_day: 'per day attended', per_month: 'per month', lump_sum: 'once, on completion' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (p) => `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

/** Draws one run into box; onChange(run) after every change. */
export function runView(box, run, onChange) {
  const set = (r) => { run = r; draw(); onChange && onChange(r); };
  const act = async (fn) => { try { set(await fn()); } catch (e) { toast(e.message, 'error'); } };
  async function pay() {
    const v = await formDialog({ title: `Mark ${monthLabel(run.period)} stipends as paid`, okLabel: 'Mark paid', text: `${run.lines.filter((l) => l.status === 'Approved').length} approved payment(s), ${inr(run.totals.unpaid)}.`, fields: [
      { key: 'paid_on', label: 'Paid on', type: 'date', required: true, value: today() },
      { key: 'mode', label: 'Paid by', type: 'select', required: true, value: 'Bank transfer', options: (state.meta.stipend_modes || ['Bank transfer', 'UPI', 'Cash', 'Cheque', 'DBT']).map((m) => ({ value: m, label: m })) },
      { key: 'reference', label: 'Reference (bank batch / UTR / DBT no.)' }] });
    if (v) act(() => api.stpPay({ id: run.id, ...v }));
  }
  async function bankSheet() {
    try {
      const d = await api.stpBankSheet(run.id);
      const csv = [['Student ID', 'Name', 'Bank', 'Account number', 'IFSC', 'Amount', 'Mobile'], ...d.rows.map((r) => [r.student_id, r.name, r.bank_name, r.account, r.ifsc, r.amount, r.phone])]
        .map((l) => l.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const a = h('a', { href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv), download: `stipends-${run.batch_code}-${run.period}.csv` });
      document.body.append(a); a.click(); a.remove();
      toast('Bank sheet downloaded (this is recorded in the audit log)', 'success');
    } catch (e) { toast(e.message, 'error'); }
  }
  function draw() {
    clear(box);
    const t = run.totals;
    box.append(h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px' } },
      h('b', { style: { fontSize: '15px' } }, `${monthLabel(run.period)} · ${run.rule.name}`), pill(run.status, RUN_PILL[run.status]),
      h('span', { class: 'muted' }, `${inr(run.rule.rate)} ${BASIS[run.rule.basis] || ''}${run.rule.min_attendance_pct ? ` · min ${run.rule.min_attendance_pct}% attendance` : ''}${run.rule.require_bank === 'yes' ? ' · bank details required' : ''}`),
      h('span', { style: { flex: 1 } }),
      h('span', { class: 'muted' }, `${t.eligible} eligible · ${inr(t.amount)}${t.paid ? ' · paid ' + inr(t.paid) : ''}`)),
      run.notes && run.status === 'Draft' ? h('div', { class: 'form-note form-warn' }, 'Sent back: ' + run.notes) : null,
      run.approved_by ? h('div', { class: 'muted', style: { fontSize: '12px', marginBottom: '6px' } }, `Submitted by ${run.submitted_by} · approved by ${run.approved_by} on ${fmtDate(run.approved_at)}`) : null,
      h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Student', 'Present', 'Attendance', 'Amount', 'Status', 'Bank', ''].map((x) => h('th', null, x)))),
        h('tbody', null, run.lines.map((l) => h('tr', null,
          h('td', null, h('b', null, l.name), l.reason ? h('div', { class: 'cell-sub' + (l.status === 'Withheld' ? ' due-over' : '') }, l.reason) : null),
          h('td', null, `${l.days_present}/${l.days_held}`), h('td', null, l.pct === '' ? '—' : l.pct + '%'),
          h('td', null, l.amount ? inr(l.amount) : '—'), h('td', null, pill(l.status, LINE_PILL[l.status]), l.reference ? h('div', { class: 'cell-sub' }, `${l.mode} · ${l.reference} · ${fmtDate(l.paid_on)}`) : null),
          h('td', { class: 'muted' }, l.bank_account_masked ? `${l.bank_account_masked} · ${l.ifsc}` : '—'),
          h('td', null, run.can_approve && (l.status === 'Pending' || l.status === 'Approved') ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => {
            const v = await formDialog({ title: `Withhold ${l.name}'s stipend?`, okLabel: 'Withhold', danger: true, fields: [{ key: 'reason', label: 'Reason', required: true }] });
            if (v) act(() => api.stpAction({ id: run.id, action: 'withhold', line_id: l.id, reason: v.reason }));
          } }, 'Withhold') : run.can_approve && l.status === 'Withheld' ? h('button', { class: 'btn btn-text btn-sm', onclick: () => act(() => api.stpAction({ id: run.id, action: 'release', line_id: l.id })) }, 'Release') : null)))))),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' } },
        run.status === 'Draft' && run.can_edit ? h('button', { class: 'btn btn-light', onclick: () => act(() => api.stpCalc({ batch_id: run.batch_id, period: run.period, rule_id: run.rule_id })) }, 'Recalculate') : null,
        run.status === 'Draft' && run.can_edit ? h('button', { class: 'btn btn-blue', onclick: () => act(() => api.stpAction({ id: run.id, action: 'submit' })) }, 'Submit for approval') : null,
        run.status === 'Submitted' && run.can_approve ? h('button', { class: 'btn btn-green', onclick: () => act(() => api.stpAction({ id: run.id, action: 'approve' })) }, 'Approve') : null,
        (run.status === 'Submitted' || (run.status === 'Approved' && !t.paid)) && run.can_approve ? h('button', { class: 'btn btn-text', onclick: async () => {
          const v = await formDialog({ title: 'Send back to draft?', okLabel: 'Send back', fields: [{ key: 'reason', label: 'What needs fixing?', required: true }] });
          if (v) act(() => api.stpAction({ id: run.id, action: 'reject', reason: v.reason }));
        } }, 'Send back') : null,
        run.status === 'Approved' && run.can_bank_sheet ? h('button', { class: 'btn btn-light', onclick: bankSheet }, 'Download bank sheet (CSV)') : null,
        run.status === 'Approved' && run.can_edit ? h('button', { class: 'btn btn-green', onclick: pay }, 'Mark as paid') : null,
        run.status === 'Submitted' && !run.can_approve ? h('span', { class: 'muted' }, 'Waiting for the Founder & CEO or the Super Admin to approve.') : null));
  }
  draw();
}

/** Batch → Stipends tab. */
export function stipendsTab(body, batchId) {
  let runs = [], batch = null, period = null;
  load();
  async function load() {
    clear(body).append(h('div', { style: { padding: '20px' } }, spinner(), ' Loading…'));
    try { [runs, batch] = await Promise.all([api.stpRuns({ batch_id: batchId }), api.get('batches', batchId)]); draw(); }
    catch (e) { clear(body).append(emptyState('Could not load', e.message)); }
  }
  function months() {
    const out = [], start = String(batch.start_date || today()).slice(0, 7), end = String(batch.end_date || batch.start_date || today()).slice(0, 7);
    for (let p = start; p <= end && out.length < 24;) { out.push(p); const [y, m] = p.split('-').map(Number); p = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; }
    return out;
  }
  async function draw() {
    clear(body);
    const ms = months();
    period = period || ms.find((m) => m === today().slice(0, 7)) || ms[ms.length - 1];
    body.append(h('div', { class: 'chips', style: { marginBottom: '12px' } }, ms.map((m) => {
      const r = runs.find((x) => x.period === m);
      return h('button', { class: 'chip chip-light' + (m === period ? ' active' : ''), style: { fontFamily: 'inherit' }, onclick: () => { period = m; draw(); } }, monthLabel(m), r ? ` · ${r.status}` : '');
    })));
    const box = h('div', { class: 'card card-pad' });
    body.append(box);
    const r = runs.find((x) => x.period === period);
    if (r) {
      box.append(spinner());
      try { runView(box, await api.stpRun(r.id), async () => { runs = await api.stpRuns({ batch_id: batchId }); }); } catch (e) { clear(box).append(emptyState('Could not load', e.message)); }
    } else {
      box.append(h('div', { class: 'muted', style: { marginBottom: '10px' } }, `Not calculated yet for ${monthLabel(period)}. The calculation uses the attendance of the training days held in this month and the course’s stipend rule.`),
        h('button', { class: 'btn btn-green', onclick: async () => {
          try { const run = await api.stpCalc({ batch_id: batchId, period }); runs = await api.stpRuns({ batch_id: batchId }); clear(box); runView(box, run, async () => { runs = await api.stpRuns({ batch_id: batchId }); }); }
          catch (e) { toast(e.message, 'error'); }
        } }, `Calculate ${monthLabel(period)}`));
    }
  }
}
