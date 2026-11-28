/**
 * CohortEngine shared seed data. Used by backend setup() and by demo mode.
 * Idempotent: only fills what is missing, so it is safe to run on a live spreadsheet.
 */
var CE_SEED_LISTS = {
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
    'Education certificate', 'Category certificate', 'Bank passbook', 'Other'],
  category: ['ST', 'SC', 'OBC', 'General', 'Other'],
  id_type: ['Aadhaar', 'Voter ID', 'PAN', 'Passport', 'Driving licence', 'Other'],
  employment_type: ['Staff', 'Contract / guest'],
  pay_basis: ['Per day', 'Per batch', 'Per month', 'Per hour']
};

/** Employment Exchanges from proposal BEG-QUO-2026-0001 (public government offices). [code, name, district, batches] */
var CE_SEED_CENTRES = [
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

var CE_SEED_COURSE = {
  code: 'JRES-15', name: 'Job Readiness & Employability Skills',
  description: 'Prepares job seekers for today’s job market: career planning, resumes, job search, interviews and workplace competencies.',
  duration_days: '14', hours_per_day: '6', certificate_issuer: 'Self', certificate_body: '', min_attendance_pct: '80',
  is_paid: false, fee_amount: '', has_stipend: false, stipend_note: '',
  units: ['Understanding the Job Market', 'Self-Discovery & Career Planning', 'Resume Writing Essentials', 'The Job Search Process',
    'Interview Preparation', 'Interview Performance & Communication', 'Workplace Etiquette & Professionalism',
    'Communication Skills in the Workplace', 'Time Management & Work-Life Balance', 'Problem-Solving & Decision-Making',
    'Adaptability & Resilience', 'Personal Finance Fundamentals', 'Workplace Ethics & Integrity', 'Workplace Health & Safety',
    'Lifelong Learning & Growth'],
  kit_items: [['Career Roadmap cum Tracker', 1], ['Interview Guide Booklet', 1], ['Study Material/Notes', 1], ['Bookmark', 2],
    ['Pen', 1], ['Pencil', 1], ['Eraser', 1], ['Thank You Note', 1], ['File Cover', 1]],
  external_assessments: ['Job Affinity Test'],
  external_courses: ['UNICEF Digital Productivity']
};

var CE_SEED_SETTINGS = {
  org_name: 'The Beginners', org_tagline: 'Where we create leaders', org_address: 'Mawkhar, Shillong, Meghalaya – 793001',
  org_phone: '', org_email: '', org_website: '', org_pan: '', org_gstin: '',
  signatory_name: '', signatory_designation: 'Authorized Signatory',
  attendance_min_pct: '80', photos_min_per_day: '2', session_hours: '6',
  bill_prefix: 'BEG-BILL', bank_details: '', public_enquiry_enabled: 'no',
    certificate_prefix: 'BEG-CERT', receipt_prefix: 'BEG-RCPT', portal_enabled: 'no', grade_bands: 'A+:90, A:80, B:65, C:50, D:40', public_site_url: ''
};

/**
 * opts: { adminEmail, adminName, demoUsers: [{name,email,role,designation,centres:[codes]}] }
 * Returns a short summary of what was added.
 */
var CE_SEED_TEMPLATES = [
  ['Welcome to the batch', 'Welcome', 'Any', 'Welcome to {course}',
    'Dear {first_name}, welcome to {course} ({batch_code}) at {venue}. Classes start on {start_date}, {start_time} to {end_time}. Please bring your ID proof and Employment Exchange registration slip on the first day.\n- {org_name}, {org_phone}'],
  ['Class reminder', 'Reminder', 'Any', 'Class reminder: {next_class_date}',
    'Dear {first_name}, reminder: your {course} class is on {next_class_date} at {start_time}, {venue}. Please be on time.\n- {org_name}'],
  ['Absent today', 'Attendance', 'Any', 'We missed you today',
    'Dear {first_name}, you were absent from {course} ({batch_code}) today. Regular attendance is needed to complete the course and get the certificate. Please call us if you need help: {org_phone}.\n- {org_name}'],
  ['Documents pending', 'Documents', 'Any', 'Documents needed',
    'Dear {first_name}, some of your documents are still pending for {course}. Please bring them to {venue} at the earliest.\n- {org_name}, {org_phone}'],
  ['Assessment schedule', 'Assessment', 'Any', 'Your final assessment',
    'Dear {first_name}, the final assessment for {course} ({batch_code}) will be held on {next_class_date} at {venue}. All the best!\n- {org_name}'],
  ['Result', 'Result', 'Any', 'Your result',
    'Dear {first_name}, your result for {course}: {result}, grade {grade} ({score}).\n- {org_name}'],
  ['Certificate ready', 'Certificate', 'Any', 'Your certificate is ready',
    'Dear {first_name}, congratulations! Your certificate {cert_no} for {course} is ready. Anyone can check it at {verify_url}\n- {org_name}'],
  ['Enquiry follow-up', 'Enquiry', 'Any', 'About your enquiry',
    'Dear {first_name}, thank you for your interest in training with {org_name}. We would like to tell you about our upcoming free courses. Please call us at {org_phone}.'],
  ['Feedback request', 'Feedback', 'Any', 'Tell us about your training',
    'Dear {first_name}, thank you for attending {course} ({batch_code}). Please tell us what you thought — it takes 2 minutes: {feedback_link}\n- {org_name}'],
  ['Fee reminder', 'Fees', 'Any', 'Fee due: {fee_due}',
    'Dear {first_name}, a fee payment of {fee_due} for {course} ({batch_code}) is due by {fee_due_date}. Total balance: {fee_balance}. Please pay at the centre or call {org_phone}.\n- {org_name}'],
  ['Complaint update', 'Complaint', 'Any', 'Update on your complaint',
    'Dear {first_name}, this is an update on the complaint you raised with {org_name}. Please contact us at {org_phone} for details.']
];
var CE_SEED_FEEDBACK_FORMS = [
  { name: 'End-of-course feedback', kind: 'End-of-course', intro: 'Your answers help us improve the training. Please be honest.', questions: [
    { id: 'content', text: 'How useful was the course content for finding a job?', type: 'rating', required: 'yes' },
    { id: 'explain', text: 'How well did the trainer explain things?', type: 'rating', required: 'yes' },
    { id: 'punctual', text: 'Did the trainer come on time and complete the classes?', type: 'rating', required: 'yes' },
    { id: 'practice', text: 'How useful were the practical activities (mock interviews, CV writing, role plays)?', type: 'rating', required: 'yes' },
    { id: 'venue', text: 'How was the venue (seating, light, fans, toilets, drinking water)?', type: 'rating', required: 'yes' },
    { id: 'kit', text: 'How useful was the training kit you received?', type: 'rating', required: 'no' },
    { id: 'confident', text: 'Do you feel more confident to apply for jobs now?', type: 'yesno', required: 'yes' },
    { id: 'recommend', text: 'Would you recommend this training to a friend?', type: 'yesno', required: 'yes' },
    { id: 'best', text: 'What did you find most useful?', type: 'text', required: 'no' },
    { id: 'improve', text: 'What should we improve?', type: 'text', required: 'no' }] },
  { name: 'Mid-course check-in', kind: 'Mid-course', intro: 'A quick check halfway through the course.', questions: [
    { id: 'pace', text: 'How is the pace of the classes?', type: 'choice', options: 'Too slow, Just right, Too fast', required: 'yes' },
    { id: 'understand', text: 'How well are you understanding the lessons?', type: 'rating', required: 'yes' },
    { id: 'support', text: 'Does the trainer help when you have doubts?', type: 'rating', required: 'yes' },
    { id: 'problem', text: 'Is anything making it hard for you to attend or learn?', type: 'text', required: 'no' }] }
];
function ce_seed(P, opts) {
  opts = opts || {};
  var added = [];
  var who = 'setup';
  var stamp = ce_stamp(P, who);
  var withStamp = function (o) { Object.keys(stamp).forEach(function (k) { o[k] = stamp[k]; }); return o; };

  // Settings
  var have = ce_settingsMap(P);
  Object.keys(CE_SEED_SETTINGS).forEach(function (k) { if (!(k in have)) P.store.insert('Settings', { key: k, value: CE_SEED_SETTINGS[k] }); });

  // Message templates: add any starter template whose name is missing.
  var tnames = ce_live(P.store.all('MessageTemplates')).map(function (t) { return t.name; });
  var trows = CE_SEED_TEMPLATES.filter(function (t) { return tnames.indexOf(t[0]) === -1; }).map(function (t) {
    return withStamp({ id: P.store.nextId('TPL'), name: t[0], purpose: t[1], channel: t[2], subject: t[3], body: t[4], active: true });
  });
  if (trows.length) { P.store.insertMany('MessageTemplates', trows); added.push(trows.length + ' message templates'); }

  // Feedback forms: add starter forms whose name is missing.
  var fnames = ce_live(P.store.all('FeedbackForms')).map(function (f) { return f.name; });
  var frows = CE_SEED_FEEDBACK_FORMS.filter(function (f) { return fnames.indexOf(f.name) === -1; }).map(function (f) {
    return withStamp({ id: P.store.nextId('FBF'), name: f.name, kind: f.kind, intro: f.intro, questions: JSON.stringify(f.questions), active: true });
  });
  if (frows.length) { P.store.insertMany('FeedbackForms', frows); added.push(frows.length + ' feedback forms'); }

  // Lists: add any list that does not exist yet.
  var lists = ce_live(P.store.all('Lists'));
  var rows = [];
  Object.keys(CE_SEED_LISTS).forEach(function (name) {
    if (lists.some(function (l) { return l.list_name === name; })) return;
    CE_SEED_LISTS[name].forEach(function (label, i) {
      rows.push(withStamp({ id: P.store.nextId('LST'), list_name: name, value: label, label: label, color: '', sort_order: (i + 1) * 10, is_final: false, is_success: false, active: true }));
    });
    added.push('list ' + name);
  });
  if (rows.length) P.store.insertMany('Lists', rows);

  // Enquiry pipeline stages (final stages close an enquiry; "Converted" is the successful one).
  if (!lists.some(function (l) { return l.list_name === 'enquiry_stage'; })) {
    var stages = [['New', false, false], ['Contacted', false, false], ['Counselled', false, false], ['Documents pending', false, false], ['Eligible', false, false],
      ['Converted', true, true], ['Not interested', true, false], ['Not eligible', true, false], ['Not reachable', true, false]];
    P.store.insertMany('Lists', stages.map(function (s, i) {
      return withStamp({ id: P.store.nextId('LST'), list_name: 'enquiry_stage', value: s[0], label: s[0], color: '', sort_order: (i + 1) * 10, is_final: s[1], is_success: s[2], active: true });
    }));
    added.push('list enquiry_stage');
  }

  // Roles: add default permissions for any role that has none.
  var roles = ce_live(P.store.all('Roles'));
  rows = [];
  Object.keys(CE_ROLE_DEFAULTS).forEach(function (role) {
    var existing = roles.filter(function (r) { return r.role === role; }).map(function (r) { return r.module; });
    Object.keys(CE_ROLE_DEFAULTS[role]).forEach(function (mod) {
      if (existing.indexOf(mod) !== -1) return;
      var s = CE_ROLE_DEFAULTS[role][mod];
      rows.push(withStamp({ id: P.store.nextId('ROL'), role: role, module: mod, can_view: s.indexOf('V') !== -1, can_create: s.indexOf('C') !== -1, can_edit: s.indexOf('E') !== -1, can_delete: s.indexOf('D') !== -1, can_export: s.indexOf('X') !== -1 }));
    });
  });
  if (rows.length) { P.store.insertMany('Roles', rows); added.push(rows.length + ' permission rows'); }

  // Centres
  var centreIds = {};
  var centres = ce_live(P.store.all('Centres'));
  if (!centres.length) {
    rows = CE_SEED_CENTRES.map(function (c) {
      var id = P.store.nextId('CEN');
      centreIds[c[0]] = id;
      return withStamp({ id: id, code: c[0], name: c[1], type: 'Employment Exchange', address: '', district: c[2], state: 'Meghalaya', pincode: '', lat: '', lng: '', contact_person: '', contact_phone: '', contact_email: '', capacity: '20', drive_folder_id: P.drive.ensureFolder(['Centres', c[0]]), active: true });
    });
    P.store.insertMany('Centres', rows);
    added.push('13 centres');
  } else centres.forEach(function (c) { centreIds[c.code] = c.id; });

  // Course
  var courses = ce_live(P.store.all('Courses'));
  var course = courses.filter(function (c) { return c.code === CE_SEED_COURSE.code; })[0];
  if (!courses.length) {
    var c = CE_SEED_COURSE;
    course = withStamp({
      id: P.store.nextId('CRS'), code: c.code, name: c.name, description: c.description, duration_days: c.duration_days, hours_per_day: c.hours_per_day,
      units: JSON.stringify(c.units.map(function (t, i) { return { seq: i + 1, title: t, hours: '' }; })),
      kit_items: JSON.stringify(c.kit_items.map(function (k) { return { name: k[0], qty: k[1] }; })),
      certificate_issuer: c.certificate_issuer, certificate_body: c.certificate_body,
      external_assessments: JSON.stringify(c.external_assessments), external_courses: JSON.stringify(c.external_courses),
      min_attendance_pct: c.min_attendance_pct, is_paid: c.is_paid, fee_amount: c.fee_amount, has_stipend: c.has_stipend, stipend_note: c.stipend_note, active: true
    });
    P.store.insert('Courses', course);
    added.push('course ' + c.code);
  }

  // Project
  var projects = ce_live(P.store.all('Projects'));
  if (!projects.length) {
    var targets = CE_SEED_CENTRES.map(function (c) { return { centre_id: centreIds[c[0]], batches: c[3], students: c[3] * 20 }; });
    P.store.insert('Projects', withStamp({
      id: P.store.nextId('PRJ'), code: 'JRP-2026', name: 'Job Readiness Project for Employment Exchange Candidates',
      ref_no: 'BEG-QUO-2026-0001', ref_date: '2026-11-20',
      funder: 'Department of Employment and Craftsmen Training (DECT), Government of Meghalaya',
      funder_address: 'The Director, DECT, Shillong – 793001, Meghalaya', status: 'Approved',
      start_date: '2026-11-01', end_date: '2027-03-31',
      description: 'Job readiness and employability training for job seekers registered with the Employment Exchanges of Meghalaya.',
      course_name: 'Job Readiness & Employability Skills (15 units, 14 working days)', course_ids: course ? course.id : '',
      batch_size: '20', target_batches: '48', target_students: '960', sanctioned_amount: '',
      centre_targets: JSON.stringify(targets), drive_folder_id: '', notes: ''
    }));
    added.push('project JRP-2026');
  } else if (course) {
    var jrp = projects.filter(function (p) { return p.code === 'JRP-2026' && !p.course_ids; })[0];
    if (jrp) { P.store.update('Projects', jrp, { course_ids: course.id }); added.push('linked course to JRP-2026'); }
  }

  // First Super Admin
  if (opts.adminEmail && !ce_userByEmail(P, opts.adminEmail)) {
    P.store.insert('Users', withStamp({
      id: P.store.nextId('USR'), name: opts.adminName || 'Administrator', email: String(opts.adminEmail).toLowerCase(), phone: '', designation: '',
      role: 'super_admin', centre_ids: '', project_ids: '', can_download_reports: true, active: true, last_login: ''
    }));
    added.push('admin ' + opts.adminEmail);
  }

  // Demo users (browser demo only)
  (opts.demoUsers || []).forEach(function (u) {
    if (ce_userByEmail(P, u.email)) return;
    var projectIds = u.role === 'viewer' ? ce_live(P.store.all('Projects')).map(function (p) { return p.id; }).join(',') : '';
    var user = withStamp({
      id: P.store.nextId('USR'), name: u.name, email: u.email, phone: '', designation: u.designation || '', role: u.role,
      centre_ids: (u.centres || []).map(function (c) { return centreIds[c]; }).join(','), project_ids: projectIds,
      can_download_reports: u.role !== 'viewer', active: true, last_login: ''
    });
    P.store.insert('Users', user);
    if (u.trainer) {
      P.store.insert('Trainers', withStamp({
        id: P.store.nextId('TRN'), name: u.name, user_id: user.id, phone: '9000000001', email: u.email, gender: '', qualifications: 'MBA (HR), certified soft-skills trainer',
        experience_years: '5', course_ids: course ? course.id : '', centre_ids: user.centre_ids, employment_type: 'Contract / guest', pay_basis: 'Per batch', pay_rate: '',
        bank_name: '', bank_account_enc: '', bank_account_masked: '', ifsc: '', notes: '', active: true
      }));
    }
  });
  return added;
}
