// DEMO MODE back end: runs the shared core (core.gen.js) against browser localStorage.
// Used automatically when config.js has no API_URL. Nothing leaves the browser.
import { ce_handle, ce_seed, CE_SCHEMA, CE_ROLES } from './core.gen.js?v=0.20.2';

const KEY = 'ce_demo_db_v2';

const DEMO_USERS = [
  { name: 'Demo Admin', email: 'admin@demo.cohortengine', role: 'super_admin', designation: 'Programme Director' },
  { name: 'Demo Founder', email: 'ceo@demo.cohortengine', role: 'founder_ceo', designation: 'Founder & CEO' },
  { name: 'Riya Centre Manager', email: 'manager@demo.cohortengine', role: 'centre_manager', designation: 'Centre Coordinator', centres: ['SHL', 'SOH'] },
  { name: 'Arjun Trainer', email: 'trainer@demo.cohortengine', role: 'trainer', designation: 'Trainer', centres: ['SHL'], trainer: true },
  { name: 'Meena Accounts', email: 'accounts@demo.cohortengine', role: 'accounts', designation: 'Accounts Officer' },
  { name: 'Exchange Officer (Viewer)', email: 'viewer@demo.cohortengine', role: 'viewer', designation: 'Employment Exchange Officer', centres: ['TUR'] }
];

// Clearly fictional sample people so the demo has something to enrol.
const FIRST = ['Asha', 'Bina', 'Daniel', 'Ebor', 'Fernanda', 'Gideon', 'Hima', 'Iba', 'Jenny', 'Kyrshan', 'Lamphrang', 'Mebanshai',
  'Nancy', 'Ophelia', 'Pynbha', 'Queen', 'Ribha', 'Sngi', 'Treiborlang', 'Ulysses', 'Valerie', 'Wanda', 'Xavier', 'Yohana'];
const LAST = ['Sample', 'Demo', 'Testing', 'Example'];

let db = null;

function load() {
  if (db) return db;
  try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { db = null; }
  if (!db) {
    db = { tables: {}, seq: {}, sessions: {} };
    Object.keys(CE_SCHEMA).forEach((t) => { db.tables[t] = []; });
    ce_seed(platform, { adminEmail: DEMO_USERS[0].email, adminName: DEMO_USERS[0].name, demoUsers: DEMO_USERS.slice(1) });
    seedSampleStudents();
    persist();
  }
  Object.keys(CE_SCHEMA).forEach((t) => { db.tables[t] = db.tables[t] || []; });
  return db;
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { console.warn('Demo storage is full; changes are kept only until you reload.', e); }
}

function seedSampleStudents() {
  const centre = db.tables.Centres.find((c) => c.code === 'SHL');
  const project = db.tables.Projects[0];
  const t = platform.now();
  FIRST.forEach((f, i) => {
    platform.store.insert('Students', {
      id: platform.store.nextId('STU'), name: `${f} ${LAST[i % LAST.length]}`, gender: i % 3 === 0 ? 'Male' : 'Female',
      dob: `200${i % 6}-0${(i % 9) + 1}-1${i % 9}`, phone: `90000${String(10000 + i * 37).slice(-5)}`, qualification: ['12th pass', 'Graduate', 'ITI', 'Diploma'][i % 4],
      category: 'ST', ee_reg_no: `DEMO/EE/${1000 + i}`, ee_centre_id: centre.id, referred_on: '2026-11-25', status: 'Registered',
      project_id: project.id, centre_id: centre.id, district: 'East Khasi Hills',
      created_at: t, created_by: 'demo', updated_at: t, updated_by: 'demo', is_deleted: false
    });
  });
}

const platform = {
  store: {
    all: (tab) => db.tables[tab],
    insert: (tab, obj) => { db.tables[tab].push({ ...obj }); return obj; },
    insertMany: (tab, objs) => { objs.forEach((o) => db.tables[tab].push({ ...o })); },
    update: (tab, row, changes) => {
      const r = db.tables[tab].includes(row) ? row : db.tables[tab].find((x) => (tab === 'Settings' ? x.key === row.key : x.id === row.id));
      Object.assign(r, changes);
      return { ...r };
    },
    nextId: (prefix) => { db.seq[prefix] = (db.seq[prefix] || 0) + 1; return `${prefix}-${String(db.seq[prefix]).padStart(5, '0')}`; }
  },
  now: () => new Date().toISOString(),
  uuid: () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)),
  crypto: {
    // Demo only: reversible encoding, NOT encryption. The real back end encrypts.
    encrypt: (s) => (s ? 'demo:' + btoa(unescape(encodeURIComponent(s))) : ''),
    decrypt: (b) => (b ? decodeURIComponent(escape(atob(String(b).slice(5)))) : '')
  },
  // Demo: full-size photos are not kept (browser storage is small); the thumbnail is shown instead.
  drive: { ensureFolder: () => '', saveFile: () => '', readFile: () => '', saveHtmlAsPdf: () => '', htmlToPdfBase64: () => '' },
  sessions: {
    create: (data) => { const t = 'demo-' + platform.uuid(); db.sessions[t] = data; return t; },
    get: (t) => db.sessions[t] || null,
    remove: (t) => { delete db.sessions[t]; }
  },
  verifyLogin: (p) => {
    if (!p || !p.demoEmail) { const e = new Error('Pick a demo user.'); e.code = 'auth'; throw e; }
    return { email: p.demoEmail, picture: '' };
  },
  mail: { send: (o) => { console.info('[demo] email not really sent to', o.to); }, quota: () => 100 },
  lock: (fn) => fn()
};

export function resetDemo() { localStorage.removeItem(KEY); db = null; }

export function demoUsers() {
  load();
  return DEMO_USERS
    .map((u) => ({ ...u, roleLabel: CE_ROLES.find((r) => r.key === u.role)?.label }))
    .filter((u) => db.tables.Users.some((x) => x.email === u.email && (x.active === true || x.active === 'TRUE') && !x.is_deleted));
}

export async function handle(req) {
  load();
  await new Promise((r) => setTimeout(r, 150 + Math.random() * 200)); // feel like a network
  const res = ce_handle(platform, req);
  persist();
  return JSON.parse(JSON.stringify(res));
}
