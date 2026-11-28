// Dashboard: KPIs, project targets per centre, getting-started checklist, build roadmap.
import { h, clear, fmtNum, fmtMoney, fmtDate, pill, spinner } from '../ui.js?v=0.12.0';
import { icon } from '../icons.js?v=0.12.0';
import { api, DEMO } from '../api.js?v=0.12.0';
import { state, can, me, setting } from '../state.js?v=0.12.0';
import { parseTargets } from './projects.js?v=0.12.0';

export const MODULE = 'dashboard';

export function mount(view) {
  const u = me();
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const kpis = h('div', { class: 'kpis' });
  const left = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } });
  const right = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } });
  view.append(
    h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, `${greet}, ${u.name.split(' ')[0]}`),
      h('div', { class: 'page-sub' }, `${setting('org_name', 'The Beginners')} · ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`)),
    kpis,
    h('div', { class: 'dash-grid' }, left, right)
  );
  left.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  load();

  async function load() {
    const [projects, users, centreRows, batches] = await Promise.all([
      can('projects') ? api.list('projects').catch(() => []) : [],
      can('users') ? api.list('users').catch(() => []) : [],
      me().role === 'super_admin' ? api.list('centres').catch(() => []) : [],
      can('batches') ? api.list('batches').catch(() => []) : []
    ]);
    const centres = state.meta.centres;
    const live = projects.filter((p) => ['Approved', 'Running'].includes(p.status));
    const tiles = [
      can('projects') && { label: 'Active projects', value: live.length, color: '#a8281f', ic: 'projects', href: '#/projects' },
      can('centres') && { label: 'Centres', value: centres.filter((c) => c.active !== false).length, color: '#39a8ef', ic: 'centres', href: '#/centres' },
      { label: 'Target batches', value: fmtNum(live.reduce((a, p) => a + Number(p.target_batches || 0), 0)), color: '#2fc6f6', ic: 'batches' },
      { label: 'Target students', value: fmtNum(live.reduce((a, p) => a + Number(p.target_students || 0), 0)), color: '#47c2a0', ic: 'students' },
      can('users') && { label: 'Active users', value: users.filter((x) => x.active === true || x.active === 'TRUE').length, color: '#8e52ec', ic: 'users', href: '#/users' }
    ].filter(Boolean);
    clear(kpis);
    for (const t of tiles) {
      const tile = h(t.href ? 'a' : 'div', { class: 'card kpi', href: t.href, style: { textDecoration: 'none', color: 'inherit' } },
        h('span', { class: 'kpi-ic', style: { background: t.color } }, icon(t.ic, 22)),
        h('div', null, h('div', { class: 'kpi-val' }, t.value), h('div', { class: 'kpi-label' }, t.label)));
      kpis.append(tile);
    }

    clear(left);
    if (!live.length) left.append(h('div', { class: 'card card-pad' }, h('div', { class: 'card-title' }, 'Projects'), h('div', { class: 'muted' }, 'No approved or running project yet.')));
    for (const p of live) left.append(projectCard(p, centres, batches.filter((b) => b.project_id === p.id && b.status !== 'Cancelled')));
    clear(right);
    const work = myWork(state.meta.counts);
    if (work) right.append(work);
    if (can('attendance')) {
      const today = await api.sessionsDay().catch(() => null);
      if (today) right.append(todayCard(today));
    }
    if (u.role === 'super_admin') right.append(checklist(projects, users, centreRows));
    right.append(roadmap());
  }
}

function projectCard(p, centres, batches) {
  const per = (cid) => {
    const mine = batches.filter((b) => b.centre_id === cid);
    return { created: mine.length, running: mine.filter((b) => b.status === 'Running').length, done: mine.filter((b) => ['Completed', 'Closed'].includes(b.status)).length };
  };
  const byId = Object.fromEntries(centres.map((c) => [c.id, c]));
  // Only centres this user can see (Viewers / centre managers are limited to theirs).
  const targets = parseTargets(p.centre_targets).filter((t) => byId[t.centre_id]);
  return h('div', { class: 'card card-pad' },
    h('div', { class: 'card-title' }, icon('projects', 16), 'Project progress'),
    h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '4px' } },
      h('a', { href: '#/projects/' + encodeURIComponent(p.id), style: { fontSize: '17px', fontWeight: 600, color: 'var(--text)', textDecoration: 'none' } }, p.name),
      pill(p.status, 'blue')),
    h('div', { class: 'muted', style: { fontSize: '13px', marginBottom: '14px' } },
      [p.ref_no && 'Ref. ' + p.ref_no, [fmtDate(p.start_date), fmtDate(p.end_date)].filter(Boolean).join(' – '),
        p.sanctioned_amount ? 'Sanctioned ' + fmtMoney(p.sanctioned_amount) : 'Sanctioned amount not set'].filter(Boolean).join(' · ')),
    h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, h('th', null, 'Centre'), h('th', null, 'Batches created'), h('th', null, 'Running'), h('th', null, 'Completed / target'), h('th', { style: { width: '28%' } }, 'Progress'))),
      h('tbody', null, targets.map((t) => {
        const c = byId[t.centre_id];
        const n = per(t.centre_id);
        const pct = t.batches ? Math.min(100, Math.round((n.done / t.batches) * 100)) : 0;
        return h('tr', { style: { cursor: 'default' } },
          h('td', null, c ? h('span', null, h('b', null, c.code), ' ', h('span', { class: 'muted' }, c.district || '')) : t.centre_id),
          h('td', null, `${n.created} / ${t.batches}`),
          h('td', null, n.running || h('span', { class: 'muted' }, '0')),
          h('td', null, `${n.done} / ${t.batches}`),
          h('td', null, h('div', { class: 'progress', title: `${pct}% of target batches completed` }, h('span', { style: { width: pct + '%' } }))));
      })))),
    h('div', { class: 'muted', style: { fontSize: '12px', marginTop: '10px' } }, 'Progress counts batches marked Completed or Closed.'));
}

function todayCard(t) {
  return h('div', { class: 'card card-pad' },
    h('div', { class: 'card-title' }, icon('attendance', 16), 'Today’s training'),
    !t.sessions.length ? h('div', { class: 'muted' }, 'No training scheduled today.') :
      h('ul', { class: 'checklist' }, t.sessions.map((x) => {
        const done = x.marked >= x.roster_count && x.roster_count > 0 && x.report_submitted && x.photos >= t.photos_min;
        return h('li', null,
          h('span', { class: 'tick' + (done ? ' done' : '') }, done ? icon('check', 13) : null),
          h('div', null, h('a', { href: '#/attendance/' + encodeURIComponent(x.session.id), style: { color: 'var(--text)', fontWeight: 600 } }, `${x.batch.code} · Day ${x.session.day_no}`),
            h('div', { class: 'cell-sub' }, `Attendance ${x.marked ? x.present + '/' + x.roster_count : 'pending'} · Photos ${x.photos}/${t.photos_min} · Report ${x.report_submitted ? 'done' : 'pending'}`)));
      })),
    h('a', { href: '#/attendance', class: 'btn btn-light btn-sm', style: { marginTop: '10px' } }, 'Open day board'));
}

function myWork(c) {
  if (!c || !(can('tasks') || can('complaints') || can('enquiries') || can('messaging'))) return null;
  const row = (n, label, href, bad) => h('a', { href, class: 'work-row' }, h('span', { class: 'work-n' + (bad && n ? ' bad' : '') }, n), h('span', null, label));
  return h('div', { class: 'card card-pad' },
    h('div', { class: 'card-title' }, icon('tasks', 16), 'My work'),
    h('div', { class: 'work-grid' },
      can('tasks') ? row(c.tasks_overdue, 'My tasks overdue', '#/tasks/deadlines', true) : null,
      can('tasks') ? row(c.tasks_today, 'My tasks due today', '#/tasks/deadlines') : null,
      can('enquiries') ? row(c.followups_due, 'Enquiry follow-ups due', '#/enquiries/followups', true) : null,
      can('complaints') ? row(c.complaints_open, 'Open complaints', '#/complaints/list') : null,
      can('complaints') ? row(c.complaints_overdue, 'Complaints past SLA', '#/complaints/list', true) : null,
      can('messaging') ? row(c.inbox_unread || 0, 'Unread staff announcements', '#/messaging/inbox', true) : null));
}

function checklist(projects, users, centreRows) {
  const s = state.meta.settings;
  const activeCentres = centreRows.filter((c) => c.active === true || c.active === 'TRUE');
  const withContact = activeCentres.filter((c) => c.contact_person && c.contact_phone).length;
  const items = [
    { done: !DEMO, text: 'Connect the Google back end (Sheet, Drive, sign-in)', hint: 'docs/SETUP.md' },
    { done: !!(s.org_phone && s.org_email && s.signatory_name), text: 'Fill in organisation details & signatory', href: '#/settings/org' },
    { done: projects.some((p) => Number(p.sanctioned_amount) > 0), text: 'Enter the sanctioned amount for the project', href: projects[0] ? '#/projects/' + projects[0].id : '#/projects' },
    { done: activeCentres.length > 0 && withContact === activeCentres.length, text: `Add contact details for each centre (${withContact} of ${activeCentres.length} done)`, href: '#/centres' },
    { done: users.length > 1, text: 'Add your staff accounts', href: '#/users' }
  ];
  return h('div', { class: 'card card-pad' },
    h('div', { class: 'card-title' }, icon('check', 16), 'Getting started'),
    h('ul', { class: 'checklist' }, items.map((i) => h('li', null,
      h('span', { class: 'tick' + (i.done ? ' done' : '') }, i.done ? icon('check', 13) : null),
      h('div', null, i.href ? h('a', { href: i.href, style: { color: 'var(--text)' } }, i.text) : i.text,
        i.hint ? h('div', { class: 'cell-sub' }, i.hint) : null)))));
}

function roadmap() {
  const phases = [
    { n: 0, title: 'Foundation', text: 'Sign-in, roles, users, centres, projects, settings, audit log.' },
    { n: 1, title: 'Run batches', text: 'Live: students, batches, attendance, photos, daily reports, kits, Final Report, finance, enquiries, tasks, complaints.' },
    { n: 2, title: 'Outcomes & communication', text: 'Live: assessments & certificates, messages & staff inbox, automatic alerts, feedback, placements. Next: calendar & appointment booking.' },
    { n: 3, title: 'Money & self-service', text: 'Fees, stipends, expenses, student portal, offline mode.' }
  ];
  return h('div', { class: 'card card-pad' },
    h('div', { class: 'card-title' }, icon('sparkle', 16), 'Build roadmap'),
    h('div', { class: 'roadmap' }, phases.map((p) => h('div', { class: 'phase' + (p.n <= 1 ? ' now' : '') },
      h('div', { class: 'phase-title' }, `Phase ${p.n} · ${p.title}`, p.n <= 1 ? h('span', { class: 'pill pill-green', style: { marginLeft: '8px' } }, 'Live') : p.n === 2 ? h('span', { class: 'pill pill-blue', style: { marginLeft: '8px' } }, 'In progress') : null),
      h('div', { class: 'phase-text' }, p.text)))));
}
