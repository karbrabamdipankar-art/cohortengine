// Settings: organisation details, dropdown lists, roles & permissions.
import { h, clear, toast, spinner, emptyState, isTrue, formDialog } from '../ui.js?v=0.20.0';
import { icon } from '../icons.js?v=0.20.0';
import { api } from '../api.js?v=0.20.0';
import { state, can, me } from '../state.js?v=0.20.0';
import { setTopTabs } from '../shell.js?v=0.20.0';
import { alertsTab } from './settingsAlerts.js?v=0.20.0';
import { buildForm } from '../form.js?v=0.20.0';
import { OP_KEYS, OP_LETTERS } from '../rules.js?v=0.20.0';

export const MODULE = 'settings';

const LIST_INFO = {
  centre_type: 'Centre types', designation: 'Staff designations', district: 'Districts', gender: 'Gender',
  qualification: 'Qualifications', project_status: 'Project statuses', enquiry_source: 'Enquiry sources',
  dropout_reason: 'Drop-out reasons', complaint_category: 'Complaint categories', document_type: 'Student document types',
  category: 'Student categories', id_type: 'ID types', employment_type: 'Trainer engagement types', pay_basis: 'Trainer pay basis'
};

export function mount(view, args) {
  const body = h('div');
  view.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Settings')), body);
  function route(a) {
    const isAdmin = me().role === 'super_admin';
    const tab = ['org', 'lists', 'holidays', 'roles', isAdmin && 'alerts'].filter(Boolean).includes(a[0]) ? a[0] : 'org';
    setTopTabs([
      { label: 'Organisation', href: '#/settings/org', active: tab === 'org' },
      { label: 'Dropdown lists', href: '#/settings/lists', active: tab === 'lists' },
      { label: 'Holidays', href: '#/settings/holidays', active: tab === 'holidays' },
      { label: 'Roles & permissions', href: '#/settings/roles', active: tab === 'roles' },
      isAdmin && { label: 'Automatic alerts', href: '#/settings/alerts', active: tab === 'alerts' }
    ].filter(Boolean));
    clear(body);
    if (tab === 'org') orgTab(body);
    if (tab === 'lists') listsTab(body, a[1]);
    if (tab === 'holidays') holidaysTab(body);
    if (tab === 'roles') rolesTab(body);
    if (tab === 'alerts') alertsTab(body);
  }
  route(args);
  return { update: route };
}

/* ---------- Organisation ---------- */
function orgTab(body) {
  const editable = can('settings', 'edit');
  const s = state.meta.settings;
  const form = buildForm([
    {
      title: 'Organisation',
      note: 'Shown on reports, certificates and bills.',
      fields: [
        { key: 'org_name', label: 'Organisation name', required: true },
        { key: 'org_tagline', label: 'Tagline' },
        { key: 'org_address', label: 'Address', type: 'textarea' },
        { key: 'org_phone', label: 'Phone', type: 'tel' },
        { key: 'org_email', label: 'Email', type: 'email' },
        { key: 'org_website', label: 'Website' },
        { key: 'org_pan', label: 'PAN' },
        { key: 'org_gstin', label: 'GSTIN (if any)' }
      ]
    },
    {
      title: 'Signatory (reports & bills)',
      fields: [
        { key: 'signatory_name', label: 'Name' },
        { key: 'signatory_designation', label: 'Designation' }
      ]
    },
    {
      title: 'Bills',
      fields: [
        { key: 'receipt_prefix', label: 'Fee receipt prefix', help: 'Receipts are numbered PREFIX/2026-27/0001; refunds PREFIX/2026-27/R0001.' },
        { key: 'bill_prefix', label: 'Bill number prefix', help: 'Bills are numbered PREFIX/2026-27/001, restarting each financial year.' },
        { key: 'bank_details', label: 'Bank details printed on bills', type: 'textarea', placeholder: 'Account name, account no., bank, branch, IFSC' }
      ]
    },
    {
      title: 'Certificates',
      fields: [
        { key: 'certificate_prefix', label: 'Certificate number prefix', help: 'Certificates are numbered PREFIX/2026/00001, restarting each year.' },
        { key: 'grade_bands', label: 'Grades (grade:minimum %)', help: 'Highest first, e.g. A+:90, A:80, B:65, C:50, D:40. Below the pass mark the grade is F.' },
        { key: 'public_site_url', label: 'Public address for certificate QR codes', help: 'Filled in automatically the first time a certificate is issued. Change only if the app moves to a new address.' }
      ]
    },
    {
      title: 'Student portal',
      note: 'Students sign in with their student ID (or registered mobile number) and date of birth. They see only their own batch, timetable, attendance, results, certificate, fees, stipends and messages, and can raise complaints. Link: ' + location.origin + location.pathname.replace(/[^/]*$/, '') + 'portal.html',
      fields: [
        { key: 'portal_enabled', label: 'Student portal open', type: 'select', options: [{ value: 'no', label: 'No (closed)' }, { value: 'yes', label: 'Yes' }] }
      ]
    },
    {
      title: 'Public enquiry form',
      note: 'When switched on, anyone with the link can send an enquiry. It lands in Enquiries as stage “New”, source “Website form”. Link: ' + location.origin + location.pathname.replace(/[^/]*$/, '') + 'enquire.html',
      fields: [
        { key: 'public_enquiry_enabled', label: 'Accept enquiries from the public form', type: 'select', options: [{ value: 'no', label: 'No (form is closed)' }, { value: 'yes', label: 'Yes' }] }
      ]
    },
    {
      title: 'Training rules (defaults)',
      fields: [
        { key: 'attendance_min_pct', label: 'Minimum attendance for completion (%)', type: 'number' },
        { key: 'photos_min_per_day', label: 'Minimum class photos per day', type: 'number' },
        { key: 'session_hours', label: 'Training hours per day', type: 'number' }
      ]
    }
  ], s, { readOnly: !editable });
  const btn = h('button', { class: 'btn btn-blue', onclick: save }, 'Save');
  body.append(h('div', { style: { maxWidth: '860px' } }, form.el, editable ? h('div', { style: { display: 'flex', gap: '8px' } }, btn) : null));

  async function save() {
    form.showError('');
    if (!form.validate()) return;
    btn.disabled = true;
    btn.replaceChildren(spinner(), ' Saving…');
    try {
      await api.saveSettings(form.get());
      toast('Settings saved', 'success');
      window.dispatchEvent(new Event('ce:refresh-meta'));
    } catch (e) {
      form.showError(e.message);
      btn.disabled = false; btn.textContent = 'Save';
    }
  }
}

/* ---------- Dropdown lists ---------- */
async function listsTab(body, selected) {
  const editable = can('settings', 'edit');
  const menu = h('div', { class: 'card side-menu' });
  const panel = h('div', { class: 'card card-pad' }, spinner());
  body.append(h('div', { class: 'settings-layout' }, menu, panel));
  let rows;
  try { rows = await api.list('lists'); } catch (e) { clear(panel).append(emptyState('Could not load', e.message)); return; }
  const names = [...new Set([...Object.keys(LIST_INFO), ...rows.map((r) => r.list_name)])];
  const current = names.includes(selected) ? selected : names[0];
  for (const n of names) {
    menu.append(h('button', { class: n === current ? 'active' : '', onclick: () => { location.hash = '#/settings/lists/' + n; } }, LIST_INFO[n] || n));
  }
  drawList(current);

  function drawList(name) {
    const items = rows.filter((r) => r.list_name === name).sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
    const edits = items.map((r) => ({
      r,
      label: h('input', { class: 'input', value: r.label, readOnly: !editable, 'aria-label': 'Label' }),
      order: h('input', { class: 'input', type: 'number', value: r.sort_order, readOnly: !editable, 'aria-label': 'Order' }),
      active: h('input', { type: 'checkbox', checked: isTrue(r.active), disabled: !editable })
    }));
    const box = h('div');
    const draw = () => {
      clear(box);
      box.append(h('div', { class: 'list-row', style: { color: 'var(--text-3)', fontSize: '12px' } }, h('span'), h('span', null, 'Label'), h('span', null, 'Order'), h('span', null, 'Visibility'), h('span')));
      for (const e of edits) {
        box.append(h('div', { class: 'list-row' }, h('span', { class: 'drag' }, '⋮⋮'), e.label, e.order, h('label', { class: 'check' }, e.active, 'Shown'),
          e.r ? h('span') : h('button', { class: 'btn btn-text btn-sm', title: 'Remove', onclick: () => { edits.splice(edits.indexOf(e), 1); draw(); } }, icon('close', 14))));
      }
    };
    draw();
    const addBtn = h('button', { class: 'btn btn-light btn-sm', onclick: () => {
      const max = edits.reduce((a, e) => Math.max(a, Number(e.order.value || 0)), 0);
      edits.push({ r: null, label: h('input', { class: 'input', placeholder: 'New item' }), order: h('input', { class: 'input', type: 'number', value: max + 10 }), active: h('input', { type: 'checkbox', checked: true }) });
      draw();
      edits[edits.length - 1].label.focus();
    } }, icon('plus', 14), 'Add item');
    const saveBtn = h('button', { class: 'btn btn-blue', onclick: save }, 'Save changes');
    clear(panel).append(
      h('div', { class: 'card-title' }, LIST_INFO[name] || name),
      h('div', { class: 'muted', style: { fontSize: '13px', marginBottom: '10px' } }, 'Untick “Shown” to hide an item from new selections. Existing records keep their value.'),
      box,
      editable ? h('div', { style: { display: 'flex', gap: '8px', marginTop: '14px' } }, addBtn, h('span', { style: { flex: 1 } }), saveBtn) : null);

    async function save() {
      saveBtn.disabled = true;
      saveBtn.replaceChildren(spinner(), ' Saving…');
      let n = 0;
      try {
        for (const e of edits) {
          const label = e.label.value.trim();
          const order = e.order.value;
          if (!e.r) {
            if (!label) continue;
            const saved = await api.save('lists', { list_name: name, value: label, label, sort_order: order });
            if (!e.active.checked) await api.setActive('lists', saved.id, false);
            n++;
            continue;
          }
          if (label && (label !== e.r.label || String(order) !== String(e.r.sort_order))) { await api.save('lists', { id: e.r.id, label, sort_order: order }); n++; }
          if (e.active.checked !== isTrue(e.r.active)) { await api.setActive('lists', e.r.id, e.active.checked); n++; }
        }
        toast(n ? 'List saved' : 'No changes', n ? 'success' : 'info');
        if (n) window.dispatchEvent(new Event('ce:refresh-meta'));
        else { saveBtn.disabled = false; saveBtn.textContent = 'Save changes'; }
      } catch (err) {
        toast(err.message, 'error');
        saveBtn.disabled = false; saveBtn.textContent = 'Save changes';
      }
    }
  }
}

/* ---------- Holidays ---------- */
async function holidaysTab(body) {
  const editable = can('settings', 'edit');
  const card = h('div', { class: 'card card-pad', style: { maxWidth: '860px' } }, spinner());
  body.append(card);
  let rows;
  try { rows = await api.list('holidays'); } catch (e) { clear(card).append(emptyState('Could not load', e.message)); return; }
  const centreLabel = (id) => (id ? (state.meta.centres.find((c) => c.id === id)?.code || id) : 'All centres');
  const draw = () => {
    rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    clear(card).append(
      h('div', { class: 'card-title' }, 'Holidays'),
      h('div', { class: 'muted', style: { fontSize: '13px', marginBottom: '12px' } }, 'Batch schedules skip these dates. Add a centre-specific holiday by choosing a centre; leave it empty for all centres.'),
      rows.length ? h('table', { class: 'grid' },
        h('thead', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'Holiday'), h('th', null, 'Applies to'), h('th', null, ''))),
        h('tbody', null, rows.map((r) => h('tr', { style: { cursor: 'default' } },
          h('td', null, r.date), h('td', null, r.name), h('td', { class: 'muted' }, centreLabel(r.centre_id)),
          h('td', { style: { textAlign: 'right' } }, editable ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => {
            try { await api.remove('holidays', r.id); rows = rows.filter((x) => x !== r); draw(); toast('Holiday removed', 'success'); } catch (e) { toast(e.message, 'error'); }
          } }, 'Remove') : null))))) : h('div', { class: 'muted' }, 'No holidays added yet.'),
      editable ? h('button', { class: 'btn btn-light', style: { marginTop: '14px' }, onclick: add }, icon('plus', 14), 'Add holiday') : null);
  };
  async function add() {
    const v = await formDialog({
      title: 'Add holiday', okLabel: 'Add',
      fields: [
        { key: 'date', label: 'Date', type: 'date', required: true },
        { key: 'name', label: 'Name', required: true, placeholder: 'e.g. Christmas' },
        { key: 'centre_id', label: 'Centre (leave empty for all)', type: 'select', placeholder: 'All centres', options: state.meta.centres.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })) }
      ]
    });
    if (!v) return;
    try { rows.push(await api.save('holidays', v)); draw(); toast('Holiday added', 'success'); } catch (e) { toast(e.message, 'error'); }
  }
  draw();
}

/* ---------- Roles & permissions ---------- */
async function rolesTab(body) {
  const editable = me().role === 'super_admin';
  const card = h('div', { class: 'card card-pad' }, spinner());
  body.append(card);
  let data;
  try { data = await api.rolesGet(); } catch (e) { clear(card).append(emptyState('Could not load', e.message)); return; }
  const roles = data.roles.filter((r) => r.key !== 'super_admin');
  const m = {};
  for (const r of roles) {
    m[r.key] = {};
    for (const mod of data.modules) m[r.key][mod.key] = { ...{ view: false, create: false, edit: false, delete: false, export: false }, ...(data.matrix[r.key]?.[mod.key] || {}) };
  }
  const locked = (role, mod) => mod.group === data.money_group && !(data.money_roles || []).includes(role);
  const tbody = h('tbody');
  let group = null;
  for (const mod of data.modules) {
    if (mod.group !== group) {
      group = mod.group;
      tbody.append(h('tr', { class: 'group-row' }, h('td', { colspan: roles.length + 2 }, group)));
    }
    tbody.append(h('tr', null,
      h('td', null, mod.label, mod.phase > 0 ? h('span', { class: 'cell-sub' }, ` · phase ${mod.phase}`) : null),
      h('td', null, h('span', { class: 'pill pill-purple' }, 'All')),
      roles.map((r) => locked(r.key, mod) ? h('td', { title: r.label + ': ' + mod.group + ' is for Super Admin, Founder & CEO and Accounts only' }, h('span', { class: 'muted' }, icon('lock', 14))) : h('td', null, h('span', { class: 'ops' }, OP_KEYS.map((op) => {
        const b = h('button', {
          class: 'op' + (m[r.key][mod.key][op] ? ' on' : ''), disabled: !editable, title: `${r.label}: ${op} ${mod.label}`,
          onclick: () => {
            const p = m[r.key][mod.key];
            p[op] = !p[op];
            if (op === 'view' && !p.view) OP_KEYS.forEach((k) => { p[k] = false; });
            if (op !== 'view' && p[op]) p.view = true;
            refresh(b.closest('.ops'), p);
          }
        }, OP_LETTERS[op]);
        b.dataset.op = op;
        return b;
      }))))));
  }
  function refresh(opsEl, p) { opsEl.querySelectorAll('.op').forEach((b) => b.classList.toggle('on', !!p[b.dataset.op])); }
  const saveBtn = h('button', { class: 'btn btn-blue', onclick: async () => {
    saveBtn.disabled = true; saveBtn.replaceChildren(spinner(), ' Saving…');
    try { await api.saveMatrix(m); toast('Permissions saved', 'success'); window.dispatchEvent(new Event('ce:refresh-meta')); }
    catch (e) { toast(e.message, 'error'); saveBtn.disabled = false; saveBtn.textContent = 'Save permissions'; }
  } }, 'Save permissions');
  clear(card).append(
    h('div', { class: 'card-title' }, 'Roles & permissions'),
    h('div', { class: 'muted', style: { fontSize: '13px', marginBottom: '12px' } },
      'V view · C create · E edit · D delete · X export. Super Admin always has full access. Projects & money is only for Super Admin, Founder & CEO and Accounts.',
      editable ? '' : ' Only a Super Admin can change permissions.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'grid matrix' },
      h('thead', null, h('tr', null, h('th', null, 'Module'), h('th', { class: 'role-col' }, 'Super Admin'), roles.map((r) => h('th', { class: 'role-col', title: r.desc }, r.label)))),
      tbody)),
    editable ? h('div', { style: { marginTop: '14px' } }, saveBtn) : null);
}
