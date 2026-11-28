// App shell: sidebar (labels → icon rail → drawer), top bar, profile menu.
import { h, clear, avatar } from './ui.js?v=0.19.0';
import { icon } from './icons.js?v=0.19.0';
import { state, can, me, roleLabel } from './state.js?v=0.19.0';
import { DEMO, api } from './api.js?v=0.19.0';
import * as offline from './offline.js?v=0.19.0';

/** Modules that have a real page in this build. Everything else shows "coming soon". */
export const BUILT = {
  dashboard: '#/dashboard', students: '#/students', courses: '#/courses', batches: '#/batches', trainers: '#/trainers',
  attendance: '#/attendance', daily_reports: '#/attendance', inventory: '#/inventory', finance: '#/finance',
  projects: '#/projects', centres: '#/centres', users: '#/users', settings: '#/settings', audit: '#/audit',
  enquiries: '#/enquiries', tasks: '#/tasks', complaints: '#/complaints', assessments: '#/assessments', messaging: '#/messaging', feedback: '#/feedback', placements: '#/placements', calendar: '#/calendar', fees: '#/fees', stipends: '#/stipends', expenses: '#/expenses', reports: '#/reports'
};

let els = {};
let onSignOut = () => {};

export function moduleHref(key) { return BUILT[key] || `#/m/${key}`; }

export function renderShell(root, signOut) {
  onSignOut = signOut;
  clear(root);
  const nav = h('nav', { class: 'sidebar', 'aria-label': 'Main menu' });
  const brand = h('a', { class: 'brand', href: '#/dashboard', style: { color: '#fff', textDecoration: 'none' } },
    h('span', { class: 'brand-logo' }, h('img', { src: 'assets/logo.png', alt: 'The Beginners logo' })),
    h('span', { class: 'brand-text' },
      h('div', { class: 'brand-name' }, 'CohortEngine'),
      h('div', { class: 'brand-org' }, 'by ' + (state.meta.settings.org_name || 'The Beginners')))
  );
  nav.append(brand);

  const groups = {};
  for (const m of state.meta.modules) {
    if (!can(m.key, 'view')) continue;
    (groups[m.group] = groups[m.group] || []).push(m);
  }
  for (const [g, mods] of Object.entries(groups)) {
    const box = h('div', { class: 'nav-group' }, h('div', { class: 'nav-group-title' }, g));
    for (const m of mods) {
      const built = !!BUILT[m.key];
      box.append(h('a', {
        class: 'nav-item' + (built ? '' : ' is-soon'), href: moduleHref(m.key), dataset: { key: m.key },
        title: m.label + (built ? '' : ` — coming in phase ${m.phase}`),
        onclick: () => document.body.classList.remove('drawer-open')
      }, icon(m.key, 19), h('span', { class: 'nav-label' }, m.label), built ? null : h('span', { class: 'soon' }, 'P' + m.phase)));
    }
    nav.append(box);
  }
  nav.append(h('div', { class: 'sidebar-foot' }, 'v' + (state.meta.version || '')));

  const tabs = h('div', { class: 'top-tabs' });
  const u = me();
  const profileBtn = h('button', { class: 'profile-btn', 'aria-haspopup': 'menu', onclick: (e) => openProfileMenu(e.currentTarget) },
    h('span', { class: 'profile-name' }, u.name), avatar(u.name, u.picture, 30));
  const topbar = h('header', { class: 'topbar' },
    h('button', { class: 'icon-btn hamburger', 'aria-label': 'Open menu', onclick: () => document.body.classList.toggle('drawer-open') }, icon('menu', 18)),
    tabs,
    h('div', { class: 'top-spacer' }),
    DEMO ? h('span', { class: 'demo-badge', title: 'No server connected: data is stored only in this browser.' }, 'Demo mode') : null,
    syncBadge(),
    profileBtn
  );
  const view = h('main', { class: 'content', id: 'view' });
  const main = h('div', { class: 'main' }, topbar, view,
    h('footer', { class: 'footer' }, h('span', null, '© ' + new Date().getFullYear() + ' ' + (state.meta.settings.org_name || 'The Beginners')), h('span', null, 'CohortEngine')));
  root.append(h('div', { class: 'app' }, nav, main, h('div', { class: 'drawer-scrim', onclick: () => document.body.classList.remove('drawer-open') })));
  window.addEventListener('scroll', () => topbar.classList.toggle('scrolled', window.scrollY > 4), { passive: true });
  els = { nav, tabs, view };
  setBadges(state.meta.counts);
  clearInterval(badgeTimer);
  badgeTimer = setInterval(() => refreshBadges(true), 5 * 60000);
  return view;
}

let badgeTimer = null;
/** Red counters in the menu: my overdue + due-today tasks, open complaints, follow-ups due. */
export function setBadges(c) {
  if (!c || !els.nav) return;
  const map = { tasks: c.tasks_overdue + c.tasks_today, complaints: c.complaints_open, enquiries: c.followups_due, messaging: c.inbox_unread || 0 };
  for (const [key, n] of Object.entries(map)) {
    const a = els.nav.querySelector(`.nav-item[data-key="${key}"]`);
    if (!a) continue;
    a.querySelector('.nav-badge')?.remove();
    if (n > 0) a.append(h('span', { class: 'nav-badge', title: key === 'tasks' ? 'My tasks overdue or due today' : key === 'complaints' ? 'Open complaints' : key === 'messaging' ? 'Unread staff announcements' : 'Follow-ups due' }, n > 99 ? '99+' : n));
  }
}
let lastBadge = Date.now();
export async function refreshBadges(force = false) {
  if (!els.nav?.isConnected) return;
  if (!force && Date.now() - lastBadge < 60000) return; // at most once a minute when moving between pages
  lastBadge = Date.now();
  try { const c = await api.counts(); state.meta.counts = c; setBadges(c); window.dispatchEvent(new CustomEvent('ce:counts', { detail: c })); } catch (e) { /* offline: keep old */ }
}

/** Offline / sync status in the top bar; click to review what is waiting. */
let unsubSync = null;
function syncBadge() {
  const el = h('button', { class: 'sync-badge', style: { display: 'none' }, onclick: () => reviewOutbox() });
  if (unsubSync) unsubSync();
  unsubSync = offline.subscribe((s) => {
    const show = !s.online || s.pending || s.failed.length || s.syncing;
    el.style.display = show ? '' : 'none';
    el.className = 'sync-badge' + (s.failed.length ? ' bad' : !s.online ? ' off' : '');
    el.textContent = s.failed.length ? `⚠ ${s.failed.length} not sent` : s.syncing ? 'Sending…' : !s.online ? (s.pending ? `Offline · ${s.pending} saved on this device` : 'Offline') : `${s.pending} waiting to send`;
    el.title = s.needsSignIn ? 'Sign in again to send the saved work.' : 'Work saved on this device is sent automatically when the internet is back.';
  });
  return el;
}

async function reviewOutbox() {
  const s = await offline.status();
  document.querySelector('.modal-overlay.sync')?.remove();
  const wrap = h('div', { class: 'modal-overlay sync', onmousedown: (e) => { if (e.target === wrap) wrap.remove(); } },
    h('div', { class: 'modal', style: { width: 'min(560px, 94vw)' } },
      h('h3', null, 'Work saved on this device'),
      h('p', null, s.online ? 'Connected. Waiting items are sent automatically, in order.' : 'You are offline. Attendance, check-in, photos and daily reports are kept here and sent when the internet is back. Keep this browser tab open or signed in.'),
      s.items.length ? h('div', { style: { maxHeight: '50vh', overflow: 'auto' } }, s.items.map((it) => h('div', { class: 'tl-item' },
        h('div', { class: 'tl-head' }, h('b', null, it.label), h('span', { class: 'muted' }, new Date(it.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))),
        it.error ? h('div', { class: 'due-over' }, 'Not accepted: ' + it.error) : h('div', { class: 'muted' }, 'Waiting to send'),
        it.error ? h('div', { style: { display: 'flex', gap: '6px', marginTop: '4px' } },
          h('button', { class: 'btn btn-light btn-sm', onclick: async () => { await offline.retry(it.id); wrap.remove(); } }, 'Try again'),
          h('button', { class: 'btn btn-text btn-sm', onclick: async () => { await offline.discard(it.id); wrap.remove(); reviewOutbox(); } }, 'Discard')) : null))) : h('p', { class: 'muted' }, 'Nothing waiting.'),
      h('div', { class: 'modal-actions' },
        s.online && s.pending ? h('button', { class: 'btn btn-blue', onclick: () => { offline.flush(); wrap.remove(); } }, 'Send now') : null,
        h('button', { class: 'btn btn-text', onclick: () => wrap.remove() }, 'Close'))));
  document.body.append(wrap);
}

export function setActiveNav(key) {
  els.nav?.querySelectorAll('.nav-item').forEach((a) => a.classList.toggle('active', a.dataset.key === key));
}

/** tabs: [{ label, href, active }] */
export function setTopTabs(tabs) {
  if (!els.tabs) return;
  clear(els.tabs);
  for (const t of tabs) els.tabs.append(h('a', { class: 'top-tab' + (t.active ? ' active' : ''), href: t.href }, t.label));
}

function openProfileMenu(anchor) {
  document.querySelector('.menu')?.remove();
  const u = me();
  const r = anchor.getBoundingClientRect();
  const menu = h('div', { class: 'menu', role: 'menu', style: { top: r.bottom + 8 + 'px', right: Math.max(12, window.innerWidth - r.right) + 'px' } },
    h('div', { class: 'menu-head' }, avatar(u.name, u.picture, 40),
      h('div', null, h('div', { style: { fontWeight: 600 } }, u.name), h('div', { class: 'cell-sub' }, u.email),
        h('span', { class: 'pill pill-blue', style: { marginTop: '4px' } }, roleLabel(u.role)))),
    h('button', { class: 'menu-item', role: 'menuitem', onclick: () => { menu.remove(); onSignOut(); } }, icon('logout', 16), 'Sign out')
  );
  document.body.append(menu);
  setTimeout(() => document.addEventListener('mousedown', function off(e) {
    if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('mousedown', off); }
  }), 0);
}
