// App-wide state after sign-in.
export const state = {
  meta: null // { me, permissions, roles, modules, lists, settings, centres, projects }
};

export function can(module, op = 'view') {
  return !!state.meta?.permissions?.[module]?.[op];
}

export function me() {
  return state.meta?.me || null;
}

/** Active options of a dropdown list, sorted. */
export function listOptions(listName) {
  return (state.meta?.lists || [])
    .filter((l) => l.list_name === listName && String(l.active) !== 'false' && l.active !== 'FALSE')
    .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
    .map((l) => ({ value: l.value, label: l.label, color: l.color }));
}

export function roleLabel(key) {
  return state.meta?.roles?.find((r) => r.key === key)?.label || key;
}

export function centreName(id) {
  const c = state.meta?.centres?.find((x) => x.id === id);
  return c ? `${c.code} · ${c.name}` : id;
}

export function centreCode(id) {
  return state.meta?.centres?.find((x) => x.id === id)?.code || '';
}

export function projectName(id) {
  const p = state.meta?.projects?.find((x) => x.id === id);
  return p ? p.code : '';
}

export function courseName(id) {
  const c = state.meta?.courses?.find((x) => x.id === id);
  return c ? c.name : '';
}

export function trainerName(id) {
  return state.meta?.trainers?.find((x) => x.id === id)?.name || '';
}

export const centreOptions = () => (state.meta?.centres || []).filter((c) => c.active !== false).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }));
export const projectOptions = () => (state.meta?.projects || []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }));
export const courseOptions = () => (state.meta?.courses || []).filter((c) => c.active !== false).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }));
export const trainerOptions = () => (state.meta?.trainers || []).filter((t) => t.active !== false).map((t) => ({ value: t.id, label: t.name }));

export function setting(key, fallback = '') {
  return state.meta?.settings?.[key] ?? fallback;
}
