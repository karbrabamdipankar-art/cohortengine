// Kits & inventory: stock per centre, receive deliveries, adjustments, movement history.
import { h, clear, pill, fmtDate, toast, openPanel, spinner, emptyState } from '../ui.js?v=0.14.0';
import { icon } from '../icons.js?v=0.14.0';
import { api } from '../api.js?v=0.14.0';
import { state, can, centreCode, centreOptions } from '../state.js?v=0.14.0';
import { buildForm } from '../form.js?v=0.14.0';

export const MODULE = 'inventory';
const TYPE_PILL = { received: 'green', issued: 'blue', adjustment: 'orange' };

export function mount(view) {
  let centre = state.meta.centres.length === 1 ? state.meta.centres[0].id : '';
  const sel = h('select', { class: 'select-ghost', onchange: (e) => { centre = e.target.value; load(); } },
    h('option', { value: '' }, 'All centres'), centreOptions().map((o) => h('option', { value: o.value }, o.label)));
  sel.value = centre;
  const body = h('div');
  view.append(
    h('div', { class: 'page-head' },
      h('h1', { class: 'page-title' }, 'Kits & inventory'),
      can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => moveForm('received') }, icon('plus', 16), 'Record delivery') : null,
      can(MODULE, 'create') ? h('button', { class: 'btn btn-ghost', onclick: () => moveForm('adjustment') }, 'Adjust stock') : null,
      sel,
      h('div', { class: 'page-sub' }, 'Kits are deducted automatically when issued to students on the batch Kits tab.')),
    body);
  let data = null;
  load();

  async function load() {
    clear(body).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading stock…'));
    try { data = await api.stockList(centre); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
    draw();
  }

  function draw() {
    clear(body);
    const items = [...new Set([...data.known_items, ...data.balances.map((b) => b.item)])];
    const centres = [...new Set(data.balances.map((b) => b.centre_id))];
    if (!centres.length) {
      body.append(h('div', { class: 'card' }, emptyState('No stock recorded yet', 'Use “Record delivery” when kits arrive at a centre. Issuing kits then keeps the count.')));
    } else {
      const bal = (c, i) => data.balances.find((b) => b.centre_id === c && b.item === i)?.balance ?? 0;
      body.append(h('div', { class: 'card', style: { marginBottom: '16px' } }, h('div', { class: 'card-pad', style: { paddingBottom: 0 } }, h('div', { class: 'card-title' }, 'Stock balance')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
          h('thead', null, h('tr', null, h('th', null, 'Centre'), items.map((i) => h('th', null, i)))),
          h('tbody', null, centres.map((c) => h('tr', { style: { cursor: 'default' } }, h('td', null, h('b', null, centreCode(c) || c)),
            items.map((i) => { const v = bal(c, i); return h('td', null, v < 0 ? pill(String(v), 'red') : v === 0 ? h('span', { class: 'muted' }, '0') : String(v)); }))))))));
    }
    body.append(h('div', { class: 'card' }, h('div', { class: 'card-pad', style: { paddingBottom: 0 } }, h('div', { class: 'card-title' }, 'Recent movements')),
      data.moves.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Date', 'Centre', 'Item', 'Qty', 'Type', 'Note / reference'].map((t) => h('th', null, t)))),
        h('tbody', null, data.moves.slice(0, 200).map((m) => h('tr', { style: { cursor: 'default' } },
          h('td', { class: 'muted' }, fmtDate(m.date)), h('td', null, centreCode(m.centre_id)), h('td', null, m.item),
          h('td', null, Number(m.qty) > 0 ? '+' + m.qty : String(m.qty)), h('td', null, pill(m.type, TYPE_PILL[m.type] || 'grey')),
          h('td', { class: 'muted' }, m.note || m.ref)))))) : h('div', { class: 'card-pad muted' }, 'No movements yet.')));
  }

  function moveForm(type) {
    const known = (data?.known_items || []).map((n) => ({ name: n, qty: '' }));
    const form = buildForm([{
      title: type === 'received' ? 'Delivery received' : 'Stock adjustment',
      note: type === 'received' ? 'Enter how many of each item arrived at the centre. Leave a row empty to skip it.' : 'Use a negative number to reduce stock (e.g. -3 damaged) and explain why.',
      fields: [
        { key: 'centre_id', label: 'Centre', type: 'select', required: true, options: centreOptions },
        { key: 'date', label: 'Date', type: 'date', required: true },
        { key: 'items', label: 'Items', type: 'rows', addLabel: 'Add item', columns: [{ key: 'name', label: 'Item' }, { key: 'qty', label: 'Quantity', type: 'number', width: '140px' }] },
        { key: 'note', label: type === 'received' ? 'Note (supplier, challan no.)' : 'Reason', type: 'textarea', required: type === 'adjustment' }
      ]
    }], { centre_id: centre, date: new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10), items: JSON.stringify(known) });
    const panel = openPanel({ title: type === 'received' ? 'Record delivery' : 'Adjust stock', body: form.el, width: 'min(680px, 94vw)' });
    const save = h('button', { class: 'btn btn-blue', onclick: async () => {
      form.showError('');
      if (!form.validate()) return;
      const v = form.get();
      save.disabled = true;
      try {
        data = await api.stockMove({ ...v, type, items: JSON.parse(v.items || '[]') });
        centre = v.centre_id; sel.value = centre;
        toast('Stock updated', 'success'); panel.close(true); draw();
      } catch (e) { form.showError(e.message); save.disabled = false; }
    } }, 'Save');
    panel.setFooter(h('div', { style: { display: 'flex', gap: '10px' } }, save, h('button', { class: 'btn btn-text', onclick: () => panel.close(true) }, 'Cancel')));
  }
}
