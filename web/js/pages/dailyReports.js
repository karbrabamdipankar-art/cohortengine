// Daily reports & photos (#/daily): every past training day with its daily report and class photos,
// filtered by dates, centre, batch and report status. Opening a row goes to that day's screen.
import { h, clear, pill, fmtDate, fmtDateTime, spinner, emptyState } from '../ui.js?v=0.20.2';
import { icon } from '../icons.js?v=0.20.2';
import { api } from '../api.js?v=0.20.2';
import { state, centreOptions } from '../state.js?v=0.20.2';
import { setTopTabs } from '../shell.js?v=0.20.2';

export const MODULE = 'daily_reports';

const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const shift = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

const filters = { from: '', to: '', centre_id: '', batch_id: '', status: '' };
let batches = null;

export function mount(view) {
  sessionStorage.setItem('ce_day_back', '#/daily');
  setTopTabs([{ label: 'Daily reports & photos', href: '#/daily', active: true }, { label: 'Day board', href: '#/attendance' }]);
  if (!filters.to) { filters.to = istToday(); filters.from = shift(filters.to, -6); }
  page(view);
  return { update: () => {} };
}

function field(label, el) { return h('label', { class: 'rpt-f' }, h('span', null, label), el); }
function select(value, opts, onchange, any = 'All') {
  const s = h('select', { class: 'input', style: { width: 'auto', minWidth: '140px', maxWidth: '260px' }, onchange: () => onchange(s.value) },
    h('option', { value: '' }, any), opts.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value) }, o.label)));
  return s;
}

async function page(view) {
  clear(view);
  view.append(h('div', { class: 'page-head' },
    h('h1', { class: 'page-title' }, 'Daily reports & photos'),
    h('div', { class: 'page-sub' }, 'Each training day’s report and class photos. Open a day to add or correct them.')));
  const bar = h('div', { class: 'card card-pad rpt-bar' }, spinner());
  const out = h('div');
  view.append(bar, out);

  if (!batches) { try { batches = await api.list('batches'); } catch (_) { batches = []; } }
  const run = () => load(out);
  const from = h('input', { type: 'date', class: 'input', value: filters.from, onchange: () => { filters.from = from.value; run(); } });
  const to = h('input', { type: 'date', class: 'input', value: filters.to, max: istToday(), onchange: () => { filters.to = to.value; run(); } });
  const quick = h('select', { class: 'input', style: { width: 'auto' }, onchange: () => {
    const t = istToday();
    if (quick.value === 'today') { filters.from = t; filters.to = t; }
    if (quick.value === 'week') { filters.from = shift(t, -6); filters.to = t; }
    if (quick.value === 'month') { filters.from = t.slice(0, 8) + '01'; filters.to = t; }
    if (quick.value === '30') { filters.from = shift(t, -29); filters.to = t; }
    from.value = filters.from; to.value = filters.to; quick.value = ''; run();
  } }, h('option', { value: '' }, 'Quick dates…'), h('option', { value: 'today' }, 'Today'), h('option', { value: 'week' }, 'Last 7 days'),
  h('option', { value: 'month' }, 'This month'), h('option', { value: '30' }, 'Last 30 days'));
  const batchOpts = () => batches.filter((b) => b.status !== 'Cancelled' && (!filters.centre_id || String(b.centre_id) === String(filters.centre_id)))
    .map((b) => ({ value: b.id, label: b.code }));
  let batchSel = select(filters.batch_id, batchOpts(), (v) => { filters.batch_id = v; run(); });
  const batchField = field('Batch', batchSel);
  const centres = centreOptions();
  clear(bar).append(
    field('From', from), field('To', to), field(' ', quick),
    centres.length > 1 ? field('Centre', select(filters.centre_id, centres, (v) => {
      filters.centre_id = v; filters.batch_id = '';
      const n = select('', batchOpts(), (x) => { filters.batch_id = x; run(); }); batchSel.replaceWith(n); batchSel = n; run();
    })) : null,
    batchField,
    field('Report', select(filters.status, [{ value: 'pending', label: 'Not submitted' }, { value: 'submitted', label: 'Submitted' }], (v) => { filters.status = v; run(); })));
  run();
}

async function load(out) {
  clear(out).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let d;
  try { d = await api.dailyLog({ ...filters }); }
  catch (e) { clear(out).append(h('div', { class: 'card' }, emptyState('Could not load', e.code === 'network' ? 'This page needs the internet. Training days you opened before still work from the Day board.' : e.message))); return; }
  clear(out);
  const photos = d.rows.reduce((a, r) => a + r.photos, 0);
  const short = d.rows.filter((r) => r.photos < d.photos_min).length;
  out.append(h('div', { class: 'kpi-row', style: { display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' } },
    tile('Training days', d.total), tile('Reports submitted', `${d.submitted} / ${d.rows.length}`),
    tile('Class photos', photos), d.photos_min ? tile(`Days under ${d.photos_min} photo${d.photos_min === 1 ? '' : 's'}`, short) : null));
  if (!d.rows.length) { out.append(h('div', { class: 'card' }, emptyState('No training days', `Nothing held between ${fmtDate(d.from)} and ${fmtDate(d.to)} with these filters.`))); return; }
  const list = h('div', { class: 'card' }, d.rows.map((r) => row(r, d)));
  out.append(list);
  if (d.total > d.rows.length) out.append(h('div', { class: 'muted', style: { margin: '10px 4px', fontSize: '13px' } }, `Showing the latest ${d.rows.length} of ${d.total} days. Narrow the dates to see the rest.`));
}

function tile(label, value) {
  return h('div', { class: 'card card-pad', style: { minWidth: '150px', flex: '1 1 150px' } },
    h('div', { class: 'cell-sub' }, label), h('div', { style: { fontSize: '22px', fontWeight: 700 } }, String(value)));
}

function row(r, d) {
  const status = r.report === 'submitted' ? pill('Submitted', 'green') : r.report === 'draft' ? pill('Draft', 'orange') : pill('No report', 'red');
  const photoPill = pill(`${r.photos} photo${r.photos === 1 ? '' : 's'}`, r.photos >= (d.photos_min || 0) ? 'blue' : 'orange');
  return h('a', { href: '#/attendance/' + encodeURIComponent(r.session_id), class: 'dr-row' },
    h('div', { class: 'dr-main' },
      h('div', { class: 'dr-head' },
        h('b', null, `${r.batch_code} · Day ${r.day_no}`),
        h('span', { class: 'cell-sub' }, ` ${fmtDate(r.date)}${r.centre_code ? ' · ' + r.centre_code : ''}${r.trainer ? ' · ' + r.trainer : ''}`)),
      h('div', { class: 'dr-pills' }, status, photoPill, r.units ? pill(`${r.units} unit${r.units === 1 ? '' : 's'} covered`, 'grey') : null),
      r.summary ? h('div', { class: 'dr-text' }, r.summary) : null,
      r.issues ? h('div', { class: 'dr-text warn-text' }, icon('complaints', 13), ' ', r.issues) : null,
      r.submitted_at ? h('div', { class: 'cell-sub' }, `Submitted ${fmtDateTime(r.submitted_at)}${r.submitted_by ? ' by ' + r.submitted_by : ''}`) : null),
    r.thumbs.some((t) => t.thumb) ? h('div', { class: 'dr-thumbs' }, r.thumbs.filter((t) => t.thumb).map((t) => h('img', { src: t.thumb || '', alt: `Class photo ${fmtDateTime(t.taken_at)}`, loading: 'lazy' }))) : null);
}
