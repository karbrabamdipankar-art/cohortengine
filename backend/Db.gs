/**
 * CohortEngine — Google Sheets data layer.
 * Every tab: row 1 = headers, all cells stored as plain text (setup() formats tabs as text),
 * so dates/IDs are never auto-converted by Sheets.
 */

let SS_ = null;
let READ_CACHE_ = {};

function ss_() {
  if (!SS_) SS_ = SpreadsheetApp.openById(prop_('SPREADSHEET_ID', true));
  return SS_;
}

function sheet_(tab) {
  const sh = ss_().getSheetByName(tab);
  if (!sh) throw err_('config', 'Sheet tab "' + tab + '" not found. Run setup() in Apps Script.');
  return sh;
}

function headers_(sh) {
  const lc = sh.getLastColumn();
  if (lc < 1) return [];
  return sh.getRange(1, 1, 1, lc).getValues()[0].map(String);
}

function fromCell_(v) {
  if (v instanceof Date) {
    return isNaN(v) ? '' : Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss");
  }
  return v === null || v === undefined ? '' : v;
}

function toCell_(v) {
  if (v === null || v === undefined) return '';
  if (v === true) return 'TRUE';
  if (v === false) return 'FALSE';
  if (typeof v === 'object') v = JSON.stringify(v);
  v = String(v);
  // Never let user input become a formula.
  if (/^[=+@]/.test(v)) v = "'" + v;
  return v;
}

/** All rows of a tab as objects (cached for the current request). */
function readAll_(tab) {
  if (READ_CACHE_[tab]) return READ_CACHE_[tab];
  const sh = sheet_(tab);
  const h = headers_(sh);
  const lr = sh.getLastRow();
  const values = lr < 2 ? [] : sh.getRange(2, 1, lr - 1, h.length).getValues();
  const out = [];
  values.forEach(function (r, i) {
    const o = { _row: i + 2 };
    h.forEach(function (k, j) { if (k) o[k] = fromCell_(r[j]); });
    if (tab === 'Settings' ? o.key !== '' : o.id !== '') out.push(o);
  });
  READ_CACHE_[tab] = out;
  return out;
}

function invalidate_(tab) { delete READ_CACHE_[tab]; }

function findById_(tab, id) {
  const rows = readAll_(tab);
  for (let i = 0; i < rows.length; i++) if (String(rows[i].id) === String(id)) return rows[i];
  return null;
}

function insertRow_(tab, obj) {
  const sh = sheet_(tab);
  const h = headers_(sh);
  const row = h.map(function (k) { return toCell_(obj[k]); });
  sh.getRange(sh.getLastRow() + 1, 1, 1, h.length).setValues([row]);
  invalidate_(tab);
  return obj;
}

function insertRows_(tab, objs) {
  if (!objs.length) return;
  const sh = sheet_(tab);
  const h = headers_(sh);
  const rows = objs.map(function (o) { return h.map(function (k) { return toCell_(o[k]); }); });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, h.length).setValues(rows);
  invalidate_(tab);
}

/** Overwrites the row with merged values. `current` must come from readAll_ (has _row). */
function updateRow_(tab, current, changes) {
  const sh = sheet_(tab);
  const h = headers_(sh);
  const merged = Object.assign({}, current, changes);
  const row = h.map(function (k) { return toCell_(merged[k]); });
  sh.getRange(current._row, 1, 1, h.length).setValues([row]);
  invalidate_(tab);
  return merged;
}

/** Sequential IDs like CEN-00001, stored in script properties. Call inside a lock. */
function nextId_(prefix) {
  const key = 'seq_' + prefix;
  const n = Number(props_().getProperty(key) || '0') + 1;
  props_().setProperty(key, String(n));
  return prefix + '-' + pad_(n, 5);
}

function clean_(o) {
  const c = Object.assign({}, o);
  delete c._row;
  return c;
}

/* ---------- Settings (key/value) ---------- */

function getSettingsMap_() {
  const m = {};
  readAll_('Settings').forEach(function (r) { m[r.key] = r.value; });
  return m;
}

function setSetting_(key, value) {
  const rows = readAll_('Settings');
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].key === key) { updateRow_('Settings', rows[i], { value: value }); return; }
  }
  insertRow_('Settings', { key: key, value: value });
}

/* ---------- Audit ---------- */

function audit_(userEmail, action, entity, recordId, summary, changes) {
  insertRow_('AuditLog', {
    id: Utilities.getUuid().slice(0, 13),
    at: nowIso_(),
    user_email: userEmail || '',
    action: action,
    entity: entity || '',
    record_id: recordId || '',
    summary: summary || '',
    changes: changes ? JSON.stringify(changes) : ''
  });
}
