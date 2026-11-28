/**
 * CohortEngine — Google platform adapter for the shared core (shared/core.js + shared/seed.js).
 * Storage: Google Sheets · files: Google Drive · sessions: script cache · sign-in: Google ID tokens.
 *
 * Script properties (Project Settings → Script properties):
 *   ADMIN_EMAIL, ADMIN_NAME (optional), GOOGLE_CLIENT_ID   — set by you before setup()
 *   SPREADSHEET_ID, DRIVE_ROOT_ID, ENC_KEY, seq_*           — created by setup()/the app; do not edit.
 * ENC_KEY encrypts ID and bank numbers. If it is lost, those numbers cannot be read again —
 * run showEncryptionKey() once and keep the value somewhere safe offline.
 */

var GP_SS = null;
var GP_CACHE = {};
var GP_LOCK_DEPTH = 0;

function gp_props() { return PropertiesService.getScriptProperties(); }
function gp_prop(key, required) {
  var v = gp_props().getProperty(key);
  if (required && !v) throw ce_err('config', 'Missing script property "' + key + '". See docs/SETUP.md.');
  return v;
}

/* ---------------- Sheets store ---------------- */
function gp_ss() {
  if (!GP_SS) GP_SS = SpreadsheetApp.openById(gp_prop('SPREADSHEET_ID', true));
  return GP_SS;
}
function gp_sheet(tab) {
  var sh = gp_ss().getSheetByName(tab);
  if (!sh) throw ce_err('config', 'Sheet tab "' + tab + '" not found. Run setup() in Apps Script.');
  return sh;
}
function gp_headers(sh) {
  var lc = sh.getLastColumn();
  return lc < 1 ? [] : sh.getRange(1, 1, 1, lc).getValues()[0].map(String);
}
function gp_fromCell(v) {
  if (v instanceof Date) return isNaN(v) ? '' : Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss");
  return v === null || v === undefined ? '' : v;
}
function gp_toCell(v) {
  if (v === null || v === undefined) return '';
  if (v === true) return 'TRUE';
  if (v === false) return 'FALSE';
  if (typeof v === 'object') v = JSON.stringify(v);
  v = String(v);
  if (/^[=+@]/.test(v)) v = "'" + v; // never let input become a formula
  if (v.length > 49000) v = v.slice(0, 49000); // Sheets cell limit
  return v;
}

var GP_STORE = {
  all: function (tab) {
    if (GP_CACHE[tab]) return GP_CACHE[tab];
    var sh = gp_sheet(tab);
    var h = gp_headers(sh);
    var lr = sh.getLastRow();
    var values = lr < 2 ? [] : sh.getRange(2, 1, lr - 1, h.length).getValues();
    var out = [];
    values.forEach(function (r, i) {
      var o = { _row: i + 2 };
      h.forEach(function (k, j) { if (k) o[k] = gp_fromCell(r[j]); });
      if (tab === 'Settings' ? o.key !== '' : o.id !== '') out.push(o);
    });
    GP_CACHE[tab] = out;
    return out;
  },
  insert: function (tab, obj) {
    GP_STORE.insertMany(tab, [obj]);
    return obj;
  },
  insertMany: function (tab, objs) {
    if (!objs.length) return;
    var sh = gp_sheet(tab);
    var h = gp_headers(sh);
    var rows = objs.map(function (o) { return h.map(function (k) { return gp_toCell(o[k]); }); });
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, h.length).setValues(rows);
    delete GP_CACHE[tab];
  },
  update: function (tab, row, changes) {
    var sh = gp_sheet(tab);
    var h = gp_headers(sh);
    var merged = {};
    Object.keys(row).forEach(function (k) { merged[k] = row[k]; });
    Object.keys(changes).forEach(function (k) { merged[k] = changes[k]; });
    sh.getRange(row._row, 1, 1, h.length).setValues([h.map(function (k) { return gp_toCell(merged[k]); })]);
    delete GP_CACHE[tab];
    return merged;
  },
  nextId: function (prefix) {
    var key = 'seq_' + prefix;
    var n = Number(gp_props().getProperty(key) || '0') + 1;
    gp_props().setProperty(key, String(n));
    return prefix + '-' + ce_pad(n, 5);
  }
};

/* ---------------- Encryption (HMAC-SHA256 counter-mode stream + HMAC tag) ---------------- */
function gp_encKey() {
  var k = gp_props().getProperty('ENC_KEY');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); gp_props().setProperty('ENC_KEY', k); }
  return k;
}
function gp_keystream(key, nonce, n) {
  var out = [];
  for (var i = 0; out.length < n; i++) {
    var block = Utilities.computeHmacSha256Signature(nonce + ':' + i, key);
    for (var j = 0; j < block.length && out.length < n; j++) out.push(block[j]);
  }
  return out;
}
var GP_CRYPTO = {
  encrypt: function (plain) {
    if (!plain) return '';
    var key = gp_encKey();
    var nonce = Utilities.getUuid().replace(/-/g, '');
    var bytes = Utilities.newBlob(String(plain)).getBytes();
    var ks = gp_keystream(key, nonce, bytes.length);
    var ct = bytes.map(function (b, i) { return ((b ^ ks[i]) << 24) >> 24; });
    var body = Utilities.base64EncodeWebSafe(ct);
    var tag = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('v1.' + nonce + '.' + body, key + '#mac')).slice(0, 22);
    return 'v1.' + nonce + '.' + body + '.' + tag;
  },
  decrypt: function (blob) {
    if (!blob) return '';
    var parts = String(blob).split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') throw ce_err('crypto', 'Stored value is not in a known format.');
    var key = gp_encKey();
    var tag = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature('v1.' + parts[1] + '.' + parts[2], key + '#mac')).slice(0, 22);
    if (tag !== parts[3]) throw ce_err('crypto', 'Stored value failed its integrity check (wrong ENC_KEY?).');
    var ct = Utilities.base64DecodeWebSafe(parts[2]);
    var ks = gp_keystream(key, parts[1], ct.length);
    var pt = ct.map(function (b, i) { return ((b ^ ks[i]) << 24) >> 24; });
    return Utilities.newBlob(pt).getDataAsString();
  }
};

/* ---------------- Drive ---------------- */
function gp_child(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
var GP_DRIVE = {
  ensureFolder: function (path) {
    try {
      var f = DriveApp.getFolderById(gp_prop('DRIVE_ROOT_ID', true));
      path.forEach(function (name) { f = gp_child(f, String(name)); });
      return f.getId();
    } catch (e) { return ''; }
  },
  /** Saves a base64 file under CohortEngine Files/<path…>. Files stay private to the owner account. */
  saveFile: function (path, name, mime, base64) {
    var f = DriveApp.getFolderById(gp_prop('DRIVE_ROOT_ID', true));
    path.forEach(function (n) { f = gp_child(f, String(n)); });
    var blob = Utilities.newBlob(Utilities.base64Decode(base64), mime, name);
    return f.createFile(blob).getId();
  },
  /** Converts a self-contained HTML document to PDF with Google's converter and stores it. */
  saveHtmlAsPdf: function (path, name, html) {
    var f = DriveApp.getFolderById(gp_prop('DRIVE_ROOT_ID', true));
    path.forEach(function (n) { f = gp_child(f, String(n)); });
    var pdf = Utilities.newBlob(html, 'text/html', name.replace(/\.pdf$/i, '.html')).getAs('application/pdf').setName(name);
    return f.createFile(pdf).getId();
  },
  htmlToPdfBase64: function (html) {
    var pdf = Utilities.newBlob(html, 'text/html', 'test.html').getAs('application/pdf');
    return Utilities.base64Encode(pdf.getBytes());
  },
  readFile: function (id) {
    return Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes());
  }
};

/* ---------------- Sessions & sign-in ---------------- */
var GP_SESSIONS = {
  create: function (data) {
    var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
    CacheService.getScriptCache().put('s:' + token, JSON.stringify(data), 21600);
    return token;
  },
  get: function (token) {
    var raw = CacheService.getScriptCache().get('s:' + token);
    return raw ? JSON.parse(raw) : null;
  },
  remove: function (token) { if (token) CacheService.getScriptCache().remove('s:' + token); }
};

function gp_verifyLogin(payload) {
  var idToken = payload && payload.idToken;
  if (!idToken) throw ce_err('auth', 'Missing Google sign-in token.');
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw ce_err('auth', 'Google sign-in could not be verified. Please try again.');
  var p = JSON.parse(res.getContentText());
  if (p.aud !== gp_prop('GOOGLE_CLIENT_ID', true)) throw ce_err('auth', 'Sign-in token is not for CohortEngine.');
  if (!(p.email_verified === true || p.email_verified === 'true')) throw ce_err('auth', 'Google email is not verified.');
  if (Number(p.exp) * 1000 < Date.now()) throw ce_err('auth', 'Sign-in expired. Please sign in again.');
  return { email: String(p.email).toLowerCase(), picture: p.picture || '' };
}

function gp_lock(fn) {
  if (GP_LOCK_DEPTH > 0) return fn();
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  GP_LOCK_DEPTH++;
  try { return fn(); } finally { GP_LOCK_DEPTH--; lock.releaseLock(); }
}

var GP_MAIL = {
  send: function (o) {
    var msg = { to: o.to, subject: o.subject, body: o.body, name: o.name || 'CohortEngine' };
    if (o.replyTo) msg.replyTo = o.replyTo;
    MailApp.sendEmail(msg);
  },
  quota: function () { return MailApp.getRemainingDailyQuota(); }
};

var GP = {
  store: GP_STORE, crypto: GP_CRYPTO, drive: GP_DRIVE, sessions: GP_SESSIONS, mail: GP_MAIL,
  verifyLogin: gp_verifyLogin, lock: gp_lock,
  now: function () { return new Date().toISOString(); },
  uuid: function () { return Utilities.getUuid(); }
};

/* ---------------- Web app entry points ---------------- */
function doGet() {
  return gp_json({ ok: true, data: { app: 'CohortEngine API', version: CE_VERSION } });
}

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return gp_json({ ok: false, error: { code: 'bad_request', message: 'Request is not valid JSON.' } }); }
  var out = ce_handle(GP, req);
  if (!out.ok && out.error.code === 'error') console.error(out.error.message);
  return gp_json(out);
}

function gp_json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- Setup, backups ---------------- */

/** One-time (and re-runnable) setup: creates/extends the spreadsheet, Drive folders and seed data. */
function setup() {
  var adminEmail = String(gp_prop('ADMIN_EMAIL', true)).toLowerCase().trim();
  gp_prop('GOOGLE_CLIENT_ID', true);

  var root;
  var rootId = gp_props().getProperty('DRIVE_ROOT_ID');
  if (rootId) root = DriveApp.getFolderById(rootId);
  else { root = DriveApp.createFolder('CohortEngine Files'); gp_props().setProperty('DRIVE_ROOT_ID', root.getId()); }
  ['Centres', 'Projects', 'Students', 'Trainers', 'Templates', 'Backups'].forEach(function (n) { gp_child(root, n); });

  var ssId = gp_props().getProperty('SPREADSHEET_ID');
  if (ssId) GP_SS = SpreadsheetApp.openById(ssId);
  else {
    GP_SS = SpreadsheetApp.create('CohortEngine Data');
    gp_props().setProperty('SPREADSHEET_ID', GP_SS.getId());
    DriveApp.getFileById(GP_SS.getId()).moveTo(root);
  }

  Object.keys(CE_SCHEMA).forEach(gp_ensureTab);
  var blank = GP_SS.getSheetByName('Sheet1');
  if (blank && GP_SS.getSheets().length > 1 && blank.getLastRow() === 0) GP_SS.deleteSheet(blank);
  gp_encKey();

  var added = gp_lock(function () { return ce_seed(GP, { adminEmail: adminEmail, adminName: gp_prop('ADMIN_NAME') || 'Administrator' }); });

  Logger.log('CohortEngine ' + CE_VERSION + ' setup complete.');
  Logger.log('Added: ' + (added.length ? added.join(', ') : 'nothing new'));
  Logger.log('Spreadsheet: ' + GP_SS.getUrl());
  Logger.log('Drive folder: ' + root.getUrl());
}

function gp_ensureTab(tab) {
  var sh = GP_SS.getSheetByName(tab);
  if (!sh) sh = GP_SS.insertSheet(tab);
  var want = CE_SCHEMA[tab];
  var have = gp_headers(sh).filter(String);
  var missing = want.filter(function (c) { return have.indexOf(c) === -1; });
  var total = have.length + missing.length;
  if (sh.getMaxColumns() < total) sh.insertColumnsAfter(sh.getMaxColumns(), total - sh.getMaxColumns());
  if (!have.length) sh.getRange(1, 1, 1, want.length).setValues([want]);
  else if (missing.length) sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
  sh.getRange(1, 1, sh.getMaxRows(), total).setNumberFormat('@');
  sh.getRange(1, 1, 1, total).setFontWeight('bold').setBackground('#eef2f4');
  sh.setFrozenRows(1);
}

/** Copies the spreadsheet into CohortEngine Files/Backups and keeps the last 30 days. */
function backupNow() {
  var root = DriveApp.getFolderById(gp_prop('DRIVE_ROOT_ID', true));
  var backups = gp_child(root, 'Backups');
  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HHmm');
  DriveApp.getFileById(gp_prop('SPREADSHEET_ID', true)).makeCopy('CohortEngine Data backup ' + stamp, backups);
  var cutoff = Date.now() - 30 * 24 * 3600 * 1000;
  var files = backups.getFiles();
  while (files.hasNext()) { var f = files.next(); if (f.getDateCreated().getTime() < cutoff) f.setTrashed(true); }
}

/** Run once: schedules backupNow() every night around 2 am and runAlerts() every hour. */
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['backupNow', 'runAlerts'].indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('backupNow').timeBased().everyDays(1).atHour(2).create();
  ScriptApp.newTrigger('runAlerts').timeBased().everyHours(1).create();
  Logger.log('Nightly backup and hourly alerts scheduled.');
}

/** Checks the automatic alert rules (Settings → Automatic alerts). Runs hourly once installTriggers() has been run. */
function runAlerts() {
  var res = gp_lock(function () { return ce_alertsRun(GP, {}); });
  Logger.log('Alerts checked at ' + res.local_time + ' IST: ' + res.fired.length + ' new.');
  res.fired.forEach(function (f) { Logger.log(' - ' + f.summary); });
}

/** Prints the encryption key so you can store it offline. Run it yourself; never paste it anywhere public. */
function showEncryptionKey() {
  Logger.log('ENC_KEY (keep offline, e.g. in a password manager): ' + gp_encKey());
}
