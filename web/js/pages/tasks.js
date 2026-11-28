// Tasks: my tasks / assigned by me / all, deadline board, status board, checklist and comments.
import { h, clear, pill, fmtDate, toast, confirmDialog, spinner, emptyState } from '../ui.js?v=0.18.0';
import { icon } from '../icons.js?v=0.18.0';
import { api } from '../api.js?v=0.18.0';
import { state, can, me, centreCode, centreOptions } from '../state.js?v=0.18.0';
import { setTopTabs, refreshBadges } from '../shell.js?v=0.18.0';
import { recordPanel, kanban, dueBucket, DUE_COLUMNS, istToday, userDirectory } from '../workspace.js?v=0.18.0';

export const MODULE = 'tasks';
const STATUS_COLORS = { 'To do': '#39a8ef', 'In progress': '#ffa900', Done: '#29ad49', Cancelled: '#a8adb4' };
const PRIORITY_PILL = { Urgent: 'red', High: 'orange', Normal: 'blue', Low: 'grey' };
const CLOSED = ['Done', 'Cancelled'];

function parseChecklist(v) {
  if (Array.isArray(v)) return v;
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}

/** Custom form control: a list of { text, done } items. */
function checklistControl(value, readOnly) {
  let items = parseChecklist(value);
  const box = h('div', { class: 'checklist' });
  const input = h('input', { class: 'input', placeholder: 'Add a checklist item and press Enter', onkeydown: (e) => {
    if (e.key !== 'Enter' || !input.value.trim()) return;
    e.preventDefault(); items.push({ text: input.value.trim(), done: false }); input.value = ''; draw();
  } });
  function draw() {
    clear(box);
    items.forEach((it, i) => box.append(h('div', { class: 'cl-item' + (it.done ? ' done' : '') },
      h('input', { type: 'checkbox', checked: !!it.done, disabled: readOnly, onchange: (e) => { it.done = e.target.checked; draw(); } }),
      h('span', null, it.text),
      readOnly ? null : h('button', { class: 'icon-btn', type: 'button', title: 'Remove', onclick: () => { items.splice(i, 1); draw(); } }, icon('close', 14)))));
    if (!items.length && readOnly) box.append(h('div', { class: 'muted' }, 'No checklist.'));
    if (!readOnly) box.append(input);
  }
  draw();
  return { el: box, get: () => (items.length ? JSON.stringify(items) : '') };
}

export function mount(view, args) {
  let mode = 'list';
  let filter = 'mine';
  let rows = null;
  let users = [];
  let query = '';
  const statuses = state.meta.task_statuses || ['To do', 'In progress', 'Done', 'Cancelled'];
  const priorities = state.meta.priorities || ['Low', 'Normal', 'High', 'Urgent'];
  const body = h('div');
  const search = h('input', { type: 'search', placeholder: 'Search tasks', oninput: (e) => { query = e.target.value.toLowerCase(); draw(); } });
  view.append(h('div', { class: 'page-head' },
    h('h1', { class: 'page-title' }, 'Tasks'),
    can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => open(null) }, icon('plus', 16), 'New task') : null,
    h('label', { class: 'search' }, icon('search', 16), search)), body);

  function route(a) {
    mode = ['list', 'deadlines', 'board'].includes(a[0]) ? a[0] : 'list';
    setTopTabs([['list', 'List'], ['deadlines', 'Deadlines'], ['board', 'Status board']].map(([k, l]) => ({ label: l, href: '#/tasks/' + k, active: k === mode })));
    if (rows) draw(); else load();
    if (a[1]) { const r = rows?.find((x) => x.id === a[1]); if (r) open(r); }
  }
  async function load() {
    clear(body).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    try { [rows, users] = await Promise.all([api.list('tasks'), userDirectory()]); draw(); }
    catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); }
  }
  const reload = async () => { rows = await api.list('tasks'); draw(); refreshBadges(true); };
  const userName = (id) => users.find((u) => String(u.id) === String(id))?.name || '';
  const myEmail = String(me().email || '').toLowerCase();

  function visible() {
    return rows.filter((r) => {
      if (filter === 'mine' && String(r.assignee_user_id) !== String(me().id)) return false;
      if (filter === 'byme' && String(r.created_by || '').toLowerCase() !== myEmail) return false;
      if (filter !== 'all' && filter !== 'closed' && CLOSED.includes(r.status) && mode === 'list') return false;
      if (filter === 'closed' && !CLOSED.includes(r.status)) return false;
      return !query || [r.title, r.description, userName(r.assignee_user_id)].join(' ').toLowerCase().includes(query);
    }).sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'));
  }

  function card(r) {
    const today = istToday();
    const over = r.due_date && r.due_date < today && !CLOSED.includes(r.status);
    const cl = parseChecklist(r.checklist);
    return h('div', { class: 'kb-card', onclick: () => open(r) },
      h('div', { class: 't' }, r.title),
      h('div', { class: 's' }, pill(r.priority, PRIORITY_PILL[r.priority] || 'grey'), ' ', userName(r.assignee_user_id)),
      r.due_date ? h('div', { class: over ? 'due-over' : 's' }, 'Due ' + fmtDate(r.due_date)) : null,
      cl.length ? h('div', { class: 's' }, `☑ ${cl.filter((c) => c.done).length}/${cl.length}`) : null);
  }

  function draw() {
    clear(body);
    if (!rows) return;
    const chips = h('div', { class: 'chips' }, [['mine', 'Assigned to me'], ['byme', 'Created by me'], ['all', 'All I can see'], ['closed', 'Done / cancelled']].map(([k, l]) =>
      h('button', { class: 'chip' + (filter === k ? ' active' : ''), onclick: () => { filter = k; draw(); } }, l)));
    body.append(chips);
    const list = visible();
    if (mode === 'board') {
      body.append(kanban({ columns: statuses.map((s) => ({ key: s, label: s, color: STATUS_COLORS[s] })), items: list, colOf: (r) => r.status, card,
        canMove: () => can(MODULE, 'edit'), onMove: async (r, to) => {
          try { await api.save('tasks', { id: r.id, status: to }); toast(`Moved to ${to}`, 'success'); await reload(); } catch (e) { toast(e.message, 'error'); }
        } }));
    } else if (mode === 'deadlines') {
      const today = istToday();
      body.append(kanban({ columns: DUE_COLUMNS, items: list.filter((r) => !CLOSED.includes(r.status)), colOf: (r) => dueBucket(r.due_date, today), card, canMove: () => false, onMove: () => {} }));
    } else {
      const today = istToday();
      body.append(h('div', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['', 'Task', 'Assigned to', 'Due', 'Priority', 'Status', 'Centre'].map((t) => h('th', null, t)))),
        h('tbody', null, list.map((r) => {
          const over = r.due_date && r.due_date < today && !CLOSED.includes(r.status);
          const canTick = can(MODULE, 'edit') && r.status !== 'Cancelled';
          return h('tr', { onclick: () => open(r) },
            h('td', { onclick: (e) => e.stopPropagation() }, canTick ? h('input', { type: 'checkbox', title: 'Mark done', checked: r.status === 'Done', onchange: async (e) => {
              try { await api.save('tasks', { id: r.id, status: e.target.checked ? 'Done' : 'To do' }); await reload(); } catch (err) { toast(err.message, 'error'); }
            } }) : null),
            h('td', null, h('b', { style: r.status === 'Done' ? { textDecoration: 'line-through', fontWeight: 500 } : null }, r.title)),
            h('td', null, userName(r.assignee_user_id)),
            h('td', { class: over ? 'due-over' : '' }, r.due_date ? fmtDate(r.due_date) : ''),
            h('td', null, pill(r.priority, PRIORITY_PILL[r.priority] || 'grey')),
            h('td', null, pill(r.status, r.status === 'Done' ? 'green' : r.status === 'In progress' ? 'orange' : r.status === 'Cancelled' ? 'grey' : 'blue')),
            h('td', { class: 'muted' }, centreCode(r.centre_id)));
        })))) : emptyState('No tasks here', filter === 'mine' ? 'Nothing assigned to you. Enjoy the quiet.' : 'Create a task and assign it to a colleague.')));
    }
  }

  function open(r) {
    const isNew = !r;
    const mine = r && (String(r.assignee_user_id) === String(me().id) || String(r.created_by || '').toLowerCase() === myEmail);
    const editable = isNew ? can(MODULE, 'create') : can(MODULE, 'edit') && (mine || me().role !== 'trainer');
    let ctl;
    const actions = [];
    if (!isNew && editable && !CLOSED.includes(r.status)) actions.push(h('button', { class: 'btn btn-green', onclick: async () => {
      try { await api.save('tasks', { id: r.id, status: 'Done' }); toast('Task done', 'success'); ctl.panel.close(true); await reload(); } catch (e) { toast(e.message, 'error'); }
    } }, 'Mark done'));
    if (!isNew && can(MODULE, 'delete')) actions.push(h('button', { class: 'btn btn-text', onclick: async () => {
      if (!(await confirmDialog({ title: 'Delete this task?', danger: true, okLabel: 'Delete' }))) return;
      try { await api.remove('tasks', r.id); ctl.panel.close(true); await reload(); } catch (e) { toast(e.message, 'error'); }
    } }, 'Delete'));
    ctl = recordPanel({
      title: isNew ? 'New task' : r.title,
      subtitle: isNew ? '' : `${r.id} · ${r.status}${r.completed_at ? ' · done ' + fmtDate(r.completed_at) : ''} · created by ${r.created_by || ''}`,
      entity: 'tasks', id: r?.id, editable, noteKinds: ['comment'],
      values: r || { priority: 'Normal', status: 'To do', assignee_user_id: me().id, due_date: istToday(), centre_id: state.meta.centres.length === 1 ? state.meta.centres[0].id : '' },
      sections: [{ title: 'Task', fields: [
        { key: 'title', label: 'Title', required: true, full: true },
        { key: 'assignee_user_id', label: 'Assigned to', type: 'select', required: true, options: () => users.map((u) => ({ value: u.id, label: u.name })) },
        { key: 'due_date', label: 'Due date', type: 'date' },
        { key: 'priority', label: 'Priority', type: 'select', required: true, options: priorities.map((p) => ({ value: p, label: p })) },
        { key: 'status', label: 'Status', type: 'select', required: true, options: statuses.map((s) => ({ value: s, label: s })) },
        { key: 'centre_id', label: 'Centre', type: 'select', options: centreOptions },
        { key: 'related_type', label: 'Related to', type: 'select', options: ['Batch', 'Student', 'Enquiry', 'Complaint', 'Bill'].map((x) => ({ value: x, label: x })) },
        { key: 'related_id', label: 'Related record ID', placeholder: 'e.g. BAT-00012' },
        { key: 'description', label: 'Details', type: 'textarea' },
        { key: 'checklist', label: 'Checklist', type: 'custom', render: checklistControl }
      ] }],
      actions,
      onSave: async (v) => {
        await api.save('tasks', isNew ? v : { ...v, id: r.id });
        toast(isNew ? 'Task created' : 'Saved', 'success');
        ctl.panel.close(true); await reload();
      }
    });
  }

  route(args);
  return { update: route };
}
