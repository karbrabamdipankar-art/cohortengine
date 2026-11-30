// Complaints: tickets with SLA due dates, status workflow, assignment, sensitive/anonymous handling.
import { h, clear, pill, fmtDate, toast, confirmDialog, formDialog, spinner, emptyState, isTrue } from '../ui.js?v=0.20.2';
import { icon } from '../icons.js?v=0.20.2';
import { api } from '../api.js?v=0.20.2';
import { state, can, me, listOptions, centreCode, centreOptions } from '../state.js?v=0.20.2';
import { setTopTabs, refreshBadges } from '../shell.js?v=0.20.2';
import { recordPanel, kanban, istToday, userDirectory } from '../workspace.js?v=0.20.2';

export const MODULE = 'complaints';
const CLOSED = ['Resolved', 'Closed'];
const STATUS_PILL = { Open: 'red', Assigned: 'orange', 'In progress': 'orange', Resolved: 'green', Closed: 'grey', Reopened: 'red' };
const STATUS_COLORS = { Open: '#ff5752', Assigned: '#ffa900', 'In progress': '#2fc6f6', Resolved: '#29ad49', Closed: '#a8adb4', Reopened: '#f4433e' };
const PRIORITY_PILL = { Urgent: 'red', High: 'orange', Normal: 'blue', Low: 'grey' };

export function mount(view, args) {
  let mode = 'list';
  let filter = 'open';
  let rows = null;
  let users = [];
  let batches = [];
  let query = '';
  const statuses = state.meta.complaint_statuses || Object.keys(STATUS_PILL);
  const priorities = state.meta.priorities || ['Low', 'Normal', 'High', 'Urgent'];
  const sla = state.meta.complaint_sla_days || { Urgent: 1, High: 3, Normal: 7, Low: 14 };
  const body = h('div');
  const search = h('input', { type: 'search', placeholder: 'Search ticket, name, category', oninput: (e) => { query = e.target.value.toLowerCase(); draw(); } });
  view.append(h('div', { class: 'page-head' },
    h('h1', { class: 'page-title' }, 'Complaints'),
    can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => open(null) }, icon('plus', 16), 'Log complaint') : null,
    h('label', { class: 'search' }, icon('search', 16), search)), body);

  function route(a) {
    mode = ['list', 'board'].includes(a[0]) ? a[0] : 'list';
    setTopTabs([['list', 'Tickets'], ['board', 'Status board']].map(([k, l]) => ({ label: l, href: '#/complaints/' + k, active: k === mode })));
    if (rows) draw(); else load();
    if (a[1]) { const r = rows?.find((x) => x.id === a[1]); if (r) open(r); }
  }
  async function load() {
    clear(body).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    try {
      [rows, users, batches] = await Promise.all([api.list('complaints'), userDirectory(), can('batches', 'view') ? api.list('batches').catch(() => []) : []]);
      draw();
    } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); }
  }
  const reload = async () => { rows = await api.list('complaints'); draw(); refreshBadges(true); };
  const userName = (id) => users.find((u) => String(u.id) === String(id))?.name || '';
  const batchCode = (id) => batches.find((b) => b.id === id)?.code || id || '';
  const overdue = (r) => r.due_date && r.due_date < istToday() && !CLOSED.includes(r.status);
  const who = (r) => isTrue(r.is_anonymous) ? 'Anonymous' : (r.complainant_name || r.complainant_type || '');

  function visible() {
    return rows.filter((r) => {
      if (filter === 'open' && CLOSED.includes(r.status)) return false;
      if (filter === 'mine' && String(r.assigned_user_id) !== String(me().id)) return false;
      if (filter === 'overdue' && !overdue(r)) return false;
      if (filter === 'closed' && !CLOSED.includes(r.status)) return false;
      return !query || [r.ticket_no, r.category, r.description, who(r)].join(' ').toLowerCase().includes(query);
    }).sort((a, b) => String(b.ticket_no).localeCompare(String(a.ticket_no)));
  }

  function card(r) {
    return h('div', { class: 'kb-card', onclick: () => open(r) },
      h('div', { class: 't' }, `${r.ticket_no} · ${r.category || ''}`),
      h('div', { class: 's' }, pill(r.priority, PRIORITY_PILL[r.priority] || 'grey'), ' ', who(r)),
      isTrue(r.is_sensitive) ? h('div', { class: 'flag-sensitive' }, 'Sensitive') : null,
      r.due_date && !CLOSED.includes(r.status) ? h('div', { class: overdue(r) ? 'due-over' : 's' }, 'Due ' + fmtDate(r.due_date)) : null,
      h('div', { class: 's' }, [centreCode(r.centre_id), userName(r.assigned_user_id)].filter(Boolean).join(' · ')));
  }

  function draw() {
    clear(body);
    if (!rows) return;
    const n = (f) => rows.filter((r) => f(r)).length;
    body.append(h('div', { class: 'chips page-chips' }, [
      ['open', 'Open', n((r) => !CLOSED.includes(r.status))], ['mine', 'Assigned to me', n((r) => String(r.assigned_user_id) === String(me().id) && !CLOSED.includes(r.status))],
      ['overdue', 'Past SLA', n(overdue)], ['closed', 'Resolved / closed', n((r) => CLOSED.includes(r.status))], ['all', 'All', rows.length]
    ].map(([k, l, c]) => h('button', { class: 'chip' + (filter === k ? ' active' : ''), onclick: () => { filter = k; draw(); } }, l, h('span', { class: 'count' }, c)))));
    const list = visible();
    if (mode === 'board') {
      body.append(kanban({ columns: statuses.map((s) => ({ key: s, label: s, color: STATUS_COLORS[s] })), items: ['open', 'closed'].includes(filter) ? rows.filter((r) => !query || [r.ticket_no, r.category, r.description, who(r)].join(' ').toLowerCase().includes(query)) : list,
        colOf: (r) => r.status, card, canMove: () => can(MODULE, 'edit'), onMove: (r, to) => changeStatus(r, to) }));
      return;
    }
    body.append(h('div', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Ticket', 'Category', 'From', 'Centre / batch', 'Priority', 'Status', 'Due', 'Assigned to'].map((t) => h('th', null, t)))),
      h('tbody', null, list.map((r) => h('tr', { onclick: () => open(r) },
        h('td', null, h('b', null, r.ticket_no), isTrue(r.is_sensitive) ? h('div', { class: 'flag-sensitive' }, 'Sensitive') : null),
        h('td', null, r.category), h('td', null, who(r)),
        h('td', null, [centreCode(r.centre_id), r.batch_id ? batchCode(r.batch_id) : ''].filter(Boolean).join(' · ')),
        h('td', null, pill(r.priority, PRIORITY_PILL[r.priority] || 'grey')),
        h('td', null, pill(r.status, STATUS_PILL[r.status] || 'grey')),
        h('td', { class: overdue(r) ? 'due-over' : '' }, r.due_date ? fmtDate(r.due_date) : ''),
        h('td', { class: 'muted' }, userName(r.assigned_user_id)))))))
      : emptyState(rows.length ? 'Nothing in this view' : 'No complaints logged', 'Log complaints from students, staff or the department here. Each gets a ticket number and an SLA due date.')));
  }

  async function changeStatus(r, to) {
    const patch = { id: r.id, status: to };
    if (CLOSED.includes(to) && !String(r.resolution || '').trim()) {
      const v = await formDialog({ title: `${to}: ${r.ticket_no}`, okLabel: to, fields: [{ key: 'resolution', label: 'Resolution (what was done)', type: 'textarea', required: true }] });
      if (!v) return;
      patch.resolution = v.resolution;
    }
    if (to === 'Assigned' && !r.assigned_user_id) {
      const v = await formDialog({ title: `Assign ${r.ticket_no}`, okLabel: 'Assign', fields: [{ key: 'assigned_user_id', label: 'Assign to', type: 'select', required: true, options: users.map((u) => ({ value: u.id, label: u.name })) }] });
      if (!v) return;
      patch.assigned_user_id = v.assigned_user_id;
    }
    try { await api.save('complaints', patch); toast(`${r.ticket_no}: ${to}`, 'success'); await reload(); return true; }
    catch (e) { toast(e.message, 'error'); return false; }
  }

  function open(r) {
    const isNew = !r;
    const editable = can(MODULE, isNew ? 'create' : 'edit') && (isNew || me().role !== 'viewer');
    let ctl;
    const step = (label, to, cls = 'btn-light') => h('button', { class: 'btn ' + cls, onclick: async () => { if (await changeStatus(r, to)) ctl.panel.close(true); } }, label);
    const actions = [];
    if (!isNew && editable) {
      if (r.status === 'Open' || r.status === 'Reopened') actions.push(step('Start work', 'In progress'));
      if (r.status === 'Assigned') actions.push(step('Start work', 'In progress'));
      if (!CLOSED.includes(r.status)) actions.push(step('Resolve', 'Resolved', 'btn-green'));
      if (r.status === 'Resolved') actions.push(step('Close', 'Closed', 'btn-green'));
      if (CLOSED.includes(r.status)) actions.push(step('Reopen', 'Reopened'));
    }
    if (!isNew && can(MODULE, 'delete')) actions.push(h('button', { class: 'btn btn-text', onclick: async () => {
      if (!(await confirmDialog({ title: `Delete ${r.ticket_no}?`, text: 'Prefer closing it with a resolution; deleting removes it from reports.', danger: true, okLabel: 'Delete' }))) return;
      try { await api.remove('complaints', r.id); ctl.panel.close(true); await reload(); } catch (e) { toast(e.message, 'error'); }
    } }, 'Delete'));
    const batchOpts = () => batches.filter((b) => b.status !== 'Cancelled').map((b) => ({ value: b.id, label: `${b.code} · ${centreCode(b.centre_id)}` }));
    ctl = recordPanel({
      title: isNew ? 'Log a complaint' : `${r.ticket_no} · ${r.category || ''}`,
      subtitle: isNew ? `Due date is set from priority: Urgent ${sla.Urgent} day, High ${sla.High}, Normal ${sla.Normal}, Low ${sla.Low}.`
        : `${r.status}${r.due_date ? ' · due ' + fmtDate(r.due_date) : ''}${r.resolved_at ? ' · resolved ' + fmtDate(r.resolved_at) : ''}${isTrue(r.is_sensitive) ? ' · SENSITIVE: visible only to the person who logged it, the assignee and the Super Admin' : ''}`,
      entity: 'complaints', id: r?.id, editable, noteKinds: ['comment', 'call', 'visit'],
      values: r || { priority: 'Normal', complainant_type: 'Student', centre_id: state.meta.centres.length === 1 ? state.meta.centres[0].id : '' },
      sections: [
        { title: 'Complaint', fields: [
          { key: 'category', label: 'Category', type: 'select', required: true, options: () => listOptions('complaint_category'),
            help: 'Behaviour / harassment complaints are marked sensitive automatically.' },
          { key: 'priority', label: 'Priority', type: 'select', required: true, options: priorities.map((p) => ({ value: p, label: p })) },
          { key: 'centre_id', label: 'Centre', type: 'select', options: centreOptions },
          { key: 'batch_id', label: 'Batch', type: 'select', options: batchOpts, help: 'The centre is filled from the batch.' },
          { key: 'description', label: 'What happened', type: 'textarea', required: true }] },
        { title: 'Complainant', fields: [
          { key: 'complainant_type', label: 'Raised by', type: 'select', options: ['Student', 'Parent', 'Trainer', 'Staff', 'Department', 'Employer', 'Other'].map((x) => ({ value: x, label: x })) },
          { key: 'is_anonymous', label: 'Anonymous (name and phone are not stored)', type: 'check' },
          { key: 'complainant_name', label: 'Name' }, { key: 'complainant_phone', label: 'Phone', type: 'tel' },
          { key: 'student_id', label: 'Student ID (if a student)', placeholder: 'e.g. STU-00045' },
          { key: 'is_sensitive', label: 'Sensitive: limit who can see it', type: 'check', help: 'Once marked sensitive, it cannot be un-marked.' }] },
        { title: 'Handling', fields: [
          { key: 'assigned_user_id', label: 'Assigned to', type: 'select', options: () => users.filter((u) => u.role !== 'viewer').map((u) => ({ value: u.id, label: u.name })) },
          { key: 'status', label: 'Status', type: 'select', readOnly: isNew, options: statuses.map((s) => ({ value: s, label: s })) },
          { key: 'due_date', label: 'SLA due date', type: 'date', help: isNew ? 'Leave blank to use the priority rule.' : null },
          { key: 'resolution', label: 'Resolution', type: 'textarea', help: 'Required to resolve or close.' }] }
      ],
      actions,
      onSave: async (v) => {
        if (isNew) delete v.status;
        await api.save('complaints', isNew ? v : { ...v, id: r.id });
        toast(isNew ? 'Complaint logged' : 'Saved', 'success');
        ctl.panel.close(true); await reload();
      }
    });
  }

  route(args);
  return { update: route };
}
