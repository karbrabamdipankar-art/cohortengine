// Enquiries: lead pipeline (Kanban by stage), list, follow-up board; calls/notes; convert to student.
import { h, clear, pill, fmtDate, toast, confirmDialog, formDialog, spinner, emptyState } from '../ui.js?v=0.11.0';
import { icon } from '../icons.js?v=0.11.0';
import { api } from '../api.js?v=0.11.0';
import { state, can, me, listOptions, centreCode, centreOptions, projectOptions, courseOptions } from '../state.js?v=0.11.0';
import { setTopTabs, refreshBadges } from '../shell.js?v=0.11.0';
import { recordPanel, kanban, dueBucket, DUE_COLUMNS, istToday, userDirectory } from '../workspace.js?v=0.11.0';

export const MODULE = 'enquiries';
const STAGE_COLORS = ['#39a8ef', '#2fc6f6', '#55d0e0', '#47e4c2', '#7fc400', '#29ad49', '#ff5752', '#f4433e', '#a8adb4'];

export function mount(view, args) {
  let mode = 'kanban';
  let rows = null;
  let query = '';
  let users = [];
  const stages = state.meta.enquiry_stages || [];
  const finalVals = stages.filter((s) => s.final).map((s) => s.value);
  const body = h('div');
  const search = h('input', { type: 'search', placeholder: 'Search name, phone, source', oninput: (e) => { query = e.target.value.toLowerCase(); draw(); } });
  view.append(h('div', { class: 'page-head' },
    h('h1', { class: 'page-title' }, 'Enquiries'),
    can(MODULE, 'create') ? h('button', { class: 'btn btn-green', onclick: () => open(null) }, icon('plus', 16), 'New enquiry') : null,
    h('label', { class: 'search' }, icon('search', 16), search)), body);

  function route(a) {
    const m = ['kanban', 'list', 'followups'].includes(a[0]) ? a[0] : 'kanban';
    mode = m;
    setTopTabs([['kanban', 'Pipeline'], ['list', 'List'], ['followups', 'Follow-ups']].map(([k, l]) => ({ label: l, href: '#/enquiries/' + k, active: k === mode })));
    if (rows) draw(); else load();
    if (a[1]) openById(a[1]);
  }

  async function load() {
    clear(body).append(h('div', { class: 'card card-pad' }, spinner(), ' Loading…'));
    try { [rows, users] = await Promise.all([api.list('enquiries'), userDirectory()]); draw(); }
    catch (e) { clear(body).append(h('div', { class: 'card' }, emptyState('Could not load', e.message))); }
  }
  const userName = (id) => users.find((u) => u.id === id)?.name || '';
  const visible = () => rows.filter((r) => !query || [r.name, r.phone, r.source, r.ee_reg_no, r.district].join(' ').toLowerCase().includes(query));

  function card(r) {
    const today = istToday();
    const over = r.next_followup_date && r.next_followup_date < today && !finalVals.includes(r.stage);
    return h('div', { class: 'kb-card', onclick: () => open(r) },
      h('div', { class: 't' }, r.name), h('div', { class: 's' }, `${r.phone}${r.source ? ' · ' + r.source : ''}`),
      r.next_followup_date && !finalVals.includes(r.stage) ? h('div', { class: over ? 'due-over' : 's' }, `Follow up ${fmtDate(r.next_followup_date)}`) : null,
      h('div', { class: 's' }, [centreCode(r.centre_pref_id), userName(r.counsellor_user_id)].filter(Boolean).join(' · ')));
  }

  function draw() {
    clear(body);
    if (!rows) return;
    const list = visible();
    if (mode === 'kanban') {
      const open = stages.filter((s) => !s.final);
      const closed = stages.filter((s) => s.final);
      body.append(kanban({
        columns: open.map((s, i) => ({ key: s.value, label: s.value, color: STAGE_COLORS[i % STAGE_COLORS.length] }))
          .concat(closed.map((s) => ({ key: s.value, label: s.value, color: s.success ? '#29ad49' : '#a8adb4' }))),
        items: list, colOf: (r) => r.stage, card,
        canMove: () => can(MODULE, 'edit'),
        onMove: (r, to) => moveStage(r, to)
      }), h('div', { class: 'muted', style: { color: 'rgba(255,255,255,.75)', fontSize: '12px' } }, 'Drag a card to change its stage. Moving to “Converted” creates the student.'));
    } else if (mode === 'followups') {
      const today = istToday();
      const active = list.filter((r) => !finalVals.includes(r.stage));
      body.append(kanban({ columns: DUE_COLUMNS, items: active, colOf: (r) => dueBucket(r.next_followup_date, today), card, canMove: () => false, onMove: () => {} }));
    } else {
      body.append(h('div', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, ['Name', 'Phone', 'Source', 'Centre', 'Stage', 'Next follow-up', 'Counsellor'].map((t) => h('th', null, t)))),
        h('tbody', null, list.map((r) => h('tr', { onclick: () => open(r) }, h('td', null, h('b', null, r.name)), h('td', null, r.phone), h('td', { class: 'muted' }, r.source),
          h('td', null, centreCode(r.centre_pref_id)), h('td', null, pill(r.stage, r.stage === 'Converted' ? 'green' : finalVals.includes(r.stage) ? 'grey' : 'blue')),
          h('td', null, r.next_followup_date ? fmtDate(r.next_followup_date) : ''), h('td', { class: 'muted' }, userName(r.counsellor_user_id)))))))
        : emptyState(rows.length ? 'Nothing matches' : 'No enquiries yet', 'Add walk-ins, calls and referrals here; switch on the public enquiry form in Settings to receive website enquiries.')));
    }
  }

  async function moveStage(r, to) {
    const st = stages.find((s) => s.value === to);
    if (st?.success) { convert(r); return; }
    let lost_reason = r.lost_reason;
    if (st?.final && !st.success) {
      const v = await formDialog({ title: `${to}: ${r.name}`, okLabel: 'Save', fields: [{ key: 'reason', label: 'Reason', required: true }] });
      if (!v) return;
      lost_reason = v.reason;
    }
    try { await api.save('enquiries', { id: r.id, stage: to, lost_reason }); toast(`Moved to ${to}`, 'success'); rows = await api.list('enquiries'); draw(); refreshBadges(true); }
    catch (e) { toast(e.message, 'error'); }
  }

  async function convert(r) {
    if (r.converted_student_id) { toast('Already a student: ' + r.converted_student_id, 'info'); return; }
    const v = await formDialog({
      title: `Convert ${r.name} to a student`, okLabel: 'Create student',
      text: 'Creates a registered student with these details. You can then add them to a batch.',
      fields: [
        { key: 'project_id', label: 'Project', type: 'select', options: projectOptions(), value: r.project_id || state.meta.projects[0]?.id || '' },
        { key: 'centre_id', label: 'Centre', type: 'select', required: true, options: centreOptions(), value: r.centre_pref_id || '' }
      ]
    });
    if (!v) return;
    try {
      const res = await api.enquiryConvert({ id: r.id, ...v });
      toast(`Student ${res.student.id} created`, 'success');
      rows = await api.list('enquiries'); draw(); refreshBadges(true);
    } catch (e) { toast(e.message, 'error'); }
  }

  function openById(id) { const r = rows?.find((x) => x.id === id); if (r) open(r); }

  function open(r) {
    const isNew = !r;
    const editable = can(MODULE, isNew ? 'create' : 'edit');
    const st = stages.find((s) => s.value === r?.stage);
    let ctl;
    const actions = !isNew && editable ? [
      !r.converted_student_id ? h('button', { class: 'btn btn-green', onclick: () => { ctl.panel.close(true); convert(r); } }, 'Convert to student') : h('a', { class: 'btn btn-light', href: '#/students/' + r.converted_student_id }, 'Open student ' + r.converted_student_id),
      can(MODULE, 'delete') ? h('button', { class: 'btn btn-text', onclick: async () => {
        if (!(await confirmDialog({ title: 'Delete this enquiry?', danger: true, okLabel: 'Delete' }))) return;
        try { await api.remove('enquiries', r.id); ctl.panel.close(true); rows = await api.list('enquiries'); draw(); refreshBadges(true); } catch (e) { toast(e.message, 'error'); }
      } }, 'Delete') : null
    ].filter(Boolean) : [];
    ctl = recordPanel({
      title: isNew ? 'New enquiry' : r.name, subtitle: isNew ? '' : `${r.id} · ${r.stage}${r.converted_student_id ? ' · student ' + r.converted_student_id : ''}`,
      entity: 'enquiries', id: r?.id, editable, noteKinds: ['call', 'whatsapp', 'visit', 'note'],
      extraNoteField: { key: 'next_followup_date', label: 'Next follow-up' },
      values: r || { stage: stages[0]?.value, source: 'Walk-in', next_followup_date: istToday(), centre_pref_id: state.meta.centres.length === 1 ? state.meta.centres[0].id : '', project_id: state.meta.projects[0]?.id },
      sections: [
        { title: 'Contact', fields: [
          { key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Mobile', type: 'tel', required: true },
          { key: 'alt_phone', label: 'Alternate phone', type: 'tel' }, { key: 'email', label: 'Email', type: 'email' },
          { key: 'gender', label: 'Gender', type: 'select', options: () => listOptions('gender') }, { key: 'dob', label: 'Date of birth', type: 'date' },
          { key: 'district', label: 'District', type: 'select', options: () => listOptions('district') }, { key: 'qualification', label: 'Qualification', type: 'select', options: () => listOptions('qualification') },
          { key: 'ee_reg_no', label: 'Exchange registration no.' }, { key: 'address', label: 'Address', type: 'textarea' }] },
        { title: 'Pipeline', fields: [
          { key: 'stage', label: 'Stage', type: 'select', required: true, options: stages.filter((s) => !s.success || r?.stage === s.value).map((s) => ({ value: s.value, label: s.value })) },
          { key: 'lost_reason', label: 'Reason (if closed)', help: st?.final && !st.success ? 'Required for this stage.' : null },
          { key: 'next_followup_date', label: 'Next follow-up', type: 'date' },
          { key: 'counsellor_user_id', label: 'Counsellor', type: 'select', options: () => users.map((u) => ({ value: u.id, label: u.name })) },
          { key: 'source', label: 'Source', type: 'select', options: () => listOptions('enquiry_source') }, { key: 'referred_by', label: 'Referred by' },
          { key: 'centre_pref_id', label: 'Preferred centre', type: 'select', options: centreOptions, required: me().role !== 'super_admin' && !!me().centre_ids },
          { key: 'project_id', label: 'Project', type: 'select', options: projectOptions }, { key: 'course_interest_id', label: 'Course of interest', type: 'select', options: courseOptions },
          { key: 'notes', label: 'Notes', type: 'textarea' }] }
      ],
      actions,
      onNoteExtra: async () => { rows = await api.list('enquiries'); draw(); refreshBadges(true); },
      onSave: async (v) => {
        try { await api.save('enquiries', isNew ? v : { ...v, id: r.id }); }
        catch (e) {
          if (e.code !== 'duplicate') throw e;
          if (!(await confirmDialog({ title: 'Possible duplicate', text: e.message + ' Save anyway?', okLabel: 'Save anyway' }))) return;
          await api.save('enquiries', { ...(isNew ? v : { ...v, id: r.id }), allow_duplicate: true });
        }
        toast(isNew ? 'Enquiry added' : 'Saved', 'success');
        ctl.panel.close(true);
        rows = await api.list('enquiries'); draw(); refreshBadges(true);
      }
    });
  }

  route(args);
  return { update: route };
}
