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
    { name: 'View', email: 'v@x.com', role: 'viewer', centres: ['TUR'] }
  ]
});
ok(added.includes('course JRES-15') && added.includes('project JRP-2026'), 'seed adds course + project');
ok(ce_seed(P, { adminEmail: 'boss@x.com' }).length === 0, 'seed is idempotent');

const call = (token, action, payload) => ce_handle(P, { action, token, payload });
const login = (email) => call(null, 'auth.login', { email }).data.token;
const A = login('boss@x.com'), M = login('mgr@x.com'), TA = login('ta@x.com'), TB = login('tb@x.com'), C = login('c@x.com'), V = login('v@x.com');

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
const kb = call(TA, 'kit.batch', { batch_id: b1.data.id }).data;
ok(kb.kit.length === 9 && kb.students.length === 3 && kb.can_issue && kb.stock.every((s) => s.balance === 0), 'kit view: 9 items, no stock yet');
const noStock = call(TA, 'kit.issue', { batch_id: b1.data.id, student_ids: [s1.data.id] });
ok(noStock.error.code === 'stock' && /Bookmark \(have 0, need 2\)/.test(noStock.error.message), 'issue blocked without stock');
ok(call(TA, 'stock.move', { centre_id: shl.id, items: [{ name: 'Pen', qty: 5 }] }).error.code === 'forbidden', 'trainer cannot receive stock');
const kitNames = kb.kit.map((k) => k.name);
const recv = call(M, 'stock.move', { centre_id: shl.id, type: 'received', items: kitNames.map((n) => ({ name: n, qty: 40 })), note: 'Delivery 1' });
ok(recv.ok && recv.data.balances.find((b) => b.item === 'Bookmark').balance === 40, 'manager receives stock');
ok(call(M, 'stock.move', { centre_id: tur.id, items: [{ name: 'Pen', qty: 1 }] }).error.code === 'validation', 'manager cannot stock another centre');
ok(/Explain/.test(call(M, 'stock.move', { centre_id: shl.id, type: 'adjustment', items: [{ name: 'Pen', qty: -1 }] }).error.message), 'adjustment needs note');
ok(/Signature missing/.test(call(TA, 'kit.issue', { batch_id: b1.data.id, student_ids: [s1.data.id], ack_type: 'signature' }).error.message), 'signature required when chosen');
const sig = call(TA, 'kit.issue', { batch_id: b1.data.id, student_ids: [s1.data.id], ack_type: 'signature', ack_data: 'data:image/png;base64,AAAA' }).data;
ok(sig.students.find((s) => s.student_id === s1.data.id).kit.status === 'issued' && sig.stock.find((s) => s.name === 'Bookmark').balance === 38, 'kit issued with signature, stock reduced');
ok(/already received/.test(call(TA, 'kit.issue', { batch_id: b1.data.id, student_ids: [s1.data.id] }).error.message), 'no double issue');
ok(/one student/.test(call(TA, 'kit.issue', { batch_id: b1.data.id, student_ids: [s2.id, s3.id], ack_type: 'signature', ack_data: 'data:image/png;base64,A' }).error.message), 'signature is per student');
call(TA, 'kit.issue', { batch_id: b1.data.id, student_ids: [s2.id] });
const ni = call(TA, 'kit.notIssued', { batch_id: b1.data.id, student_id: s3.id, reason: 'Dropped out before kit day' }).data;
ok(ni.students.find((s) => s.student_id === s3.id).kit.status === 'not_issued', 'not-issued reason recorded');
ok(call(TB, 'kit.batch', { batch_id: b1.data.id }).error.code === 'not_found', 'other trainer cannot see kits');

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

// Regression: Phase 0 rules still hold
ok(/own account/.test(call(A, 'entity.setActive', { entity: 'users', id: meta.me.id, active: false }).error.message), 'cannot deactivate self');
ok(call(V, 'entity.list', { entity: 'users' }).error.code === 'forbidden', 'viewer cannot list users');
ok(call(V, 'entity.list', { entity: 'centres' }).data.length === 1, 'viewer sees own centre only');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
