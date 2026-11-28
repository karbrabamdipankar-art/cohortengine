// Placeholder for modules that are planned but not built yet.
import { h } from '../ui.js?v=0.14.0';
import { icon } from '../icons.js?v=0.14.0';
import { MODULE_INFO } from '../rules.js?v=0.14.0';
import { state } from '../state.js?v=0.14.0';

export function mount(view, args) {
  const key = args[0];
  const mod = state.meta.modules.find((m) => m.key === key);
  if (!mod) { location.replace('#/dashboard'); return null; }
  view.append(
    h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, mod.label)),
    h('div', { class: 'card soon-card' },
      h('div', { class: 'big-ic' }, icon(mod.key, 34)),
      h('h2', { style: { margin: '0 0 6px' } }, `${mod.label} is coming in phase ${mod.phase}`),
      h('p', { style: { color: 'var(--text-2)', maxWidth: '520px', margin: '0 auto 10px' } }, MODULE_INFO[mod.key] || ''),
      h('p', { class: 'muted', style: { fontSize: '13px' } }, 'Details are in the CohortEngine specification (docs/SPEC.md).'))
  );
  return null;
}
