// Users: staff and view-only accounts, roles, centre/project access, activate/deactivate.
import { h, avatar, pill, fmtDateTime, isTrue } from '../ui.js?v=0.20.1';
import { mountList, activeToggle } from '../listPage.js?v=0.20.1';
import { state, me, roleLabel, listOptions } from '../state.js?v=0.20.1';

export const MODULE = 'users';
const isActive = (r) => isTrue(r.active);

export function mount(view, args) {
  const roleOpts = () => state.meta.roles
    .filter((r) => r.key !== 'super_admin' || me().role === 'super_admin')
    .map((r) => ({ value: r.key, label: r.label }));
  const centreOpts = () => state.meta.centres.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }));
  const projectOpts = () => state.meta.projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }));

  return mountList(view, args, {
    module: MODULE, entity: 'users', base: '#/users', title: 'Users', createLabel: 'Add user',
    emptyText: 'Add staff and view-only accounts. Each person signs in with their own Google account.',
    columns: [
      { label: 'Name', render: (r) => h('div', { class: 'cell-main' }, avatar(r.name || '?', '', 32), h('div', null, h('div', { class: 'cell-title' }, r.name), h('div', { class: 'cell-sub' }, r.email))) },
      { label: 'Role', render: (r) => pill(roleLabel(r.role), r.role === 'super_admin' ? 'purple' : r.role === 'viewer' ? 'grey' : 'blue') },
      { label: 'Access', render: (r) => h('span', { class: 'muted' }, accessText(r)) },
      { label: 'Designation', render: (r) => h('span', { class: 'muted' }, r.designation || '') },
      { label: 'Status', render: (r) => isActive(r) ? pill('Active', 'green') : pill('Deactivated', 'red') },
      { label: 'Last sign-in', render: (r) => h('span', { class: 'muted' }, r.last_login ? fmtDateTime(r.last_login) : 'Never') }
    ],
    searchText: (r) => [r.name, r.email, r.phone, r.designation, roleLabel(r.role)].join(' '),
    chips: [
      { key: 'all', label: 'All' },
      { key: 'active', label: 'Active', test: isActive },
      { key: 'inactive', label: 'Deactivated', test: (r) => !isActive(r) }
    ],
    filters: [{ key: 'role', label: 'Role', options: () => state.meta.roles.map((r) => ({ value: r.key, label: r.label })), test: (r, v) => r.role === v }],
    newRecord: () => ({ role: 'trainer', active: true }),
    heading: (r, isNew) => isNew
      ? { title: 'New user', subtitle: 'They will sign in with this Google account.' }
      : { title: r.name, subtitle: `${roleLabel(r.role)} · ${r.email}${isActive(r) ? '' : ' · Deactivated'}` },
    lockRecord: (r) => r.role === 'super_admin' && me().role !== 'super_admin',
    sections: () => [
      {
        title: 'About user',
        fields: [
          { key: 'name', label: 'Full name', required: true },
          { key: 'email', label: 'Google account email', type: 'email', required: true, help: 'Must be the Gmail / Google account they will sign in with.' },
          { key: 'phone', label: 'Phone', type: 'tel', placeholder: '+91' },
          { key: 'designation', label: 'Designation', type: 'select', options: () => listOptions('designation') },
          { key: 'role', label: 'Role', type: 'select', required: true, options: roleOpts, full: true, help: roleHelp() }
        ]
      },
      {
        title: 'Access',
        note: 'Leave centres and projects empty to give access to all of them. For Viewer accounts, tick only what they should see.',
        fields: [
          { key: 'centre_ids', label: 'Centres', type: 'multi', options: centreOpts },
          { key: 'project_ids', label: 'Projects', type: 'multi', options: projectOpts },
          { key: 'can_download_reports', label: 'Can download reports (for Viewer accounts)', type: 'check' }
        ]
      }
    ],
    beforeSave: (v) => {
      if (v.role === 'viewer' && !v.centre_ids && !v.project_ids) {
        throw new Error('Viewer accounts need at least one centre or project ticked, so they only see what they should.');
      }
      return v;
    },
    actions: (r, ctx) => activeToggle('users', r, ctx, { what: 'user', module: MODULE })
  });
}

function accessText(r) {
  if (r.role === 'super_admin') return 'Everything';
  const c = String(r.centre_ids || '').split(',').filter(Boolean).length;
  const p = String(r.project_ids || '').split(',').filter(Boolean).length;
  const parts = [c ? `${c} centre${c > 1 ? 's' : ''}` : 'All centres', p ? `${p} project${p > 1 ? 's' : ''}` : 'all projects'];
  return parts.join(', ');
}

function roleHelp() {
  return state.meta.roles.map((r) => `${r.label}: ${r.desc}`).join('  •  ');
}
