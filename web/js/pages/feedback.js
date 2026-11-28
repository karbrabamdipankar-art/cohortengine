// Feedback: results across batches (by trainer, course, centre, batch) and the forms editor.
import { h, clear, pill, toast, spinner, emptyState, openPanel, isTrue } from '../ui.js?v=0.16.0';
import { icon } from '../icons.js?v=0.16.0';
import { api } from '../api.js?v=0.16.0';
import { can } from '../state.js?v=0.16.0';
import { setTopTabs } from '../shell.js?v=0.16.0';
import { buildForm } from '../form.js?v=0.16.0';

export const MODULE = 'feedback';
const KINDS = ['End-of-course', 'Mid-course', 'Trainer', 'Facility', 'Other'];

export function mount(view, args) {
  const body = h('div');
  view.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Feedback')), body);
  function route(a) {
    const mode = a[0] === 'forms' ? 'forms' : 'results';
    setTopTabs([['results', 'Results'], ['forms', 'Forms']].map(([k, l]) => ({ label: l, href: '#/feedback/' + k, active: k === mode })));
    clear(body);
    if (mode === 'results') results(body); else forms(body);
  }
  route(args);
  return { update: route };
}

async function results(body) {
  let by = 'trainer', kind = '';
  const box = h('div');
  const chips = (list, cur, on) => h('div', { class: 'chips' }, list.map(([k, l]) => h('button', { class: 'chip' + (cur() === k ? ' active' : ''), onclick: () => { on(k); load(); } }, l)));
  const bar = h('div', { style: { display: 'flex', gap: '14px', flexWrap: 'wrap', marginBottom: '12px' } });
  body.append(bar, box);
  async function load() {
    clear(bar).append(
      chips([['trainer', 'By trainer'], ['course', 'By course'], ['centre', 'By centre'], ['batch', 'By batch']], () => by, (k) => { by = k; }),
      chips([['', 'All forms'], ...KINDS.map((k) => [k, k])], () => kind, (k) => { kind = k; }));
    clear(box).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    let rows;
    try { rows = await api.fbOverview({ by, form_kind: kind }); } catch (e) { clear(box).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
    const col = (s) => s === null ? '' : s >= 4 ? 'green' : s >= 3 ? 'orange' : 'red';
    clear(box).append(h('div', { class: 'card' }, rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, [by === 'trainer' ? 'Trainer' : by === 'course' ? 'Course' : by === 'centre' ? 'Centre' : 'Batch', 'Average rating (of 5)', '“Yes” answers', 'Responses', 'Batches'].map((t) => h('th', null, t)))),
      h('tbody', null, rows.map((r) => h('tr', null, h('td', null, h('b', null, r.label)),
        h('td', null, r.score === null ? '—' : pill(r.score.toFixed(1), col(r.score))), h('td', null, r.yes_pct === null ? '—' : r.yes_pct + '%'),
        h('td', null, r.responses), h('td', null, r.batches))))))
      : emptyState('No feedback yet', 'Open a batch → Feedback to create a link and share it with the students.')));
  }
  load();
}

async function forms(body) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let rows;
  try { rows = await api.list('feedbackforms'); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  const editable = can(MODULE, 'edit');
  function open(f) {
    const qs = f ? JSON.parse(f.questions || '[]') : [{ text: '', type: 'rating', required: 'yes' }];
    const form = buildForm([
      { title: 'Form', fields: [
        { key: 'name', label: 'Name', required: true }, { key: 'kind', label: 'Type', type: 'select', options: KINDS.map((k) => ({ value: k, label: k })) },
        { key: 'intro', label: 'Introduction shown to students', type: 'textarea' }] },
      { title: 'Questions', note: 'Types: rating = 1 to 5 stars, yes / no, choice = pick one (write the choices separated by commas), text = free answer. Changing a question’s wording keeps its earlier answers.',
        fields: [{ key: 'questions', label: 'Questions', type: 'rows', numbered: true, addLabel: 'Add question', columns: [
          { key: 'text', label: 'Question' },
          { key: 'type', label: 'Type', type: 'select', width: '130px', options: [{ value: 'rating', label: 'Rating 1–5' }, { value: 'yesno', label: 'Yes / no' }, { value: 'choice', label: 'Choice' }, { value: 'text', label: 'Text' }] },
          { key: 'options', label: 'Choices (for “Choice”)', width: '200px' },
          { key: 'required', label: 'Required', type: 'select', width: '110px', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] }] }] }
    ], { ...(f || { kind: 'End-of-course' }), questions: JSON.stringify(qs) }, { readOnly: !(f ? editable : can(MODULE, 'create')) });
    const panel = openPanel({ title: f ? f.name : 'New feedback form', width: 'min(980px, 96vw)', body: form.el });
    panel.setFooter(h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', width: '100%' } },
      (f ? editable : can(MODULE, 'create')) ? h('button', { class: 'btn btn-blue', onclick: async () => {
        form.showError('');
        if (!form.validate()) return;
        try { await api.save('feedbackforms', f ? { ...form.get(), id: f.id } : form.get()); toast('Saved', 'success'); panel.close(true); clear(body); forms(body); }
        catch (e) { form.showError(e.message); }
      } }, 'Save') : null,
      h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Close')));
  }
  clear(body).append(
    h('div', { style: { display: 'flex', marginBottom: '12px' } }, h('span', { style: { flex: 1 } }), can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => open(null) }, icon('plus', 16), 'New form') : null),
    h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Form', 'Type', 'Questions', 'Status', ''].map((t) => h('th', null, t)))),
      h('tbody', null, rows.map((f) => h('tr', { onclick: () => open(f) },
        h('td', null, h('b', null, f.name)), h('td', null, f.kind), h('td', null, JSON.parse(f.questions || '[]').length),
        h('td', null, isTrue(f.active) || f.active === true ? pill('Active', 'green') : pill('Off', 'grey')),
        h('td', { onclick: (e) => e.stopPropagation() }, editable ? h('button', { class: 'btn btn-text btn-sm', onclick: async () => {
          try { await api.setActive('feedbackforms', f.id, !(isTrue(f.active) || f.active === true)); clear(body); forms(body); } catch (e) { toast(e.message, 'error'); }
        } }, isTrue(f.active) || f.active === true ? 'Turn off' : 'Turn on') : null))))))));
}
