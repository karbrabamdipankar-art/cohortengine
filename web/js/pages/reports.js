// Reports (spec 5.21): catalogue → one report with filters → screen tables, Excel (.xlsx) and print/PDF.
import { h, clear, fmtDate, toast, spinner, emptyState } from '../ui.js?v=0.20.0';
import { icon } from '../icons.js?v=0.20.0';
import { api } from '../api.js?v=0.20.0';
import { state, centreOptions, courseOptions, projectOptions } from '../state.js?v=0.20.0';
import { inr } from '../bill.js?v=0.20.0';
import { reportToXlsx } from '../xlsx.js?v=0.20.0';
import { logoDataUrl } from '../report.js?v=0.20.0';

export const MODULE = 'reports';
const GROUPS = ['Training', 'Admissions', 'Outcomes', 'Money', 'Admin'];
const OPTION_LABELS = {
  by: { label: 'Group by', values: { centre: 'Centre', course: 'Course', month: 'Month enrolled' } },
  dim: { label: 'Count by', values: { category: 'Category', gender: 'Gender', district: 'District', qualification: 'Qualification', disability: 'Disability' } }
};
const SCREEN_ROWS = 500;

let catalog = null, batches = null;
const filters = { project_id: '', centre_id: '', course_id: '', batch_id: '', from: '', to: '' };
const options = {};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export function fmtCell(c, v) {
  if (v === undefined) return '';
  if (v === null || v === undefined || v === '') return ['num', 'inr', 'pct'].includes(c.t) ? '—' : '';
  if (c.t === 'inr') return inr(v);
  if (c.t === 'pct') return Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 }) + ' %';
  if (c.t === 'num') return Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 });
  if (c.t === 'date') return fmtDate(v);
  return String(v);
}
const RIGHT = ['num', 'inr', 'pct'];
const MARK_COLOR = { P: '#2fa84f', L: '#e08a00', A: '#d93025' };

export function mount(view, args) {
  catalog = null; batches = null;
  const body = h('div');
  view.append(body);
  async function route(a) {
    clear(body);
    if (!catalog) {
      body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
      try { catalog = await api.rptCatalog(); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load reports', e.message))); return; }
      clear(body);
    }
    const def = a[0] && catalog.reports.find((r) => r.key === a[0]);
    if (def) reportPage(body, def); else listPage(body);
  }
  route(args);
  return { update: route };
}

function listPage(body) {
  body.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Reports')),
    h('div', { class: 'muted', style: { color: 'rgba(255,255,255,.85)', margin: '-6px 0 14px' } },
      'Filter any report by project, centre, course, batch and dates' + (catalog.can_export ? ', then download it as Excel or PDF.' : '. Your account can view reports but not download them.')));
  const groups = GROUPS.map((g) => [g, catalog.reports.filter((r) => r.group === g)]).filter(([, list]) => list.length);
  body.append(h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '14px', alignItems: 'start' } },
    groups.map(([g, list]) => h('div', { class: 'card' },
      h('div', { style: { padding: '14px 18px 6px', fontWeight: 700 } }, g),
      list.map((r) => h('a', { href: '#/reports/' + r.key, class: 'rpt-item' },
        h('div', { style: { fontWeight: 600, color: 'var(--blue)' } }, r.title, r.key === 'completion' ? ' ★' : ''),
        h('div', { class: 'cell-sub' }, r.desc)))))));
}

async function loadBatches() {
  if (!batches) { try { batches = await api.list('batches'); } catch (_) { batches = []; } }
  return batches;
}

function select(label, value, opts, onchange, any = 'All') {
  const s = h('select', { class: 'input', style: { width: 'auto', minWidth: '140px', maxWidth: '260px' }, onchange: () => onchange(s.value) },
    h('option', { value: '' }, any), opts.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  return [h('label', { class: 'rpt-f' }, h('span', null, label), s), s];
}

async function reportPage(body, def) {
  const head = h('div', { class: 'page-head', style: { flexDirection: 'column', alignItems: 'flex-start', gap: '4px' } },
    h('a', { href: '#/reports', style: { color: 'rgba(255,255,255,.85)', fontSize: '13px' } }, '‹ All reports'),
    h('h1', { class: 'page-title', style: { margin: 0 } }, def.title),
    h('div', { style: { color: 'rgba(255,255,255,.85)', fontSize: '13px' } }, def.desc));
  const bar = h('div', { class: 'card card-pad rpt-bar' }, spinner());
  const out = h('div');
  body.append(head, bar, out);
  const all = await loadBatches();
  clear(bar);

  if (def.link) { // Batch completion report = the batch's Final Report
    const [l, s] = select('Batch', filters.batch_id, all.filter((b) => b.status !== 'Cancelled').map((b) => ({ value: b.id, label: b.code })), (v) => { filters.batch_id = v; }, 'Choose a batch');
    bar.append(l, h('button', { class: 'btn btn-blue', onclick: () => { if (!s.value) return toast('Choose a batch.', 'error'); location.hash = '#/batches/' + encodeURIComponent(s.value) + '/report'; } }, 'Open the Final Report'),
      h('div', { class: 'cell-sub', style: { flexBasis: '100%' } }, 'The Final Report has every section the approving department asks for, with checks for anything missing. Print or save it as PDF from there.'));
    return;
  }

  const batchOpts = () => all.filter((b) => b.status !== 'Cancelled' && (!filters.centre_id || b.centre_id === filters.centre_id) &&
    (!filters.course_id || b.course_id === filters.course_id) && (!filters.project_id || b.project_id === filters.project_id)).map((b) => ({ value: b.id, label: b.code }));
  let batchSel;
  const refreshBatches = () => {
    const opts = batchOpts();
    if (filters.batch_id && !opts.some((o) => o.value === filters.batch_id)) filters.batch_id = '';
    clear(batchSel).append(h('option', { value: '' }, def.needs === 'batch' ? 'Choose a batch' : 'All'), ...opts.map((o) => h('option', { value: o.value, selected: o.value === filters.batch_id }, o.label)));
  };
  const fields = [];
  if ((state.meta.projects || []).length > 1) fields.push(select('Project', filters.project_id, projectOptions(), (v) => { filters.project_id = v; refreshBatches(); })[0]);
  if ((state.meta.centres || []).length > 1) fields.push(select('Centre', filters.centre_id, centreOptions(), (v) => { filters.centre_id = v; refreshBatches(); })[0]);
  if ((state.meta.courses || []).length > 1) fields.push(select('Course', filters.course_id, courseOptions(), (v) => { filters.course_id = v; refreshBatches(); })[0]);
  const [bl, bs] = select('Batch', filters.batch_id, [], (v) => { filters.batch_id = v; });
  batchSel = bs; refreshBatches();
  if (def.key !== 'audit' && def.key !== 'enquiries') fields.push(bl);
  const fromI = h('input', { class: 'input', type: 'date', value: filters.from, style: { width: 'auto' }, onchange: () => { filters.from = fromI.value; } });
  const toI = h('input', { class: 'input', type: 'date', value: filters.to, style: { width: 'auto' }, onchange: () => { filters.to = toI.value; } });
  const setRange = (f, t) => { filters.from = fromI.value = f; filters.to = toI.value = t; };
  const preset = h('select', { class: 'input', style: { width: 'auto' }, onchange: () => {
    const d = istToday(), y = +d.slice(0, 4), m = +d.slice(5, 7);
    const pad = (n) => String(n).padStart(2, '0'), last = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    if (preset.value === 'month') setRange(d.slice(0, 8) + '01', d);
    if (preset.value === 'last') { const ly = m === 1 ? y - 1 : y, lm = m === 1 ? 12 : m - 1; setRange(`${ly}-${pad(lm)}-01`, `${ly}-${pad(lm)}-${last(ly, lm)}`); }
    if (preset.value === 'fy') { const fy = m >= 4 ? y : y - 1; setRange(`${fy}-04-01`, `${fy + 1}-03-31`); }
    if (preset.value === 'all') setRange('', '');
    preset.value = '';
  } }, [['', 'Quick dates…'], ['month', 'This month'], ['last', 'Last month'], ['fy', 'This financial year'], ['all', 'All dates']].map(([v, l]) => h('option', { value: v }, l)));
  fields.push(h('label', { class: 'rpt-f' }, h('span', null, 'From'), fromI), h('label', { class: 'rpt-f' }, h('span', null, 'To'), toI), h('label', { class: 'rpt-f' }, h('span', null, ' '), preset));
  Object.keys(def.options || {}).forEach((k) => {
    const meta = OPTION_LABELS[k];
    if (!options[def.key + k]) options[def.key + k] = def.options[k][0];
    const s = h('select', { class: 'input', style: { width: 'auto' }, onchange: () => { options[def.key + k] = s.value; } },
      def.options[k].map((v) => h('option', { value: v, selected: v === options[def.key + k] }, meta?.values[v] || v)));
    fields.push(h('label', { class: 'rpt-f' }, h('span', null, meta?.label || k), s));
  });
  let userI = null;
  if (def.key === 'audit') { userI = h('input', { class: 'input', placeholder: 'e.g. name@gmail.com', value: options.audit_user || '', style: { width: '200px' } }); fields.push(h('label', { class: 'rpt-f' }, h('span', null, 'User (email contains)'), userI)); }
  const runBtn = h('button', { class: 'btn btn-blue', onclick: () => run() }, 'Show report');
  bar.append(...fields, h('label', { class: 'rpt-f' }, h('span', null, ' '), runBtn));

  async function run() {
    if (def.needs === 'batch' && !filters.batch_id) { clear(out).append(h('div', { class: 'card' }, emptyState('Choose a batch', 'This report is for one batch. Pick it above, and optionally a month.'))); return; }
    const opts = {};
    Object.keys(def.options || {}).forEach((k) => { opts[k] = options[def.key + k]; });
    if (userI) opts.user = options.audit_user = userI.value.trim();
    clear(out).append(h('div', { class: 'card card-pad' }, spinner(), ' Preparing the report…'));
    runBtn.disabled = true;
    try { show(out, await api.rptRun({ key: def.key, filters: { ...filters }, options: opts })); } catch (e) { clear(out).append(h('div', { class: 'card' }, emptyState('Could not prepare the report', e.message))); }
    finally { runBtn.disabled = false; }
  }
  run();
}

function tableEl(t, limit) {
  const rows = limit ? t.rows.slice(0, limit) : t.rows;
  const td = (c, r, bold) => {
    const v = r[c.k];
    if (c.t === 'mark') return h('td', { style: { textAlign: 'center', fontWeight: 700, color: MARK_COLOR[v] || 'inherit', padding: '8px 4px' } }, v ?? '');
    return h('td', { style: { textAlign: RIGHT.includes(c.t) ? 'right' : 'left', fontWeight: bold ? 700 : 400, whiteSpace: RIGHT.includes(c.t) || c.t === 'date' || String(v ?? '').length <= 32 ? 'nowrap' : 'normal' } }, fmtCell(c, v));
  };
  return h('div', { class: 'table-wrap' }, h('table', { class: 'grid rpt-grid' },
    h('thead', null, h('tr', null, t.columns.map((c) => h('th', { style: { textAlign: RIGHT.includes(c.t) ? 'right' : c.t === 'mark' ? 'center' : 'left', padding: c.t === 'mark' ? '10px 4px' : null } }, c.l)))),
    h('tbody', null, rows.map((r) => h('tr', null, t.columns.map((c) => td(c, r)))),
      t.total ? h('tr', { class: 'rpt-total' }, t.columns.map((c) => td(c, t.total, true))) : null)));
}

function show(out, rep) {
  const actions = rep.can_export
    ? [h('button', { class: 'btn btn-light btn-sm', onclick: () => downloadXlsx(rep) }, icon('download', 15), 'Excel'),
      h('button', { class: 'btn btn-light btn-sm', onclick: () => printPdf(rep) }, icon('print', 15), 'Print / PDF')]
    : [h('span', { class: 'cell-sub' }, 'Downloads are not enabled for your account.')];
  clear(out).append(
    h('div', { class: 'card card-pad', style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '14px' } },
      h('div', { style: { flex: 1, minWidth: '240px' } }, rep.subtitle ? h('div', { style: { fontWeight: 600 } }, rep.subtitle) : null, h('div', { class: 'cell-sub' }, rep.filters_text)), ...actions),
    rep.summary?.length ? h('div', { class: 'kpis' }, rep.summary.map((s) => h('div', { class: 'card kpi' }, h('div', null,
      h('div', { class: 'kpi-val' }, fmtCell({ t: s.t || 'num' }, s.v)), h('div', { class: 'kpi-label' }, s.l))))) : null,
    ...rep.tables.map((t) => h('div', { class: 'card', style: { marginBottom: '14px' } },
      h('div', { style: { padding: '14px 16px 4px', display: 'flex', alignItems: 'baseline', gap: '10px' } }, h('b', null, t.title), h('span', { class: 'cell-sub' }, t.rows.length + (t.rows.length === 1 ? ' row' : ' rows'))),
      t.rows.length ? tableEl(t, SCREEN_ROWS) : h('div', { class: 'cell-sub', style: { padding: '6px 16px 16px' } }, 'Nothing for these filters.'),
      t.rows.length > SCREEN_ROWS ? h('div', { class: 'cell-sub', style: { padding: '8px 16px 14px' } }, `Showing the first ${SCREEN_ROWS} of ${t.rows.length}. Download Excel for all rows.`) : null)),
    rep.notes?.length ? h('div', { class: 'card card-pad cell-sub' }, rep.notes.map((n) => h('div', null, n))) : null
  );
}

const fileBase = (rep) => `${rep.key}-report-${istToday()}`;

async function downloadXlsx(rep) {
  try { await api.rptExported({ key: rep.key, format: 'xlsx', filters_text: rep.filters_text }); } catch (e) { toast(e.message, 'error'); return; }
  const url = URL.createObjectURL(reportToXlsx(rep));
  const a = h('a', { href: url, download: fileBase(rep) + '.xlsx' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function printPdf(rep) {
  const w = window.open('', '_blank'); // open now, inside the click, so pop-up blockers allow it
  if (!w) { toast('Your browser blocked the report window. Allow pop-ups for this site and try again.', 'error'); return; }
  w.document.write('<p style="font-family:sans-serif;padding:20px">Preparing the report…</p>');
  try { await api.rptExported({ key: rep.key, format: 'pdf', filters_text: rep.filters_text }); } catch (e) { w.close(); toast(e.message, 'error'); return; }
  const logo = await logoDataUrl();
  const wide = rep.wide || rep.tables.some((t) => t.wide || t.columns.length > 8);
  const many = rep.tables.some((t) => t.columns.length > 14);
  const cell = (c, v, tag = 'td') => `<${tag} class="${RIGHT.includes(c.t) ? 'r' : c.t === 'mark' ? 'c m-' + esc(v || '') : ''}">${esc(c.t === 'mark' ? (v ?? '') : fmtCell(c, v))}</${tag}>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(rep.title)} · ${esc(rep.org)}</title><style>
@page { size: A4 ${wide ? 'landscape' : 'portrait'}; margin: 12mm 10mm 14mm; }
body { font-family: Arial, Helvetica, sans-serif; color: #1d2733; font-size: ${many ? 8.5 : 10.5}px; margin: 0; }
.toolbar { position: sticky; top: 0; background: #f4f6f8; border-bottom: 1px solid #dde3e8; padding: 10px 16px; display: flex; gap: 12px; align-items: center; font-size: 13px; }
.toolbar button { background: #2fc6f6; color: #fff; border: 0; border-radius: 6px; padding: 8px 14px; font-size: 13px; cursor: pointer; }
.page { padding: 14px 16px; }
header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #2fc6f6; padding-bottom: 8px; margin-bottom: 10px; }
header img { height: 40px; } header h1 { font-size: 17px; margin: 0; } header .org { font-size: 12px; color: #555; }
.meta { color: #555; margin-bottom: 10px; } .kpis { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.kpi { border: 1px solid #dde3e8; border-radius: 6px; padding: 6px 10px; } .kpi b { font-size: 14px; display: block; }
h2 { font-size: 12.5px; margin: 14px 0 5px; } table { border-collapse: collapse; width: 100%; page-break-inside: auto; }
th, td { border: 1px solid #cfd6dc; padding: 3px 5px; vertical-align: top; } th { background: #eef2f4; text-align: left; font-weight: 700; }
tr { page-break-inside: avoid; } thead { display: table-header-group; } .r { text-align: right; white-space: nowrap; } .c { text-align: center; }
.m-P { color: #1e7e34; font-weight: 700; } .m-A { color: #c62828; font-weight: 700; } .m-L { color: #b36b00; font-weight: 700; }
tr.total td { font-weight: 700; background: #f7f9fa; } .notes { color: #555; margin-top: 12px; } .empty { color: #777; font-style: italic; }
@media print { .toolbar { display: none; } .page { padding: 0; } }
</style></head><body>
<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button><span>A4 ${wide ? 'landscape' : 'portrait'}. In the print dialog choose “Save as PDF”.</span></div>
<div class="page"><header>${logo ? `<img src="${logo}" alt="">` : ''}<div><h1>${esc(rep.title)}</h1><div class="org">${esc(rep.org)}</div></div></header>
<div class="meta">${rep.subtitle ? `<b>${esc(rep.subtitle)}</b><br>` : ''}${esc(rep.filters_text)}<br>Generated ${esc(new Date(rep.generated_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))} by ${esc(rep.generated_by)}</div>
${rep.summary?.length ? `<div class="kpis">${rep.summary.map((s) => `<div class="kpi"><b>${esc(fmtCell({ t: s.t || 'num' }, s.v))}</b>${esc(s.l)}</div>`).join('')}</div>` : ''}
${rep.tables.map((t) => `<h2>${esc(t.title)}</h2>${t.rows.length ? `<table><thead><tr>${t.columns.map((c) => `<th class="${RIGHT.includes(c.t) ? 'r' : c.t === 'mark' ? 'c' : ''}">${esc(c.l)}</th>`).join('')}</tr></thead><tbody>
${t.rows.map((r) => `<tr>${t.columns.map((c) => cell(c, r[c.k])).join('')}</tr>`).join('\n')}
${t.total ? `<tr class="total">${t.columns.map((c) => cell(c, t.total[c.k])).join('')}</tr>` : ''}</tbody></table>` : '<div class="empty">Nothing for these filters.</div>'}`).join('\n')}
${rep.notes?.length ? `<div class="notes">${rep.notes.map((n) => esc(n)).join('<br>')}</div>` : ''}
</div></body></html>`;
  w.document.open(); w.document.write(html); w.document.close();
}
