// Hash router: #/page/arg1/arg2. A page module exports mount(view, args) → { update?(args) }.
import { clear, closePanel, h } from './ui.js';
import { setActiveNav, setTopTabs } from './shell.js';
import { can } from './state.js';
import * as dashboard from './pages/dashboard.js';
import * as projects from './pages/projects.js';
import * as centres from './pages/centres.js';
import * as users from './pages/users.js';
import * as settings from './pages/settings.js';
import * as audit from './pages/audit.js';
import * as soon from './pages/soon.js';
import * as students from './pages/students.js';
import * as courses from './pages/courses.js';
import * as batches from './pages/batches.js';
import * as trainers from './pages/trainers.js';
import * as attendance from './pages/attendance.js';
import * as inventory from './pages/inventory.js';

const PAGES = { dashboard, projects, centres, users, settings, audit, students, courses, batches, trainers, attendance, inventory, m: soon };
let view = null;
let current = { key: null, instance: null };
let started = false;

export function startRouter(viewEl) {
  view = viewEl;
  current = { key: null, instance: null };
  if (!started) { window.addEventListener('hashchange', render); started = true; }
  render();
}

export function stopRouter() { view = null; current = { key: null, instance: null }; }

function render() {
  if (!view) return;
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const key = parts[0];
  const page = PAGES[key];
  if (!page) { location.replace('#/dashboard'); return; }
  const args = parts.slice(1);
  if (current.key === key && current.instance?.update && (key !== 'm' || current.args?.[0] === args[0])) {
    current.instance.update(args);
    current.args = args;
    return;
  }
  closePanel();
  clear(view);
  window.scrollTo(0, 0);
  const module = key === 'm' ? args[0] : page.MODULE;
  setActiveNav(module);
  setTopTabs([]);
  if (module && !can(module, 'view')) {
    view.append(h('div', { class: 'card soon-card' }, h('h2', null, 'No access'), h('p', null, 'Your role does not include access to this section.')));
    current = { key: null, instance: null };
    return;
  }
  current = { key, args, instance: page.mount(view, args) || null };
}
