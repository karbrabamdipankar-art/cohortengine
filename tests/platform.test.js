// Tests build/CohortEngine.gs (shared core + Google adapter) against in-memory fakes of Apps Script services.
//   powershell -File tools\build.ps1 ; node tests/platform.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

let idn = 0;
const uid = () => 'id' + (++idn);
function Range(sh, r, c, nr, nc) {
  return {
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => ((sh.cells[r - 1 + i] || [])[c - 1 + j] ?? ''))),
    setValues: (vals) => vals.forEach((row, i) => row.forEach((v, j) => { (sh.cells[r - 1 + i] = sh.cells[r - 1 + i] || [])[c - 1 + j] = typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v; })),
    setNumberFormat() { return this; }, setFontWeight() { return this; }, setBackground() { return this; }
  };
}
function Sheet(name) {
  const sh = {
    name, cells: [], maxCols: 26,
    getLastRow: () => { let n = 0; sh.cells.forEach((row, i) => { if (row && row.some((v) => v !== '' && v !== undefined)) n = i + 1; }); return n; },
    getLastColumn: () => Math.max(0, ...sh.cells.map((row) => (row ? row.reduce((m, v, j) => (v !== '' && v !== undefined ? j + 1 : m), 0) : 0))),
    getMaxRows: () => 1000, getMaxColumns: () => sh.maxCols, insertColumnsAfter: (a, n) => { sh.maxCols += n; },
    getRange: (r, c, nr = 1, nc = 1) => { if (c + nc - 1 > sh.maxCols) throw new Error('range beyond columns in ' + name); return Range(sh, r, c, nr, nc); },
    setFrozenRows() {}, getName: () => name
  };
  return sh;
}
const ss = { sheets: [Sheet('Sheet1')], getId: () => 'SS1', getUrl: () => 'https://sheet',
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; },
  insertSheet(n) { const s = Sheet(n); this.sheets.push(s); return s; }, getSheets() { return this.sheets; },
  deleteSheet(s) { this.sheets = this.sheets.filter((x) => x !== s); } };
const folders = {};
const driveFiles = {};
function Folder(name) {
  const f = { id: uid(), name, kids: [], getId: () => f.id, getUrl: () => 'https://drive/' + f.id,
    createFolder(n) { const k = Folder(n); f.kids.push(k); folders[k.id] = k; return k; },
    getFoldersByName(n) { const m = f.kids.filter((k) => k.name === n); let i = 0; return { hasNext: () => i < m.length, next: () => m[i++] }; },
    createFile(blob) { const id = uid(); driveFiles[id] = { blob, folder: f }; return { getId: () => id }; },
    getFiles() { return { hasNext: () => false }; } };
  return f;
}
const toSigned = (b) => (b << 24) >> 24;
const props = {}; const cache = {};
let fetchPayload = null;
const ctx = {
  console, JSON, Date, Math, Object, Array, String, Number, Error, isNaN, encodeURIComponent,
  SpreadsheetApp: { create: () => ss, openById: () => ss },
  DriveApp: {
    createFolder: (n) => { const f = Folder(n); folders[f.id] = f; return f; },
    getFolderById: (id) => folders[id],
    getFileById: (id) => (driveFiles[id] ? { getBlob: () => driveFiles[id].blob } : { moveTo() {}, makeCopy() {} })
  },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); } }) },
  CacheService: { getScriptCache: () => ({ put: (k, v) => { cache[k] = v; }, get: (k) => cache[k] ?? null, remove: (k) => { delete cache[k]; } }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Utilities: {
    getUuid: () => nodeCrypto.randomUUID(),
    formatDate: () => '2026-11-27',
    computeHmacSha256Signature: (msg, key) => [...nodeCrypto.createHmac('sha256', key).update(msg).digest()].map(toSigned),
    base64EncodeWebSafe: (bytes) => Buffer.from(bytes.map((b) => b & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    base64DecodeWebSafe: (s) => [...Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')].map(toSigned),
    base64Decode: (s) => [...Buffer.from(s, 'base64')].map(toSigned),
    base64Encode: (bytes) => Buffer.from(bytes.map((b) => b & 255)).toString('base64'),
    newBlob: (x, mime, name) => ({
      name, mime,
      getBytes: () => (Array.isArray(x) ? x : [...Buffer.from(String(x), 'utf8')].map(toSigned)),
      getDataAsString: () => Buffer.from(x.map((b) => b & 255)).toString('utf8')
    })
  },
  Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
  UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(fetchPayload) }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => s }) },
  Logger: { log: () => {} }, ScriptApp: {}
};
vm.createContext(ctx);
const code = fs.readFileSync(path.join(__dirname, '..', 'build', 'CohortEngine.gs'), 'utf8');
vm.runInContext(code + '\n;this.__t={setup,doPost,GP,reset:()=>{GP_CACHE={};}};', ctx);
const T = ctx.__t;

// Simulate a Phase 0 spreadsheet: Projects tab without the new course_ids column, one project row.
const old = ss.insertSheet('Projects');
const oldHead = ['id', 'code', 'name', 'status', 'created_at', 'created_by', 'updated_at', 'updated_by', 'is_deleted'];
old.cells.push(oldHead, ['PRJ-00001', 'JRP-2026', 'Job Readiness', 'Approved', '', '', '', '', 'FALSE']);
props.seq_PRJ = '1';

props.ADMIN_EMAIL = 'Boss@Example.com'; props.GOOGLE_CLIENT_ID = 'CID';
T.setup();
T.reset();
T.setup(); // re-run is safe
const projHead = old.cells[0];
ok(projHead.includes('course_ids') && projHead.slice(0, oldHead.length).join() === oldHead.join(), 'Projects tab extended, old columns kept');
ok(old.getLastRow() === 2, 'existing project kept, not re-seeded');
ok(old.cells[1][projHead.indexOf('course_ids')] === 'CRS-00001', 'existing JRP-2026 linked to new course');
ok(['Courses', 'Trainers', 'Students', 'Batches', 'BatchStudents', 'Sessions', 'Attendance', 'Holidays'].every((t) => ss.getSheetByName(t)), 'new tabs created');
ok(props.ENC_KEY && props.ENC_KEY.length > 30, 'encryption key created');

// Crypto round-trip and tamper detection
const enc = T.GP.crypto.encrypt('1234 5678 9012 ₹');
ok(/^v1\.[0-9a-f]{32}\.[A-Za-z0-9_\-=]+\.[A-Za-z0-9_\-]{22}$/.test(enc) && !enc.includes('1234'), 'ciphertext format, no plaintext');
ok(T.GP.crypto.decrypt(enc) === '1234 5678 9012 ₹', 'decrypt round-trip (incl. unicode)');
ok(T.GP.crypto.encrypt('same') !== T.GP.crypto.encrypt('same'), 'random nonce per encryption');
const parts = enc.split('.'); parts[2] = parts[2].slice(0, -2) + (parts[2].endsWith('A') ? 'B' : 'A') + parts[2].slice(-1);
let threw = false; try { T.GP.crypto.decrypt(parts.join('.')); } catch (e) { threw = /integrity/.test(e.message); }
ok(threw, 'tampered value rejected');
const savedKey = props.ENC_KEY; props.ENC_KEY = 'wrong-key';
threw = false; try { T.GP.crypto.decrypt(enc); } catch (e) { threw = true; }
props.ENC_KEY = savedKey;
ok(threw, 'wrong key cannot decrypt');

// End-to-end through doPost
const post = (body) => { T.reset(); return JSON.parse(T.doPost({ postData: { contents: JSON.stringify(body) } })); };
fetchPayload = { aud: 'CID', email: 'boss@example.com', email_verified: 'true', exp: String(Date.now() / 1000 + 600) };
const tok = post({ action: 'auth.login', payload: { idToken: 'x' } }).data.token;
ok(!!tok, 'login through doPost');
const meta = post({ action: 'meta.get', token: tok }).data;
ok(/^\d+\.\d+\.\d+$/.test(meta.version) && meta.courses.length === 1, 'meta has version + course');
const st = post({ action: 'entity.save', token: tok, payload: { entity: 'students', record: { name: 'Asha', phone: '9876543210', id_number: '1234 5678 9012', centre_id: meta.centres[0].id } } });
ok(st.ok && st.data.id_number_masked === 'XXXX XXXX 9012', 'student saved via Sheets');
const sheetRow = ss.getSheetByName('Students').cells[1];
const head = ss.getSheetByName('Students').cells[0];
ok(String(sheetRow[head.indexOf('id_number_enc')]).startsWith('v1.') && !sheetRow.join('|').includes('123456789012'), 'sheet holds only ciphertext');
ok(post({ action: 'secret.reveal', token: tok, payload: { entity: 'students', id: st.data.id, field: 'id_number' } }).data.value === '123456789012', 'reveal decrypts from sheet');
const b = post({ action: 'entity.save', token: tok, payload: { entity: 'batches', record: { project_id: meta.projects[0].id, course_id: meta.courses[0].id, centre_id: meta.centres[0].id, start_date: '2026-12-01' } } });
ok(b.ok && /^JRP-2026-[A-Z]{3}-01$/.test(b.data.code), 'batch via Sheets: ' + (b.data && b.data.code));
const g = post({ action: 'batch.generate', token: tok, payload: { batch_id: b.data.id } });
ok(g.ok && g.data.sessions.length === 14, '14 sessions written to Sessions tab');
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 250, 0xff, 0xd9]).toString('base64');
const fid = T.GP.drive.saveFile(['Centres', 'SHL', 'Batches', 'X', 'Photos', '2026-12-01'], 'p.jpg', 'image/jpeg', jpeg);
ok(driveFiles[fid] && driveFiles[fid].blob.name === 'p.jpg' && driveFiles[fid].folder.name === '2026-12-01', 'photo saved into dated Drive folder');
ok(T.GP.drive.readFile(fid) === jpeg, 'photo read back byte-for-byte');
ok(post({ action: 'nope', token: tok }).error.code === 'bad_request', 'unknown action');
ok(JSON.parse(T.doPost({ postData: { contents: '{bad' } })).error.code === 'bad_request', 'bad JSON handled');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
