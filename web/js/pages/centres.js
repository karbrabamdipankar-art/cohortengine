// Centres (Employment Exchanges, own centres, venues).
import { h, pill, isTrue } from '../ui.js?v=0.18.0';
import { icon } from '../icons.js?v=0.18.0';
import { mountList, activeToggle } from '../listPage.js?v=0.18.0';
import { listOptions } from '../state.js?v=0.18.0';

export const MODULE = 'centres';
const isActive = (r) => isTrue(r.active);

export function mount(view, args) {
  return mountList(view, args, {
    module: MODULE, entity: 'centres', base: '#/centres', title: 'Centres', createLabel: 'Add centre', refreshMeta: true,
    emptyText: 'Add the places where batches run.',
    columns: [
      { label: 'Centre', render: (r) => h('div', { class: 'cell-main' }, pill(r.code, 'blue'), h('div', null, h('div', { class: 'cell-title' }, r.name), h('div', { class: 'cell-sub' }, r.type || ''))) },
      { label: 'District', render: (r) => r.district || '' },
      { label: 'Contact', render: (r) => h('div', null, h('div', null, r.contact_person || h('span', { class: 'muted' }, 'Not set')), h('div', { class: 'cell-sub' }, r.contact_phone || '')) },
      { label: 'Capacity', render: (r) => r.capacity || '' },
      { label: 'Status', render: (r) => isActive(r) ? pill('Active', 'green') : pill('Inactive', 'grey') }
    ],
    searchText: (r) => [r.code, r.name, r.district, r.type, r.contact_person, r.address].join(' '),
    chips: [
      { key: 'all', label: 'All' },
      { key: 'active', label: 'Active', test: isActive },
      { key: 'inactive', label: 'Inactive', test: (r) => !isActive(r) }
    ],
    filters: [{ key: 'district', label: 'District', options: () => listOptions('district'), test: (r, v) => r.district === v }],
    newRecord: () => ({ type: 'Employment Exchange', state: 'Meghalaya', capacity: '20', active: true }),
    heading: (r, isNew) => isNew ? { title: 'New centre' } : { title: r.name, subtitle: `${r.code} · ${r.district || ''}${isActive(r) ? '' : ' · Inactive'}` },
    sections: (r, isNew) => [
      {
        title: 'About centre',
        fields: [
          { key: 'code', label: 'Short code', required: true, readOnly: !isNew, help: isNew ? '2–6 letters, e.g. SHL. Used in batch codes; cannot be changed later.' : 'Used in batch codes; cannot be changed.', validate: (v) => /^[A-Za-z0-9]{2,6}$/.test(v) ? '' : '2–6 letters or digits' },
          { key: 'name', label: 'Name', required: true },
          { key: 'type', label: 'Type', type: 'select', options: () => listOptions('centre_type') },
          { key: 'district', label: 'District', type: 'select', required: true, options: () => listOptions('district') },
          { key: 'state', label: 'State' },
          { key: 'pincode', label: 'PIN code' },
          { key: 'address', label: 'Address', type: 'textarea' }
        ]
      },
      {
        title: 'Contact at the centre',
        fields: [
          { key: 'contact_person', label: 'Contact person', help: 'e.g. the Employment Exchange officer' },
          { key: 'contact_phone', label: 'Phone', type: 'tel' },
          { key: 'contact_email', label: 'Email', type: 'email' }
        ]
      },
      {
        title: 'Location & capacity',
        note: 'Latitude/longitude are used to check that class photos and trainer check-ins happen at the venue. Copy them from Google Maps (right-click the venue).',
        fields: [
          { key: 'lat', label: 'Latitude', type: 'number', placeholder: 'e.g. 25.5788' },
          { key: 'lng', label: 'Longitude', type: 'number', placeholder: 'e.g. 91.8933' },
          { key: 'capacity', label: 'Seats', type: 'number' }
        ]
      }
    ],
    actions: (r, ctx) => [
      r.drive_folder_id ? h('a', { class: 'btn btn-light', href: `https://drive.google.com/drive/folders/${encodeURIComponent(r.drive_folder_id)}`, target: '_blank', rel: 'noopener' }, icon('folder', 15), 'Drive folder') : null,
      ...activeToggle('centres', r, ctx, { what: 'centre', module: MODULE })
    ].filter(Boolean)
  });
}
