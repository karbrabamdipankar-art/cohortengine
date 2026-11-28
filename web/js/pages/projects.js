// Projects: funded projects with targets per centre. (Bills & payments come with Project finance, phase 1.)
import { h, pill, fmtDate, fmtMoney, fmtNum, confirmDialog } from '../ui.js?v=0.16.0';
import { mountList } from '../listPage.js?v=0.16.0';
import { state, listOptions } from '../state.js?v=0.16.0';

export const MODULE = 'projects';

const STATUS_PILL = { Proposed: 'grey', Approved: 'blue', Running: 'green', Completed: 'purple', Closed: 'grey' };

export function parseTargets(v) {
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; }
}

export function mount(view, args) {
  return mountList(view, args, {
    module: MODULE, entity: 'projects', base: '#/projects', title: 'Projects', createLabel: 'Add project', refreshMeta: true,
    panelWidth: 'min(900px, 94vw)',
    emptyText: 'Add an approved project with its targets.',
    columns: [
      { label: 'Project', render: (r) => h('div', { class: 'cell-main' }, pill(r.code, 'brand'), h('div', null, h('div', { class: 'cell-title' }, r.name), h('div', { class: 'cell-sub' }, r.ref_no ? 'Ref. ' + r.ref_no : ''))) },
      { label: 'Funder', render: (r) => h('span', { class: 'muted' }, r.funder || '') },
      { label: 'Period', render: (r) => h('span', { class: 'muted' }, [fmtDate(r.start_date), fmtDate(r.end_date)].filter(Boolean).join(' – ')) },
      { label: 'Targets', render: (r) => `${fmtNum(r.target_batches)} batches · ${fmtNum(r.target_students)} students` },
      { label: 'Sanctioned', render: (r) => r.sanctioned_amount ? fmtMoney(r.sanctioned_amount) : h('span', { class: 'muted' }, 'Not set') },
      { label: 'Status', render: (r) => r.status ? pill(r.status, STATUS_PILL[r.status] || 'grey') : '' }
    ],
    searchText: (r) => [r.code, r.name, r.ref_no, r.funder, r.status].join(' '),
    chips: [
      { key: 'all', label: 'All' },
      { key: 'live', label: 'Approved / running', test: (r) => ['Approved', 'Running'].includes(r.status) },
      { key: 'done', label: 'Completed / closed', test: (r) => ['Completed', 'Closed'].includes(r.status) }
    ],
    newRecord: () => ({ status: 'Proposed', batch_size: '20' }),
    heading: (r, isNew) => isNew ? { title: 'New project' } : { title: r.name, subtitle: `${r.code}${r.ref_no ? ' · Ref. ' + r.ref_no : ''}` },
    sections: (r, isNew) => [
      {
        title: 'About project',
        fields: [
          { key: 'code', label: 'Short code', required: true, readOnly: !isNew, help: 'e.g. JRP-2026. Cannot be changed later.' },
          { key: 'status', label: 'Status', type: 'select', options: () => listOptions('project_status') },
          { key: 'name', label: 'Project name', required: true, full: true },
          { key: 'ref_no', label: 'Proposal / sanction ref. no.' },
          { key: 'ref_date', label: 'Ref. date', type: 'date' },
          { key: 'course_name', label: 'Course(s)', full: true },
          { key: 'description', label: 'Objective / description', type: 'textarea' }
        ]
      },
      {
        title: 'Funder',
        fields: [
          { key: 'funder', label: 'Funding department / organisation', full: true },
          { key: 'funder_address', label: 'Address used on reports and bills', type: 'textarea' }
        ]
      },
      {
        title: 'Period, targets & money',
        note: 'How and when the funder pays is NOT fixed here. Bills, partial claims and payments are tracked in Project finance (phase 1), always reconciled to this sanctioned amount.',
        fields: [
          { key: 'start_date', label: 'Start date', type: 'date' },
          { key: 'end_date', label: 'End date', type: 'date' },
          { key: 'batch_size', label: 'Students per batch', type: 'number' },
          { key: 'target_batches', label: 'Target batches', type: 'number' },
          { key: 'target_students', label: 'Target students', type: 'number' },
          { key: 'sanctioned_amount', label: 'Sanctioned amount (₹)', type: 'number', help: 'Total approved budget.' }
        ]
      },
      {
        title: 'Targets per centre',
        fields: [{ key: 'centre_targets', label: 'Targets per centre', type: 'custom', render: targetsField }]
      },
      { title: 'Notes', fields: [{ key: 'notes', label: 'Internal notes', type: 'textarea' }] }
    ],
    beforeSave: async (v) => {
      const t = parseTargets(v.centre_targets);
      const b = t.reduce((a, x) => a + Number(x.batches || 0), 0);
      const s = t.reduce((a, x) => a + Number(x.students || 0), 0);
      const tb = Number(v.target_batches || 0);
      const ts = Number(v.target_students || 0);
      if (t.length && (b !== tb || s !== ts)) {
        const ok = await confirmDialog({
          title: 'Targets don’t add up',
          text: `Centre targets total ${b} batches / ${s} students, but the project targets are ${tb} batches / ${ts} students. Save anyway?`,
          okLabel: 'Save anyway'
        });
        if (!ok) throw new Error('Not saved. Adjust the targets and try again.');
      }
      return v;
    }
  });
}

/** Custom field: table of centres with target batches and students. Value = JSON string. */
function targetsField(value, readOnly) {
  const current = {};
  for (const t of parseTargets(value)) current[t.centre_id] = t;
  const centres = state.meta.centres;
  const rows = centres.map((c) => {
    const b = h('input', { class: 'input', type: 'number', min: '0', value: current[c.id]?.batches ?? '', readOnly, oninput: total, 'aria-label': `${c.code} batches` });
    const s = h('input', { class: 'input', type: 'number', min: '0', value: current[c.id]?.students ?? '', readOnly, oninput: total, 'aria-label': `${c.code} students` });
    return { c, b, s };
  });
  const totB = h('b');
  const totS = h('b');
  function total() {
    totB.textContent = rows.reduce((a, r) => a + Number(r.b.value || 0), 0);
    totS.textContent = rows.reduce((a, r) => a + Number(r.s.value || 0), 0);
  }
  total();
  const el = h('div', { class: 'table-wrap' },
    h('table', { class: 'grid targets-table' },
      h('thead', null, h('tr', null, h('th', null, 'Centre'), h('th', null, 'District'), h('th', null, 'Batches'), h('th', null, 'Students'))),
      h('tbody', null,
        rows.map((r) => h('tr', { style: { cursor: 'default' } }, h('td', null, h('b', null, r.c.code), ' ', r.c.name), h('td', { class: 'muted' }, r.c.district || ''), h('td', null, r.b), h('td', null, r.s))),
        h('tr', { style: { cursor: 'default' } }, h('td', null, h('b', null, 'Total')), h('td'), h('td', null, totB), h('td', null, totS))
      )),
    centres.length ? null : h('div', { class: 'muted' }, 'Add centres first.'));
  return {
    el,
    get: () => JSON.stringify(rows
      .filter((r) => Number(r.b.value || 0) || Number(r.s.value || 0))
      .map((r) => ({ centre_id: r.c.id, batches: Number(r.b.value || 0), students: Number(r.s.value || 0) })))
  };
}
