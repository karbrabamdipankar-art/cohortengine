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

export function setting(key, fallback = '') {
  return state.meta?.settings?.[key] ?? fallback;
}
