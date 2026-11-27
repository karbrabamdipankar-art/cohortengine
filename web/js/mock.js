// DEMO MODE back end: same actions and rules as backend/*.gs, but data lives in this browser's localStorage.
// Used automatically when config.js has no API_URL. Nothing is sent anywhere.
import { ROLES, MODULES, ROLE_DEFAULTS } from './rules.js';

const KEY = 'ce_demo_db_v1';
const VERSION = '0.1.0-demo';
const COMMON = ['created_at', 'created_by', 'updated_at', 'updated_by', 'is_deleted'];

const FIELDS = {
  users: ['name', 'email', 'phone', 'designation', 'role', 'centre_ids', 'project_ids', 'can_download_reports', 'active'],
  centres: ['code', 'name', 'type', 'address', 'district', 'state', 'pincode', 'lat', 'lng', 'contact_person', 'contact_phone', 'contact_email', 'capacity', 'active'],
  projects: ['code', 'name', 'ref_no', 'ref_date', 'funder', 'funder_address', 'status', 'start_date', 'end_date', 'description', 'course_name', 'batch_size', 'target_batches', 'target_students', 'sanctioned_amount', 'centre_targets', 'notes'],
  lists: ['list_name', 'value', 'label', 'color', 'sort_order', 'is_final', 'is_success', 'active']
};
const ENTITIES = {
  users: { tab: 'Users', module: 'users', prefix: 'USR', required: ['name', 'email', 'role'], unique: ['email'], lower: ['email'], hasActive: true },
  centres: { tab: 'Centres', module: 'centres', prefix: 'CEN', required: ['code', 'name', 'district'], unique: ['code'], upper: ['code'], hasActive: true, scope: { field: 'id', userField: 'centre_ids' } },
  projects: { tab: 'Projects', module: 'projects', prefix: 'PRJ', required: ['code', 'name'], unique: ['code'], upper: ['code'], scope: { field: 'id', userField: 'project_ids' } },
  lists: { tab: 'Lists', module: 'settings', prefix: 'LST', required: ['list_name', 'value', 'label'], hasActive: true },
  audit: { tab: 'AuditLog', module: 'audit', readOnly: true }
};
const EDITABLE_SETTINGS = ['org_name', 'org_tagline', 'org_address', 'org_phone', 'org_email', 'org_website', 'org_pan', 'org_gstin', 'signatory_name', 'signatory_designation', 'attendance_min_pct', 'photos_min_per_day', 'session_hours'];

const DEMO_USERS = [
  { name: 'Demo Admin', email: 'admin@demo.cohortengine', role: 'super_admin', designation: 'Founder & CEO' },
  { name: 'Riya Centre Manager', email: 'manager@demo.cohortengine', role: 'centre_manager', designation: 'Centre Coordinator', centres: ['SHL', 'SOH'] },
  { name: 'Arjun Trainer', email: 'trainer@demo.cohortengine', role: 'trainer', designation: 'Trainer', centres: ['SHL'] },
  { name: 'Meena Accounts', email: 'accounts@demo.cohortengine', role: 'accounts', designation: 'Accounts Officer' },
  { name: 'Exchange Officer (Viewer)', email: 'viewer@demo.cohortengine', role: 'viewer', designation: 'Employment Exchange Officer', centres: ['TUR'] }
];

const SEED_LISTS = {
  centre_type: ['Employment Exchange', 'Own centre', 'Partner venue', 'ITI', 'Other'],
  gender: ['Male', 'Female', 'Other'],
  qualification: ['Below 10th', '10th pass', '12th pass', 'ITI', 'Diploma', 'Graduate', 'Post Graduate', 'Other'],
  district: ['East Khasi Hills', 'West Khasi Hills', 'South West Khasi Hills', 'Eastern West Khasi Hills', 'Ri-Bhoi', 'West Jaintia Hills', 'East Jaintia Hills', 'West Garo Hills', 'East Garo Hills', 'South Garo Hills', 'North Garo Hills', 'South West Garo Hills'],
  project_status: ['Proposed', 'Approved', 'Running', 'Completed', 'Closed'],
  designation: ['Founder & CEO', 'Programme Manager', 'Centre Coordinator', 'Trainer', 'Counsellor', 'Accounts Officer', 'Placement Officer', 'Employment Exchange Officer', 'Department Official', 'Other'],
  enquiry_source: ['Employment Exchange referral', 'Walk-in', 'Referral', 'Mobilisation camp', 'WhatsApp', 'Website form', 'Phone call', 'Social media', 'Other'],
  dropout_reason: ['Got a job', 'Health', 'Family reasons', 'Relocated', 'Distance / travel', 'Lost interest', 'Joined other course', 'Not reachable', 'Other'],
  complaint_category: ['Facility', 'Trainer', 'Course content', 'Kit / materials', 'Schedule', 'Behaviour / harassment', 'Other'],
  document_type: ['ID proof', 'Photograph', 'Address proof', 'Employment Exchange registration card', 'Education certificate', 'Category certificate', 'Bank passbook', 'Other']
};
const SEED_CENTRES = [
  ['SHL', 'Shillong Divisional & District Employment Exchange', 'East Khasi Hills', 4],
  ['SOH', 'Sohra Sub-Divisional Employment Exchange', 'East Khasi Hills', 4],
  ['JOW', 'Jowai District Employment Exchange', 'West Jaintia Hills', 4],
  ['NGP', 'Nongpoh District Employment Exchange', 'Ri-Bhoi', 4],
  ['NST', 'Nongstoin District Employment Exchange', 'West Khasi Hills', 4],
  ['TUR', 'Tura District Employment Exchange', 'West Garo Hills', 4],
  ['WMN', 'Williamnagar District Employment Exchange', 'East Garo Hills', 4],
  ['BGM', 'Baghmara District Employment Exchange', 'South Garo Hills', 2],
  ['KHL', 'Khliehriat District Employment Exchange', 'East Jaintia Hills', 4],
  ['AMP', 'Ampati District Employment Exchange', 'South West Garo Hills', 4],
  ['RSB', 'Resubelpara District Employment Exchange', 'North Garo Hills', 4],
  ['MKW', 'Mawkyrwat District Employment Exchange', 'South West Khasi Hills', 2],
  ['MRG', 'Mairang District Employment Exchange', 'Eastern West Khasi Hills', 4]
];

/* ---------- storage ---------- */
let db = null;
function load() {
  if (db) return db;
  try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { db = null; }
  if (!db) { db = seed(); persist(); }
  return db;
}
function persist() { localStorage.setItem(KEY, JSON.stringify(db)); }
export function resetDemo() { localStorage.removeItem(KEY); db = null; }
export function demoUsers() {
  const d = load();
  return DEMO_USERS.map((u) => ({ ...u, roleLabel: ROLES.find((r) => r.key === u.role)?.label })).filter((u) => d.tables.Users.some((x) => x.email === u.email && x.active && !x.is_deleted));
}

function nextId(prefix) {
  db.seq[prefix] = (db.seq[prefix] || 0) + 1;
  return `${prefix}-${String(db.seq[prefix]).padStart(5, '0')}`;
}
const now = () => new Date().toISOString();
const err = (code, message) => Object.assign(new Error(message), { code });
const isTrue = (v) => v === true || v === 'TRUE' || v === 'true';
const split = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

function seed() {
  db = { tables: { Settings: [], Lists: [], Users: [], Roles: [], Centres: [], Projects: [], AuditLog: [] }, seq: {}, sessions: {} };
  const st = { created_at: now(), created_by: 'setup', updated_at: now(), updated_by: 'setup', is_deleted: false };
  Object.entries({
    org_name: 'The Beginners', org_tagline: 'Where we create leaders', org_address: 'Mawkhar, Shillong, Meghalaya – 793001',
    org_phone: '', org_email: '', org_website: '', org_pan: '', org_gstin: '', signatory_name: '', signatory_designation: 'Authorized Signatory',
    attendance_min_pct: '80', photos_min_per_day: '2', session_hours: '6'
  }).forEach(([key, value]) => db.tables.Settings.push({ key, value }));
  for (const [list, labels] of Object.entries(SEED_LISTS)) {
    labels.forEach((label, i) => db.tables.Lists.push({ id: nextId('LST'), list_name: list, value: label, label, color: '', sort_order: (i + 1) * 10, is_final: false, is_success: false, active: true, ...st }));
  }
  for (const [role, mods] of Object.entries(ROLE_DEFAULTS)) {
    for (const [mod, s] of Object.entries(mods)) {
      db.tables.Roles.push({ id: nextId('ROL'), role, module: mod, can_view: s.includes('V'), can_create: s.includes('C'), can_edit: s.includes('E'), can_delete: s.includes('D'), can_export: s.includes('X'), ...st });
    }
  }
  const codeToId = {};
  for (const c of SEED_CENTRES) {
    const id = nextId('CEN');
    codeToId[c[0]] = id;
    db.tables.Centres.push({ id, code: c[0], name: c[1], type: 'Employment Exchange', address: '', district: c[2], state: 'Meghalaya', pincode: '', lat: '', lng: '', contact_person: '', contact_phone: '', contact_email: '', capacity: '20', drive_folder_id: '', active: true, ...st });
  }
  const projectId = nextId('PRJ');
  db.tables.Projects.push({
    id: projectId, code: 'JRP-2026', name: 'Job Readiness Project for Employment Exchange Candidates', ref_no: 'BEG-QUO-2026-0001', ref_date: '2026-11-20',
    funder: 'Department of Employment and Craftsmen Training (DECT), Government of Meghalaya', funder_address: 'The Director, DECT, Shillong – 793001, Meghalaya',
    status: 'Approved', start_date: '2026-11-01', end_date: '2027-03-31',
    description: 'Job readiness and employability training for job seekers registered with the Employment Exchanges of Meghalaya.',
    course_name: 'Job Readiness & Employability Skills (15 units, 14 working days)', batch_size: '20', target_batches: '48', target_students: '960',
    sanctioned_amount: '', centre_targets: JSON.stringify(SEED_CENTRES.map((c) => ({ centre_id: codeToId[c[0]], batches: c[3], students: c[3] * 20 }))),
    drive_folder_id: '', notes: '', ...st
  });
  for (const u of DEMO_USERS) {
    db.tables.Users.push({
      id: nextId('USR'), name: u.name, email: u.email, phone: '', designation: u.designation, role: u.role,
      centre_ids: (u.centres || []).map((c) => codeToId[c]).join(','), project_ids: u.role === 'viewer' ? projectId : '',
      can_download_reports: u.role !== 'viewer', active: true, last_login: '', ...st
    });
  }
  return db;
}

/* ---------- permissions ---------- */
function matrix() {
  const m = {};
  for (const r of db.tables.Roles) {
    if (r.is_deleted) continue;
    (m[r.role] = m[r.role] || {})[r.module] = { view: !!r.can_view, create: !!r.can_create, edit: !!r.can_edit, delete: !!r.can_delete, export: !!r.can_export };
  }
  return m;
}
function perms(user) {
  const all = user.role === 'super_admin';
  const m = all ? {} : matrix()[user.role] || {};
  const out = {};
  for (const mod of MODULES) {
    const p = m[mod.key] || {};
    out[mod.key] = { view: all || !!p.view, create: all || !!p.create, edit: all || !!p.edit, delete: all || !!p.delete, export: all || !!p.export };
  }
  return out;
}
function requirePerm(user, module, op) {
  if (!perms(user)[module]?.[op]) throw err('forbidden', `You do not have permission to ${op} ${module}.`);
}
function inScope(user, def, row) {
  if (!def.scope || user.role === 'super_admin') return true;
  const allowed = split(user[def.scope.userField]);
  return !allowed.length || allowed.includes(String(row[def.scope.field]));
}
const findUser = (email) => db.tables.Users.find((u) => u.email.toLowerCase() === String(email).toLowerCase() && !u.is_deleted);

function audit(email, action, entity, id, summary, changes) {
  db.tables.AuditLog.push({ id: Math.random().toString(36).slice(2, 15), at: now(), user_email: email, action, entity, record_id: id || '', summary: summary || '', changes: changes ? JSON.stringify(changes) : '' });
}
function describe(entity, r) {
  if (entity === 'users') return `${r.name} <${r.email}>`;
  if (entity === 'centres' || entity === 'projects') return `${r.code} — ${r.name}`;
  if (entity === 'lists') return `${r.list_name}: ${r.label}`;
  return r.id;
}
function diff(before, after) {
  const out = {};
  for (const k of Object.keys(after)) {
    const a = before[k] === undefined || before[k] === null ? '' : String(before[k]);
    const b = after[k] === undefined || after[k] === null ? '' : String(after[k]);
    if (a !== b) out[k] = [a, b];
  }
  return out;
}
function assertNotLastAdmin(exceptId) {
  if (!db.tables.Users.some((u) => u.role === 'super_admin' && u.active && !u.is_deleted && u.id !== exceptId)) {
    throw err('validation', 'CohortEngine needs at least one active Super Admin.');
  }
}

/* ---------- actions ---------- */
function route(req) {
  const p = req.payload || {};
  if (req.action === 'ping') return { version: VERSION };
  if (req.action === 'auth.login') {
    const u = findUser(p.demoEmail);
    if (!u) throw err('auth', 'Unknown demo user.');
    if (!u.active) throw err('auth', 'Your CohortEngine account is deactivated. Contact an administrator.');
    const token = 'demo-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    db.sessions[token] = u.email;
    u.last_login = now();
    audit(u.email, 'login', 'users', u.id, 'Signed in');
    return { token, expiresIn: 21600 };
  }
  const email = db.sessions[req.token];
  const user = email && findUser(email);
  if (!user || !user.active) throw err('session', email ? 'Your account is no longer active.' : 'Please sign in.');

  switch (req.action) {
    case 'auth.logout': delete db.sessions[req.token]; return true;
    case 'meta.get': return {
      version: VERSION, me: { ...user, can_download_reports: !!user.can_download_reports, picture: '' }, permissions: perms(user), roles: ROLES, modules: MODULES,
      lists: db.tables.Lists.filter((l) => !l.is_deleted),
      settings: Object.fromEntries(db.tables.Settings.map((s) => [s.key, s.value])),
      centres: db.tables.Centres.filter((c) => !c.is_deleted && inScope(user, ENTITIES.centres, c)).map((c) => ({ id: c.id, code: c.code, name: c.name, district: c.district, active: !!c.active })),
      projects: db.tables.Projects.filter((x) => !x.is_deleted && inScope(user, ENTITIES.projects, x)).map((x) => ({ id: x.id, code: x.code, name: x.name, status: x.status })),
      driveRootId: ''
    };
    case 'entity.list': {
      const def = ENTITIES[p.entity]; if (!def) throw err('bad_request', 'Unknown entity');
      requirePerm(user, def.module, 'view');
      let rows = db.tables[def.tab].filter((r) => !r.is_deleted && inScope(user, def, r));
      if (p.entity === 'audit') rows = rows.slice().reverse().slice(0, 500);
      return rows;
    }
    case 'entity.save': return save(user, p);
    case 'entity.setActive': return setActive(user, p);
    case 'settings.save': {
      requirePerm(user, 'settings', 'edit');
      const changes = {};
      for (const [k, v] of Object.entries(p.values || {})) {
        if (!EDITABLE_SETTINGS.includes(k)) continue;
        const row = db.tables.Settings.find((s) => s.key === k);
        const val = String(v ?? '').trim();
        if (row && row.value !== val) { changes[k] = [row.value, val]; row.value = val; }
        if (!row) { db.tables.Settings.push({ key: k, value: val }); changes[k] = ['', val]; }
      }
      if (Object.keys(changes).length) audit(user.email, 'update', 'settings', '', 'Organisation settings', changes);
      return Object.fromEntries(db.tables.Settings.map((s) => [s.key, s.value]));
    }
    case 'roles.get': requirePerm(user, 'settings', 'view'); return { roles: ROLES, modules: MODULES, matrix: matrix() };
    case 'roles.saveMatrix': {
      if (user.role !== 'super_admin') throw err('forbidden', 'Only a Super Admin can change permissions.');
      const changes = {};
      for (const role of ROLES) {
        if (role.key === 'super_admin' || !p.matrix?.[role.key]) continue;
        for (const mod of MODULES) {
          const w = p.matrix[role.key][mod.key]; if (!w) continue;
          const vals = { can_view: !!w.view, can_create: !!w.create && !!w.view, can_edit: !!w.edit && !!w.view, can_delete: !!w.delete && !!w.view, can_export: !!w.export && !!w.view };
          let row = db.tables.Roles.find((r) => r.role === role.key && r.module === mod.key && !r.is_deleted);
          if (!row) { if (!vals.can_view) continue; row = { id: nextId('ROL'), role: role.key, module: mod.key, created_at: now(), created_by: user.email, is_deleted: false }; db.tables.Roles.push(row); }
          const d = diff(row, vals);
          if (Object.keys(d).length) { Object.assign(row, vals, { updated_at: now(), updated_by: user.email }); changes[`${role.key}.${mod.key}`] = d; }
        }
      }
      if (Object.keys(changes).length) audit(user.email, 'update', 'roles', '', 'Roles & permissions', changes);
      return { matrix: matrix() };
    }
    default: throw err('bad_request', `Unknown action "${req.action}".`);
  }
}

function save(user, p) {
  const def = ENTITIES[p.entity];
  if (!def || def.readOnly) throw err('forbidden', 'This list is read-only.');
  const input = p.record || {};
  const isNew = !input.id;
  requirePerm(user, def.module, isNew ? 'create' : 'edit');
  const data = {};
  for (const k of FIELDS[p.entity]) {
    if (!(k in input)) continue;
    let v = input[k];
    if (typeof v === 'string') v = v.trim();
    if (def.lower?.includes(k)) v = String(v).toLowerCase();
    if (def.upper?.includes(k)) v = String(v).toUpperCase();
    data[k] = v;
  }
  if (def.hasActive && !isNew) delete data.active;
  const table = db.tables[def.tab];
  const current = isNew ? null : table.find((r) => r.id === input.id && !r.is_deleted);
  if (!isNew && !current) throw err('not_found', 'Record not found.');
  if (!isNew && !inScope(user, def, current)) throw err('forbidden', 'This record is outside your assigned centres/projects.');
  const merged = { ...(current || {}), ...data };
  for (const k of def.required || []) if (merged[k] === undefined || String(merged[k]).trim() === '') throw err('validation', `Field "${k}" is required.`);
  for (const k of def.unique || []) {
    if (table.some((r) => !r.is_deleted && String(r[k]).toLowerCase() === String(merged[k]).toLowerCase() && r.id !== merged.id)) throw err('validation', `Another record already uses this ${k}: ${merged[k]}`);
  }
  if (p.entity === 'users') {
    if (!ROLES.some((r) => r.key === merged.role)) throw err('validation', `Unknown role "${merged.role}".`);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(merged.email)) throw err('validation', 'Please enter a valid email address.');
    if ((merged.role === 'super_admin' || current?.role === 'super_admin') && user.role !== 'super_admin') throw err('forbidden', 'Only a Super Admin can create or change Super Admin accounts.');
    if (current?.role === 'super_admin' && merged.role !== 'super_admin') {
      if (current.email === user.email) throw err('validation', 'You cannot remove your own Super Admin role.');
      assertNotLastAdmin(current.id);
    }
  }
  if (isNew) {
    Object.assign(data, { id: nextId(def.prefix), created_at: now(), created_by: user.email, updated_at: now(), updated_by: user.email, is_deleted: false });
    if (def.hasActive && data.active === undefined) data.active = true;
    if (p.entity === 'users') data.last_login = '';
    table.push(data);
    audit(user.email, 'create', p.entity, data.id, describe(p.entity, data));
    return data;
  }
  const changes = diff(current, data);
  if (!Object.keys(changes).length) return current;
  Object.assign(current, data, { updated_at: now(), updated_by: user.email });
  audit(user.email, 'update', p.entity, current.id, describe(p.entity, current), changes);
  return current;
}

function setActive(user, p) {
  const def = ENTITIES[p.entity];
  if (!def?.hasActive) throw err('bad_request', 'This record type cannot be activated/deactivated.');
  requirePerm(user, def.module, 'edit');
  const row = db.tables[def.tab].find((r) => r.id === p.id && !r.is_deleted);
  if (!row) throw err('not_found', 'Record not found.');
  if (!inScope(user, def, row)) throw err('forbidden', 'This record is outside your assigned centres/projects.');
  const active = !!p.active;
  if (p.entity === 'users') {
    if (!active && row.email === user.email) throw err('validation', 'You cannot deactivate your own account.');
    if (row.role === 'super_admin' && user.role !== 'super_admin') throw err('forbidden', 'Only a Super Admin can change a Super Admin account.');
    if (!active && row.role === 'super_admin') assertNotLastAdmin(row.id);
  }
  const before = !!row.active;
  Object.assign(row, { active, updated_at: now(), updated_by: user.email });
  audit(user.email, active ? 'activate' : 'deactivate', p.entity, row.id, describe(p.entity, row), { active: [before, active] });
  return row;
}

export async function handle(req) {
  load();
  await new Promise((r) => setTimeout(r, 180 + Math.random() * 220)); // feel like a network
  try {
    const data = route(req);
    persist();
    return { ok: true, data: JSON.parse(JSON.stringify(data)) };
  } catch (e) {
    return { ok: false, error: { code: e.code || 'error', message: e.message } };
  }
}
