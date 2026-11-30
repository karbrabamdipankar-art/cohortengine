// Students: registration with Employment Exchange details, encrypted ID/bank numbers, import from Excel/CSV.
import { h, avatar, pill, fmtDate } from '../ui.js?v=0.20.1';
import { icon } from '../icons.js?v=0.20.1';
import { mountList } from '../listPage.js?v=0.20.1';
import { api } from '../api.js?v=0.20.1';
import { state, can, me, listOptions, centreCode, centreOptions, projectOptions, projectName } from '../state.js?v=0.20.1';
import { openImport } from './studentImport.js?v=0.20.1';
import { timeline } from '../workspace.js?v=0.20.1';

export const MODULE = 'students';
const STATUS_PILL = { Registered: 'grey', Enrolled: 'blue', 'In training': 'purple', Completed: 'green', 'Dropped out': 'red' };
const REVEAL_ID = ['super_admin', 'founder_ceo', 'centre_manager'];
const REVEAL_BANK = ['super_admin', 'founder_ceo', 'centre_manager', 'accounts'];
const yesNo = [{ value: 'No', label: 'No' }, { value: 'Yes', label: 'Yes' }];

export function mount(view, args) {
  const statuses = state.meta.student_statuses || [];
  return mountList(view, args, {
    module: MODULE, entity: 'students', base: '#/students', title: 'Students', createLabel: 'Register student',
    panelWidth: 'min(900px, 94vw)',
    emptyText: 'Register students one by one, or import the Employment Exchange referral list.',
    headerActions: ({ reload }) => can(MODULE, 'create')
      ? h('button', { class: 'btn btn-ghost', onclick: () => openImport({ onDone: reload }) }, icon('reports', 16), 'Import list')
      : null,
    columns: [
      { label: 'Student', render: (r) => h('div', { class: 'cell-main' }, avatar(r.name || '?', '', 32), h('div', null, h('div', { class: 'cell-title' }, r.name), h('div', { class: 'cell-sub' }, `${r.id}${r.gender ? ' · ' + r.gender : ''}${r.dob ? ' · ' + fmtDate(r.dob) : ''}`))) },
      { label: 'Phone', render: (r) => r.phone },
      { label: 'Exchange reg. no.', render: (r) => r.ee_reg_no || h('span', { class: 'muted' }, '—') },
      { label: 'Qualification', render: (r) => h('span', { class: 'muted' }, r.qualification || '') },
      { label: 'Centre', render: (r) => centreCode(r.centre_id) || h('span', { class: 'muted' }, '—') },
      { label: 'Status', render: (r) => pill(r.status || 'Registered', STATUS_PILL[r.status] || 'grey') }
    ],
    after: (r, box) => timeline(box, { entity: 'students', id: r.id, noteKinds: ['call', 'whatsapp', 'visit', 'note'] }),
    actions: (r) => can('messaging', 'create') ? [h('a', { class: 'btn btn-light', href: '#/messaging/compose/students/' + encodeURIComponent(r.id) }, 'Send message')] : [],
    searchText: (r) => [r.name, r.id, r.phone, r.ee_reg_no, r.email, r.guardian_name, r.district].join(' '),
    chips: [{ key: 'all', label: 'All' }].concat(statuses.map((s) => ({ key: s, label: s, test: (r) => (r.status || 'Registered') === s }))),
    filters: [
      { key: 'centre', label: 'Centre', options: centreOptions, test: (r, v) => r.centre_id === v },
      { key: 'project', label: 'Project', options: projectOptions, test: (r, v) => r.project_id === v }
    ],
    newRecord: () => {
      const c = state.meta.centres.length === 1 ? state.meta.centres[0].id : '';
      const p = state.meta.projects.length === 1 ? state.meta.projects[0].id : '';
      return { centre_id: c, ee_centre_id: c, project_id: p, status: 'Registered', currently_employed: 'No', disability: 'No' };
    },
    heading: (r, isNew) => isNew
      ? { title: 'Register student' }
      : { title: r.name, subtitle: `${r.id} · ${r.status || 'Registered'}${r.project_id ? ' · ' + projectName(r.project_id) : ''}` },
    sections: (r, isNew) => [
      {
        title: 'Personal',
        fields: [
          { key: 'name', label: 'Full name', required: true },
          { key: 'gender', label: 'Gender', type: 'select', options: () => listOptions('gender') },
          { key: 'dob', label: 'Date of birth', type: 'date' },
          { key: 'phone', label: 'Mobile', type: 'tel', required: true, placeholder: '10-digit mobile' },
          { key: 'alt_phone', label: 'Alternate phone', type: 'tel' },
          { key: 'email', label: 'Email', type: 'email' },
          { key: 'guardian_name', label: 'Father / mother / guardian' },
          { key: 'guardian_phone', label: 'Guardian phone', type: 'tel' }
        ]
      },
      {
        title: 'Employment Exchange',
        fields: [
          { key: 'ee_reg_no', label: 'Exchange registration no.', help: 'Printed on the registration card. Checked for duplicates.' },
          { key: 'ee_centre_id', label: 'Registered at', type: 'select', options: centreOptions },
          { key: 'referred_on', label: 'Referred on', type: 'date' },
          { key: 'currently_employed', label: 'Currently employed?', type: 'select', options: yesNo }
        ]
      },
      {
        title: 'Background',
        fields: [
          { key: 'qualification', label: 'Highest qualification', type: 'select', options: () => listOptions('qualification') },
          { key: 'category', label: 'Category', type: 'select', options: () => listOptions('category') },
          { key: 'disability', label: 'Person with disability?', type: 'select', options: yesNo },
          { key: 'district', label: 'District', type: 'select', options: () => listOptions('district') },
          { key: 'pincode', label: 'PIN code' },
          { key: 'address', label: 'Address', type: 'textarea' }
        ]
      },
      {
        title: 'Programme',
        note: isNew ? 'Students are added to a batch from the batch page.' : null,
        fields: [
          { key: 'project_id', label: 'Project', type: 'select', options: projectOptions },
          { key: 'centre_id', label: 'Centre', type: 'select', options: centreOptions, required: me().role !== 'super_admin' && !!me().centre_ids },
          { key: 'status', label: 'Status', type: 'select', options: () => statuses.map((s) => ({ value: s, label: s })), readOnly: isNew, help: 'Enrolment and drop-outs update this automatically.' },
          { key: 'dropout_reason', label: 'Drop-out reason', readOnly: true }
        ]
      },
      {
        title: 'Identity & bank (encrypted)',
        note: 'Full numbers are encrypted. Others see only the last 4 digits; viewing the full number is logged.',
        fields: [
          { key: 'id_type', label: 'ID type', type: 'select', options: () => listOptions('id_type') },
          { key: 'id_number', label: 'ID number', type: 'secret', masked: r.id_number_masked, reveal: !isNew && REVEAL_ID.includes(me().role) ? () => api.reveal('students', r.id, 'id_number') : null },
          { key: 'bank_name', label: 'Bank name' },
          { key: 'bank_account', label: 'Bank account no.', type: 'secret', masked: r.bank_account_masked, reveal: !isNew && REVEAL_BANK.includes(me().role) ? () => api.reveal('students', r.id, 'bank_account') : null },
          { key: 'ifsc', label: 'IFSC' }
        ]
      },
      { title: 'Notes', fields: [{ key: 'notes', label: 'Notes', type: 'textarea' }] }
    ]
  });
}
