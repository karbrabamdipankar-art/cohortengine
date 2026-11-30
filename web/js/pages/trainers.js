// Trainers: profile, linked sign-in account, courses & centres, pay, bank (encrypted).
import { h, avatar, pill, isTrue } from '../ui.js?v=0.20.2';
import { mountList, activeToggle } from '../listPage.js?v=0.20.2';
import { api } from '../api.js?v=0.20.2';
import { state, can, me, listOptions, centreCode, centreOptions, courseOptions } from '../state.js?v=0.20.2';

export const MODULE = 'trainers';
const isActive = (r) => isTrue(r.active);
const REVEAL = ['super_admin', 'founder_ceo', 'centre_manager', 'accounts'];

export function mount(view, args) {
  let users = [];
  if (can('users')) api.list('users').then((u) => { users = u; }).catch(() => {});
  const userOpts = () => users.filter((u) => isTrue(u.active)).map((u) => ({ value: u.id, label: `${u.name} <${u.email}>` }));

  return mountList(view, args, {
    module: MODULE, entity: 'trainers', base: '#/trainers', title: 'Trainers', createLabel: 'Add trainer', refreshMeta: true,
    emptyText: 'Add your trainers. Link each one to their sign-in account so they can mark attendance.',
    columns: [
      { label: 'Trainer', render: (r) => h('div', { class: 'cell-main' }, avatar(r.name, '', 32), h('div', null, h('div', { class: 'cell-title' }, r.name), h('div', { class: 'cell-sub' }, r.qualifications ? r.qualifications.slice(0, 60) : ''))) },
      { label: 'Phone', render: (r) => r.phone },
      { label: 'Centres', render: (r) => h('span', { class: 'muted' }, String(r.centre_ids || '').split(',').filter(Boolean).map(centreCode).join(', ') || 'All') },
      { label: 'Sign-in', render: (r) => r.user_id ? pill('Linked', 'blue') : pill('No account', 'orange') },
      { label: 'Type', render: (r) => h('span', { class: 'muted' }, r.employment_type || '') },
      { label: 'Status', render: (r) => isActive(r) ? pill('Active', 'green') : pill('Inactive', 'grey') }
    ],
    searchText: (r) => [r.name, r.phone, r.email, r.qualifications].join(' '),
    chips: [{ key: 'all', label: 'All' }, { key: 'active', label: 'Active', test: isActive }, { key: 'inactive', label: 'Inactive', test: (r) => !isActive(r) }],
    newRecord: () => ({ active: true }),
    heading: (r, isNew) => isNew ? { title: 'New trainer' } : { title: r.name, subtitle: `${r.id}${isActive(r) ? '' : ' · Inactive'}` },
    sections: (r, isNew) => [
      {
        title: 'About trainer',
        fields: [
          { key: 'name', label: 'Full name', required: true },
          { key: 'gender', label: 'Gender', type: 'select', options: () => listOptions('gender') },
          { key: 'phone', label: 'Phone', type: 'tel', required: true },
          { key: 'email', label: 'Email', type: 'email' },
          {
            key: 'user_id', label: 'Sign-in account', type: 'select', options: userOpts, readOnly: !can('users'),
            help: 'Link the CohortEngine user (role Trainer) so they see their batches. Create the user first under Users.'
          },
          { key: 'experience_years', label: 'Years of experience', type: 'number' },
          { key: 'qualifications', label: 'Qualifications & certifications', type: 'textarea' }
        ]
      },
      {
        title: 'Assignment',
        note: 'Leave centres empty if the trainer can work at any centre.',
        fields: [
          { key: 'course_ids', label: 'Courses they can teach', type: 'multi', options: courseOptions },
          { key: 'centre_ids', label: 'Centres', type: 'multi', options: centreOptions }
        ]
      },
      {
        title: 'Engagement & pay',
        fields: [
          { key: 'employment_type', label: 'Engagement', type: 'select', options: () => listOptions('employment_type') },
          { key: 'pay_basis', label: 'Paid', type: 'select', options: () => listOptions('pay_basis') },
          { key: 'pay_rate', label: 'Rate (₹)', type: 'number' },
          { key: 'bank_name', label: 'Bank name' },
          {
            key: 'bank_account', label: 'Bank account no.', type: 'secret', masked: r.bank_account_masked,
            reveal: !isNew && REVEAL.includes(me().role) ? () => api.reveal('trainers', r.id, 'bank_account') : null,
            help: 'Stored encrypted. Only Super Admin, Centre Manager and Accounts can view it, and every view is logged.'
          },
          { key: 'ifsc', label: 'IFSC' }
        ]
      },
      { title: 'Notes', fields: [{ key: 'notes', label: 'Notes', type: 'textarea' }] }
    ],
    actions: (r, ctx) => activeToggle('trainers', r, ctx, { what: 'trainer', module: MODULE })
  });
}
