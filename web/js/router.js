// Hash router: #/page/arg1/arg2. A page module exports mount(view, args) → { update?(args) }.
import { clear, closePanel, h } from './ui.js?v=0.20.0';
import { setActiveNav, setTopTabs, refreshBadges } from './shell.js?v=0.20.0';
import { can } from './state.js?v=0.20.0';
import * as dashboard from './pages/dashboard.js?v=0.20.0';
import * as projects from './pages/projects.js?v=0.20.0';
import * as centres from './pages/centres.js?v=0.20.0';
import * as users from './pages/users.js?v=0.20.0';
import * as settings from './pages/settings.js?v=0.20.0';
import * as audit from './pages/audit.js?v=0.20.0';
import * as soon from './pages/soon.js?v=0.20.0';
import * as students from './pages/students.js?v=0.20.0';
import * as courses from './pages/courses.js?v=0.20.0';
import * as batches from './pages/batches.js?v=0.20.0';
import * as trainers from './pages/trainers.js?v=0.20.0';
import * as attendance from './pages/attendance.js?v=0.20.0';
import * as inventory from './pages/inventory.js?v=0.20.0';
import * as finance from './pages/finance.js?v=0.20.0';
import * as enquiries from './pages/enquiries.js?v=0.20.0';
import * as tasks from './pages/tasks.js?v=0.20.0';
import * as complaints from './pages/complaints.js?v=0.20.0';
import * as assessments from './pages/assessments.js?v=0.20.0';
import * as messaging from './pages/messaging.js?v=0.20.0';
import * as feedback from './pages/feedback.js?v=0.20.0';
import * as placements from './pages/placements.js?v=0.20.0';
import * as calendar from './pages/calendar.js?v=0.20.0';
import * as fees from './pages/fees.js?v=0.20.0';
import * as stipends from './pages/stipends.js?v=0.20.0';
import * as expenses from './pages/expenses.js?v=0.20.0';
import * as reports from './pages/reports.js?v=0.20.0';
import * as daily from './pages/dailyReports.js?v=0.20.0';

const PAGES = { dashboard, projects, centres, users, settings, audit, students, courses, batches, trainers, attendance, inventory, finance, enquiries, tasks, complaints, assessments, messaging, feedback, placements, calendar, fees, stipends, expenses, reports, daily, m: soon };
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
  refreshBadges();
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
