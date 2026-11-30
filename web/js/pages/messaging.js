// Messages: compose (WhatsApp click-to-send or email) to a batch, guardians, enquiries or staff;
// history; templates with {placeholders}; staff inbox (announcements).
import { h, clear, pill, fmtDate, fmtDateTime, toast, confirmDialog, formDialog, spinner, emptyState, isTrue } from '../ui.js?v=0.20.2';
import { icon } from '../icons.js?v=0.20.2';
import { api } from '../api.js?v=0.20.2';
import { state, can, me, centreOptions, roleLabel, centreCode } from '../state.js?v=0.20.2';
import { setTopTabs, refreshBadges } from '../shell.js?v=0.20.2';

export const MODULE = 'messaging';
const PLACEHOLDERS = ['first_name', 'name', 'course', 'batch_code', 'venue', 'start_date', 'end_date', 'start_time', 'end_time', 'next_class_date',
  'result', 'grade', 'score', 'cert_no', 'verify_url', 'guardian_name', 'org_name', 'org_phone', 'today'];
const STATUS = { prepared: ['Not opened', 'grey'], opened: ['Opened', 'blue'], sent: ['Sent', 'green'], failed: ['Failed', 'red'] };
const waLink = (m) => `https://wa.me/${m.to_address}?text=${encodeURIComponent(m.body)}`;

export function mount(view, args) {
  let mode = 'compose';
  const body = h('div');
  view.append(h('div', { class: 'page-head' }, h('h1', { class: 'page-title' }, 'Messages')), body);

  function route(a) {
    mode = ['compose', 'history', 'templates', 'inbox'].includes(a[0]) ? a[0] : (can(MODULE, 'create') ? 'compose' : 'inbox');
    const tabs = [can(MODULE, 'create') && ['compose', 'Compose'], ['history', 'History'], ['templates', 'Templates'], ['inbox', 'Staff inbox']].filter(Boolean);
    setTopTabs(tabs.map(([k, l]) => ({ label: l, href: '#/messaging/' + k, active: k === mode })));
    clear(body);
    if (mode === 'compose') compose(body, a.slice(1));
    if (mode === 'history') history(body);
    if (mode === 'templates') templates(body);
    if (mode === 'inbox') inbox(body);
  }
  route(args);
  return { update: route };
}

/* ====================================================================== */
/* Compose                                                                */
/* ====================================================================== */
async function compose(body, pre) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let batches = [], tpls = [];
  try {
    [batches, tpls] = await Promise.all([can('batches') ? api.list('batches') : [], api.list('templates')]);
  } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  batches = batches.filter((b) => b.status !== 'Cancelled').sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));
  tpls = tpls.filter((t) => isTrue(t.active) || t.active === true);
  const isBoss = ['super_admin', 'founder_ceo', 'centre_manager'].includes(me().role);
  let channel = 'whatsapp';
  const st = { type: pre[0] === 'students' ? 'students' : 'batch', batch_id: pre[0] === 'batch' ? pre[1] : (batches[0]?.id || ''), who: 'students', ids: pre[0] === 'students' ? pre.slice(1) : [], stage: '', centre_id: '', role: '' };

  const sel = (opts, value, on) => { const s = h('select', { class: 'input', onchange: (e) => on(e.target.value) }, opts.map(([v, l]) => h('option', { value: v }, l))); s.value = value; return s; };
  const audBox = h('div', { class: 'form-grid' });
  function drawAudience() {
    clear(audBox);
    const types = [['batch', 'A batch'], can('enquiries') && ['enquiries', 'Enquiries'], isBoss && ['staff', 'Staff'], st.ids.length && ['students', `Chosen students (${st.ids.length})`]].filter(Boolean);
    audBox.append(h('div', { class: 'field' }, h('label', null, 'Send to'), sel(types, st.type, (v) => { st.type = v; drawAudience(); })));
    if (st.type === 'batch') {
      audBox.append(
        h('div', { class: 'field' }, h('label', null, 'Batch'), sel([['', 'Choose…'], ...batches.map((b) => [b.id, `${b.code} · ${fmtDate(b.start_date)} · ${b.status}`])], st.batch_id, (v) => { st.batch_id = v; })),
        h('div', { class: 'field' }, h('label', null, 'Who'), sel([['students', 'Students'], ['guardians', 'Guardians / parents'], ['both', 'Students and guardians']], st.who, (v) => { st.who = v; })));
    } else if (st.type === 'enquiries') {
      audBox.append(
        h('div', { class: 'field' }, h('label', null, 'Stage'), sel([['', 'All open enquiries'], ...(state.meta.enquiry_stages || []).map((s) => [s.value, s.value])], st.stage, (v) => { st.stage = v; })),
        h('div', { class: 'field' }, h('label', null, 'Preferred centre'), sel([['', 'Any'], ...centreOptions().map((o) => [o.value, o.label])], st.centre_id, (v) => { st.centre_id = v; })));
    } else if (st.type === 'staff') {
      audBox.append(h('div', { class: 'field' }, h('label', null, 'Role'), sel([['', 'All staff'], ...state.meta.roles.map((r) => [r.key, r.label])], st.role, (v) => { st.role = v; })),
        h('div', { class: 'field' }, h('label', null, 'Centre'), sel([['', 'Any'], ...centreOptions().map((o) => [o.value, o.label])], st.centre_id, (v) => { st.centre_id = v; })));
    } else if (st.type === 'students') {
      audBox.append(h('div', { class: 'field' }, h('label', null, 'Who'), sel([['students', 'Students'], ['guardians', 'Guardians / parents'], ['both', 'Both']], st.who, (v) => { st.who = v; })));
    }
  }
  const audience = () => st.type === 'batch' ? { type: 'batch', batch_id: st.batch_id, who: st.who }
    : st.type === 'enquiries' ? { type: 'enquiries', stage: st.stage, centre_id: st.centre_id }
      : st.type === 'staff' ? { type: 'staff', role: st.role, centre_id: st.centre_id } : { type: 'students', ids: st.ids, who: st.who };

  const subject = h('input', { class: 'input', placeholder: 'Subject' });
  const text = h('textarea', { class: 'input', style: { height: '150px', padding: '10px 12px' }, placeholder: 'Write the message. Use {first_name}, {course}, {start_date}… to personalise it.' });
  const subjectField = h('div', { class: 'field full', style: { display: 'none' } }, h('label', null, 'Subject'), subject);
  const tplSel = h('select', { class: 'input', onchange: () => {
    const t = tpls.find((x) => x.id === tplSel.value);
    if (t) { text.value = t.body; subject.value = t.subject || ''; }
  } });
  function drawTemplates() {
    clear(tplSel).append(h('option', { value: '' }, 'No template (write your own)'),
      ...tpls.filter((t) => t.channel === 'Any' || t.channel.toLowerCase() === channel).map((t) => h('option', { value: t.id }, t.name)));
  }
  const insert = (k) => { const s = text.selectionStart ?? text.value.length; text.value = text.value.slice(0, s) + `{${k}}` + text.value.slice(text.selectionEnd ?? s); text.focus(); text.selectionStart = text.selectionEnd = s + k.length + 2; };
  const chBtns = h('div', { class: 'seg' });
  function drawChannel() {
    clear(chBtns).append(...[['whatsapp', 'WhatsApp'], ['email', 'Email']].map(([k, l]) => h('button', { class: 'btn ' + (channel === k ? 'btn-blue' : 'btn-light'), onclick: () => { channel = k; drawChannel(); drawTemplates(); } }, l)));
    subjectField.style.display = channel === 'email' ? '' : 'none';
  }
  const out = h('div');
  const previewBtn = h('button', { class: 'btn btn-blue', onclick: () => run(false) }, 'Preview');
  async function run(send) {
    const payload = { channel, template_id: tplSel.value || '', body: text.value, subject: subject.value, audience: audience() };
    if (!payload.body.trim()) { toast('Write the message first.', 'error'); return; }
    if (st.type === 'batch' && !st.batch_id) { toast('Choose a batch.', 'error'); return; }
    previewBtn.disabled = true;
    try {
      if (!send) showPreview(await api.msgPreview(payload), payload);
      else showSent(await api.msgSend(payload));
    } catch (e) { toast(e.message, 'error'); } finally { previewBtn.disabled = false; }
  }
  function showPreview(r, payload) {
    clear(out);
    const missing = [...new Set(r.items.flatMap((i) => i.missing))];
    out.append(h('div', { class: 'card card-pad', style: { marginTop: '14px' } },
      h('div', { class: 'card-title' }, `${r.items.length} recipient(s)`),
      r.skipped.length ? h('div', { class: 'form-note form-warn' }, `${r.skipped.length} skipped: ` + r.skipped.slice(0, 8).map((s) => `${s.name} (${s.reason})`).join('; ') + (r.skipped.length > 8 ? '…' : '')) : null,
      missing.length ? h('div', { class: 'form-note form-warn' }, `Some values are not available for some people and stay as written: ${missing.map((m) => `{${m}}`).join(', ')}. Edit the message or remove them.`) : null,
      r.email_quota !== null && r.email_quota !== undefined ? h('div', { class: 'muted', style: { marginBottom: '8px' } }, `Google allows ${r.email_quota} more email(s) today from this account.`) : null,
      ...r.items.slice(0, 3).map((i) => h('div', { class: 'tl-item' }, h('div', { class: 'tl-head' }, h('b', null, i.name), h('span', { class: 'muted' }, i.to_type === 'guardian' ? 'guardian · ' + i.address : i.address)),
        i.subject && channel === 'email' ? h('div', null, h('b', null, i.subject)) : null, h('div', { class: 'tl-text' }, i.body))),
      r.items.length > 3 ? h('div', { class: 'muted' }, `…and ${r.items.length - 3} more.`) : null,
      r.items.length ? h('div', { style: { marginTop: '12px', display: 'flex', gap: '8px' } },
        h('button', { class: 'btn btn-green', onclick: async () => {
          if (channel === 'email' && !(await confirmDialog({ title: `Send ${r.items.length} email(s) now?`, text: `They go from your organisation's Google account${state.meta.settings.org_email ? '; replies go to ' + state.meta.settings.org_email : ''}.`, okLabel: 'Send' }))) return;
          run(true);
        } }, channel === 'email' ? `Send ${r.items.length} email(s)` : `Prepare ${r.items.length} WhatsApp message(s)`)) : null));
  }
  function showSent(r) {
    clear(out);
    if (r.channel === 'email') {
      const sent = r.items.filter((m) => m.status === 'sent').length;
      toast(`${sent} email(s) sent`, sent === r.items.length ? 'success' : 'error');
      out.append(h('div', { class: 'card card-pad', style: { marginTop: '14px' } }, h('div', { class: 'card-title' }, `${sent} of ${r.items.length} sent`),
        sentTable(r.items)));
      return;
    }
    out.append(waRunner(r.items));
  }
  drawChannel(); drawTemplates(); drawAudience();
  clear(body).append(h('div', { class: 'card card-pad' },
    h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '12px' } }, chBtns,
      h('span', { class: 'muted' }, 'WhatsApp opens each message ready to send from your own WhatsApp; email is sent from the organisation’s Google account.')),
    audBox,
    h('div', { class: 'form-grid', style: { marginTop: '6px' } },
      h('div', { class: 'field full' }, h('label', null, 'Template'), tplSel), subjectField,
      h('div', { class: 'field full' }, h('label', null, 'Message'), text,
        h('div', { class: 'chips', style: { marginTop: '6px' } }, PLACEHOLDERS.map((k) => h('button', { class: 'chip chip-light', type: 'button', onclick: () => insert(k) }, `{${k}}`))))),
    h('div', { style: { marginTop: '12px' } }, previewBtn)), out);
}

/** One click per message (browsers allow one new tab per click). */
function waRunner(items) {
  const box = h('div', { class: 'card card-pad', style: { marginTop: '14px' } });
  function draw() {
    clear(box);
    const done = items.filter((m) => m.status !== 'prepared').length;
    const next = items.find((m) => m.status === 'prepared');
    box.append(h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px' } },
      h('div', { class: 'card-title', style: { margin: 0 } }, `WhatsApp: ${done} of ${items.length} opened`),
      h('span', { style: { flex: 1 } }),
      next ? h('a', { class: 'btn btn-green', href: waLink(next), target: '_blank', rel: 'noopener', onclick: () => open(next) }, `Open next: ${next.to_name}`) : pill('All opened', 'green')),
      h('div', { class: 'muted', style: { marginBottom: '8px' } }, 'Each click opens WhatsApp with the message filled in; press Send there. You can continue later from History.'),
      sentTable(items, open));
  }
  async function open(m) {
    try { Object.assign(m, await api.msgMark(m.id, 'opened')); } catch (e) { toast(e.message, 'error'); }
    draw();
  }
  draw();
  return box;
}

function sentTable(items, onOpen) {
  return h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
    h('thead', null, h('tr', null, ['To', 'Number / email', 'Status', ''].map((t) => h('th', null, t)))),
    h('tbody', null, items.map((m) => h('tr', null,
      h('td', null, h('b', null, m.to_name), m.to_type === 'guardian' ? h('div', { class: 'cell-sub' }, 'Guardian') : null),
      h('td', { class: 'muted' }, m.to_address),
      h('td', null, pill(...(STATUS[m.status] || [m.status, 'grey'])), m.error ? h('div', { class: 'cell-sub' }, m.error) : null),
      h('td', null, m.channel === 'whatsapp' && onOpen ? h('a', { class: 'btn btn-text btn-sm', href: waLink(m), target: '_blank', rel: 'noopener', onclick: () => onOpen(m) }, m.status === 'prepared' ? 'Open' : 'Open again') : null))))));
}

/* ====================================================================== */
/* History                                                                */
/* ====================================================================== */
async function history(body) {
  let rows = null, q = '', ch = '';
  const box = h('div');
  const search = h('input', { type: 'search', placeholder: 'Search name, number, text', oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } });
  body.append(h('div', { style: { display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' } },
    h('label', { class: 'search' }, icon('search', 16), search),
    h('div', { class: 'chips' }, [['', 'All'], ['whatsapp', 'WhatsApp'], ['email', 'Email']].map(([k, l]) => h('button', { class: 'chip' + (ch === k ? ' active' : ''), onclick: (e) => { ch = k; e.target.parentNode.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === e.target)); draw(); } }, l)))), box);
  box.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  try { rows = await api.msgLog({ limit: 1000 }); } catch (e) { clear(box).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  function draw() {
    const list = rows.filter((m) => (!ch || m.channel === ch) && (!q || [m.to_name, m.to_address, m.subject, m.body].join(' ').toLowerCase().includes(q)));
    clear(box).append(h('div', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['When', 'Channel', 'To', 'Message', 'Status', 'By', ''].map((t) => h('th', null, t)))),
      h('tbody', null, list.slice(0, 500).map((m) => h('tr', null,
        h('td', { class: 'muted', style: { whiteSpace: 'nowrap' } }, fmtDateTime(m.created_at)),
        h('td', null, m.channel === 'email' ? 'Email' : 'WhatsApp'),
        h('td', null, h('b', null, m.to_name), h('div', { class: 'cell-sub' }, (m.to_type === 'guardian' ? 'Guardian · ' : m.to_type === 'enquiry' ? 'Enquiry · ' : m.to_type === 'user' ? 'Staff · ' : '') + m.to_address)),
        h('td', { style: { maxWidth: '380px' } }, m.subject && m.channel === 'email' ? h('b', null, m.subject + ' — ') : null, h('span', { class: 'muted' }, String(m.body).slice(0, 140) + (String(m.body).length > 140 ? '…' : ''))),
        h('td', null, pill(...(STATUS[m.status] || [m.status, 'grey']))),
        h('td', { class: 'muted' }, m.created_by),
        h('td', null, m.channel === 'whatsapp' && can(MODULE, 'create') ? h('a', { class: 'btn btn-text btn-sm', href: waLink(m), target: '_blank', rel: 'noopener', onclick: async () => {
          try { Object.assign(m, await api.msgMark(m.id, 'opened')); draw(); } catch (e) { toast(e.message, 'error'); }
        } }, m.status === 'prepared' ? 'Open' : 'Open again') : null)))))) : emptyState(rows.length ? 'Nothing matches' : 'No messages yet', 'Messages you send appear here and on each person’s timeline.')));
  }
  draw();
}

/* ====================================================================== */
/* Templates                                                              */
/* ====================================================================== */
async function templates(body) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let rows;
  try { rows = await api.list('templates'); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  async function edit(t) {
    const v = await formDialog({
      title: t ? `Edit “${t.name}”` : 'New template', okLabel: 'Save',
      text: 'Placeholders: ' + PLACEHOLDERS.map((k) => `{${k}}`).join(' '),
      fields: [
        { key: 'name', label: 'Name', required: true, value: t?.name || '' },
        { key: 'purpose', label: 'Purpose', value: t?.purpose || '' },
        { key: 'channel', label: 'Use for', type: 'select', options: [{ value: 'Any', label: 'WhatsApp and email' }, { value: 'WhatsApp', label: 'WhatsApp only' }, { value: 'Email', label: 'Email only' }], value: t?.channel || 'Any' },
        { key: 'subject', label: 'Email subject', value: t?.subject || '' },
        { key: 'body', label: 'Message', type: 'textarea', required: true, value: t?.body || '' }
      ]
    });
    if (!v) return;
    try { await api.save('templates', t ? { ...v, id: t.id } : v); toast('Saved', 'success'); clear(body); templates(body); } catch (e) { toast(e.message, 'error'); }
  }
  const editable = can(MODULE, 'edit') || me().role === 'super_admin';
  clear(body).append(
    h('div', { style: { display: 'flex', marginBottom: '12px' } }, h('span', { style: { flex: 1 } }), can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => edit(null) }, icon('plus', 16), 'New template') : null),
    h('div', { class: 'card' }, h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ['Name', 'Use for', 'Message', 'Status', ''].map((t) => h('th', null, t)))),
      h('tbody', null, rows.map((t) => h('tr', null,
        h('td', null, h('b', null, t.name), h('div', { class: 'cell-sub' }, t.purpose || '')),
        h('td', null, t.channel === 'Any' ? 'WhatsApp & email' : t.channel),
        h('td', { class: 'muted', style: { maxWidth: '460px' } }, String(t.body).slice(0, 160) + (String(t.body).length > 160 ? '…' : '')),
        h('td', null, isTrue(t.active) || t.active === true ? pill('Active', 'green') : pill('Off', 'grey')),
        h('td', { style: { whiteSpace: 'nowrap' } }, editable ? [
          h('button', { class: 'btn btn-text btn-sm', onclick: () => edit(t) }, 'Edit'),
          h('button', { class: 'btn btn-text btn-sm', onclick: async () => {
            try { await api.setActive('templates', t.id, !(isTrue(t.active) || t.active === true)); clear(body); templates(body); } catch (e) { toast(e.message, 'error'); }
          } }, isTrue(t.active) || t.active === true ? 'Turn off' : 'Turn on')] : null))))))));
}

/* ====================================================================== */
/* Staff inbox                                                            */
/* ====================================================================== */
async function inbox(body) {
  body.append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
  let rows;
  try { rows = await api.annList(); } catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); return; }
  const canPost = ['super_admin', 'founder_ceo', 'centre_manager'].includes(me().role) && can(MODULE, 'create');
  async function post() {
    const isAdmin = me().role === 'super_admin';
    const v = await formDialog({
      title: 'New announcement', okLabel: 'Post',
      text: isAdmin ? 'Everyone you choose sees it in their Staff inbox with an unread counter.' : 'Centre Managers post to staff of their own centre.',
      fields: [
        { key: 'title', label: 'Title', required: true },
        { key: 'body', label: 'Message', type: 'textarea', required: true },
        { key: 'audience', label: 'Who sees it', type: 'select', required: true, value: isAdmin ? 'all' : 'centre',
          options: [isAdmin && { value: 'all', label: 'All staff' }, isAdmin && { value: 'role', label: 'One role' }, { value: 'centre', label: 'One centre' }].filter(Boolean) },
        { key: 'audience_value', label: 'Role or centre', type: 'select', help: 'Needed for “One role” or “One centre”.',
          options: [...(isAdmin ? state.meta.roles.map((r) => ({ value: r.key, label: 'Role: ' + r.label })) : []), ...centreOptions().map((c) => ({ value: c.value, label: 'Centre: ' + c.label }))] },
        { key: 'expires_on', label: 'Hide after (optional)', type: 'date' },
        { key: 'pinned', label: 'Pin to top', type: 'select', options: [{ value: '', label: 'No' }, { value: 'true', label: 'Yes' }] }
      ]
    });
    if (!v) return;
    try {
      await api.save('announcements', { ...v, audience_value: v.audience === 'all' ? '' : v.audience_value, pinned: v.pinned === 'true' });
      toast('Posted', 'success'); clear(body); inbox(body);
    } catch (e) { toast(e.message, 'error'); }
  }
  const audienceText = (a) => a.audience === 'all' ? 'All staff' : a.audience === 'role' ? roleLabel(a.audience_value) : 'Centre ' + centreCode(a.audience_value);
  clear(body).append(
    h('div', { style: { display: 'flex', marginBottom: '12px' } }, h('span', { style: { flex: 1 } }), canPost ? h('button', { class: 'btn btn-green', onclick: post }, icon('plus', 16), 'New announcement') : null),
    rows.length ? h('div', null, rows.map((a) => {
      const unread = !a.read_at && !a.can_edit;
      const card = h('div', { class: 'card card-pad ann' + (unread ? ' unread' : ''), style: { marginBottom: '10px', cursor: unread ? 'pointer' : 'default' }, onclick: async () => {
        if (!unread) return;
        try { await api.annRead(a.id); a.read_at = 'now'; card.classList.remove('unread'); card.style.cursor = 'default'; refreshBadges(true); } catch (e) { toast(e.message, 'error'); }
      } },
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        isTrue(a.pinned) || a.pinned === true ? pill('Pinned', 'orange') : null, unread ? pill('New', 'red') : null,
        h('b', { style: { fontSize: '15px' } }, a.title), h('span', { style: { flex: 1 } }),
        h('span', { class: 'muted' }, `${a.author} · ${fmtDateTime(a.created_at)}${a.can_edit ? ' · ' + audienceText(a) : ''}${a.expires_on ? ' · until ' + fmtDate(a.expires_on) : ''}`),
        a.can_edit && can(MODULE, 'delete') ? h('button', { class: 'btn btn-text btn-sm', onclick: async (e) => {
          e.stopPropagation();
          if (!(await confirmDialog({ title: 'Delete this announcement?', danger: true, okLabel: 'Delete' }))) return;
          try { await api.remove('announcements', a.id); clear(body); inbox(body); } catch (err) { toast(err.message, 'error'); }
        } }, 'Delete') : null),
      h('div', { class: 'tl-text', style: { marginTop: '6px' } }, a.body));
      return card;
    })) : h('div', { class: 'card' }, emptyState('No announcements', canPost ? 'Post notices for staff here: holidays, meetings, new rules.' : 'Notices from the office will appear here.')));
}
