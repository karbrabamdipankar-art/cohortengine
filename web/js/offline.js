// Offline support for the field: keeps a copy of the day board / training days on the device,
// queues attendance, check-in, photos and daily reports while offline, and sends them in order
// when the connection is back. Everything lives in IndexedDB ("ce-offline").

const DB_NAME = 'ce-offline';
export const CACHEABLE = ['meta.get', 'sessions.day', 'session.detail'];
export const QUEUEABLE = ['attendance.save', 'report.save', 'photo.upload', 'checkin'];
const LABEL = { 'attendance.save': 'Attendance', 'report.save': 'Daily report', 'photo.upload': 'Class photo', checkin: 'Check-in / out' };

let dbp = null, user = sessionStorage.getItem('ce_offline_user') || '', send = null, syncing = false, lastError = '';
const listeners = new Set();

function db() {
  if (!dbp) dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('cache'); r.result.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
async function run(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
  });
}
const cacheKey = (action, payload) => user + '|' + action + '|' + JSON.stringify(payload || {});
export const cacheGet = (action, payload) => run('cache', 'readonly', (s) => s.get(cacheKey(action, payload))).catch(() => undefined);
export const cachePut = (action, payload, data) => run('cache', 'readwrite', (s) => s.put({ data, at: new Date().toISOString() }, cacheKey(action, payload))).catch(() => {});
const outboxAll = () => run('outbox', 'readonly', (s) => s.getAll()).then((a) => a || []).catch(() => []);

/** Called by api.js once: how to send a request for real, and who is signed in. */
export function init(opts) { send = opts.send; }
export function setUser(email) {
  user = String(email || '').toLowerCase();
  if (user) sessionStorage.setItem('ce_offline_user', user); else sessionStorage.removeItem('ce_offline_user');
  notify(); if (user) flush();
}

export async function clearCache() { try { await run('cache', 'readwrite', (s) => s.clear()); } catch (_) { /* ignore */ } }

/** Apply a queued change to the saved training-day record so the screen (and a later reopen) shows it. */
function patchDetail(action, p, d) {
  const now = new Date().toISOString();
  d = JSON.parse(JSON.stringify(d));
  if (action === 'attendance.save') d.attendance = { ...p.marks };
  if (action === 'report.save') d.report = { ...(d.report || {}), units_covered: p.units_covered, summary: p.summary, issues: p.issues, materials: p.materials, submitted_at: p.submit ? now : (d.report?.submitted_at || '') };
  if (action === 'photo.upload') d.photos = [...(d.photos || []), { id: 'local-' + p.client_ref, thumb: p.thumb, taken_at: p.taken_at || now, distance_m: '', uploaded_by: user, pending: true }];
  if (action === 'checkin') d.checkin = p.mode === 'out' ? { ...(d.checkin || {}), check_out_at: p.at || now, check_out_distance_m: '' } : { check_in_at: p.at || now, check_in_distance_m: '' };
  d._queued = true;
  return d;
}

/** Queue a field action. Returns the updated training-day record when there is one on the device. */
export async function enqueue(action, payload) {
  const cached = await cacheGet('session.detail', { session_id: payload.session_id });
  const label = cached ? `${LABEL[action]} · ${cached.data.batch.code} day ${cached.data.session.day_no}` : LABEL[action];
  await run('outbox', 'readwrite', (s) => s.add({ action, payload, user, label, at: new Date().toISOString(), error: '' }));
  notify();
  if (!cached) { const e = new Error('Saved on this device. It will be sent when you are back online.'); e.code = 'queued'; throw e; }
  const d = patchDetail(action, payload, cached.data);
  await cachePut('session.detail', { session_id: payload.session_id }, d);
  return d;
}

/** Send queued items in order. Stops at the first network failure; items the server refuses are kept for review. */
export async function flush() {
  if (syncing || !send || !user || !navigator.onLine) return;
  syncing = true; lastError = ''; notify();
  try {
    const items = (await outboxAll()).filter((i) => i.user === user && !i.error).sort((a, b) => a.id - b.id);
    for (const it of items) {
      let res;
      try { res = await send(it.action, it.payload); } catch (_) { lastError = 'network'; break; }
      if (res.ok) {
        await run('outbox', 'readwrite', (s) => s.delete(it.id));
        if (res.data && res.data.session) await cachePut('session.detail', { session_id: it.payload.session_id }, res.data);
      } else if (res.error?.code === 'session') { lastError = 'session'; break; }
      else await run('outbox', 'readwrite', (s) => s.put({ ...it, error: res.error?.message || 'Refused by the server' }));
    }
  } finally {
    syncing = false;
    notify();
    if (!lastError) window.dispatchEvent(new CustomEvent('ce:synced'));
  }
}

export async function status() {
  const mine = (await outboxAll()).filter((i) => i.user === user);
  return { online: navigator.onLine, syncing, pending: mine.filter((i) => !i.error).length, failed: mine.filter((i) => i.error), needsSignIn: lastError === 'session', items: mine };
}
export function subscribe(fn) { listeners.add(fn); notify(); return () => listeners.delete(fn); }
async function notify() { if (!listeners.size) return; const s = await status(); listeners.forEach((fn) => fn(s)); }

export async function retry(id) { const all = await outboxAll(); const it = all.find((i) => i.id === id); if (it) await run('outbox', 'readwrite', (s) => s.put({ ...it, error: '' })); flush(); }
export async function discard(id) { await run('outbox', 'readwrite', (s) => s.delete(id)); notify(); }

window.addEventListener('online', () => { notify(); flush(); });
window.addEventListener('offline', () => notify());
setInterval(() => { if (navigator.onLine) flush(); }, 60000);
