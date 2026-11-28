// Shared pieces for enquiries, tasks and complaints: record panel with a notes timeline, Kanban board, user directory.
import { h, clear, openPanel, toast, spinner, fmtDateTime, pill } from './ui.js?v=0.18.0';
import { api } from './api.js?v=0.18.0';
import { buildForm } from './form.js?v=0.18.0';
import { me } from './state.js?v=0.18.0';

/* ---------- user directory (names for assignee pickers) ---------- */
let dirCache = null;
export async function userDirectory() {
  if (!dirCache) dirCache = api.directory().catch(() => []);
  return dirCache;
}
export function resetDirectory() { dirCache = null; }

/* ---------- record panel ---------- */
const KIND_LABEL = { note: 'Note', call: 'Call', whatsapp: 'WhatsApp', visit: 'Visit', comment: 'Comment' };
const MSG_STATUS = { prepared: 'not opened yet', opened: 'opened in WhatsApp', sent: 'sent', failed: 'failed' };

/** Notes + messages timeline for any record (students, enquiries, …). */
export function timeline(box, opts) { notesArea(box, opts); }

/**
 * opts: { title, subtitle, sections, values, editable, entity, id, width, saveLabel,
 *         onSave(values) → Promise<savedRecord>, actions(record) → [buttons], noteKinds: ['note','call',…], extraNoteField }
 */
export function recordPanel(opts) {
  const form = buildForm(opts.sections, opts.values || {}, { readOnly: !opts.editable });
  const notesBox = h('div');
  const panel = openPanel({ title: opts.title, subtitle: opts.subtitle, width: opts.width || 'min(860px, 96vw)', body: h('div', null, form.el, notesBox), onClose: opts.onClose });
  if (opts.id && opts.entity) notesArea(notesBox, opts);
  const save = opts.editable ? h('button', { class: 'btn btn-blue', onclick: async () => {
    form.showError('');
    if (!form.validate()) return;
    save.disabled = true;
    try { await opts.onSave(form.get()); } catch (e) { form.showError(e.message); } finally { save.disabled = false; }
  } }, opts.saveLabel || 'Save') : null;
  panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', width: '100%' } },
    ...(opts.actions || []), save, h('button', { class: 'btn btn-text', onclick: () => panel.close() }, opts.editable ? 'Cancel' : 'Close')));
  return { panel, form };
}

async function notesArea(box, opts) {
  const kinds = opts.noteKinds || ['note'];
  const list = h('div', { class: 'timeline' }, spinner());
  const text = h('textarea', { class: 'input', placeholder: kinds.includes('call') ? 'What was discussed?' : 'Add a comment…', style: { height: '64px', padding: '8px 11px' } });
  const kind = h('select', { class: 'input', style: { width: '140px' } }, kinds.map((k) => h('option', { value: k }, KIND_LABEL[k] || k)));
  const extra = opts.extraNoteField ? h('input', { class: 'input', type: 'date', title: opts.extraNoteField.label, style: { width: '170px' } }) : null;
  const add = h('button', { class: 'btn btn-light', onclick: async () => {
    if (!text.value.trim()) return;
    add.disabled = true;
    try {
      const payload = { entity: opts.entity, id: opts.id, kind: kind.value, text: text.value };
      if (extra && extra.value) payload[opts.extraNoteField.key] = extra.value;
      draw(await api.notesAdd(payload));
      text.value = '';
      if (extra && extra.value && opts.onNoteExtra) opts.onNoteExtra(extra.value);
    } catch (e) { toast(e.message, 'error'); } finally { add.disabled = false; }
  } }, 'Add');
  box.append(h('div', { class: 'form-section' }, h('div', { class: 'form-section-title' }, kinds.includes('call') ? 'Activity (calls & notes)' : 'Comments'),
    me().role !== 'viewer' ? h('div', { class: 'note-add' }, text, h('div', { class: 'note-add-row' }, kinds.length > 1 ? kind : null,
      extra ? h('label', { class: 'muted', style: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' } }, opts.extraNoteField.label, extra) : null, add)) : null,
    list));
  function draw(items) {
    clear(list);
    if (!items.length) { list.append(h('div', { class: 'muted', style: { padding: '6px 0' } }, 'Nothing yet.')); return; }
    for (const n of items) list.append(n.kind === 'message' ? h('div', { class: 'tl-item' }, h('div', { class: 'tl-head' },
      pill(n.channel === 'email' ? 'Email' : 'WhatsApp message', 'green'), n.to_type === 'guardian' ? pill('to guardian', 'grey') : null,
      h('span', { class: 'muted' }, `${fmtDateTime(n.created_at)} · ${n.created_by} · ${MSG_STATUS[n.status] || n.status}`)),
      n.subject && n.channel === 'email' ? h('div', null, h('b', null, n.subject)) : null, h('div', { class: 'tl-text' }, n.text))
      : h('div', { class: 'tl-item' }, h('div', { class: 'tl-head' }, pill(KIND_LABEL[n.kind] || n.kind, n.kind === 'call' ? 'blue' : 'grey'),
      h('span', { class: 'muted' }, `${fmtDateTime(n.created_at)} · ${n.created_by}`)), h('div', { class: 'tl-text' }, n.text)));
  }
  try { draw(await api.notesList(opts.entity, opts.id)); } catch (e) { clear(list).append(h('div', { class: 'muted' }, e.message)); }
}

/* ---------- Kanban ---------- */
/**
 * board({ columns: [{ key, label, color }], items, colOf(item), card(item), onMove(item, toKey), canMove(item) })
 * Cards can be dragged between columns (mouse) — on touch screens, open the card and change its stage instead.
 */
export function kanban({ columns, items, colOf, card, onMove, canMove = () => true }) {
  const wrap = h('div', { class: 'kanban' });
  let dragging = null;
  for (const c of columns) {
    const mine = items.filter((i) => colOf(i) === c.key);
    const body = h('div', { class: 'kb-body', ondragover: (e) => { if (dragging) { e.preventDefault(); col.classList.add('over'); } },
      ondragleave: () => col.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); col.classList.remove('over'); if (dragging && colOf(dragging) !== c.key) onMove(dragging, c.key); dragging = null; } },
      mine.map((i) => {
        const el = card(i);
        if (canMove(i)) { el.draggable = true; el.addEventListener('dragstart', () => { dragging = i; el.classList.add('dragging'); }); el.addEventListener('dragend', () => { el.classList.remove('dragging'); dragging = null; }); }
        return el;
      }), mine.length ? null : h('div', { class: 'kb-empty' }, '—'));
    const col = h('div', { class: 'kb-col' }, h('div', { class: 'kb-head', style: { background: c.color || '#39a8ef' } }, h('span', null, c.label), h('span', { class: 'kb-count' }, mine.length)), body);
    wrap.append(col);
  }
  return wrap;
}

/** Overdue / Today / This week / Later / No date buckets for a YYYY-MM-DD field. */
export function dueBucket(date, today) {
  if (!date) return 'none';
  if (date < today) return 'overdue';
  if (date === today) return 'today';
  const t = new Date(today + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 7);
  return date <= t.toISOString().slice(0, 10) ? 'week' : 'later';
}
export const DUE_COLUMNS = [
  { key: 'overdue', label: 'Overdue', color: '#ff5752' }, { key: 'today', label: 'Due today', color: '#7fc400' },
  { key: 'week', label: 'Next 7 days', color: '#2fc6f6' }, { key: 'later', label: 'Later', color: '#828b95' }, { key: 'none', label: 'No date', color: '#bdc1c6' }
];
export const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
