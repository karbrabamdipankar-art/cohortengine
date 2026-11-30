// API client. Talks to the Apps Script web app, or to the in-browser demo backend
// when config.js has no API_URL.

import * as offline from './offline.js?v=0.20.2';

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

/** Sends one request; throws only when the server cannot be reached. */
async function post(req) {
  if (window.__ceForceOffline) throw new Error('offline (test)'); // test hook: simulate no network
  if (DEMO) {
    mock = mock || (await import('./mock.js?v=0.20.2'));
    return mock.handle(JSON.parse(JSON.stringify(req)));
  }
  // text/plain body = "simple" request, so no CORS preflight against Apps Script.
  const r = await fetch(cfg.API_URL, { method: 'POST', body: JSON.stringify(req), redirect: 'follow' });
  return r.json();
}
offline.init({ send: (action, payload) => post({ action, payload, token }) });

/** tok: use this token instead of the staff session (the student portal has its own). */
export async function call(action, payload = {}, tok) {
  const req = { action, payload, token: tok !== undefined ? tok : token };
  // Field work keeps going without internet (real server, staff session; the demo can opt in for testing).
  const field = tok === undefined && (!DEMO || window.__ceOfflineTest);
  if (field && offline.QUEUEABLE.includes(action) && (!navigator.onLine || window.__ceForceOffline)) return offline.enqueue(action, payload);
  let res;
  try {
    res = await post(req);
  } catch (e) {
    if (field && offline.QUEUEABLE.includes(action)) return offline.enqueue(action, payload);
    if (field && offline.CACHEABLE.includes(action)) {
      const c = await offline.cacheGet(action, payload);
      if (c) return Array.isArray(c.data) ? c.data : { ...c.data, _offline: c.at };
    }
    const err = new Error('Could not reach the CohortEngine server. Check your internet connection and try again.');
    err.code = 'network';
    throw err;
  }
  if (res.ok && field && offline.CACHEABLE.includes(action)) offline.cachePut(action, payload, res.data);
  if (!res.ok) {
    const err = new Error(res.error?.message || 'Something went wrong.');
    err.code = res.error?.code || 'error';
    if (err.code === 'session' && tok === undefined) {
      setToken(null);
      window.dispatchEvent(new CustomEvent('ce:session-expired', { detail: err.message }));
    }
    throw err;
  }
  return res.data;
}

/** Folder the app is served from, e.g. https://…github.io/cohortengine/ (used for certificate links). */
export const siteUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '');

/** Save a base64 file returned by the server. */
export function saveBase64(f) {
  const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: f.mime }));
  const a = document.createElement('a');
  a.href = url; a.download = f.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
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
  importStudents: (rows, defaults, commit, allow) => call('students.import', { rows, defaults, commit, allow }),
  sessionsDay: (date) => call('sessions.day', { date }),
  dailyLog: (p) => call('daily.log', p),
  sessionDetail: (session_id) => call('session.detail', { session_id }),
  attendanceSave: (session_id, marks) => call('attendance.save', { session_id, marks }),
  checkin: (payload) => call('checkin', { at: new Date().toISOString(), ...payload }),
  reportSave: (payload) => call('report.save', payload),
  photoUpload: (payload) => call('photo.upload', { client_ref: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), taken_at: new Date().toISOString(), ...payload }),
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
  directory: () => call('users.directory'),
  assessBatch: (batch_id) => call('assess.batch', { batch_id }),
  assessMarks: (assessment_id, rows) => call('assess.marks', { assessment_id, rows }),
  certBatch: (batch_id) => call('cert.batch', { batch_id }),
  certIssue: (payload) => call('cert.issue', { site_url: siteUrl(), ...payload }),
  certData: (certificate_id) => call('cert.data', { certificate_id, site_url: siteUrl() }),
  certFile: (certificate_id, html) => call('cert.file', { certificate_id, html }),
  certDownload: (certificate_id) => call('cert.download', { certificate_id }),
  certRevoke: (certificate_id, reason) => call('cert.revoke', { certificate_id, reason }),
  certList: (payload = {}) => call('cert.list', payload),
  msgPreview: (payload) => call('msg.preview', { site_url: siteUrl(), ...payload }),
  msgSend: (payload) => call('msg.send', { site_url: siteUrl(), ...payload }),
  msgMark: (message_id, status) => call('msg.mark', { message_id, status }),
  msgLog: (payload = {}) => call('msg.log', payload),
  annList: () => call('ann.list'),
  annRead: (id) => call('ann.read', { id }),
  fbBatch: (batch_id) => call('fb.batch', { batch_id, site_url: siteUrl() }),
  fbLink: (payload) => call('fb.link', { site_url: siteUrl(), ...payload }),
  fbClose: (link_id, open) => call('fb.close', { link_id, open, site_url: siteUrl() }),
  fbOverview: (payload) => call('fb.overview', payload),
  plcDetail: (id) => call('plc.detail', { id }),
  plcFollowup: (payload) => call('plc.followup', payload),
  plcUpload: (payload) => call('plc.upload', payload),
  plcFile: (owner, id) => call('plc.file', { owner, id }),
  plcDue: (payload = {}) => call('plc.due', payload),
  plcDrive: (id) => call('plc.drive', { id }),
  plcCandidates: (payload) => call('plc.candidates', payload),
  plcStats: (payload) => call('plc.stats', payload),
  calEvents: (payload) => call('cal.events', payload),
  apptList: (payload = {}) => call('appt.list', payload),
  feeSetup: (batch_id, plan_id) => call('fee.setup', { batch_id, plan_id }),
  feeBatch: (batch_id) => call('fee.batch', { batch_id }),
  feeDetail: (id) => call('fee.detail', { id }),
  feeDiscount: (payload) => call('fee.discount', payload),
  feeDiscountDecide: (id, approve) => call('fee.discountDecide', { id, approve }),
  feePay: (payload) => call('fee.pay', payload),
  feeReceipt: (receipt_id) => call('fee.receipt', { receipt_id }),
  feeReceiptFile: (receipt_id, html) => call('fee.receiptFile', { receipt_id, html }),
  feeReceiptDownload: (receipt_id) => call('fee.receiptDownload', { receipt_id }),
  feeRefund: (payload) => call('fee.refund', payload),
  feeRefundDecide: (payload) => call('fee.refundDecide', payload),
  feeCancelReceipt: (receipt_id, reason) => call('fee.cancelReceipt', { receipt_id, reason }),
  feeDues: (payload = {}) => call('fee.dues', payload),
  feeCollection: (payload) => call('fee.collection', payload),
  stpCalc: (payload) => call('stp.calc', payload),
  stpRun: (id) => call('stp.run', { id }),
  stpAction: (payload) => call('stp.action', payload),
  stpPay: (payload) => call('stp.pay', payload),
  stpBankSheet: (id) => call('stp.bankSheet', { id }),
  stpRuns: (payload = {}) => call('stp.runs', payload),
  stpRegister: (payload) => call('stp.register', payload),
  expDecide: (payload) => call('exp.decide', payload),
  expPaid: (payload) => call('exp.paid', payload),
  expUpload: (payload) => call('exp.upload', payload),
  expFile: (id) => call('exp.file', { id }),
  expTrainerPay: (payload) => call('exp.trainerPay', payload),
  expCosting: (payload) => call('exp.costing', payload),
  rptCatalog: () => call('rpt.catalog'),
  rptRun: (payload) => call('rpt.run', payload),
  rptExported: (payload) => call('rpt.exported', payload)
};
