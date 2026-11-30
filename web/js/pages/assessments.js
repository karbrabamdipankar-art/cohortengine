// Assessments & certificates: certificate register (search, view, PDF, revoke) and all assessments across batches.
import { h, clear, pill, fmtDate, toast, formDialog, spinner, emptyState } from '../ui.js?v=0.20.2';
import { icon } from '../icons.js?v=0.20.2';
import { api, saveBase64, siteUrl } from '../api.js?v=0.20.2';
import { can, me, centreCode } from '../state.js?v=0.20.2';
import { setTopTabs } from '../shell.js?v=0.20.2';
import { renderCertificates } from '../certificate.js?v=0.20.2';
import { logoDataUrl } from '../report.js?v=0.20.2';

export const MODULE = 'assessments';

export function mount(view, args) {
  let mode = 'certificates';
  let certs = null, assess = null, batches = null;
  let query = '';
  const body = h('div');
  const search = h('input', { type: 'search', placeholder: 'Certificate no., name or code', oninput: (e) => { query = e.target.value.toLowerCase(); draw(); } });
  view.append(h('div', { class: 'page-head' },
    h('h1', { class: 'page-title' }, 'Assessments & certificates'),
    h('a', { class: 'btn btn-light', href: 'verify.html', target: '_blank', rel: 'noopener' }, 'Public verification page'),
    h('label', { class: 'search' }, icon('search', 16), search)), body);

  function route(a) {
    mode = a[0] === 'assessments' ? 'assessments' : 'certificates';
    setTopTabs([['certificates', 'Certificate register'], ['assessments', 'Assessments']].map(([k, l]) => ({ label: l, href: '#/assessments/' + k, active: k === mode })));
    load();
  }

  async function load() {
    clear(body).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    try {
      if (!batches) batches = await api.list('batches').catch(() => []);
      if (mode === 'certificates') certs = await api.certList();
      else assess = await api.list('assessments');
      draw();
    } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); }
  }
  const batch = (id) => batches.find((b) => b.id === id) || {};

  async function view1(c) {
    const w = window.open('', '_blank');
    if (!w) { toast('Allow pop-ups for this site to view certificates.', 'error'); return; }
    w.document.write('<p style="font-family:sans-serif;padding:20px">Preparing…</p>');
    try { const d = await api.certData(c.id); w.document.open(); w.document.write(renderCertificates([d], { logo: await logoDataUrl(), toolbar: true })); w.document.close(); }
    catch (e) { w.close(); toast(e.message, 'error'); }
  }

  function draw() {
    clear(body);
    if (mode === 'certificates') {
      const list = certs.filter((c) => !query || [c.cert_no, c.student_name, c.verify_code, c.course_name, c.batch_code].join(' ').toLowerCase().includes(query));
      const live = certs.filter((c) => c.status !== 'Revoked').length;
      body.append(h('div', { class: 'muted', style: { color: 'rgba(255,255,255,.8)', marginBottom: '10px' } },
        `${live} valid certificate(s) · ${certs.length - live} revoked. Issue certificates from a batch: Batches → open batch → Certificates.`));
      body.append(h('div', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Certificate no.', 'Student', 'Course', 'Batch', 'Grade', 'Issued', 'Status', ''].map((t) => h('th', null, t)))),
        h('tbody', null, list.map((c) => h('tr', null,
          h('td', null, h('b', null, c.cert_no), h('div', { class: 'cell-sub' }, 'Code ' + c.verify_code)),
          h('td', null, c.student_name), h('td', { class: 'muted' }, c.course_name),
          h('td', null, h('a', { href: '#/batches/' + encodeURIComponent(c.batch_id) }, c.batch_code)),
          h('td', null, c.grade || ''), h('td', null, fmtDate(c.issued_on)),
          h('td', null, c.status === 'Revoked' ? h('span', { title: c.revoked_reason }, pill('Revoked', 'red')) : pill('Valid', 'green')),
          h('td', { style: { whiteSpace: 'nowrap' } },
            h('button', { class: 'btn btn-text btn-sm', onclick: () => view1(c) }, 'View'),
            c.file_id ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => { try { saveBase64(await api.certDownload(c.id)); } catch (e) { toast(e.message, 'error'); } } }, 'PDF') : null,
            h('button', { class: 'btn btn-text btn-sm', title: 'Copy the public verification link', onclick: async () => {
              const url = siteUrl() + 'verify.html?c=' + c.verify_code;
              try { await navigator.clipboard.writeText(url); toast('Verification link copied', 'success'); } catch (e) { toast(url, 'info'); }
            } }, 'Copy link'),
            c.status !== 'Revoked' && (me().role === 'super_admin' || can(MODULE, 'delete')) ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => {
              const v = await formDialog({ title: `Revoke ${c.cert_no}?`, danger: true, okLabel: 'Revoke', fields: [{ key: 'reason', label: 'Reason', type: 'textarea', required: true }] });
              if (!v) return;
              try { await api.certRevoke(c.id, v.reason); toast('Revoked', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
            } }, 'Revoke') : null))))))
        : emptyState(certs.length ? 'Nothing matches' : 'No certificates yet', 'Certificates are issued from each batch once training is over.')));
    } else {
      const list = assess.filter((a) => !query || [a.name, a.type, batch(a.batch_id).code].join(' ').toLowerCase().includes(query))
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
      body.append(h('div', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Date', 'Assessment', 'Type', 'Batch', 'Centre', 'Pass mark', 'Status'].map((t) => h('th', null, t)))),
        h('tbody', null, list.map((a) => h('tr', { onclick: () => { location.hash = '#/batches/' + encodeURIComponent(a.batch_id); } },
          h('td', null, fmtDate(a.date)), h('td', null, h('b', null, a.name)), h('td', null, pill(a.type, a.type === 'Internal' ? 'grey' : 'blue')),
          h('td', null, batch(a.batch_id).code || a.batch_id), h('td', null, centreCode(a.centre_id)), h('td', null, a.pass_pct + '%'),
          h('td', null, pill(a.status, a.status === 'Done' ? 'green' : 'orange')))))))
        : emptyState('No assessments yet', 'Add assessments from a batch: Batches → open batch → Assessments.')));
    }
  }

  route(args);
  return { update: route };
}
