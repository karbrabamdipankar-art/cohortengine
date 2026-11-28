// Audit log: who changed what, when. Read-only.
import { h, pill, fmtDateTime } from '../ui.js?v=0.20.0';
import { mountList } from '../listPage.js?v=0.20.0';

export const MODULE = 'audit';
const ACTION_PILL = { create: 'green', update: 'blue', delete: 'red', deactivate: 'orange', activate: 'green', login: 'grey' };
const ENTITY_OPTS = ['users', 'centres', 'projects', 'lists', 'settings', 'roles'].map((v) => ({ value: v, label: v }));
const ACTION_OPTS = Object.keys(ACTION_PILL).map((v) => ({ value: v, label: v }));

export function mount(view, args) {
  return mountList(view, args, {
    module: MODULE, entity: 'audit', base: '#/audit', title: 'Audit log', readOnly: true,
    subtitle: 'Every change and sign-in is recorded here (latest 500 shown).',
    columns: [
      { label: 'When', render: (r) => h('span', { class: 'muted' }, fmtDateTime(r.at)) },
      { label: 'User', render: (r) => r.user_email },
      { label: 'Action', render: (r) => pill(r.action, ACTION_PILL[r.action] || 'grey') },
      { label: 'Area', render: (r) => r.entity },
      { label: 'Record', render: (r) => h('span', { class: 'mono' }, r.record_id || '') },
      { label: 'Summary', render: (r) => r.summary }
    ],
    searchText: (r) => [r.user_email, r.action, r.entity, r.record_id, r.summary].join(' '),
    chips: [
      { key: 'all', label: 'All' },
      { key: 'changes', label: 'Changes', test: (r) => r.action !== 'login' },
      { key: 'logins', label: 'Sign-ins', test: (r) => r.action === 'login' }
    ],
    filters: [
      { key: 'entity', label: 'Area', options: () => ENTITY_OPTS, test: (r, v) => r.entity === v },
      { key: 'action', label: 'Action', options: () => ACTION_OPTS, test: (r, v) => r.action === v }
    ],
    heading: (r) => ({ title: `${r.action} · ${r.entity || ''}`, subtitle: `${fmtDateTime(r.at)} by ${r.user_email}` }),
    sections: (r) => [
      {
        title: 'Event',
        fields: [{ key: '_detail', label: '', type: 'custom', readOnly: true, render: () => ({ el: detail(r), get: () => '' }) }]
      }
    ]
  });
}

function detail(r) {
  let changes = null;
  try { changes = r.changes ? JSON.parse(r.changes) : null; } catch (_) { changes = r.changes; }
  const rows = [];
  if (changes && typeof changes === 'object') {
    for (const [k, v] of Object.entries(changes)) {
      if (Array.isArray(v)) rows.push(h('tr', { style: { cursor: 'default' } }, h('td', null, h('b', null, k)), h('td', { class: 'muted' }, short(v[0])), h('td', null, short(v[1]))));
      else rows.push(h('tr', { style: { cursor: 'default' } }, h('td', null, h('b', null, k)), h('td', { colspan: 2, class: 'mono' }, JSON.stringify(v))));
    }
  }
  return h('div', null,
    h('dl', { class: 'kv' },
      h('dt', null, 'Summary'), h('dd', null, r.summary || '—'),
      h('dt', null, 'Record'), h('dd', { class: 'mono' }, r.record_id || '—'),
      h('dt', null, 'Event ID'), h('dd', { class: 'mono' }, r.id)),
    rows.length ? h('table', { class: 'grid', style: { marginTop: '14px' } },
      h('thead', null, h('tr', null, h('th', null, 'Field'), h('th', null, 'Before'), h('th', null, 'After'))), h('tbody', null, rows)) : null);
}

function short(v) {
  const s = v === undefined || v === null || v === '' ? '—' : String(v);
  return s.length > 160 ? s.slice(0, 160) + '…' : s;
}
