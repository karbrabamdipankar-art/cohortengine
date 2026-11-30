// Tests for the shared core (web/js/core.gen.js) using an in-memory platform.
//   node tests/core.test.mjs
import { ce_handle, ce_seed, CE_SCHEMA } from '../web/js/core.gen.js';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

function memoryPlatform() {
  const tables = {}; Object.keys(CE_SCHEMA).forEach((t) => { tables[t] = []; });
  const seq = {}; const sessions = {}; let clock = Date.UTC(2026, 11, 1, 9, 0, 0); let n = 0;
  return {
    tables,
    store: {
      all: (t) => tables[t],
      insert: (t, o) => { tables[t].push({ ...o }); return o; },
      insertMany: (t, os) => os.forEach((o) => tables[t].push({ ...o })),
      update: (t, row, ch) => { const r = tables[t].find((x) => x === row) || tables[t].find((x) => x.id === row.id && x.key === row.key); Object.assign(r, ch); return { ...r }; },
      nextId: (p) => { seq[p] = (seq[p] || 0) + 1; return p + '-' + String(seq[p]).padStart(5, '0'); }
    },
    now: () => new Date(clock += 1000).toISOString(),
    uuid: () => 'u' + (++n) + 'xxxxxxxxxxxxxxxx',
    crypto: { encrypt: (s) => 'enc:' + Buffer.from(s).toString('base64'), decrypt: (b) => Buffer.from(b.slice(4), 'base64').toString() },
    drive: {
      ensureFolder: (path) => 'folder:' + path.join('/'),
      files: {},
      saveFile(path, name, mime, b64) { const id = 'file' + (++n); this.files[id] = { path: path.join('/'), name, b64 }; return id; },
      readFile(id) { return this.files[id].b64; },
      saveHtmlAsPdf(path, name, html) { const id = 'pdf' + (++n); this.files[id] = { path: path.join('/'), name, b64: 'PDF:' + html.length }; return id; }
    },
    setClock: (iso) => { clock = Date.parse(iso); },
    sessions: { create: (d) => { const t = 't' + (++n); sessions[t] = d; return t; }, get: (t) => sessions[t] || null, remove: (t) => { delete sessions[t]; } },
    verifyLogin: (p) => ({ email: p.email, picture: '' }),
    mail: { outbox: [], left: 100, send(o) { if (/fail/.test(o.to)) throw new Error('Invalid email'); this.outbox.push(o); this.left--; }, quota() { return this.left; } },
    lock: (fn) => fn()
  };
}

const P = memoryPlatform();
const added = ce_seed(P, {
  adminEmail: 'boss@x.com', adminName: 'Boss',
  demoUsers: [
    { name: 'Manager', email: 'mgr@x.com', role: 'centre_manager', centres: ['SHL'] },
    { name: 'Trainer A', email: 'ta@x.com', role: 'trainer', centres: ['SHL'], trainer: true },
    { name: 'Trainer B', email: 'tb@x.com', role: 'trainer', centres: ['TUR'], trainer: true },
    { name: 'Couns', email: 'c@x.com', role: 'counsellor', centres: ['SHL'] },
    { name: 'View', email: 'v@x.com', role: 'viewer', centres: ['TUR'] },
    { name: 'Acc', email: 'acc@x.com', role: 'accounts', centres: ['SHL'] },
    { name: 'Founder', email: 'ceo@x.com', role: 'founder_ceo' }
  ]
});
ok(added.includes('course JRES-15') && added.includes('project JRP-2026'), 'seed adds course + project');
ok(ce_seed(P, { adminEmail: 'boss@x.com' }).length === 0, 'seed is idempotent');

const call = (token, action, payload) => ce_handle(P, { action, token, payload });
const login = (email) => call(null, 'auth.login', { email }).data.token;
const A = login('boss@x.com'), M = login('mgr@x.com'), TA = login('ta@x.com'), TB = login('tb@x.com'), C = login('c@x.com'), V = login('v@x.com'), AC = login('acc@x.com'), F = login('ceo@x.com');

const meta = call(A, 'meta.get').data;
const shl = meta.centres.find((c) => c.code === 'SHL'), tur = meta.centres.find((c) => c.code === 'TUR');
const prj = meta.projects[0], crs = meta.courses[0];
ok(prj.course_ids === crs.id, 'project linked to course');
const course = call(A, 'entity.get', { entity: 'courses', id: crs.id }).data;
ok(JSON.parse(course.units).length === 15 && JSON.parse(course.kit_items).length === 9, 'course has 15 units, 9 kit lines');
ok(meta.lists.some((l) => l.list_name === 'category'), 'new lists seeded');

// Students + encryption
const s1 = call(A, 'entity.save', { entity: 'students', record: { name: 'Asha', phone: '98765 43210', gender: 'Female', ee_reg_no: 'EE/1', id_type: 'Aadhaar', id_number: '1234 5678 9012', centre_id: shl.id, project_id: prj.id } });
ok(s1.ok && s1.data.id_number_masked === 'XXXX XXXX 9012' && !('id_number_enc' in s1.data) && !('id_number' in s1.data), 'student saved, ID masked, cipher hidden');
ok(P.tables.Students[0].id_number_enc.startsWith('enc:'), 'ID stored encrypted');
ok(s1.data.status === 'Registered' && s1.data.phone === '9876543210', 'status default + phone digits');
ok(call(A, 'secret.reveal', { entity: 'students', id: s1.data.id, field: 'id_number' }).data.value === '123456789012', 'admin can reveal');
ok(call(C, 'secret.reveal', { entity: 'students', id: s1.data.id, field: 'id_number' }).error.code === 'forbidden', 'counsellor cannot reveal');
ok(P.tables.AuditLog.some((a) => a.action === 'reveal'), 'reveal is audited');
const keep = call(A, 'entity.save', { entity: 'students', record: { id: s1.data.id, notes: 'x', id_number: '' } });
ok(keep.data.id_number_masked === 'XXXX XXXX 9012', 'empty secret keeps existing');
ok(call(A, 'entity.save', { entity: 'students', record: { name: 'Dup', phone: '9999999999', ee_reg_no: 'ee/1' } }).error.code === 'validation', 'duplicate EE reg no rejected');
ok(call(M, 'entity.save', { entity: 'students', record: { name: 'X', phone: '9000000009', centre_id: tur.id } }).error.code === 'forbidden', 'manager cannot add student to other centre');
const s2 = call(M, 'entity.save', { entity: 'students', record: { name: 'Bina', phone: '9000000002', centre_id: shl.id, project_id: prj.id } }).data;
const s3 = call(A, 'entity.save', { entity: 'students', record: { name: 'Chen', phone: '9000000003', centre_id: shl.id, project_id: prj.id } }).data;
ok(call(V, 'entity.list', { entity: 'students' }).data.length === 0, 'TUR viewer sees no SHL students');

// Import
const rep = call(A, 'students.import', { rows: [
  { name: 'Imp One', phone: '9111111111', ee_reg_no: 'EE/9' },
  { name: 'Imp Dup', phone: '98765-43210' },
  { name: '', phone: '9222222222' },
  { name: 'Imp Two', phone: '9111111111' },
  { name: 'Imp Three', phone: '9333333333', id_number: '5555 6666 7777' }
], defaults: { centre_id: shl.id, project_id: prj.id } }).data;
ok(rep.valid === 2 && rep.duplicates.length === 2 && rep.errors.length === 1 && rep.inserted.length === 0, 'import dry run report');
const rep2 = call(A, 'students.import', { rows: [{ name: 'Imp One', phone: '9111111111' }, { name: 'Imp Three', phone: '9333333333', id_number: '555566667777' }], defaults: { centre_id: shl.id, project_id: prj.id }, commit: true }).data;
ok(rep2.inserted.length === 2 && P.tables.Students.find((s) => s.name === 'Imp Three').id_number_masked === 'XXXX XXXX 7777', 'import commit encrypts IDs');

// Batches
const trA = meta.trainers.find((t) => t.name === 'Trainer A');
const b1 = call(A, 'entity.save', { entity: 'batches', record: { project_id: prj.id, course_id: crs.id, centre_id: shl.id, start_date: '2026-12-01', lead_trainer_id: trA.id, start_time: '10:00', end_time: '16:00' } });
ok(b1.ok && b1.data.code === 'JRP-2026-SHL-01' && b1.data.status === 'Planned' && b1.data.capacity === '20', 'batch code/status/capacity');
ok(b1.data.drive_folder_id === 'folder:Centres/SHL/Batches/JRP-2026-SHL-01', 'batch drive folder');
call(A, 'entity.save', { entity: 'holidays', record: { date: '2026-12-12', name: 'Test holiday', centre_id: shl.id } });
const g = call(A, 'batch.generate', { batch_id: b1.data.id }).data;
ok(g.sessions.length === 14 && g.skipped.length === 1, '14 days, holiday skipped');
ok(!g.sessions.some((s) => new Date(s.date + 'T00:00:00Z').getUTCDay() === 0), 'no Sundays');
ok(g.sessions.flatMap((s) => s.planned_units.split(',').filter(Boolean)).length === 15, 'all 15 units planned');
ok(g.batch.end_date === g.sessions[13].date, 'end date set from schedule');
const en = call(A, 'batch.enroll', { batch_id: b1.data.id, student_ids: [s1.data.id, s2.id, s3.id] });
ok(en.ok && en.data.students.length === 3 && en.data.batch.status === 'Enrolling', 'enroll 3, batch Enrolling');
ok(P.tables.Students.find((s) => s.id === s2.id).status === 'Enrolled', 'student status Enrolled');
const b2 = call(A, 'entity.save', { entity: 'batches', record: { project_id: prj.id, course_id: crs.id, centre_id: shl.id, start_date: '2026-12-10', end_date: '2026-12-24', capacity: '2' } }).data;
ok(b2.code === 'JRP-2026-SHL-02', 'second batch code');
ok(/overlapping/.test(call(A, 'batch.enroll', { batch_id: b2.id, student_ids: [s1.data.id] }).error.message), 'overlap rejected');
const imp = P.tables.Students.filter((s) => s.name.startsWith('Imp')).map((s) => s.id);
ok(call(A, 'batch.enroll', { batch_id: b2.id, student_ids: imp.concat([P.tables.Students.find((s) => s.name === 'Asha').id]).slice(0, 2).concat(['x']) }).error, 'bad id rejected');
const cap = call(A, 'batch.enroll', { batch_id: b2.id, student_ids: [imp[0], imp[1], s1.data.id] });
ok(cap.error && cap.error.code !== undefined, 'capacity or overlap blocks');
ok(call(A, 'batch.unenroll', { batch_id: b1.data.id, student_id: s3.id, mode: 'dropout' }).error.code === 'validation', 'dropout needs reason');
const dr = call(A, 'batch.unenroll', { batch_id: b1.data.id, student_id: s3.id, mode: 'dropout', reason: 'Health' }).data;
ok(dr.students.find((x) => x.student_id === s3.id).status === 'dropped' && P.tables.Students.find((s) => s.id === s3.id).status === 'Dropped out', 'dropout recorded');

// Trainer visibility
ok(call(TA, 'entity.list', { entity: 'batches' }).data.length === 1, 'trainer A sees own batch');
ok(call(TA, 'entity.list', { entity: 'students' }).data.length === 3, 'trainer A sees students of own batch');
ok(call(TB, 'entity.list', { entity: 'batches' }).data.length === 0, 'trainer B sees none');
ok(call(TB, 'batch.detail', { id: b1.data.id }).error.code === 'not_found', 'trainer B cannot open batch');
ok(call(TA, 'entity.save', { entity: 'batches', record: { id: b1.data.id, notes: 'x' } }).error.code === 'forbidden', 'trainer cannot edit batch');
ok(call(TA, 'meta.get').data.trainer_id === trA.id, 'meta gives trainer id');

// Session edit + delete guards
const ses = g.sessions[0];
ok(call(A, 'session.update', { session_id: ses.id, notes: 'Orientation' }).data.notes === 'Orientation', 'session update');
ok(call(A, 'entity.delete', { entity: 'students', id: s1.data.id }).error.code === 'validation', 'cannot delete enrolled student');

// ---------- 1b: daily training ----------
P.setClock('2026-12-01T05:00:00Z'); // 10:30 IST on day 1
call(A, 'entity.save', { entity: 'centres', record: { id: shl.id, lat: '25.5788', lng: '91.8933' } });
const day = call(TA, 'sessions.day', {}).data;
ok(day.date === '2026-12-01' && day.sessions.length === 1 && day.sessions[0].roster_count === 3, 'trainer sees today’s session; a student who left on this very day is still on its roster');
ok(call(TB, 'sessions.day', {}).data.sessions.length === 0, 'other trainer sees nothing');
const sid = day.sessions[0].session.id;
const det = call(TA, 'session.detail', { session_id: sid }).data;
ok(det.can_record && det.course.units.length === 15 && det.photos_min === 2, 'session detail');
const rosterIds = det.roster.map((r) => r.student_id);
const marks = {}; rosterIds.forEach((id, i) => { marks[id] = i === 0 ? 'A' : 'P'; });
const saved = call(TA, 'attendance.save', { session_id: sid, marks });
ok(saved.ok && Object.keys(saved.data.attendance).length === rosterIds.length, 'attendance saved');
ok(saved.data.session.status === 'Held' && P.tables.Batches.find((b) => b.id === b1.data.id).status === 'Running', 'day Held, batch Running');
ok(P.tables.Students.find((s) => s.id === rosterIds[1]).status === 'In training', 'student In training');
ok(call(TA, 'attendance.save', { session_id: sid, marks: { [imp[0]]: 'P' } }).error.code === 'validation', 'student not in batch rejected');
ok(call(TA, 'attendance.save', { session_id: sid, marks: { [rosterIds[0]]: 'X' } }).error.code === 'validation', 'bad status rejected');
const day2 = g.sessions[1].id;
ok(/future/.test(call(TA, 'attendance.save', { session_id: day2, marks: { [rosterIds[0]]: 'P' } }).error.message), 'future day rejected');
ok(call(TB, 'attendance.save', { session_id: sid, marks }).error.code === 'not_found', 'other trainer cannot mark');
ok(call(V, 'attendance.save', { session_id: sid, marks }).error.code === 'forbidden', 'viewer cannot mark');
const ci = call(TA, 'checkin', { session_id: sid, lat: 25.5790, lng: 91.8935, accuracy: 20 });
ok(ci.ok && Number(ci.data.checkin.check_in_distance_m) < 50, 'check-in near centre: ' + (ci.data && ci.data.checkin.check_in_distance_m) + ' m');
ok(/Already/.test(call(TA, 'checkin', { session_id: sid, lat: 1, lng: 1 }).error.message), 'double check-in rejected');
ok(call(TA, 'checkin', { session_id: sid, mode: 'out', lat: 25.5, lng: 91.9 }).data.checkin.check_out_at !== '', 'check-out');
ok(/summary/.test(call(TA, 'report.save', { session_id: sid, units_covered: '1,2', submit: true }).error.message), 'submit needs summary');
const rp = call(TA, 'report.save', { session_id: sid, units_covered: '1, 2', summary: 'Covered units 1 and 2', issues: '', submit: true }).data;
ok(rp.report.submitted_at && rp.report.units_covered === '1,2', 'report submitted');
const ph = call(TA, 'photo.upload', { session_id: sid, data: 'QUJD', thumb: 'data:image/jpeg;base64,AA', caption: 'Group', lat: 25.5788, lng: 91.8933 }).data;
ok(ph.photos.length === 1 && ph.photos[0].distance_m === 0, 'photo uploaded with distance 0');
ok(P.drive.files[P.tables.Photos[0].file_id].path === 'Centres/SHL/Batches/JRP-2026-SHL-01/Photos/2026-12-01', 'photo stored in batch/date folder');
ok(call(TA, 'photo.get', { photo_id: ph.photos[0].id }).data.data === 'QUJD', 'photo.get returns file');
ok(call(TB, 'photo.get', { photo_id: ph.photos[0].id }).error.code === 'not_found', 'other trainer cannot fetch photo');
const sum = call(A, 'sessions.day', { date: '2026-12-01' }).data.sessions[0];
ok(sum.photos === 1 && sum.report_submitted && sum.checked_in && sum.present === rosterIds.length - 1, 'day summary counts');
P.setClock('2026-12-04T05:00:00Z'); // three days later
ok(/Centre Manager/.test(call(TA, 'attendance.save', { session_id: sid, marks: { [rosterIds[0]]: 'P' } }).error.message), 'trainer locked out of old day');
ok(call(TA, 'session.detail', { session_id: sid }).data.can_record === false, 'detail shows locked');
const fix = call(M, 'attendance.save', { session_id: sid, marks: { [rosterIds[0]]: 'L' } });
ok(fix.ok && fix.data.attendance[rosterIds[0]] === 'L', 'manager corrects old day');
ok(P.tables.AuditLog.some((a) => a.entity === 'attendance' && /changed/.test(a.summary)), 'correction audited with change');
ok(/training day itself/.test(call(TA, 'checkin', { session_id: sid }).error.message), 'no check-in on another day');
const reg = call(A, 'batch.register', { batch_id: b1.data.id }).data;
ok(reg.sessions.length === 14 && reg.students.every((r) => r.pct === 100) && reg.min_pct === 80, 'register: everyone 100% after correction');

// ---------- 1c: kits, stock, external results, support, follow-ups ----------
const kb = call(AC, 'kit.batch', { batch_id: b1.data.id }).data;
ok(kb.kit.length === 9 && kb.students.length === 3 && kb.can_issue && kb.stock.every((s) => s.balance === 0), 'kit view: 9 items, no stock yet');
const noStock = call(AC, 'kit.issue', { batch_id: b1.data.id, student_ids: [s1.data.id] });
ok(noStock.error.code === 'stock' && /Bookmark \(have 0, need 2\)/.test(noStock.error.message), 'issue blocked without stock');
ok(call(TA, 'stock.move', { centre_id: shl.id, items: [{ name: 'Pen', qty: 5 }] }).error.code === 'forbidden', 'trainer cannot receive stock');
const kitNames = kb.kit.map((k) => k.name);
const recv = call(AC, 'stock.move', { centre_id: shl.id, type: 'received', items: kitNames.map((n) => ({ name: n, qty: 40 })), note: 'Delivery 1' });
ok(recv.ok && recv.data.balances.find((b) => b.item === 'Bookmark').balance === 40, 'accounts receives stock');
ok(call(AC, 'stock.move', { centre_id: tur.id, items: [{ name: 'Pen', qty: 1 }] }).error.code === 'validation', 'accounts cannot stock a centre outside its list');
ok(/Explain/.test(call(AC, 'stock.move', { centre_id: shl.id, type: 'adjustment', items: [{ name: 'Pen', qty: -1 }] }).error.message), 'adjustment needs note');
ok(/Signature missing/.test(call(AC, 'kit.issue', { batch_id: b1.data.id, student_ids: [s1.data.id], ack_type: 'signature' }).error.message), 'signature required when chosen');
const sig = call(AC, 'kit.issue', { batch_id: b1.data.id, student_ids: [s1.data.id], ack_type: 'signature', ack_data: 'data:image/png;base64,AAAA' }).data;
ok(sig.students.find((s) => s.student_id === s1.data.id).kit.status === 'issued' && sig.stock.find((s) => s.name === 'Bookmark').balance === 38, 'kit issued with signature, stock reduced');
ok(/already received/.test(call(AC, 'kit.issue', { batch_id: b1.data.id, student_ids: [s1.data.id] }).error.message), 'no double issue');
ok(/one student/.test(call(AC, 'kit.issue', { batch_id: b1.data.id, student_ids: [s2.id, s3.id], ack_type: 'signature', ack_data: 'data:image/png;base64,A' }).error.message), 'signature is per student');
call(AC, 'kit.issue', { batch_id: b1.data.id, student_ids: [s2.id] });
const ni = call(AC, 'kit.notIssued', { batch_id: b1.data.id, student_id: s3.id, reason: 'Dropped out before kit day' }).data;
ok(ni.students.find((s) => s.student_id === s3.id).kit.status === 'not_issued', 'not-issued reason recorded');
ok(call(TB, 'kit.batch', { batch_id: b1.data.id }).error.code === 'forbidden' && call(TA, 'kit.batch', { batch_id: b1.data.id }).error.code === 'forbidden' && call(M, 'stock.move', { centre_id: shl.id, items: [{ name: 'Pen', qty: 1 }] }).error.code === 'forbidden', 'trainers and centre managers have no kits & inventory access');

const ext = call(A, 'external.batch', { batch_id: b1.data.id }).data;
ok(ext.items.length === 2 && ext.items[0].name === 'Job Affinity Test' && ext.items[1].kind === 'course', 'external items from course');
ok(call(A, 'external.save', { batch_id: b1.data.id, student_id: s1.data.id, kind: 'assessment', name: 'Unknown Test', status: 'Taken' }).error.code === 'validation', 'unknown external rejected');
ok(call(A, 'external.save', { batch_id: b1.data.id, student_id: s1.data.id, kind: 'assessment', name: 'Job Affinity Test', status: 'Passed' }).error.code === 'validation', 'bad status rejected');
const imp1 = call(A, 'external.import', { batch_id: b1.data.id, kind: 'assessment', name: 'Job Affinity Test', rows: [
  { phone: '9876543210', score: '72', result: 'Suitable', recommendation: 'Customer service' },
  { ee_reg_no: 'nope', name: 'Nobody' },
  { name: 'bina', score: '65' },
  { name: 'Bina', score: '66' },
  { student_id: s3.id, status: 'Maybe' }
] }).data;
ok(imp1.matched.length === 2 && imp1.unmatched.length === 1 && imp1.duplicates.length === 1 && imp1.errors.length === 1, 'import dry run report');
ok(!P.tables.ExternalResults.length, 'dry run saves nothing');
call(A, 'external.import', { batch_id: b1.data.id, kind: 'assessment', name: 'Job Affinity Test', rows: [{ phone: '9876543210', score: '72', result: 'Suitable' }], commit: true });
call(A, 'external.import', { batch_id: b1.data.id, kind: 'course', name: 'UNICEF Digital Productivity', rows: [{ name: 'Asha', completed: 'Yes', certificate_ref: 'UN-1' }], commit: true });
const ext2 = call(TA, 'external.batch', { batch_id: b1.data.id }).data.students.find((s) => s.student_id === s1.data.id).results;
ok(ext2['assessment|Job Affinity Test'].score === '72' && ext2['course|UNICEF Digital Productivity'].status === 'Completed', 'imported results visible to trainer');
ok(call(TA, 'external.save', { batch_id: b1.data.id, student_id: s2.id, kind: 'assessment', name: 'Job Affinity Test', status: 'Not taken', reason: 'Absent on test day' }).ok, 'trainer records not-taken reason');

const pl = call(A, 'people.log', { batch_id: b1.data.id }).data;
ok(pl.students.find((s) => s.student_id === s3.id).needs_followup, 'dropped student needs follow-up');
ok(call(TA, 'support.add', { batch_id: b1.data.id, student_id: s1.data.id, type: 'Job referral' }).error.code === 'forbidden', 'trainer cannot log placement support');
ok(call(M, 'support.add', { batch_id: b1.data.id, student_id: s1.data.id, type: 'Job referral', employer: 'ABC Ltd', details: 'Front desk role' }).data.students.find((s) => s.student_id === s1.data.id).support.length === 1, 'manager logs support');
ok(/outcome/.test(call(TA, 'followup.add', { batch_id: b1.data.id, student_id: s3.id, mode: 'Phone call' }).error.message), 'follow-up needs outcome');
ok(call(TA, 'followup.add', { batch_id: b1.data.id, student_id: s3.id, mode: 'Phone call', outcome: 'Got a job, will not return' }).data.students.find((s) => s.student_id === s3.id).followups.length === 1, 'trainer logs follow-up');

// ---------- 1d: Final Report ----------
const HTML = '<html>' + 'x'.repeat(600) + '</html>';
const rd = call(A, 'report.data', { batch_id: b1.data.id }).data;
ok(rd.students.length === 3 && rd.days.length === 14 && rd.course.units.length === 15, 'report data assembled');
ok(rd.summary.days_held === 1 && rd.summary.kits_issued === 2 && rd.summary.dropped === 1, 'summary: 1 day held, 2 kits, 1 dropout');
ok(rd.students.find((s) => s.student_id === s1.data.id).id_masked === 'XXXX XXXX 9012' && !JSON.stringify(rd).includes('123456789012'), 'report uses masked IDs only');
const failingKeys = rd.checks.filter((c) => c.level === 'required' && !c.ok).map((c) => c.key);
ok(failingKeys.includes('days') && failingKeys.includes('units') && failingKeys.includes('notes'), 'incomplete batch flagged: ' + failingKeys.join(','));
ok(call(M, 'report.file', { batch_id: b1.data.id, html: HTML }).error.code === 'incomplete', 'manager cannot file incomplete report');
ok(call(M, 'report.file', { batch_id: b1.data.id, html: HTML, override_reason: 'urgent' }).error.code === 'incomplete', 'only Super Admin may override');
ok(call(A, 'report.file', { batch_id: b1.data.id, html: HTML }).error.code === 'incomplete', 'admin needs a reason to override');
const f1 = call(A, 'report.file', { batch_id: b1.data.id, html: HTML, override_reason: 'Test filing' }).data;
ok(f1.report.report_no === 'FR-JRP-2026-SHL-01-v1' && /Filed with exceptions/.test(f1.report.exceptions), 'override filing recorded with exceptions');
ok(P.drive.files[f1.report.file_id].path === 'Centres/SHL/Batches/JRP-2026-SHL-01/Reports', 'PDF stored in batch Reports folder');
ok(call(A, 'report.file', { batch_id: b1.data.id, html: HTML, override_reason: 'again' }).data.report.version === 2, 'second filing is version 2');
ok(call(A, 'report.download', { report_id: f1.report.id }).data.name === 'FR-JRP-2026-SHL-01-v1.pdf', 'download');
ok(call(TA, 'report.data', { batch_id: b1.data.id }).error.code === 'forbidden', 'trainer has no report access');
ok(call(V, 'report.data', { batch_id: b1.data.id }).error.code === 'not_found', 'viewer of another centre cannot see it');
ok(call(M, 'report.submitted', { report_id: f1.report.id, submitted_on: '2026-12-05', submitted_to: 'DECT office' }).data.reports.find((r) => r.id === f1.report.id).submitted_to === 'DECT office', 'submission recorded');

// A complete one-day batch files cleanly without override.
P.setClock('2026-12-20T05:00:00Z');
const mini = call(A, 'entity.save', { entity: 'courses', record: { code: 'MINI', name: 'Mini', duration_days: '1', hours_per_day: '2', units: JSON.stringify([{ seq: 1, title: 'Intro' }]), kit_items: '[]', external_assessments: '[]', external_courses: '[]' } }).data;
const sx = call(A, 'entity.save', { entity: 'students', record: { name: 'Zed Complete', phone: '9555555555', ee_reg_no: 'EE/Z', centre_id: shl.id, project_id: prj.id } }).data;
const bm = call(A, 'entity.save', { entity: 'batches', record: { project_id: prj.id, course_id: mini.id, centre_id: shl.id, start_date: '2026-12-21', lead_trainer_id: trA.id } }).data;
call(A, 'batch.enroll', { batch_id: bm.id, student_ids: [sx.id] });
const gm = call(A, 'batch.generate', { batch_id: bm.id }).data;
ok(gm.sessions.length === 1 && gm.sessions[0].date === '2026-12-21', 'mini batch: one day (Monday)');
P.setClock('2026-12-21T06:00:00Z');
const ms = gm.sessions[0].id;
call(TA, 'attendance.save', { session_id: ms, marks: { [sx.id]: 'P' } });
call(TA, 'photo.upload', { session_id: ms, data: 'QQ', thumb: '' });
call(TA, 'photo.upload', { session_id: ms, data: 'QQ', thumb: '' });
call(TA, 'report.save', { session_id: ms, units_covered: '1', summary: 'Done', submit: true });
let md = call(M, 'report.data', { batch_id: bm.id }).data;
ok(md.checks.filter((c) => c.level === 'required' && !c.ok).map((c) => c.key).join() === 'notes', 'only notes missing');
md = call(M, 'report.notes', { batch_id: bm.id, observations: 'All objectives met.', ee_officer: 'Officer X' }).data;
ok(md.checks.every((c) => c.level !== 'required' || c.ok) && md.notes.ee_officer === 'Officer X', 'all required checks pass');
const fm = call(M, 'report.file', { batch_id: bm.id, html: HTML });
ok(fm.ok && fm.data.report.exceptions === '' && fm.data.report.report_no === 'FR-JRP-2026-SHL-03-v1', 'complete report filed by manager without exceptions');
ok(md.summary.completed === 1 && md.summary.avg_attendance === 100 && md.summary.units_covered === 1, 'summary of complete batch');

// ---------- 1e: project finance ----------
const ACC = (() => { call(A, 'entity.save', { entity: 'users', record: { name: 'Acc', email: 'acc@x.com', role: 'accounts' } }); return login('acc@x.com'); })();
const pid = prj.id;
ok(call(M, 'finance.sanction', { project_id: pid, amount: 100 }).error.code === 'forbidden', 'centre manager cannot change finance');
ok(call(TA, 'finance.overview', { project_id: pid }).error.code === 'forbidden', 'trainer has no finance access');
let fo = call(ACC, 'finance.sanction', { project_id: pid, amount: '17,90,400', sanction_ref: 'DECT/2026/1', sanction_date: '2026-11-25' }).data;
ok(fo.totals.sanctioned === 1790400 && fo.sanctions.length === 1, 'sanction set (commas accepted)');
ok(/reason/.test(call(ACC, 'finance.sanction', { project_id: pid, amount: 1800000 }).error.message), 'changing sanction needs a reason');
fo = call(ACC, 'finance.budget', { project_id: pid, lines: [{ name: 'Students', basis: 'per_student', rate: 1100, qty: 960 }, { name: 'Service charge', basis: 'per_batch', rate: 3300, qty: 48 }] }).data;
ok(fo.budget.length === 2 && fo.budget[0].amount === 1056000, 'budget lines with computed amounts');
fo = call(ACC, 'finance.rule', { project_id: pid, name: 'One bill per batch after Final Report', unit: 'batch', amount: 37300, trigger: 'final_report' }).data;
ok(fo.rule.amount === 37300 && fo.batches.find((x) => x.batch_id === bm.id).status === 'Ready to bill', 'rule set; batch with filed report is ready to bill');
ok(fo.warnings.some((w) => /not billed yet/.test(w.text)), 'warning: report filed but not billed');
// Bill the complete batch
fo = call(ACC, 'finance.bill.save', { bill: { project_id: pid, bill_date: '2026-12-22', type: 'batch', lines: [{ batch_id: bm.id, description: 'Training charges JRP-2026-SHL-03', qty: 1, rate: 37300 }] } }).data;
const bill1 = fo.bills.find((x) => x.bill.id === fo.saved_bill_id);
ok(bill1.bill.bill_no === 'BEG-BILL/2026-27/001' && bill1.status === 'draft' && bill1.bill.net === 37300, 'draft bill numbered by financial year');
ok(fo.totals.billed === 0, 'drafts do not count as billed');
const over = call(ACC, 'finance.bill.save', { bill: { project_id: pid, bill_date: '2026-12-22', type: 'batch', lines: [{ batch_id: bm.id, description: 'Extra', qty: 1, rate: 100 }] } });
ok(over.ok, 'second draft for same batch allowed while first is only a draft');
call(ACC, 'finance.bill.action', { bill_id: over.data.saved_bill_id, action: 'delete' });
fo = call(ACC, 'finance.bill.submit', { bill_id: bill1.bill.id, submitted_on: '2026-12-22', submitted_to: 'DECT', html: '<html>' + 'x'.repeat(400) + '</html>' }).data;
ok(fo.totals.billed === 37300 && fo.totals.outstanding === 37300 && fo.totals.unbilled === 1753100, 'submitted bill counts: outstanding & unbilled');
ok(P.drive.files[P.tables.Bills.find((b) => b.id === bill1.bill.id).file_id].path === 'Projects/JRP-2026/Bills', 'bill PDF stored');
ok(/Only draft/.test(call(ACC, 'finance.bill.save', { bill: { id: bill1.bill.id, project_id: pid, bill_date: '2026-12-22', type: 'batch', lines: [{ description: 'x', rate: 1 }] } }).error.message), 'submitted bill is locked');
const ol = call(ACC, 'finance.bill.save', { bill: { project_id: pid, bill_date: '2026-12-23', type: 'batch', lines: [{ batch_id: bm.id, description: 'More', qty: 1, rate: 5000 }] } });
ok(ol.error.code === 'over_limit' && /above its/.test(ol.error.message), 'over a batch share needs override');
const ol2 = call(ACC, 'finance.bill.save', { bill: { project_id: pid, bill_date: '2026-12-23', type: 'batch', lines: [{ batch_id: bm.id, description: 'More', qty: 1, rate: 5000 }] }, override_reason: 'Department asked for extra materials' }).data;
ok(ol2.bills.find((x) => x.bill.id === ol2.saved_bill_id).bill.override_reason === 'Department asked for extra materials', 'override reason stored');
call(ACC, 'finance.bill.action', { bill_id: ol2.saved_bill_id, action: 'delete' });
// Partial payment with TDS, then the rest
ok(/only has ₹37300 due/.test(call(ACC, 'finance.payment', { payment: { project_id: pid, received_on: '2027-01-10', gross: 40000 }, allocations: [{ bill_id: bill1.bill.id, amount: 40000 }] }).error.message), 'cannot allocate above bill balance');
fo = call(ACC, 'finance.payment', { payment: { project_id: pid, received_on: '2027-01-10', mode: 'Bank transfer (NEFT/RTGS)', reference: 'UTR1', gross: 20000, tds: 400 }, allocations: [{ bill_id: bill1.bill.id, amount: 20000 }] }).data;
ok(fo.bills.find((x) => x.bill.id === bill1.bill.id).status === 'part_paid' && fo.totals.outstanding === 17300 && fo.totals.deductions === 400 && fo.totals.received_net === 19600, 'partial payment with TDS');
ok(fo.batches.find((x) => x.batch_id === bm.id).status === 'Part-paid', 'batch part-paid');
fo = call(ACC, 'finance.payment', { payment: { project_id: pid, received_on: '2027-01-20', gross: 20000, tds: 346 }, allocations: [{ bill_id: bill1.bill.id, amount: 17300 }] }).data;
ok(fo.bills.find((x) => x.bill.id === bill1.bill.id).status === 'paid' && fo.totals.outstanding === 0 && fo.totals.unallocated === 2700, 'bill paid; extra money shown as unallocated');
ok(fo.warnings.some((w) => /not yet matched/.test(w.text)), 'unallocated warning');
ok(fo.batches.find((x) => x.batch_id === bm.id).status === 'Paid', 'batch paid');
// Advance bill + credit note + reject/revise
fo = call(ACC, 'finance.bill.save', { bill: { project_id: pid, bill_date: '2026-12-01', type: 'advance', lines: [{ description: 'Advance 40%', rate: 716160 }] } }).data;
const adv = fo.saved_bill_id;
fo = call(ACC, 'finance.bill.submit', { bill_id: adv, submitted_on: '2026-12-01' }).data;
ok(fo.totals.billed === 753460, 'advance billed');
fo = call(ACC, 'finance.bill.action', { bill_id: adv, action: 'reject', reason: 'Department pays per batch only' }).data;
ok(fo.bills.find((x) => x.bill.id === adv).status === 'rejected' && fo.totals.billed === 37300, 'rejected bill drops out of billed');
const rev = call(ACC, 'finance.bill.action', { bill_id: adv, action: 'revise', reason: 'Re-issue' }).data;
ok(rev.bills.find((x) => x.bill.id === rev.saved_bill_id).bill.revises_bill_id === adv, 'revision linked to original');
call(ACC, 'finance.allocate', { payment_id: P.tables.Payments[1].id, allocations: [] });
const ln = fo.ledger;
ok(ln.length >= 3 && ln[ln.length - 1].balance === fo.totals.billed - fo.totals.received_gross + 0, 'ledger running balance ends at billed − received');
ok(call(ACC, 'finance.adjust', { project_id: pid, bill_id: bill1.bill.id, type: 'credit_note', amount: 100, reason: 'x' }).error.code === 'validation', 'credit note cannot exceed bill balance (paid bill)');
const repWithBill = call(A, 'report.data', { batch_id: bm.id }).data;
ok(repWithBill.billing.length === 1 && repWithBill.billing[0].bill_no === 'BEG-BILL/2026-27/001', 'Final Report sees the bill reference');

// ---------- 1f: enquiries, tasks, complaints ----------
ok(call(A, 'meta.get').data.enquiry_stages.length === 9, 'enquiry stages seeded');
const en1 = call(C, 'entity.save', { entity: 'enquiries', record: { name: 'Lead One', phone: '98111 22233', source: 'Walk-in', centre_pref_id: shl.id, next_followup_date: '2026-12-01' } });
ok(en1.ok && en1.data.stage === 'New' && en1.data.counsellor_user_id && en1.data.phone === '9811122233', 'counsellor creates enquiry (stage New, self as counsellor)');
const dupS = call(C, 'entity.save', { entity: 'enquiries', record: { name: 'Asha again', phone: '9876543210', centre_pref_id: shl.id } });
ok(dupS.error.code === 'duplicate' && /student Asha/.test(dupS.error.message), 'duplicate phone of a student flagged');
ok(call(C, 'entity.save', { entity: 'enquiries', record: { name: 'Asha again', phone: '9876543210', centre_pref_id: shl.id, allow_duplicate: true } }).ok, 'save anyway after confirmation');
ok(/reason/.test(call(C, 'entity.save', { entity: 'enquiries', record: { id: en1.data.id, stage: 'Not interested' } }).error.message), 'lost stage needs a reason');
ok(call(C, 'entity.save', { entity: 'enquiries', record: { name: 'Other centre', phone: '9800000001', centre_pref_id: tur.id } }).error.code === 'forbidden', 'counsellor cannot add enquiry for another centre');
const nl = call(C, 'notes.add', { entity: 'enquiries', id: en1.data.id, kind: 'call', text: 'Called, interested in Dec batch', next_followup_date: '2026-12-24' });
ok(nl.ok && nl.data.length === 1 && P.tables.Enquiries.find((e) => e.id === en1.data.id).next_followup_date === '2026-12-24', 'call note + next follow-up');
ok(call(V, 'notes.add', { entity: 'enquiries', id: en1.data.id, text: 'x' }).error, 'viewer cannot add notes');
const cv = call(M, 'enquiry.convert', { id: en1.data.id, project_id: prj.id, centre_id: shl.id });
ok(cv.ok && cv.data.enquiry.stage === 'Converted' && cv.data.student.status === 'Registered' && /Converted from enquiry/.test(cv.data.student.notes), 'enquiry converted to student');
ok(/Already converted/.test(call(M, 'enquiry.convert', { id: en1.data.id }).error.message), 'cannot convert twice');
ok(call(M, 'entity.save', { entity: 'enquiries', record: { id: en1.data.id, notes: 'after convert' } }).ok, 'converted enquiry still editable (no false duplicate)');
// Public form
ok(call(null, 'public.enquiry', { name: 'Web Lead', phone: '9700000000' }).error.code === 'forbidden', 'public form off by default');
call(A, 'settings.save', { values: { public_enquiry_enabled: 'yes' } });
ok(call(null, 'public.enquiry', { name: 'Web Lead', phone: '9700000000', message: 'Interested' }).data.ok && P.tables.Enquiries.some((e) => e.name === 'Web Lead' && e.source === 'Website form'), 'public enquiry recorded');
const before = P.tables.Enquiries.length;
call(null, 'public.enquiry', { name: 'Bot', phone: '9700000009', website: 'spam.example' });
call(null, 'public.enquiry', { name: 'Web Lead dup', phone: '9700000000' });
ok(P.tables.Enquiries.length === before, 'honeypot and duplicate do not create records');
ok(call(null, 'public.config', {}).data.enquiry_open === true, 'public config');
// Tasks
const dir = call(TA, 'users.directory', {}).data;
ok(dir.length > 3 && !('email' in dir[0]), 'user directory without emails');
const mgrId = dir.find((u) => u.name === 'Manager').id;
const tk = call(TA, 'entity.save', { entity: 'tasks', record: { title: 'Collect missing EE cards', assignee_user_id: mgrId, due_date: '2026-12-01', priority: 'High', checklist: JSON.stringify([{ text: 'Asha', done: false }]) } });
ok(tk.ok && tk.data.status === 'To do', 'trainer creates task for manager');
ok(call(M, 'entity.list', { entity: 'tasks' }).data.some((t) => t.id === tk.data.id), 'assignee sees the task');
ok(!call(C, 'entity.list', { entity: 'tasks' }).data.some((t) => t.id === tk.data.id), 'unrelated counsellor does not');
ok(call(M, 'meta.get').data.counts.tasks_overdue === 1, 'overdue count for assignee');
const done = call(M, 'entity.save', { entity: 'tasks', record: { id: tk.data.id, status: 'Done' } }).data;
ok(done.completed_at && call(M, 'entity.save', { entity: 'tasks', record: { id: tk.data.id, status: 'In progress' } }).data.completed_at === '', 'completed_at set and cleared');
ok(call(M, 'notes.add', { entity: 'tasks', id: tk.data.id, kind: 'comment', text: 'On it' }).ok, 'comment on task');
ok(call(TA, 'entity.save', { entity: 'tasks', record: { title: 'x', status: 'Weird' } }).error.code === 'validation', 'bad task status');
// Complaints
const cp = call(TA, 'entity.save', { entity: 'complaints', record: { complainant_type: 'Student', complainant_name: 'Bina', batch_id: b1.data.id, category: 'Facility', description: 'Fan not working', priority: 'High' } });
ok(cp.ok && /^CMP-\d{4}-0001$/.test(cp.data.ticket_no) && cp.data.status === 'Open' && cp.data.centre_id === shl.id, 'complaint ticket, centre from batch');
ok((Date.parse(cp.data.due_date) - Date.parse(cp.data.created_at.slice(0, 10))) / 86400000 === 3, 'SLA due date (High = 3 days after filing)');
ok(call(M, 'entity.list', { entity: 'complaints' }).data.length === 1, 'manager sees centre complaint');
const sens = call(C, 'entity.save', { entity: 'complaints', record: { complainant_type: 'Student', batch_id: b1.data.id, category: 'Behaviour / harassment', description: 'Sensitive matter', is_anonymous: true, complainant_name: 'Hidden' } }).data;
ok(sens.is_sensitive === true && sens.complainant_name === '', 'sensitive flagged, anonymous name cleared');
ok(!call(M, 'entity.list', { entity: 'complaints' }).data.some((c) => c.id === sens.id), 'manager cannot see sensitive complaint');
ok(call(A, 'entity.list', { entity: 'complaints' }).data.some((c) => c.id === sens.id), 'super admin sees it');
ok(/resolution/.test(call(M, 'entity.save', { entity: 'complaints', record: { id: cp.data.id, status: 'Resolved' } }).error.message), 'resolve needs resolution');
const rs = call(M, 'entity.save', { entity: 'complaints', record: { id: cp.data.id, status: 'Resolved', resolution: 'Fan replaced' } }).data;
ok(rs.resolved_at && call(M, 'entity.save', { entity: 'complaints', record: { id: cp.data.id, status: 'Reopened' } }).data.resolved_at === '', 'resolve then reopen');
ok(call(TB, 'entity.list', { entity: 'complaints' }).data.length === 0, 'other trainer sees none');
const rpc = call(A, 'report.data', { batch_id: b1.data.id }).data.complaints;
ok(rpc.length === 2 && rpc.some((c) => /withheld/.test(c.category)), 'Final Report lists complaints, sensitive one withheld');

// ---------- 2a: assessments & certificates ----------
const comps = JSON.stringify([{ name: 'Theory', max: 50 }, { name: 'Practical', max: 50 }]);
ok(call(A, 'entity.save', { entity: 'assessments', record: { batch_id: bm.id, name: 'Bad', date: '2026-12-21', components: JSON.stringify([{ name: 'X', max: 0 }]) } }).error.code === 'validation', 'component max must be > 0');
ok(call(TB, 'entity.save', { entity: 'assessments', record: { batch_id: bm.id, name: 'Final', date: '2026-12-21', components: comps } }).ok === false, 'other trainer cannot add assessment to my batch');
const asm = call(TA, 'entity.save', { entity: 'assessments', record: { batch_id: bm.id, name: 'Final test', date: '2026-12-21', components: comps } });
ok(asm.ok && asm.data.type === 'Final' && asm.data.pass_pct === 40 && asm.data.centre_id === shl.id && asm.data.status === 'Planned', 'trainer creates final assessment with defaults');
ok(call(TB, 'entity.list', { entity: 'assessments' }).data.length === 0 && call(TA, 'entity.list', { entity: 'assessments' }).data.length === 1, 'assessments scoped to trainer batches');
let ab = call(M, 'assess.batch', { batch_id: bm.id }).data;
ok(ab.students.length === 1 && ab.assessments[0].components.length === 2 && ab.has_final, 'assess.batch returns roster + components');
let cb = call(M, 'cert.batch', { batch_id: bm.id }).data;
ok(!cb.students[0].eligible && /No final assessment result/.test(cb.students[0].reasons.join()), 'not eligible until final result');
ok(/out of 50/.test(call(TA, 'assess.marks', { assessment_id: asm.data.id, rows: [{ student_id: sx.id, scores: { Theory: 60, Practical: 10 } }] }).error.message), 'marks above max rejected');
ok(/every component/.test(call(TA, 'assess.marks', { assessment_id: asm.data.id, rows: [{ student_id: sx.id, scores: { Theory: 10 } }] }).error.message), 'all components needed');
ab = call(TA, 'assess.marks', { assessment_id: asm.data.id, rows: [{ student_id: sx.id, scores: { Theory: 10, Practical: 5 } }] }).data;
let mk = ab.assessments[0].marks[sx.id];
ok(mk.total === 15 && mk.pct === 15 && mk.result === 'Fail' && mk.grade === 'F' && ab.assessments[0].status === 'Done', 'fail recorded, assessment done');
ok(/Final assessment: Fail/.test(call(M, 'cert.batch', { batch_id: bm.id }).data.students[0].reasons.join()), 'failed student not eligible');
const rt = call(M, 'entity.save', { entity: 'assessments', record: { batch_id: bm.id, name: 'Re-test', type: 'Re-test', date: '2026-12-22', components: comps } }).data;
ab = call(M, 'assess.marks', { assessment_id: rt.id, rows: [{ student_id: sx.id, scores: { Theory: '42', Practical: '41.5' } }] }).data;
ok(ab.final[sx.id].result === 'Pass' && ab.final[sx.id].grade === 'A' && ab.final[sx.id].pct === 83.5, 're-test pass overrides earlier fail, grade A');
ok(/components cannot change/.test(call(M, 'entity.save', { entity: 'assessments', record: { id: rt.id, components: JSON.stringify([{ name: 'All', max: 100 }]) } }).error.message), 'components locked once marked');
call(M, 'entity.save', { entity: 'assessments', record: { id: rt.id, pass_pct: 90 } });
ok(call(M, 'assess.batch', { batch_id: bm.id }).data.final[sx.id].result === 'Fail', 'changing pass mark recomputes results');
call(M, 'entity.save', { entity: 'assessments', record: { id: rt.id, pass_pct: 40 } });
cb = call(M, 'cert.batch', { batch_id: bm.id }).data;
ok(cb.students[0].eligible && cb.can_issue && !cb.can_override, 'eligible after passing; manager can issue, not override');
ok(call(TA, 'cert.issue', { batch_id: bm.id, student_ids: [sx.id] }).error.code === 'forbidden', 'trainer cannot issue certificates');
const iss = call(M, 'cert.issue', { batch_id: bm.id, student_ids: [sx.id], site_url: 'https://example.org/app/' });
const cert = iss.data && iss.data.certificates[0];
ok(iss.ok && /^BEG-CERT\/2026\/00001$/.test(cert.cert_no) && /^[A-Z2-9]{10}$/.test(cert.verify_code), 'certificate numbered BEG-CERT/2026/00001 with 10-char code');
ok(cert.verify_url === 'https://example.org/app/verify.html?c=' + cert.verify_code && cert.qr.startsWith('data:image/png;base64,iVBORw0KGgo'), 'verify URL + QR PNG');
ok(cert.grade === 'A' && cert.student_name === 'Zed Complete' && cert.course_name === 'Mini' && cert.attendance_pct === 100, 'certificate snapshot');
ok(call(M, 'cert.issue', { batch_id: bm.id, student_ids: [sx.id] }).data.certificates[0].cert_no === cert.cert_no, 'issuing again returns the same certificate');
const notEl = call(M, 'cert.issue', { batch_id: b1.data.id, student_ids: [rosterIds[0]] });
ok(notEl.error.code === 'not_eligible' && /not finished/.test(notEl.error.message), 'unfinished batch blocked');
ok(call(M, 'cert.issue', { batch_id: b1.data.id, student_ids: [rosterIds[0]], override_reason: 'x' }).error.code === 'not_eligible', 'manager cannot override');
const ov = call(A, 'cert.issue', { batch_id: b1.data.id, student_ids: [rosterIds[0]], override_reason: 'Department asked early' }).data.certificates[0];
ok(/00002$/.test(ov.cert_no) && /Department asked early/.test(P.tables.Certificates.find((c) => c.id === ov.id).override_reason), 'super admin override recorded');
const fl = call(M, 'cert.file', { certificate_id: cert.id, html: '<html>' + 'x'.repeat(400) + '</html>' }).data;
ok(P.drive.files[fl.file_id].path === 'Centres/SHL/Batches/JRP-2026-SHL-03/Certificates' && /^BEG-CERT-2026-00001 Zed Complete\.pdf$/.test(P.drive.files[fl.file_id].name), 'certificate PDF filed in batch folder');
ok(call(M, 'cert.download', { certificate_id: cert.id }).data.name === 'BEG-CERT-2026-00001.pdf', 'download');
let pv = call(null, 'public.verify', { code: cert.verify_code.toLowerCase() }).data;
ok(pv.found && pv.valid && pv.student_name === 'Zed Complete' && pv.grade === 'A' && !('student_id' in pv) && !('phone' in pv), 'public verify shows certificate (case-insensitive), nothing private');
ok(call(null, 'public.verify', { code: 'ZZZZZZZZZZ' }).data.found === false, 'unknown code not found');
ok(call(A, 'cert.revoke', { certificate_id: cert.id, reason: '' }).error.code === 'validation', 'revoke needs a reason');
ok(call(M, 'cert.revoke', { certificate_id: cert.id, reason: 'x' }).error.code === 'forbidden', 'manager without delete right cannot revoke');
ok(call(TA, 'cert.revoke', { certificate_id: cert.id, reason: 'x' }).error.code === 'forbidden', 'trainer cannot revoke');
call(A, 'cert.revoke', { certificate_id: cert.id, reason: 'Issued in error' });
pv = call(null, 'public.verify', { code: cert.verify_code }).data;
ok(pv.found && !pv.valid && pv.status === 'Revoked', 'revoked shows as not valid');
const re = call(M, 'cert.issue', { batch_id: bm.id, student_ids: [sx.id] }).data.certificates[0];
ok(re.cert_no !== cert.cert_no && /00003$/.test(re.cert_no), 'reissue after revoke gets a new number');
ok(call(M, 'cert.list', {}).data.length === 3 && (call(V, 'cert.list', {}).data || []).length === 0, 'register scoped to visible batches');
ok(call(A, 'entity.save', { entity: 'courses', record: { id: mini.id, certificate_issuer: 'External', certificate_body: 'NSDC' } }).ok
  && /NSDC/.test(call(M, 'cert.issue', { batch_id: bm.id, student_ids: [sx.id] }).error.message), 'externally certified course: no in-house certificate');

// ---------- 2b: messages, templates, staff inbox ----------
const tpls = call(A, 'entity.list', { entity: 'templates' }).data;
ok(tpls.length === 11 && ce_seed(P, { adminEmail: 'boss@x.com' }).length === 0, '11 starter templates, seed idempotent');
const welcome = tpls.find((t) => t.name === 'Welcome to the batch');
const aud1 = { type: 'batch', batch_id: b1.data.id, who: 'students' };
let pv1 = call(M, 'msg.preview', { channel: 'whatsapp', template_id: welcome.id, audience: aud1 }).data;
ok(pv1.items.length >= 1 && pv1.items.every((i) => /^91\d{10}$/.test(i.address)) && pv1.items[0].body.includes(b1.data.code) && !pv1.items[0].body.includes('{course}'), 'WhatsApp preview fills placeholders, numbers get 91');
ok(call(M, 'msg.preview', { channel: 'whatsapp', body: 'Hi {first_name}, fee {fee_due}', audience: aud1 }).data.items[0].missing.join() === 'fee_due', 'unknown values reported as missing');
const pvG = call(M, 'msg.preview', { channel: 'whatsapp', body: 'Hello', audience: { ...aud1, who: 'guardians' } }).data;
ok(pvG.skipped.length >= 1 && /No valid mobile/.test(pvG.skipped[0].reason), 'guardians without phone are skipped with a reason');
ok(call(TB, 'msg.preview', { channel: 'whatsapp', body: 'x', audience: aud1 }).error.code === 'not_found', 'trainer of another centre cannot message this batch');
const wa = call(TA, 'msg.send', { channel: 'whatsapp', body: 'Class at {start_time}', audience: aud1 }).data;
ok(wa.items.length === pv1.items.length && wa.items.every((m) => m.status === 'prepared' && m.campaign_id === wa.campaign_id), 'trainer prepares WhatsApp messages for own batch');
const mk1 = call(TA, 'msg.mark', { message_id: wa.items[0].id, status: 'opened' }).data;
ok(mk1.status === 'opened' && mk1.opened_at, 'marked opened');
ok(call(TA, 'msg.mark', { message_id: wa.items[0].id, status: 'sent' }).data.sent_at, 'marked sent');
ok(call(M, 'msg.send', { channel: 'email', subject: 'Hi', body: 'x', audience: aud1 }).error.code === 'validation', 'nobody with email: send refused');
const ms1 = rosterIds[0], ms2 = rosterIds[1];
call(A, 'entity.save', { entity: 'students', record: { id: ms1, email: 'one@x.com' } });
call(A, 'entity.save', { entity: 'students', record: { id: ms2, email: 'fail@x.com' } });
const em = call(M, 'msg.send', { channel: 'email', subject: 'Welcome {first_name}', body: 'See you on {start_date}', audience: { type: 'students', ids: [ms1, ms2] } }).data;
ok(P.mail.outbox.length === 1 && P.mail.outbox[0].to === 'one@x.com' && /^Welcome /.test(P.mail.outbox[0].subject) && !/\{/.test(P.mail.outbox[0].body), 'email sent with filled placeholders');
ok(em.items.find((m) => m.to_address === 'fail@x.com').status === 'failed' && em.items.find((m) => m.to_address === 'one@x.com').status === 'sent', 'failed email recorded');
P.mail.left = 0;
ok(call(M, 'msg.send', { channel: 'email', subject: 'x', body: 'y', audience: { type: 'students', ids: [ms1] } }).error.code === 'quota', 'daily email quota enforced');
P.mail.left = 100;
ok(call(M, 'msg.log', {}).data.length === wa.items.length + 2 && call(TB, 'msg.log', {}).data.length === 0, 'log scoped: manager sees all here, other trainer none');
const tl = call(M, 'notes.list', { entity: 'students', id: ms1 }).data;
ok(tl.filter((n) => n.kind === 'message').length === 2 && tl.some((n) => n.channel === 'email'), 'messages on the student timeline');
ok(call(C, 'msg.preview', { channel: 'email', body: 'x', subject: 'y', audience: { type: 'staff' } }).error.code === 'forbidden', 'counsellor cannot bulk-message staff');
ok(call(A, 'msg.preview', { channel: 'email', body: 'x', subject: 'y', audience: { type: 'staff', role: 'trainer' } }).data.items.length === 2, 'admin emails all trainers');
// Announcements
ok(call(C, 'entity.save', { entity: 'announcements', record: { title: 'x', body: 'y' } }).error.code === 'forbidden', 'counsellor cannot post announcements');
ok(call(M, 'entity.save', { entity: 'announcements', record: { title: 'x', body: 'y', audience: 'all' } }).error.code === 'forbidden', 'manager cannot post to everyone');
const an1 = call(A, 'entity.save', { entity: 'announcements', record: { title: 'Holiday on Friday', body: 'Office closed.', audience: 'all', pinned: true } }).data;
call(M, 'entity.save', { entity: 'announcements', record: { title: 'SHL staff meeting', body: 'At 4 pm.', audience: 'centre', audience_value: shl.id } });
call(A, 'entity.save', { entity: 'announcements', record: { title: 'Old', body: 'Expired', audience: 'all', expires_on: '2026-01-01' } });
ok(call(TA, 'ann.list').data.length === 2 && call(TB, 'ann.list').data.length === 1, 'audience by centre; expired hidden');
ok(call(TA, 'counts.mine').data.inbox_unread === 2 && call(TA, 'ann.read', { id: an1.id }).data.find((a) => a.id === an1.id).read_at && call(TA, 'counts.mine').data.inbox_unread === 1, 'unread counter drops after reading');
ok(call(TB, 'entity.list', { entity: 'announcements' }).data.every((a) => a.title !== 'SHL staff meeting'), 'generic list respects audience');

// ---------- 2c: automatic alerts ----------
ok(call(M, 'alerts.run', {}).error.code === 'forbidden' && call(M, 'alerts.info').error.code === 'forbidden', 'only Super Admin runs / sees alert settings');
const ai = call(A, 'alerts.info').data;
ok(ai.rules.length === 6 && ai.rules.every((r) => r.active) && ai.rules.find((r) => r.key === 'absent_streak').params.days === '2', 'six rules, on by default');
P.setClock('2027-01-04T04:00:00Z'); // Monday 09:30 IST
const al1 = call(A, 'entity.save', { entity: 'students', record: { name: 'Alert One', phone: '9811100001', guardian_name: 'Mother One', guardian_phone: '9811100009', centre_id: shl.id, project_id: prj.id } }).data;
const al2 = call(A, 'entity.save', { entity: 'students', record: { name: 'Alert Two', phone: '9811100002', centre_id: shl.id, project_id: prj.id } }).data;
const ba = call(A, 'entity.save', { entity: 'batches', record: { project_id: prj.id, course_id: crs.id, centre_id: shl.id, start_date: '2027-01-04', lead_trainer_id: trA.id, start_time: '10:00', end_time: '16:00', working_days: 'Mon,Tue,Wed,Thu,Fri,Sat' } }).data;
call(A, 'batch.enroll', { batch_id: ba.id, student_ids: [al1.id, al2.id] });
const ga = call(A, 'batch.generate', { batch_id: ba.id }).data.sessions;
const dayMark = (i, iso, a1) => { P.setClock(iso); return call(TA, 'attendance.save', { session_id: ga[i].id, marks: { [al1.id]: a1, [al2.id]: 'P' } }); };
ok(dayMark(0, '2027-01-04T06:00:00Z', 'A').ok, 'day 1 marked');
const tasksBefore = P.tables.Tasks.length;
const mine = (r) => r.fired.filter((f) => !/for Boss$/.test(f.summary)); // an older test enquiry assigned to the admin is also overdue
let run = call(A, 'alerts.run', { dry: true }).data;
ok(run.dry && mine(run).length === 0, 'nothing due on day 1 morning');
dayMark(1, '2027-01-05T06:00:00Z', 'A');
P.setClock('2027-01-05T13:40:00Z'); // 19:10 IST, no report for day 2
const enqF = call(C, 'entity.save', { entity: 'enquiries', record: { name: 'Follow Me', phone: '9822200001', next_followup_date: '2027-01-05', centre_pref_id: shl.id } }).data;
run = call(A, 'alerts.run', { dry: true }).data;
ok(mine(run).map((f) => f.rule).sort().join() === 'absent_streak,followup_due,report_missing' && P.tables.Tasks.length === tasksBefore, 'dry run lists absent, report and follow-up alerts without creating anything');
run = call(A, 'alerts.run', {}).data;
ok(mine(run).length === 3, 'three alerts fired');
const absTask = P.tables.Tasks.find((t) => t.created_by === 'alerts@system' && /Alert One absent 2 days/.test(t.title));
ok(absTask && absTask.assignee_user_id === trA.user_id && absTask.priority === 'High' && absTask.related_id === al1.id, 'absence task goes to the batch trainer');
const autoMsgs = P.tables.Messages.filter((m) => m.campaign_id === 'AUTO');
ok(autoMsgs.length === 2 && autoMsgs.every((m) => m.status === 'prepared' && /Alert One|Mother One/.test(m.to_name)) && /absent/.test(autoMsgs[0].body), 'WhatsApp to student and guardian prepared');
ok(P.tables.Tasks.some((t) => /Daily report missing: .* day 2/.test(t.title) && t.assignee_user_id === trA.user_id), 'report reminder to trainer');
const fuTask = P.tables.Tasks.find((t) => /follow-up\(s\) due today/.test(t.title) && t.assignee_user_id !== meta.me.id);
ok(fuTask && JSON.parse(fuTask.checklist).some((c) => /Follow Me/.test(c.text)), 'counsellor follow-up task with checklist');
ok(call(TA, 'counts.mine').data.tasks_today >= 2, 'trainer badge counts the new tasks');
ok(call(A, 'alerts.run', {}).data.fired.length === 0, 'running again fires nothing new');
dayMark(2, '2027-01-06T06:00:00Z', 'A');
P.setClock('2027-01-06T08:00:00Z'); // 13:30 IST: before report time
run = call(A, 'alerts.run', {}).data;
const r3 = run.fired.filter((f) => f.rule !== 'followup_due');
ok(r3.length === 1 && r3[0].rule === 'low_attendance' && /50%/.test(r3[0].summary) && run.fired.some((f) => /for Couns/.test(f.summary)), 'same absence streak not repeated; low attendance (50%) fires; still-due follow-ups remind again next day');
ok(P.tables.Tasks.some((t) => /attendance 50% this week/.test(t.title) && t.assignee_user_id === meta.me.id) === false, 'low attendance goes to the centre manager, not admin');
call(A, 'alerts.save', { rules: [{ key: 'batch_ending', active: true, params: { days: '30' } }, { key: 'low_attendance', active: false }] });
ok(/time must/.test(call(A, 'alerts.save', { rules: [{ key: 'report_missing', active: true, params: { time: '7pm' } }] }).error.message), 'bad time rejected');
run = call(A, 'alerts.run', {}).data;
const endTask = P.tables.Tasks.find((t) => /closing checklist/.test(t.title) && t.related_id === ba.id);
ok(run.fired.some((f) => f.rule === 'batch_ending') && endTask && JSON.parse(endTask.checklist).length === 7, 'batch-ending checklist after widening the window to 30 days');
ok(call(A, 'alerts.info').data.log.length === 8 && call(A, 'alerts.info').data.last_result === '1 new alert(s)', 'alert log and last run recorded');

// ---------- 2d: feedback ----------
const ffs = call(A, 'entity.list', { entity: 'feedbackforms' }).data;
const eoc = ffs.find((f) => f.kind === 'End-of-course');
ok(ffs.length === 2 && JSON.parse(eoc.questions).length === 10, 'two starter feedback forms');
ok(/two choices/.test(call(A, 'entity.save', { entity: 'feedbackforms', record: { name: 'Bad', questions: JSON.stringify([{ text: 'Pick', type: 'choice', options: 'Only' }]) } }).error.message), 'choice needs two options');
const cf = call(A, 'entity.save', { entity: 'feedbackforms', record: { name: 'Custom', kind: 'Trainer', questions: JSON.stringify([{ text: 'Rate', type: 'rating', required: 'yes' }, { text: 'Rate', type: 'rating' }]) } }).data;
ok(new Set(JSON.parse(cf.questions).map((q) => q.id)).size === 2, 'questions get unique ids');
ok(call(TA, 'fb.link', { batch_id: ba.id, form_id: eoc.id }).error.code === 'forbidden', 'trainer cannot create feedback links');
let fb = call(M, 'fb.link', { batch_id: ba.id, form_id: eoc.id, site_url: 'https://other.example/' }).data;
const lnk = fb.links[0];
ok(/^[A-Z2-9]{8}$/.test(lnk.code) && lnk.url === 'https://example.org/app/feedback.html?c=' + lnk.code && lnk.respondents.length === 2, 'link created with public URL and respondent list');
ok(call(M, 'fb.link', { batch_id: ba.id, form_id: eoc.id }).data.links.length === 1, 'same form again reuses the link');
const pf = call(null, 'public.feedbackForm', { code: lnk.code.toLowerCase() }).data;
ok(pf.open && pf.form.questions.length === 10 && pf.batch.code === ba.code && !('students' in pf), 'public form loads without sign-in');
ok(call(null, 'public.feedbackForm', { code: 'ZZZZZZZZ' }).error.code === 'not_found', 'unknown code rejected');
const good = { content: 5, explain: 4, punctual: 5, practice: 4, venue: 3, confident: 'yes', recommend: 'yes', best: 'Mock interviews' };
ok(/not registered/.test(call(null, 'public.feedbackSubmit', { code: lnk.code, phone: '9000000000', answers: good }).error.message), 'unknown phone rejected');
ok(/Please answer/.test(call(null, 'public.feedbackSubmit', { code: lnk.code, phone: '9811100001', answers: { content: 5 } }).error.message), 'required questions enforced');
ok(/1 to 5/.test(call(null, 'public.feedbackSubmit', { code: lnk.code, phone: '9811100001', answers: { ...good, venue: 7 } }).error.message), 'rating range enforced');
ok(call(null, 'public.feedbackSubmit', { code: lnk.code, phone: '+91 98111 00001', answers: good }).data.updated === false, 'student 1 answers');
ok(call(null, 'public.feedbackSubmit', { code: lnk.code, phone: '9811100001', answers: { ...good, venue: 5 } }).data.updated === true, 'resubmission replaces');
call(null, 'public.feedbackSubmit', { code: lnk.code, phone: '9811100002', answers: { ...good, content: 3, recommend: 'no', best: '' } });
call(null, 'public.feedbackSubmit', { code: lnk.code, phone: '9811100002', answers: good, website: 'spam' });
fb = call(M, 'fb.batch', { batch_id: ba.id }).data;
const sm = fb.links[0].summary, qContent = sm.questions.find((q) => q.id === 'content'), qRec = sm.questions.find((q) => q.id === 'recommend');
ok(sm.responses === 2 && qContent.avg === 4 && qContent.dist[4] === 1 && qRec.yes === 1 && qRec.no === 1 && sm.questions.find((q) => q.id === 'best').texts.length === 1, 'summary: averages, distribution, yes/no, comments');
ok(fb.links[0].respondents.every((r) => r.submitted_at), 'both students marked as responded');
ok(call(TA, 'fb.batch', { batch_id: ba.id }).ok && call(TB, 'fb.batch', { batch_id: ba.id }).error.code === 'not_found', 'trainer sees own batch feedback only');
const fov = call(A, 'fb.overview', { by: 'trainer' }).data;
ok(fov.length === 1 && fov[0].label === trA.name && fov[0].responses === 2 && fov[0].yes_pct === 75, 'overview by trainer');
ok(call(A, 'report.data', { batch_id: ba.id }).data.feedback[0].responses === 2, 'Final Report gets the feedback summary');
ok(call(M, 'msg.preview', { channel: 'whatsapp', body: 'Please answer {feedback_link}', audience: { type: 'batch', batch_id: ba.id } }).data.items[0].body.includes('feedback.html?c=' + lnk.code), '{feedback_link} placeholder');
call(M, 'fb.close', { link_id: lnk.id });
ok(call(null, 'public.feedbackSubmit', { code: lnk.code, phone: '9811100001', answers: good }).error.code === 'closed', 'closed link refuses answers');

// ---------- 2e: placements ----------
call(A, 'entity.save', { entity: 'users', record: { name: 'Placer', email: 'po@x.com', role: 'placement_officer', centre_ids: shl.id } });
const PO = login('po@x.com');
const poUser = call(A, 'entity.list', { entity: 'users' }).data.find((u) => u.email === 'po@x.com');
const emp = call(PO, 'entity.save', { entity: 'employers', record: { name: 'Shillong Retail Pvt Ltd', sector: 'Retail', phone: '98-111 22233' } });
ok(emp.ok && emp.data.phone === '9811122233' && emp.data.active === true, 'placement officer adds employer');
ok(/employer/.test(call(PO, 'entity.save', { entity: 'drives', record: { centre_id: shl.id } }).error.message), 'drive needs employer');
const drv = call(PO, 'entity.save', { entity: 'drives', record: { employer_id: emp.data.id, centre_id: shl.id, title: 'Retail drive', role: 'Sales associate', salary_min: 9000, salary_max: 12000, openings: 10, date: '2027-01-08' } }).data;
ok(drv.status === 'Planned' && call(TB, 'plc.drive', { id: drv.id }).error.code !== undefined, 'drive created; other centre cannot see it');
let dv = call(PO, 'plc.candidates', { id: drv.id, add: [sx.id, al1.id, sx.id] }).data;
ok(dv.candidates.length === 2 && dv.candidates.every((c) => c.stage === 'Shortlisted'), 'candidates shortlisted once each');
const cz = dv.candidates.find((c) => c.student_id === sx.id);
dv = call(PO, 'plc.candidates', { id: drv.id, updates: [{ candidate_id: cz.id, stage: 'Selected', notes: 'Good interview' }] }).data;
ok(dv.candidates.find((c) => c.id === cz.id).stage === 'Selected', 'candidate selected');
ok(/employer/.test(call(PO, 'entity.save', { entity: 'placements', record: { student_id: sx.id, type: 'Wage employment' } }).error.message), 'wage placement needs employer');
ok(/business/.test(call(PO, 'entity.save', { entity: 'placements', record: { student_id: al2.id, type: 'Self-employed' } }).error.message), 'self-employed needs a description');
const plc = call(PO, 'entity.save', { entity: 'placements', record: { student_id: sx.id, employer_id: emp.data.id, drive_id: drv.id, role: 'Sales associate', salary_monthly: 10500, joining_date: '2027-01-15' } });
ok(plc.ok && plc.data.status === 'Joined' && plc.data.batch_id === bm.id && plc.data.centre_id === shl.id && plc.data.employer_name === 'Shillong Retail Pvt Ltd', 'placement recorded with batch, centre and employer name');
let pd = call(PO, 'plc.detail', { id: plc.data.id }).data;
ok(pd.followups.map((f) => f.due_month + ':' + f.due_date).join() === '3:2027-04-15,6:2027-07-15,12:2028-01-15', '3 / 6 / 12-month follow-ups scheduled');
call(PO, 'entity.save', { entity: 'placements', record: { id: plc.data.id, joining_date: '2027-01-31' } });
pd = call(PO, 'plc.detail', { id: plc.data.id }).data;
ok(pd.followups[0].due_date === '2027-04-30' && pd.followups.length === 3, 'follow-ups move with the joining date (month-end safe)');
ok(call(TB, 'plc.detail', { id: plc.data.id }).ok === false && call(M, 'plc.detail', { id: plc.data.id }).ok && call(V, 'plc.detail', { id: plc.data.id }).ok === false, 'manager of the centre sees it; trainer and other-centre viewer do not');
pd = call(PO, 'plc.upload', { owner: 'placement', id: plc.data.id, name: 'offer.pdf', mime: 'application/pdf', data: 'JVBERi0xLjQK' }).data;
ok(pd.placement.offer_file_id && /\.pdf$/.test(call(PO, 'plc.file', { owner: 'placement', id: plc.data.id }).data.name), 'offer letter uploaded and downloadable');
ok(call(PO, 'plc.upload', { owner: 'placement', id: plc.data.id, name: 'x.exe', mime: 'application/x-msdownload', data: 'AA' }).error.code === 'validation', 'only PDF or photos');
P.setClock('2027-05-02T05:00:00Z');
const due = call(PO, 'plc.due', {}).data;
ok(due.length === 1 && due[0].due_month === 3 && due[0].student_name === 'Zed Complete', '3-month follow-up shows as due');
const arun = call(A, 'alerts.run', {}).data.fired.filter((f) => f.rule === 'placement_followup');
ok(arun.length === 1 && P.tables.Tasks.some((t) => /3-month follow-up: Zed Complete/.test(t.title) && t.assignee_user_id === poUser.id), 'alert task goes to the placement officer');
pd = call(PO, 'plc.followup', { followup_id: due[0].id, checked_on: '2027-05-02', still_employed: 'yes', salary: 11000 }).data;
ok(pd.followups[0].still_employed === 'yes' && pd.placement.status === 'Joined' && call(PO, 'plc.due', {}).data.length === 0, '3-month check recorded');
const st1 = call(PO, 'plc.stats', { by: 'batch' }).data.find((r) => r.key === bm.id);
ok(st1 && st1.completed === 1 && st1.placed === 1 && st1.placed_pct === 100 && st1.avg_salary === 10500 && st1.retained_3 === 100, 'placement % and retention per batch');
const rpl = call(A, 'report.data', { batch_id: bm.id }).data;
ok(rpl.placements.length === 1 && rpl.placements[0].employer === 'Shillong Retail Pvt Ltd' && rpl.summary.placed === 1, 'Final Report lists the placement');
call(PO, 'plc.followup', { followup_id: pd.followups[1].id, checked_on: '2027-07-30', still_employed: 'no', notes: 'Moved to Guwahati' });
ok(call(PO, 'plc.detail', { id: plc.data.id }).data.placement.status === 'Left', 'left the job: status updated');

// ---------- 2f: calendar, clashes, booking ----------
const jan = call(M, 'cal.events', { from: '2027-01-01', to: '2027-01-31' }).data;
const types = new Set(jan.events.map((e) => e.type));
ok(['session', 'followup', 'task', 'drive'].every((x) => types.has(x)) && jan.events.some((e) => e.type === 'session' && e.batch_id === ba.id && e.start === '10:00'), 'calendar merges sessions, follow-ups, tasks and drives');
ok(call(M, 'cal.events', { from: '2027-01-01', to: '2027-06-30' }).error.code === 'validation', 'range limited to about three months');
const janT = call(TA, 'cal.events', { from: '2027-01-01', to: '2027-01-31', types: ['session'] }).data.events;
ok(janT.length > 0 && janT.every((e) => e.type === 'session') && call(TB, 'cal.events', { from: '2027-01-01', to: '2027-01-31', types: ['session'] }).data.events.every((e) => e.centre_id !== shl.id), 'trainer filter by type; other centre sees none of these');
ok(call(M, 'cal.events', { from: '2027-01-01', to: '2027-01-31', batch_id: ba.id }).data.events.every((e) => e.batch_id === ba.id), 'batch filter');
const bclash = call(A, 'entity.save', { entity: 'batches', record: { project_id: prj.id, course_id: crs.id, centre_id: shl.id, start_date: '2027-01-04', lead_trainer_id: trA.id, start_time: '11:00', end_time: '13:00', working_days: 'Mon,Tue,Wed,Thu,Fri,Sat' } }).data;
ok(/overlapping/.test(call(A, 'batch.enroll', { batch_id: bclash.id, student_ids: [al1.id], force: true }).error.message), 'enrolment already blocks overlapping batches');
P.tables.BatchStudents.push({ id: 'BS-X', batch_id: bclash.id, student_id: al1.id, status: 'active', is_deleted: false }); // e.g. dates edited after enrolment
call(A, 'batch.generate', { batch_id: bclash.id });
const cl = call(M, 'cal.events', { from: '2027-01-04', to: '2027-01-09' }).data.clashes;
ok(cl.some((c) => c.kind === 'trainer' && /two batches/.test(c.text)) && cl.some((c) => c.kind === 'student' && /Alert One/.test(c.text)), 'trainer and student clashes found');
call(A, 'entity.save', { entity: 'batches', record: { id: bclash.id, status: 'Cancelled' } });
ok(call(M, 'cal.events', { from: '2027-01-04', to: '2027-01-09' }).data.clashes.length === 0, 'cancelled batch no longer clashes');
// Booking pages
const cUser = call(A, 'entity.list', { entity: 'users' }).data.find((u) => u.email === 'c@x.com');
ok(/start and end/.test(call(M, 'entity.save', { entity: 'schedules', record: { name: 'Bad', user_id: cUser.id, centre_id: shl.id, days: 'Mon', start_time: '12:00', end_time: '10:00' } }).error.message), 'schedule times validated');
const sch = call(M, 'entity.save', { entity: 'schedules', record: { name: 'Counselling at Shillong', user_id: cUser.id, centre_id: shl.id, days: 'Mon,Tue,Wed,Thu,Fri,Sat', start_time: '10:00', end_time: '12:00', slot_minutes: 30, days_ahead: 7, location: 'EE office, room 2' } }).data;
ok(/^[A-Z2-9]{8}$/.test(sch.code) && sch.active === true, 'booking page created with a public code');
call(A, 'entity.save', { entity: 'holidays', record: { date: '2027-05-04', name: 'Local holiday' } });
P.setClock('2027-05-02T05:00:00Z'); // Sunday
let sl = call(null, 'public.bookSlots', { code: sch.code.toLowerCase() }).data;
ok(sl.slots[0].date === '2027-05-03' && sl.slots[0].times.join() === '10:00,10:30,11:00,11:30' && !sl.slots.some((d) => d.date === '2027-05-04' || d.date === '2027-05-09') && sl.with_name === 'Couns', 'free slots skip Sundays and holidays');
ok(call(null, 'public.book', { code: sch.code, date: '2027-05-03', start_time: '09:00', name: 'Asha', phone: '9833300001' }).error.code === 'taken', 'time outside the slots refused');
const bk = call(null, 'public.book', { code: sch.code, date: '2027-05-03', start_time: '10:30', name: 'Asha Marak', phone: '98333 00001', purpose: 'Which course is right for me?' });
ok(bk.ok && /3 May 2027 at 10:30/.test(bk.data.message), 'slot booked');
const enqB = P.tables.Enquiries.find((e) => e.phone === '9833300001');
ok(enqB && enqB.source === 'Website booking' && enqB.counsellor_user_id === cUser.id && enqB.next_followup_date === '2027-05-03', 'booking creates an enquiry for the counsellor');
ok(P.tables.Tasks.some((t) => /^Appointment: Asha Marak/.test(t.title) && t.assignee_user_id === cUser.id && t.due_date === '2027-05-03'), 'counsellor gets a task');
sl = call(null, 'public.bookSlots', { code: sch.code }).data;
ok(sl.slots[0].times.join() === '10:00,11:00,11:30', 'booked slot disappears');
ok(call(null, 'public.book', { code: sch.code, date: '2027-05-03', start_time: '10:30', name: 'Other', phone: '9833300002' }).error.code === 'taken', 'cannot double-book');
call(null, 'public.book', { code: sch.code, date: '2027-05-05', start_time: '10:00', name: 'Asha Marak', phone: '9833300001' });
ok(/already have upcoming/.test(call(null, 'public.book', { code: sch.code, date: '2027-05-06', start_time: '10:00', name: 'Asha Marak', phone: '9833300001' }).error.message), 'at most two upcoming bookings per phone');
const may = call(C, 'cal.events', { from: '2027-05-01', to: '2027-05-31', types: ['appointment'] }).data.events;
ok(may.length === 2 && may.every((e) => e.mine && e.start), 'appointments on the counsellor calendar');
const al = call(M, 'appt.list', {}).data;
ok(al.length === 2 && al[0].schedule_name === 'Counselling at Shillong', 'appointment list for staff');
ok(call(M, 'entity.save', { entity: 'appointments', record: { id: al[0].id, status: 'Done', notes: 'Advised JRP' } }).data.status === 'Done', 'mark appointment done');
call(M, 'entity.setActive', { entity: 'schedules', id: sch.id, active: false });
ok(call(null, 'public.bookSlots', { code: sch.code }).error.code === 'not_found', 'switched-off booking page refuses');

// ---------- 3a: fees ----------
P.setClock('2027-06-05T05:00:00Z');
const xpaidC = call(A, 'entity.save', { entity: 'courses', record: { code: 'TALLY', name: 'Tally & GST', duration_days: '10', hours_per_day: '3', is_paid: true, fee_amount: '6000', units: '[]', kit_items: '[]', external_assessments: '[]', external_courses: '[]' } }).data;
ok(/instalment/.test(call(ACC, 'entity.save', { entity: 'feeplans', record: { course_id: xpaidC.id, name: 'Empty', instalments: '[]' } }).error.message), 'xplan needs instalments');
const xplan = call(ACC, 'entity.save', { entity: 'feeplans', record: { course_id: xpaidC.id, name: 'Two parts', instalments: JSON.stringify([{ label: 'At joining', amount: '3,000', due_days: 0 }, { amount: 3000, due_days: 10 }]) } }).data;
ok(xplan.total === 6000 && JSON.parse(xplan.instalments)[1].label === 'Instalment 2', 'xplan totals ₹6,000 in two instalments');
const xf1 = call(A, 'entity.save', { entity: 'students', record: { name: 'Fee One', phone: '9844400001', centre_id: shl.id, project_id: prj.id } }).data;
const xf2 = call(A, 'entity.save', { entity: 'students', record: { name: 'Fee Two', phone: '9844400002', centre_id: shl.id, project_id: prj.id } }).data;
const xbf = call(A, 'entity.save', { entity: 'batches', record: { project_id: prj.id, course_id: xpaidC.id, centre_id: shl.id, start_date: '2027-06-01' } }).data;
call(A, 'batch.enroll', { batch_id: xbf.id, student_ids: [xf1.id, xf2.id] });
ok(call(M, 'fee.setup', { batch_id: xbf.id }).error.code === 'forbidden', 'centre manager cannot set up fees');
let xfb2 = call(ACC, 'fee.setup', { batch_id: xbf.id }).data;
ok(xfb2.accounts.length === 2 && xfb2.missing === 0 && call(ACC, 'fee.setup', { batch_id: xbf.id }).data.accounts.length === 2, 'accounts created once per student');
let xfa = xfb2.accounts.find((a) => a.student_id === xf1.id);
ok(xfa.gross === 6000 && xfa.schedule[1].due_date === '2027-06-11' && xfa.state === 'Overdue' && xfa.overdue === 3000 && xfa.next_due_amount === 3000, 'first instalment overdue');
xfa = call(ACC, 'fee.discount', { id: xfa.id, amount: 1000, reason: 'Scholarship (BPL)' }).data;
ok(xfa.discount_status === 'pending' && xfa.net === 6000, 'discount waits for approval');
ok(call(ACC, 'fee.discountDecide', { id: xfa.id, approve: true }).error.code === 'forbidden', 'accounts cannot approve');
xfa = call(F, 'fee.discountDecide', { id: xfa.id, approve: true }).data;
ok(xfa.net === 5000 && xfa.overdue === 2500 && xfa.discount_approved_by === 'ceo@x.com', 'approved discount scales the instalments');
ok(/more than the balance/.test(call(ACC, 'fee.pay', { id: xfa.id, amount: 6000, date: '2027-06-05', mode: 'Cash' }).error.message), 'cannot take more than the balance');
ok(/reference/.test(call(ACC, 'fee.pay', { id: xfa.id, amount: 100, date: '2027-06-05', mode: 'UPI' }).error.message), 'UPI needs a reference');
ok(/future/.test(call(ACC, 'fee.pay', { id: xfa.id, amount: 100, date: '2027-06-06', mode: 'Cash' }).error.message), 'no future-dated receipts');
let xpay = call(ACC, 'fee.pay', { id: xfa.id, amount: 2500, date: '2027-06-05', mode: 'UPI', reference: 'UPI123' }).data;
ok(xpay.receipt.receipt_no === 'BEG-RCPT/2027-28/0001' && xpay.receipt.fee.balance === 2500 && xpay.account.state === 'Part paid' && xpay.account.overdue === 0 && xpay.account.next_due_date === '2027-06-11', 'receipt 0001; nothing overdue now');
const xpay2 = call(ACC, 'fee.pay', { id: xfa.id, amount: 1000, date: '2027-06-05', mode: 'Cash' }).data;
ok(xpay2.receipt.receipt_no === 'BEG-RCPT/2027-28/0002' && xpay2.account.balance === 1500, 'second receipt');
xfa = call(ACC, 'fee.refund', { id: xfa.id, amount: 500, reason: 'Paid twice by mistake' }).data;
ok(xfa.pending_refund === 500 && xfa.balance === 1500, 'refund requested, not yet counted');
ok(/at most what was paid/.test(call(ACC, 'fee.refund', { id: xfa.id, amount: 3500, reason: 'x' }).error.message), 'refund limited to what was paid');
const xrq = xfa.receipts.find((r) => r.kind === 'refund');
ok(call(ACC, 'fee.refundDecide', { receipt_id: xrq.id, approve: true }).error.code === 'forbidden', 'accounts cannot approve refunds');
xfa = call(F, 'fee.refundDecide', { receipt_id: xrq.id, approve: true, reference: 'NEFT99' }).data;
ok(xfa.balance === 2000 && xfa.receipts.find((r) => r.id === xrq.id).receipt_no === 'BEG-RCPT/2027-28/R0001', 'approved refund numbered separately');
ok(call(ACC, 'fee.pay', { id: xfa.id, amount: 100, date: '2027-06-05', mode: 'Cash' }).data.receipt.receipt_no === 'BEG-RCPT/2027-28/0003', 'payment numbers have no gaps');
const xr3 = call(ACC, 'fee.detail', { id: xfa.id }).data.receipts.find((r) => r.receipt_no.endsWith('/0003'));
ok(call(M, 'fee.cancelReceipt', { receipt_id: xr3.id, reason: 'x' }).error.code === 'forbidden' && call(A, 'fee.cancelReceipt', { receipt_id: xr3.id, reason: 'Wrong student' }).data.balance === 2000, 'only Super Admin cancels a receipt');
const xrf = call(ACC, 'fee.receiptFile', { receipt_id: xpay.receipt.id, html: '<html>' + 'x'.repeat(300) + '</html>' }).data;
ok(P.drive.files[xrf.file_id].path === 'Centres/SHL/Fees/2027-28' && call(ACC, 'fee.receiptDownload', { receipt_id: xpay.receipt.id }).data.name === 'BEG-RCPT-2027-28-0001.pdf', 'receipt PDF filed by year');
const xdues = call(ACC, 'fee.dues', { filter: 'overdue' }).data;
ok(xdues.length === 1 && xdues[0].student_id === xf2.id && xdues[0].overdue === 3000, 'overdue list');
const xcol = call(ACC, 'fee.collection', { from: '2027-06-01', to: '2027-06-30' }).data;
ok(xcol.collected === 3500 && xcol.refunded === 500 && xcol.net === 3000 && xcol.by_mode.UPI === 2500 && xcol.by_mode.Cash === 1000, 'collection report by mode, cancelled receipt excluded');
ok(call(M, 'msg.preview', { channel: 'whatsapp', body: 'Due {fee_due} by {fee_due_date}, balance {fee_balance}', audience: { type: 'students', ids: [xf2.id], batch_id: xbf.id } }).data.items[0].body === 'Due ₹3000 by 1 Jun 2027, balance ₹6000', 'fee placeholders in messages');

// ---------- 3b: stipends ----------
const s_stC = call(A, 'entity.save', { entity: 'courses', record: { code: 'STIPC', name: 'Stipend course', duration_days: '8', hours_per_day: '4', has_stipend: true, units: '[]', kit_items: '[]', external_assessments: '[]', external_courses: '[]' } }).data;
const s_sp1 = call(A, 'entity.save', { entity: 'students', record: { name: 'Stipend One', phone: '9855500001', centre_id: shl.id, project_id: prj.id, bank_name: 'SBI', bank_account: '123456789012', ifsc: 'SBIN0000001' } }).data;
const s_sp2 = call(A, 'entity.save', { entity: 'students', record: { name: 'Stipend Two', phone: '9855500002', centre_id: shl.id, project_id: prj.id } }).data;
const s_bs = call(A, 'entity.save', { entity: 'batches', record: { project_id: prj.id, course_id: s_stC.id, centre_id: shl.id, start_date: '2027-07-28', working_days: 'Mon,Tue,Wed,Thu,Fri,Sat' } }).data;
call(A, 'batch.enroll', { batch_id: s_bs.id, student_ids: [s_sp1.id, s_sp2.id] });
const s_gs = call(A, 'batch.generate', { batch_id: s_bs.id }).data.sessions;
ok(s_gs.length === 8 && s_gs[3].date === '2027-07-31' && s_gs[4].date === '2027-08-02', 'batch crosses into August');
ok(call(ACC, 'stp.calc', { batch_id: s_bs.id, period: '2027-07' }).error.code === 'validation', 'needs a stipend rule');
ok(/amount/.test(call(ACC, 'entity.save', { entity: 'stipendrules', record: { course_id: s_stC.id, name: 'x', basis: 'per_day', rate: 0 } }).error.message), 'rule needs an amount');
const s_rule = call(ACC, 'entity.save', { entity: 'stipendrules', record: { course_id: s_stC.id, name: '₹100 per day attended', basis: 'per_day', rate: 100, min_attendance_pct: 75, require_bank: 'yes' } }).data;
ok(s_rule.require_bank === 'yes' && s_rule.min_attendance_pct === 75, 'rule saved');
s_gs.forEach((s, i) => { P.setClock(s.date + 'T06:00:00Z'); call(A, 'attendance.save', { session_id: s.id, marks: { [s_sp1.id]: 'P', [s_sp2.id]: i === 0 || i >= 4 ? 'P' : 'A' } }); });
P.setClock('2027-08-01T05:00:00Z');
let s_run = call(ACC, 'stp.calc', { batch_id: s_bs.id, period: '2027-07' }).data;
const s_l1 = s_run.lines.find((l) => l.student_id === s_sp1.id), s_l2 = s_run.lines.find((l) => l.student_id === s_sp2.id);
ok(s_l1.days_held === 4 && s_l1.days_present === 4 && s_l1.amount === 400 && s_l1.status === 'Pending', 'July: 4 days × ₹100');
ok(s_l2.status === 'Not eligible' && /25% is below 75%/.test(s_l2.reason) && /Bank account/.test(s_l2.reason) && s_l2.amount === 0, 'low attendance and missing bank details explained');
ok(call(ACC, 'stp.calc', { batch_id: s_bs.id, period: '2027-07' }).data.lines.length === 2, 'recalculating a draft replaces its lines');
ok(call(ACC, 'stp.action', { id: s_run.id, action: 'approve' }).error.code === 'forbidden', 'accounts cannot approve');
s_run = call(ACC, 'stp.action', { id: s_run.id, action: 'submit' }).data;
ok(s_run.status === 'Submitted' && call(ACC, 'stp.calc', { batch_id: s_bs.id, period: '2027-07' }).error.code === 'validation', 'submitted month is locked');
ok(call(ACC, 'stp.pay', { id: s_run.id, paid_on: '2027-08-01', mode: 'Bank transfer', reference: 'X' }).error.code === 'validation', 'cannot pay before approval');
s_run = call(F, 'stp.action', { id: s_run.id, action: 'approve' }).data;
ok(s_run.status === 'Approved' && s_run.lines.find((l) => l.student_id === s_sp1.id).status === 'Approved' && s_run.totals.unpaid === 400, 'founder approves');
const s_sheet = call(ACC, 'stp.bankSheet', { id: s_run.id }).data;
ok(s_sheet.rows.length === 1 && s_sheet.rows[0].account === '123456789012' && s_sheet.rows[0].ifsc === 'SBIN0000001' && P.tables.AuditLog.some((a) => /bank sheet/.test(a.summary)), 'bank sheet with full account numbers, audited');
ok(call(V, 'stp.bankSheet', { id: s_run.id }).ok === false, 'viewer cannot download bank details');
ok(/reference/.test(call(ACC, 'stp.pay', { id: s_run.id, paid_on: '2027-08-01', mode: 'Bank transfer' }).error.message), 'payout needs a reference');
s_run = call(ACC, 'stp.pay', { id: s_run.id, paid_on: '2027-08-01', mode: 'DBT', reference: 'UTR778899' }).data;
ok(s_run.status === 'Paid' && s_run.lines.find((l) => l.student_id === s_sp1.id).reference === 'UTR778899', 'paid with reference; s_run closed');
P.setClock('2027-08-06T05:00:00Z');
let s_aug = call(ACC, 'stp.calc', { batch_id: s_bs.id, period: '2027-08' }).data;
ok(s_aug.lines.find((l) => l.student_id === s_sp1.id).amount === 400 && s_aug.lines.find((l) => l.student_id === s_sp2.id).reason === 'Bank account / IFSC missing', 'August: attendance fine, bank still missing');
s_aug = call(F, 'stp.action', { id: s_aug.id, action: 'withhold', line_id: s_aug.lines.find((l) => l.student_id === s_sp1.id).id, reason: 'Documents pending' }).data;
ok(s_aug.lines.find((l) => l.student_id === s_sp1.id).status === 'Withheld' && s_aug.totals.amount === 0, 'stipend withheld with reason');
s_aug = call(F, 'stp.action', { id: s_aug.id, action: 'release', line_id: s_aug.lines.find((l) => l.student_id === s_sp1.id).id }).data;
ok(s_aug.lines.find((l) => l.student_id === s_sp1.id).status === 'Pending', 'released again');
call(ACC, 'stp.action', { id: s_aug.id, action: 'submit' });
ok(call(ACC, 'stp.action', { id: s_aug.id, action: 'approve' }).error.code === 'forbidden' && call(F, 'stp.action', { id: s_aug.id, action: 'reject', reason: 'Check dates' }).data.status === 'Draft', 'rejected back to draft');
const s_reg = call(ACC, 'stp.register', { from: '2027-07', to: '2027-08' }).data;
ok(s_reg.length === 4 && s_reg.filter((l) => l.status === 'Paid').length === 1 && s_reg[0].period === '2027-07', 'stipend register across months');
ok(call(ACC, 'stp.runs', { batch_id: s_bs.id }).data.map((r) => r.period + ':' + r.status).join() === '2027-08:Draft,2027-07:Paid', 'runs list');
const s_lump = call(ACC, 'entity.save', { entity: 'stipendrules', record: { course_id: s_stC.id, name: 'Completion award', basis: 'lump_sum', rate: 1500, min_attendance_pct: 0 } }).data;
const s_lr = call(ACC, 'stp.calc', { batch_id: s_bs.id, period: '2027-08', rule_id: s_lump.id }).data;
ok(s_lr.lines.find((l) => l.student_id === s_sp1.id).amount === 1500 && s_lr.lines.find((l) => l.student_id === s_sp2.id).status === 'Not eligible', 'lump sum in the final month for students who completed');

// ---------- 3c: expenses & costing ----------
const ex1 = call(ACC, 'entity.save', { entity: 'expenses', record: { batch_id: bm.id, category: 'Materials & kits', amount: '2,000', date: '2027-08-05', description: 'Practice files and pens', vendor: 'Stationery Mart', status: 'Approved' } });
ok(ex1.ok && ex1.data.status === 'Submitted' && ex1.data.centre_id === shl.id && ex1.data.project_id === prj.id && ex1.data.amount === 2000, 'expense submitted; centre and project from the batch; status cannot be set directly');
ok(/future/.test(call(ACC, 'entity.save', { entity: 'expenses', record: { batch_id: bm.id, category: 'Travel', amount: 10, date: '2027-09-01', description: 'x' } }).error.message), 'no future-dated expenses');
ok(/category/.test(call(ACC, 'entity.save', { entity: 'expenses', record: { batch_id: bm.id, category: 'Fun', amount: 10, date: '2027-08-05', description: 'x' } }).error.message), 'category must be from the list');
ok(call(ACC, 'exp.decide', { ids: [ex1.data.id], approve: true }).error.code === 'forbidden', 'accounts cannot approve');
const exM = call(F, 'entity.save', { entity: 'expenses', record: { centre_id: shl.id, category: 'Utilities', amount: 800, date: '2027-08-04', description: 'Electricity, August' } }).data;
ok(call(M, 'entity.save', { entity: 'expenses', record: { centre_id: shl.id, category: 'Utilities', amount: 1, date: '2027-08-04', description: 'x' } }).error.code === 'forbidden' && call(M, 'stp.runs', { batch_id: s_bs.id }).error.code === 'forbidden' && call(M, 'fee.dues', {}).error.code === 'forbidden', 'centre manager has no money access');
ok(call(F, 'exp.decide', { ids: [exM.id], approve: true }).error.code === 'forbidden' && call(A, 'exp.decide', { ids: [exM.id], approve: true }).ok, 'nobody approves their own expense (Super Admin excepted)');
ok(/reason/.test(call(F, 'exp.decide', { ids: [ex1.data.id], approve: false }).error.message), 'rejecting needs a reason');
call(F, 'exp.decide', { ids: [ex1.data.id], approve: false, reason: 'Attach the bill' });
ok(call(ACC, 'entity.save', { entity: 'expenses', record: { id: ex1.data.id, description: 'Practice files and pens (bill attached)' } }).data.status === 'Submitted', 'fixing a rejected expense resubmits it');
const exUp = call(ACC, 'exp.upload', { id: ex1.data.id, name: 'bill.pdf', mime: 'application/pdf', data: 'JVBERi0xLjQK' }).data;
ok(exUp.bill_file_id && P.drive.files[exUp.bill_file_id].path === 'Centres/SHL/Expenses/2027-28' && /\.pdf$/.test(call(ACC, 'exp.file', { id: ex1.data.id }).data.name), 'bill stored in Drive by year');
ok(/approved before/.test(call(ACC, 'exp.paid', { ids: [ex1.data.id], paid_on: '2027-08-06', mode: 'UPI', reference: 'U1' }).error.message), 'pay only after approval');
call(F, 'exp.decide', { ids: [ex1.data.id], approve: true });
ok(/reference/.test(call(ACC, 'exp.paid', { ids: [ex1.data.id], paid_on: '2027-08-06', mode: 'UPI' }).error.message), 'payment reference needed');
ok(call(ACC, 'exp.paid', { ids: [ex1.data.id], paid_on: '2027-08-06', mode: 'UPI', reference: 'UPI55' }).data.updated === 1, 'expense paid');
ok(/cannot be changed/.test(call(ACC, 'entity.save', { entity: 'expenses', record: { id: ex1.data.id, amount: 1 } }).error.message) && /cannot be deleted/.test(call(ACC, 'entity.delete', { entity: 'expenses', id: ex1.data.id }).error.message), 'paid expense is locked');
// Trainer pay from the sessions taught
call(A, 'entity.save', { entity: 'trainers', record: { id: trA.id, pay_basis: 'Per hour', pay_rate: 300 } });
let tp = call(ACC, 'exp.trainerPay', { batch_id: ba.id }).data;
const tpl1 = tp.lines.find((l) => l.trainer_id === trA.id);
ok(tp.held_days === 3 && tpl1.days === 3 && tpl1.hours === 18 && tpl1.amount === 5400 && /scheduled hours/.test(tpl1.note), 'per hour: 3 days × 6 h × ₹300');
call(ACC, 'exp.trainerPay', { batch_id: ba.id, commit: true });
tp = call(ACC, 'exp.trainerPay', { batch_id: ba.id, commit: true }).data;
const tpExp = P.tables.Expenses.filter((e) => e.source === 'trainer_pay' && e.batch_id === ba.id);
ok(tpExp.length === 1 && tpExp[0].amount === 5400 && tpExp[0].status === 'Submitted' && tp.lines[0].existing.id === tpExp[0].id, 'trainer pay expense created once (re-running updates it)');
call(A, 'entity.save', { entity: 'trainers', record: { id: trA.id, pay_basis: 'Per batch', pay_rate: 14000 } });
ok(call(ACC, 'exp.trainerPay', { batch_id: ba.id }).data.lines[0].amount === 3000, 'per batch: share of days taught (3 of 14)');
// Costing
const cst = call(ACC, 'exp.costing', { by: 'batch' }).data;
const cm = cst.rows.find((r) => r.key === bm.id);
ok(cm && cm.cost === 2000 && cm.by_category['Materials & kits'] === 2000 && cm.enrolled === 1 && cm.certified === 1 && cm.placed === 1 && cm.per_student === 2000 && cm.per_placed === 2000, 'cost per batch, per student, per certified and per placed student');
ok(cm.income > 0 && cm.margin === cm.income - cm.cost, 'income from bills and fees, and the margin');
ok(cst.centre_costs.some((c) => c.centre === 'SHL' && c.cost === 800), 'centre-level costs shown separately');
ok(call(ACC, 'exp.costing', { by: 'centre' }).data.rows.find((r) => /^SHL/.test(r.label)).cost >= 2000, 'costing by centre');
ok(call(TA, 'exp.costing', {}).ok === false, 'trainer cannot see costing');

// ---------- 3d: student portal ----------
call(A, 'entity.save', { entity: 'students', record: { id: sx.id, dob: '2003-05-14' } });
ok(call(null, 'portal.config', {}).data.open === false && call(null, 'portal.login', { id: sx.id, dob: '2003-05-14' }).error.code === 'forbidden', 'portal closed until switched on');
call(A, 'settings.save', { values: { portal_enabled: 'yes' } });
ok(call(null, 'portal.login', { id: sx.id, dob: '2003-05-15' }).error.code === 'auth', 'wrong date of birth refused');
const q_pLogin = call(null, 'portal.login', { id: sx.id.toLowerCase(), dob: '2003-05-14' });
ok(q_pLogin.ok && q_pLogin.data.name === 'Zed Complete', 'sign in with student ID (any case) + date of birth');
const q_PT = q_pLogin.data.token;
call(A, 'entity.save', { entity: 'students', record: { id: s_sp2.id, dob: '2004-01-01' } });
for (let i = 0; i < 5; i++) call(null, 'portal.login', { id: '98555 00002', dob: '2000-01-01' });
ok(call(null, 'portal.login', { id: '9855500002', dob: '2004-01-01' }).error.code === 'locked', 'locked after 5 wrong tries in an hour');
const q_ph = call(q_PT, 'portal.home', {}).data;
const q_pb = q_ph.batches.find((b) => b.id === bm.id);
ok(q_ph.profile.name === 'Zed Complete' && q_pb && q_pb.attendance.pct === 100 && q_pb.timetable.length === 1 && q_pb.timetable[0].mark === 'P', 'own batch, timetable and attendance');
ok(q_pb.result && q_pb.result.result === 'Pass' && q_ph.certificates.length === 1 && q_ph.certificates[0].verify_code, 'result and certificate');
ok(!('bank_account_enc' in q_ph.profile) && !JSON.stringify(q_ph).includes('enc:'), 'no encrypted or private fields');
ok(call(q_PT, 'entity.list', { entity: 'students' }).error.code === 'session', 'portal token cannot use staff actions');
const q_cr = call(q_PT, 'portal.certificate', { certificate_id: q_ph.certificates[0].id, site_url: 'https://x/' });
ok(q_cr.ok && q_cr.data.student_name === 'Zed Complete' && q_cr.data.qr.startsWith('data:image/png'), 'own certificate to print');
const q_otherCert = P.tables.Certificates.find((c) => c.student_id !== sx.id && c.status !== 'Revoked');
ok(call(q_PT, 'portal.certificate', { certificate_id: q_otherCert.id }).error.code === 'not_found', 'cannot open another student’s certificate');
ok(/describe/.test(call(q_PT, 'portal.complaint', { category: 'Facility', description: 'bad' }).error.message), 'complaint needs a description');
const q_pc = call(q_PT, 'portal.complaint', { batch_id: bm.id, category: 'Facility', description: 'The fan in the classroom does not work.' }).data;
ok(/^CMP-/.test(q_pc.ticket_no) && call(M, 'entity.list', { entity: 'complaints' }).data.some((c) => c.ticket_no === q_pc.ticket_no && c.student_id === sx.id), 'portal complaint reaches the centre');
ok(call(q_PT, 'portal.home', {}).data.complaints.some((c) => c.ticket_no === q_pc.ticket_no && c.status === 'Open'), 'student tracks own complaint');
call(q_PT, 'portal.logout', {});
ok(call(q_PT, 'portal.home', {}).error.code === 'session', 'signed out');

// ---------- 3e: offline sync (late, repeated sends) ----------
const ofS = P.tables.Sessions.find((s) => s.batch_id === s_bs.id && s.date === '2027-08-05');
P.setClock('2027-08-06T03:00:00Z'); // next morning, back online
ok(/training day itself/.test(call(A, 'checkin', { session_id: ofS.id, mode: 'in' }).error.message), 'a fresh check-in for yesterday is still refused');
const atIn = '2027-08-05T04:35:00.000Z'; // 10:05 IST on the training day, made offline
let od = call(A, 'checkin', { session_id: ofS.id, mode: 'in', at: atIn, lat: '', lng: '' });
ok(od.ok && od.data.checkin.check_in_at === atIn, 'queued check-in keeps the device time');
ok(call(A, 'checkin', { session_id: ofS.id, mode: 'in', at: atIn }).ok, 'sending the same check-in again is harmless');
ok(/different day/.test(call(A, 'checkin', { session_id: ofS.id, mode: 'out', at: '2027-08-06T02:00:00.000Z' }).error.message), 'device time on another day refused');
const ph1 = call(A, 'photo.upload', { session_id: ofS.id, data: 'QQ', thumb: '', client_ref: 'dev-1-abc', taken_at: '2027-08-05T06:00:00.000Z' });
const ph2 = call(A, 'photo.upload', { session_id: ofS.id, data: 'QQ', thumb: '', client_ref: 'dev-1-abc', taken_at: '2027-08-05T06:00:00.000Z' });
const phs = P.tables.Photos.filter((x) => x.client_ref === 'dev-1-abc');
ok(ph1.ok && ph2.ok && phs.length === 1 && phs[0].taken_at === '2027-08-05T06:00:00.000Z', 'photo resent from the queue is stored once, with the time it was taken');
const ph3 = call(A, 'photo.upload', { session_id: ofS.id, data: 'QQ', thumb: '', client_ref: 'dev-1-xyz', taken_at: '2027-07-01T06:00:00.000Z' }).data;
ok(P.tables.Photos.find((x) => x.client_ref === 'dev-1-xyz').taken_at === '2027-08-06T03:00:' + P.tables.Photos.find((x) => x.client_ref === 'dev-1-xyz').taken_at.slice(17), 'implausible device time falls back to the upload time');

// ---------- Reports (5.21) ----------
const rc = call(A, 'rpt.catalog', {}).data;
ok(rc.reports.length === 15 && rc.can_export, 'Super Admin sees all 15 reports and may export');
const rcV = call(V, 'rpt.catalog', {}).data, rcT = call(TA, 'rpt.catalog', {});
ok(rcV.can_export === false && rcV.reports.some((r) => r.key === 'attendance') && !rcV.reports.some((r) => ['fees', 'costs', 'audit', 'trainers'].includes(r.key)), 'viewer sees only reports for modules it can view, no export');
ok(rcT.ok === false, 'trainer has no Reports module');
let rAllOk = true;
for (const r of rc.reports.filter((r) => !r.link)) {
  const res = call(A, 'rpt.run', { key: r.key, filters: r.key === 'attendance' ? { batch_id: bm.id } : {} });
  const good = res.ok && res.data.title === r.title && res.data.tables.length && res.data.tables.every((t) => Array.isArray(t.rows) && t.columns.every((c) => c.k && c.l));
  if (!good) { rAllOk = false; console.log('  report failed: ' + r.key, res.error || ''); }
}
ok(rAllOk, 'every report runs for the Super Admin');
const rAtt = call(A, 'rpt.run', { key: 'attendance', filters: { batch_id: bm.id } }).data;
const rAttZ = rAtt.tables[0].rows.find((r) => r.student_id === sx.id);
ok(rAttZ && rAttZ.pct === 100 && rAtt.tables[0].columns.some((c) => c.t === 'mark') && rAtt.tables[0].total.name, 'attendance register grid with % and daily totals');
ok(/batch/.test(call(A, 'rpt.run', { key: 'attendance', filters: {} }).error.message), 'register needs a batch');
ok(/after the end/.test(call(A, 'rpt.run', { key: 'enrolment', filters: { from: '2027-02-01', to: '2027-01-01' } }).error.message), 'date range checked');
const rCost = call(A, 'rpt.run', { key: 'costs', filters: { batch_id: bm.id } }).data;
ok(rCost.tables[0].total.cost === 2000 && rCost.tables[0].total.per_placed === 2000, 'cost per batch report');
const rPlc = call(A, 'rpt.run', { key: 'placements', filters: { batch_id: bm.id } }).data;
ok(rPlc.tables[0].total.placed === 1 && rPlc.tables[1].rows.length >= 1 && rPlc.tables[1].rows[0].employer, 'placement report with placed students');
const rEnr = call(A, 'rpt.run', { key: 'enrolment', options: { by: 'centre' }, filters: { project_id: prj.id } }).data;
ok(rEnr.tables[0].rows.some((r) => /^SHL/.test(r.label) && r.target > 0) && rEnr.tables[0].total.enrolled > 0, 'enrolment against centre targets');
const rEnrV = call(V, 'rpt.run', { key: 'enrolment', options: { by: 'centre' } }).data;
ok(rEnrV.tables[0].rows.every((r) => /^TUR/.test(r.label)), 'viewer report limited to own centre');
const rDem = call(A, 'rpt.run', { key: 'demographics', options: { dim: 'gender' } }).data;
ok(rDem.tables[0].total.total === rDem.tables[0].rows.reduce((a, r) => a + r.total, 0), 'demographics totals add up');
ok(call(V, 'rpt.run', { key: 'fees', filters: {} }).error.code === 'forbidden', 'viewer cannot run the fees report');
ok(call(M, 'rpt.run', { key: 'complaints', filters: {} }).data.tables[2].rows.some((r) => r.ticket === q_pc.ticket_no), 'complaint register shows the portal complaint');
ok(!JSON.stringify(call(A, 'rpt.run', { key: 'stipends', filters: {} }).data).includes('enc:'), 'no encrypted values in reports');
ok(call(V, 'rpt.exported', { key: 'enrolment', format: 'xlsx' }).error.code === 'forbidden', 'viewer without download rights cannot export');
ok(call(M, 'rpt.exported', { key: 'enrolment', format: 'pdf', filters_text: 'Centre: SHL' }).ok, 'manager export is allowed');
const rAud = call(A, 'rpt.run', { key: 'audit', options: { user: 'mgr@' } }).data;
ok(rAud.tables[0].rows[0].action === 'export' && /Enrolment vs target downloaded as PDF/.test(rAud.tables[0].rows[0].summary), 'exports are written to the audit log');

// ---------- Projects & money locked to Super Admin, Founder & CEO, Accounts ----------
{
  const MONEY = ['projects', 'finance', 'inventory', 'fees', 'stipends', 'expenses'];
  const pm = (t) => call(t, 'meta.get').data.permissions;
  ok([M, TA, C, V].every((t) => MONEY.every((k) => !pm(t)[k].view)), 'other roles see no Projects & money module');
  ok(MONEY.every((k) => pm(F)[k].view && pm(F)[k].create && pm(AC)[k].view), 'Founder & CEO and Accounts keep them');
  // Even if the permission table says yes, the lock wins (old live rows, a hand-edited sheet).
  P.tables.Roles.filter((r) => r.role === 'centre_manager' && r.module === 'fees').forEach((r) => { r.can_view = true; });
  if (!P.tables.Roles.some((r) => r.role === 'centre_manager' && r.module === 'fees' && !r.is_deleted)) P.tables.Roles.push({ id: 'ROLX', role: 'centre_manager', module: 'fees', can_view: true });
  ok(!pm(M).fees.view && call(M, 'fee.dues', {}).error.code === 'forbidden', 'a stray table row does not reopen money for a centre manager');
  const rg = call(A, 'roles.get').data;
  ok(rg.roles.some((r) => r.key === 'founder_ceo' && r.label === 'Founder & CEO') && rg.money_roles.join() === 'super_admin,founder_ceo,accounts', 'roles list has Founder & CEO and the money roles');
  const mx = { centre_manager: { finance: { view: true, edit: true } }, founder_ceo: { finance: { view: true, create: true, edit: true, delete: true, export: true } } };
  const after = call(A, 'roles.saveMatrix', { matrix: mx }).data.matrix;
  ok(!after.centre_manager.finance?.view && after.founder_ceo.finance.view, 'saving the table cannot give a money module to a centre manager');
  ok(call(F, 'finance.overview', { project_id: prj.id }).ok && call(M, 'finance.overview', { project_id: prj.id }).error.code === 'forbidden', 'finance overview: founder yes, manager no');
  ok(call(F, 'rpt.catalog', {}).data.reports.some((r) => r.key === 'fees') && !call(M, 'rpt.catalog', {}).data.reports.some((r) => ['fees', 'stipends', 'costs', 'inventory'].includes(r.key)), 'money reports follow the lock');
}

// ---------- Daily reports & photos list ----------
{
  const dl = call(A, 'daily.log', { from: '2026-12-01', to: '2026-12-01' }).data;
  const r1 = dl.rows.find((r) => r.report === 'submitted');
  ok(r1 && r1.summary === 'Covered units 1 and 2' && r1.units === 2 && r1.photos >= 1 && r1.thumbs.length >= 1 && r1.trainer, 'daily log row: report, units, photos, trainer');
  ok(call(A, 'daily.log', { from: '2026-12-01', to: '2026-12-01', status: 'pending' }).data.rows.every((r) => r.report !== 'submitted'), 'filter: not submitted');
  ok(call(TB, 'daily.log', { from: '2026-12-01', to: '2026-12-01' }).data.rows.every((r) => r.batch_id !== r1.batch_id), 'other trainer does not see the batch');
  ok(call(TA, 'daily.log', { from: '2026-12-01', to: '2026-12-01' }).data.rows.some((r) => r.session_id === r1.session_id), 'own trainer sees it');
  ok(/after the end/.test(call(A, 'daily.log', { from: '2026-12-05', to: '2026-12-01' }).error.message), 'date order checked');
  ok(call(C, 'daily.log', {}).error.code === 'forbidden', 'counsellor has no daily reports access');
  ok(call(A, 'daily.log', { from: '2026-11-01', to: '2099-01-01' }).data.to === call(A, 'daily.log', {}).data.today, 'future end date clipped to today');
}

// ---------- Student import: different people are not duplicates; real ones say what matches ----------
{
  const imp = (rows, extra = {}, t = A) => call(t, 'students.import', { rows, defaults: { centre_id: shl.id, project_id: prj.id }, ...extra }).data;
  const four = (f) => [1, 2, 3, 4].map((i) => ({ name: 'Imp New ' + i, phone: '970000001' + i, ...f(i) }));
  let r = imp(four(() => ({ ee_reg_no: 'Shillong' })));
  ok(r.valid === 4 && !r.duplicates.length && r.alerts.length === 1 && /Shillong/.test(r.alerts[0]) && /4 rows/.test(r.alerts[0]), 'office name in the registration column: not duplicates, one clear alert');
  ok(['NA', 'N/A', '-', 'nil', 'Pending', '0', 'Not available'].every((v) => { const x = imp(four(() => ({ ee_reg_no: v }))); return x.valid === 4 && !x.duplicates.length && !x.alerts.length; }), 'placeholders for no registration number are blank');
  r = imp(four((i) => ({ phone: '9700000099' })));
  ok(r.valid === 1 && r.duplicates.length === 3 && r.duplicates.every((d) => d.can_import && d.matches.every((m) => m.fields.join() === 'phone')) && r.duplicates[2].matches.length === 3, 'shared mobile, different names: asked, not refused; every clash listed');
  ok(imp(four(() => ({ phone: '9700000099' })), { allow: [3, 5] }).valid === 3, 'ticked rows are accepted');
  r = imp([{ name: 'Same Person', phone: '9700000050', _row: 7 }, { name: 'same  person.', phone: '+91 97000 00050', _row: 11 }], { allow: [11] });
  ok(r.valid === 1 && r.duplicates[0].row === 11 && !r.duplicates[0].can_import && r.duplicates[0].matches[0].other.row === 7 && r.duplicates[0].matches[0].fields.join() === 'phone,name', 'same mobile and name is a duplicate even if ticked; file row numbers kept');
  r = imp([{ name: 'P One', phone: '9700000060', ee_reg_no: 'EE/SHL/77' }, { name: 'P Two', phone: '9700000061', ee_reg_no: 'ee/shl/77' }], { allow: [3] });
  ok(r.valid === 1 && !r.duplicates[0].can_import && r.duplicates[0].matches[0].fields.join() === 'ee_reg_no' && r.duplicates[0].matches[0].other.name === 'P One', 'same registration number is a duplicate and names the other row');
  const ex = P.tables.Students.find((s) => s.name === 'Imp Three');
  r = imp([{ name: 'Imp Three', phone: '0' + ex.phone }]);
  ok(r.duplicates[0].matches[0].other.id === ex.id && r.duplicates[0].matches[0].other.phone === ex.phone && r.duplicates[0].matches[0].other.centre === 'SHL', 'clash with a registered student shows who and where');
  r = imp([{ name: 'E One', phone: '9.87654E+09' }, { name: 'E Two', phone: '98765' }, { name: '', phone: '' }, { name: 'E Four', phone: '9700000070', dob: '31/31/2001' }]);
  ok(r.errors.length === 4 && /9\.87654E\+09/.test(r.errors[0].messages[0]) && /Excel/.test(r.errors[0].messages[0]) && /“98765” has 5 digits/.test(r.errors[1].messages[0]) && r.errors[2].messages.length === 2 && /31\/31\/2001/.test(r.errors[3].messages[0]), 'errors quote the exact value');
  r = imp([1, 2, 3].map((i) => ({ name: 'L ' + i, phone: '970000008' + i + ' / 0364-2224444' })));
  ok(r.valid === 3 && !r.duplicates.length, 'a second number in the mobile cell does not clash');
  r = imp([1, 2].map((i) => ({ name: 'Z ' + i, phone: '970000009' + i + '.0' })), { commit: true });
  ok(r.inserted.length === 2 && P.tables.Students.find((s) => s.name === 'Z 1').phone === '9700000091', 'trailing .0 from a spreadsheet removed');
  r = imp([{ name: 'Z 1 sister', phone: '9700000091' }], { commit: true });
  ok(r.inserted.length === 0 && imp([{ name: 'Z 1 sister', phone: '9700000091', ee_reg_no: 'NA' }], { commit: true, allow: [2] }).inserted.length === 1, 'shared mobile is saved only when ticked');
  call(A, 'entity.save', { entity: 'students', record: { name: 'Tura Only', phone: '9700000095', centre_id: tur.id, project_id: prj.id } });
  const hid = imp([{ name: 'Tura Only', phone: '9700000095' }], {}, M).duplicates[0].matches[0].other;
  ok(hid.hidden && hid.name === '' && !hid.phone && hid.centre === 'TUR', 'another centre\u2019s student: only ID and centre are shown');
  ok(/Choose the centre/.test(call(M, 'students.import', { rows: [{ name: 'No Centre', phone: '9700000098' }], defaults: {} }).error.message), 'a centre-limited person must choose a centre');
  const n1 = call(A, 'entity.save', { entity: 'students', record: { name: 'Na One', phone: '9700000096', centre_id: shl.id, ee_reg_no: 'NA' } }), n2 = call(A, 'entity.save', { entity: 'students', record: { name: 'Na Two', phone: '9700000097', centre_id: shl.id, ee_reg_no: 'NA' } });
  ok(n1.ok && n2.ok && n2.data.ee_reg_no === '', 'register form: NA is not a registration number either');
}

// Regression: Phase 0 rules still hold
ok(/own account/.test(call(A, 'entity.setActive', { entity: 'users', id: meta.me.id, active: false }).error.message), 'cannot deactivate self');
ok(call(V, 'entity.list', { entity: 'users' }).error.code === 'forbidden', 'viewer cannot list users');
ok(call(V, 'entity.list', { entity: 'centres' }).data.length === 1, 'viewer sees own centre only');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
