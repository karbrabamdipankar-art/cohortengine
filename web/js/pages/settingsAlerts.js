// Settings → Automatic alerts (Super Admin): rules on/off, thresholds, check now, recent alerts.
import { h, clear, pill, fmtDateTime, toast, spinner, emptyState } from '../ui.js?v=0.12.0';
import { call } from '../api.js?v=0.12.0';

const LABELS = { days: 'Days', time: 'After (IST)', pct: 'Below %', email: 'Also email the person', whatsapp: 'Prepare WhatsApp to student & guardian' };

export async function alertsTab(body) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let d;
  try { d = await call('alerts.info'); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  draw();

  function draw() {
    clear(body);
    const inputs = {};
    const ruleCards = d.rules.map((r) => {
      const on = h('input', { type: 'checkbox', checked: r.active });
      const fields = Object.keys(r.params).map((k) => {
        const el = k === 'email' || k === 'whatsapp'
          ? h('select', { class: 'input' }, h('option', { value: 'no' }, 'No'), h('option', { value: 'yes' }, 'Yes'))
          : h('input', { class: 'input', type: k === 'time' ? 'time' : 'number', min: 1, max: k === 'pct' ? 100 : 60, style: { width: '120px' } });
        el.value = r.params[k];
        return [k, el];
      });
      inputs[r.key] = { on, fields };
      return h('div', { class: 'card card-pad', style: { marginBottom: '10px' } },
        h('label', { style: { display: 'flex', gap: '10px', alignItems: 'center', fontWeight: 600, fontSize: '15px' } }, on, r.name),
        h('div', { class: 'muted', style: { margin: '4px 0 10px 26px' } }, r.help),
        h('div', { style: { display: 'flex', gap: '16px', flexWrap: 'wrap', marginLeft: '26px' } },
          fields.map(([k, el]) => h('div', { class: 'field', style: { margin: 0 } }, h('label', null, LABELS[k] || k), el))));
    });
    const save = h('button', { class: 'btn btn-blue', onclick: async () => {
      save.disabled = true;
      try {
        d = await call('alerts.save', { rules: d.rules.map((r) => ({ key: r.key, active: inputs[r.key].on.checked, params: Object.fromEntries(inputs[r.key].fields.map(([k, el]) => [k, el.value])) })) });
        toast('Saved', 'success'); draw();
      } catch (e) { toast(e.message, 'error'); } finally { save.disabled = false; }
    } }, 'Save');
    const runBtn = (dry) => h('button', { class: 'btn btn-light', onclick: async (e) => {
      e.target.disabled = true;
      try {
        const r = await call('alerts.run', { dry });
        if (dry) toast(r.fired.length ? `${r.fired.length} alert(s) would fire now: ` + r.fired.slice(0, 5).map((f) => f.summary).join('; ') : 'Nothing would fire right now.', 'info');
        else { toast(`${r.fired.length} new alert(s)`, 'success'); d = await call('alerts.info'); draw(); }
      } catch (err) { toast(err.message, 'error'); } finally { e.target.disabled = false; }
    } }, dry ? 'Preview what would fire' : 'Check now');
    body.append(h('div', { style: { maxWidth: '900px' } },
      h('div', { class: 'card card-pad', style: { marginBottom: '12px' } },
        h('div', null, 'Alerts are checked every hour by the server. Each alert becomes a task for the responsible person (trainer, centre manager or counsellor) and appears in their menu badge; each situation alerts only once.'),
        h('div', { class: 'muted', style: { marginTop: '6px' } }, d.last_run ? `Last checked ${fmtDateTime(d.last_run)} · ${d.last_result}` : 'Not checked yet. On the live server, run installTriggers once in Apps Script to start the hourly checks.'),
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' } }, runBtn(true), runBtn(false))),
      ...ruleCards,
      h('div', { style: { margin: '4px 0 18px' } }, save),
      h('div', { class: 'card' }, h('div', { class: 'card-title', style: { padding: '14px 16px 0' } }, 'Recent alerts'),
        d.log.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
          h('thead', null, h('tr', null, ['When', 'Alert', 'Task', 'Emailed'].map((t) => h('th', null, t)))),
          h('tbody', null, d.log.map((l) => h('tr', null, h('td', { class: 'muted', style: { whiteSpace: 'nowrap' } }, fmtDateTime(l.fired_at)),
            h('td', null, l.summary, l.message_ids ? h('div', { class: 'cell-sub' }, 'WhatsApp prepared') : null),
            h('td', null, l.task_id ? h('a', { href: '#/tasks/list/' + l.task_id }, l.task_id) : ''), h('td', { class: 'muted' }, l.emailed_to || '')))))) : emptyState('No alerts yet', 'They appear here once something needs attention.'))));
  }
}
