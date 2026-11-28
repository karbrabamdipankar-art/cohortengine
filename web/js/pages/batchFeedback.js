// Batch → Feedback tab: create a link per form, share it, watch responses, see the summary.
import { h, clear, pill, fmtDate, toast, formDialog, spinner, emptyState } from '../ui.js?v=0.20.0';
import { api } from '../api.js?v=0.20.0';

/** Bars and comments for one form's summary (also used on the Feedback page). */
export function summaryView(s) {
  if (!s.responses) return h('div', { class: 'muted', style: { padding: '8px 0' } }, 'No answers yet.');
  const bar = (n, total, color) => h('div', { class: 'fb-bar' }, h('span', { style: { width: (total ? Math.round(n * 100 / total) : 0) + '%', background: color } }));
  return h('div', { class: 'fb-sum' },
    s.score !== null ? h('div', { class: 'fb-score' }, h('b', null, s.score.toFixed(1)), ' / 5 average rating from ', h('b', null, s.responses), ' response(s)') : null,
    ...s.questions.map((q) => {
      if (q.type === 'rating') return h('div', { class: 'fb-row' }, h('div', { class: 'fb-label' }, q.text),
        h('div', { class: 'fb-val' }, bar(q.avg || 0, 5, q.avg >= 4 ? '#29ad49' : q.avg >= 3 ? '#ffa900' : '#ff5752'), h('b', null, q.avg === null ? '—' : q.avg.toFixed(1)),
          h('span', { class: 'muted' }, ` (${q.dist.map((n, i) => `${i + 1}★ ${n}`).filter((x) => !x.endsWith(' 0')).join(' · ')})`)));
      if (q.type === 'yesno') { const t = q.yes + q.no; return h('div', { class: 'fb-row' }, h('div', { class: 'fb-label' }, q.text),
        h('div', { class: 'fb-val' }, bar(q.yes, t, '#2fc6f6'), h('b', null, t ? Math.round(q.yes * 100 / t) + '% yes' : '—'), h('span', { class: 'muted' }, ` (${q.yes} yes, ${q.no} no)`))); }
      if (q.type === 'choice') return h('div', { class: 'fb-row' }, h('div', { class: 'fb-label' }, q.text),
        h('div', { class: 'fb-val' }, q.options.map((o) => h('span', { class: 'pill pill-grey', style: { marginRight: '6px' } }, `${o.label}: ${o.count}`))));
      return h('div', { class: 'fb-row' }, h('div', { class: 'fb-label' }, q.text),
        h('div', { class: 'fb-val' }, q.texts.length ? h('ul', { class: 'fb-texts' }, q.texts.slice(0, 30).map((t) => h('li', null, t))) : h('span', { class: 'muted' }, 'No comments.')));
    }));
}

export function feedbackTab(body, batchId) {
  let d = null;
  const openSum = new Set();
  load();
  async function load() {
    clear(body).append(h('div', { style: { padding: '20px' } }, spinner(), ' Loading…'));
    try { d = await api.fbBatch(batchId); draw(); } catch (e) { clear(body).append(emptyState('Could not load', e.message)); }
  }
  async function create(form) {
    const v = await formDialog({
      title: `Collect “${form.name}”`, okLabel: 'Create link',
      text: 'Students open the link on their phone and confirm the mobile number they registered with. Each student can answer once (answering again replaces the earlier answers).',
      fields: [
        { key: 'closes_on', label: 'Close the form after (optional)', type: 'date' },
        { key: 'anonymous', label: 'Hide who answered what?', type: 'select', value: 'no', options: [{ value: 'no', label: 'No — show who has responded (helps you remind the rest)' }, { value: 'yes', label: 'Yes — anonymous (only totals and comments)' }] }
      ]
    });
    if (!v) return;
    try { d = await api.fbLink({ batch_id: batchId, form_id: form.id, closes_on: v.closes_on, anonymous: v.anonymous }); toast('Link ready', 'success'); draw(); } catch (e) { toast(e.message, 'error'); }
  }
  function draw() {
    clear(body);
    body.append(h('div', { class: 'muted', style: { marginBottom: '12px' } },
      'Share a form’s link with the batch (WhatsApp works best: use the “Feedback request” template, which fills in the link). Results also go into the Final Report.'));
    const linked = new Set(d.links.map((l) => l.form_id));
    for (const l of d.links) {
      const s = l.summary;
      const open = l.status === 'open' && !(l.closes_on && l.closes_on < new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10));
      const pending = l.respondents ? l.respondents.filter((r) => !r.submitted_at) : [];
      body.append(h('div', { class: 'card card-pad', style: { marginBottom: '12px' } },
        h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } },
          h('b', { style: { fontSize: '15px' } }, l.form_name), pill(open ? 'Open' : 'Closed', open ? 'green' : 'grey'), l.anonymous === true || l.anonymous === 'TRUE' || l.anonymous === 'true' ? pill('Anonymous', 'blue') : null,
          h('span', { class: 'muted' }, `${s.responses} of ${d.enrolled} answered${l.closes_on ? ' · closes ' + fmtDate(l.closes_on) : ''}${s.score !== null ? ' · ' + s.score.toFixed(1) + '/5' : ''}`),
          h('span', { style: { flex: 1 } }),
          d.can_manage ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => { try { d = await api.fbClose(l.id, !open); draw(); } catch (e) { toast(e.message, 'error'); } } }, open ? 'Close form' : 'Reopen') : null),
        open ? h('div', { class: 'fb-link' },
          h('input', { class: 'input', readOnly: true, value: l.url, onclick: (e) => e.target.select() }),
          h('button', { class: 'btn btn-light btn-sm', onclick: async () => { try { await navigator.clipboard.writeText(l.url); toast('Link copied', 'success'); } catch (e) { toast(l.url, 'info'); } } }, 'Copy'),
          h('a', { class: 'btn btn-light btn-sm', href: l.url, target: '_blank', rel: 'noopener' }, 'Open'),
          h('a', { class: 'btn btn-green btn-sm', href: '#/messaging/compose/batch/' + encodeURIComponent(batchId) }, 'Send to the batch')) : null,
        pending.length ? h('div', { class: 'muted', style: { marginTop: '8px', fontSize: '12px' } }, `Not answered yet (${pending.length}): ` + pending.map((r) => r.name).join(', ')) : null,
        h('div', { style: { marginTop: '10px' } },
          h('button', { class: 'btn btn-text btn-sm', onclick: () => { openSum.has(l.id) ? openSum.delete(l.id) : openSum.add(l.id); draw(); } }, openSum.has(l.id) ? 'Hide results' : 'Show results'),
          openSum.has(l.id) ? summaryView(s) : null)));
    }
    const free = d.forms.filter((f) => !linked.has(f.id));
    if (d.can_manage && free.length) {
      body.append(h('div', { class: 'card card-pad' }, h('div', { class: 'card-title' }, 'Collect feedback'),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, free.map((f) => h('button', { class: 'btn btn-light', onclick: () => create(f) }, `${f.name} (${f.kind})`)))));
    } else if (!d.links.length) body.append(h('div', { class: 'card' }, emptyState('No feedback collected', 'A Centre Manager or the office can create a feedback link for this batch.')));
  }
}

