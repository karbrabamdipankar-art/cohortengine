/**
 * CohortEngine — one-time setup, seeding and backups.
 *
 * Before running setup(): in Apps Script → Project Settings → Script properties, add
 *   ADMIN_EMAIL       the Google email of the first Super Admin
 *   ADMIN_NAME        (optional) their display name
 *   GOOGLE_CLIENT_ID  the OAuth Web client ID used for "Sign in with Google"
 * Then run setup() from the editor. It is safe to run again: it only adds what is missing.
 */

function setup() {
  const adminEmail = String(prop_('ADMIN_EMAIL', true)).toLowerCase().trim();
  prop_('GOOGLE_CLIENT_ID', true);

  // 1. Drive root folder
  let root;
  const rootId = props_().getProperty('DRIVE_ROOT_ID');
  if (rootId) root = DriveApp.getFolderById(rootId);
  else {
    root = DriveApp.createFolder('CohortEngine Files');
    props_().setProperty('DRIVE_ROOT_ID', root.getId());
  }
  ['Centres', 'Projects', 'Students', 'Trainers', 'Templates', 'Backups'].forEach(function (n) { getOrCreateFolder_(root, n); });

  // 2. Spreadsheet
  let ss;
  const ssId = props_().getProperty('SPREADSHEET_ID');
  if (ssId) ss = SpreadsheetApp.openById(ssId);
  else {
    ss = SpreadsheetApp.create('CohortEngine Data');
    props_().setProperty('SPREADSHEET_ID', ss.getId());
    DriveApp.getFileById(ss.getId()).moveTo(root);
  }
  SS_ = ss;

  // 3. Tabs
  Object.keys(SCHEMA).forEach(ensureTab_);
  const blank = ss.getSheetByName('Sheet1');
  if (blank && ss.getSheets().length > 1 && blank.getLastRow() === 0) ss.deleteSheet(blank);

  // 4. Seed data (only into empty tabs)
  const now = nowIso_();
  const stamp = { created_at: now, created_by: 'setup', updated_at: now, updated_by: 'setup', is_deleted: false };
  seedSettings_();
  seedLists_(stamp);
  seedRoles_(stamp);
  const centreIds = seedCentres_(stamp, root);
  seedProject_(stamp, centreIds);
  seedAdmin_(stamp, adminEmail);

  Logger.log('CohortEngine setup complete.');
  Logger.log('Spreadsheet: ' + ss.getUrl());
  Logger.log('Drive folder: ' + root.getUrl());
  Logger.log('Super Admin: ' + adminEmail);
  Logger.log('Next: Deploy → New deployment → Web app (see docs/SETUP.md).');
}

function ensureTab_(tab) {
  const ss = ss_();
  let sh = ss.getSheetByName(tab);
  if (!sh) sh = ss.insertSheet(tab);
  const want = SCHEMA[tab];
  const have = headers_(sh).filter(String);
  const missing = want.filter(function (c) { return have.indexOf(c) === -1; });
  if (!have.length) sh.getRange(1, 1, 1, want.length).setValues([want]);
  else if (missing.length) sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
  const cols = Math.max(sh.getLastColumn(), want.length);
  if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns());
  sh.getRange(1, 1, sh.getMaxRows(), cols).setNumberFormat('@'); // plain text everywhere
  sh.getRange(1, 1, 1, cols).setFontWeight('bold').setBackground('#eef2f4');
  sh.setFrozenRows(1);
}

function isEmptyTab_(tab) { return sheet_(tab).getLastRow() < 2; }

function seedSettings_() {
  const defaults = {
    org_name: 'The Beginners',
    org_tagline: 'Where we create leaders',
    org_address: 'Mawkhar, Shillong, Meghalaya – 793001',
    org_phone: '', org_email: '', org_website: '', org_pan: '', org_gstin: '',
    signatory_name: '', signatory_designation: 'Authorized Signatory',
    attendance_min_pct: '80', photos_min_per_day: '2', session_hours: '6'
  };
  const have = getSettingsMap_();
  Object.keys(defaults).forEach(function (k) { if (!(k in have)) insertRow_('Settings', { key: k, value: defaults[k] }); });
}

const SEED_LISTS = {
  centre_type: ['Employment Exchange', 'Own centre', 'Partner venue', 'ITI', 'Other'],
  gender: ['Male', 'Female', 'Other'],
  qualification: ['Below 10th', '10th pass', '12th pass', 'ITI', 'Diploma', 'Graduate', 'Post Graduate', 'Other'],
  district: ['East Khasi Hills', 'West Khasi Hills', 'South West Khasi Hills', 'Eastern West Khasi Hills', 'Ri-Bhoi',
    'West Jaintia Hills', 'East Jaintia Hills', 'West Garo Hills', 'East Garo Hills', 'South Garo Hills',
    'North Garo Hills', 'South West Garo Hills'],
  project_status: ['Proposed', 'Approved', 'Running', 'Completed', 'Closed'],
  designation: ['Founder & CEO', 'Programme Manager', 'Centre Coordinator', 'Trainer', 'Counsellor', 'Accounts Officer',
    'Placement Officer', 'Employment Exchange Officer', 'Department Official', 'Other'],
  enquiry_source: ['Employment Exchange referral', 'Walk-in', 'Referral', 'Mobilisation camp', 'WhatsApp', 'Website form',
    'Phone call', 'Social media', 'Other'],
  dropout_reason: ['Got a job', 'Health', 'Family reasons', 'Relocated', 'Distance / travel', 'Lost interest',
    'Joined other course', 'Not reachable', 'Other'],
  complaint_category: ['Facility', 'Trainer', 'Course content', 'Kit / materials', 'Schedule', 'Behaviour / harassment', 'Other'],
  document_type: ['ID proof', 'Photograph', 'Address proof', 'Employment Exchange registration card',
    'Education certificate', 'Category certificate', 'Bank passbook', 'Other']
};

function seedLists_(stamp) {
  if (!isEmptyTab_('Lists')) return;
  const rows = [];
  Object.keys(SEED_LISTS).forEach(function (list) {
    SEED_LISTS[list].forEach(function (label, i) {
      rows.push(Object.assign({
        id: nextId_('LST'), list_name: list, value: label, label: label, color: '', sort_order: (i + 1) * 10,
        is_final: false, is_success: false, active: true
      }, stamp));
    });
  });
  insertRows_('Lists', rows);
}

function seedRoles_(stamp) {
  if (!isEmptyTab_('Roles')) return;
  const rows = [];
  Object.keys(ROLE_DEFAULTS).forEach(function (role) {
    Object.keys(ROLE_DEFAULTS[role]).forEach(function (mod) {
      const s = ROLE_DEFAULTS[role][mod];
      rows.push(Object.assign({
        id: nextId_('ROL'), role: role, module: mod,
        can_view: s.indexOf('V') !== -1, can_create: s.indexOf('C') !== -1, can_edit: s.indexOf('E') !== -1,
        can_delete: s.indexOf('D') !== -1, can_export: s.indexOf('X') !== -1
      }, stamp));
    });
  });
  insertRows_('Roles', rows);
}

/** Employment Exchanges from proposal BEG-QUO-2026-0001 (public government offices). */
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

function seedCentres_(stamp, root) {
  const map = {};
  if (!isEmptyTab_('Centres')) {
    readAll_('Centres').forEach(function (c) { map[c.code] = c.id; });
    return map;
  }
  const centresFolder = getOrCreateFolder_(root, 'Centres');
  const rows = SEED_CENTRES.map(function (c) {
    const id = nextId_('CEN');
    map[c[0]] = id;
    return Object.assign({
      id: id, code: c[0], name: c[1], type: 'Employment Exchange', address: '', district: c[2], state: 'Meghalaya',
      pincode: '', lat: '', lng: '', contact_person: '', contact_phone: '', contact_email: '', capacity: '20',
      drive_folder_id: getOrCreateFolder_(centresFolder, c[0]).getId(), active: true
    }, stamp);
  });
  insertRows_('Centres', rows);
  return map;
}

function seedProject_(stamp, centreIds) {
  if (!isEmptyTab_('Projects')) return;
  const targets = SEED_CENTRES.map(function (c) { return { centre_id: centreIds[c[0]], batches: c[3], students: c[3] * 20 }; });
  insertRow_('Projects', Object.assign({
    id: nextId_('PRJ'), code: 'JRP-2026', name: 'Job Readiness Project for Employment Exchange Candidates',
    ref_no: 'BEG-QUO-2026-0001', ref_date: '2026-11-20',
    funder: 'Department of Employment and Craftsmen Training (DECT), Government of Meghalaya',
    funder_address: 'The Director, DECT, Shillong – 793001, Meghalaya', status: 'Approved',
    start_date: '2026-11-01', end_date: '2027-03-31',
    description: 'Job readiness and employability training for job seekers registered with the Employment Exchanges of Meghalaya.',
    course_name: 'Job Readiness & Employability Skills (15 units, 14 working days)',
    batch_size: '20', target_batches: '48', target_students: '960',
    sanctioned_amount: '', // entered by an admin in the app
    centre_targets: JSON.stringify(targets), drive_folder_id: '', notes: ''
  }, stamp));
}

function seedAdmin_(stamp, email) {
  if (findUserByEmail_(email)) return;
  insertRow_('Users', Object.assign({
    id: nextId_('USR'), name: prop_('ADMIN_NAME') || 'Administrator', email: email, phone: '',
    designation: '', role: 'super_admin', centre_ids: '', project_ids: '', can_download_reports: true,
    active: true, last_login: ''
  }, stamp));
}

/* ---------- Backups ---------- */

/** Copies the spreadsheet into CohortEngine Files/Backups and keeps the last 30 days. */
function backupNow() {
  const root = DriveApp.getFolderById(prop_('DRIVE_ROOT_ID', true));
  const backups = getOrCreateFolder_(root, 'Backups');
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HHmm');
  DriveApp.getFileById(prop_('SPREADSHEET_ID', true)).makeCopy('CohortEngine Data backup ' + stamp, backups);
  const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
  const files = backups.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    if (f.getDateCreated().getTime() < cutoff) f.setTrashed(true);
  }
}

/** Run once: schedules backupNow() every night around 2 am. */
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'backupNow') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('backupNow').timeBased().everyDays(1).atHour(2).create();
  Logger.log('Nightly backup scheduled.');
}
