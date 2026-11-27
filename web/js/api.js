// API client. Talks to the Apps Script web app, or to the in-browser demo backend
// when config.js has no API_URL.

const cfg = window.COHORT_CONFIG || {};
// ?demo in the address forces demo mode (browser-only data) — handy for training and testing.
export const DEMO = !cfg.API_URL || new URLSearchParams(location.search).has('demo');

const TOKEN_KEY = DEMO ? 'ce_demo_token' : 'ce_token';
let token = sessionStorage.getItem(TOKEN_KEY);
let mock = null;

export function setToken(t) {
  token = t || null;
  if (t) sessionStorage.setItem(TOKEN_KEY, t);
  else sessionStorage.removeItem(TOKEN_KEY);
}
export const hasToken = () => !!token;

export async function call(action, payload = {}) {
  const req = { action, payload, token };
  let res;
  try {
    if (DEMO) {
      mock = mock || (await import('./mock.js?v=0.7.0'));
      res = await mock.handle(JSON.parse(JSON.stringify(req)));
    } else {
      // text/plain body = "simple" request, so no CORS preflight against Apps Script.
      const r = await fetch(cfg.API_URL, { method: 'POST', body: JSON.stringify(req), redirect: 'follow' });
      res = await r.json();
    }
  } catch (e) {
    const err = new Error('Could not reach the CohortEngine server. Check your internet connection and try again.');
    err.code = 'network';
    throw err;
  }
  if (!res.ok) {
    const err = new Error(res.error?.message || 'Something went wrong.');
    err.code = res.error?.code || 'error';
    if (err.code === 'session') {
      setToken(null);
      window.dispatchEvent(new CustomEvent('ce:session-expired', { detail: err.message }));
    }
    throw err;
  }
  return res.data;
}

export const api = {
  login: (payload) => call('auth.login', payload),
  logout: () => call('auth.logout'),
  meta: () => call('meta.get'),
  list: (entity, extra = {}) => call('entity.list', { entity, ...extra }),
  get: (entity, id) => call('entity.get', { entity, id }),
  save: (entity, record) => call('entity.save', { entity, record }),
  setActive: (entity, id, active) => call('entity.setActive', { entity, id, active }),
  remove: (entity, id) => call('entity.delete', { entity, id }),
  saveSettings: (values) => call('settings.save', { values }),
  rolesGet: () => call('roles.get'),
  saveMatrix: (matrix) => call('roles.saveMatrix', { matrix }),
  reveal: (entity, id, field) => call('secret.reveal', { entity, id, field }),
  batchDetail: (id) => call('batch.detail', { id }),
  batchEnroll: (batch_id, student_ids, force = false) => call('batch.enroll', { batch_id, student_ids, force }),
  batchUnenroll: (payload) => call('batch.unenroll', payload),
  batchGenerate: (batch_id) => call('batch.generate', { batch_id }),
  sessionUpdate: (payload) => call('session.update', payload),
  importStudents: (rows, defaults, commit) => call('students.import', { rows, defaults, commit }),
  sessionsDay: (date) => call('sessions.day', { date }),
  sessionDetail: (session_id) => call('session.detail', { session_id }),
  attendanceSave: (session_id, marks) => call('attendance.save', { session_id, marks }),
  checkin: (payload) => call('checkin', payload),
  reportSave: (payload) => call('report.save', payload),
  photoUpload: (payload) => call('photo.upload', payload),
  photoGet: (photo_id) => call('photo.get', { photo_id }),
  photoDelete: (photo_id) => call('photo.delete', { photo_id }),
  batchRegister: (batch_id) => call('batch.register', { batch_id }),
  kitBatch: (batch_id) => call('kit.batch', { batch_id }),
  kitIssue: (payload) => call('kit.issue', payload),
  kitNotIssued: (payload) => call('kit.notIssued', payload),
  stockList: (centre_id) => call('stock.list', { centre_id }),
  stockMove: (payload) => call('stock.move', payload),
  externalBatch: (batch_id) => call('external.batch', { batch_id }),
  externalSave: (payload) => call('external.save', payload),
  externalImport: (payload) => call('external.import', payload),
  peopleLog: (batch_id) => call('people.log', { batch_id }),
  supportAdd: (payload) => call('support.add', payload),
  followupAdd: (payload) => call('followup.add', payload),
  reportData: (batch_id) => call('report.data', { batch_id }),
  reportNotes: (payload) => call('report.notes', payload),
  reportFile: (payload) => call('report.file', payload),
  reportSubmitted: (payload) => call('report.submitted', payload),
  reportDownload: (report_id) => call('report.download', { report_id }),
  finOverview: (project_id) => call('finance.overview', { project_id }),
  finSanction: (payload) => call('finance.sanction', payload),
  finBudget: (project_id, lines) => call('finance.budget', { project_id, lines }),
  finRule: (payload) => call('finance.rule', payload),
  finBillSave: (bill, override_reason) => call('finance.bill.save', { bill, override_reason }),
  finBillSubmit: (payload) => call('finance.bill.submit', payload),
  finBillAction: (payload) => call('finance.bill.action', payload),
  finBillDownload: (bill_id) => call('finance.bill.download', { bill_id }),
  finPayment: (payment, allocations) => call('finance.payment', { payment, allocations }),
  finAllocate: (payment_id, allocations) => call('finance.allocate', { payment_id, allocations }),
  finAdjust: (payload) => call('finance.adjust', payload),
  notesList: (entity, id) => call('notes.list', { entity, id }),
  notesAdd: (payload) => call('notes.add', payload),
  enquiryConvert: (payload) => call('enquiry.convert', payload),
  counts: () => call('counts.mine'),
  directory: () => call('users.directory')
};
