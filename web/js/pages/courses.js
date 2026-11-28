// Courses: units (lesson plan), kit, certificate issuer, external tests/courses, fee & stipend switches.
import { h, pill, isTrue } from '../ui.js?v=0.10.0';
import { mountList, activeToggle } from '../listPage.js?v=0.10.0';

export const MODULE = 'courses';
const isActive = (r) => isTrue(r.active);
const count = (v) => { try { return JSON.parse(v || '[]').length; } catch (_) { return 0; } };

export function mount(view, args) {
  return mountList(view, args, {
    module: MODULE, entity: 'courses', base: '#/courses', title: 'Courses', createLabel: 'Add course', refreshMeta: true,
    panelWidth: 'min(940px, 94vw)',
    emptyText: 'Add the courses you deliver, with their units and kit.',
    columns: [
      { label: 'Course', render: (r) => h('div', { class: 'cell-main' }, pill(r.code, 'blue'), h('div', null, h('div', { class: 'cell-title' }, r.name), h('div', { class: 'cell-sub' }, r.description ? r.description.slice(0, 80) + (r.description.length > 80 ? '…' : '') : ''))) },
      { label: 'Length', render: (r) => `${r.duration_days || '?'} days${r.hours_per_day ? ' · ' + r.hours_per_day + ' h/day' : ''}` },
      { label: 'Units', render: (r) => count(r.units) },
      { label: 'Kit items', render: (r) => count(r.kit_items) || h('span', { class: 'muted' }, 'No kit') },
      { label: 'Certificate', render: (r) => r.certificate_issuer === 'External' ? pill('External: ' + (r.certificate_body || '?'), 'orange') : pill('Own', 'green') },
      { label: 'Fee', render: (r) => isTrue(r.is_paid) ? pill('Paid', 'purple') : pill('Free', 'grey') },
      { label: 'Status', render: (r) => isActive(r) ? pill('Active', 'green') : pill('Inactive', 'grey') }
    ],
    searchText: (r) => [r.code, r.name, r.description].join(' '),
    chips: [{ key: 'all', label: 'All' }, { key: 'active', label: 'Active', test: isActive }, { key: 'inactive', label: 'Inactive', test: (r) => !isActive(r) }],
    newRecord: () => ({ duration_days: '14', hours_per_day: '6', min_attendance_pct: '80', certificate_issuer: 'Self', units: '[]', kit_items: '[]', external_assessments: '[]', external_courses: '[]' }),
    heading: (r, isNew) => isNew ? { title: 'New course' } : { title: r.name, subtitle: `${r.code} · ${r.duration_days} days` },
    sections: (r, isNew) => [
      {
        title: 'About course',
        fields: [
          { key: 'code', label: 'Short code', required: true, readOnly: !isNew, help: 'e.g. JRES-15. Cannot be changed later.' },
          { key: 'name', label: 'Course name', required: true },
          { key: 'duration_days', label: 'Training days', type: 'number', required: true, help: 'Used to build each batch’s schedule.' },
          { key: 'hours_per_day', label: 'Hours per day', type: 'number' },
          { key: 'min_attendance_pct', label: 'Minimum attendance to complete (%)', type: 'number' },
          { key: 'description', label: 'Description', type: 'textarea' }
        ]
      },
      {
        title: 'Units / lesson plan',
        note: 'Units are spread across the training days when a batch schedule is generated. Trainers tick them off each day.',
        fields: [{ key: 'units', label: 'Units', type: 'rows', numbered: true, addLabel: 'Add unit', columns: [{ key: 'title', label: 'Unit title' }, { key: 'hours', label: 'Hours', type: 'number', width: '90px' }] }]
      },
      {
        title: 'Kit given to each student',
        fields: [{ key: 'kit_items', label: 'Kit', type: 'rows', addLabel: 'Add item', columns: [{ key: 'name', label: 'Item' }, { key: 'qty', label: 'Qty per student', type: 'number', width: '130px' }] }]
      },
      {
        title: 'Certificate',
        fields: [
          { key: 'certificate_issuer', label: 'Issued by', type: 'select', options: [{ value: 'Self', label: 'The Beginners (we generate it)' }, { value: 'External', label: 'Another body (we record and upload it)' }] },
          { key: 'certificate_body', label: 'External body name', placeholder: 'Only if issued by another body' }
        ]
      },
      {
        title: 'Linked external tests & courses',
        note: 'Results are imported per student and shown in the batch Final Report.',
        fields: [
          { key: 'external_assessments', label: 'External tests (one per line)', type: 'lines', placeholder: 'e.g. Job Affinity Test' },
          { key: 'external_courses', label: 'External / online courses (one per line)', type: 'lines', placeholder: 'e.g. UNICEF Digital Productivity' }
        ]
      },
      {
        title: 'Fee & stipend',
        note: 'Leave both off for free, government-funded courses.',
        fields: [
          { key: 'is_paid', label: 'This course charges a fee', type: 'check' },
          { key: 'fee_amount', label: 'Fee amount (₹)', type: 'number' },
          { key: 'has_stipend', label: 'Students receive a stipend', type: 'check' },
          { key: 'stipend_note', label: 'Stipend rule (note)', placeholder: 'e.g. ₹100/day at ≥80% attendance' }
        ]
      }
    ],
    actions: (r, ctx) => activeToggle('courses', r, ctx, { what: 'course', module: MODULE })
  });
}
