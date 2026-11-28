// Generic list page: header + search + chips + table card, records open in a slide-over form.
import { h, clear, openPanel, closePanel, skeletonRows, emptyState, toast, confirmDialog, spinner } from './ui.js?v=0.16.0';
import { icon } from './icons.js?v=0.16.0';
import { api } from './api.js?v=0.16.0';
import { can } from './state.js?v=0.16.0';
import { buildForm } from './form.js?v=0.16.0';

/**
 * cfg: {
 *   module, entity, base ('#/centres'), title, subtitle, createLabel,
 *   columns: [{ label, render(r) }], searchText(r), chips: [{ key, label, test(r) }],
 *   filters: [{ key, label, options: () => [{value,label}], test(r, value) }],
 *   sections(record, isNew) → form sections, newRecord() → defaults,
 *   heading(record) → { title, subtitle }, actions(record, ctx) → [buttons], readOnly, refreshMeta,
 *   panelWidth, emptyText, beforeSave(values, record) → values | throws
 * }
 */
export function mountList(view, args, cfg) {
  let rows = null;
  let chip = cfg.chips?.[0]?.key || 'all';
  let query = '';
  const filterVals = {};
  let openId = null;
  let loading = null;

  const canCreate = !cfg.readOnly && can(cfg.module, 'create');
  const searchInput = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search', oninput: (e) => { query = e.target.value.toLowerCase(); draw(); } });
  const chipsBox = h('div', { class: 'chips' });
  const filtersBox = h('div', { class: 'chips' });
  const tbody = h('tbody');
  const foot = h('div', { class: 'grid-foot' });
  const bodyArea = h('div');

  view.append(
    h('div', { class: 'page-head' },
      h('h1', { class: 'page-title' }, cfg.title),
      canCreate ? h('button', { class: 'btn btn-green', onclick: () => { location.hash = cfg.base + '/new'; } }, icon('plus', 16), cfg.createLabel || 'Create') : null,
      cfg.headerActions ? cfg.headerActions({ reload: () => load() }) : null,
      h('label', { class: 'search' }, icon('search', 16), searchInput),
      cfg.subtitle ? h('div', { class: 'page-sub' }, cfg.subtitle) : null
    ),
    h('div', { class: 'toolbar' }, chipsBox, filtersBox),
    h('div', { class: 'card' }, bodyArea)
  );

  const table = h('div', { class: 'table-wrap' },
    h('table', { class: 'grid' }, h('thead', null, h('tr', null, cfg.columns.map((c) => h('th', null, c.label)))), tbody));
  bodyArea.append(table, foot);

  for (const f of cfg.filters || []) {
    const sel = h('select', { class: 'select-ghost', 'aria-label': f.label, onchange: (e) => { filterVals[f.key] = e.target.value; draw(); } },
      h('option', { value: '' }, f.label + ': all'), f.options().map((o) => h('option', { value: o.value }, o.label)));
    filtersBox.append(sel);
  }

  async function load() {
    clear(tbody).append(...skeletonRows(cfg.columns.length));
    loading = api.list(cfg.entity).then((r) => { rows = r; draw(); return r; }).catch((e) => {
      clear(bodyArea).append(emptyState('Could not load', e.message, h('button', { class: 'btn btn-light', onclick: () => { clear(bodyArea).append(table, foot); load(); } }, 'Try again')));
    });
    return loading;
  }

  function visible() {
    const c = cfg.chips?.find((x) => x.key === chip);
    return rows.filter((r) =>
      (!c || !c.test || c.test(r)) &&
      (!query || (cfg.searchText ? cfg.searchText(r) : JSON.stringify(r)).toLowerCase().includes(query)) &&
      (cfg.filters || []).every((f) => !filterVals[f.key] || f.test(r, filterVals[f.key])));
  }

  function draw() {
    if (!rows) return;
    clear(chipsBox);
    for (const c of cfg.chips || []) {
      const n = rows.filter((r) => !c.test || c.test(r)).length;
      chipsBox.append(h('button', { class: 'chip' + (chip === c.key ? ' active' : ''), onclick: () => { chip = c.key; draw(); } }, c.label, h('span', { class: 'count' }, n)));
    }
    const list = visible();
    clear(tbody);
    if (!list.length) {
      tbody.append(h('tr', null, h('td', { colspan: cfg.columns.length },
        emptyState(rows.length ? 'Nothing matches' : '- No data -', rows.length ? 'Try a different search or filter.' : (cfg.emptyText || '')))));
    }
    for (const r of list) {
      tbody.append(h('tr', { class: r.id === openId ? 'selected' : '', onclick: () => { location.hash = cfg.base + '/' + encodeURIComponent(r.id); } },
        cfg.columns.map((c) => h('td', null, c.render(r)))));
    }
    foot.textContent = `${list.length} of ${rows.length} shown`;
  }

  async function openRecord(id) {
    openId = id;
    if (!rows) await loading;
    draw();
    const isNew = id === 'new';
    if (isNew && !canCreate) { location.replace(cfg.base); return; }
    const record = isNew ? (cfg.newRecord ? cfg.newRecord() : {}) : rows?.find((r) => r.id === id);
    if (!record) { toast('Record not found', 'error'); location.replace(cfg.base); return; }
    if (cfg.detail && !isNew) {
      // Custom slide-over (e.g. batch with Students / Schedule tabs).
      cfg.detail(record, {
        reload: () => load(),
        open: (opts) => openPanel({ ...opts, link: location.href, onClose: () => { location.hash = cfg.base; } })
      });
      return;
    }
    const editable = !cfg.readOnly && can(cfg.module, isNew ? 'create' : 'edit') && !(cfg.lockRecord && cfg.lockRecord(record));
    const form = buildForm(cfg.sections(record, isNew), record, { readOnly: !editable });
    const head = cfg.heading ? cfg.heading(record, isNew) : { title: record.name || record.id };
    const afterBox = h('div');
    const panel = openPanel({
      title: head.title, subtitle: head.subtitle, body: cfg.after && !isNew ? h('div', null, form.el, afterBox) : form.el, width: cfg.panelWidth,
      link: isNew ? null : location.href, onClose: () => { location.hash = cfg.base; }
    });

    if (cfg.after && !isNew) cfg.after(record, afterBox);
    const saveBtn = h('button', { class: 'btn btn-blue', onclick: save }, isNew ? 'Create' : 'Save');
    const extra = cfg.actions && !isNew ? cfg.actions(record, { reload: afterChange, panel }) : [];
    panel.setFooter(editable || extra.length
      ? h('div', { style: { display: 'flex', gap: '10px', width: '100%', justifyContent: 'center', alignItems: 'center' } },
        h('div', { class: 'left' }, extra),
        editable ? saveBtn : null,
        h('button', { class: 'btn btn-text', onclick: () => panel.close() }, editable ? 'Cancel' : 'Close'),
        h('div', { style: { marginLeft: 'auto', width: extra.length ? '1px' : '0' } }))
      : null);

    async function save() {
      form.showError('');
      if (!form.validate()) return;
      let values = form.get();
      try {
        if (cfg.beforeSave) values = await cfg.beforeSave(values, record, isNew);
      } catch (e) { form.showError(e.message); return; }
      saveBtn.disabled = true;
      saveBtn.replaceChildren(spinner(), isNew ? ' Creating…' : ' Saving…');
      try {
        const saved = await api.save(cfg.entity, isNew ? values : { ...values, id: record.id });
        toast(isNew ? 'Created' : 'Saved', 'success');
        await afterChange(saved.id);
      } catch (e) {
        form.showError(e.message);
        saveBtn.disabled = false;
        saveBtn.textContent = isNew ? 'Create' : 'Save';
      }
    }
  }

  async function afterChange(focusId) {
    await load();
    if (cfg.refreshMeta) {
      // Redraw the shell (menus, dropdown data) and re-open this record from the URL.
      if (focusId) history.replaceState(null, '', cfg.base + '/' + encodeURIComponent(focusId));
      window.dispatchEvent(new Event('ce:refresh-meta'));
    } else if (focusId) {
      if (location.hash === cfg.base + '/' + focusId) openRecord(focusId);
      else location.hash = cfg.base + '/' + encodeURIComponent(focusId);
    }
  }

  function route(a) {
    if (a[0]) openRecord(a[0]);
    else { openId = null; closePanel(); draw(); }
  }

  load();
  route(args);
  return { update: route };
}

/** Activate / deactivate button for records with an `active` flag. */
export function activeToggle(entity, record, ctx, { what = 'record', module } = {}) {
  if (!can(module, 'edit')) return [];
  const active = !(record.active === false || record.active === 'FALSE' || record.active === 'false');
  return [h('button', {
    class: 'btn btn-light', onclick: async () => {
      const ok = await confirmDialog({
        title: active ? `Deactivate this ${what}?` : `Activate this ${what}?`,
        text: active ? `It will be hidden from new selections${what === 'user' ? ' and the person will not be able to sign in' : ''}. History is kept, and you can activate it again anytime.` : '',
        okLabel: active ? 'Deactivate' : 'Activate', danger: active
      });
      if (!ok) return;
      try {
        await api.setActive(entity, record.id, !active);
        toast(active ? 'Deactivated' : 'Activated', 'success');
        await ctx.reload(record.id);
      } catch (e) { toast(e.message, 'error'); }
    }
  }, icon('power', 15), active ? 'Deactivate' : 'Activate')];
}
