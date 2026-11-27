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
      readFile(id) { return this.files[id].b64; }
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

// Regression: Phase 0 rules still hold
ok(/own account/.test(call(A, 'entity.setActive', { entity: 'users', id: meta.me.id, active: false }).error.message), 'cannot deactivate self');
ok(call(V, 'entity.list', { entity: 'users' }).error.code === 'forbidden', 'viewer cannot list users');
ok(call(V, 'entity.list', { entity: 'centres' }).data.length === 1, 'viewer sees own centre only');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
