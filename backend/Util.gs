/** CohortEngine — small helpers. */

function props_() { return PropertiesService.getScriptProperties(); }

function prop_(key, required) {
  const v = props_().getProperty(key);
  if (required && !v) throw err_('config', 'Missing script property "' + key + '". See docs/SETUP.md.');
  return v;
}

function err_(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

function nowIso_() { return new Date().toISOString(); }

function isTrue_(v) {
  return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1' || v === 'Y' || v === 'yes';
}

function splitIds_(v) {
  return String(v || '').split(',').map(function (s) { return s.trim(); }).filter(String);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function pad_(n, width) {
  let s = String(n);
  while (s.length < width) s = '0' + s;
  return s;
}
