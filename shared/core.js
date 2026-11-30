/**
 * CohortEngine shared core — the single source of truth for data rules.
 * Runs in Google Apps Script (backend/Platform.gs) AND in the browser (web/js/mock.js, demo mode).
 * tools/build.ps1 bundles it into build/CohortEngine.gs and web/js/core.gen.js. Do not edit the generated files.
 *
 * Everything that touches storage, Drive, crypto or sessions goes through the platform object `P`:
 *   P.store.all(tab) → rows (objects; may carry a private _row key)
 *   P.store.insert(tab, obj) / P.store.insertMany(tab, objs) / P.store.update(tab, row, changes) → merged row
 *   P.store.nextId(prefix) → 'PRE-00001'
 *   P.now() → ISO string, P.uuid() → string
 *   P.crypto.encrypt(text) / P.crypto.decrypt(blob)
 *   P.drive.ensureFolder(['Centres','SHL','Batches','X']) → folder id or ''
 *   P.drive.saveFile(path[], name, mime, base64) → file id;  P.drive.readFile(id) → base64
 *   P.drive.saveHtmlAsPdf(path[], name, html) → file id (PDF)
 *   P.sessions.create(data) → token, .get(token) → data|null, .remove(token)
 *   P.verifyLogin(payload) → { email, picture }   (throws ce_err('auth', …))
 *   P.lock(fn) → fn()
 * Keep this file free of `?.` / `??` (older Apps Script parsers) and of platform globals.
 */
var CE_VERSION = '0.20.2';

/* ====================================================================== */
/* Schema                                                                 */
/* ====================================================================== */
var CE_COMMON = ['created_at', 'created_by', 'updated_at', 'updated_by', 'is_deleted'];
function ce_withCommon(cols) { return cols.concat(CE_COMMON); }

var CE_SCHEMA = {
  Settings: ['key', 'value'],
  Lists: ce_withCommon(['id', 'list_name', 'value', 'label', 'color', 'sort_order', 'is_final', 'is_success', 'active']),
  Users: ce_withCommon(['id', 'name', 'email', 'phone', 'designation', 'role', 'centre_ids', 'project_ids', 'can_download_reports', 'active', 'last_login']),
  Roles: ce_withCommon(['id', 'role', 'module', 'can_view', 'can_create', 'can_edit', 'can_delete', 'can_export']),
  Centres: ce_withCommon(['id', 'code', 'name', 'type', 'address', 'district', 'state', 'pincode', 'lat', 'lng',
    'contact_person', 'contact_phone', 'contact_email', 'capacity', 'drive_folder_id', 'active']),
  Projects: ce_withCommon(['id', 'code', 'name', 'ref_no', 'ref_date', 'funder', 'funder_address', 'status',
    'start_date', 'end_date', 'description', 'course_name', 'course_ids', 'batch_size', 'target_batches', 'target_students',
    'sanctioned_amount', 'centre_targets', 'drive_folder_id', 'notes']),
  Holidays: ce_withCommon(['id', 'date', 'name', 'centre_id']),
  Courses: ce_withCommon(['id', 'code', 'name', 'description', 'duration_days', 'hours_per_day', 'units', 'kit_items',
    'certificate_issuer', 'certificate_body', 'external_assessments', 'external_courses', 'min_attendance_pct',
    'is_paid', 'fee_amount', 'has_stipend', 'stipend_note', 'active']),
  Trainers: ce_withCommon(['id', 'name', 'user_id', 'phone', 'email', 'gender', 'qualifications', 'experience_years',
    'course_ids', 'centre_ids', 'employment_type', 'pay_basis', 'pay_rate', 'bank_name', 'bank_account_enc',
    'bank_account_masked', 'ifsc', 'notes', 'active']),
  Students: ce_withCommon(['id', 'name', 'gender', 'dob', 'phone', 'alt_phone', 'email', 'guardian_name', 'guardian_phone',
    'address', 'district', 'pincode', 'qualification', 'category', 'disability', 'ee_reg_no', 'ee_centre_id', 'referred_on',
    'currently_employed', 'id_type', 'id_number_enc', 'id_number_masked', 'bank_name', 'bank_account_enc',
    'bank_account_masked', 'ifsc', 'project_id', 'centre_id', 'status', 'dropout_reason', 'dropout_date', 'notes']),
  Batches: ce_withCommon(['id', 'code', 'project_id', 'course_id', 'centre_id', 'venue', 'start_date', 'end_date',
    'start_time', 'end_time', 'working_days', 'capacity', 'lead_trainer_id', 'assistant_trainer_ids', 'status',
    'drive_folder_id', 'notes']),
  BatchStudents: ce_withCommon(['id', 'batch_id', 'student_id', 'status', 'enrolled_on', 'left_on', 'reason']),
  Sessions: ce_withCommon(['id', 'batch_id', 'day_no', 'date', 'start_time', 'end_time', 'trainer_id', 'planned_units', 'status', 'notes']),
  Attendance: ce_withCommon(['id', 'session_id', 'batch_id', 'student_id', 'date', 'status', 'marked_by', 'marked_at']),
  TrainerCheckins: ce_withCommon(['id', 'session_id', 'batch_id', 'trainer_id', 'date', 'check_in_at', 'check_in_lat', 'check_in_lng',
    'check_in_accuracy', 'check_in_distance_m', 'check_out_at', 'check_out_lat', 'check_out_lng', 'check_out_distance_m', 'notes']),
  DailyReports: ce_withCommon(['id', 'session_id', 'batch_id', 'trainer_id', 'date', 'units_covered', 'summary', 'issues',
    'materials', 'submitted_by', 'submitted_at', 'lat', 'lng']),
  Photos: ce_withCommon(['id', 'session_id', 'batch_id', 'date', 'file_id', 'thumb', 'caption', 'taken_at', 'lat', 'lng',
    'accuracy', 'distance_m', 'uploaded_by', 'width', 'height', 'client_ref']),
  KitIssues: ce_withCommon(['id', 'batch_id', 'student_id', 'centre_id', 'items', 'status', 'issued_on', 'issued_by',
    'ack_type', 'ack_data', 'reason']),
  StockMoves: ce_withCommon(['id', 'centre_id', 'item', 'qty', 'type', 'ref', 'date', 'note']),
  ExternalResults: ce_withCommon(['id', 'batch_id', 'student_id', 'kind', 'name', 'status', 'date', 'score', 'result',
    'recommendation', 'certificate_ref', 'reason', 'source']),
  SupportLog: ce_withCommon(['id', 'batch_id', 'student_id', 'date', 'type', 'details', 'employer', 'outcome']),
  FollowUps: ce_withCommon(['id', 'batch_id', 'student_id', 'date', 'mode', 'outcome', 'note']),
  ReportNotes: ce_withCommon(['id', 'batch_id', 'observations', 'challenges', 'recommendations', 'feedback_summary',
    'complaints_summary', 'venue_address', 'ee_officer', 'support_staff']),
  Reports: ce_withCommon(['id', 'batch_id', 'report_no', 'version', 'status', 'generated_at', 'generated_by', 'file_id',
    'exceptions', 'submitted_on', 'submitted_to', 'notes']),
  Sanctions: ce_withCommon(['id', 'project_id', 'version', 'amount', 'sanction_ref', 'sanction_date', 'reason']),
  BudgetLines: ce_withCommon(['id', 'project_id', 'name', 'basis', 'rate', 'qty', 'amount', 'sort_order']),
  BillingRules: ce_withCommon(['id', 'project_id', 'name', 'unit', 'amount', 'trigger', 'note', 'active']),
  Bills: ce_withCommon(['id', 'project_id', 'bill_no', 'bill_date', 'type', 'status', 'gross', 'advance_adjusted', 'net',
    'period_from', 'period_to', 'submitted_on', 'submitted_to', 'ack_ref', 'revises_bill_id', 'file_id', 'notes', 'override_reason']),
  BillLines: ce_withCommon(['id', 'bill_id', 'batch_id', 'budget_line_id', 'description', 'qty', 'rate', 'amount']),
  Payments: ce_withCommon(['id', 'project_id', 'received_on', 'mode', 'reference', 'gross', 'tds', 'gst_withheld',
    'other_deductions', 'deduction_notes', 'net', 'notes']),
  Allocations: ce_withCommon(['id', 'payment_id', 'bill_id', 'amount']),
  FinAdjustments: ce_withCommon(['id', 'project_id', 'bill_id', 'type', 'amount', 'date', 'reason']),
  Enquiries: ce_withCommon(['id', 'name', 'phone', 'alt_phone', 'email', 'gender', 'dob', 'district', 'address', 'qualification',
    'ee_reg_no', 'course_interest_id', 'centre_pref_id', 'project_id', 'source', 'referred_by', 'counsellor_user_id', 'stage',
    'lost_reason', 'next_followup_date', 'notes', 'converted_student_id']),
  Tasks: ce_withCommon(['id', 'title', 'description', 'assignee_user_id', 'centre_id', 'due_date', 'priority', 'status',
    'related_type', 'related_id', 'checklist', 'completed_at']),
  Complaints: ce_withCommon(['id', 'ticket_no', 'complainant_type', 'complainant_name', 'complainant_phone', 'student_id',
    'batch_id', 'centre_id', 'category', 'description', 'priority', 'is_anonymous', 'is_sensitive', 'status',
    'assigned_user_id', 'due_date', 'resolution', 'resolved_at', 'closed_at']),
  Notes: ce_withCommon(['id', 'entity', 'record_id', 'kind', 'text']),
  PortalAttempts: ce_withCommon(['id', 'key', 'ok', 'at']),
  Expenses: ce_withCommon(['id', 'date', 'centre_id', 'batch_id', 'project_id', 'category', 'description', 'vendor', 'amount', 'status', 'source', 'trainer_id', 'period',
    'approved_by', 'approved_at', 'reject_reason', 'paid_on', 'mode', 'reference', 'bill_file_id']),
  StipendRules: ce_withCommon(['id', 'course_id', 'name', 'basis', 'rate', 'min_attendance_pct', 'require_bank', 'active', 'notes']),
  StipendRuns: ce_withCommon(['id', 'batch_id', 'centre_id', 'rule_id', 'period', 'status', 'submitted_by', 'approved_by', 'approved_at', 'notes']),
  StipendLines: ce_withCommon(['id', 'run_id', 'batch_id', 'student_id', 'days_held', 'days_present', 'pct', 'eligible', 'reason', 'amount', 'status', 'paid_on', 'mode', 'reference']),
  FeePlans: ce_withCommon(['id', 'course_id', 'name', 'instalments', 'total', 'active']),
  StudentFees: ce_withCommon(['id', 'student_id', 'batch_id', 'centre_id', 'plan_id', 'gross', 'discount', 'discount_reason', 'discount_status', 'discount_requested_by', 'discount_approved_by', 'schedule', 'status', 'notes']),
  FeeReceipts: ce_withCommon(['id', 'fee_id', 'student_id', 'batch_id', 'centre_id', 'kind', 'receipt_no', 'date', 'amount', 'mode', 'reference', 'status', 'reason', 'requested_by', 'approved_by', 'file_id']),
  AppointmentSchedules: ce_withCommon(['id', 'name', 'user_id', 'centre_id', 'days', 'start_time', 'end_time', 'slot_minutes', 'days_ahead', 'location', 'note', 'code', 'active']),
  Appointments: ce_withCommon(['id', 'schedule_id', 'centre_id', 'user_id', 'date', 'start_time', 'end_time', 'name', 'phone', 'purpose', 'status', 'enquiry_id', 'student_id', 'notes']),
  Employers: ce_withCommon(['id', 'name', 'sector', 'contact_person', 'phone', 'email', 'address', 'district', 'website', 'notes', 'active']),
  PlacementDrives: ce_withCommon(['id', 'employer_id', 'centre_id', 'title', 'role', 'salary_min', 'salary_max', 'openings', 'date', 'venue', 'status', 'notes']),
  DriveCandidates: ce_withCommon(['id', 'drive_id', 'student_id', 'stage', 'notes']),
  Placements: ce_withCommon(['id', 'student_id', 'batch_id', 'centre_id', 'employer_id', 'employer_name', 'drive_id', 'type', 'role', 'salary_monthly', 'joining_date', 'status', 'offer_file_id', 'notes']),
  PlacementFollowups: ce_withCommon(['id', 'placement_id', 'due_month', 'due_date', 'checked_on', 'still_employed', 'salary', 'proof_file_id', 'notes']),
  FeedbackForms: ce_withCommon(['id', 'name', 'kind', 'intro', 'questions', 'active']),
  FeedbackLinks: ce_withCommon(['id', 'form_id', 'batch_id', 'code', 'status', 'opens_on', 'closes_on', 'anonymous']),
  FeedbackResponses: ce_withCommon(['id', 'link_id', 'form_id', 'batch_id', 'student_id', 'trainer_id', 'answers', 'submitted_at']),
  AlertRules: ce_withCommon(['id', 'key', 'active', 'params', 'last_run_at']),
  AlertLog: ce_withCommon(['id', 'rule_key', 'dedupe_key', 'target_type', 'target_id', 'summary', 'task_id', 'message_ids', 'emailed_to', 'fired_at']),
  MessageTemplates: ce_withCommon(['id', 'name', 'purpose', 'channel', 'subject', 'body', 'active']),
  Messages: ce_withCommon(['id', 'channel', 'template_id', 'to_type', 'to_id', 'to_name', 'to_address', 'subject', 'body', 'status', 'batch_id', 'campaign_id', 'sent_at', 'opened_at', 'error']),
  Announcements: ce_withCommon(['id', 'title', 'body', 'audience', 'audience_value', 'pinned', 'expires_on']),
  AnnouncementReads: ce_withCommon(['id', 'announcement_id', 'user_id', 'read_at']),
  Assessments: ce_withCommon(['id', 'batch_id', 'centre_id', 'name', 'type', 'date', 'assessor_type', 'assessor_name', 'components', 'pass_pct', 'status', 'notes']),
  AssessmentMarks: ce_withCommon(['id', 'assessment_id', 'batch_id', 'student_id', 'scores', 'total', 'max_total', 'pct', 'result', 'grade', 'absent']),
  Certificates: ce_withCommon(['id', 'cert_no', 'verify_code', 'student_id', 'batch_id', 'centre_id', 'course_id', 'project_id', 'project_code',
    'student_name', 'guardian_name', 'course_name', 'start_date', 'end_date', 'attendance_pct', 'grade', 'result', 'issued_on', 'issued_by',
    'file_id', 'status', 'revoked_reason', 'override_reason']),
  AuditLog: ['id', 'at', 'user_email', 'action', 'entity', 'record_id', 'summary', 'changes']
};

/* ====================================================================== */
/* Roles, modules, default permissions                                    */
/* ====================================================================== */
var CE_ROLES = [
  { key: 'super_admin', label: 'Super Admin', desc: 'Full access to everything, including users, settings and finance.' },
  { key: 'founder_ceo', label: 'Founder & CEO', desc: 'Leadership: sees everything and runs projects, finance and approvals.' },
  { key: 'centre_manager', label: 'Centre Manager', desc: 'Runs assigned centres: batches, trainers, students, reports.' },
  { key: 'counsellor', label: 'Counsellor / Mobiliser', desc: 'Enquiries, registrations, documents and follow-ups.' },
  { key: 'trainer', label: 'Trainer', desc: 'Own batches: attendance, photos, daily reports, assessments.' },
  { key: 'accounts', label: 'Accounts', desc: 'Project finance, bills, payments, fees, stipends, expenses.' },
  { key: 'placement_officer', label: 'Placement Officer', desc: 'Employers, placements and follow-ups.' },
  { key: 'viewer', label: 'Viewer (read-only)', desc: 'Read-only access to assigned centres/projects, e.g. Employment Exchange officers.' }
];

var CE_MODULES = [
  { key: 'dashboard', label: 'Dashboard', group: 'Overview', phase: 0 },
  { key: 'enquiries', label: 'Enquiries', group: 'Admissions', phase: 1 },
  { key: 'students', label: 'Students', group: 'Admissions', phase: 1 },
  { key: 'courses', label: 'Courses', group: 'Training', phase: 1 },
  { key: 'batches', label: 'Batches', group: 'Training', phase: 1 },
  { key: 'attendance', label: 'Attendance', group: 'Training', phase: 1 },
  { key: 'daily_reports', label: 'Daily reports & photos', group: 'Training', phase: 1 },
  { key: 'assessments', label: 'Assessments & certificates', group: 'Training', phase: 2 },
  { key: 'calendar', label: 'Calendar', group: 'Training', phase: 2 },
  { key: 'trainers', label: 'Trainers', group: 'People & places', phase: 1 },
  { key: 'centres', label: 'Centres', group: 'People & places', phase: 0 },
  { key: 'tasks', label: 'Tasks', group: 'Engagement', phase: 1 },
  { key: 'complaints', label: 'Complaints', group: 'Engagement', phase: 1 },
  { key: 'messaging', label: 'Messages', group: 'Engagement', phase: 2 },
  { key: 'feedback', label: 'Feedback', group: 'Engagement', phase: 2 },
  { key: 'placements', label: 'Placements', group: 'Engagement', phase: 2 },
  { key: 'projects', label: 'Projects', group: 'Projects & money', phase: 0 },
  { key: 'finance', label: 'Project finance', group: 'Projects & money', phase: 1 },
  { key: 'inventory', label: 'Kits & inventory', group: 'Projects & money', phase: 1 },
  { key: 'fees', label: 'Fees', group: 'Projects & money', phase: 3 },
  { key: 'stipends', label: 'Stipends', group: 'Projects & money', phase: 3 },
  { key: 'expenses', label: 'Expenses', group: 'Projects & money', phase: 3 },
  { key: 'reports', label: 'Reports', group: 'Insights', phase: 1 },
  { key: 'users', label: 'Users', group: 'Admin', phase: 0 },
  { key: 'settings', label: 'Settings', group: 'Admin', phase: 0 },
  { key: 'audit', label: 'Audit log', group: 'Admin', phase: 0 }
];

var CE_ROLE_DEFAULTS = {
  founder_ceo: {
    dashboard: 'VX', enquiries: 'VX', students: 'VX', courses: 'VX', batches: 'VX', attendance: 'VX', daily_reports: 'VX',
    assessments: 'VX', calendar: 'VX', trainers: 'VX', centres: 'VX', tasks: 'VCE', complaints: 'VX', messaging: 'VCX',
    feedback: 'VX', placements: 'VX', projects: 'VCEDX', finance: 'VCEDX', inventory: 'VCEDX', fees: 'VCEDX',
    stipends: 'VCEDX', expenses: 'VCEDX', reports: 'VX', users: 'V', settings: 'V', audit: 'VX'
  },
  centre_manager: {
    dashboard: 'V', enquiries: 'VCEDX', students: 'VCEX', courses: 'V', batches: 'VCEX', attendance: 'VCEX',
    daily_reports: 'VCEX', assessments: 'VCEX', calendar: 'VCE', trainers: 'VCEX', centres: 'VE', tasks: 'VCEDX',
    complaints: 'VCEX', messaging: 'VCX', feedback: 'VCX', placements: 'VCEX', reports: 'VX', users: 'V', settings: 'V', audit: 'V'
  },
  counsellor: {
    dashboard: 'V', enquiries: 'VCEX', students: 'VCE', courses: 'V', batches: 'V', calendar: 'VCE', centres: 'V',
    tasks: 'VCE', complaints: 'VCE', messaging: 'VC', feedback: 'V', placements: 'V', reports: 'V'
  },
  trainer: {
    dashboard: 'V', students: 'V', courses: 'V', batches: 'V', attendance: 'VCE', daily_reports: 'VCE',
    assessments: 'VCE', calendar: 'V', tasks: 'VCE', complaints: 'VC', messaging: 'VC', feedback: 'V'
  },
  accounts: {
    dashboard: 'V', students: 'V', batches: 'V', centres: 'V', projects: 'V', finance: 'VCEDX', inventory: 'VCEX',
    fees: 'VCEX', stipends: 'VCEX', expenses: 'VCEDX', reports: 'VX', tasks: 'VCE'
  },
  placement_officer: {
    dashboard: 'V', students: 'V', batches: 'V', centres: 'V', placements: 'VCEDX', tasks: 'VCE', messaging: 'VC',
    feedback: 'V', reports: 'VX', calendar: 'VCE'
  },
  viewer: {
    dashboard: 'V', students: 'V', batches: 'V', attendance: 'V', daily_reports: 'V', centres: 'V', reports: 'V'
  }
};

var CE_STUDENT_STATUSES = ['Registered', 'Enrolled', 'In training', 'Completed', 'Dropped out'];
var CE_BATCH_STATUSES = ['Planned', 'Enrolling', 'Running', 'Completed', 'Closed', 'Cancelled'];
var CE_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* ====================================================================== */
/* Entities                                                               */
/* ====================================================================== */
/*
 * scope: rows visible to a restricted user. Each rule: row[field] (or any of its comma values when multi)
 * must be in user[userField]. A user with an empty userField is unrestricted for that rule.
 * secrets: plaintext input `field` → encrypted `enc` + display `masked`. Plaintext is never stored or returned.
 */
var CE_ENTITIES = {
  users: { tab: 'Users', module: 'users', prefix: 'USR', required: ['name', 'email', 'role'], unique: ['email'], lower: ['email'], hasActive: true },
  centres: { tab: 'Centres', module: 'centres', prefix: 'CEN', required: ['code', 'name', 'district'], unique: ['code'], upper: ['code'], hasActive: true, scope: [{ field: 'id', userField: 'centre_ids' }] },
  projects: { tab: 'Projects', module: 'projects', prefix: 'PRJ', required: ['code', 'name'], unique: ['code'], upper: ['code'], scope: [{ field: 'id', userField: 'project_ids' }] },
  lists: { tab: 'Lists', module: 'settings', prefix: 'LST', required: ['list_name', 'value', 'label'], hasActive: true },
  holidays: { tab: 'Holidays', module: 'settings', prefix: 'HOL', required: ['date', 'name'] },
  audit: { tab: 'AuditLog', module: 'audit', readOnly: true },
  courses: { tab: 'Courses', module: 'courses', prefix: 'CRS', required: ['code', 'name', 'duration_days'], unique: ['code'], upper: ['code'], hasActive: true },
  trainers: {
    tab: 'Trainers', module: 'trainers', prefix: 'TRN', required: ['name', 'phone'], hasActive: true,
    scope: [{ field: 'centre_ids', userField: 'centre_ids', multi: true }],
    secrets: [{ field: 'bank_account', enc: 'bank_account_enc', masked: 'bank_account_masked', reveal: ['super_admin', 'founder_ceo', 'centre_manager', 'accounts'] }]
  },
  students: {
    tab: 'Students', module: 'students', prefix: 'STU', required: ['name', 'phone'],
    scope: [{ field: 'centre_id', userField: 'centre_ids' }, { field: 'project_id', userField: 'project_ids' }],
    secrets: [
      { field: 'id_number', enc: 'id_number_enc', masked: 'id_number_masked', reveal: ['super_admin', 'founder_ceo', 'centre_manager'] },
      { field: 'bank_account', enc: 'bank_account_enc', masked: 'bank_account_masked', reveal: ['super_admin', 'founder_ceo', 'centre_manager', 'accounts'] }
    ]
  },
  batches: {
    tab: 'Batches', module: 'batches', prefix: 'BAT', required: ['project_id', 'course_id', 'centre_id', 'start_date'],
    scope: [{ field: 'centre_id', userField: 'centre_ids' }, { field: 'project_id', userField: 'project_ids' }]
  },
  enquiries: {
    tab: 'Enquiries', module: 'enquiries', prefix: 'ENQ', required: ['name', 'phone'],
    scope: [{ field: 'centre_pref_id', userField: 'centre_ids' }]
  },
  tasks: { tab: 'Tasks', module: 'tasks', prefix: 'TSK', required: ['title'] },
  expenses: { tab: 'Expenses', module: 'expenses', prefix: 'EXP', required: ['category', 'amount', 'date'], scope: [{ field: 'centre_id', userField: 'centre_ids' }] },
  stipendrules: { tab: 'StipendRules', module: 'stipends', prefix: 'SPR', required: ['course_id', 'name'], hasActive: true },
  feeplans: { tab: 'FeePlans', module: 'fees', prefix: 'FPL', required: ['course_id', 'name'], hasActive: true },
  schedules: { tab: 'AppointmentSchedules', module: 'calendar', prefix: 'APS', required: ['name', 'user_id', 'centre_id'], hasActive: true, scope: [{ field: 'centre_id', userField: 'centre_ids' }] },
  appointments: { tab: 'Appointments', module: 'calendar', prefix: 'APT', required: ['schedule_id'], scope: [{ field: 'centre_id', userField: 'centre_ids' }] },
  employers: { tab: 'Employers', module: 'placements', prefix: 'EMP', required: ['name'], hasActive: true },
  drives: { tab: 'PlacementDrives', module: 'placements', prefix: 'DRV', required: ['employer_id', 'centre_id'], scope: [{ field: 'centre_id', userField: 'centre_ids' }] },
  placements: { tab: 'Placements', module: 'placements', prefix: 'PLC', required: ['student_id'], scope: [{ field: 'centre_id', userField: 'centre_ids' }] },
  feedbackforms: { tab: 'FeedbackForms', module: 'feedback', prefix: 'FBF', required: ['name'], hasActive: true },
  templates: { tab: 'MessageTemplates', module: 'messaging', prefix: 'TPL', required: ['name', 'body'], hasActive: true },
  announcements: { tab: 'Announcements', module: 'messaging', prefix: 'ANN', required: ['title', 'body'] },
  assessments: {
    tab: 'Assessments', module: 'assessments', prefix: 'ASM', required: ['batch_id', 'name', 'date'],
    scope: [{ field: 'centre_id', userField: 'centre_ids' }]
  },
  complaints: {
    tab: 'Complaints', module: 'complaints', prefix: 'CMP', required: ['category', 'description'],
    scope: [{ field: 'centre_id', userField: 'centre_ids' }]
  }
};

var CE_TASK_STATUSES = ['To do', 'In progress', 'Done', 'Cancelled'];
var CE_PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];
var CE_COMPLAINT_STATUSES = ['Open', 'Assigned', 'In progress', 'Resolved', 'Closed', 'Reopened'];
var CE_COMPLAINT_SLA_DAYS = { Urgent: 1, High: 3, Normal: 7, Low: 14 };
var CE_SENSITIVE_RE = /harass|behaviour|abuse|sexual|misconduct/i;

var CE_EDITABLE_SETTINGS = ['org_name', 'org_tagline', 'org_address', 'org_phone', 'org_email', 'org_website',
  'org_pan', 'org_gstin', 'signatory_name', 'signatory_designation', 'attendance_min_pct', 'photos_min_per_day', 'session_hours',
  'bill_prefix', 'bank_details', 'public_enquiry_enabled', 'certificate_prefix', 'grade_bands', 'public_site_url', 'receipt_prefix', 'portal_enabled'];

/* ====================================================================== */
/* Helpers                                                                */
/* ====================================================================== */
function ce_err(code, message) { var e = new Error(message); e.code = code; return e; }
function ce_true(v) { return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1' || v === 'Y' || v === 'yes'; }
function ce_ids(v) { return String(v === undefined || v === null ? '' : v).split(',').map(function (s) { return s.trim(); }).filter(function (s) { return s !== ''; }); }
function ce_live(rows) { return rows.filter(function (r) { return !ce_true(r.is_deleted); }); }
function ce_find(P, tab, id) {
  var rows = P.store.all(tab);
  for (var i = 0; i < rows.length; i++) if (String(rows[i].id) === String(id) && !ce_true(rows[i].is_deleted)) return rows[i];
  return null;
}
function ce_clean(row) {
  var out = {};
  Object.keys(row).forEach(function (k) { if (k !== '_row' && !/_enc$/.test(k)) out[k] = row[k]; });
  return out;
}
function ce_json(v, fallback) {
  if (v === '' || v === null || v === undefined) return fallback;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (e) { return fallback; }
}
function ce_str(v) { return v === null || v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v)); }
function ce_pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
function ce_stamp(P, email) { var t = P.now(); return { created_at: t, created_by: email, updated_at: t, updated_by: email, is_deleted: false }; }
function ce_mask(v) {
  var s = String(v || '').replace(/\s+/g, '');
  if (!s) return '';
  var tail = s.slice(-4);
  var head = s.length > 4 ? s.slice(0, -4).replace(/./g, 'X') : '';
  return (head + tail).replace(/(.{4})(?=.)/g, '$1 ');
}
function ce_digits(v) { return String(v || '').replace(/[^0-9+]/g, ''); }

/* Dates as YYYY-MM-DD strings, computed in UTC so time zones never shift a day. */
function ce_dateToUTC(s) { var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; }
function ce_utcToDate(t) { var d = new Date(t); return d.getUTCFullYear() + '-' + ce_pad(d.getUTCMonth() + 1, 2) + '-' + ce_pad(d.getUTCDate(), 2); }
function ce_weekday(s) { return CE_WEEKDAYS[new Date(ce_dateToUTC(s)).getUTCDay()]; }
function ce_today(P) { return String(P.now()).slice(0, 10); }

function ce_audit(P, email, action, entity, recordId, summary, changes) {
  P.store.insert('AuditLog', {
    id: String(P.uuid()).replace(/-/g, '').slice(0, 13), at: P.now(), user_email: email || '', action: action,
    entity: entity || '', record_id: recordId || '', summary: summary || '', changes: changes ? JSON.stringify(changes) : ''
  });
}

function ce_diff(before, after) {
  var out = {};
  var norm = function (x) { return x === 'TRUE' ? 'true' : x === 'FALSE' ? 'false' : x; };
  Object.keys(after).forEach(function (k) {
    if (/_enc$/.test(k)) return;
    var a = ce_str(before[k]);
    var b = ce_str(after[k]);
    if (norm(a) !== norm(b)) out[k] = [a, b];
  });
  return out;
}

function ce_describe(entity, r) {
  if (entity === 'users') return r.name + ' <' + r.email + '>';
  if (entity === 'centres' || entity === 'projects' || entity === 'courses' || entity === 'batches') return (r.code || '') + ' — ' + (r.name || r.id);
  if (entity === 'lists') return r.list_name + ': ' + r.label;
  if (entity === 'students' || entity === 'trainers') return r.name + ' (' + r.id + ')';
  if (entity === 'holidays') return r.date + ' ' + r.name;
  return String(r.id);
}

/* ====================================================================== */
/* Users, sessions, permissions                                           */
/* ====================================================================== */
function ce_userByEmail(P, email) {
  email = String(email || '').toLowerCase();
  var rows = P.store.all('Users');
  for (var i = 0; i < rows.length; i++) if (String(rows[i].email).toLowerCase() === email && !ce_true(rows[i].is_deleted)) return rows[i];
  return null;
}

function ce_login(P, payload) {
  var g = P.verifyLogin(payload);
  var user = ce_userByEmail(P, g.email);
  if (!user) throw ce_err('auth', g.email + ' is not registered in CohortEngine. Ask an administrator to add you.');
  if (!ce_true(user.active)) throw ce_err('auth', 'Your CohortEngine account is deactivated. Contact an administrator.');
  var token = P.sessions.create({ email: user.email, picture: g.picture || '' });
  P.lock(function () {
    P.store.update('Users', user, { last_login: P.now() });
    ce_audit(P, user.email, 'login', 'users', user.id, 'Signed in');
  });
  return { token: token, expiresIn: 21600 };
}

function ce_sessionUser(P, token) {
  if (!token) throw ce_err('session', 'Please sign in.');
  var s = P.sessions.get(token);
  if (!s) throw ce_err('session', 'Your session has expired. Please sign in again.');
  if (s.portal) throw ce_err('session', 'Please sign in with your staff account.'); // a student portal session never becomes a staff user
  var user = ce_userByEmail(P, s.email);
  if (!user || !ce_true(user.active)) { P.sessions.remove(token); throw ce_err('session', 'Your account is no longer active.'); }
  user._picture = s.picture || '';
  return user;
}

function ce_matrix(P) {
  var m = {};
  ce_live(P.store.all('Roles')).forEach(function (r) {
    m[r.role] = m[r.role] || {};
    m[r.role][r.module] = { view: ce_true(r.can_view), create: ce_true(r.can_create), edit: ce_true(r.can_edit), delete: ce_true(r.can_delete), export: ce_true(r.can_export) };
  });
  return m;
}

/** The Projects & money group (projects, finance, kits, fees, stipends, expenses) is only ever open to these roles, whatever the permission table says. */
var CE_MONEY_GROUP = 'Projects & money';
var CE_MONEY_ROLES = ['super_admin', 'founder_ceo', 'accounts'];
function ce_moneyLocked(role, moduleKey) {
  if (CE_MONEY_ROLES.indexOf(role) !== -1) return false;
  for (var i = 0; i < CE_MODULES.length; i++) if (CE_MODULES[i].key === moduleKey) return CE_MODULES[i].group === CE_MONEY_GROUP;
  return false;
}

function ce_perms(P, user) {
  var all = user.role === 'super_admin';
  var m = all ? {} : (ce_matrix(P)[user.role] || {});
  var out = {};
  CE_MODULES.forEach(function (mod) {
    var p = ce_moneyLocked(user.role, mod.key) ? {} : (m[mod.key] || {});
    out[mod.key] = { view: all || !!p.view, create: all || !!p.create, edit: all || !!p.edit, delete: all || !!p.delete, export: all || !!p.export };
  });
  return out;
}

function ce_can(P, user, module, op) {
  if (user.role === 'super_admin') return true;
  if (!user._perms) user._perms = ce_perms(P, user);
  var p = user._perms[module];
  return !!(p && p[op]);
}

function ce_require(P, user, module, op) {
  if (!ce_can(P, user, module, op)) throw ce_err('forbidden', 'You do not have permission to ' + op + ' ' + module + '.');
}

function ce_publicUser(u) {
  return {
    id: u.id, name: u.name, email: u.email, phone: u.phone, designation: u.designation, role: u.role,
    centre_ids: u.centre_ids, project_ids: u.project_ids, can_download_reports: ce_true(u.can_download_reports), picture: u._picture || ''
  };
}

/** The Trainers record linked to this user (for the trainer role). */
function ce_trainerFor(P, user) {
  var rows = ce_live(P.store.all('Trainers'));
  for (var i = 0; i < rows.length; i++) if (String(rows[i].user_id) === String(user.id)) return rows[i];
  return null;
}

function ce_inScope(P, user, def, row) {
  if (user.role === 'super_admin') return true;
  var isOwn = !row.created_by /* new record */ || String(row.created_by).toLowerCase() === String(user.email).toLowerCase();
  if (def.tab === 'Tasks') {
    if (isOwn || String(row.assignee_user_id) === String(user.id)) return true;
    var mc = ce_ids(user.centre_ids);
    return user.role === 'centre_manager' && !!row.centre_id && (!mc.length || mc.indexOf(String(row.centre_id)) !== -1);
  }
  if (def.tab === 'Announcements') return ce_annVisible(P, user, row);
  if (def.tab === 'Complaints') {
    var mineC = isOwn || String(row.assigned_user_id) === String(user.id);
    if (ce_true(row.is_sensitive) || user.role === 'trainer') return mineC;
    if (mineC) return true;
  }
  var rules = def.scope || [];
  for (var i = 0; i < rules.length; i++) {
    var allowed = ce_ids(user[rules[i].userField]);
    if (!allowed.length) continue;
    var vals = rules[i].multi ? ce_ids(row[rules[i].field]) : [String(row[rules[i].field] || '')];
    var hit = vals.some(function (v) { return allowed.indexOf(v) !== -1; });
    if (!hit) return false;
  }
  // Trainers only see their own batches and the students in them.
  if (user.role === 'trainer' && (def.tab === 'Batches' || def.tab === 'Students' || def.tab === 'Assessments')) {
    var t = ce_trainerFor(P, user);
    if (!t) return false;
    var myBatches = ce_trainerBatchIds(P, t.id);
    if (def.tab === 'Batches') return myBatches.indexOf(String(row.id)) !== -1;
    if (def.tab === 'Assessments') return !row.batch_id || myBatches.indexOf(String(row.batch_id)) !== -1;
    return ce_live(P.store.all('BatchStudents')).some(function (bs) { return String(bs.student_id) === String(row.id) && myBatches.indexOf(String(bs.batch_id)) !== -1; });
  }
  return true;
}

function ce_trainerBatchIds(P, trainerId) {
  return ce_live(P.store.all('Batches')).filter(function (b) {
    return String(b.lead_trainer_id) === String(trainerId) || ce_ids(b.assistant_trainer_ids).indexOf(String(trainerId)) !== -1;
  }).map(function (b) { return String(b.id); });
}

/* ====================================================================== */
/* Generic entity CRUD                                                    */
/* ====================================================================== */
function ce_def(name) {
  var d = CE_ENTITIES[name];
  if (!d) throw ce_err('bad_request', 'Unknown entity "' + name + '".');
  return d;
}

function ce_allowedFields(def) {
  var system = ['id', '_row'].concat(CE_COMMON);
  var fields = CE_SCHEMA[def.tab].filter(function (c) { return system.indexOf(c) === -1 && !/_enc$|_masked$/.test(c); });
  (def.secrets || []).forEach(function (s) { fields.push(s.field); });
  return fields;
}

function ce_list(P, user, p) {
  var def = ce_def(p.entity);
  ce_require(P, user, def.module, 'view');
  var rows = ce_live(P.store.all(def.tab)).filter(function (r) { return ce_inScope(P, user, def, r); });
  if (p.entity === 'audit') rows = rows.slice().reverse().slice(0, Number(p.limit) || 500);
  return rows.map(ce_clean);
}

function ce_get(P, user, p) {
  var def = ce_def(p.entity);
  ce_require(P, user, def.module, 'view');
  var row = ce_find(P, def.tab, p.id);
  if (!row || !ce_inScope(P, user, def, row)) throw ce_err('not_found', 'Record not found.');
  return ce_clean(row);
}

function ce_save(P, user, p) {
  var def = ce_def(p.entity);
  if (def.readOnly) throw ce_err('forbidden', 'This list is read-only.');
  var input = p.record || {};
  var isNew = !input.id;
  ce_require(P, user, def.module, isNew ? 'create' : 'edit');

  var data = {};
  ce_allowedFields(def).forEach(function (k) {
    if (!Object.prototype.hasOwnProperty.call(input, k)) return;
    var v = input[k];
    if (typeof v === 'string') v = v.trim();
    if (def.lower && def.lower.indexOf(k) !== -1) v = String(v).toLowerCase();
    if (def.upper && def.upper.indexOf(k) !== -1) v = String(v).toUpperCase();
    data[k] = v;
  });
  // System-managed fields.
  delete data.last_login;
  delete data.drive_folder_id;
  if (def.hasActive && !isNew) delete data.active;

  var current = isNew ? null : ce_find(P, def.tab, input.id);
  if (!isNew && !current) throw ce_err('not_found', 'Record not found.');
  if (!isNew && !ce_inScope(P, user, def, current)) throw ce_err('forbidden', 'This record is outside your assigned centres/projects.');

  // Secrets: encrypt plaintext, keep only the masked form visible.
  (def.secrets || []).forEach(function (s) {
    if (!Object.prototype.hasOwnProperty.call(data, s.field)) return;
    var plain = String(data[s.field] || '').replace(/\s+/g, '');
    delete data[s.field];
    if (plain === '' && input[s.field + '_clear'] !== true) return; // empty = keep existing
    data[s.enc] = plain ? P.crypto.encrypt(plain) : '';
    data[s.masked] = plain ? ce_mask(plain) : '';
  });

  var merged = {};
  Object.keys(current || {}).forEach(function (k) { merged[k] = current[k]; });
  Object.keys(data).forEach(function (k) { merged[k] = data[k]; });

  (def.required || []).forEach(function (k) {
    if (merged[k] === undefined || String(merged[k]).trim() === '') throw ce_err('validation', 'Field "' + k + '" is required.');
  });
  (def.unique || []).forEach(function (k) {
    var val = String(merged[k]).toLowerCase();
    var clash = ce_live(P.store.all(def.tab)).some(function (r) { return String(r[k]).toLowerCase() === val && String(r.id) !== String(merged.id || ''); });
    if (clash) throw ce_err('validation', 'Another record already uses this ' + k + ': ' + merged[k]);
  });
  if (CE_HOOKS[p.entity] && CE_HOOKS[p.entity].prepare) CE_HOOKS[p.entity].prepare(P, user, merged, data); // derive scope fields first
  if (!ce_inScope(P, user, def, merged) && def.tab !== 'Batches' && def.tab !== 'Students') {
    throw ce_err('forbidden', 'You can only save records for your assigned centres/projects.');
  }
  if ((def.tab === 'Batches' || def.tab === 'Students') && user.role !== 'super_admin') {
    // Restricted users must keep records inside their centres/projects (trainer visibility is checked separately).
    (def.scope || []).forEach(function (rule) {
      var allowed = ce_ids(user[rule.userField]);
      if (allowed.length && allowed.indexOf(String(merged[rule.field] || '')) === -1) {
        throw ce_err('forbidden', 'Choose one of your assigned ' + (rule.field === 'centre_id' ? 'centres' : 'projects') + '.');
      }
    });
  }

  var hook = CE_HOOKS[p.entity];
  if (hook && hook.validate) hook.validate(P, user, merged, current, isNew, data, input);

  var stamp = ce_stamp(P, user.email);
  var saved;
  if (isNew) {
    data.id = (hook && hook.newId) ? hook.newId(P, merged) : P.store.nextId(def.prefix);
    merged.id = data.id;
    Object.keys(stamp).forEach(function (k) { data[k] = stamp[k]; });
    if (def.hasActive && data.active === undefined) data.active = true;
    if (hook && hook.beforeInsert) hook.beforeInsert(P, user, data, merged);
    saved = P.store.insert(def.tab, data);
    ce_audit(P, user.email, 'create', p.entity, data.id, ce_describe(p.entity, saved));
  } else {
    var changes = ce_diff(current, data);
    if (!Object.keys(changes).length) return ce_clean(current);
    data.updated_at = stamp.updated_at; data.updated_by = user.email;
    saved = P.store.update(def.tab, current, data);
    ce_audit(P, user.email, 'update', p.entity, current.id, ce_describe(p.entity, saved), changes);
  }
  return ce_clean(saved);
}

function ce_setActive(P, user, p) {
  var def = ce_def(p.entity);
  if (!def.hasActive) throw ce_err('bad_request', 'This record type cannot be activated/deactivated.');
  ce_require(P, user, def.module, 'edit');
  var current = ce_find(P, def.tab, p.id);
  if (!current) throw ce_err('not_found', 'Record not found.');
  if (!ce_inScope(P, user, def, current)) throw ce_err('forbidden', 'This record is outside your assigned centres/projects.');
  var active = !!p.active;
  if (p.entity === 'users') {
    if (!active && String(current.email).toLowerCase() === String(user.email).toLowerCase()) throw ce_err('validation', 'You cannot deactivate your own account.');
    if (current.role === 'super_admin' && user.role !== 'super_admin') throw ce_err('forbidden', 'Only a Super Admin can change a Super Admin account.');
    if (!active && current.role === 'super_admin') ce_assertNotLastAdmin(P, current.id);
  }
  var saved = P.store.update(def.tab, current, { active: active, updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, active ? 'activate' : 'deactivate', p.entity, current.id, ce_describe(p.entity, saved), { active: [ce_true(current.active), active] });
  return ce_clean(saved);
}

function ce_delete(P, user, p) {
  var def = ce_def(p.entity);
  if (def.readOnly) throw ce_err('forbidden', 'This list is read-only.');
  ce_require(P, user, def.module, 'delete');
  var current = ce_find(P, def.tab, p.id);
  if (!current) throw ce_err('not_found', 'Record not found.');
  if (!ce_inScope(P, user, def, current)) throw ce_err('forbidden', 'This record is outside your assigned centres/projects.');
  if (p.entity === 'users') {
    if (String(current.email).toLowerCase() === String(user.email).toLowerCase()) throw ce_err('validation', 'You cannot delete your own account.');
    if (current.role === 'super_admin') ce_assertNotLastAdmin(P, current.id);
  }
  if (p.entity === 'students' && ce_live(P.store.all('BatchStudents')).some(function (b) { return String(b.student_id) === String(current.id); })) {
    throw ce_err('validation', 'This student is (or was) in a batch. Mark them as dropped out instead of deleting.');
  }
  if (p.entity === 'expenses' && ['Approved', 'Paid'].indexOf(current.status) !== -1 && user.role !== 'super_admin') {
    throw ce_err('validation', 'An approved or paid expense cannot be deleted.');
  }
  if (p.entity === 'batches' && ce_live(P.store.all('Attendance')).some(function (a) { return String(a.batch_id) === String(current.id); })) {
    throw ce_err('validation', 'This batch already has attendance. Set its status to Cancelled instead of deleting.');
  }
  P.store.update(def.tab, current, { is_deleted: true, updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'delete', p.entity, current.id, ce_describe(p.entity, current));
  return true;
}

function ce_assertNotLastAdmin(P, exceptId) {
  var others = ce_live(P.store.all('Users')).filter(function (u) { return u.role === 'super_admin' && ce_true(u.active) && String(u.id) !== String(exceptId); });
  if (!others.length) throw ce_err('validation', 'CohortEngine needs at least one active Super Admin.');
}

/** Show a decrypted secret (full ID / bank number) to an allowed role. Every view is audited. */
function ce_reveal(P, user, p) {
  var def = ce_def(p.entity);
  ce_require(P, user, def.module, 'view');
  var s = (def.secrets || []).filter(function (x) { return x.field === p.field; })[0];
  if (!s) throw ce_err('bad_request', 'Nothing to reveal.');
  if (s.reveal.indexOf(user.role) === -1) throw ce_err('forbidden', 'Your role cannot view full ' + p.field.replace('_', ' ') + 's.');
  var row = ce_find(P, def.tab, p.id);
  if (!row || !ce_inScope(P, user, def, row)) throw ce_err('not_found', 'Record not found.');
  var value = row[s.enc] ? P.crypto.decrypt(row[s.enc]) : '';
  ce_audit(P, user.email, 'reveal', p.entity, row.id, 'Viewed full ' + p.field.replace('_', ' ') + ' of ' + ce_describe(p.entity, row));
  return { value: value };
}

/* ====================================================================== */
/* Entity hooks                                                           */
/* ====================================================================== */
var CE_HOOKS = {
  users: {
    validate: function (P, actor, merged, current, isNew) {
      var keys = CE_ROLES.map(function (r) { return r.key; });
      if (keys.indexOf(merged.role) === -1) throw ce_err('validation', 'Unknown role "' + merged.role + '".');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(merged.email)) throw ce_err('validation', 'Please enter a valid email address.');
      var touchesAdmin = merged.role === 'super_admin' || (current && current.role === 'super_admin');
      if (touchesAdmin && actor.role !== 'super_admin') throw ce_err('forbidden', 'Only a Super Admin can create or change Super Admin accounts.');
      if (!isNew && current.role === 'super_admin' && merged.role !== 'super_admin') {
        if (String(current.email).toLowerCase() === String(actor.email).toLowerCase()) throw ce_err('validation', 'You cannot remove your own Super Admin role.');
        ce_assertNotLastAdmin(P, current.id);
      }
    }
  },
  centres: {
    beforeInsert: function (P, user, data) { data.drive_folder_id = P.drive.ensureFolder(['Centres', String(data.code).toUpperCase()]); }
  },
  courses: {
    validate: function (P, user, merged) {
      if (!(Number(merged.duration_days) > 0)) throw ce_err('validation', 'Duration (days) must be a positive number.');
      var units = ce_json(merged.units, []);
      if (!Array.isArray(units)) throw ce_err('validation', 'Units list is not valid.');
      var kit = ce_json(merged.kit_items, []);
      if (!Array.isArray(kit)) throw ce_err('validation', 'Kit items list is not valid.');
      if (merged.certificate_issuer && ['Self', 'External'].indexOf(merged.certificate_issuer) === -1) throw ce_err('validation', 'Certificate issuer must be Self or External.');
    }
  },
  trainers: {
    validate: function (P, user, merged) {
      if (merged.user_id) {
        var u = ce_find(P, 'Users', merged.user_id);
        if (!u) throw ce_err('validation', 'Linked user account not found.');
        var clash = ce_live(P.store.all('Trainers')).some(function (t) { return String(t.user_id) === String(merged.user_id) && String(t.id) !== String(merged.id || ''); });
        if (clash) throw ce_err('validation', 'That user account is already linked to another trainer.');
      }
    }
  },
  students: {
    validate: function (P, user, merged, current, isNew, data) {
      if (data.phone !== undefined) { data.phone = ce_digits(data.phone); merged.phone = data.phone; }
      if (String(merged.phone).replace(/\D/g, '').length < 10) throw ce_err('validation', 'Phone number should have at least 10 digits.');
      if (data.ee_reg_no && ce_isPlaceholder(data.ee_reg_no)) { data.ee_reg_no = ''; merged.ee_reg_no = ''; } // "NA" is not a number
      if (merged.ee_reg_no) {
        var reg = String(merged.ee_reg_no).toLowerCase();
        var dup = ce_live(P.store.all('Students')).filter(function (s) { return String(s.ee_reg_no).toLowerCase() === reg && String(s.id) !== String(merged.id || ''); })[0];
        if (dup) throw ce_err('validation', 'Employment Exchange registration no. ' + merged.ee_reg_no + ' already belongs to ' + dup.name + ' (' + dup.id + ').');
      }
      if (isNew && !merged.status) data.status = 'Registered';
      if (merged.status && CE_STUDENT_STATUSES.indexOf(merged.status) === -1) throw ce_err('validation', 'Unknown status.');
    }
  },
  batches: {
    validate: function (P, user, merged, current, isNew, data) {
      if (!ce_find(P, 'Projects', merged.project_id)) throw ce_err('validation', 'Project not found.');
      if (!ce_find(P, 'Courses', merged.course_id)) throw ce_err('validation', 'Course not found.');
      if (!ce_find(P, 'Centres', merged.centre_id)) throw ce_err('validation', 'Centre not found.');
      if (isNaN(ce_dateToUTC(merged.start_date))) throw ce_err('validation', 'Start date is not valid.');
      if (merged.end_date && ce_dateToUTC(merged.end_date) < ce_dateToUTC(merged.start_date)) throw ce_err('validation', 'End date is before the start date.');
      if (merged.status && CE_BATCH_STATUSES.indexOf(merged.status) === -1) throw ce_err('validation', 'Unknown batch status.');
      if (merged.lead_trainer_id && !ce_find(P, 'Trainers', merged.lead_trainer_id)) throw ce_err('validation', 'Lead trainer not found.');
      if (!isNew && current && (data.project_id !== undefined && data.project_id !== current.project_id || data.centre_id !== undefined && data.centre_id !== current.centre_id)) {
        if (ce_live(P.store.all('BatchStudents')).some(function (b) { return String(b.batch_id) === String(current.id); })) {
          throw ce_err('validation', 'Students are already enrolled, so the project and centre can no longer be changed.');
        }
      }
      if (isNew) {
        if (!merged.status) data.status = 'Planned';
        if (!merged.working_days) data.working_days = 'Mon,Tue,Wed,Thu,Fri,Sat';
        if (!merged.capacity) {
          var proj = ce_find(P, 'Projects', merged.project_id);
          data.capacity = (proj && proj.batch_size) || '20';
        }
      }
    },
    newId: function (P) { return P.store.nextId('BAT'); },
    beforeInsert: function (P, user, data) {
      var proj = ce_find(P, 'Projects', data.project_id);
      var centre = ce_find(P, 'Centres', data.centre_id);
      var prefix = proj.code + '-' + centre.code + '-';
      var n = ce_live(P.store.all('Batches')).filter(function (b) { return String(b.code).indexOf(prefix) === 0; }).length + 1;
      data.code = prefix + ce_pad(n, 2);
      data.drive_folder_id = P.drive.ensureFolder(['Centres', centre.code, 'Batches', data.code]);
    }
  }
};

/* ---------- 1f hooks: enquiries, tasks, complaints ---------- */
function ce_enquiryStages(P) {
  var l = ce_live(P.store.all('Lists')).filter(function (x) { return x.list_name === 'enquiry_stage'; })
    .sort(function (a, c) { return Number(a.sort_order) - Number(c.sort_order); });
  return l.map(function (x) { return { value: x.value, final: ce_true(x.is_final), success: ce_true(x.is_success), active: ce_true(x.active) }; });
}

CE_HOOKS.enquiries = {
  validate: function (P, user, merged, current, isNew, data, input) {
    if (data.phone !== undefined) { data.phone = ce_digits(data.phone); merged.phone = data.phone; }
    if (String(merged.phone).replace(/\D/g, '').length < 10) throw ce_err('validation', 'Phone number should have at least 10 digits.');
    var phoneChanged = isNew || String(current.phone).slice(-10) !== String(merged.phone).slice(-10);
    var stages = ce_enquiryStages(P);
    if (isNew && !merged.stage) { data.stage = (stages[0] || {}).value || 'New'; merged.stage = data.stage; }
    var st = stages.filter(function (s) { return s.value === merged.stage; })[0];
    if (stages.length && !st) throw ce_err('validation', 'Unknown stage "' + merged.stage + '".');
    if (st && st.final && !st.success && !String(merged.lost_reason || '').trim()) throw ce_err('validation', 'Give a reason for “' + merged.stage + '”.');
    if (merged.next_followup_date && isNaN(ce_dateToUTC(merged.next_followup_date))) throw ce_err('validation', 'Follow-up date is not valid.');
    if (isNew && !merged.counsellor_user_id) data.counsellor_user_id = user.id;
    if (phoneChanged) {
      var key = String(merged.phone).slice(-10);
      var dupE = ce_live(P.store.all('Enquiries')).filter(function (e) { return String(e.id) !== String(merged.id || '') && String(e.phone).slice(-10) === key; })[0];
      var dupS = ce_live(P.store.all('Students')).filter(function (s) { return String(s.phone).slice(-10) === key; })[0];
      if ((dupE || dupS) && !(input && input.allow_duplicate === true)) {
        throw ce_err('duplicate', 'This phone number already belongs to ' + (dupS ? 'student ' + dupS.name + ' (' + dupS.id + ')' : 'enquiry ' + dupE.name + ' (' + dupE.id + ', ' + dupE.stage + ')') + '.');
      }
    }
  }
};

CE_HOOKS.tasks = {
  validate: function (P, user, merged, current, isNew, data) {
    if (isNew) {
      if (!merged.status) data.status = 'To do';
      if (!merged.priority) data.priority = 'Normal';
      if (!merged.assignee_user_id) data.assignee_user_id = user.id;
    }
    var status = data.status || merged.status, priority = data.priority || merged.priority;
    if (CE_TASK_STATUSES.indexOf(status) === -1) throw ce_err('validation', 'Unknown task status.');
    if (CE_PRIORITIES.indexOf(priority) === -1) throw ce_err('validation', 'Unknown priority.');
    if (merged.due_date && isNaN(ce_dateToUTC(merged.due_date))) throw ce_err('validation', 'Due date is not valid.');
    var assignee = ce_find(P, 'Users', data.assignee_user_id || merged.assignee_user_id);
    if (!assignee || !ce_true(assignee.active)) throw ce_err('validation', 'Assign the task to an active user.');
    if (merged.checklist && !Array.isArray(ce_json(merged.checklist, null))) throw ce_err('validation', 'Checklist is not valid.');
    if (status === 'Done' && (!current || current.status !== 'Done')) data.completed_at = P.now();
    if (status !== 'Done' && current && current.status === 'Done') data.completed_at = '';
  }
};

CE_HOOKS.complaints = {
  validate: function (P, user, merged, current, isNew, data) {
    if (isNew) {
      if (!merged.status) data.status = merged.assigned_user_id ? 'Assigned' : 'Open';
      if (!merged.priority) data.priority = 'Normal';
      var days = CE_COMPLAINT_SLA_DAYS[data.priority || merged.priority] || 7;
      if (!merged.due_date) data.due_date = ce_utcToDate(ce_dateToUTC(ce_localToday(P)) + days * 86400000);
    }
    var m = function (k) { return data[k] !== undefined ? data[k] : merged[k]; };
    if (CE_COMPLAINT_STATUSES.indexOf(m('status')) === -1) throw ce_err('validation', 'Unknown complaint status.');
    if (CE_PRIORITIES.indexOf(m('priority')) === -1) throw ce_err('validation', 'Unknown priority.');
    if (CE_SENSITIVE_RE.test(String(m('category')))) data.is_sensitive = true;
    if (m('batch_id')) {
      var b = ce_find(P, 'Batches', m('batch_id'));
      if (!b) throw ce_err('validation', 'Batch not found.');
      if (!m('centre_id')) data.centre_id = b.centre_id;
    }
    if (m('assigned_user_id') && !ce_find(P, 'Users', m('assigned_user_id'))) throw ce_err('validation', 'Assigned user not found.');
    var was = current ? current.status : '';
    var now = m('status');
    if (now === 'Assigned' && !m('assigned_user_id')) throw ce_err('validation', 'Choose who the complaint is assigned to.');
    if ((now === 'Resolved' || now === 'Closed') && !String(m('resolution') || '').trim()) throw ce_err('validation', 'Write the resolution before resolving or closing.');
    if (now === 'Resolved' && was !== 'Resolved') data.resolved_at = P.now();
    if (now === 'Closed' && was !== 'Closed') { data.closed_at = P.now(); if (!m('resolved_at')) data.resolved_at = P.now(); }
    if (now === 'Reopened') { data.resolved_at = ''; data.closed_at = ''; }
    if (current && ce_true(current.is_sensitive) && !ce_true(m('is_sensitive'))) data.is_sensitive = true; // never un-flag
  },
  beforeInsert: function (P, user, data) {
    var year = ce_localToday(P).slice(0, 4);
    var n = ce_live(P.store.all('Complaints')).filter(function (c) { return String(c.ticket_no).indexOf('CMP-' + year + '-') === 0; }).length + 1;
    data.ticket_no = 'CMP-' + year + '-' + ce_pad(n, 4);
    if (ce_true(data.is_anonymous)) { data.complainant_name = ''; data.complainant_phone = ''; }
  }
};

/* ====================================================================== */
/* Notes (calls, comments) on enquiries, tasks and complaints             */
/* ====================================================================== */
var CE_NOTE_ENTITIES = { enquiries: 'Enquiries', tasks: 'Tasks', complaints: 'Complaints', students: 'Students' };

function ce_noteTarget(P, user, entity, id) {
  if (!CE_NOTE_ENTITIES[entity]) throw ce_err('bad_request', 'Notes are not available here.');
  var def = CE_ENTITIES[entity];
  ce_require(P, user, def.module, 'view');
  var row = ce_find(P, def.tab, id);
  if (!row || !ce_inScope(P, user, def, row)) throw ce_err('not_found', 'Record not found.');
  return row;
}

function ce_notesList(P, user, p) {
  ce_noteTarget(P, user, p.entity, p.id);
  var list = ce_live(P.store.all('Notes')).filter(function (n) { return n.entity === p.entity && String(n.record_id) === String(p.id); }).map(ce_clean);
  // Messages sent to this person appear on the same timeline.
  var types = p.entity === 'students' ? ['student', 'guardian'] : p.entity === 'enquiries' ? ['enquiry'] : [];
  if (types.length) ce_live(P.store.all('Messages')).forEach(function (m) {
    if (types.indexOf(m.to_type) === -1 || String(m.to_id) !== String(p.id)) return;
    list.push({ id: m.id, kind: 'message', channel: m.channel, status: m.status, to_type: m.to_type, subject: m.subject, text: m.body, created_at: m.created_at, created_by: m.created_by });
  });
  return list.sort(function (a, c) { return String(c.created_at).localeCompare(String(a.created_at)); });
}

/** p: { entity, id, kind: note|call|whatsapp|visit|comment, text } */
function ce_notesAdd(P, user, p) {
  if (user.role === 'viewer') throw ce_err('forbidden', 'View-only accounts cannot add notes.');
  var row = ce_noteTarget(P, user, p.entity, p.id);
  var text = String(p.text || '').trim();
  if (!text) throw ce_err('validation', 'Write something first.');
  var n = { id: P.store.nextId('NTE'), entity: p.entity, record_id: row.id, kind: ['note', 'call', 'whatsapp', 'visit', 'comment'].indexOf(p.kind) !== -1 ? p.kind : 'note', text: text.slice(0, 5000) };
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { n[k] = st[k]; });
  P.store.insert('Notes', n);
  if (p.entity === 'enquiries' && p.next_followup_date !== undefined) {
    if (p.next_followup_date && isNaN(ce_dateToUTC(p.next_followup_date))) throw ce_err('validation', 'Follow-up date is not valid.');
    P.store.update('Enquiries', row, { next_followup_date: p.next_followup_date, updated_at: P.now(), updated_by: user.email });
  }
  return ce_notesList(P, user, { entity: p.entity, id: row.id });
}

/** Turns an enquiry into a registered student. p: { id, project_id, centre_id } */
function ce_enquiryConvert(P, user, p) {
  ce_require(P, user, 'enquiries', 'edit');
  var e = ce_find(P, 'Enquiries', p.id);
  if (!e || !ce_inScope(P, user, CE_ENTITIES.enquiries, e)) throw ce_err('not_found', 'Enquiry not found.');
  if (e.converted_student_id) throw ce_err('validation', 'Already converted to student ' + e.converted_student_id + '.');
  var success = ce_enquiryStages(P).filter(function (s) { return s.final && s.success; })[0];
  var stu = ce_save(P, user, { entity: 'students', record: {
    name: e.name, phone: e.phone, alt_phone: e.alt_phone, email: e.email, gender: e.gender, dob: e.dob, district: e.district, address: e.address,
    qualification: e.qualification, ee_reg_no: e.ee_reg_no, project_id: p.project_id || e.project_id, centre_id: p.centre_id || e.centre_pref_id,
    ee_centre_id: p.centre_id || e.centre_pref_id, notes: 'Converted from enquiry ' + e.id + (e.source ? ' (source: ' + e.source + ')' : '')
  } });
  P.store.update('Enquiries', e, { converted_student_id: stu.id, stage: success ? success.value : e.stage, updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'convert', 'enquiries', e.id, e.name + ' converted to student ' + stu.id);
  return { student: stu, enquiry: ce_clean(ce_find(P, 'Enquiries', e.id)) };
}

/** Public website form (no sign-in). Off unless Settings → public_enquiry_enabled = yes. */
function ce_publicEnquiry(P, p) {
  var s = ce_settingsMap(P);
  if (String(s.public_enquiry_enabled || '').toLowerCase() !== 'yes') throw ce_err('forbidden', 'Online enquiries are not open right now.');
  if (p.website) return { ok: true }; // honeypot: bots fill hidden fields
  var name = String(p.name || '').trim().slice(0, 120), phone = ce_digits(p.phone);
  if (!name || phone.replace(/\D/g, '').length < 10) throw ce_err('validation', 'Please give your name and a 10-digit mobile number.');
  var recent = ce_live(P.store.all('Enquiries')).filter(function (e) { return e.created_by === 'public-form' && Date.parse(P.now()) - Date.parse(e.created_at) < 3600000; }).length;
  if (recent > 60) throw ce_err('busy', 'Too many enquiries right now. Please try again later.');
  var key = phone.slice(-10);
  var dup = ce_live(P.store.all('Enquiries')).some(function (e) { return String(e.phone).slice(-10) === key; }) || ce_live(P.store.all('Students')).some(function (x) { return String(x.phone).slice(-10) === key; });
  if (!dup) {
    var stages = ce_enquiryStages(P);
    var row = {
      id: P.store.nextId('ENQ'), name: name, phone: phone, alt_phone: '', email: String(p.email || '').trim().slice(0, 120), gender: '', dob: '',
      district: String(p.district || '').trim().slice(0, 80), address: '', qualification: String(p.qualification || '').trim().slice(0, 80), ee_reg_no: String(p.ee_reg_no || '').trim().slice(0, 60),
      course_interest_id: '', centre_pref_id: '', project_id: '', source: 'Website form', referred_by: '', counsellor_user_id: '',
      stage: (stages[0] || {}).value || 'New', lost_reason: '', next_followup_date: ce_localToday(P), notes: String(p.message || '').trim().slice(0, 1000), converted_student_id: ''
    };
    var st = ce_stamp(P, 'public-form'); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    P.store.insert('Enquiries', row);
    ce_audit(P, 'public-form', 'create', 'enquiries', row.id, 'Online enquiry: ' + name);
  }
  return { ok: true, message: 'Thank you! Our team will call you soon.' };
}

/** Counts shown on the dashboard and as menu badges. */
function ce_myCounts(P, user) {
  var today = ce_localToday(P);
  var out = { tasks_overdue: 0, tasks_today: 0, complaints_open: 0, complaints_overdue: 0, followups_due: 0, inbox_unread: ce_annUnread(P, user) };
  if (ce_can(P, user, 'tasks', 'view')) {
    ce_live(P.store.all('Tasks')).forEach(function (t) {
      if (String(t.assignee_user_id) !== String(user.id) || t.status === 'Done' || t.status === 'Cancelled' || !t.due_date) return;
      if (t.due_date < today) out.tasks_overdue++; else if (t.due_date === today) out.tasks_today++;
    });
  }
  if (ce_can(P, user, 'complaints', 'view')) {
    ce_live(P.store.all('Complaints')).forEach(function (c) {
      if (['Resolved', 'Closed'].indexOf(c.status) !== -1 || !ce_inScope(P, user, CE_ENTITIES.complaints, c)) return;
      out.complaints_open++;
      if (c.due_date && c.due_date < today) out.complaints_overdue++;
    });
  }
  if (ce_can(P, user, 'enquiries', 'view')) {
    var finals = ce_enquiryStages(P).filter(function (s) { return s.final; }).map(function (s) { return s.value; });
    ce_live(P.store.all('Enquiries')).forEach(function (e) {
      if (finals.indexOf(e.stage) !== -1 || !e.next_followup_date || e.next_followup_date > today) return;
      if (String(e.counsellor_user_id) === String(user.id) || ['super_admin', 'centre_manager'].indexOf(user.role) !== -1) out.followups_due++;
    });
  }
  return out;
}

/* ====================================================================== */
/* Batches: enrolment and schedule                                        */
/* ====================================================================== */
function ce_batchFor(P, user, batchId, op) {
  ce_require(P, user, 'batches', op || 'view');
  var b = ce_find(P, 'Batches', batchId);
  if (!b || !ce_inScope(P, user, CE_ENTITIES.batches, b)) throw ce_err('not_found', 'Batch not found.');
  return b;
}

function ce_overlaps(a1, a2, b1, b2) {
  var A1 = ce_dateToUTC(a1), A2 = ce_dateToUTC(a2 || a1), B1 = ce_dateToUTC(b1), B2 = ce_dateToUTC(b2 || b1);
  if (isNaN(A1) || isNaN(B1)) return false;
  return A1 <= B2 && B1 <= A2;
}

function ce_batchDetail(P, user, p) {
  var b = ce_batchFor(P, user, p.id, 'view');
  var studentsById = {};
  ce_live(P.store.all('Students')).forEach(function (s) { studentsById[s.id] = s; });
  var enrol = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id); }).map(function (x) {
    var s = studentsById[x.student_id] || {};
    return {
      id: x.id, student_id: x.student_id, status: x.status, enrolled_on: x.enrolled_on, left_on: x.left_on, reason: x.reason,
      name: s.name || '(deleted)', phone: s.phone || '', gender: s.gender || '', ee_reg_no: s.ee_reg_no || '', qualification: s.qualification || '', student_status: s.status || ''
    };
  });
  var sessions = ce_live(P.store.all('Sessions')).filter(function (x) { return String(x.batch_id) === String(b.id); })
    .sort(function (x, y) { return Number(x.day_no) - Number(y.day_no); }).map(ce_clean);
  var hasAttendance = ce_live(P.store.all('Attendance')).some(function (a) { return String(a.batch_id) === String(b.id); });
  return { batch: ce_clean(b), students: enrol, sessions: sessions, hasAttendance: hasAttendance };
}

/** p: { batch_id, student_ids: [], force } */
function ce_batchEnroll(P, user, p) {
  var b = ce_batchFor(P, user, p.batch_id, 'edit');
  if (['Completed', 'Closed', 'Cancelled'].indexOf(b.status) !== -1) throw ce_err('validation', 'This batch is ' + b.status.toLowerCase() + '. Students can no longer be added.');
  var ids = (p.student_ids || []).map(String);
  if (!ids.length) throw ce_err('validation', 'Choose at least one student.');
  var all = ce_live(P.store.all('BatchStudents'));
  var active = all.filter(function (x) { return String(x.batch_id) === String(b.id) && x.status === 'active'; });
  var already = active.map(function (x) { return String(x.student_id); });
  var toAdd = ids.filter(function (id) { return already.indexOf(id) === -1; });
  var cap = Number(b.capacity) || 0;
  if (cap && active.length + toAdd.length > cap && !p.force) {
    throw ce_err('capacity', 'This batch has ' + cap + ' seats; ' + active.length + ' are taken and you are adding ' + toAdd.length + '.');
  }
  var batches = {};
  ce_live(P.store.all('Batches')).forEach(function (x) { batches[x.id] = x; });
  var problems = [];
  var students = toAdd.map(function (id) {
    var s = ce_find(P, 'Students', id);
    if (!s || !ce_inScope(P, user, CE_ENTITIES.students, s)) { problems.push(id + ': not found'); return null; }
    if (s.status === 'Dropped out' && !p.force) { problems.push(s.name + ' is marked as dropped out'); }
    all.forEach(function (x) {
      if (String(x.student_id) !== String(id) || x.status !== 'active' || String(x.batch_id) === String(b.id)) return;
      var ob = batches[x.batch_id];
      if (ob && ce_overlaps(b.start_date, b.end_date, ob.start_date, ob.end_date)) problems.push(s.name + ' is already in batch ' + ob.code + ' on overlapping dates');
    });
    return s;
  }).filter(Boolean);
  if (problems.length) throw ce_err('validation', problems.join('; ') + '.');

  var stamp = ce_stamp(P, user.email);
  var today = ce_today(P);
  var rows = students.map(function (s) {
    var r = { id: P.store.nextId('BST'), batch_id: b.id, student_id: s.id, status: 'active', enrolled_on: today, left_on: '', reason: '' };
    Object.keys(stamp).forEach(function (k) { r[k] = stamp[k]; });
    return r;
  });
  P.store.insertMany('BatchStudents', rows);
  students.forEach(function (s) {
    var ch = { status: b.status === 'Running' ? 'In training' : 'Enrolled', updated_at: stamp.updated_at, updated_by: user.email };
    if (!s.project_id) ch.project_id = b.project_id;
    if (!s.centre_id) ch.centre_id = b.centre_id;
    P.store.update('Students', s, ch);
  });
  if (b.status === 'Planned' && rows.length) P.store.update('Batches', b, { status: 'Enrolling', updated_at: stamp.updated_at, updated_by: user.email });
  ce_audit(P, user.email, 'enroll', 'batches', b.id, 'Added ' + rows.length + ' student(s) to ' + b.code + (p.force ? ' (over capacity / override)' : ''), { students: students.map(function (s) { return s.id; }) });
  return ce_batchDetail(P, user, { id: b.id });
}

/** p: { batch_id, student_id, mode: 'remove' | 'dropout', reason, date } */
function ce_batchUnenroll(P, user, p) {
  var b = ce_batchFor(P, user, p.batch_id, 'edit');
  var row = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && String(x.student_id) === String(p.student_id) && x.status === 'active'; })[0];
  if (!row) throw ce_err('not_found', 'This student is not active in the batch.');
  var s = ce_find(P, 'Students', p.student_id);
  var now = P.now();
  var hasAtt = ce_live(P.store.all('Attendance')).some(function (a) { return String(a.batch_id) === String(b.id) && String(a.student_id) === String(p.student_id); });
  if (p.mode === 'remove') {
    if (hasAtt) throw ce_err('validation', 'Attendance is already recorded for this student. Mark them as dropped out instead.');
    P.store.update('BatchStudents', row, { status: 'removed', left_on: ce_today(P), reason: p.reason || 'Removed before training', updated_at: now, updated_by: user.email });
    if (s) P.store.update('Students', s, { status: 'Registered', updated_at: now, updated_by: user.email });
    ce_audit(P, user.email, 'unenroll', 'batches', b.id, 'Removed ' + (s ? s.name : p.student_id) + ' from ' + b.code);
  } else {
    if (!p.reason) throw ce_err('validation', 'Please choose a drop-out reason.');
    var day = p.date || ce_today(P);
    P.store.update('BatchStudents', row, { status: 'dropped', left_on: day, reason: p.reason, updated_at: now, updated_by: user.email });
    if (s) P.store.update('Students', s, { status: 'Dropped out', dropout_reason: p.reason, dropout_date: day, updated_at: now, updated_by: user.email });
    ce_audit(P, user.email, 'dropout', 'batches', b.id, (s ? s.name : p.student_id) + ' dropped out of ' + b.code + ': ' + p.reason);
  }
  return ce_batchDetail(P, user, { id: b.id });
}

/** Builds the day-by-day schedule from the course length, working days and holidays. */
function ce_batchGenerate(P, user, p) {
  var b = ce_batchFor(P, user, p.batch_id, 'edit');
  if (ce_live(P.store.all('Attendance')).some(function (a) { return String(a.batch_id) === String(b.id); })) {
    throw ce_err('validation', 'Attendance has already been taken, so the schedule can no longer be regenerated.');
  }
  var course = ce_find(P, 'Courses', b.course_id);
  var days = Number(course && course.duration_days) || 0;
  if (!days) throw ce_err('validation', 'The course has no duration in days.');
  var working = ce_ids(b.working_days || 'Mon,Tue,Wed,Thu,Fri,Sat');
  if (!working.length) throw ce_err('validation', 'Choose at least one working day.');
  var holidays = {};
  ce_live(P.store.all('Holidays')).forEach(function (h) { if (!h.centre_id || String(h.centre_id) === String(b.centre_id)) holidays[String(h.date).slice(0, 10)] = h.name; });
  var dates = [];
  var skipped = [];
  var t = ce_dateToUTC(b.start_date);
  var guard = 0;
  while (dates.length < days && guard++ < 400) {
    var d = ce_utcToDate(t);
    var wd = ce_weekday(d);
    if (working.indexOf(wd) !== -1) { if (holidays[d]) skipped.push(d + ' (' + holidays[d] + ')'); else dates.push(d); }
    t += 86400000;
  }
  var units = ce_json(course.units, []);
  var plan = dates.map(function () { return []; });
  units.forEach(function (u, i) { plan[Math.min(dates.length - 1, Math.floor(i * dates.length / units.length))].push(u.seq || (i + 1)); });

  var now = P.now();
  ce_live(P.store.all('Sessions')).forEach(function (s) {
    if (String(s.batch_id) === String(b.id)) P.store.update('Sessions', s, { is_deleted: true, updated_at: now, updated_by: user.email });
  });
  var stamp = ce_stamp(P, user.email);
  var rows = dates.map(function (d, i) {
    var r = {
      id: P.store.nextId('SES'), batch_id: b.id, day_no: i + 1, date: d, start_time: b.start_time || '', end_time: b.end_time || '',
      trainer_id: b.lead_trainer_id || '', planned_units: plan[i].join(','), status: 'Scheduled', notes: ''
    };
    Object.keys(stamp).forEach(function (k) { r[k] = stamp[k]; });
    return r;
  });
  P.store.insertMany('Sessions', rows);
  var last = dates[dates.length - 1];
  if (last && last !== b.end_date) P.store.update('Batches', b, { end_date: last, updated_at: now, updated_by: user.email });
  ce_audit(P, user.email, 'schedule', 'batches', b.id, 'Generated ' + rows.length + ' training days for ' + b.code + (skipped.length ? '; skipped holidays: ' + skipped.join(', ') : ''));
  var out = ce_batchDetail(P, user, { id: b.id });
  out.skipped = skipped;
  return out;
}

/** p: { session_id, date, trainer_id, planned_units, status, notes } — adjust one training day. */
function ce_sessionUpdate(P, user, p) {
  var s = ce_find(P, 'Sessions', p.session_id);
  if (!s) throw ce_err('not_found', 'Training day not found.');
  var b = ce_batchFor(P, user, s.batch_id, 'edit');
  var ch = {};
  ['date', 'trainer_id', 'planned_units', 'status', 'notes', 'start_time', 'end_time'].forEach(function (k) { if (p[k] !== undefined) ch[k] = String(p[k]).trim(); });
  if (ch.date && isNaN(ce_dateToUTC(ch.date))) throw ce_err('validation', 'Date is not valid.');
  var d = ce_diff(s, ch);
  if (!Object.keys(d).length) return ce_clean(s);
  ch.updated_at = P.now(); ch.updated_by = user.email;
  var saved = P.store.update('Sessions', s, ch);
  ce_audit(P, user.email, 'update', 'sessions', s.id, b.code + ' day ' + s.day_no, d);
  return ce_clean(saved);
}

/* ====================================================================== */
/* Daily training: attendance, trainer check-in, daily report, photos     */
/* ====================================================================== */
var CE_ATT_STATUSES = ['P', 'A', 'L']; // Present, Absent, Late (Late counts as present)
var CE_TZ_OFFSET_MIN = 330; // India (IST). Used to decide what "today" is.

function ce_localToday(P) { return new Date(Date.parse(P.now()) + CE_TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10); }
function ce_daysBetween(a, b) { return Math.round((ce_dateToUTC(b) - ce_dateToUTC(a)) / 86400000); }

function ce_distanceM(lat1, lng1, lat2, lng2) {
  var a1 = Number(lat1), o1 = Number(lng1), a2 = Number(lat2), o2 = Number(lng2);
  if (!isFinite(a1) || !isFinite(o1) || !isFinite(a2) || !isFinite(o2) || (!a2 && !o2) || (!a1 && !o1)) return '';
  var R = 6371000, rad = Math.PI / 180;
  var dLat = (a2 - a1) * rad, dLng = (o2 - o1) * rad;
  var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a1 * rad) * Math.cos(a2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** Loads a training day and checks the user may work on it (module/op), incl. a substitute trainer of that day. */
function ce_sessionFor(P, user, sessionId, module, op) {
  ce_require(P, user, module, op);
  var s = ce_find(P, 'Sessions', sessionId);
  if (!s) throw ce_err('not_found', 'Training day not found.');
  var b = ce_find(P, 'Batches', s.batch_id);
  if (!b) throw ce_err('not_found', 'Batch not found.');
  var ok = ce_inScope(P, user, CE_ENTITIES.batches, b);
  var mine = null;
  if (user.role === 'trainer') {
    mine = ce_trainerFor(P, user);
    if (!ok && mine && String(s.trainer_id) === String(mine.id)) ok = true; // substitute for the day
  }
  if (!ok) throw ce_err('not_found', 'Training day not found.');
  return { s: s, b: b, trainer: mine };
}

/** Trainers may record today and yesterday; Centre Managers and Super Admins any past day. Nobody records the future. */
function ce_checkRecordDate(P, user, date) {
  var today = ce_localToday(P);
  var diff = ce_daysBetween(date, today);
  if (diff < 0) throw ce_err('validation', 'This training day is in the future (' + date + ').');
  if (diff > 1 && ['super_admin', 'centre_manager'].indexOf(user.role) === -1) {
    throw ce_err('validation', 'Records for ' + date + ' can now only be changed by a Centre Manager.');
  }
}

/** Students on the roster for a given day: enrolled on/before it and not removed / not left before it. */
function ce_roster(P, batchId, date) {
  var studentsById = {};
  ce_live(P.store.all('Students')).forEach(function (s) { studentsById[s.id] = s; });
  return ce_live(P.store.all('BatchStudents')).filter(function (x) {
    if (String(x.batch_id) !== String(batchId) || x.status === 'removed') return false;
    if (x.status === 'dropped' && x.left_on && ce_dateToUTC(x.left_on) < ce_dateToUTC(date)) return false;
    return true;
  }).map(function (x) {
    var s = studentsById[x.student_id] || {};
    return { student_id: x.student_id, name: s.name || '(deleted)', phone: s.phone || '', gender: s.gender || '', enrol_status: x.status, left_on: x.left_on || '' };
  }).sort(function (a, b) { return a.name.localeCompare(b.name); });
}

function ce_sessionSummary(P, s, b) {
  var roster = ce_roster(P, b.id, s.date);
  var att = ce_live(P.store.all('Attendance')).filter(function (a) { return String(a.session_id) === String(s.id); });
  var present = att.filter(function (a) { return a.status === 'P' || a.status === 'L'; }).length;
  var photos = ce_live(P.store.all('Photos')).filter(function (p) { return String(p.session_id) === String(s.id); }).length;
  var report = ce_live(P.store.all('DailyReports')).filter(function (r) { return String(r.session_id) === String(s.id); })[0];
  var checkin = ce_live(P.store.all('TrainerCheckins')).filter(function (c) { return String(c.session_id) === String(s.id); })[0];
  return {
    session: ce_clean(s), batch: { id: b.id, code: b.code, centre_id: b.centre_id, course_id: b.course_id, status: b.status, venue: b.venue },
    roster_count: roster.length, marked: att.length, present: present, photos: photos,
    report_submitted: !!(report && report.submitted_at), checked_in: !!(checkin && checkin.check_in_at), checked_out: !!(checkin && checkin.check_out_at)
  };
}

/** p: { date } → the training days on that date the user can see (trainers: their own). */
function ce_sessionsDay(P, user, p) {
  ce_require(P, user, 'attendance', 'view');
  var date = p.date || ce_localToday(P);
  var batches = {};
  ce_live(P.store.all('Batches')).forEach(function (b) { batches[b.id] = b; });
  var mine = user.role === 'trainer' ? ce_trainerFor(P, user) : null;
  var out = ce_live(P.store.all('Sessions')).filter(function (s) {
    if (String(s.date).slice(0, 10) !== date || s.status === 'Cancelled') return false;
    var b = batches[s.batch_id];
    if (!b || b.status === 'Cancelled') return false;
    if (ce_inScope(P, user, CE_ENTITIES.batches, b)) return true;
    return !!(mine && String(s.trainer_id) === String(mine.id));
  }).map(function (s) { return ce_sessionSummary(P, s, batches[s.batch_id]); });
  return { date: date, today: ce_localToday(P), sessions: out, photos_min: Number(ce_settingsMap(P).photos_min_per_day || 0) };
}

/** p: { from, to, batch_id, centre_id, status: all|pending|submitted } → held/past training days with their daily report and photos. */
function ce_dailyLog(P, user, p) {
  ce_require(P, user, 'daily_reports', 'view');
  p = p || {};
  var today = ce_localToday(P);
  var to = String(p.to || today).slice(0, 10), from = String(p.from || ce_addDays(to, -6)).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw ce_err('validation', 'Choose valid dates.');
  if (from > to) throw ce_err('validation', 'The start date is after the end date.');
  if (to > today) to = today;
  var batches = {}, centres = {}, trainers = {}, reports = {}, photos = {};
  ce_live(P.store.all('Batches')).forEach(function (b) { batches[b.id] = b; });
  ce_live(P.store.all('Centres')).forEach(function (c) { centres[c.id] = c; });
  ce_live(P.store.all('Trainers')).forEach(function (t) { trainers[t.id] = t; });
  ce_live(P.store.all('DailyReports')).forEach(function (r) { reports[r.session_id] = r; });
  ce_live(P.store.all('Photos')).forEach(function (ph) { (photos[ph.session_id] = photos[ph.session_id] || []).push(ph); });
  var mine = user.role === 'trainer' ? ce_trainerFor(P, user) : null;
  var rows = ce_live(P.store.all('Sessions')).filter(function (s) {
    var d = String(s.date).slice(0, 10);
    if (d < from || d > to || s.status === 'Cancelled') return false;
    var b = batches[s.batch_id];
    if (!b || b.status === 'Cancelled') return false;
    if (p.batch_id && String(b.id) !== String(p.batch_id)) return false;
    if (p.centre_id && String(b.centre_id) !== String(p.centre_id)) return false;
    return ce_inScope(P, user, CE_ENTITIES.batches, b) || !!(mine && String(s.trainer_id) === String(mine.id));
  }).map(function (s) {
    var b = batches[s.batch_id], r = reports[s.id], ph = (photos[s.id] || []).sort(function (x, y) { return String(x.taken_at).localeCompare(String(y.taken_at)); });
    var t = trainers[(r && r.trainer_id) || s.trainer_id] || {};
    return {
      session_id: s.id, date: String(s.date).slice(0, 10), day_no: s.day_no, batch_id: b.id, batch_code: b.code,
      centre_code: (centres[b.centre_id] || {}).code || '', trainer: t.name || '',
      report: r ? (r.submitted_at ? 'submitted' : 'draft') : 'none', submitted_at: r ? r.submitted_at || '' : '', submitted_by: r ? r.submitted_by || '' : '',
      summary: r ? r.summary || '' : '', issues: r ? r.issues || '' : '', units: r ? ce_ids(r.units_covered).length : 0,
      photos: ph.length, thumbs: ph.slice(0, 3).map(function (x) { return { id: x.id, thumb: x.thumb, taken_at: x.taken_at }; })
    };
  }).filter(function (x) {
    if (p.status === 'pending') return x.report !== 'submitted';
    if (p.status === 'submitted') return x.report === 'submitted';
    return true;
  }).sort(function (a, b) { return b.date.localeCompare(a.date) || a.batch_code.localeCompare(b.batch_code); });
  var total = rows.length;
  rows = rows.slice(0, 300);
  rows.forEach(function (x, i) { if (i >= 60) x.thumbs = []; }); // keep the answer small
  return {
    from: from, to: to, today: today, rows: rows, total: total, photos_min: Number(ce_settingsMap(P).photos_min_per_day || 0),
    submitted: rows.filter(function (x) { return x.report === 'submitted'; }).length
  };
}

/** Everything the trainer's day screen needs. */
function ce_sessionDetail(P, user, p) {
  var x = ce_sessionFor(P, user, p.session_id, 'attendance', 'view');
  var s = x.s, b = x.b;
  var course = ce_find(P, 'Courses', b.course_id) || {};
  var centre = ce_find(P, 'Centres', b.centre_id) || {};
  var att = {};
  ce_live(P.store.all('Attendance')).forEach(function (a) { if (String(a.session_id) === String(s.id)) att[a.student_id] = a.status; });
  var report = ce_live(P.store.all('DailyReports')).filter(function (r) { return String(r.session_id) === String(s.id); })[0];
  var checkin = ce_live(P.store.all('TrainerCheckins')).filter(function (c) { return String(c.session_id) === String(s.id); })[0];
  var photos = ce_live(P.store.all('Photos')).filter(function (ph) { return String(ph.session_id) === String(s.id); })
    .map(function (ph) { return { id: ph.id, thumb: ph.thumb, caption: ph.caption, taken_at: ph.taken_at, lat: ph.lat, lng: ph.lng, distance_m: ph.distance_m, uploaded_by: ph.uploaded_by, file_id: ph.file_id }; });
  var days = ce_live(P.store.all('Sessions')).filter(function (z) { return String(z.batch_id) === String(b.id); }).length;
  var today = ce_localToday(P);
  var canRecord = true;
  try { ce_checkRecordDate(P, user, String(s.date).slice(0, 10)); } catch (e) { canRecord = false; }
  return {
    session: ce_clean(s), days: days,
    batch: { id: b.id, code: b.code, status: b.status, venue: b.venue, centre_id: b.centre_id, start_time: b.start_time, end_time: b.end_time },
    centre: { code: centre.code, name: centre.name, lat: centre.lat, lng: centre.lng },
    course: { name: course.name, units: ce_json(course.units, []) },
    roster: ce_roster(P, b.id, s.date), attendance: att,
    report: report ? ce_clean(report) : null, checkin: checkin ? ce_clean(checkin) : null, photos: photos,
    photos_min: Number(ce_settingsMap(P).photos_min_per_day || 0), today: today, can_record: canRecord,
    can_mark: ce_can(P, user, 'attendance', 'create') || ce_can(P, user, 'attendance', 'edit'),
    can_report: ce_can(P, user, 'daily_reports', 'create') || ce_can(P, user, 'daily_reports', 'edit')
  };
}

/** p: { session_id, marks: { student_id: 'P'|'A'|'L' } } */
function ce_attendanceSave(P, user, p) {
  var x = ce_sessionFor(P, user, p.session_id, 'attendance', 'create');
  var s = x.s, b = x.b;
  var date = String(s.date).slice(0, 10);
  if (s.status === 'Cancelled') throw ce_err('validation', 'This training day is cancelled.');
  ce_checkRecordDate(P, user, date);
  var roster = ce_roster(P, b.id, date).map(function (r) { return String(r.student_id); });
  var marks = p.marks || {};
  var existing = {};
  ce_live(P.store.all('Attendance')).forEach(function (a) { if (String(a.session_id) === String(s.id)) existing[a.student_id] = a; });
  var now = P.now();
  var stamp = ce_stamp(P, user.email);
  var inserts = [], changes = {};
  var counts = { P: 0, A: 0, L: 0 };
  Object.keys(marks).forEach(function (sid) {
    var st = String(marks[sid] || '').toUpperCase();
    if (CE_ATT_STATUSES.indexOf(st) === -1) throw ce_err('validation', 'Attendance must be P, A or L.');
    if (roster.indexOf(String(sid)) === -1) throw ce_err('validation', 'Student ' + sid + ' is not in this batch on ' + date + '.');
    counts[st]++;
    var cur = existing[sid];
    if (cur) {
      if (cur.status !== st) {
        P.store.update('Attendance', cur, { status: st, marked_by: user.email, marked_at: now, updated_at: now, updated_by: user.email });
        changes[sid] = [cur.status, st];
      }
    } else {
      var r = { id: P.store.nextId('ATT'), session_id: s.id, batch_id: b.id, student_id: sid, date: date, status: st, marked_by: user.email, marked_at: now };
      Object.keys(stamp).forEach(function (k) { r[k] = stamp[k]; });
      inserts.push(r);
    }
  });
  if (inserts.length) P.store.insertMany('Attendance', inserts);
  if (s.status !== 'Held') P.store.update('Sessions', s, { status: 'Held', updated_at: now, updated_by: user.email });
  if (['Planned', 'Enrolling'].indexOf(b.status) !== -1) P.store.update('Batches', b, { status: 'Running', updated_at: now, updated_by: user.email });
  var enrolled = ce_live(P.store.all('Students')).filter(function (st) { return roster.indexOf(String(st.id)) !== -1 && st.status === 'Enrolled'; });
  enrolled.forEach(function (st) { P.store.update('Students', st, { status: 'In training', updated_at: now, updated_by: user.email }); });
  var edited = Object.keys(changes).length;
  ce_audit(P, user.email, inserts.length ? 'attendance' : 'update', 'attendance', s.id,
    b.code + ' day ' + s.day_no + ' (' + date + '): ' + counts.P + ' present, ' + counts.L + ' late, ' + counts.A + ' absent' + (edited ? '; ' + edited + ' changed' : ''),
    edited ? changes : null);
  return ce_sessionDetail(P, user, { session_id: s.id });
}

/** p: { session_id, mode: 'in'|'out', lat, lng, accuracy } */
function ce_checkin(P, user, p) {
  var x = ce_sessionFor(P, user, p.session_id, 'daily_reports', 'create');
  var s = x.s, b = x.b;
  var date = String(s.date).slice(0, 10);
  var at = ce_clientTime(P, p.at, date);
  if (!at && date !== ce_localToday(P)) throw ce_err('validation', p.at ? 'This check-in was made on a different day or too long ago, so it cannot be recorded.' : 'Check-in is only possible on the training day itself.');
  var trainer = x.trainer || ce_trainerFor(P, user);
  var centre = ce_find(P, 'Centres', b.centre_id) || {};
  var dist = ce_distanceM(p.lat, p.lng, centre.lat, centre.lng);
  var now = at || P.now();
  var row = ce_live(P.store.all('TrainerCheckins')).filter(function (c) { return String(c.session_id) === String(s.id); })[0];
  if (at && row && (p.mode === 'out' ? row.check_out_at === at : row.check_in_at === at)) return ce_sessionDetail(P, user, { session_id: s.id }); // resent from the offline queue
  if (p.mode === 'out') {
    if (!row || !row.check_in_at) throw ce_err('validation', 'Check in first.');
    P.store.update('TrainerCheckins', row, { check_out_at: now, check_out_lat: p.lat || '', check_out_lng: p.lng || '', check_out_distance_m: dist, updated_at: now, updated_by: user.email });
    ce_audit(P, user.email, 'checkout', 'attendance', s.id, b.code + ' day ' + s.day_no + ' check-out' + (dist !== '' ? ' (' + dist + ' m from centre)' : ''));
  } else {
    if (row && row.check_in_at) throw ce_err('validation', 'Already checked in at ' + row.check_in_at + '.');
    var r = {
      id: P.store.nextId('CHK'), session_id: s.id, batch_id: b.id, trainer_id: trainer ? trainer.id : '', date: date,
      check_in_at: now, check_in_lat: p.lat || '', check_in_lng: p.lng || '', check_in_accuracy: p.accuracy || '', check_in_distance_m: dist,
      check_out_at: '', check_out_lat: '', check_out_lng: '', check_out_distance_m: '', notes: p.lat ? '' : 'Location not available'
    };
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { r[k] = st[k]; });
    P.store.insert('TrainerCheckins', r);
    ce_audit(P, user.email, 'checkin', 'attendance', s.id, b.code + ' day ' + s.day_no + ' check-in' + (dist !== '' ? ' (' + dist + ' m from centre)' : ''));
  }
  return ce_sessionDetail(P, user, { session_id: s.id });
}

/** p: { session_id, units_covered: '1,2', summary, issues, materials, lat, lng, submit } */
function ce_reportSave(P, user, p) {
  var x = ce_sessionFor(P, user, p.session_id, 'daily_reports', 'create');
  var s = x.s, b = x.b;
  var date = String(s.date).slice(0, 10);
  ce_checkRecordDate(P, user, date);
  if (p.submit && !String(p.summary || '').trim()) throw ce_err('validation', 'Write a short summary of the day before submitting.');
  var now = P.now();
  var trainer = x.trainer || ce_trainerFor(P, user);
  var row = ce_live(P.store.all('DailyReports')).filter(function (r) { return String(r.session_id) === String(s.id); })[0];
  var data = {
    units_covered: ce_ids(p.units_covered).join(','), summary: String(p.summary || '').trim(), issues: String(p.issues || '').trim(),
    materials: String(p.materials || '').trim(), lat: p.lat || (row ? row.lat : ''), lng: p.lng || (row ? row.lng : '')
  };
  if (p.submit) { data.submitted_by = user.email; data.submitted_at = (row && row.submitted_at) || now; }
  if (row) {
    var d = ce_diff(row, data);
    if (Object.keys(d).length) {
      data.updated_at = now; data.updated_by = user.email;
      P.store.update('DailyReports', row, data);
      ce_audit(P, user.email, 'update', 'daily_reports', s.id, b.code + ' day ' + s.day_no + ' report', d);
    }
  } else {
    var r = { id: P.store.nextId('DRP'), session_id: s.id, batch_id: b.id, trainer_id: trainer ? trainer.id : '', date: date, submitted_by: '', submitted_at: '' };
    Object.keys(data).forEach(function (k) { r[k] = data[k]; });
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { r[k] = st[k]; });
    P.store.insert('DailyReports', r);
    ce_audit(P, user.email, 'create', 'daily_reports', s.id, b.code + ' day ' + s.day_no + ' report' + (p.submit ? ' submitted' : ' draft'));
  }
  return ce_sessionDetail(P, user, { session_id: s.id });
}

/** p: { session_id, data (base64 JPEG, stamped), thumb (small data URL), caption, lat, lng, accuracy, width, height } */
/**
 * Time the action really happened on the device (sent later from the offline queue).
 * Accepted only if it is on the training day itself, not in the future and at most 4 days old; '' otherwise.
 */
function ce_clientTime(P, iso, date) {
  if (!iso) return '';
  var t = Date.parse(iso), now = Date.parse(P.now());
  if (isNaN(t) || t > now + 5 * 60000 || t < now - 4 * 86400000) return '';
  var local = new Date(t + CE_TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10);
  return local === date ? new Date(t).toISOString() : '';
}

function ce_photoUpload(P, user, p) {
  var x = ce_sessionFor(P, user, p.session_id, 'daily_reports', 'create');
  var s = x.s, b = x.b;
  var date = String(s.date).slice(0, 10);
  ce_checkRecordDate(P, user, date);
  if (p.client_ref && ce_live(P.store.all('Photos')).some(function (x) { return x.client_ref === String(p.client_ref) && String(x.session_id) === String(s.id); })) {
    return ce_sessionDetail(P, user, { session_id: s.id }); // already received (resent from the offline queue)
  }
  var data = String(p.data || '');
  if (!data) throw ce_err('validation', 'No photo received.');
  if (data.length > 8000000) throw ce_err('validation', 'Photo is too large. Please try again (the app shrinks photos automatically).');
  var thumb = String(p.thumb || '');
  if (thumb.length > 45000) thumb = '';
  var centre = ce_find(P, 'Centres', b.centre_id) || {};
  var id = P.store.nextId('PHO');
  var name = b.code + '_day' + ce_pad(s.day_no, 2) + '_' + id + '.jpg';
  var file = P.drive.saveFile(['Centres', centre.code || 'NA', 'Batches', b.code, 'Photos', date], name, 'image/jpeg', data);
  var r = {
    id: id, session_id: s.id, batch_id: b.id, date: date, file_id: file || '', thumb: thumb, caption: String(p.caption || '').slice(0, 200),
    taken_at: ce_clientTime(P, p.taken_at, date) || P.now(), lat: p.lat || '', lng: p.lng || '', accuracy: p.accuracy || '', distance_m: ce_distanceM(p.lat, p.lng, centre.lat, centre.lng),
    uploaded_by: user.email, width: p.width || '', height: p.height || '', client_ref: String(p.client_ref || '').slice(0, 60)
  };
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { r[k] = st[k]; });
  P.store.insert('Photos', r);
  ce_audit(P, user.email, 'upload', 'photos', id, b.code + ' day ' + s.day_no + ' class photo' + (r.distance_m !== '' ? ' (' + r.distance_m + ' m from centre)' : ''));
  return ce_sessionDetail(P, user, { session_id: s.id });
}

/** Full-size photo for viewing. p: { photo_id } */
function ce_photoGet(P, user, p) {
  var ph = ce_find(P, 'Photos', p.photo_id);
  if (!ph) throw ce_err('not_found', 'Photo not found.');
  ce_sessionFor(P, user, ph.session_id, 'daily_reports', 'view');
  var data = ph.file_id ? P.drive.readFile(ph.file_id) : '';
  return { mime: 'image/jpeg', data: data, thumb: ph.thumb };
}

/** Removes a photo from the record (the Drive file is kept as evidence). p: { photo_id } */
function ce_photoDelete(P, user, p) {
  var ph = ce_find(P, 'Photos', p.photo_id);
  if (!ph) throw ce_err('not_found', 'Photo not found.');
  var x = ce_sessionFor(P, user, ph.session_id, 'daily_reports', 'create');
  ce_checkRecordDate(P, user, String(x.s.date).slice(0, 10));
  if (ph.uploaded_by !== user.email && ['super_admin', 'centre_manager'].indexOf(user.role) === -1) throw ce_err('forbidden', 'Only the person who uploaded a photo (or a Centre Manager) can remove it.');
  P.store.update('Photos', ph, { is_deleted: true, updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'delete', 'photos', ph.id, x.b.code + ' day ' + x.s.day_no + ' class photo removed');
  return ce_sessionDetail(P, user, { session_id: x.s.id });
}

/** Attendance register for a batch: students × training days. p: { batch_id } */
function ce_batchRegister(P, user, p) {
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  ce_require(P, user, 'attendance', 'view');
  var sessions = ce_live(P.store.all('Sessions')).filter(function (s) { return String(s.batch_id) === String(b.id); })
    .sort(function (x, y) { return Number(x.day_no) - Number(y.day_no); });
  var att = {};
  ce_live(P.store.all('Attendance')).forEach(function (a) { if (String(a.batch_id) === String(b.id)) att[a.student_id + '|' + a.session_id] = a.status; });
  var studentsById = {};
  ce_live(P.store.all('Students')).forEach(function (s) { studentsById[s.id] = s; });
  var held = sessions.filter(function (s) { return s.status === 'Held'; });
  var rows = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && x.status !== 'removed'; }).map(function (x) {
    var st = studentsById[x.student_id] || {};
    var marks = sessions.map(function (s) { return att[x.student_id + '|' + s.id] || ''; });
    var eligible = held.filter(function (s) { return !(x.status === 'dropped' && x.left_on && ce_dateToUTC(s.date) > ce_dateToUTC(x.left_on)); }).length;
    var present = marks.filter(function (m) { return m === 'P' || m === 'L'; }).length;
    return { student_id: x.student_id, name: st.name || '(deleted)', status: x.status, marks: marks, present: present, days: eligible, pct: eligible ? Math.round(present * 100 / eligible) : null };
  }).sort(function (a, c) { return a.name.localeCompare(c.name); });
  var daily = sessions.map(function (s, i) {
    var col = rows.map(function (r) { return r.marks[i]; }).filter(Boolean);
    return { session_id: s.id, day_no: s.day_no, date: s.date, status: s.status, present: col.filter(function (m) { return m !== 'A'; }).length, marked: col.length };
  });
  return { batch: { id: b.id, code: b.code }, sessions: daily, students: rows, min_pct: Number((ce_find(P, 'Courses', b.course_id) || {}).min_attendance_pct || ce_settingsMap(P).attendance_min_pct || 0) };
}

/* ====================================================================== */
/* 1c: kits & stock, external results, placement support, follow-ups      */
/* ====================================================================== */
var CE_EXT_STATUSES = {
  assessment: ['Not taken', 'Taken', 'Exempt'],
  course: ['Not enrolled', 'Enrolled', 'Completed']
};
var CE_SUPPORT_TYPES = ['Counselling session', 'Job referral', 'Interview arranged', 'Interview attended', 'Offer received', 'Placed', 'Self-employed', 'Other'];
var CE_FOLLOWUP_MODES = ['Phone call', 'WhatsApp', 'Home visit', 'In person', 'Other'];

function ce_canAny(P, user, module, ops) { return ops.some(function (op) { return ce_can(P, user, module, op); }); }
function ce_requireAny(P, user, module, ops) {
  if (!ce_canAny(P, user, module, ops)) throw ce_err('forbidden', 'You do not have permission to change ' + module + '.');
}

/** Batch + its enrolled (non-removed) students, after checking the user can see the batch. */
function ce_batchPeople(P, user, batchId) {
  var b = ce_batchFor(P, user, batchId, 'view');
  var studentsById = {};
  ce_live(P.store.all('Students')).forEach(function (s) { studentsById[s.id] = s; });
  var people = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && x.status !== 'removed'; })
    .map(function (x) {
      var s = studentsById[x.student_id] || {};
      return { student_id: x.student_id, name: s.name || '(deleted)', phone: s.phone || '', ee_reg_no: s.ee_reg_no || '', enrol_status: x.status, left_on: x.left_on || '', reason: x.reason || '' };
    }).sort(function (a, c) { return a.name.localeCompare(c.name); });
  return { b: b, people: people };
}

function ce_courseKit(P, courseId) {
  var c = ce_find(P, 'Courses', courseId) || {};
  return ce_json(c.kit_items, []).filter(function (k) { return k && k.name; }).map(function (k) { return { name: String(k.name), qty: Number(k.qty) || 1 }; });
}

function ce_stockBalance(P, centreId) {
  var bal = {};
  ce_live(P.store.all('StockMoves')).forEach(function (m) {
    if (centreId && String(m.centre_id) !== String(centreId)) return;
    var key = centreId ? m.item : m.centre_id + '|' + m.item;
    bal[key] = (bal[key] || 0) + Number(m.qty || 0);
  });
  return bal;
}

/* ---------- Kits ---------- */
function ce_kitBatch(P, user, p) {
  ce_require(P, user, 'inventory', 'view');
  var x = ce_batchPeople(P, user, p.batch_id);
  var issues = {};
  ce_live(P.store.all('KitIssues')).forEach(function (k) { if (String(k.batch_id) === String(x.b.id)) issues[k.student_id] = ce_clean(k); });
  var kit = ce_courseKit(P, x.b.course_id);
  var bal = ce_stockBalance(P, x.b.centre_id);
  return {
    batch: { id: x.b.id, code: x.b.code, centre_id: x.b.centre_id, status: x.b.status },
    kit: kit, stock: kit.map(function (k) { return { name: k.name, qty_per_student: k.qty, balance: bal[k.name] || 0 }; }),
    students: x.people.map(function (s) { var k = issues[s.student_id]; s.kit = k || null; return s; }),
    can_issue: ce_canAny(P, user, 'inventory', ['create', 'edit'])
  };
}

/** p: { batch_id, student_ids[], date, ack_type: 'signature'|'tick', ack_data (signature data URL, one student only), allow_negative } */
function ce_kitIssue(P, user, p) {
  ce_requireAny(P, user, 'inventory', ['create', 'edit']);
  var x = ce_batchPeople(P, user, p.batch_id);
  var b = x.b;
  var ids = (p.student_ids || []).map(String);
  if (!ids.length) throw ce_err('validation', 'Choose at least one student.');
  var date = p.date || ce_localToday(P);
  if (ce_daysBetween(date, ce_localToday(P)) < 0) throw ce_err('validation', 'Kit issue date cannot be in the future.');
  var ack = p.ack_type === 'signature' ? 'signature' : 'tick';
  if (ack === 'signature' && ids.length !== 1) throw ce_err('validation', 'A signature can only be taken for one student at a time.');
  if (ack === 'signature' && String(p.ack_data || '').indexOf('data:image/') !== 0) throw ce_err('validation', 'Signature missing.');
  if (p.ack_data && String(p.ack_data).length > 45000) throw ce_err('validation', 'Signature image too large.');
  var onRoll = {};
  x.people.forEach(function (s) { onRoll[s.student_id] = s; });
  var existing = {};
  ce_live(P.store.all('KitIssues')).forEach(function (k) { if (String(k.batch_id) === String(b.id)) existing[k.student_id] = k; });
  var kit = ce_courseKit(P, b.course_id);
  if (!kit.length) throw ce_err('validation', 'This course has no kit items. Add them on the course first.');
  ids.forEach(function (id) {
    if (!onRoll[id]) throw ce_err('validation', 'Student ' + id + ' is not in this batch.');
    if (existing[id] && existing[id].status === 'issued') throw ce_err('validation', onRoll[id].name + ' has already received the kit.');
  });
  // Stock check (centre stock may be zero if stock is not being tracked; warn, don't block, unless asked).
  var bal = ce_stockBalance(P, b.centre_id);
  var short = kit.filter(function (k) { return (bal[k.name] || 0) - k.qty * ids.length < 0; }).map(function (k) { return k.name + ' (have ' + (bal[k.name] || 0) + ', need ' + k.qty * ids.length + ')'; });
  if (short.length && !p.allow_negative) throw ce_err('stock', 'Not enough stock at this centre: ' + short.join(', ') + '.');
  var stamp = ce_stamp(P, user.email);
  var issues = [], moves = [];
  ids.forEach(function (id) {
    var row = { batch_id: b.id, student_id: id, centre_id: b.centre_id, items: JSON.stringify(kit), status: 'issued', issued_on: date, issued_by: user.email, ack_type: ack, ack_data: ack === 'signature' ? p.ack_data : '', reason: '' };
    if (existing[id]) {
      row.updated_at = stamp.updated_at; row.updated_by = user.email;
      P.store.update('KitIssues', existing[id], row);
      row.id = existing[id].id;
    } else {
      row.id = P.store.nextId('KIT');
      Object.keys(stamp).forEach(function (k) { row[k] = stamp[k]; });
      issues.push(row);
    }
    kit.forEach(function (k) {
      var m = { id: P.store.nextId('STK'), centre_id: b.centre_id, item: k.name, qty: -k.qty, type: 'issued', ref: row.id, date: date, note: b.code + ' ' + id };
      Object.keys(stamp).forEach(function (s) { m[s] = stamp[s]; });
      moves.push(m);
    });
  });
  if (issues.length) P.store.insertMany('KitIssues', issues);
  P.store.insertMany('StockMoves', moves);
  ce_audit(P, user.email, 'kit', 'inventory', b.id, 'Kit issued to ' + ids.length + ' student(s) in ' + b.code + ' (' + ack + ')' + (short.length ? '; stock went negative: ' + short.join(', ') : ''));
  return ce_kitBatch(P, user, { batch_id: b.id });
}

/** p: { batch_id, student_id, reason } — record why a student did not receive the kit. */
function ce_kitNotIssued(P, user, p) {
  ce_requireAny(P, user, 'inventory', ['create', 'edit']);
  var x = ce_batchPeople(P, user, p.batch_id);
  if (!String(p.reason || '').trim()) throw ce_err('validation', 'Give a reason.');
  if (!x.people.some(function (s) { return String(s.student_id) === String(p.student_id); })) throw ce_err('validation', 'Student is not in this batch.');
  var cur = ce_live(P.store.all('KitIssues')).filter(function (k) { return String(k.batch_id) === String(x.b.id) && String(k.student_id) === String(p.student_id); })[0];
  if (cur && cur.status === 'issued') throw ce_err('validation', 'The kit was already issued to this student.');
  var row = { batch_id: x.b.id, student_id: p.student_id, centre_id: x.b.centre_id, items: '', status: 'not_issued', issued_on: '', issued_by: user.email, ack_type: '', ack_data: '', reason: String(p.reason).trim() };
  if (cur) P.store.update('KitIssues', cur, row);
  else { row.id = P.store.nextId('KIT'); var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; }); P.store.insert('KitIssues', row); }
  ce_audit(P, user.email, 'kit', 'inventory', x.b.id, 'Kit not issued to ' + p.student_id + ' in ' + x.b.code + ': ' + row.reason);
  return ce_kitBatch(P, user, { batch_id: x.b.id });
}

/** Stock per centre and item; p: { centre_id? } */
function ce_stockList(P, user, p) {
  ce_require(P, user, 'inventory', 'view');
  var centres = ce_live(P.store.all('Centres')).filter(function (c) { return ce_inScope(P, user, CE_ENTITIES.centres, c); });
  var allowed = centres.map(function (c) { return String(c.id); });
  var bal = ce_stockBalance(P, null);
  var rows = Object.keys(bal).map(function (k) { var i = k.indexOf('|'); return { centre_id: k.slice(0, i), item: k.slice(i + 1), balance: bal[k] }; })
    .filter(function (r) { return allowed.indexOf(String(r.centre_id)) !== -1 && (!p.centre_id || String(r.centre_id) === String(p.centre_id)); });
  var moves = ce_live(P.store.all('StockMoves')).filter(function (m) { return allowed.indexOf(String(m.centre_id)) !== -1 && (!p.centre_id || String(m.centre_id) === String(p.centre_id)); })
    .slice(-300).reverse().map(ce_clean);
  var items = {};
  ce_live(P.store.all('Courses')).forEach(function (c) { ce_courseKit(P, c.id).forEach(function (k) { items[k.name] = true; }); });
  return { balances: rows, moves: moves, known_items: Object.keys(items) };
}

/** p: { centre_id, items: [{ name, qty }], date, type: 'received'|'adjustment', note } */
function ce_stockMove(P, user, p) {
  ce_require(P, user, 'inventory', 'create');
  var c = ce_find(P, 'Centres', p.centre_id);
  if (!c || !ce_inScope(P, user, CE_ENTITIES.centres, c)) throw ce_err('validation', 'Choose one of your centres.');
  var type = p.type === 'adjustment' ? 'adjustment' : 'received';
  var items = (p.items || []).filter(function (i) { return i && String(i.name || '').trim() && Number(i.qty); });
  if (!items.length) throw ce_err('validation', 'Enter at least one item and quantity.');
  if (type === 'received' && items.some(function (i) { return Number(i.qty) < 0; })) throw ce_err('validation', 'Received quantities must be positive. Use an adjustment to reduce stock.');
  if (type === 'adjustment' && !String(p.note || '').trim()) throw ce_err('validation', 'Explain the adjustment (e.g. damaged, counted short).');
  var stamp = ce_stamp(P, user.email);
  var moves = items.map(function (i) {
    var m = { id: P.store.nextId('STK'), centre_id: c.id, item: String(i.name).trim(), qty: Number(i.qty), type: type, ref: '', date: p.date || ce_localToday(P), note: String(p.note || '').trim() };
    Object.keys(stamp).forEach(function (k) { m[k] = stamp[k]; });
    return m;
  });
  P.store.insertMany('StockMoves', moves);
  ce_audit(P, user.email, 'stock', 'inventory', c.id, c.code + ' stock ' + type + ': ' + items.map(function (i) { return i.qty + ' × ' + i.name; }).join(', '));
  return ce_stockList(P, user, { centre_id: c.id });
}

/* ---------- External tests & courses ---------- */
function ce_externalBatch(P, user, p) {
  ce_require(P, user, 'assessments', 'view');
  var x = ce_batchPeople(P, user, p.batch_id);
  var course = ce_find(P, 'Courses', x.b.course_id) || {};
  var defs = ce_json(course.external_assessments, []).map(function (n) { return { kind: 'assessment', name: String(n) }; })
    .concat(ce_json(course.external_courses, []).map(function (n) { return { kind: 'course', name: String(n) }; }));
  var res = {};
  ce_live(P.store.all('ExternalResults')).forEach(function (r) { if (String(r.batch_id) === String(x.b.id)) res[r.student_id + '|' + r.kind + '|' + r.name] = ce_clean(r); });
  return {
    batch: { id: x.b.id, code: x.b.code }, items: defs, statuses: CE_EXT_STATUSES,
    students: x.people.map(function (s) {
      s.results = {};
      defs.forEach(function (d) { s.results[d.kind + '|' + d.name] = res[s.student_id + '|' + d.kind + '|' + d.name] || null; });
      return s;
    }),
    can_edit: ce_canAny(P, user, 'assessments', ['create', 'edit'])
  };
}

function ce_extUpsert(P, user, b, studentId, kind, name, fields, source, stamp) {
  var cur = ce_live(P.store.all('ExternalResults')).filter(function (r) {
    return String(r.batch_id) === String(b.id) && String(r.student_id) === String(studentId) && r.kind === kind && r.name === name;
  })[0];
  var data = {};
  ['status', 'date', 'score', 'result', 'recommendation', 'certificate_ref', 'reason'].forEach(function (k) { if (fields[k] !== undefined) data[k] = String(fields[k]).trim(); });
  if (data.status && CE_EXT_STATUSES[kind].indexOf(data.status) === -1) throw ce_err('validation', 'Status must be one of: ' + CE_EXT_STATUSES[kind].join(', ') + '.');
  if (data.date && isNaN(ce_dateToUTC(data.date))) throw ce_err('validation', 'Date must be YYYY-MM-DD.');
  data.source = source;
  if (cur) {
    var d = ce_diff(cur, data);
    if (!Object.keys(d).length) return null;
    data.updated_at = stamp.updated_at; data.updated_by = stamp.updated_by;
    P.store.update('ExternalResults', cur, data);
    return d;
  }
  var row = { id: P.store.nextId('EXT'), batch_id: b.id, student_id: studentId, kind: kind, name: name, status: '', date: '', score: '', result: '', recommendation: '', certificate_ref: '', reason: '' };
  Object.keys(data).forEach(function (k) { row[k] = data[k]; });
  Object.keys(stamp).forEach(function (k) { row[k] = stamp[k]; });
  P.store.insert('ExternalResults', row);
  return { created: true };
}

function ce_extDef(P, b, kind, name) {
  var course = ce_find(P, 'Courses', b.course_id) || {};
  var list = ce_json(kind === 'course' ? course.external_courses : course.external_assessments, []).map(String);
  if (list.indexOf(String(name)) === -1) throw ce_err('validation', '"' + name + '" is not linked to this course.');
}

/** p: { batch_id, student_id, kind, name, status, date, score, result, recommendation, certificate_ref, reason } */
function ce_externalSave(P, user, p) {
  ce_requireAny(P, user, 'assessments', ['create', 'edit']);
  var x = ce_batchPeople(P, user, p.batch_id);
  if (!x.people.some(function (s) { return String(s.student_id) === String(p.student_id); })) throw ce_err('validation', 'Student is not in this batch.');
  if (!CE_EXT_STATUSES[p.kind]) throw ce_err('validation', 'Unknown kind.');
  ce_extDef(P, x.b, p.kind, p.name);
  var ch = ce_extUpsert(P, user, x.b, p.student_id, p.kind, p.name, p, 'manual', ce_stamp(P, user.email));
  if (ch) ce_audit(P, user.email, 'update', 'external_results', x.b.id, p.name + ' for ' + p.student_id + ' in ' + x.b.code, ch.created ? null : ch);
  return ce_externalBatch(P, user, { batch_id: x.b.id });
}

/**
 * Import results from the external platform's export. Rows are matched to batch students by
 * student_id, Exchange registration no., phone (last 10 digits), then exact name.
 * p: { batch_id, kind, name, rows: [{ student_id|ee_reg_no|phone|name, status, date, score, result, recommendation, certificate_ref }], commit }
 */
function ce_externalImport(P, user, p) {
  ce_requireAny(P, user, 'assessments', ['create', 'edit']);
  var x = ce_batchPeople(P, user, p.batch_id);
  if (!CE_EXT_STATUSES[p.kind]) throw ce_err('validation', 'Unknown kind.');
  ce_extDef(P, x.b, p.kind, p.name);
  var by = { id: {}, reg: {}, phone: {}, name: {} };
  x.people.forEach(function (s) {
    by.id[String(s.student_id).toUpperCase()] = s;
    if (s.ee_reg_no) by.reg[String(s.ee_reg_no).toLowerCase()] = s;
    if (s.phone) by.phone[ce_digits(s.phone).slice(-10)] = s;
    by.name[String(s.name).toLowerCase().replace(/\s+/g, ' ').trim()] = s;
  });
  var rep = { total: (p.rows || []).length, matched: [], unmatched: [], errors: [], duplicates: [] };
  var seen = {};
  var stamp = ce_stamp(P, user.email);
  var defaultStatus = p.kind === 'course' ? 'Enrolled' : 'Taken';
  (p.rows || []).forEach(function (r, i) {
    var line = i + 2;
    var s = (r.student_id && by.id[String(r.student_id).toUpperCase()]) ||
      (r.ee_reg_no && by.reg[String(r.ee_reg_no).toLowerCase().trim()]) ||
      (r.phone && by.phone[ce_digits(r.phone).slice(-10)]) ||
      (r.name && by.name[String(r.name).toLowerCase().replace(/\s+/g, ' ').trim()]);
    if (!s) { rep.unmatched.push({ row: line, label: r.name || r.ee_reg_no || r.phone || r.student_id || '?' }); return; }
    if (seen[s.student_id]) { rep.duplicates.push({ row: line, name: s.name, first_row: seen[s.student_id] }); return; }
    seen[s.student_id] = line;
    var fields = {
      status: r.status || (p.kind === 'course' && /^(y|yes|completed|done|true|1)$/i.test(String(r.completed || '')) ? 'Completed' : defaultStatus),
      date: r.date || '', score: r.score || '', result: r.result || '', recommendation: r.recommendation || '', certificate_ref: r.certificate_ref || ''
    };
    if (CE_EXT_STATUSES[p.kind].indexOf(fields.status) === -1) { rep.errors.push({ row: line, name: s.name, message: 'status "' + fields.status + '" is not one of ' + CE_EXT_STATUSES[p.kind].join(', ') }); return; }
    if (fields.date && isNaN(ce_dateToUTC(fields.date))) { rep.errors.push({ row: line, name: s.name, message: 'date must be YYYY-MM-DD' }); return; }
    rep.matched.push({ row: line, student_id: s.student_id, name: s.name, fields: fields });
  });
  if (p.commit) {
    rep.matched.forEach(function (m) { ce_extUpsert(P, user, x.b, m.student_id, p.kind, p.name, m.fields, 'import', stamp); });
    ce_audit(P, user.email, 'import', 'external_results', x.b.id, 'Imported ' + p.name + ' results for ' + rep.matched.length + ' student(s) in ' + x.b.code + '; ' + rep.unmatched.length + ' unmatched');
  }
  return rep;
}

/* ---------- Placement support & follow-ups ---------- */
function ce_logList(P, tab, batchId) {
  return ce_live(P.store.all(tab)).filter(function (r) { return String(r.batch_id) === String(batchId); })
    .sort(function (a, c) { return String(c.date).localeCompare(String(a.date)); }).map(ce_clean);
}

/** Consecutive absences counted back from the latest marked day, per student. */
function ce_absenceStreaks(P, batchId) {
  var sessions = ce_live(P.store.all('Sessions')).filter(function (s) { return String(s.batch_id) === String(batchId) && s.status === 'Held'; })
    .sort(function (a, b) { return Number(b.day_no) - Number(a.day_no); });
  var att = {};
  ce_live(P.store.all('Attendance')).forEach(function (a) { if (String(a.batch_id) === String(batchId)) att[a.student_id + '|' + a.session_id] = a.status; });
  return function (studentId) {
    var n = 0, last = '';
    for (var i = 0; i < sessions.length; i++) {
      var m = att[studentId + '|' + sessions[i].id];
      if (!m) continue;
      if (m === 'A') { n++; } else { last = sessions[i].date; break; }
    }
    return { streak: n, last_present: last };
  };
}

function ce_peopleLog(P, user, p) {
  ce_require(P, user, 'batches', 'view');
  var x = ce_batchPeople(P, user, p.batch_id);
  var streak = ce_absenceStreaks(P, x.b.id);
  var support = ce_logList(P, 'SupportLog', x.b.id);
  var follow = ce_logList(P, 'FollowUps', x.b.id);
  return {
    batch: { id: x.b.id, code: x.b.code },
    support_types: CE_SUPPORT_TYPES, followup_modes: CE_FOLLOWUP_MODES,
    students: x.people.map(function (s) {
      var st = streak(s.student_id);
      s.absent_streak = st.streak; s.last_present = st.last_present;
      s.support = support.filter(function (r) { return String(r.student_id) === String(s.student_id); });
      s.followups = follow.filter(function (r) { return String(r.student_id) === String(s.student_id); });
      s.needs_followup = s.enrol_status === 'dropped' || st.streak >= 2;
      return s;
    }),
    can_support: ce_canAny(P, user, 'placements', ['create', 'edit']),
    can_followup: ce_canAny(P, user, 'attendance', ['create', 'edit']) || ce_canAny(P, user, 'students', ['create', 'edit'])
  };
}

/** p: { batch_id, student_id, date, type, details, employer, outcome } */
function ce_supportAdd(P, user, p) {
  ce_requireAny(P, user, 'placements', ['create', 'edit']);
  var x = ce_batchPeople(P, user, p.batch_id);
  if (!x.people.some(function (s) { return String(s.student_id) === String(p.student_id); })) throw ce_err('validation', 'Student is not in this batch.');
  if (CE_SUPPORT_TYPES.indexOf(p.type) === -1) throw ce_err('validation', 'Choose a type of support.');
  var row = { id: P.store.nextId('SUP'), batch_id: x.b.id, student_id: p.student_id, date: p.date || ce_localToday(P), type: p.type, details: String(p.details || '').trim(), employer: String(p.employer || '').trim(), outcome: String(p.outcome || '').trim() };
  if (isNaN(ce_dateToUTC(row.date))) throw ce_err('validation', 'Date must be YYYY-MM-DD.');
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('SupportLog', row);
  ce_audit(P, user.email, 'create', 'placement_support', row.id, p.type + ' for ' + p.student_id + ' (' + x.b.code + ')');
  return ce_peopleLog(P, user, { batch_id: x.b.id });
}

/** p: { batch_id, student_id, date, mode, outcome, note } */
function ce_followupAdd(P, user, p) {
  if (!(ce_canAny(P, user, 'attendance', ['create', 'edit']) || ce_canAny(P, user, 'students', ['create', 'edit']))) throw ce_err('forbidden', 'You do not have permission to log follow-ups.');
  var x = ce_batchPeople(P, user, p.batch_id);
  if (!x.people.some(function (s) { return String(s.student_id) === String(p.student_id); })) throw ce_err('validation', 'Student is not in this batch.');
  if (CE_FOLLOWUP_MODES.indexOf(p.mode) === -1) throw ce_err('validation', 'Choose how you followed up.');
  if (!String(p.outcome || '').trim()) throw ce_err('validation', 'Write the outcome (e.g. will return tomorrow, not reachable).');
  var row = { id: P.store.nextId('FUP'), batch_id: x.b.id, student_id: p.student_id, date: p.date || ce_localToday(P), mode: p.mode, outcome: String(p.outcome).trim(), note: String(p.note || '').trim() };
  if (isNaN(ce_dateToUTC(row.date))) throw ce_err('validation', 'Date must be YYYY-MM-DD.');
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('FollowUps', row);
  ce_audit(P, user.email, 'create', 'followups', row.id, p.mode + ' follow-up with ' + p.student_id + ' (' + x.b.code + '): ' + row.outcome);
  return ce_peopleLog(P, user, { batch_id: x.b.id });
}

/* ====================================================================== */
/* 1d: batch Final Report                                                 */
/* ====================================================================== */
var CE_NOTE_FIELDS = ['observations', 'challenges', 'recommendations', 'feedback_summary', 'complaints_summary', 'venue_address', 'ee_officer', 'support_staff'];

function ce_ageOn(dob, date) {
  var a = ce_dateToUTC(dob), b = ce_dateToUTC(date);
  if (isNaN(a) || isNaN(b)) return '';
  var d1 = new Date(a), d2 = new Date(b);
  var age = d2.getUTCFullYear() - d1.getUTCFullYear();
  if (d2.getUTCMonth() < d1.getUTCMonth() || (d2.getUTCMonth() === d1.getUTCMonth() && d2.getUTCDate() < d1.getUTCDate())) age--;
  return age;
}

function ce_reportNotesRow(P, batchId) {
  return ce_live(P.store.all('ReportNotes')).filter(function (r) { return String(r.batch_id) === String(batchId); })[0] || null;
}

/** Everything the Final Report needs, in one object. Also used for the completeness check. */
function ce_reportData(P, user, p) {
  ce_require(P, user, 'reports', 'view');
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var project = ce_find(P, 'Projects', b.project_id) || {};
  var course = ce_find(P, 'Courses', b.course_id) || {};
  var centre = ce_find(P, 'Centres', b.centre_id) || {};
  var settings = ce_settingsMap(P);
  var units = ce_json(course.units, []);
  var trainersById = {};
  ce_live(P.store.all('Trainers')).forEach(function (t) { trainersById[t.id] = t; });
  var tInfo = function (id) { var t = trainersById[id]; return t ? { id: t.id, name: t.name, qualifications: t.qualifications, experience_years: t.experience_years, phone: t.phone } : null; };

  var sessions = ce_live(P.store.all('Sessions')).filter(function (s) { return String(s.batch_id) === String(b.id); })
    .sort(function (a, c) { return Number(a.day_no) - Number(c.day_no); });
  var byBatch = function (tab) { return ce_live(P.store.all(tab)).filter(function (r) { return String(r.batch_id) === String(b.id); }); };
  var att = byBatch('Attendance'), reports = byBatch('DailyReports'), photos = byBatch('Photos'), checkins = byBatch('TrainerCheckins');
  var kits = byBatch('KitIssues'), ext = byBatch('ExternalResults'), support = byBatch('SupportLog'), follow = byBatch('FollowUps');
  var minPhotos = Number(settings.photos_min_per_day || 0);
  var minPct = Number(course.min_attendance_pct || settings.attendance_min_pct || 0);

  var studentsById = {};
  ce_live(P.store.all('Students')).forEach(function (s) { studentsById[s.id] = s; });
  var enrol = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && x.status !== 'removed'; });
  var held = sessions.filter(function (s) { return s.status === 'Held'; });
  // A student can only have "completed" once every training day is held or cancelled.
  var trainingOver = sessions.length > 0 && sessions.every(function (s) { return s.status === 'Held' || s.status === 'Cancelled'; });
  var extDefs = ce_json(course.external_assessments, []).map(function (n) { return { kind: 'assessment', name: String(n) }; })
    .concat(ce_json(course.external_courses, []).map(function (n) { return { kind: 'course', name: String(n) }; }));

  var finals = ce_finalResults(P, b.id).results;
  var certsBy = {};
  ce_live(P.store.all('Certificates')).forEach(function (c) { if (String(c.batch_id) === String(b.id) && c.status !== 'Revoked') certsBy[c.student_id] = c; });
  var students = enrol.map(function (x) {
    var s = studentsById[x.student_id] || {};
    var marks = sessions.map(function (se) { var a = att.filter(function (r) { return String(r.session_id) === String(se.id) && String(r.student_id) === String(x.student_id); })[0]; return a ? a.status : ''; });
    var eligible = held.filter(function (se) { return !(x.status === 'dropped' && x.left_on && ce_dateToUTC(se.date) > ce_dateToUTC(x.left_on)); }).length;
    var present = marks.filter(function (m) { return m === 'P' || m === 'L'; }).length;
    var pct = eligible ? Math.round(present * 100 / eligible) : null;
    var kit = kits.filter(function (k) { return String(k.student_id) === String(x.student_id); })[0];
    var results = {};
    extDefs.forEach(function (d) {
      var r = ext.filter(function (e) { return String(e.student_id) === String(x.student_id) && e.kind === d.kind && e.name === d.name; })[0];
      results[d.kind + '|' + d.name] = r ? ce_clean(r) : null;
    });
    var onTrack = x.status !== 'dropped' && pct !== null && pct >= minPct;
    var completed = trainingOver && onTrack;
    return {
      student_id: x.student_id, name: s.name || '(deleted)', gender: s.gender || '', dob: s.dob || '', age: ce_ageOn(s.dob, b.start_date),
      phone: s.phone || '', ee_reg_no: s.ee_reg_no || '', id_type: s.id_type || '', id_masked: s.id_number_masked || '',
      qualification: s.qualification || '', district: s.district || '', category: s.category || '', disability: s.disability || '',
      enrol_status: x.status, enrolled_on: x.enrolled_on, left_on: x.left_on || '', dropout_reason: x.reason || '',
      marks: marks, present: present, days: eligible, pct: pct, completed: completed, on_track: onTrack,
      kit: kit ? { status: kit.status, issued_on: kit.issued_on, ack_type: kit.ack_type, ack_data: kit.ack_data, reason: kit.reason } : null,
      results: results,
      assessment: finals[x.student_id] ? { result: finals[x.student_id].result, pct: finals[x.student_id].pct, grade: finals[x.student_id].grade, name: finals[x.student_id].name } : null,
      certificate: certsBy[x.student_id] ? { cert_no: certsBy[x.student_id].cert_no, issued_on: certsBy[x.student_id].issued_on } : null,
      support: support.filter(function (r) { return String(r.student_id) === String(x.student_id); }).map(ce_clean),
      followups: follow.filter(function (r) { return String(r.student_id) === String(x.student_id); }).map(ce_clean)
    };
  }).sort(function (a, c) { return a.name.localeCompare(c.name); });

  var days = sessions.map(function (se) {
    var rep = reports.filter(function (r) { return String(r.session_id) === String(se.id); })[0];
    var ck = checkins.filter(function (r) { return String(r.session_id) === String(se.id); })[0];
    var col = att.filter(function (r) { return String(r.session_id) === String(se.id); });
    var ph = photos.filter(function (r) { return String(r.session_id) === String(se.id); })
      .map(function (r) { return { id: r.id, thumb: r.thumb, taken_at: r.taken_at, lat: r.lat, lng: r.lng, distance_m: r.distance_m, file_id: r.file_id }; });
    return {
      session_id: se.id, day_no: se.day_no, date: se.date, status: se.status, start_time: se.start_time, end_time: se.end_time, notes: se.notes,
      trainer: tInfo(se.trainer_id), planned_units: ce_ids(se.planned_units), covered_units: rep ? ce_ids(rep.units_covered) : [],
      report: rep ? { summary: rep.summary, issues: rep.issues, materials: rep.materials, submitted_at: rep.submitted_at } : null,
      checkin: ck ? { in_at: ck.check_in_at, in_m: ck.check_in_distance_m, out_at: ck.check_out_at, out_m: ck.check_out_distance_m } : null,
      marked: col.length, present: col.filter(function (r) { return r.status !== 'A'; }).length, photos: ph
    };
  });

  var covered = {};
  days.forEach(function (d) { d.covered_units.forEach(function (u) { covered[u] = covered[u] || []; covered[u].push(d.date); }); });
  var notesRow = ce_reportNotesRow(P, b.id);
  var notes = {};
  CE_NOTE_FIELDS.forEach(function (k) { notes[k] = notesRow ? (notesRow[k] || '') : ''; });

  var data = {
    generated_at: P.now(), version: CE_VERSION,
    org: {
      name: settings.org_name, tagline: settings.org_tagline, address: settings.org_address, phone: settings.org_phone, email: settings.org_email,
      website: settings.org_website, pan: settings.org_pan, gstin: settings.org_gstin, signatory_name: settings.signatory_name, signatory_designation: settings.signatory_designation
    },
    project: { code: project.code, name: project.name, ref_no: project.ref_no, ref_date: project.ref_date, funder: project.funder, funder_address: project.funder_address, description: project.description, batch_size: project.batch_size },
    course: { code: course.code, name: course.name, description: course.description, duration_days: course.duration_days, hours_per_day: course.hours_per_day, units: units, kit: ce_courseKit(P, course.id), certificate_issuer: course.certificate_issuer, certificate_body: course.certificate_body, min_attendance_pct: minPct, external: extDefs },
    centre: { code: centre.code, name: centre.name, district: centre.district, address: centre.address, contact_person: centre.contact_person, contact_phone: centre.contact_phone, lat: centre.lat, lng: centre.lng },
    batch: { id: b.id, code: b.code, status: b.status, venue: b.venue, start_date: b.start_date, end_date: b.end_date, start_time: b.start_time, end_time: b.end_time, capacity: b.capacity, working_days: b.working_days },
    trainers: [tInfo(b.lead_trainer_id)].concat(ce_ids(b.assistant_trainer_ids).map(tInfo)).filter(Boolean),
    students: students, days: days,
    units_coverage: units.map(function (u) { var k = String(u.seq); return { seq: u.seq, title: u.title, hours: u.hours, dates: covered[k] || [] }; }),
    min_photos: minPhotos, notes: notes,
    reports: ce_live(P.store.all('Reports')).filter(function (r) { return String(r.batch_id) === String(b.id); })
      .sort(function (a, c) { return Number(c.version) - Number(a.version); }).map(ce_clean)
  };
  // Complaints linked to this batch (sensitive ones are summarised without details).
  data.complaints = ce_live(P.store.all('Complaints')).filter(function (c) { return String(c.batch_id) === String(b.id); }).map(function (c) {
    var sens = ce_true(c.is_sensitive);
    return { ticket_no: c.ticket_no, date: String(c.created_at).slice(0, 10), category: sens ? 'Sensitive (details withheld)' : c.category, status: c.status, resolution: sens ? (c.resolution ? 'Resolved as per policy' : '') : c.resolution, resolved_at: c.resolved_at };
  });
  // Bills that include this batch (for the report's billing reference).
  var activeBills = {};
  ce_live(P.store.all('Bills')).forEach(function (x) { if (CE_ACTIVE_BILL.indexOf(x.status) !== -1) activeBills[x.id] = x; });
  data.billing = ce_live(P.store.all('BillLines')).filter(function (l) { return String(l.batch_id) === String(b.id) && activeBills[l.bill_id]; })
    .map(function (l) { var x = activeBills[l.bill_id]; return { bill_no: x.bill_no, bill_date: x.bill_date, description: l.description, amount: l.amount, submitted_on: x.submitted_on }; });
  data.feedback = ce_fbForReport(P, b.id);
  data.placements = ce_plcForReport(P, b.id);
  data.summary = ce_reportSummary(data);
  data.checks = ce_reportChecks(data);
  data.can_file = ce_can(P, user, 'reports', 'export');
  data.can_edit_notes = ce_can(P, user, 'reports', 'export') || ce_canAny(P, user, 'batches', ['edit']);
  return data;
}

function ce_reportSummary(d) {
  var active = d.students.filter(function (s) { return s.enrol_status !== 'dropped'; });
  var held = d.days.filter(function (x) { return x.status === 'Held'; });
  var pcts = d.students.filter(function (s) { return s.pct !== null; }).map(function (s) { return s.pct; });
  var countExt = function (kind, name, statuses) { return d.students.filter(function (s) { var r = s.results[kind + '|' + name]; return r && statuses.indexOf(r.status) !== -1; }).length; };
  return {
    target: Number(d.batch.capacity || d.project.batch_size || 0), enrolled: d.students.length, completed: d.students.filter(function (s) { return s.completed; }).length,
    on_track: d.students.filter(function (s) { return s.on_track; }).length,
    training_over: d.days.length > 0 && d.days.every(function (x) { return x.status === 'Held' || x.status === 'Cancelled'; }),
    dropped: d.students.length - active.length, below_min: active.filter(function (s) { return s.pct !== null && s.pct < d.course.min_attendance_pct; }).length,
    days_planned: Number(d.course.duration_days || d.days.length), days_held: held.length, days_cancelled: d.days.filter(function (x) { return x.status === 'Cancelled'; }).length,
    units_planned: d.units_coverage.length, units_covered: d.units_coverage.filter(function (u) { return u.dates.length; }).length,
    hours: held.length * Number(d.course.hours_per_day || 0),
    avg_attendance: pcts.length ? Math.round(pcts.reduce(function (a, c) { return a + c; }, 0) / pcts.length) : null,
    kits_issued: d.students.filter(function (s) { return s.kit && s.kit.status === 'issued'; }).length,
    photos: d.days.reduce(function (a, x) { return a + x.photos.length; }, 0),
    support_sessions: d.students.reduce(function (a, s) { return a + s.support.length; }, 0),
    placed: d.students.filter(function (s) { return s.support.some(function (r) { return r.type === 'Placed' || r.type === 'Self-employed'; }) || (d.placements || []).some(function (x) { return x.name === s.name; }); }).length,
    external: d.course.external.map(function (x) {
      return { kind: x.kind, name: x.name, done: countExt(x.kind, x.name, x.kind === 'course' ? ['Enrolled', 'Completed'] : ['Taken']), completed: x.kind === 'course' ? countExt(x.kind, x.name, ['Completed']) : null };
    }),
    gender: d.students.reduce(function (a, s) { var g = s.gender || 'Not recorded'; a[g] = (a[g] || 0) + 1; return a; }, {})
  };
}

/** Completeness check. level: 'required' blocks filing a final report; 'recommended' only warns. */
function ce_reportChecks(d) {
  var out = [];
  var add = function (key, level, label, problems, tab) { out.push({ key: key, level: level, label: label, ok: !problems.length, problems: problems.slice(0, 50), count: problems.length, tab: tab }); };
  var held = d.days.filter(function (x) { return x.status === 'Held'; });
  var label = function (x) { return 'Day ' + x.day_no + ' (' + x.date + ')'; };
  add('days', 'required', 'Every training day is held or cancelled with a note',
    d.days.length ? d.days.filter(function (x) { return x.status !== 'Held' && !(x.status === 'Cancelled' && x.notes); }).map(function (x) { return label(x) + ': ' + (x.status || 'Scheduled') + (x.status === 'Cancelled' ? ' without a note' : ''); }) : ['No schedule generated'], 'schedule');
  add('attendance', 'required', 'Attendance marked for every student on every day held',
    held.filter(function (x) {
      // Same roster rule as the day screen: everyone except students who left before that day.
      var roster = d.students.filter(function (s) { return !(s.enrol_status === 'dropped' && s.left_on && s.left_on < x.date); }).length;
      return x.marked < roster;
    }).map(function (x) { return label(x) + ': ' + x.marked + ' marked'; }), 'register');
  add('reports', 'required', 'Daily report submitted for every day held',
    held.filter(function (x) { return !(x.report && x.report.submitted_at); }).map(label), 'schedule');
  add('photos', 'required', 'At least ' + d.min_photos + ' class photo(s) for every day held',
    held.filter(function (x) { return x.photos.length < d.min_photos; }).map(function (x) { return label(x) + ': ' + x.photos.length + ' photo(s)'; }), 'schedule');
  add('units', 'required', 'All ' + d.units_coverage.length + ' units marked as covered',
    d.units_coverage.filter(function (u) { return !u.dates.length; }).map(function (u) { return u.seq + '. ' + u.title; }), 'schedule');
  add('student_details', 'required', 'Every student has a phone and Employment Exchange registration no.',
    d.students.filter(function (s) { return !s.phone || !s.ee_reg_no; }).map(function (s) { return s.name + (s.ee_reg_no ? '' : ': no registration no.') + (s.phone ? '' : ': no phone'); }), 'students');
  add('dropouts', 'required', 'Every drop-out has a reason',
    d.students.filter(function (s) { return s.enrol_status === 'dropped' && !s.dropout_reason; }).map(function (s) { return s.name; }), 'students');
  if (d.course.kit.length) {
    add('kits', 'required', 'Kit issued (or reason recorded) for every student',
      d.students.filter(function (s) { return !s.kit || (s.kit.status !== 'issued' && !s.kit.reason); }).map(function (s) { return s.name; }), 'kits');
  }
  d.course.external.forEach(function (x) {
    add('ext_' + x.name, 'required', x.name + ': status recorded for every student',
      d.students.filter(function (s) { var r = s.results[x.kind + '|' + x.name]; return !r || !r.status || (/^Not /.test(r.status) && !r.reason && s.enrol_status !== 'dropped'); })
        .map(function (s) { var r = s.results[x.kind + '|' + x.name]; return s.name + (r && r.status ? ': ' + r.status + ' without a reason' : ''); }), 'results');
  });
  add('id', 'recommended', 'ID number recorded for every student',
    d.students.filter(function (s) { return !s.id_masked; }).map(function (s) { return s.name; }), 'students');
  add('checkins', 'recommended', 'Trainer checked in on every day held',
    held.filter(function (x) { return !(x.checkin && x.checkin.in_at); }).map(label), 'schedule');
  add('followups', 'recommended', 'At least one follow-up logged for each drop-out',
    d.students.filter(function (s) { return s.enrol_status === 'dropped' && !s.followups.length; }).map(function (s) { return s.name; }), 'people');
  add('notes', 'required', 'Report notes: observations written',
    String(d.notes.observations || '').trim() ? [] : ['Write the outcomes & observations in the report notes'], 'report');
  return out;
}

/** p: { batch_id, observations, challenges, recommendations, feedback_summary, complaints_summary, venue_address, ee_officer, support_staff } */
function ce_reportNotesSave(P, user, p) {
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  if (!(ce_can(P, user, 'reports', 'export') || ce_can(P, user, 'batches', 'edit'))) throw ce_err('forbidden', 'You cannot edit report notes.');
  var data = {};
  CE_NOTE_FIELDS.forEach(function (k) { if (p[k] !== undefined) data[k] = String(p[k]).trim().slice(0, 20000); });
  var cur = ce_reportNotesRow(P, b.id);
  if (cur) {
    var d = ce_diff(cur, data);
    if (Object.keys(d).length) {
      data.updated_at = P.now(); data.updated_by = user.email;
      P.store.update('ReportNotes', cur, data);
      ce_audit(P, user.email, 'update', 'reports', b.id, b.code + ' report notes', d);
    }
  } else {
    var row = { id: P.store.nextId('RPN'), batch_id: b.id };
    CE_NOTE_FIELDS.forEach(function (k) { row[k] = data[k] || ''; });
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    P.store.insert('ReportNotes', row);
    ce_audit(P, user.email, 'create', 'reports', b.id, b.code + ' report notes');
  }
  return ce_reportData(P, user, { batch_id: b.id });
}

/**
 * File the final report: re-checks completeness on the server, stores the PDF in the batch's Drive folder
 * and records a numbered version. p: { batch_id, html, override_reason }
 * A Super Admin may file with missing required items by giving a reason; it is printed in the report.
 */
function ce_reportFile(P, user, p) {
  ce_require(P, user, 'reports', 'export');
  var d = ce_reportData(P, user, { batch_id: p.batch_id });
  var failing = d.checks.filter(function (c) { return c.level === 'required' && !c.ok; });
  var exceptions = '';
  if (failing.length) {
    if (user.role !== 'super_admin' || !String(p.override_reason || '').trim()) {
      throw ce_err('incomplete', 'The report is not complete yet: ' + failing.map(function (c) { return c.label; }).join('; ') + '.');
    }
    exceptions = 'Filed with exceptions by ' + user.email + ': ' + String(p.override_reason).trim() + ' | Missing: ' + failing.map(function (c) { return c.label; }).join('; ');
  }
  var html = String(p.html || '');
  if (html.length < 500) throw ce_err('validation', 'Report content missing.');
  if (html.length > 30000000) throw ce_err('validation', 'Report is too large.');
  var b = ce_find(P, 'Batches', d.batch.id);
  var version = d.reports.length ? Number(d.reports[0].version) + 1 : 1;
  var reportNo = 'FR-' + b.code + '-v' + version;
  var name = reportNo + '.pdf';
  var fileId = P.drive.saveHtmlAsPdf(['Centres', d.centre.code || 'NA', 'Batches', b.code, 'Reports'], name, html);
  var row = {
    id: P.store.nextId('RPT'), batch_id: b.id, report_no: reportNo, version: version, status: 'final', generated_at: P.now(), generated_by: user.email,
    file_id: fileId || '', exceptions: exceptions, submitted_on: '', submitted_to: '', notes: ''
  };
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('Reports', row);
  ce_audit(P, user.email, 'file', 'reports', row.id, 'Final report ' + reportNo + ' filed' + (exceptions ? ' WITH EXCEPTIONS' : ''));
  return { report: ce_clean(row), data: ce_reportData(P, user, { batch_id: b.id }) };
}

/** p: { report_id, submitted_on, submitted_to } — record when the report was handed to the funder. */
function ce_reportSubmitted(P, user, p) {
  ce_require(P, user, 'reports', 'export');
  var r = ce_find(P, 'Reports', p.report_id);
  if (!r) throw ce_err('not_found', 'Report not found.');
  ce_batchFor(P, user, r.batch_id, 'view');
  if (isNaN(ce_dateToUTC(p.submitted_on))) throw ce_err('validation', 'Enter the submission date.');
  P.store.update('Reports', r, { submitted_on: p.submitted_on, submitted_to: String(p.submitted_to || '').trim(), updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'update', 'reports', r.id, r.report_no + ' submitted on ' + p.submitted_on);
  return ce_reportData(P, user, { batch_id: r.batch_id });
}

function ce_reportDownload(P, user, p) {
  ce_require(P, user, 'reports', 'view');
  var r = ce_find(P, 'Reports', p.report_id);
  if (!r) throw ce_err('not_found', 'Report not found.');
  ce_batchFor(P, user, r.batch_id, 'view');
  if (user.role === 'viewer' && !ce_true(user.can_download_reports)) throw ce_err('forbidden', 'Your account cannot download reports.');
  if (!r.file_id) throw ce_err('not_found', 'No PDF stored for this report (demo mode).');
  return { name: r.report_no + '.pdf', mime: 'application/pdf', data: P.drive.readFile(r.file_id) };
}

/* ====================================================================== */
/* 1e: Project finance — flexible billing, payments, reconciliation       */
/* ====================================================================== */
// Money is handled in whole paise (integers) and returned in rupees with 2 decimals.
function ce_paise(v) { var n = Number(String(v === undefined || v === null ? '' : v).replace(/[,₹\s]/g, '')); return isFinite(n) ? Math.round(n * 100) : 0; }
function ce_rupees(p) { return Math.round(p) / 100; }
var CE_BILL_TYPES = ['advance', 'batch', 'milestone', 'partial', 'final', 'other'];
var CE_ACTIVE_BILL = ['submitted', 'part_paid', 'paid'];
var CE_ADJ_TYPES = ['credit_note', 'write_off', 'correction'];
var CE_PAY_MODES = ['Bank transfer (NEFT/RTGS)', 'Cheque', 'UPI', 'Cash', 'Other'];

function ce_fy(date) { // Indian financial year label, e.g. 2026-27
  var m = String(date || '').match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  var y = Number(m[1]), start = Number(m[2]) >= 4 ? y : y - 1;
  return start + '-' + String(start + 1).slice(2);
}

function ce_finProject(P, user, projectId, op) {
  ce_require(P, user, 'finance', op || 'view');
  var p = ce_find(P, 'Projects', projectId);
  if (!p || !ce_inScope(P, user, CE_ENTITIES.projects, p)) throw ce_err('not_found', 'Project not found.');
  return p;
}
function ce_finEdit(P, user, projectId) {
  if (!ce_canAny(P, user, 'finance', ['create', 'edit'])) throw ce_err('forbidden', 'You do not have permission to change project finance.');
  return ce_finProject(P, user, projectId, 'view');
}

/** Full financial picture of a project, recomputed from the raw records every time. */
function ce_finState(P, project) {
  var pid = String(project.id);
  var mine = function (tab) { return ce_live(P.store.all(tab)).filter(function (r) { return String(r.project_id) === pid; }); };
  var bills = mine('Bills'), payments = mine('Payments'), adjustments = mine('FinAdjustments');
  var billIds = bills.map(function (b) { return String(b.id); });
  var lines = ce_live(P.store.all('BillLines')).filter(function (l) { return billIds.indexOf(String(l.bill_id)) !== -1; });
  var payIds = payments.map(function (x) { return String(x.id); });
  var allocs = ce_live(P.store.all('Allocations')).filter(function (a) { return payIds.indexOf(String(a.payment_id)) !== -1; });
  var rules = mine('BillingRules');
  var rule = rules.filter(function (r) { return ce_true(r.active); })[0] || null;

  var billView = bills.map(function (b) {
    var allocated = allocs.filter(function (a) { return String(a.bill_id) === String(b.id); }).reduce(function (s, a) { return s + ce_paise(a.amount); }, 0);
    var credits = adjustments.filter(function (a) { return String(a.bill_id) === String(b.id) && (a.type === 'credit_note' || a.type === 'write_off'); }).reduce(function (s, a) { return s + ce_paise(a.amount); }, 0);
    var net = ce_paise(b.net);
    var balance = net - allocated - credits;
    var status = b.status;
    if (CE_ACTIVE_BILL.indexOf(status) !== -1) status = balance <= 0 ? 'paid' : allocated > 0 ? 'part_paid' : 'submitted';
    var bl = lines.filter(function (l) { return String(l.bill_id) === String(b.id); }).map(ce_clean);
    return { bill: ce_clean(b), status: status, lines: bl, allocated: allocated, credits: credits, balance: balance, net: net };
  });
  var active = billView.filter(function (x) { return CE_ACTIVE_BILL.indexOf(x.status) !== -1; });
  var sum = function (arr, f) { return arr.reduce(function (s, x) { return s + f(x); }, 0); };
  var adjOf = function (type) { return sum(adjustments.filter(function (a) { return a.type === type; }), function (a) { return ce_paise(a.amount); }); };

  var sanctioned = ce_paise(project.sanctioned_amount);
  var billed = sum(active, function (x) { return x.net; }) - adjOf('credit_note') + adjOf('correction');
  var gross = sum(payments, function (x) { return ce_paise(x.gross); });
  var deductions = sum(payments, function (x) { return ce_paise(x.tds) + ce_paise(x.gst_withheld) + ce_paise(x.other_deductions); });
  var allocated = sum(allocs, function (a) { return ce_paise(a.amount); });
  var writeOffs = adjOf('write_off');
  var outstanding = billed - allocated - writeOffs;

  // Per batch: what the current rule expects, what has been billed and received (received split by line share).
  var rptByBatch = {};
  ce_live(P.store.all('Reports')).forEach(function (r) { if (r.status === 'final') rptByBatch[r.batch_id] = r; });
  var batches = ce_live(P.store.all('Batches')).filter(function (b) { return String(b.project_id) === pid && b.status !== 'Cancelled'; })
    .sort(function (a, c) { return String(a.code).localeCompare(String(c.code)); }).map(function (b) {
      var billedB = 0, receivedB = 0, billNos = [];
      active.forEach(function (x) {
        var gp = ce_paise(x.bill.gross) || 1;
        x.lines.forEach(function (l) {
          if (String(l.batch_id) !== String(b.id)) return;
          var amt = ce_paise(l.amount);
          billedB += amt;
          receivedB += Math.round(x.allocated * amt / gp);
          if (billNos.indexOf(x.bill.bill_no) === -1) billNos.push(x.bill.bill_no);
        });
      });
      var drafts = billView.filter(function (x) { return x.status === 'draft' && x.lines.some(function (l) { return String(l.batch_id) === String(b.id); }); }).length;
      var expected = rule && rule.unit === 'batch' ? ce_paise(rule.amount) : 0;
      var report = rptByBatch[b.id] || null;
      // Received is split across lines in proportion, so allow 1 paisa of rounding.
      var status = billedB > 0 ? (receivedB >= billedB - 1 ? 'Paid' : receivedB > 0 ? 'Part-paid' : 'Billed')
        : report ? (drafts ? 'Bill drafted' : 'Ready to bill') : ['Completed', 'Closed'].indexOf(b.status) !== -1 ? 'Report pending' : 'In training';
      return {
        batch_id: b.id, code: b.code, centre_id: b.centre_id, batch_status: b.status, report_no: report ? report.report_no : '',
        expected: expected, billed: billedB, received: receivedB, bills: billNos, status: status
      };
    });

  var today = ce_localToday(P);
  var warnings = [];
  if (sanctioned && billed > sanctioned) warnings.push({ level: 'error', text: 'Total billed (₹' + ce_rupees(billed) + ') is more than the sanctioned amount (₹' + ce_rupees(sanctioned) + ').' });
  if (!sanctioned) warnings.push({ level: 'warn', text: 'No sanctioned amount set for this project yet.' });
  batches.forEach(function (x) {
    if (x.expected && x.billed > x.expected) warnings.push({ level: 'error', text: x.code + ' is billed ₹' + ce_rupees(x.billed) + ', more than its ₹' + ce_rupees(x.expected) + ' share.' });
    if (x.status === 'Ready to bill' && rule && rule.trigger === 'final_report') warnings.push({ level: 'warn', text: x.code + ': Final Report filed (' + x.report_no + ') but not billed yet.' });
  });
  active.forEach(function (x) {
    var since = x.bill.submitted_on ? ce_daysBetween(x.bill.submitted_on, today) : 0;
    if (x.balance > 0 && since > 45) warnings.push({ level: 'warn', text: x.bill.bill_no + ' submitted ' + since + ' days ago; ₹' + ce_rupees(x.balance) + ' still due. Follow up.' });
  });
  if (gross - allocated > 0) warnings.push({ level: 'warn', text: '₹' + ce_rupees(gross - allocated) + ' received but not yet matched to a bill.' });
  if (['Completed', 'Closed'].indexOf(project.status) !== -1) {
    if (sanctioned !== billed) warnings.push({ level: 'error', text: 'Project closed but billed (₹' + ce_rupees(billed) + ') ≠ sanctioned (₹' + ce_rupees(sanctioned) + '). Difference ₹' + ce_rupees(sanctioned - billed) + '.' });
    if (outstanding !== 0) warnings.push({ level: 'error', text: 'Project closed but ₹' + ce_rupees(outstanding) + ' is still outstanding.' });
  }

  // Ledger, oldest first, with a running balance owed by the funder.
  var events = [];
  active.forEach(function (x) { events.push({ date: x.bill.submitted_on || x.bill.bill_date, kind: 'bill', ref: x.bill.bill_no, text: 'Bill ' + x.bill.bill_no + ' (' + x.bill.type + ')', amount: x.net }); });
  payments.forEach(function (x) { events.push({ date: x.received_on, kind: 'payment', ref: x.reference, text: 'Payment received · ' + (x.mode || '') + (x.reference ? ' · ' + x.reference : ''), amount: -ce_paise(x.gross), deductions: ce_paise(x.tds) + ce_paise(x.gst_withheld) + ce_paise(x.other_deductions) }); });
  adjustments.forEach(function (a) { events.push({ date: a.date, kind: a.type, ref: a.id, text: a.type.replace('_', ' ') + ': ' + a.reason, amount: a.type === 'correction' ? ce_paise(a.amount) : -ce_paise(a.amount) }); });
  events.sort(function (a, c) { return String(a.date).localeCompare(String(c.date)) || (a.kind === 'bill' ? -1 : 1); });
  var run = 0;
  events.forEach(function (e) { run += e.amount; e.balance = run; });

  var R = function (pz) { return ce_rupees(pz); };
  return {
    totals: {
      sanctioned: R(sanctioned), billed: R(billed), received_gross: R(gross), deductions: R(deductions), received_net: R(gross - deductions),
      allocated: R(allocated), unallocated: R(gross - allocated), outstanding: R(outstanding), unbilled: R(sanctioned - billed), written_off: R(writeOffs)
    },
    bills: billView.map(function (x) { return { bill: x.bill, status: x.status, lines: x.lines, allocated: R(x.allocated), credits: R(x.credits), balance: R(x.balance) }; })
      .sort(function (a, c) { return String(c.bill.bill_date).localeCompare(String(a.bill.bill_date)) || String(c.bill.bill_no).localeCompare(String(a.bill.bill_no)); }),
    payments: payments.map(function (x) {
      var al = allocs.filter(function (a) { return String(a.payment_id) === String(x.id); });
      var c = ce_clean(x); c.allocations = al.map(ce_clean); c.unallocated = R(ce_paise(x.gross) - sum(al, function (a) { return ce_paise(a.amount); }));
      return c;
    }).sort(function (a, c) { return String(c.received_on).localeCompare(String(a.received_on)); }),
    adjustments: adjustments.map(ce_clean),
    batches: batches.map(function (x) { x.expected = R(x.expected); x.billed = R(x.billed); x.received = R(x.received); return x; }),
    ledger: events.map(function (e) { e.amount = R(e.amount); e.balance = R(e.balance); if (e.deductions !== undefined) e.deductions = R(e.deductions); return e; }),
    warnings: warnings,
    rule: rule ? ce_clean(rule) : null,
    rules: rules.map(ce_clean),
    budget: mine('BudgetLines').sort(function (a, c) { return Number(a.sort_order) - Number(c.sort_order); }).map(ce_clean),
    sanctions: mine('Sanctions').sort(function (a, c) { return Number(c.version) - Number(a.version); }).map(ce_clean)
  };
}

function ce_finOverview(P, user, p) {
  var project = ce_finProject(P, user, p.project_id, 'view');
  var st = ce_finState(P, project);
  st.project = { id: project.id, code: project.code, name: project.name, status: project.status, funder: project.funder, funder_address: project.funder_address, ref_no: project.ref_no, sanctioned_amount: project.sanctioned_amount };
  st.can_edit = ce_canAny(P, user, 'finance', ['create', 'edit']);
  st.bill_types = CE_BILL_TYPES; st.pay_modes = CE_PAY_MODES; st.adj_types = CE_ADJ_TYPES;
  var s = ce_settingsMap(P);
  st.org = { name: s.org_name, tagline: s.org_tagline, address: s.org_address, phone: s.org_phone, email: s.org_email, pan: s.org_pan, gstin: s.org_gstin, signatory_name: s.signatory_name, signatory_designation: s.signatory_designation, bank_details: s.bank_details };
  return st;
}

/** p: { project_id, amount, sanction_ref, sanction_date, reason } — every change keeps a version. */
function ce_finSanction(P, user, p) {
  var project = ce_finEdit(P, user, p.project_id);
  var amt = ce_paise(p.amount);
  if (amt <= 0) throw ce_err('validation', 'Enter the sanctioned amount.');
  var prev = ce_live(P.store.all('Sanctions')).filter(function (r) { return String(r.project_id) === String(project.id); });
  if ((prev.length || project.sanctioned_amount) && !String(p.reason || '').trim()) throw ce_err('validation', 'Give a reason for changing the sanctioned amount.');
  var row = { id: P.store.nextId('SAN'), project_id: project.id, version: prev.length + 1, amount: ce_rupees(amt), sanction_ref: String(p.sanction_ref || '').trim(), sanction_date: p.sanction_date || '', reason: String(p.reason || 'Initial sanction').trim() };
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('Sanctions', row);
  var before = project.sanctioned_amount;
  P.store.update('Projects', project, { sanctioned_amount: ce_rupees(amt), updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'sanction', 'finance', project.id, project.code + ' sanctioned amount v' + row.version + ': ₹' + ce_rupees(amt), { sanctioned_amount: [String(before || ''), String(ce_rupees(amt))] });
  return ce_finOverview(P, user, { project_id: project.id });
}

/** p: { project_id, lines: [{ id?, name, basis, rate, qty }] } — replaces the budget lines. */
function ce_finBudget(P, user, p) {
  var project = ce_finEdit(P, user, p.project_id);
  var existing = ce_live(P.store.all('BudgetLines')).filter(function (r) { return String(r.project_id) === String(project.id); });
  var keep = [];
  var st = ce_stamp(P, user.email);
  (p.lines || []).forEach(function (l, i) {
    if (!String(l.name || '').trim()) return;
    var amount = ce_rupees(Math.round(ce_paise(l.rate) * (Number(l.qty) || 0)));
    var data = { name: String(l.name).trim(), basis: l.basis || 'lump_sum', rate: ce_rupees(ce_paise(l.rate)), qty: Number(l.qty) || 0, amount: amount, sort_order: (i + 1) * 10 };
    var cur = l.id && existing.filter(function (e) { return String(e.id) === String(l.id); })[0];
    if (cur) { keep.push(String(cur.id)); P.store.update('BudgetLines', cur, Object.assign(data, { updated_at: st.updated_at, updated_by: user.email })); }
    else { var row = Object.assign({ id: P.store.nextId('BGL'), project_id: project.id }, data, st); P.store.insert('BudgetLines', row); keep.push(row.id); }
  });
  existing.forEach(function (e) { if (keep.indexOf(String(e.id)) === -1) P.store.update('BudgetLines', e, { is_deleted: true, updated_at: st.updated_at, updated_by: user.email }); });
  ce_audit(P, user.email, 'update', 'finance', project.id, project.code + ' budget lines updated (' + keep.length + ')');
  return ce_finOverview(P, user, { project_id: project.id });
}

/** p: { project_id, name, unit: 'batch'|'custom', amount, trigger: 'final_report'|'none', note } — a suggestion only. */
function ce_finRule(P, user, p) {
  var project = ce_finEdit(P, user, p.project_id);
  if (!String(p.name || '').trim()) throw ce_err('validation', 'Describe the billing rule.');
  if (p.unit === 'batch' && ce_paise(p.amount) <= 0) throw ce_err('validation', 'Enter the amount per batch.');
  var now = P.now();
  ce_live(P.store.all('BillingRules')).forEach(function (r) {
    if (String(r.project_id) === String(project.id) && ce_true(r.active)) P.store.update('BillingRules', r, { active: false, updated_at: now, updated_by: user.email });
  });
  var row = { id: P.store.nextId('BRL'), project_id: project.id, name: String(p.name).trim(), unit: p.unit === 'batch' ? 'batch' : 'custom', amount: ce_rupees(ce_paise(p.amount)), trigger: p.trigger === 'final_report' ? 'final_report' : 'none', note: String(p.note || '').trim(), active: true };
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('BillingRules', row);
  ce_audit(P, user.email, 'update', 'finance', project.id, project.code + ' billing rule: ' + row.name);
  return ce_finOverview(P, user, { project_id: project.id });
}

function ce_nextBillNo(P, date) {
  var prefix = ce_settingsMap(P).bill_prefix || 'BILL';
  var fy = ce_fy(date);
  var start = prefix + '/' + fy + '/';
  var n = ce_live(P.store.all('Bills')).filter(function (b) { return String(b.bill_no).indexOf(start) === 0; }).length + 1;
  return start + ce_pad(n, 3);
}

/**
 * Create or edit a DRAFT bill. p: { bill: { id?, project_id, bill_date, type, period_from, period_to, advance_adjusted, notes,
 *   lines: [{ batch_id, budget_line_id, description, qty, rate }] }, override_reason }
 * Going over the sanction or a batch's share needs an override reason (recorded and audited).
 */
function ce_finBillSave(P, user, p) {
  var input = p.bill || {};
  var project = ce_finEdit(P, user, input.project_id);
  var cur = input.id ? ce_find(P, 'Bills', input.id) : null;
  if (input.id && (!cur || String(cur.project_id) !== String(project.id))) throw ce_err('not_found', 'Bill not found.');
  if (cur && cur.status !== 'draft') throw ce_err('validation', 'Only draft bills can be edited. Revise a rejected bill to change it.');
  if (CE_BILL_TYPES.indexOf(input.type) === -1) throw ce_err('validation', 'Choose the bill type.');
  if (isNaN(ce_dateToUTC(input.bill_date))) throw ce_err('validation', 'Bill date is required.');
  var batchIds = ce_live(P.store.all('Batches')).filter(function (b) { return String(b.project_id) === String(project.id); }).map(function (b) { return String(b.id); });
  var lines = (input.lines || []).filter(function (l) { return String(l.description || '').trim() || ce_paise(l.rate); }).map(function (l) {
    if (l.batch_id && batchIds.indexOf(String(l.batch_id)) === -1) throw ce_err('validation', 'A line refers to a batch outside this project.');
    var qty = Number(l.qty === '' || l.qty === undefined ? 1 : l.qty);
    if (!isFinite(qty) || qty <= 0) throw ce_err('validation', 'Line quantities must be positive.');
    var rate = ce_paise(l.rate);
    if (rate <= 0) throw ce_err('validation', 'Every line needs a rate/amount.');
    if (!String(l.description || '').trim()) throw ce_err('validation', 'Every line needs a description.');
    return { batch_id: l.batch_id || '', budget_line_id: l.budget_line_id || '', description: String(l.description).trim(), qty: qty, rate: rate, amount: Math.round(rate * qty) };
  });
  if (!lines.length) throw ce_err('validation', 'Add at least one line.');
  var gross = lines.reduce(function (s, l) { return s + l.amount; }, 0);
  var adv = ce_paise(input.advance_adjusted);
  if (adv < 0 || adv > gross) throw ce_err('validation', 'Advance adjusted must be between 0 and the bill total.');
  var net = gross - adv;

  // Over-limit checks against what is already billed (including other drafts would be too strict; drafts are excluded).
  var st = ce_finState(P, project);
  var problems = [];
  var sanctioned = ce_paise(project.sanctioned_amount);
  if (sanctioned && ce_paise(st.totals.billed) + net > sanctioned) problems.push('this bill takes the total billed to ₹' + ce_rupees(ce_paise(st.totals.billed) + net) + ', above the sanctioned ₹' + ce_rupees(sanctioned));
  st.batches.forEach(function (b) {
    var add = lines.filter(function (l) { return String(l.batch_id) === String(b.batch_id); }).reduce(function (s, l) { return s + l.amount; }, 0);
    if (add && ce_paise(b.expected) && ce_paise(b.billed) + add > ce_paise(b.expected)) problems.push(b.code + ' would be billed ₹' + ce_rupees(ce_paise(b.billed) + add) + ', above its ₹' + b.expected + ' share');
  });
  var override = String(p.override_reason || '').trim();
  if (problems.length && !override) throw ce_err('over_limit', 'Check the amounts: ' + problems.join('; ') + '. To continue anyway, give a reason.');

  var now = P.now();
  var data = {
    bill_date: input.bill_date, type: input.type, period_from: input.period_from || '', period_to: input.period_to || '',
    gross: ce_rupees(gross), advance_adjusted: ce_rupees(adv), net: ce_rupees(net), notes: String(input.notes || '').trim(), override_reason: problems.length ? override : ''
  };
  var bill;
  if (cur) {
    bill = P.store.update('Bills', cur, Object.assign(data, { updated_at: now, updated_by: user.email }));
    ce_live(P.store.all('BillLines')).forEach(function (l) { if (String(l.bill_id) === String(cur.id)) P.store.update('BillLines', l, { is_deleted: true, updated_at: now, updated_by: user.email }); });
  } else {
    bill = Object.assign({ id: P.store.nextId('BIL'), project_id: project.id, bill_no: ce_nextBillNo(P, input.bill_date), status: 'draft', submitted_on: '', submitted_to: '', ack_ref: '', revises_bill_id: input.revises_bill_id || '', file_id: '' }, data, ce_stamp(P, user.email));
    P.store.insert('Bills', bill);
  }
  var stamp = ce_stamp(P, user.email);
  P.store.insertMany('BillLines', lines.map(function (l) {
    return Object.assign({ id: P.store.nextId('BLN'), bill_id: bill.id, batch_id: l.batch_id, budget_line_id: l.budget_line_id, description: l.description, qty: l.qty, rate: ce_rupees(l.rate), amount: ce_rupees(l.amount) }, stamp);
  }));
  ce_audit(P, user.email, cur ? 'update' : 'create', 'finance', bill.id, 'Bill ' + bill.bill_no + ' draft: ₹' + ce_rupees(net) + (problems.length ? ' — OVER LIMIT: ' + override : ''));
  var out = ce_finOverview(P, user, { project_id: project.id });
  out.saved_bill_id = bill.id;
  return out;
}

function ce_finBill(P, user, billId) {
  var b = ce_find(P, 'Bills', billId);
  if (!b) throw ce_err('not_found', 'Bill not found.');
  var project = ce_finEdit(P, user, b.project_id);
  return { b: b, project: project };
}

/** p: { bill_id, submitted_on, submitted_to, ack_ref, html } — locks the bill and stores its PDF. */
function ce_finBillSubmit(P, user, p) {
  var x = ce_finBill(P, user, p.bill_id);
  if (x.b.status !== 'draft') throw ce_err('validation', 'This bill has already been submitted.');
  if (isNaN(ce_dateToUTC(p.submitted_on))) throw ce_err('validation', 'Enter the date it was submitted.');
  var fileId = '';
  if (String(p.html || '').length > 300) fileId = P.drive.saveHtmlAsPdf(['Projects', x.project.code, 'Bills'], String(x.b.bill_no).replace(/\//g, '-') + '.pdf', String(p.html));
  P.store.update('Bills', x.b, { status: 'submitted', submitted_on: p.submitted_on, submitted_to: String(p.submitted_to || '').trim(), ack_ref: String(p.ack_ref || '').trim(), file_id: fileId || '', updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'submit', 'finance', x.b.id, 'Bill ' + x.b.bill_no + ' submitted on ' + p.submitted_on + ' (₹' + x.b.net + ')');
  return ce_finOverview(P, user, { project_id: x.project.id });
}

/** p: { bill_id, action: 'reject'|'cancel'|'delete'|'revise', reason } */
function ce_finBillAction(P, user, p) {
  var x = ce_finBill(P, user, p.bill_id);
  var b = x.b;
  var allocated = ce_live(P.store.all('Allocations')).some(function (a) { return String(a.bill_id) === String(b.id); });
  var now = P.now();
  if (p.action === 'delete') {
    if (b.status !== 'draft') throw ce_err('validation', 'Only drafts can be deleted.');
    P.store.update('Bills', b, { is_deleted: true, updated_at: now, updated_by: user.email });
    ce_audit(P, user.email, 'delete', 'finance', b.id, 'Draft bill ' + b.bill_no + ' deleted');
  } else if (p.action === 'reject' || p.action === 'cancel') {
    if (!String(p.reason || '').trim()) throw ce_err('validation', 'Give a reason.');
    if (allocated) throw ce_err('validation', 'Payments are already matched to this bill. Use a credit note instead.');
    if (p.action === 'reject' && b.status === 'draft') throw ce_err('validation', 'A draft cannot be rejected; delete or edit it.');
    P.store.update('Bills', b, { status: p.action === 'reject' ? 'rejected' : 'cancelled', notes: (b.notes ? b.notes + '\n' : '') + (p.action === 'reject' ? 'Rejected: ' : 'Cancelled: ') + String(p.reason).trim(), updated_at: now, updated_by: user.email });
    ce_audit(P, user.email, p.action, 'finance', b.id, 'Bill ' + b.bill_no + ' ' + p.action + 'ed: ' + p.reason);
  } else if (p.action === 'revise') {
    if (b.status !== 'rejected') throw ce_err('validation', 'Only rejected bills can be revised.');
    var lines = ce_live(P.store.all('BillLines')).filter(function (l) { return String(l.bill_id) === String(b.id); });
    return ce_finBillSave(P, user, { bill: { project_id: b.project_id, bill_date: ce_localToday(P), type: b.type, period_from: b.period_from, period_to: b.period_to, advance_adjusted: b.advance_adjusted, notes: 'Revision of ' + b.bill_no, revises_bill_id: b.id, lines: lines.map(function (l) { return { batch_id: l.batch_id, budget_line_id: l.budget_line_id, description: l.description, qty: l.qty, rate: l.rate }; }) }, override_reason: p.reason || 'Revision of rejected bill ' + b.bill_no });
  } else throw ce_err('bad_request', 'Unknown action.');
  return ce_finOverview(P, user, { project_id: x.project.id });
}

/**
 * Record money received. p: { payment: { project_id, received_on, mode, reference, gross, tds, gst_withheld, other_deductions,
 *   deduction_notes, notes }, allocations: [{ bill_id, amount }] }
 * gross = amount the bill(s) are settled by (payment + deductions); net = what reached the bank.
 */
function ce_finPayment(P, user, p) {
  var input = p.payment || {};
  var project = ce_finEdit(P, user, input.project_id);
  if (isNaN(ce_dateToUTC(input.received_on))) throw ce_err('validation', 'Enter the date received.');
  var gross = ce_paise(input.gross);
  if (gross <= 0) throw ce_err('validation', 'Enter the gross amount (before deductions).');
  var tds = ce_paise(input.tds), gst = ce_paise(input.gst_withheld), other = ce_paise(input.other_deductions);
  if (tds < 0 || gst < 0 || other < 0) throw ce_err('validation', 'Deductions cannot be negative.');
  if (tds + gst + other > gross) throw ce_err('validation', 'Deductions are more than the gross amount.');
  if ((tds || gst || other) && !String(input.deduction_notes || '').trim() && other) throw ce_err('validation', 'Explain the other deductions.');
  var row = {
    id: P.store.nextId('PAY'), project_id: project.id, received_on: input.received_on, mode: input.mode || '', reference: String(input.reference || '').trim(),
    gross: ce_rupees(gross), tds: ce_rupees(tds), gst_withheld: ce_rupees(gst), other_deductions: ce_rupees(other),
    deduction_notes: String(input.deduction_notes || '').trim(), net: ce_rupees(gross - tds - gst - other), notes: String(input.notes || '').trim()
  };
  ce_finCheckAllocations(P, project, row, gross, p.allocations || []);
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('Payments', row);
  ce_finInsertAllocations(P, user, row.id, p.allocations || []);
  ce_audit(P, user.email, 'payment', 'finance', row.id, project.code + ' payment ₹' + row.gross + ' (net ₹' + row.net + ') received ' + row.received_on);
  return ce_finOverview(P, user, { project_id: project.id });
}

function ce_finCheckAllocations(P, project, payment, availablePaise, allocations) {
  var st = ce_finState(P, project);
  var total = 0;
  var seen = {};
  allocations.forEach(function (a) {
    var amt = ce_paise(a.amount);
    if (!amt) return;
    if (amt < 0) throw ce_err('validation', 'Allocated amounts must be positive.');
    if (seen[a.bill_id]) throw ce_err('validation', 'A bill appears twice in the allocation.');
    seen[a.bill_id] = true;
    var bv = st.bills.filter(function (x) { return String(x.bill.id) === String(a.bill_id); })[0];
    if (!bv) throw ce_err('validation', 'Bill not found in this project.');
    if (CE_ACTIVE_BILL.indexOf(bv.status) === -1) throw ce_err('validation', 'Bill ' + bv.bill.bill_no + ' is ' + bv.status + '; only submitted bills can be paid.');
    if (amt > ce_paise(bv.balance)) throw ce_err('validation', 'Bill ' + bv.bill.bill_no + ' only has ₹' + bv.balance + ' due.');
    total += amt;
  });
  if (total > availablePaise) throw ce_err('validation', 'Allocated ₹' + ce_rupees(total) + ' is more than the ₹' + ce_rupees(availablePaise) + ' available in this payment.');
}

function ce_finInsertAllocations(P, user, paymentId, allocations) {
  var st = ce_stamp(P, user.email);
  var rows = allocations.filter(function (a) { return ce_paise(a.amount) > 0; }).map(function (a) {
    return Object.assign({ id: P.store.nextId('ALC'), payment_id: paymentId, bill_id: a.bill_id, amount: ce_rupees(ce_paise(a.amount)) }, st);
  });
  if (rows.length) P.store.insertMany('Allocations', rows);
}

/** Match more of an existing payment to bills. p: { payment_id, allocations: [{ bill_id, amount }] } */
function ce_finAllocate(P, user, p) {
  var pay = ce_find(P, 'Payments', p.payment_id);
  if (!pay) throw ce_err('not_found', 'Payment not found.');
  var project = ce_finEdit(P, user, pay.project_id);
  var used = ce_live(P.store.all('Allocations')).filter(function (a) { return String(a.payment_id) === String(pay.id); }).reduce(function (s, a) { return s + ce_paise(a.amount); }, 0);
  ce_finCheckAllocations(P, project, pay, ce_paise(pay.gross) - used, p.allocations || []);
  ce_finInsertAllocations(P, user, pay.id, p.allocations || []);
  ce_audit(P, user.email, 'allocate', 'finance', pay.id, 'Payment ' + (pay.reference || pay.id) + ' matched to bills');
  return ce_finOverview(P, user, { project_id: project.id });
}

/** p: { project_id, bill_id?, type: credit_note|write_off|correction, amount, date, reason } */
function ce_finAdjust(P, user, p) {
  var project = ce_finEdit(P, user, p.project_id);
  if (CE_ADJ_TYPES.indexOf(p.type) === -1) throw ce_err('validation', 'Choose the adjustment type.');
  var amt = ce_paise(p.amount);
  if (!amt || (p.type !== 'correction' && amt < 0)) throw ce_err('validation', 'Enter a positive amount' + (p.type === 'correction' ? ' (or negative to reduce)' : '') + '.');
  if (!String(p.reason || '').trim()) throw ce_err('validation', 'Give a reason.');
  if (p.bill_id) {
    var st = ce_finState(P, project);
    var bv = st.bills.filter(function (x) { return String(x.bill.id) === String(p.bill_id); })[0];
    if (!bv || CE_ACTIVE_BILL.indexOf(bv.status) === -1) throw ce_err('validation', 'Choose a submitted bill.');
    if (p.type !== 'correction' && amt > ce_paise(bv.balance)) throw ce_err('validation', 'Bill ' + bv.bill.bill_no + ' only has ₹' + bv.balance + ' due.');
  } else if (p.type !== 'correction') throw ce_err('validation', 'Credit notes and write-offs must be against a bill.');
  var row = { id: P.store.nextId('ADJ'), project_id: project.id, bill_id: p.bill_id || '', type: p.type, amount: ce_rupees(amt), date: p.date || ce_localToday(P), reason: String(p.reason).trim() };
  var s = ce_stamp(P, user.email); Object.keys(s).forEach(function (k) { row[k] = s[k]; });
  P.store.insert('FinAdjustments', row);
  ce_audit(P, user.email, 'adjust', 'finance', row.id, project.code + ' ' + p.type.replace('_', ' ') + ' ₹' + row.amount + ': ' + row.reason);
  return ce_finOverview(P, user, { project_id: project.id });
}

function ce_finBillDownload(P, user, p) {
  var b = ce_find(P, 'Bills', p.bill_id);
  if (!b) throw ce_err('not_found', 'Bill not found.');
  ce_finProject(P, user, b.project_id, 'view');
  if (!b.file_id) throw ce_err('not_found', 'No PDF stored for this bill (demo mode, or submitted without one).');
  return { name: String(b.bill_no).replace(/\//g, '-') + '.pdf', mime: 'application/pdf', data: P.drive.readFile(b.file_id) };
}

/* ====================================================================== */
/* Student import (Employment Exchange referral lists)                    */
/* ====================================================================== */
var CE_IMPORT_FIELDS = ['name', 'gender', 'dob', 'phone', 'alt_phone', 'email', 'guardian_name', 'guardian_phone', 'address',
  'district', 'pincode', 'qualification', 'category', 'disability', 'ee_reg_no', 'referred_on', 'currently_employed', 'id_type', 'id_number', 'notes'];

/** "NA", "-", "nil", "pending"… typed where there is no registration number: the same as blank. */
function ce_isPlaceholder(v) {
  v = String(v || '').trim();
  return !/[a-z0-9]/i.test(v) || /^(n\.?\s*\/?\s*a\.?|nil|none|null|no|not\s*(available|applicable|given|registered|yet)|pending|applied|awaited|unknown|x+|0+)$/i.test(v);
}

/** Reads one mobile cell. Returns { phone, other } or { error }: a second number in the cell goes to "other". */
function ce_importPhone(v) {
  var raw = String(v || '').trim();
  if (!raw) return { error: 'Mobile is empty' };
  if (/\de\s*\+?\s*\d+$/i.test(raw)) return { error: 'Mobile “' + raw + '” was shortened by Excel, so the real digits are lost. Format the column as Number with 0 decimals (or Text) and save the file again' };
  var tidy = function (x) {
    x = String(x).trim().replace(/\.0+$/, '');
    var plus = x.charAt(0) === '+', d = x.replace(/\D/g, '');
    if (plus && d.indexOf('91') !== 0) return d.length >= 8 && d.length <= 15 ? '+' + d : d; // a number from another country
    if (d.length === 12 && d.indexOf('91') === 0) d = d.slice(2);
    if (d.length === 14 && d.indexOf('0091') === 0) d = d.slice(4);
    if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1);
    return d;
  };
  var good = function (d) { return d.length === 10 || d.charAt(0) === '+'; };
  var whole = tidy(raw);
  if (good(whole)) return { phone: whole };
  var parts = raw.split(/[\/,;|&\n]|\bor\b|\band\b/i).map(tidy).filter(Boolean);
  if (parts.length === 1 && parts[0].length === 20) parts = [parts[0].slice(0, 10), parts[0].slice(10)];
  var ok = parts.filter(good);
  if (ok.length) return { phone: ok[0], other: ok[1] || '' };
  return { error: 'Mobile “' + raw + '” has ' + raw.replace(/\D/g, '').length + ' digits; it should have 10' };
}

/**
 * Student list import. p: { rows: [{ …fields, _row: line in the person's file }], defaults, commit, allow: [file rows] }
 * Duplicates always say which data clash and with whom. A shared mobile with a different name is only a
 * question (can_import): it goes in when the person lists that row in p.allow.
 */
function ce_importStudents(P, user, p) {
  ce_require(P, user, 'students', 'create');
  var rows = p.rows || [];
  if (rows.length > 2000) throw ce_err('validation', 'Please import at most 2,000 rows at a time.');
  var defaults = p.defaults || {};
  // Someone limited to some centres / projects would not see students saved without one.
  if (user.role !== 'super_admin' && ce_ids(user.centre_ids).length && !defaults.centre_id) throw ce_err('validation', 'Choose the centre first (click Back). Students saved without a centre would not be visible to you.');
  if (user.role !== 'super_admin' && ce_ids(user.project_ids).length && !defaults.project_id) throw ce_err('validation', 'Choose the project first (click Back). Students saved without a project would not be visible to you.');
  var allow = {};
  (p.allow || []).forEach(function (x) { allow[String(x)] = true; });
  var centres = {};
  ce_live(P.store.all('Centres')).forEach(function (c) { centres[c.id] = c; });
  var nameKey = function (v) { return String(v || '').toLowerCase().replace(/[\s.,'’\-]/g, ''); };
  var push = function (map, k, v) { (map[k] = map[k] || []).push(v); };
  var regKey = function (v) { return ce_isPlaceholder(v) ? '' : String(v).trim().toLowerCase(); };
  var phoneKey = function (v) { var d = String(v || '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-10) : ''; };
  var byPhone = {}, byReg = {};
  ce_live(P.store.all('Students')).forEach(function (s) {
    if (phoneKey(s.phone)) push(byPhone, phoneKey(s.phone), { student: s, name: s.name });
    if (regKey(s.ee_reg_no)) push(byReg, regKey(s.ee_reg_no), { student: s, name: s.name });
  });
  var report = { total: rows.length, valid: 0, errors: [], duplicates: [], warnings: [], alerts: [], inserted: [] };

  var list = rows.map(function (raw, i) {
    var r = {};
    CE_IMPORT_FIELDS.forEach(function (f) { if (raw[f] !== undefined && raw[f] !== null) r[f] = String(raw[f]).trim(); });
    return { line: Number(raw._row) || i + 2, r: r }; // header is line 1
  });

  // The same "registration no." on many different people is not a registration number (usually the office name in the wrong column).
  var counts = {}, filled = 0, notReg = {};
  list.forEach(function (x) {
    var k = regKey(x.r.ee_reg_no);
    if (!k) return;
    filled++;
    counts[k] = counts[k] || { n: 0, names: {}, value: x.r.ee_reg_no };
    counts[k].n++; counts[k].names[nameKey(x.r.name)] = true;
  });
  Object.keys(counts).forEach(function (k) {
    var c = counts[k];
    if (c.n < 3 || c.n * 2 < filled || Object.keys(c.names).length < 2) return;
    notReg[k] = true;
    report.alerts.push('“' + c.value + '” is the Exchange registration no. of ' + c.n + ' rows in this file. It does not look like a registration number, so it will not be used as one. If that column is something else (for example the Exchange name), click Back and set it to “ignore”.');
  });

  var seenPhone = {}, seenReg = {};
  var describe = function (m) { // what the person may see of the record a row clashes with
    if (m.line) return { row: m.line, name: m.name, phone: m.r.phone || '', ee_reg_no: m.r.ee_reg_no || '', dob: m.r.dob || '' };
    var s = m.student, code = (centres[s.centre_id] || {}).code || '';
    if (!ce_inScope(P, user, CE_ENTITIES.students, s)) return { id: s.id, name: '', centre: code, hidden: true };
    return { id: s.id, name: s.name, centre: code, status: s.status || '', phone: s.phone || '', ee_reg_no: s.ee_reg_no || '', dob: String(s.dob || '').slice(0, 10) };
  };
  var ok = [];
  list.forEach(function (x) {
    var r = x.r, line = x.line, msgs = [];
    if (!r.name) msgs.push('Name is empty');
    var ph = ce_importPhone(r.phone);
    if (ph.error) msgs.push(ph.error);
    if (r.dob && isNaN(ce_dateToUTC(r.dob))) msgs.push('Date of birth “' + r.dob + '” cannot be read as a date; use DD/MM/YYYY');
    if (msgs.length) { report.errors.push({ row: line, name: r.name || '', messages: msgs }); return; }
    r.phone = ph.phone;
    if (ph.other && !r.alt_phone) r.alt_phone = ph.other;
    if (r.ee_reg_no && ce_isPlaceholder(r.ee_reg_no)) {
      report.warnings.push({ row: line, name: r.name, message: 'registration no. “' + r.ee_reg_no + '” is treated as blank' });
      r.ee_reg_no = '';
    } else if (notReg[regKey(r.ee_reg_no)]) r.ee_reg_no = '';
    var key10 = phoneKey(r.phone), reg = regKey(r.ee_reg_no);
    var matches = [], sure = false;
    var idOf = function (m) { return m.line ? 'r' + m.line : m.student.id; };
    (byPhone[key10] || []).concat(seenPhone[key10] || []).forEach(function (m) {
      var sameName = nameKey(m.name) === nameKey(r.name);
      if (sameName) sure = true;
      matches.push({ key: idOf(m), fields: sameName ? ['phone', 'name'] : ['phone'], other: describe(m) });
    });
    if (reg) (byReg[reg] || []).concat(seenReg[reg] || []).forEach(function (m) {
      sure = true;
      var hit = matches.filter(function (y) { return y.key === idOf(m); })[0];
      if (hit) hit.fields.push('ee_reg_no');
      else matches.push({ key: idOf(m), fields: nameKey(m.name) === nameKey(r.name) ? ['ee_reg_no', 'name'] : ['ee_reg_no'], other: describe(m) });
    });
    if (matches.length && (sure || !allow[String(line)])) {
      report.duplicates.push({
        row: line, name: r.name, phone: r.phone, ee_reg_no: r.ee_reg_no || '', dob: r.dob || '', can_import: !sure,
        matches: matches.map(function (m) { return { fields: m.fields, other: m.other }; })
      });
      if (!sure) push(seenPhone, key10, { line: line, name: r.name, r: r }); // a third person on this mobile is compared with this row too
      return;
    }
    push(seenPhone, key10, { line: line, name: r.name, r: r });
    if (reg) push(seenReg, reg, { line: line, name: r.name, r: r });
    if (!r.ee_reg_no) report.warnings.push({ row: line, name: r.name, message: 'no Employment Exchange registration no.' });
    ok.push(r);
  });
  report.valid = ok.length;
  if (!p.commit) return report;

  if (defaults.centre_id || defaults.project_id) {
    var restrict = [{ f: 'centre_id', u: 'centre_ids' }, { f: 'project_id', u: 'project_ids' }];
    restrict.forEach(function (x) {
      var allowed = ce_ids(user[x.u]);
      if (user.role !== 'super_admin' && allowed.length && defaults[x.f] && allowed.indexOf(String(defaults[x.f])) === -1) throw ce_err('forbidden', 'Choose one of your assigned ' + (x.f === 'centre_id' ? 'centres' : 'projects') + '.');
    });
  }
  var stamp = ce_stamp(P, user.email);
  var out = ok.map(function (r) {
    var row = {
      id: P.store.nextId('STU'), status: 'Registered', project_id: defaults.project_id || '', centre_id: defaults.centre_id || '',
      ee_centre_id: defaults.ee_centre_id || defaults.centre_id || ''
    };
    CE_IMPORT_FIELDS.forEach(function (f) { if (f !== 'id_number' && r[f] !== undefined) row[f] = r[f]; });
    if (r.id_number) { var plain = r.id_number.replace(/\s+/g, ''); row.id_number_enc = P.crypto.encrypt(plain); row.id_number_masked = ce_mask(plain); }
    Object.keys(stamp).forEach(function (k) { row[k] = stamp[k]; });
    return row;
  });
  P.store.insertMany('Students', out);
  report.inserted = out.map(function (r) { return r.id; });
  ce_audit(P, user.email, 'import', 'students', '', 'Imported ' + out.length + ' student(s); ' + report.duplicates.length + ' duplicate(s) and ' + report.errors.length + ' error row(s) skipped');
  return report;
}

/* ====================================================================== */
/* Settings, roles, meta                                                  */
/* ====================================================================== */
function ce_settingsMap(P) {
  var m = {};
  P.store.all('Settings').forEach(function (r) { if (r.key !== '') m[r.key] = r.value; });
  return m;
}

function ce_saveSettings(P, user, p) {
  ce_require(P, user, 'settings', 'edit');
  var rows = P.store.all('Settings');
  var changes = {};
  Object.keys(p.values || {}).forEach(function (k) {
    if (CE_EDITABLE_SETTINGS.indexOf(k) === -1) return;
    var v = ce_str(p.values[k]).trim();
    var row = rows.filter(function (r) { return r.key === k; })[0];
    if (row && ce_str(row.value) !== v) { changes[k] = [ce_str(row.value), v]; P.store.update('Settings', row, { value: v }); }
    if (!row) { changes[k] = ['', v]; P.store.insert('Settings', { key: k, value: v }); }
  });
  if (Object.keys(changes).length) ce_audit(P, user.email, 'update', 'settings', '', 'Organisation settings', changes);
  return ce_settingsMap(P);
}

function ce_saveMatrix(P, user, p) {
  if (user.role !== 'super_admin') throw ce_err('forbidden', 'Only a Super Admin can change permissions.');
  var incoming = p.matrix || {};
  var rows = ce_live(P.store.all('Roles'));
  var byKey = {};
  rows.forEach(function (r) { byKey[r.role + '|' + r.module] = r; });
  var changes = {};
  var inserts = [];
  var stamp = ce_stamp(P, user.email);
  CE_ROLES.forEach(function (role) {
    if (role.key === 'super_admin' || !incoming[role.key]) return;
    CE_MODULES.forEach(function (mod) {
      var w = incoming[role.key][mod.key];
      if (!w) return;
      if (ce_moneyLocked(role.key, mod.key)) w = {};
      var vals = { can_view: !!w.view, can_create: !!w.create && !!w.view, can_edit: !!w.edit && !!w.view, can_delete: !!w.delete && !!w.view, can_export: !!w.export && !!w.view };
      var cur = byKey[role.key + '|' + mod.key];
      if (cur) {
        var d = ce_diff(cur, vals);
        if (Object.keys(d).length) {
          vals.updated_at = stamp.updated_at; vals.updated_by = user.email;
          P.store.update('Roles', cur, vals);
          changes[role.key + '.' + mod.key] = d;
        }
      } else if (vals.can_view) {
        var r = { id: P.store.nextId('ROL'), role: role.key, module: mod.key };
        Object.keys(vals).forEach(function (k) { r[k] = vals[k]; });
        Object.keys(stamp).forEach(function (k) { r[k] = stamp[k]; });
        inserts.push(r);
        changes[role.key + '.' + mod.key] = { added: true };
      }
    });
  });
  if (inserts.length) P.store.insertMany('Roles', inserts);
  if (Object.keys(changes).length) ce_audit(P, user.email, 'update', 'roles', '', 'Roles & permissions', changes);
  return { matrix: ce_matrix(P) };
}

function ce_meta(P, user) {
  var scoped = function (entity, map) {
    var def = CE_ENTITIES[entity];
    return ce_live(P.store.all(def.tab)).filter(function (r) { return ce_inScope(P, user, def, r); }).map(map);
  };
  var trainer = user.role === 'trainer' ? ce_trainerFor(P, user) : null;
  return {
    version: CE_VERSION,
    me: ce_publicUser(user),
    trainer_id: trainer ? trainer.id : '',
    permissions: ce_perms(P, user),
    roles: CE_ROLES,
    modules: CE_MODULES,
    lists: ce_live(P.store.all('Lists')).map(ce_clean),
    settings: ce_settingsMap(P),
    centres: scoped('centres', function (r) { return { id: r.id, code: r.code, name: r.name, district: r.district, active: ce_true(r.active) }; }),
    projects: scoped('projects', function (r) { return { id: r.id, code: r.code, name: r.name, status: r.status, batch_size: r.batch_size, course_ids: r.course_ids }; }),
    courses: ce_live(P.store.all('Courses')).map(function (r) { return { id: r.id, code: r.code, name: r.name, duration_days: r.duration_days, active: ce_true(r.active) }; }),
    trainers: ce_live(P.store.all('Trainers')).map(function (r) { return { id: r.id, name: r.name, user_id: r.user_id, centre_ids: r.centre_ids, active: ce_true(r.active) }; }),
    student_statuses: CE_STUDENT_STATUSES,
    batch_statuses: CE_BATCH_STATUSES,
    task_statuses: CE_TASK_STATUSES, priorities: CE_PRIORITIES, complaint_statuses: CE_COMPLAINT_STATUSES,
    enquiry_stages: ce_enquiryStages(P).filter(function (s) { return s.active; }),
    assessment_types: CE_ASSESS_TYPES,
    appointment_statuses: CE_APPT_STATUSES, fee_modes: CE_FEE_MODES, stipend_modes: CE_STIPEND_MODES, expense_categories: CE_EXPENSE_CATEGORIES, placement_types: CE_PLACEMENT_TYPES, placement_statuses: CE_PLACEMENT_STATUSES, drive_statuses: CE_DRIVE_STATUSES,
    counts: ce_myCounts(P, user)
  };
}

/* ====================================================================== */
/* 2a: Assessments, marks, grades, certificates, public verification      */
/* ====================================================================== */
var CE_ASSESS_TYPES = ['Internal', 'Final', 'Re-test'];
var CE_ASSESS_FINAL = ['Final', 'Re-test'];

/** "A+:90, A:80, B:65" → [{ grade, min }] highest first. */
function ce_gradeBands(P) {
  var raw = String(ce_settingsMap(P).grade_bands || 'A+:90, A:80, B:65, C:50, D:40');
  return raw.split(',').map(function (x) {
    var m = x.split(':');
    return { grade: String(m[0] || '').trim(), min: Number(m[1]) };
  }).filter(function (b) { return b.grade && !isNaN(b.min); }).sort(function (a, b) { return b.min - a.min; });
}
function ce_gradeFor(bands, pct) {
  if (pct === null || pct === '' || isNaN(Number(pct))) return '';
  for (var i = 0; i < bands.length; i++) if (Number(pct) >= bands[i].min) return bands[i].grade;
  return 'E';
}

function ce_assessComponents(v) {
  var list = ce_json(v, null);
  if (!Array.isArray(list) || !list.length) return [{ name: 'Total', max: 100 }];
  return list.map(function (c) { return { name: String(c.name || '').trim(), max: Number(c.max) }; });
}

CE_HOOKS.assessments = {
  prepare: function (P, user, merged, data) {
    var b = ce_find(P, 'Batches', merged.batch_id);
    if (b) { merged.centre_id = b.centre_id; data.centre_id = b.centre_id; }
  },
  validate: function (P, user, merged, current, isNew, data) {
    var b = ce_find(P, 'Batches', merged.batch_id);
    if (!b || !ce_inScope(P, user, CE_ENTITIES.batches, b)) throw ce_err('validation', 'Batch not found.');
    if (current && String(current.batch_id) !== String(merged.batch_id)) throw ce_err('validation', 'An assessment cannot move to another batch.');
    data.centre_id = b.centre_id;
    if (isNew && !merged.type) data.type = 'Final';
    if (CE_ASSESS_TYPES.indexOf(data.type || merged.type) === -1) throw ce_err('validation', 'Type must be Internal, Final or Re-test.');
    if (isNaN(ce_dateToUTC(merged.date))) throw ce_err('validation', 'Enter the assessment date.');
    var comps = ce_assessComponents(merged.components);
    var names = {};
    comps.forEach(function (c) {
      if (!c.name) throw ce_err('validation', 'Every component needs a name.');
      if (!(c.max > 0)) throw ce_err('validation', 'Maximum marks for "' + c.name + '" must be more than 0.');
      if (names[c.name.toLowerCase()]) throw ce_err('validation', 'Component "' + c.name + '" is listed twice.');
      names[c.name.toLowerCase()] = true;
    });
    data.components = JSON.stringify(comps);
    var pass = merged.pass_pct === '' || merged.pass_pct === undefined || merged.pass_pct === null ? 40 : Number(merged.pass_pct);
    if (isNaN(pass) || pass < 0 || pass > 100) throw ce_err('validation', 'Pass mark must be between 0 and 100 %.');
    data.pass_pct = pass;
    if (isNew && !merged.status) data.status = 'Planned';
    if (current && ce_live(P.store.all('AssessmentMarks')).some(function (m) { return String(m.assessment_id) === String(current.id); })
      && JSON.stringify(ce_assessComponents(current.components)) !== data.components) {
      throw ce_err('validation', 'Marks are already entered, so the components cannot change. Clear the marks first.');
    }
    if (current && Number(current.pass_pct) !== pass) ce_assessRepass(P, user, { id: current.id, pass_pct: pass });
  }
};

/** Latest Final/Re-test result per student: { student_id: { result, pct, grade, assessment_id, name, date } } */
function ce_finalResults(P, batchId) {
  var assess = ce_live(P.store.all('Assessments')).filter(function (a) { return String(a.batch_id) === String(batchId) && CE_ASSESS_FINAL.indexOf(a.type) !== -1; });
  var byId = {};
  assess.forEach(function (a) { byId[a.id] = a; });
  var out = {};
  ce_live(P.store.all('AssessmentMarks')).forEach(function (m) {
    var a = byId[m.assessment_id];
    if (!a) return;
    var cur = out[m.student_id];
    if (cur && ce_dateToUTC(cur.date) > ce_dateToUTC(a.date)) return;
    if (cur && cur.date === a.date && cur.type === 'Re-test' && a.type !== 'Re-test') return;
    out[m.student_id] = { result: m.result, pct: m.pct === '' ? null : Number(m.pct), grade: m.grade, assessment_id: a.id, name: a.name, date: a.date, type: a.type };
  });
  return { results: out, has_final: assess.length > 0 };
}

/** Attendance & completion per enrolled student (same rules as the Final Report). */
function ce_batchCompletion(P, b) {
  var course = ce_find(P, 'Courses', b.course_id) || {};
  var settings = ce_settingsMap(P);
  var minPct = Number(course.min_attendance_pct || settings.attendance_min_pct || 0);
  var sessions = ce_live(P.store.all('Sessions')).filter(function (s) { return String(s.batch_id) === String(b.id); });
  var held = sessions.filter(function (s) { return s.status === 'Held'; });
  var trainingOver = sessions.length > 0 && sessions.every(function (s) { return s.status === 'Held' || s.status === 'Cancelled'; });
  var heldIds = {};
  held.forEach(function (s) { heldIds[s.id] = s; });
  var att = ce_live(P.store.all('Attendance')).filter(function (a) { return String(a.batch_id) === String(b.id) && heldIds[a.session_id]; });
  var out = {};
  ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && x.status !== 'removed'; }).forEach(function (x) {
    var eligible = held.filter(function (se) { return !(x.status === 'dropped' && x.left_on && ce_dateToUTC(se.date) > ce_dateToUTC(x.left_on)); });
    var elig = {};
    eligible.forEach(function (se) { elig[se.id] = true; });
    var present = att.filter(function (a) { return String(a.student_id) === String(x.student_id) && elig[a.session_id] && (a.status === 'P' || a.status === 'L'); }).length;
    var pct = eligible.length ? Math.round(present * 100 / eligible.length) : null;
    var onTrack = x.status !== 'dropped' && pct !== null && pct >= minPct;
    out[x.student_id] = { enrol_status: x.status, present: present, days: eligible.length, pct: pct, on_track: onTrack, completed: trainingOver && onTrack };
  });
  return { students: out, training_over: trainingOver, min_pct: minPct, course: course };
}

function ce_assessBatch(P, user, p) {
  ce_require(P, user, 'assessments', 'view');
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var comp = ce_batchCompletion(P, b);
  var studentsById = {};
  ce_live(P.store.all('Students')).forEach(function (s) { studentsById[s.id] = s; });
  var students = Object.keys(comp.students).map(function (id) {
    var c = comp.students[id];
    return { student_id: id, name: (studentsById[id] || {}).name || '(deleted)', enrol_status: c.enrol_status, pct: c.pct };
  }).sort(function (a, c) { return a.name.localeCompare(c.name); });
  var marks = ce_live(P.store.all('AssessmentMarks')).filter(function (m) { return String(m.batch_id) === String(b.id); });
  var assessments = ce_live(P.store.all('Assessments')).filter(function (a) { return String(a.batch_id) === String(b.id); })
    .sort(function (a, c) { return ce_dateToUTC(a.date) - ce_dateToUTC(c.date); })
    .map(function (a) {
      var r = ce_clean(a);
      r.components = ce_assessComponents(a.components);
      r.marks = {};
      marks.filter(function (m) { return String(m.assessment_id) === String(a.id); }).forEach(function (m) {
        r.marks[m.student_id] = { scores: ce_json(m.scores, {}), total: m.total === '' ? null : Number(m.total), pct: m.pct === '' ? null : Number(m.pct), result: m.result, grade: m.grade, absent: ce_true(m.absent) };
      });
      var counts = { Pass: 0, Fail: 0, Absent: 0 };
      Object.keys(r.marks).forEach(function (k) { counts[r.marks[k].result] = (counts[r.marks[k].result] || 0) + 1; });
      r.counts = counts;
      return r;
    });
  var fin = ce_finalResults(P, b.id);
  return {
    batch: { id: b.id, code: b.code, start_date: b.start_date, end_date: b.end_date, status: b.status },
    students: students, assessments: assessments, final: fin.results, has_final: fin.has_final,
    grade_bands: ce_gradeBands(P), types: CE_ASSESS_TYPES,
    can_edit: ce_canAny(P, user, 'assessments', ['create', 'edit'])
  };
}

/** p: { assessment_id, rows: [{ student_id, absent, scores: { component: number } }] } — blank row clears the mark. */
function ce_assessMarks(P, user, p) {
  ce_requireAny(P, user, 'assessments', ['create', 'edit']);
  var a = ce_find(P, 'Assessments', p.assessment_id);
  if (!a) throw ce_err('not_found', 'Assessment not found.');
  var b = ce_batchFor(P, user, a.batch_id, 'view');
  if (user.role === 'trainer' && !ce_inScope(P, user, CE_ENTITIES.batches, b)) throw ce_err('forbidden', 'Not your batch.');
  var comps = ce_assessComponents(a.components);
  var maxTotal = comps.reduce(function (s, c) { return s + c.max; }, 0);
  var pass = Number(a.pass_pct === '' ? 40 : a.pass_pct);
  var bands = ce_gradeBands(P);
  var enrolled = {};
  ce_live(P.store.all('BatchStudents')).forEach(function (x) { if (String(x.batch_id) === String(b.id) && x.status !== 'removed') enrolled[x.student_id] = true; });
  var existing = {};
  ce_live(P.store.all('AssessmentMarks')).forEach(function (m) { if (String(m.assessment_id) === String(a.id)) existing[m.student_id] = m; });
  var changed = 0;
  (p.rows || []).forEach(function (r) {
    var sid = String(r.student_id || '');
    if (!enrolled[sid]) throw ce_err('validation', 'Student ' + sid + ' is not in this batch.');
    var absent = r.absent === true || r.absent === 'true';
    var scores = {}, total = 0, any = false;
    comps.forEach(function (c) {
      var v = r.scores ? r.scores[c.name] : undefined;
      if (v === undefined || v === null || String(v).trim() === '') return;
      var n = Number(v);
      if (isNaN(n) || n < 0) throw ce_err('validation', 'Marks must be numbers (student ' + sid + ', ' + c.name + ').');
      if (n > c.max) throw ce_err('validation', c.name + ' is out of ' + c.max + ' (student ' + sid + ' has ' + n + ').');
      scores[c.name] = n; total += n; any = true;
    });
    var cur = existing[sid];
    if (!absent && !any) { // clear
      if (cur) { P.store.update('AssessmentMarks', cur, { is_deleted: true, updated_at: P.now(), updated_by: user.email }); changed++; }
      return;
    }
    if (!absent && Object.keys(scores).length !== comps.length) throw ce_err('validation', 'Enter every component for student ' + sid + ' (or mark them absent).');
    var pct = absent ? '' : Math.round(total * 1000 / maxTotal) / 10;
    var data = {
      scores: absent ? '' : JSON.stringify(scores), total: absent ? '' : total, max_total: maxTotal, pct: pct,
      result: absent ? 'Absent' : (pct >= pass ? 'Pass' : 'Fail'), grade: absent ? '' : (pct >= pass ? ce_gradeFor(bands, pct) : 'F'), absent: absent
    };
    if (cur) {
      var same = ['scores', 'total', 'pct', 'result', 'grade'].every(function (k) { return String(cur[k]) === String(data[k]); }) && ce_true(cur.absent) === absent;
      if (same) return;
      data.updated_at = P.now(); data.updated_by = user.email;
      P.store.update('AssessmentMarks', cur, data);
    } else {
      var row = { id: P.store.nextId('MRK'), assessment_id: a.id, batch_id: b.id, student_id: sid };
      Object.keys(data).forEach(function (k) { row[k] = data[k]; });
      var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
      P.store.insert('AssessmentMarks', row);
    }
    changed++;
  });
  if (changed) {
    var markedNow = ce_live(P.store.all('AssessmentMarks')).filter(function (m) { return String(m.assessment_id) === String(a.id); }).length;
    if (markedNow && a.status !== 'Done') P.store.update('Assessments', a, { status: 'Done', updated_at: P.now(), updated_by: user.email });
    ce_audit(P, user.email, 'marks', 'assessments', a.id, 'Marks saved for ' + changed + ' student(s): ' + a.name + ' (' + b.code + ')');
  }
  return ce_assessBatch(P, user, { batch_id: b.id });
}

/** After the pass mark of an assessment changes, recompute results. */
function ce_assessRepass(P, user, a) {
  var pass = Number(a.pass_pct === '' ? 40 : a.pass_pct);
  var bands = ce_gradeBands(P);
  ce_live(P.store.all('AssessmentMarks')).forEach(function (m) {
    if (String(m.assessment_id) !== String(a.id) || ce_true(m.absent)) return;
    var pct = Number(m.pct);
    P.store.update('AssessmentMarks', m, { result: pct >= pass ? 'Pass' : 'Fail', grade: pct >= pass ? ce_gradeFor(bands, pct) : 'F', updated_at: P.now(), updated_by: user.email });
  });
}

/* ---------- Certificates ---------- */
var CE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function ce_verifyCode(P) {
  var existing = {};
  ce_live(P.store.all('Certificates')).forEach(function (c) { existing[c.verify_code] = true; });
  for (var tries = 0; tries < 20; tries++) {
    var hex = String(P.uuid()).replace(/[^0-9a-f]/gi, '') + String(P.uuid()).replace(/[^0-9a-f]/gi, '');
    var code = '';
    for (var i = 0; i < 10; i++) { // uuid bytes mixed with Math.random, so codes stay unguessable on any platform
      var hb = hex.length >= (i + 1) * 2 ? parseInt(hex.substr(i * 2, 2), 16) : 0;
      code += CE_CODE_ALPHABET.charAt((hb ^ Math.floor(Math.random() * 256)) % 32);
    }
    if (code.length === 10 && !existing[code]) return code;
  }
  throw ce_err('error', 'Could not create a verification code. Try again.');
}

function ce_certEligibility(P, b) {
  var comp = ce_batchCompletion(P, b);
  var fin = ce_finalResults(P, b.id);
  var out = {};
  Object.keys(comp.students).forEach(function (sid) {
    var c = comp.students[sid], f = fin.results[sid] || null, reasons = [];
    if (c.enrol_status === 'dropped') reasons.push('Dropped out');
    else {
      if (!comp.training_over) reasons.push('Training days not finished');
      if (c.pct === null) reasons.push('No attendance yet');
      else if (c.pct < comp.min_pct) reasons.push('Attendance ' + c.pct + '% is below ' + comp.min_pct + '%');
      if (fin.has_final) {
        if (!f) reasons.push('No final assessment result');
        else if (f.result !== 'Pass') reasons.push('Final assessment: ' + f.result);
      }
    }
    out[sid] = { pct: c.pct, completed: c.completed, final: f, reasons: reasons, eligible: reasons.length === 0, enrol_status: c.enrol_status };
  });
  return { students: out, course: comp.course, min_pct: comp.min_pct, training_over: comp.training_over, has_final: fin.has_final };
}

function ce_certBatch(P, user, p) {
  ce_require(P, user, 'assessments', 'view');
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var el = ce_certEligibility(P, b);
  var names = {};
  ce_live(P.store.all('Students')).forEach(function (s) { names[s.id] = s.name; });
  var certs = ce_live(P.store.all('Certificates')).filter(function (c) { return String(c.batch_id) === String(b.id); });
  var students = Object.keys(el.students).map(function (sid) {
    var e = el.students[sid];
    var mine = certs.filter(function (c) { return String(c.student_id) === String(sid); });
    var active = mine.filter(function (c) { return c.status !== 'Revoked'; })[0];
    return {
      student_id: sid, name: names[sid] || '(deleted)', enrol_status: e.enrol_status, pct: e.pct, final: e.final, reasons: e.reasons, eligible: e.eligible,
      certificate: active ? ce_clean(active) : null, revoked: mine.filter(function (c) { return c.status === 'Revoked'; }).map(ce_clean)
    };
  }).sort(function (a, c) { return a.name.localeCompare(c.name); });
  return {
    batch: { id: b.id, code: b.code }, issuer: el.course.certificate_issuer || 'Self', body: el.course.certificate_body || '',
    min_pct: el.min_pct, training_over: el.training_over, has_final: el.has_final, students: students,
    can_issue: ce_can(P, user, 'assessments', 'create') && user.role !== 'trainer',
    can_override: user.role === 'super_admin', can_revoke: user.role === 'super_admin' || ce_can(P, user, 'assessments', 'delete')
  };
}

/** p: { batch_id, student_ids, override_reason, site_url } */
function ce_certIssue(P, user, p) {
  ce_require(P, user, 'assessments', 'create');
  if (user.role === 'trainer') throw ce_err('forbidden', 'Certificates are issued by the office.');
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var course = ce_find(P, 'Courses', b.course_id) || {};
  if (course.certificate_issuer === 'External') throw ce_err('validation', 'Certificates for this course are issued by ' + (course.certificate_body || 'an external body') + '. Record their certificate numbers in the Results tab.');
  var el = ce_certEligibility(P, b);
  var ids = (p.student_ids || []).map(String);
  if (!ids.length) throw ce_err('validation', 'Choose at least one student.');
  ids.forEach(function (sid) { if (!el.students[sid]) throw ce_err('validation', 'Student ' + sid + ' is not in this batch.'); });
  var override = String(p.override_reason || '').trim();
  var blocked = ids.filter(function (sid) { return !el.students[sid].eligible; });
  if (blocked.length) {
    if (user.role !== 'super_admin' || !override) {
      throw ce_err('not_eligible', blocked.length + ' student(s) are not eligible yet: ' + blocked.map(function (sid) { return sid + ' (' + el.students[sid].reasons.join(', ') + ')'; }).join('; ') + '.');
    }
    if (blocked.some(function (sid) { return el.students[sid].enrol_status === 'dropped'; })) throw ce_err('validation', 'Dropped-out students cannot get a certificate.');
  }
  var s = ce_settingsMap(P);
  if (!s.public_site_url && p.site_url && /^https:\/\//.test(String(p.site_url))) {
    var row0 = P.store.all('Settings').filter(function (r) { return r.key === 'public_site_url'; })[0];
    if (row0) P.store.update('Settings', row0, { value: String(p.site_url) }); else P.store.insert('Settings', { key: 'public_site_url', value: String(p.site_url) });
  }
  var prefix = String(s.certificate_prefix || 'CERT').trim();
  var year = ce_localToday(P).slice(0, 4);
  var stem = prefix + '/' + year + '/';
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (x) { students[x.id] = x; });
  var project = ce_find(P, 'Projects', b.project_id) || {};
  var out = [];
  ids.forEach(function (sid) {
    var cur = ce_live(P.store.all('Certificates')).filter(function (c) { return String(c.batch_id) === String(b.id) && String(c.student_id) === sid && c.status !== 'Revoked'; })[0];
    if (cur) { out.push(cur); return; }
    var n = P.store.all('Certificates').filter(function (c) { return String(c.cert_no).indexOf(stem) === 0; }).length + 1;
    var e = el.students[sid];
    var row = {
      id: P.store.nextId('CRT'), cert_no: stem + ce_pad(n, 5), verify_code: ce_verifyCode(P), student_id: sid, batch_id: b.id, centre_id: b.centre_id,
      course_id: b.course_id, project_id: b.project_id, student_name: (students[sid] || {}).name || '', guardian_name: (students[sid] || {}).guardian_name || '',
      course_name: course.name || '', start_date: b.start_date, end_date: b.end_date || '', attendance_pct: e.pct === null ? '' : e.pct,
      grade: e.final ? e.final.grade : '', result: e.final ? e.final.result : (e.completed ? 'Completed' : ''),
      issued_on: ce_localToday(P), issued_by: user.email, file_id: '', status: 'Issued', revoked_reason: '',
      override_reason: e.eligible ? '' : override + ' | Not met: ' + e.reasons.join(', '), project_code: project.code || ''
    };
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    P.store.insert('Certificates', row);
    ce_audit(P, user.email, 'issue', 'certificates', row.id, 'Certificate ' + row.cert_no + ' issued to ' + row.student_name + ' (' + b.code + ')' + (row.override_reason ? ' WITH OVERRIDE' : ''));
    out.push(row);
  });
  return { certificates: out.map(function (c) { return ce_certRender(P, c, p.site_url); }) };
}

function ce_certFor(P, user, id) {
  var c = ce_find(P, 'Certificates', id);
  if (!c) throw ce_err('not_found', 'Certificate not found.');
  ce_batchFor(P, user, c.batch_id, 'view');
  return c;
}

/** Everything needed to print a certificate (the HTML is built in the browser). */
function ce_certRender(P, c, siteUrl) {
  var s = ce_settingsMap(P);
  var course = ce_find(P, 'Courses', c.course_id) || {};
  var centre = ce_find(P, 'Centres', c.centre_id) || {};
  var project = ce_find(P, 'Projects', c.project_id) || {};
  var base = String(s.public_site_url || siteUrl || '');
  if (base && !/\/$/.test(base)) base += '/';
  var url = (base || '') + 'verify.html?c=' + c.verify_code;
  return {
    id: c.id, cert_no: c.cert_no, verify_code: c.verify_code, verify_url: url, qr: 'data:image/png;base64,' + ce_qrPngBase64(url, 5),
    student_name: c.student_name, guardian_name: c.guardian_name, course_name: c.course_name || course.name,
    hours: Number(course.duration_days || 0) * Number(course.hours_per_day || 0) || '', duration_days: course.duration_days || '',
    start_date: c.start_date, end_date: c.end_date, attendance_pct: c.attendance_pct, grade: c.grade, result: c.result,
    centre_name: centre.name || '', district: centre.district || '', project_name: project.name || '', funder: project.funder || '',
    issued_on: c.issued_on, status: c.status, file_id: c.file_id,
    org: { name: s.org_name, tagline: s.org_tagline, address: s.org_address, website: s.org_website, phone: s.org_phone, email: s.org_email,
      signatory_name: s.signatory_name, signatory_designation: s.signatory_designation }
  };
}

function ce_certData(P, user, p) {
  ce_require(P, user, 'assessments', 'view');
  return ce_certRender(P, ce_certFor(P, user, p.certificate_id), p.site_url);
}

/** p: { certificate_id, html } — store the PDF in Drive (Centres/X/Batches/Y/Certificates). */
function ce_certFile(P, user, p) {
  ce_require(P, user, 'assessments', 'create');
  var c = ce_certFor(P, user, p.certificate_id);
  if (c.status === 'Revoked') throw ce_err('validation', 'This certificate was revoked.');
  var html = String(p.html || '');
  if (html.length < 300) throw ce_err('validation', 'Certificate content missing.');
  if (html.length > 5000000) throw ce_err('validation', 'Certificate is too large.');
  var b = ce_find(P, 'Batches', c.batch_id) || {};
  var centre = ce_find(P, 'Centres', c.centre_id) || {};
  var fileId = P.drive.saveHtmlAsPdf(['Centres', centre.code || 'NA', 'Batches', b.code || c.batch_id, 'Certificates'], String(c.cert_no).replace(/\//g, '-') + ' ' + c.student_name + '.pdf', html);
  P.store.update('Certificates', c, { file_id: fileId || '', updated_at: P.now(), updated_by: user.email });
  return ce_clean(ce_find(P, 'Certificates', c.id));
}

function ce_certDownload(P, user, p) {
  ce_require(P, user, 'assessments', 'view');
  var c = ce_certFor(P, user, p.certificate_id);
  if (user.role === 'viewer' && !ce_true(user.can_download_reports)) throw ce_err('forbidden', 'Your account cannot download files.');
  if (!c.file_id) throw ce_err('not_found', 'No PDF stored for this certificate yet.');
  return { name: String(c.cert_no).replace(/\//g, '-') + '.pdf', mime: 'application/pdf', data: P.drive.readFile(c.file_id) };
}

function ce_certRevoke(P, user, p) {
  if (user.role !== 'super_admin') ce_require(P, user, 'assessments', 'delete');
  var c = ce_certFor(P, user, p.certificate_id);
  var reason = String(p.reason || '').trim();
  if (!reason) throw ce_err('validation', 'Give the reason for revoking.');
  if (c.status === 'Revoked') return ce_clean(c);
  P.store.update('Certificates', c, { status: 'Revoked', revoked_reason: reason, updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'revoke', 'certificates', c.id, 'Certificate ' + c.cert_no + ' revoked: ' + reason);
  return ce_clean(ce_find(P, 'Certificates', c.id));
}

/** Certificate register across batches the user can see. p: { batch_id?, q? } */
function ce_certList(P, user, p) {
  ce_require(P, user, 'assessments', 'view');
  var batches = {};
  ce_live(P.store.all('Batches')).forEach(function (b) { if (ce_inScope(P, user, CE_ENTITIES.batches, b)) batches[b.id] = b; });
  var q = String(p.q || '').toLowerCase().trim();
  return ce_live(P.store.all('Certificates')).filter(function (c) {
    if (!batches[c.batch_id]) return false;
    if (p.batch_id && String(c.batch_id) !== String(p.batch_id)) return false;
    return !q || [c.cert_no, c.student_name, c.verify_code, c.course_name].join(' ').toLowerCase().indexOf(q) !== -1;
  }).map(function (c) { var r = ce_clean(c); r.batch_code = batches[c.batch_id].code; return r; })
    .sort(function (a, b) { return String(b.cert_no).localeCompare(String(a.cert_no)); });
}

/** Public check (no sign-in) by verification code. Shows only what is printed on the certificate. */
function ce_publicVerify(P, p) {
  var code = String(p.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  var s = ce_settingsMap(P);
  if (code.length !== 10) return { found: false, org: s.org_name };
  var c = ce_live(P.store.all('Certificates')).filter(function (x) { return x.verify_code === code; })[0];
  if (!c) return { found: false, org: s.org_name };
  var centre = ce_find(P, 'Centres', c.centre_id) || {};
  return {
    found: true, valid: c.status !== 'Revoked', status: c.status, cert_no: c.cert_no, student_name: c.student_name, course_name: c.course_name,
    start_date: c.start_date, end_date: c.end_date, centre: centre.name || '', district: centre.district || '', grade: c.grade, issued_on: c.issued_on,
    org: s.org_name, org_website: s.org_website
  };
}

/* ---------- QR code (byte mode, error correction M, versions 1–10) + PNG ---------- */
// [ec codewords per block, blocks in group 1, data codewords each, blocks in group 2, data codewords each]
var CE_QR_M = [null, [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
  [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
var CE_QR_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

function ce_gfMul(x, y) {
  var z = 0;
  for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
  return z & 0xFF;
}
function ce_rsDivisor(degree) {
  var r = [];
  for (var i = 0; i < degree - 1; i++) r.push(0);
  r.push(1);
  var root = 1;
  for (i = 0; i < degree; i++) {
    for (var j = 0; j < r.length; j++) { r[j] = ce_gfMul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    root = ce_gfMul(root, 0x02);
  }
  return r;
}
function ce_rsRemainder(data, div) {
  var r = div.map(function () { return 0; });
  data.forEach(function (b) {
    var f = b ^ r.shift();
    r.push(0);
    div.forEach(function (c, i) { r[i] ^= ce_gfMul(c, f); });
  });
  return r;
}
function ce_utf8(str) {
  var out = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) { c = 0x10000 + ((c - 0xD800) << 10) + (str.charCodeAt(++i) - 0xDC00); }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

/** Returns a square matrix of booleans (true = dark). */
function ce_qrMatrix(text) {
  var bytes = ce_utf8(String(text)), ver, spec, dataCw, ccBits;
  for (ver = 1; ver <= 10; ver++) {
    spec = CE_QR_M[ver];
    dataCw = spec[1] * spec[2] + spec[3] * spec[4];
    ccBits = ver < 10 ? 8 : 16;
    if (4 + ccBits + bytes.length * 8 <= dataCw * 8) break;
  }
  if (ver > 10) throw ce_err('validation', 'Text is too long for a QR code.');
  var bits = [];
  var put = function (v, n) { for (var i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4); put(bytes.length, ccBits);
  bytes.forEach(function (b) { put(b, 8); });
  var cap = dataCw * 8;
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  for (var pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);
  var data = [];
  for (var i = 0; i < bits.length; i += 8) { var v = 0; for (var j = 0; j < 8; j++) v = (v << 1) | bits[i + j]; data.push(v); }

  var div = ce_rsDivisor(spec[0]), blocks = [], k = 0;
  for (i = 0; i < spec[1] + spec[3]; i++) {
    var len = i < spec[1] ? spec[2] : spec[4];
    var d = data.slice(k, k + len); k += len;
    blocks.push({ d: d, e: ce_rsRemainder(d, div) });
  }
  var all = [], maxLen = Math.max(spec[2], spec[4]);
  for (i = 0; i < maxLen; i++) blocks.forEach(function (b) { if (i < b.d.length) all.push(b.d[i]); });
  for (i = 0; i < spec[0]; i++) blocks.forEach(function (b) { all.push(b.e[i]); });

  var size = ver * 4 + 17, m = [], fn = [];
  for (i = 0; i < size; i++) { m.push([]); fn.push([]); for (j = 0; j < size; j++) { m[i].push(false); fn[i].push(false); } }
  var set = function (x, y, dark) { m[y][x] = !!dark; fn[y][x] = true; };
  for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  var finder = function (x, y) {
    for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
      var dist = Math.max(Math.abs(dx), Math.abs(dy)), xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, dist !== 2 && dist !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  var al = CE_QR_ALIGN[ver], na = al.length;
  for (i = 0; i < na; i++) for (j = 0; j < na; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
    for (var ady = -2; ady <= 2; ady++) for (var adx = -2; adx <= 2; adx++) set(al[i] + adx, al[j] + ady, Math.max(Math.abs(adx), Math.abs(ady)) !== 1);
  }
  var drawFormat = function (mask) {
    var dat = (0 << 3) | mask, rem = dat; // ECC level M = 00
    for (var q = 0; q < 10; q++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    var f = ((dat << 10) | rem) ^ 0x5412;
    var bit = function (n) { return ((f >>> n) & 1) === 1; };
    for (q = 0; q <= 5; q++) set(8, q, bit(q));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (q = 9; q < 15; q++) set(14 - q, 8, bit(q));
    for (q = 0; q < 8; q++) set(size - 1 - q, 8, bit(q));
    for (q = 8; q < 15; q++) set(8, size - 15 + q, bit(q));
    set(8, size - 8, true);
  };
  drawFormat(0);
  if (ver >= 7) {
    var rem = ver;
    for (i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    var vb = (ver << 12) | rem;
    for (i = 0; i < 18; i++) {
      var bt = ((vb >>> i) & 1) === 1, a = size - 11 + (i % 3), b2 = Math.floor(i / 3);
      set(a, b2, bt); set(b2, a, bt);
    }
  }
  // data bits in the zig-zag order
  var bi = 0;
  for (var right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (var vert = 0; vert < size; vert++) for (j = 0; j < 2; j++) {
      var x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;
      if (!fn[y][x] && bi < all.length * 8) { m[y][x] = ((all[bi >>> 3] >>> (7 - (bi & 7))) & 1) === 1; bi++; }
    }
  }
  var maskFn = [
    function (x, y) { return (x + y) % 2 === 0; }, function (x, y) { return y % 2 === 0; }, function (x) { return x % 3 === 0; },
    function (x, y) { return (x + y) % 3 === 0; }, function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; },
    function (x, y) { return x * y % 2 + x * y % 3 === 0; }, function (x, y) { return (x * y % 2 + x * y % 3) % 2 === 0; },
    function (x, y) { return ((x + y) % 2 + x * y % 3) % 2 === 0; }
  ];
  var applyMask = function (mk) {
    for (var yy = 0; yy < size; yy++) for (var xx = 0; xx < size; xx++) if (!fn[yy][xx] && maskFn[mk](xx, yy)) m[yy][xx] = !m[yy][xx];
  };
  var penalty = function () {
    var pen = 0, dark = 0, yy, xx;
    for (yy = 0; yy < size; yy++) {
      var runR = 1, runC = 1;
      for (xx = 0; xx < size; xx++) {
        if (m[yy][xx]) dark++;
        if (xx > 0) {
          if (m[yy][xx] === m[yy][xx - 1]) { runR++; if (runR === 5) pen += 3; else if (runR > 5) pen++; } else runR = 1;
          if (m[xx][yy] === m[xx - 1][yy]) { runC++; if (runC === 5) pen += 3; else if (runC > 5) pen++; } else runC = 1;
        }
        if (xx > 0 && yy > 0 && m[yy][xx] === m[yy][xx - 1] && m[yy][xx] === m[yy - 1][xx] && m[yy][xx] === m[yy - 1][xx - 1]) pen += 3;
      }
    }
    var total = size * size;
    pen += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
    return pen;
  };
  var best = 0, bestPen = Infinity;
  for (var mk = 0; mk < 8; mk++) {
    applyMask(mk); drawFormat(mk);
    var pn = penalty();
    if (pn < bestPen) { bestPen = pn; best = mk; }
    applyMask(mk); // undo
  }
  applyMask(best); drawFormat(best);
  return m;
}

var CE_CRC_TABLE = null;
function ce_crc32(bytes, start, end) {
  if (!CE_CRC_TABLE) {
    CE_CRC_TABLE = [];
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CE_CRC_TABLE.push(c >>> 0); }
  }
  var crc = 0xFFFFFFFF;
  for (var i = start; i < end; i++) crc = CE_CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
var CE_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function ce_base64(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += CE_B64.charAt(a >> 2) + CE_B64.charAt(((a & 3) << 4) | (b >> 4)) +
      (i + 1 < bytes.length ? CE_B64.charAt(((b & 15) << 2) | (c >> 6)) : '=') + (i + 2 < bytes.length ? CE_B64.charAt(c & 63) : '=');
  }
  return out;
}

/** 1-bit greyscale PNG of the QR code, `scale` pixels per module, 4-module quiet zone. Returns base64. */
function ce_qrPngBase64(text, scale) {
  var m = ce_qrMatrix(text), n = m.length, s = scale || 4, quiet = 4;
  var w = (n + quiet * 2) * s, rowBytes = Math.ceil(w / 8);
  var raw = [];
  for (var py = 0; py < w; py++) {
    raw.push(0); // filter: none
    var my = Math.floor(py / s) - quiet;
    for (var bx = 0; bx < rowBytes; bx++) {
      var byte = 0;
      for (var bit = 0; bit < 8; bit++) {
        var px = bx * 8 + bit, mx = Math.floor(px / s) - quiet;
        var dark = px < w && my >= 0 && my < n && mx >= 0 && mx < n && m[my][mx];
        byte = (byte << 1) | (dark ? 0 : 1);
      }
      raw.push(byte);
    }
  }
  // zlib stream with stored (uncompressed) blocks
  var z = [0x78, 0x01];
  for (var off = 0; off < raw.length || off === 0; off += 65535) {
    var len = Math.min(65535, raw.length - off), last = off + len >= raw.length;
    z.push(last ? 1 : 0, len & 0xFF, len >> 8, (~len) & 0xFF, ((~len) >> 8) & 0xFF);
    for (var q = 0; q < len; q++) z.push(raw[off + q]);
    if (last) break;
  }
  var a1 = 1, a2 = 0;
  for (q = 0; q < raw.length; q++) { a1 = (a1 + raw[q]) % 65521; a2 = (a2 + a1) % 65521; }
  z.push((a2 >> 8) & 0xFF, a2 & 0xFF, (a1 >> 8) & 0xFF, a1 & 0xFF);
  var png = [137, 80, 78, 71, 13, 10, 26, 10];
  var u32 = function (v) { return [(v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF]; };
  var chunk = function (type, body) {
    var start = png.length + 4;
    png.push.apply(png, u32(body.length));
    for (var t = 0; t < 4; t++) png.push(type.charCodeAt(t));
    for (t = 0; t < body.length; t++) png.push(body[t]);
    png.push.apply(png, u32(ce_crc32(png, start, png.length)));
  };
  chunk('IHDR', u32(w).concat(u32(w), [1, 0, 0, 0, 0]));
  chunk('IDAT', z);
  chunk('IEND', []);
  return ce_base64(png);
}

/* ====================================================================== */
/* 2b: Messages (WhatsApp click-to-send, email), templates, staff inbox   */
/* ====================================================================== */
var CE_MSG_CHANNELS = ['whatsapp', 'email'];
var CE_MSG_MAX = 300; // recipients per send
var CE_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function ce_fmtDay(d) {
  var m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Number(m[3]) + ' ' + CE_MONTHS_SHORT[Number(m[2]) - 1] + ' ' + m[1] : String(d || '');
}

CE_HOOKS.templates = {
  validate: function (P, user, merged, current, isNew, data) {
    var ch = String(merged.channel || 'Any');
    if (['Any', 'WhatsApp', 'Email'].indexOf(ch) === -1) throw ce_err('validation', 'Channel must be Any, WhatsApp or Email.');
    data.channel = ch;
    if (String(merged.body || '').length > 4000) throw ce_err('validation', 'Message is too long (4000 characters at most).');
    if (isNew && merged.active === undefined) data.active = true;
  }
};

CE_HOOKS.announcements = {
  validate: function (P, user, merged, current, isNew, data) {
    if (['super_admin', 'founder_ceo', 'centre_manager'].indexOf(user.role) === -1) throw ce_err('forbidden', 'Only a Super Admin, the Founder & CEO or a Centre Manager can post announcements.');
    var aud = String(merged.audience || 'all');
    if (['all', 'role', 'centre'].indexOf(aud) === -1) throw ce_err('validation', 'Choose who should see it.');
    data.audience = aud;
    if (aud === 'role' && !CE_ROLES.some(function (r) { return r.key === merged.audience_value; })) throw ce_err('validation', 'Choose a role.');
    if (aud === 'centre' && !ce_find(P, 'Centres', merged.audience_value)) throw ce_err('validation', 'Choose a centre.');
    if (user.role === 'centre_manager') {
      var mine = ce_ids(user.centre_ids);
      if (aud !== 'centre' || (mine.length && mine.indexOf(String(merged.audience_value)) === -1)) throw ce_err('forbidden', 'Centre Managers can post only to their own centre.');
    }
    if (merged.expires_on && isNaN(ce_dateToUTC(merged.expires_on))) throw ce_err('validation', 'Expiry date is not valid.');
    if (String(merged.body || '').length > 5000) throw ce_err('validation', 'Announcement is too long.');
  }
};

/** Phone → digits with country code (India by default), for wa.me links. */
function ce_waNumber(phone) {
  var d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 && d.length <= 15 ? d : '';
}

/** Collect recipients. p.audience: { type: batch|students|enquiries|staff|person, ... } */
function ce_msgRecipients(P, user, aud) {
  aud = aud || {};
  var out = [];
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s; });
  var addStudent = function (s, who, batch) {
    if (who !== 'guardians') out.push({ to_type: 'student', to_id: s.id, name: s.name, phone: s.phone, email: s.email, student: s, batch: batch });
    if (who !== 'students') out.push({ to_type: 'guardian', to_id: s.id, name: s.guardian_name || ('Guardian of ' + s.name), phone: s.guardian_phone, email: '', student: s, batch: batch });
  };
  if (aud.type === 'batch') {
    var b = ce_batchFor(P, user, aud.batch_id, 'view');
    ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && x.status !== 'removed' && (aud.include_dropped || x.status !== 'dropped'); })
      .forEach(function (x) { if (students[x.student_id]) addStudent(students[x.student_id], aud.who || 'students', b); });
  } else if (aud.type === 'students') {
    ce_require(P, user, 'students', 'view');
    (aud.ids || []).forEach(function (id) {
      var s = students[id];
      if (!s || !ce_inScope(P, user, CE_ENTITIES.students, s)) throw ce_err('not_found', 'Student ' + id + ' not found.');
      addStudent(s, aud.who || 'students', aud.batch_id ? ce_find(P, 'Batches', aud.batch_id) : null);
    });
  } else if (aud.type === 'enquiries') {
    ce_require(P, user, 'enquiries', 'view');
    var finals = ce_enquiryStages(P).filter(function (s) { return s.final; }).map(function (s) { return s.value; });
    ce_live(P.store.all('Enquiries')).forEach(function (e) {
      if (!ce_inScope(P, user, CE_ENTITIES.enquiries, e)) return;
      if (aud.ids && aud.ids.length) { if (aud.ids.indexOf(e.id) === -1) return; }
      else {
        if (aud.stage ? e.stage !== aud.stage : finals.indexOf(e.stage) !== -1) return;
        if (aud.centre_id && String(e.centre_pref_id) !== String(aud.centre_id)) return;
      }
      out.push({ to_type: 'enquiry', to_id: e.id, name: e.name, phone: e.phone, email: e.email, enquiry: e });
    });
  } else if (aud.type === 'staff') {
    if (['super_admin', 'founder_ceo', 'centre_manager'].indexOf(user.role) === -1) throw ce_err('forbidden', 'Only a Super Admin, the Founder & CEO or a Centre Manager can message staff in bulk.');
    var mine = ce_ids(user.centre_ids);
    ce_live(P.store.all('Users')).forEach(function (u) {
      if (!ce_true(u.active) || String(u.id) === String(user.id)) return;
      if (aud.role && u.role !== aud.role) return;
      var uc = ce_ids(u.centre_ids);
      if (aud.centre_id && uc.indexOf(String(aud.centre_id)) === -1) return;
      if (user.role === 'centre_manager' && mine.length && !uc.some(function (c) { return mine.indexOf(c) !== -1; })) return;
      out.push({ to_type: 'user', to_id: u.id, name: u.name, phone: u.phone, email: u.email, user: u });
    });
  } else throw ce_err('validation', 'Choose who to send to.');
  return out;
}

/** Values for {placeholders}. */
function ce_msgVars(P, r, extra, siteUrl) {
  var s = ce_settingsMap(P);
  var v = {
    name: r.name || '', first_name: String(r.name || '').split(' ')[0], phone: r.phone || '',
    org_name: s.org_name || '', org_phone: s.org_phone || '', org_email: s.org_email || '', org_address: s.org_address || '', org_website: s.org_website || '',
    today: ce_fmtDay(ce_localToday(P))
  };
  if (r.student) { v.student_name = r.student.name; v.guardian_name = r.student.guardian_name || ''; v.student_id = r.student.id; }
  if (r.enquiry) { v.student_name = r.enquiry.name; v.next_followup = ce_fmtDay(r.enquiry.next_followup_date); }
  var b = r.batch;
  if (!b && r.student) {
    var enr = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.student_id) === String(r.student.id) && x.status !== 'removed'; })
      .map(function (x) { return ce_find(P, 'Batches', x.batch_id); }).filter(Boolean).sort(function (a, c) { return String(c.start_date).localeCompare(String(a.start_date)); });
    b = enr[0] || null;
  }
  if (b) {
    var course = ce_find(P, 'Courses', b.course_id) || {}, centre = ce_find(P, 'Centres', b.centre_id) || {};
    var today = ce_localToday(P);
    var next = ce_live(P.store.all('Sessions')).filter(function (x) { return String(x.batch_id) === String(b.id) && x.status !== 'Cancelled' && x.date >= today; })
      .sort(function (a, c) { return String(a.date).localeCompare(String(c.date)); })[0];
    v.batch_code = b.code; v.course = course.name || ''; v.centre = centre.name || ''; v.centre_address = centre.address || centre.name || '';
    v.venue = b.venue || centre.name || ''; v.start_date = ce_fmtDay(b.start_date); v.end_date = ce_fmtDay(b.end_date);
    v.start_time = b.start_time || ''; v.end_time = b.end_time || ''; v.next_class_date = next ? ce_fmtDay(next.date) : '';
    var fbl = ce_live(P.store.all('FeedbackLinks')).filter(function (l) { return String(l.batch_id) === String(b.id) && l.status === 'open'; })
      .sort(function (a, c) { return String(c.created_at).localeCompare(String(a.created_at)); })[0];
    if (fbl) v.feedback_link = ce_fbLinkUrl(P, fbl.code, siteUrl);
    if (r.student) {
      var fa = ce_live(P.store.all('StudentFees')).filter(function (f) { return String(f.batch_id) === String(b.id) && String(f.student_id) === String(r.student.id) && f.status !== 'cancelled'; })[0];
      if (fa) { var fs = ce_feeStatus(P, fa, ce_localToday(P)); v.fee_balance = '₹' + fs.balance; v.fee_due = '₹' + (fs.overdue || fs.next_due_amount); v.fee_due_date = fs.next_due_date ? ce_fmtDay(fs.next_due_date) : ''; }
    }
    if (r.student) {
      var cert = ce_live(P.store.all('Certificates')).filter(function (c) { return String(c.batch_id) === String(b.id) && String(c.student_id) === String(r.student.id) && c.status !== 'Revoked'; })[0];
      if (cert) { v.cert_no = cert.cert_no; v.grade = cert.grade; v.verify_url = ce_fbLinkUrl(P, '', siteUrl).replace('feedback.html?c=', 'verify.html?c=' + cert.verify_code); }
      var fin = ce_finalResults(P, b.id).results[r.student.id];
      if (fin) { v.result = fin.result; if (!v.grade) v.grade = fin.grade; v.score = fin.pct === null ? '' : fin.pct + '%'; }
    }
  }
  Object.keys(extra || {}).forEach(function (k) { if (extra[k] !== undefined && extra[k] !== null && String(extra[k]) !== '') v[k] = String(extra[k]); });
  return v;
}
function ce_msgRender(text, vars) {
  var missing = [];
  var out = String(text || '').replace(/\{(\w+)\}/g, function (m, k) {
    if (vars[k] !== undefined && vars[k] !== '') return vars[k];
    if (missing.indexOf(k) === -1) missing.push(k);
    return m;
  });
  return { text: out, missing: missing };
}

function ce_msgBuild(P, user, p) {
  ce_require(P, user, 'messaging', 'create');
  var channel = String(p.channel || '');
  if (CE_MSG_CHANNELS.indexOf(channel) === -1) throw ce_err('validation', 'Choose WhatsApp or email.');
  var tpl = p.template_id ? ce_find(P, 'MessageTemplates', p.template_id) : null;
  var body = String(p.body !== undefined && p.body !== '' ? p.body : (tpl ? tpl.body : '')).trim();
  var subject = String(p.subject !== undefined && p.subject !== '' ? p.subject : (tpl ? tpl.subject : '')).trim();
  if (!body) throw ce_err('validation', 'Write the message.');
  if (channel === 'email' && !subject) throw ce_err('validation', 'Email needs a subject.');
  var rec = ce_msgRecipients(P, user, p.audience);
  var items = [], skipped = [], seen = {};
  rec.forEach(function (r) {
    var addr = channel === 'whatsapp' ? ce_waNumber(r.phone) : String(r.email || '').trim().toLowerCase();
    if (!addr || (channel === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr))) { skipped.push({ name: r.name, to_type: r.to_type, reason: channel === 'whatsapp' ? 'No valid mobile number' : 'No email address' }); return; }
    if (seen[addr]) { skipped.push({ name: r.name, to_type: r.to_type, reason: 'Same ' + (channel === 'whatsapp' ? 'number' : 'email') + ' as ' + seen[addr] }); return; }
    seen[addr] = r.name;
    var vars = ce_msgVars(P, r, p.vars, p.site_url);
    var b = ce_msgRender(body, vars), sj = ce_msgRender(subject, vars);
    items.push({ to_type: r.to_type, to_id: r.to_id, name: r.name, address: addr, subject: sj.text, body: b.text,
      missing: b.missing.concat(sj.missing.filter(function (k) { return b.missing.indexOf(k) === -1; })), batch_id: r.batch ? r.batch.id : (p.audience && p.audience.batch_id) || '' });
  });
  if (items.length > CE_MSG_MAX) throw ce_err('validation', 'Too many recipients (' + items.length + '). Send to at most ' + CE_MSG_MAX + ' at a time.');
  return { channel: channel, template: tpl, items: items, skipped: skipped };
}

function ce_msgPreview(P, user, p) {
  var x = ce_msgBuild(P, user, p);
  return { channel: x.channel, items: x.items, skipped: x.skipped, email_quota: x.channel === 'email' && P.mail ? P.mail.quota() : null };
}

/** Creates the message log. Email is sent now; WhatsApp messages are "prepared" and opened one by one in WhatsApp. */
function ce_msgSend(P, user, p) {
  var x = ce_msgBuild(P, user, p);
  if (!x.items.length) throw ce_err('validation', 'Nobody to send to: ' + (x.skipped.length ? x.skipped.length + ' recipient(s) have no ' + (x.channel === 'whatsapp' ? 'mobile number.' : 'email address.') : 'the list is empty.'));
  if (x.channel === 'email') {
    if (!P.mail) throw ce_err('unavailable', 'Email is not set up on this server.');
    var q = P.mail.quota();
    if (x.items.length > q) throw ce_err('quota', 'Google allows ' + q + ' more email(s) today; this needs ' + x.items.length + '. Send the rest tomorrow or use WhatsApp.');
  }
  var s = ce_settingsMap(P);
  var campaign = 'C' + String(P.uuid()).replace(/[^0-9a-z]/gi, '').slice(0, 10);
  var rows = x.items.map(function (it) {
    var row = { id: P.store.nextId('MSG'), channel: x.channel, template_id: x.template ? x.template.id : '', to_type: it.to_type, to_id: it.to_id, to_name: it.name,
      to_address: it.address, subject: it.subject, body: it.body, status: 'prepared', batch_id: it.batch_id || '', campaign_id: campaign, sent_at: '', opened_at: '', error: '' };
    if (x.channel === 'email') {
      try {
        P.mail.send({ to: it.address, subject: it.subject, body: it.body, name: s.org_name || 'CohortEngine', replyTo: s.org_email || '' });
        row.status = 'sent'; row.sent_at = P.now();
      } catch (e) { row.status = 'failed'; row.error = String(e.message || e).slice(0, 300); }
    }
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    return row;
  });
  P.store.insertMany('Messages', rows);
  var sent = rows.filter(function (r) { return r.status === 'sent'; }).length;
  ce_audit(P, user.email, 'message', 'messages', campaign, (x.channel === 'email' ? 'Emailed ' + sent + ' of ' + rows.length : 'Prepared ' + rows.length + ' WhatsApp message(s)') + (x.template ? ' (' + x.template.name + ')' : ''));
  return { campaign_id: campaign, channel: x.channel, items: rows.map(ce_clean), skipped: x.skipped };
}

function ce_msgVisible(P, user, m) {
  if (user.role === 'super_admin' || String(m.created_by).toLowerCase() === String(user.email).toLowerCase()) return true;
  if (m.batch_id) { var b = ce_find(P, 'Batches', m.batch_id); if (b && ce_inScope(P, user, CE_ENTITIES.batches, b)) return true; }
  if (m.to_type === 'student' || m.to_type === 'guardian') { var s = ce_find(P, 'Students', m.to_id); return !!s && ce_can(P, user, 'students', 'view') && ce_inScope(P, user, CE_ENTITIES.students, s); }
  if (m.to_type === 'enquiry') { var e = ce_find(P, 'Enquiries', m.to_id); return !!e && ce_can(P, user, 'enquiries', 'view') && ce_inScope(P, user, CE_ENTITIES.enquiries, e); }
  return user.role === 'centre_manager' && m.to_type === 'user';
}

/** p: { message_id, status: opened|sent|failed } — WhatsApp progress. */
function ce_msgMark(P, user, p) {
  ce_require(P, user, 'messaging', 'create');
  var m = ce_find(P, 'Messages', p.message_id);
  if (!m || !ce_msgVisible(P, user, m)) throw ce_err('not_found', 'Message not found.');
  if (m.channel !== 'whatsapp') throw ce_err('validation', 'Only WhatsApp messages are marked by hand.');
  var st = String(p.status || '');
  if (['opened', 'sent', 'failed'].indexOf(st) === -1) throw ce_err('validation', 'Unknown status.');
  var ch = { status: st, updated_at: P.now(), updated_by: user.email };
  if (st === 'opened' && !m.opened_at) ch.opened_at = P.now();
  if (st === 'sent') { ch.sent_at = P.now(); if (!m.opened_at) ch.opened_at = ch.sent_at; }
  P.store.update('Messages', m, ch);
  return ce_clean(ce_find(P, 'Messages', m.id));
}

/** Message history. p: { to_type, to_id, batch_id, campaign_id, channel, q, limit } */
function ce_msgLog(P, user, p) {
  ce_require(P, user, 'messaging', 'view');
  var q = String(p.q || '').toLowerCase();
  var list = ce_live(P.store.all('Messages')).filter(function (m) {
    if (p.to_id && (String(m.to_id) !== String(p.to_id) || (p.to_type && m.to_type !== p.to_type && !(p.to_type === 'student' && m.to_type === 'guardian')))) return false;
    if (p.batch_id && String(m.batch_id) !== String(p.batch_id)) return false;
    if (p.campaign_id && m.campaign_id !== p.campaign_id) return false;
    if (p.channel && m.channel !== p.channel) return false;
    if (q && [m.to_name, m.to_address, m.subject, m.body].join(' ').toLowerCase().indexOf(q) === -1) return false;
    return ce_msgVisible(P, user, m);
  }).sort(function (a, c) { return String(c.created_at).localeCompare(String(a.created_at)); });
  return list.slice(0, Math.min(Number(p.limit) || 500, 2000)).map(ce_clean);
}

/* ---------- Staff inbox (announcements) ---------- */
function ce_annVisible(P, user, a) {
  if (user.role === 'super_admin' || String(a.created_by).toLowerCase() === String(user.email).toLowerCase()) return true;
  if (a.expires_on && a.expires_on < ce_localToday(P)) return false;
  if (a.audience === 'all') return true;
  if (a.audience === 'role') return a.audience_value === user.role;
  if (a.audience === 'centre') { var mine = ce_ids(user.centre_ids); return !mine.length || mine.indexOf(String(a.audience_value)) !== -1; }
  return false;
}
function ce_annList(P, user) {
  var reads = {};
  ce_live(P.store.all('AnnouncementReads')).forEach(function (r) { if (String(r.user_id) === String(user.id)) reads[r.announcement_id] = r.read_at; });
  var users = {};
  ce_live(P.store.all('Users')).forEach(function (u) { users[String(u.email).toLowerCase()] = u.name; });
  var today = ce_localToday(P);
  return ce_live(P.store.all('Announcements')).filter(function (a) { return ce_annVisible(P, user, a); }).map(function (a) {
    var r = ce_clean(a);
    r.read_at = reads[a.id] || ''; r.author = users[String(a.created_by).toLowerCase()] || a.created_by;
    r.expired = !!(a.expires_on && a.expires_on < today);
    r.can_edit = user.role === 'super_admin' || String(a.created_by).toLowerCase() === String(user.email).toLowerCase();
    return r;
  }).sort(function (a, c) { return (ce_true(c.pinned) - ce_true(a.pinned)) || String(c.created_at).localeCompare(String(a.created_at)); });
}
function ce_annRead(P, user, p) {
  var a = ce_find(P, 'Announcements', p.id);
  if (!a || !ce_annVisible(P, user, a)) throw ce_err('not_found', 'Announcement not found.');
  var have = ce_live(P.store.all('AnnouncementReads')).some(function (r) { return String(r.user_id) === String(user.id) && String(r.announcement_id) === String(a.id); });
  if (!have) {
    var row = { id: P.store.nextId('ANR'), announcement_id: a.id, user_id: user.id, read_at: P.now() };
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    P.store.insert('AnnouncementReads', row);
  }
  return ce_annList(P, user);
}
function ce_annUnread(P, user) {
  var reads = {};
  ce_live(P.store.all('AnnouncementReads')).forEach(function (r) { if (String(r.user_id) === String(user.id)) reads[r.announcement_id] = true; });
  var today = ce_localToday(P);
  return ce_live(P.store.all('Announcements')).filter(function (a) {
    return !reads[a.id] && String(a.created_by).toLowerCase() !== String(user.email).toLowerCase() && !(a.expires_on && a.expires_on < today) && ce_annVisible(P, user, a);
  }).length;
}

/* ====================================================================== */
/* 2c: Automatic alerts (run hourly by a trigger, or on demand)           */
/* Each alert becomes a Task for the responsible person (optionally also  */
/* an email to them); absences can also prepare WhatsApp messages.        */
/* ====================================================================== */
var CE_ALERT_RULES = [
  { key: 'absent_streak', name: 'Student absent several days in a row', params: { days: '2', whatsapp: 'yes', email: 'no' },
    help: 'Task for the batch trainer to call the student. With WhatsApp on, a message to the student (and guardian) is prepared using the "Absent today" template.' },
  { key: 'report_missing', name: 'Daily report not submitted', params: { time: '18:00', email: 'no' },
    help: 'After this time (IST) on a training day, the trainer gets a task to submit the day’s report.' },
  { key: 'low_attendance', name: 'Batch attendance low this week', params: { pct: '75', email: 'no' },
    help: 'Average attendance over the last 7 days (at least 3 training days) below this % — task for the Centre Manager, once a week.' },
  { key: 'followup_due', name: 'Enquiry follow-ups due', params: { time: '09:00', email: 'no' },
    help: 'Each morning after this time, every counsellor with follow-ups due gets one task listing them.' },
  { key: 'batch_ending', name: 'Batch ends soon: closing checklist', params: { days: '7', email: 'no' },
    help: 'This many days before a batch ends, the Centre Manager gets a checklist task: final assessment, certificates, Final Report, bill.' },
  { key: 'placement_followup', name: 'Placement follow-up due (3 / 6 / 12 months)', params: { email: 'no' },
    help: 'When a placed student\u2019s 3, 6 or 12-month check is due, the Placement Officer (or Centre Manager) gets a task to call and record it.' }
];
var CE_ALERT_SYSTEM = 'alerts@system';

function ce_alertConfig(P) {
  var rows = ce_live(P.store.all('AlertRules'));
  return CE_ALERT_RULES.map(function (r) {
    var row = rows.filter(function (x) { return x.key === r.key; })[0];
    var params = {};
    var saved = row ? ce_json(row.params, {}) : {};
    Object.keys(r.params).forEach(function (k) { params[k] = saved[k] !== undefined && saved[k] !== '' ? String(saved[k]) : r.params[k]; });
    return { key: r.key, name: r.name, help: r.help, active: row ? ce_true(row.active) : true, params: params, defaults: r.params, row: row || null };
  });
}

function ce_alertsSave(P, user, p) {
  if (user.role !== 'super_admin') throw ce_err('forbidden', 'Only a Super Admin can change automatic alerts.');
  var cfg = ce_alertConfig(P);
  (p.rules || []).forEach(function (r) {
    var c = cfg.filter(function (x) { return x.key === r.key; })[0];
    if (!c) throw ce_err('validation', 'Unknown alert ' + r.key + '.');
    var params = {};
    Object.keys(c.defaults).forEach(function (k) {
      var v = String(r.params && r.params[k] !== undefined ? r.params[k] : c.params[k]).trim();
      if (k === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw ce_err('validation', c.name + ': time must look like 18:00.');
      if ((k === 'days' || k === 'pct') && !(Number(v) >= 1 && Number(v) <= (k === 'pct' ? 100 : 60))) throw ce_err('validation', c.name + ': enter a sensible number.');
      if ((k === 'email' || k === 'whatsapp') && ['yes', 'no'].indexOf(v) === -1) throw ce_err('validation', c.name + ': choose yes or no.');
      params[k] = v;
    });
    var data = { active: r.active === true || r.active === 'true', params: JSON.stringify(params), updated_at: P.now(), updated_by: user.email };
    if (c.row) P.store.update('AlertRules', c.row, data);
    else {
      var row = { id: P.store.nextId('ALR'), key: c.key, last_run_at: '' };
      Object.keys(data).forEach(function (k) { row[k] = data[k]; });
      var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { if (row[k] === undefined) row[k] = st[k]; });
      P.store.insert('AlertRules', row);
    }
  });
  ce_audit(P, user.email, 'update', 'alerts', '', 'Automatic alert settings');
  return ce_alertsInfo(P, user);
}

function ce_alertsInfo(P, user) {
  if (user.role !== 'super_admin') throw ce_err('forbidden', 'Only a Super Admin can see automatic alert settings.');
  var s = ce_settingsMap(P);
  return {
    rules: ce_alertConfig(P).map(function (r) { return { key: r.key, name: r.name, help: r.help, active: r.active, params: r.params }; }),
    last_run: s.alerts_last_run || '', last_result: s.alerts_last_result || '',
    log: ce_live(P.store.all('AlertLog')).sort(function (a, c) { return String(c.fired_at).localeCompare(String(a.fired_at)); }).slice(0, 200).map(ce_clean)
  };
}

function ce_setSystemSetting(P, key, value) {
  var row = P.store.all('Settings').filter(function (r) { return r.key === key; })[0];
  if (row) P.store.update('Settings', row, { value: String(value) });
  else P.store.insert('Settings', { key: key, value: String(value) });
}

/* ---------- who is responsible ---------- */
function ce_activeUser(P, id) {
  var u = id ? ce_find(P, 'Users', id) : null;
  return u && ce_true(u.active) ? u : null;
}
function ce_trainerUser(P, trainerId) {
  var t = trainerId ? ce_find(P, 'Trainers', trainerId) : null;
  return t ? ce_activeUser(P, t.user_id) : null;
}
function ce_placementOfficer(P, centreId) {
  var po = ce_live(P.store.all('Users')).filter(function (u) { return ce_true(u.active) && u.role === 'placement_officer' && (!ce_ids(u.centre_ids).length || ce_ids(u.centre_ids).indexOf(String(centreId)) !== -1); })[0];
  return po || ce_centreManager(P, centreId);
}
function ce_centreManager(P, centreId) {
  var users = ce_live(P.store.all('Users')).filter(function (u) { return ce_true(u.active); });
  var m = users.filter(function (u) { return u.role === 'centre_manager' && ce_ids(u.centre_ids).indexOf(String(centreId)) !== -1; })[0]
    || users.filter(function (u) { return u.role === 'centre_manager' && !ce_ids(u.centre_ids).length; })[0];
  return m || users.filter(function (u) { return u.role === 'super_admin'; })[0] || null;
}

/* ---------- actions ---------- */
function ce_alertTask(P, t) {
  var row = { id: P.store.nextId('TSK'), title: t.title.slice(0, 200), description: t.description || '', assignee_user_id: t.assignee.id, centre_id: t.centre_id || '',
    due_date: t.due_date, priority: t.priority || 'Normal', status: 'To do', related_type: t.related_type || '', related_id: t.related_id || '',
    checklist: t.checklist ? JSON.stringify(t.checklist) : '', completed_at: '' };
  var st = ce_stamp(P, CE_ALERT_SYSTEM); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('Tasks', row);
  return row;
}
function ce_alertEmail(P, rule, user, title, text) {
  if (rule.params.email !== 'yes' || !P.mail || !user || !user.email) return '';
  try {
    if (P.mail.quota() < 5) return '';
    var s = ce_settingsMap(P);
    P.mail.send({ to: user.email, subject: '[CohortEngine] ' + title, body: text + '\n\nOpen your tasks: ' + (s.public_site_url || '') + 'index.html#/tasks\n\n(Automatic alert — change these in Settings → Automatic alerts.)', name: 'CohortEngine alerts' });
    return user.email;
  } catch (e) { return ''; }
}
function ce_alertLog(P, rule, key, target, summary, extra) {
  var row = { id: P.store.nextId('ALG'), rule_key: rule.key, dedupe_key: key, target_type: target.type, target_id: target.id, summary: summary,
    task_id: extra.task_id || '', message_ids: (extra.message_ids || []).join(','), emailed_to: extra.emailed_to || '', fired_at: P.now() };
  var st = ce_stamp(P, CE_ALERT_SYSTEM); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('AlertLog', row);
  return row;
}
/** Prepared WhatsApp messages (sent by hand from Messages → History). */
function ce_alertWhatsApp(P, templateName, recipients) {
  var tpl = ce_live(P.store.all('MessageTemplates')).filter(function (t) { return t.name === templateName && ce_true(t.active); })[0];
  if (!tpl) return [];
  var ids = [];
  recipients.forEach(function (r) {
    var addr = ce_waNumber(r.phone);
    if (!addr) return;
    var body = ce_msgRender(tpl.body, ce_msgVars(P, r)).text;
    var row = { id: P.store.nextId('MSG'), channel: 'whatsapp', template_id: tpl.id, to_type: r.to_type, to_id: r.to_id, to_name: r.name, to_address: addr,
      subject: tpl.subject || '', body: body, status: 'prepared', batch_id: r.batch ? r.batch.id : '', campaign_id: 'AUTO', sent_at: '', opened_at: '', error: '' };
    var st = ce_stamp(P, CE_ALERT_SYSTEM); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    P.store.insert('Messages', row);
    ids.push(row.id);
  });
  return ids;
}

function ce_addDays(date, n) { return ce_utcToDate(ce_dateToUTC(date) + n * 86400000); }
function ce_weekStart(date) { var d = new Date(ce_dateToUTC(date)); var dow = (d.getUTCDay() + 6) % 7; return ce_addDays(date, -dow); }

/**
 * Checks every active rule. opts: { dry: true } returns what would fire without saving anything.
 * Safe to run any number of times: each condition fires once (AlertLog.dedupe_key).
 */
function ce_alertsRun(P, opts) {
  opts = opts || {};
  var localNow = new Date(Date.parse(P.now()) + CE_TZ_OFFSET_MIN * 60000).toISOString();
  var today = localNow.slice(0, 10), hhmm = localNow.slice(11, 16);
  var fired = [];
  var done = {};
  ce_live(P.store.all('AlertLog')).forEach(function (l) { done[l.dedupe_key] = true; });
  var fire = function (rule, key, target, summary, act) {
    if (done[key]) return;
    done[key] = true;
    if (opts.dry) { fired.push({ rule: rule.key, summary: summary }); return; }
    var extra = act() || {};
    ce_alertLog(P, rule, key, target, summary, extra);
    fired.push({ rule: rule.key, summary: summary });
  };
  var rules = {};
  ce_alertConfig(P).forEach(function (r) { if (r.active) rules[r.key] = r; });
  var live = ce_live(P.store.all('Batches')).filter(function (b) { return ['Completed', 'Closed', 'Cancelled'].indexOf(b.status) === -1; });
  var sessionsBy = {}, attBy = {};
  ce_live(P.store.all('Sessions')).forEach(function (s) { (sessionsBy[s.batch_id] = sessionsBy[s.batch_id] || []).push(s); });
  ce_live(P.store.all('Attendance')).forEach(function (a) { attBy[a.session_id + '|' + a.student_id] = a.status; });
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s; });
  var enrolled = function (b) {
    return ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && ['dropped', 'removed'].indexOf(x.status) === -1; });
  };

  // 1. Absent N held days in a row (one alert per streak).
  if (rules.absent_streak) {
    var r1 = rules.absent_streak, n = Number(r1.params.days) || 2;
    live.forEach(function (b) {
      var held = (sessionsBy[b.id] || []).filter(function (s) { return s.status === 'Held' && s.date <= today; })
        .sort(function (a, c) { return String(c.date).localeCompare(String(a.date)); });
      if (held.length < n) return;
      enrolled(b).forEach(function (x) {
        var streak = [];
        for (var i = 0; i < held.length; i++) { if (attBy[held[i].id + '|' + x.student_id] === 'A') streak.push(held[i]); else break; }
        if (streak.length < n) return;
        var s = students[x.student_id] || { name: x.student_id };
        var start = streak[streak.length - 1];
        var who = ce_trainerUser(P, b.lead_trainer_id) || ce_centreManager(P, b.centre_id);
        if (!who) return;
        var summary = s.name + ' absent ' + streak.length + ' days in a row (' + b.code + ')';
        fire(r1, 'absent|' + b.id + '|' + x.student_id + '|' + start.id, { type: 'student', id: x.student_id }, summary, function () {
          var msgs = r1.params.whatsapp === 'yes' ? ce_alertWhatsApp(P, 'Absent today', [
            { to_type: 'student', to_id: s.id, name: s.name, phone: s.phone, student: s, batch: b },
            { to_type: 'guardian', to_id: s.id, name: s.guardian_name || ('Guardian of ' + s.name), phone: s.guardian_phone, student: s, batch: b }]) : [];
          var text = 'Call ' + s.name + ' (' + (s.phone || 'no phone') + (s.guardian_phone ? ', guardian ' + s.guardian_phone : '') + '): absent since ' + ce_fmtDay(start.date) + ' in ' + b.code + '. Record the reason as a call note on the student.' +
            (msgs.length ? ' ' + msgs.length + ' WhatsApp message(s) are ready to send in Messages → History.' : '');
          var t = ce_alertTask(P, { title: summary, description: text, assignee: who, centre_id: b.centre_id, due_date: today, priority: 'High', related_type: 'Student', related_id: s.id });
          return { task_id: t.id, message_ids: msgs, emailed_to: ce_alertEmail(P, r1, who, summary, text) };
        });
      });
    });
  }

  // 2. Daily report not submitted by the set time.
  if (rules.report_missing && hhmm >= rules.report_missing.params.time) {
    var r2 = rules.report_missing;
    var submitted = {};
    ce_live(P.store.all('DailyReports')).forEach(function (d) { if (d.submitted_at) submitted[d.session_id] = true; });
    live.forEach(function (b) {
      (sessionsBy[b.id] || []).filter(function (s) { return s.date === today && s.status !== 'Cancelled' && !submitted[s.id]; }).forEach(function (s) {
        var who = ce_trainerUser(P, s.trainer_id || b.lead_trainer_id) || ce_centreManager(P, b.centre_id);
        if (!who) return;
        var summary = 'Daily report missing: ' + b.code + ' day ' + s.day_no;
        fire(r2, 'report|' + s.id, { type: 'session', id: s.id }, summary, function () {
          var text = 'The daily report for ' + b.code + ', day ' + s.day_no + ' (' + ce_fmtDay(s.date) + ') is not submitted yet. Open Daily reports & photos to submit it with the class photos.';
          var t = ce_alertTask(P, { title: summary, description: text, assignee: who, centre_id: b.centre_id, due_date: today, priority: 'High', related_type: 'Batch', related_id: b.id });
          return { task_id: t.id, emailed_to: ce_alertEmail(P, r2, who, summary, text) };
        });
      });
    });
  }

  // 3. Low attendance over the last 7 days (once per batch per week).
  if (rules.low_attendance) {
    var r3 = rules.low_attendance, min = Number(r3.params.pct) || 75, from = ce_addDays(today, -6);
    live.forEach(function (b) {
      var days = (sessionsBy[b.id] || []).filter(function (s) { return s.status === 'Held' && s.date >= from && s.date <= today; });
      if (days.length < 3) return;
      var ids = enrolled(b).map(function (x) { return x.student_id; });
      var marks = 0, present = 0;
      days.forEach(function (s) { ids.forEach(function (sid) { var m = attBy[s.id + '|' + sid]; if (m) { marks++; if (m === 'P' || m === 'L') present++; } }); });
      if (!marks) return;
      var pct = Math.round(present * 100 / marks);
      if (pct >= min) return;
      var who = ce_centreManager(P, b.centre_id);
      if (!who) return;
      var summary = b.code + ': attendance ' + pct + '% this week (target ' + min + '%)';
      fire(r3, 'lowatt|' + b.id + '|' + ce_weekStart(today), { type: 'batch', id: b.id }, summary, function () {
        var text = 'Average attendance in ' + b.code + ' over the last ' + days.length + ' training days is ' + pct + '%. Check the attendance register and follow up with absent students.';
        var t = ce_alertTask(P, { title: summary, description: text, assignee: who, centre_id: b.centre_id, due_date: ce_addDays(today, 1), priority: 'High', related_type: 'Batch', related_id: b.id });
        return { task_id: t.id, emailed_to: ce_alertEmail(P, r3, who, summary, text) };
      });
    });
  }

  // 4. Enquiry follow-ups due (one task per counsellor per day).
  if (rules.followup_due && hhmm >= rules.followup_due.params.time) {
    var r4 = rules.followup_due;
    var finals = ce_enquiryStages(P).filter(function (s) { return s.final; }).map(function (s) { return s.value; });
    var byUser = {};
    ce_live(P.store.all('Enquiries')).forEach(function (e) {
      if (finals.indexOf(e.stage) !== -1 || !e.next_followup_date || e.next_followup_date > today) return;
      var u = ce_activeUser(P, e.counsellor_user_id) || ce_centreManager(P, e.centre_pref_id);
      if (u) (byUser[u.id] = byUser[u.id] || { user: u, list: [] }).list.push(e);
    });
    Object.keys(byUser).forEach(function (uid) {
      var g = byUser[uid];
      var summary = g.list.length + ' enquiry follow-up(s) due today';
      fire(r4, 'followup|' + uid + '|' + today, { type: 'user', id: uid }, summary + ' for ' + g.user.name, function () {
        var text = 'Call these enquiries today (log each call on the enquiry and set the next follow-up date):\n' +
          g.list.slice(0, 40).map(function (e) { return '- ' + e.name + ', ' + e.phone + (e.next_followup_date < today ? ' (overdue since ' + ce_fmtDay(e.next_followup_date) + ')' : ''); }).join('\n');
        var t = ce_alertTask(P, { title: summary, description: text, assignee: g.user, due_date: today, priority: 'Normal', related_type: 'Enquiry',
          checklist: g.list.slice(0, 40).map(function (e) { return { text: e.name + ' — ' + e.phone, done: false }; }) });
        return { task_id: t.id, emailed_to: ce_alertEmail(P, r4, g.user, summary, text) };
      });
    });
  }

  // 5. Batch ending soon: closing checklist for the manager.
  if (rules.batch_ending) {
    var r5 = rules.batch_ending, ahead = Number(r5.params.days) || 7;
    live.forEach(function (b) {
      if (!b.end_date || b.end_date < today || b.end_date > ce_addDays(today, ahead)) return;
      var who = ce_centreManager(P, b.centre_id);
      if (!who) return;
      var summary = b.code + ' ends on ' + ce_fmtDay(b.end_date) + ': closing checklist';
      fire(r5, 'ending|' + b.id, { type: 'batch', id: b.id }, summary, function () {
        var text = b.code + ' finishes on ' + ce_fmtDay(b.end_date) + '. Work through the checklist so the Final Report and bill can go out on time.';
        var t = ce_alertTask(P, { title: summary, description: text, assignee: who, centre_id: b.centre_id, due_date: b.end_date, priority: 'High', related_type: 'Batch', related_id: b.id,
          checklist: ['Final assessment held and marks entered', 'Kits issued and acknowledged', 'External test results recorded', 'Certificates issued', 'Feedback collected',
            'Final Report notes written and report filed', 'Bill raised for the batch'].map(function (x) { return { text: x, done: false }; }) });
        return { task_id: t.id, emailed_to: ce_alertEmail(P, r5, who, summary, text) };
      });
    });
  }

  // 6. Placement follow-ups due.
  if (rules.placement_followup) {
    var r6 = rules.placement_followup;
    ce_live(P.store.all('PlacementFollowups')).forEach(function (f) {
      if (f.checked_on || !f.due_date || f.due_date > today) return;
      var pl = ce_find(P, 'Placements', f.placement_id);
      if (!pl || ce_true(pl.is_deleted) || pl.status === 'Left') return;
      var s = students[pl.student_id] || { name: pl.student_id };
      var who = ce_placementOfficer(P, pl.centre_id);
      if (!who) return;
      var summary = f.due_month + '-month follow-up: ' + s.name + ' (' + (pl.employer_name || pl.role || pl.type) + ')';
      fire(r6, 'plcfu|' + f.id, { type: 'placement', id: pl.id }, summary, function () {
        var text = 'Call ' + s.name + ' (' + (s.phone || 'no phone') + ') and check: still working at ' + (pl.employer_name || 'the job / business') + '? Current monthly income? Record it in Placements → Follow-ups due, with a salary slip if possible.';
        var t = ce_alertTask(P, { title: summary, description: text, assignee: who, centre_id: pl.centre_id, due_date: ce_addDays(today, 3), priority: 'Normal', related_type: 'Student', related_id: s.id });
        return { task_id: t.id, emailed_to: ce_alertEmail(P, r6, who, summary, text) };
      });
    });
  }

  if (!opts.dry) {
    ce_setSystemSetting(P, 'alerts_last_run', P.now());
    ce_setSystemSetting(P, 'alerts_last_result', fired.length + ' new alert(s)');
  }
  return { checked_at: P.now(), local_time: today + ' ' + hhmm, dry: !!opts.dry, fired: fired };
}

/* ====================================================================== */
/* 2d: Feedback forms, per-batch links, public answers, summaries         */
/* ====================================================================== */
var CE_FB_TYPES = ['rating', 'yesno', 'choice', 'text'];
var CE_FB_KINDS = ['End-of-course', 'Mid-course', 'Trainer', 'Facility', 'Other'];

function ce_fbQuestions(v) {
  var q = ce_json(v, []);
  return Array.isArray(q) ? q : [];
}

CE_HOOKS.feedbackforms = {
  validate: function (P, user, merged, current, isNew, data) {
    var kind = merged.kind || 'Other';
    if (CE_FB_KINDS.indexOf(kind) === -1) throw ce_err('validation', 'Unknown form type.');
    data.kind = kind;
    var qs = ce_fbQuestions(merged.questions);
    if (!qs.length) throw ce_err('validation', 'Add at least one question.');
    if (qs.length > 40) throw ce_err('validation', 'At most 40 questions.');
    var used = {};
    qs = qs.map(function (q, i) {
      var text = String(q.text || '').trim();
      if (!text) throw ce_err('validation', 'Question ' + (i + 1) + ' has no text.');
      var type = CE_FB_TYPES.indexOf(q.type) !== -1 ? q.type : 'rating';
      var opts = type === 'choice' ? String(q.options || '').split(',').map(function (o) { return o.trim(); }).filter(Boolean) : [];
      if (type === 'choice' && opts.length < 2) throw ce_err('validation', '"' + text + '" needs at least two choices, separated by commas.');
      var id = String(q.id || '').trim();
      if (!id || used[id]) id = 'q' + String(P.uuid()).replace(/[^0-9a-z]/gi, '').slice(0, 8);
      used[id] = true;
      return { id: id, text: text.slice(0, 300), type: type, options: opts.join(', '), required: q.required === true || q.required === 'yes' || q.required === 'true' ? 'yes' : 'no' };
    });
    data.questions = JSON.stringify(qs);
    if (isNew && merged.active === undefined) data.active = true;
  }
};

/** Aggregates answers. Returns { responses, score (avg of all ratings, 1–5), questions: [{ id, text, type, avg, count, dist, yes, no, options, texts }] } */
function ce_fbSummarise(questions, responses, textLimit) {
  var all = [];
  var out = questions.map(function (q) {
    var s = { id: q.id, text: q.text, type: q.type, count: 0 };
    var vals = responses.map(function (r) { return r._answers[q.id]; }).filter(function (v) { return v !== undefined && v !== null && String(v).trim() !== ''; });
    s.count = vals.length;
    if (q.type === 'rating') {
      var nums = vals.map(Number).filter(function (n) { return n >= 1 && n <= 5; });
      s.dist = [1, 2, 3, 4, 5].map(function (k) { return nums.filter(function (n) { return n === k; }).length; });
      s.avg = nums.length ? Math.round(nums.reduce(function (a, b) { return a + b; }, 0) * 10 / nums.length) / 10 : null;
      all = all.concat(nums);
    } else if (q.type === 'yesno') {
      s.yes = vals.filter(function (v) { return v === 'yes'; }).length; s.no = vals.filter(function (v) { return v === 'no'; }).length;
    } else if (q.type === 'choice') {
      s.options = String(q.options || '').split(',').map(function (o) { return o.trim(); }).filter(Boolean).map(function (o) { return { label: o, count: vals.filter(function (v) { return v === o; }).length }; });
    } else {
      s.texts = vals.map(String).slice(-(textLimit || 300)).reverse();
    }
    return s;
  });
  return { responses: responses.length, score: all.length ? Math.round(all.reduce(function (a, b) { return a + b; }, 0) * 10 / all.length) / 10 : null, questions: out };
}

function ce_fbResponses(P, linkId) {
  return ce_live(P.store.all('FeedbackResponses')).filter(function (r) { return String(r.link_id) === String(linkId); })
    .map(function (r) { var c = ce_clean(r); c._answers = ce_json(r.answers, {}); return c; });
}

function ce_fbLinkUrl(P, code, siteUrl) {
  var base = String(ce_settingsMap(P).public_site_url || siteUrl || '');
  if (base && !/\/$/.test(base)) base += '/';
  return base + 'feedback.html?c=' + code;
}

function ce_fbBatch(P, user, p) {
  ce_require(P, user, 'feedback', 'view');
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var enrolled = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && ['removed'].indexOf(x.status) === -1; });
  var names = {};
  ce_live(P.store.all('Students')).forEach(function (s) { names[s.id] = s.name; });
  var forms = ce_live(P.store.all('FeedbackForms'));
  var links = ce_live(P.store.all('FeedbackLinks')).filter(function (l) { return String(l.batch_id) === String(b.id); }).map(function (l) {
    var f = forms.filter(function (x) { return x.id === l.form_id; })[0] || {};
    var resp = ce_fbResponses(P, l.id);
    var r = ce_clean(l);
    r.form_name = f.name || '(deleted form)'; r.form_kind = f.kind || '';
    r.url = ce_fbLinkUrl(P, l.code, p.site_url);
    r.summary = ce_fbSummarise(ce_fbQuestions(f.questions), resp);
    if (!ce_true(l.anonymous)) {
      var done = {};
      resp.forEach(function (x) { done[x.student_id] = x.submitted_at; });
      r.respondents = enrolled.filter(function (x) { return x.status !== 'dropped'; }).map(function (x) { return { student_id: x.student_id, name: names[x.student_id] || x.student_id, submitted_at: done[x.student_id] || '' }; });
    }
    return r;
  });
  return {
    batch: { id: b.id, code: b.code }, enrolled: enrolled.filter(function (x) { return x.status !== 'dropped'; }).length,
    forms: forms.filter(function (f) { return ce_true(f.active); }).map(function (f) { return { id: f.id, name: f.name, kind: f.kind }; }),
    links: links, can_manage: ce_can(P, user, 'feedback', 'create')
  };
}

/** p: { batch_id, form_id, closes_on, anonymous, site_url } — creates (or reopens) the batch's link for this form. */
function ce_fbLink(P, user, p) {
  ce_require(P, user, 'feedback', 'create');
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var f = ce_find(P, 'FeedbackForms', p.form_id);
  if (!f || !ce_true(f.active)) throw ce_err('validation', 'Choose an active feedback form.');
  if (p.closes_on && isNaN(ce_dateToUTC(p.closes_on))) throw ce_err('validation', 'Closing date is not valid.');
  if (!ce_settingsMap(P).public_site_url && /^https:\/\//.test(String(p.site_url || ''))) ce_setSystemSetting(P, 'public_site_url', String(p.site_url));
  var cur = ce_live(P.store.all('FeedbackLinks')).filter(function (l) { return String(l.batch_id) === String(b.id) && String(l.form_id) === String(f.id); })[0];
  if (cur) {
    P.store.update('FeedbackLinks', cur, { status: 'open', closes_on: p.closes_on || cur.closes_on || '', updated_at: P.now(), updated_by: user.email });
  } else {
    var codes = {};
    ce_live(P.store.all('FeedbackLinks')).forEach(function (l) { codes[l.code] = true; });
    var code;
    do { code = ''; for (var i = 0; i < 8; i++) code += CE_CODE_ALPHABET.charAt(Math.floor(Math.random() * 32)); } while (codes[code]);
    var row = { id: P.store.nextId('FBL'), form_id: f.id, batch_id: b.id, code: code, status: 'open', opens_on: ce_localToday(P), closes_on: p.closes_on || '',
      anonymous: p.anonymous === true || p.anonymous === 'yes' };
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    P.store.insert('FeedbackLinks', row);
    ce_audit(P, user.email, 'create', 'feedback', row.id, f.name + ' link for ' + b.code);
  }
  return ce_fbBatch(P, user, { batch_id: b.id, site_url: p.site_url });
}

function ce_fbClose(P, user, p) {
  ce_require(P, user, 'feedback', 'create');
  var l = ce_find(P, 'FeedbackLinks', p.link_id);
  if (!l) throw ce_err('not_found', 'Link not found.');
  ce_batchFor(P, user, l.batch_id, 'view');
  P.store.update('FeedbackLinks', l, { status: p.open ? 'open' : 'closed', updated_at: P.now(), updated_by: user.email });
  return ce_fbBatch(P, user, { batch_id: l.batch_id, site_url: p.site_url });
}

/** Results across batches. p: { by: trainer|course|centre|batch, form_kind } */
function ce_fbOverview(P, user, p) {
  ce_require(P, user, 'feedback', 'view');
  var by = ['trainer', 'course', 'centre', 'batch'].indexOf(p.by) !== -1 ? p.by : 'trainer';
  var batches = {};
  ce_live(P.store.all('Batches')).forEach(function (b) { if (ce_inScope(P, user, CE_ENTITIES.batches, b)) batches[b.id] = b; });
  var forms = {};
  ce_live(P.store.all('FeedbackForms')).forEach(function (f) { forms[f.id] = f; });
  var label = function (key) {
    if (by === 'trainer') { var t = ce_find(P, 'Trainers', key); return t ? t.name : 'No trainer'; }
    if (by === 'course') { var c = ce_find(P, 'Courses', key); return c ? c.name : key; }
    if (by === 'centre') { var ce = ce_find(P, 'Centres', key); return ce ? ce.code + ' · ' + ce.name : key; }
    return batches[key] ? batches[key].code : key;
  };
  var groups = {};
  ce_live(P.store.all('FeedbackResponses')).forEach(function (r) {
    var b = batches[r.batch_id];
    var f = forms[r.form_id];
    if (!b || !f || (p.form_kind && f.kind !== p.form_kind)) return;
    var key = by === 'trainer' ? (r.trainer_id || b.lead_trainer_id || '') : by === 'course' ? b.course_id : by === 'centre' ? b.centre_id : b.id;
    var g = groups[key] = groups[key] || { key: key, responses: 0, ratings: [], yes: 0, yesno: 0, batches: {} };
    g.responses++; g.batches[b.id] = true;
    var a = ce_json(r.answers, {});
    ce_fbQuestions(f.questions).forEach(function (q) {
      var v = a[q.id];
      if (q.type === 'rating' && Number(v) >= 1 && Number(v) <= 5) g.ratings.push(Number(v));
      if (q.type === 'yesno' && (v === 'yes' || v === 'no')) { g.yesno++; if (v === 'yes') g.yes++; }
    });
  });
  return Object.keys(groups).map(function (k) {
    var g = groups[k];
    return { key: k, label: label(k), responses: g.responses, batches: Object.keys(g.batches).length,
      score: g.ratings.length ? Math.round(g.ratings.reduce(function (a, b) { return a + b; }, 0) * 10 / g.ratings.length) / 10 : null,
      yes_pct: g.yesno ? Math.round(g.yes * 100 / g.yesno) : null };
  }).sort(function (a, b) { return (b.score || 0) - (a.score || 0); });
}

/* ---------- public (no sign-in) ---------- */
function ce_fbPublicLink(P, code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  var l = code.length === 8 ? ce_live(P.store.all('FeedbackLinks')).filter(function (x) { return x.code === code; })[0] : null;
  if (!l) throw ce_err('not_found', 'This feedback link is not valid. Please check it with your trainer.');
  var f = ce_find(P, 'FeedbackForms', l.form_id);
  var b = ce_find(P, 'Batches', l.batch_id);
  if (!f || !b) throw ce_err('not_found', 'This feedback link is not valid.');
  var open = l.status === 'open' && !(l.closes_on && l.closes_on < ce_localToday(P));
  return { link: l, form: f, batch: b, open: open };
}
function ce_publicFeedbackForm(P, p) {
  var x = ce_fbPublicLink(P, p.code);
  var course = ce_find(P, 'Courses', x.batch.course_id) || {};
  var s = ce_settingsMap(P);
  return { open: x.open, org: s.org_name, form: { name: x.form.name, intro: x.form.intro || '', questions: ce_fbQuestions(x.form.questions) },
    batch: { code: x.batch.code, course: course.name || '', start_date: x.batch.start_date, end_date: x.batch.end_date }, anonymous: ce_true(x.link.anonymous) };
}
/** p: { code, phone, answers: { qid: value }, website (honeypot) } — one answer set per student per link (a resubmission replaces it). */
function ce_publicFeedbackSubmit(P, p) {
  var x = ce_fbPublicLink(P, p.code);
  if (!x.open) throw ce_err('closed', 'This feedback form is closed.');
  if (p.website) return { ok: true, message: 'Thank you!' };
  var phone = String(p.phone || '').replace(/\D/g, '').slice(-10);
  if (phone.length !== 10) throw ce_err('validation', 'Enter the 10-digit mobile number you registered with.');
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s; });
  var match = ce_live(P.store.all('BatchStudents')).filter(function (e) {
    return String(e.batch_id) === String(x.batch.id) && ['removed'].indexOf(e.status) === -1 && students[e.student_id] && String(students[e.student_id].phone).replace(/\D/g, '').slice(-10) === phone;
  })[0];
  if (!match) throw ce_err('validation', 'This mobile number is not registered in this batch. Use the number you gave at registration, or ask your trainer.');
  var qs = ce_fbQuestions(x.form.questions), ans = p.answers || {}, clean = {};
  qs.forEach(function (q) {
    var v = ans[q.id] === undefined || ans[q.id] === null ? '' : String(ans[q.id]).trim();
    if (!v) { if (q.required === 'yes') throw ce_err('validation', 'Please answer: ' + q.text); return; }
    if (q.type === 'rating' && !(Number(v) >= 1 && Number(v) <= 5 && Math.round(Number(v)) === Number(v))) throw ce_err('validation', 'Choose 1 to 5 for: ' + q.text);
    if (q.type === 'yesno' && ['yes', 'no'].indexOf(v) === -1) throw ce_err('validation', 'Choose yes or no for: ' + q.text);
    if (q.type === 'choice' && String(q.options).split(',').map(function (o) { return o.trim(); }).indexOf(v) === -1) throw ce_err('validation', 'Choose one of the options for: ' + q.text);
    clean[q.id] = q.type === 'text' ? v.slice(0, 2000) : v;
  });
  var existing = ce_live(P.store.all('FeedbackResponses')).filter(function (r) { return String(r.link_id) === String(x.link.id) && String(r.student_id) === String(match.student_id); })[0];
  var data = { answers: JSON.stringify(clean), submitted_at: P.now(), trainer_id: x.batch.lead_trainer_id || '', updated_at: P.now(), updated_by: 'feedback-form' };
  if (existing) P.store.update('FeedbackResponses', existing, data);
  else {
    var row = { id: P.store.nextId('FBR'), link_id: x.link.id, form_id: x.form.id, batch_id: x.batch.id, student_id: match.student_id };
    Object.keys(data).forEach(function (k) { row[k] = data[k]; });
    var st = ce_stamp(P, 'feedback-form'); Object.keys(st).forEach(function (k) { if (row[k] === undefined) row[k] = st[k]; });
    P.store.insert('FeedbackResponses', row);
  }
  return { ok: true, updated: !!existing, message: existing ? 'Your earlier answers have been replaced. Thank you!' : 'Thank you for your feedback!' };
}

/** Feedback block for the Final Report (end-of-course forms first). */
function ce_fbForReport(P, batchId) {
  var forms = {};
  ce_live(P.store.all('FeedbackForms')).forEach(function (f) { forms[f.id] = f; });
  return ce_live(P.store.all('FeedbackLinks')).filter(function (l) { return String(l.batch_id) === String(batchId); }).map(function (l) {
    var f = forms[l.form_id] || {};
    var s = ce_fbSummarise(ce_fbQuestions(f.questions), ce_fbResponses(P, l.id), 8);
    return { form: f.name || '', kind: f.kind || '', responses: s.responses, score: s.score, questions: s.questions };
  }).sort(function (a, b) { return (b.kind === 'End-of-course') - (a.kind === 'End-of-course'); });
}

/* ====================================================================== */
/* 2e: Employers, placement drives, placements, 3/6/12-month follow-ups   */
/* ====================================================================== */
var CE_PLACEMENT_TYPES = ['Wage employment', 'Self-employed', 'Apprenticeship'];
var CE_PLACEMENT_STATUSES = ['Offered', 'Joined', 'Left'];
var CE_DRIVE_STATUSES = ['Planned', 'Open', 'Done', 'Cancelled'];
var CE_CANDIDATE_STAGES = ['Shortlisted', 'Interviewed', 'Selected', 'Rejected', 'Did not attend', 'Joined'];
var CE_FOLLOWUP_MONTHS = [3, 6, 12];

function ce_addMonths(date, n) {
  var d = new Date(ce_dateToUTC(date));
  var day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  var last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return ce_utcToDate(d.getTime());
}

/** The student's most recent batch (for centre / batch defaults). */
function ce_latestBatchOf(P, studentId) {
  var list = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.student_id) === String(studentId) && x.status !== 'removed'; })
    .map(function (x) { return ce_find(P, 'Batches', x.batch_id); }).filter(Boolean)
    .sort(function (a, c) { return String(c.start_date).localeCompare(String(a.start_date)); });
  return list[0] || null;
}

CE_HOOKS.employers = {
  validate: function (P, user, merged, current, isNew, data) {
    if (merged.phone) data.phone = String(merged.phone).replace(/[^\d+]/g, '');
    if (isNew && merged.active === undefined) data.active = true;
  }
};

CE_HOOKS.drives = {
  validate: function (P, user, merged, current, isNew, data) {
    if (!ce_find(P, 'Employers', merged.employer_id)) throw ce_err('validation', 'Choose the employer.');
    if (!ce_find(P, 'Centres', merged.centre_id)) throw ce_err('validation', 'Choose the centre hosting the drive.');
    if (merged.date && isNaN(ce_dateToUTC(merged.date))) throw ce_err('validation', 'Drive date is not valid.');
    if (isNew && !merged.status) data.status = 'Planned';
    if (CE_DRIVE_STATUSES.indexOf(data.status || merged.status) === -1) throw ce_err('validation', 'Unknown drive status.');
    ['salary_min', 'salary_max', 'openings'].forEach(function (k) {
      if (merged[k] !== undefined && merged[k] !== '' && (isNaN(Number(merged[k])) || Number(merged[k]) < 0)) throw ce_err('validation', k.replace('_', ' ') + ' must be a number.');
    });
    if (Number(merged.salary_min) && Number(merged.salary_max) && Number(merged.salary_min) > Number(merged.salary_max)) throw ce_err('validation', 'Minimum salary is more than the maximum.');
  }
};

CE_HOOKS.placements = {
  prepare: function (P, user, merged, data) {
    var s = ce_find(P, 'Students', merged.student_id);
    if (s && !merged.centre_id) { merged.centre_id = s.centre_id; data.centre_id = s.centre_id; }
  },
  validate: function (P, user, merged, current, isNew, data) {
    var s = ce_find(P, 'Students', merged.student_id);
    if (!s || !ce_inScope(P, user, CE_ENTITIES.students, s)) throw ce_err('validation', 'Student not found.');
    if (current && String(current.student_id) !== String(merged.student_id)) throw ce_err('validation', 'A placement cannot move to another student.');
    var type = merged.type || 'Wage employment';
    if (CE_PLACEMENT_TYPES.indexOf(type) === -1) throw ce_err('validation', 'Unknown placement type.');
    data.type = type;
    var emp = merged.employer_id ? ce_find(P, 'Employers', merged.employer_id) : null;
    if (merged.employer_id && !emp) throw ce_err('validation', 'Employer not found.');
    if (type !== 'Self-employed' && !emp && !String(merged.employer_name || '').trim()) throw ce_err('validation', 'Choose the employer or type its name.');
    if (type === 'Self-employed' && !String(merged.role || '').trim()) throw ce_err('validation', 'Describe the business (e.g. "Tailoring shop").');
    if (emp) data.employer_name = emp.name;
    if (merged.salary_monthly !== undefined && merged.salary_monthly !== '' && (isNaN(Number(merged.salary_monthly)) || Number(merged.salary_monthly) < 0)) throw ce_err('validation', 'Monthly income must be a number.');
    if (merged.joining_date && isNaN(ce_dateToUTC(merged.joining_date))) throw ce_err('validation', 'Joining date is not valid.');
    if (isNew && !merged.status) data.status = merged.joining_date ? 'Joined' : 'Offered';
    var st = data.status || merged.status;
    if (CE_PLACEMENT_STATUSES.indexOf(st) === -1) throw ce_err('validation', 'Unknown status.');
    if (st === 'Joined' && !merged.joining_date) throw ce_err('validation', 'Enter the joining date.');
    if (!merged.batch_id) { var b = ce_latestBatchOf(P, s.id); if (b) data.batch_id = b.id; }
    if (current && merged.joining_date && merged.joining_date !== current.joining_date) ce_plcScheduleFollowups(P, user, merged.id, merged.joining_date);
  },
  beforeInsert: function (P, user, data, merged) {
    if (merged.joining_date) ce_plcScheduleFollowups(P, user, data.id, merged.joining_date);
  }
};

/** Creates (or re-dates) the 3, 6 and 12-month follow-ups that are not done yet. */
function ce_plcScheduleFollowups(P, user, placementId, joining) {
  var existing = ce_live(P.store.all('PlacementFollowups')).filter(function (f) { return String(f.placement_id) === String(placementId); });
  CE_FOLLOWUP_MONTHS.forEach(function (m) {
    var due = ce_addMonths(joining, m);
    var cur = existing.filter(function (f) { return Number(f.due_month) === m; })[0];
    if (cur) { if (!cur.checked_on) P.store.update('PlacementFollowups', cur, { due_date: due, updated_at: P.now(), updated_by: user.email }); return; }
    var row = { id: P.store.nextId('PFU'), placement_id: placementId, due_month: m, due_date: due, checked_on: '', still_employed: '', salary: '', proof_file_id: '', notes: '' };
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    P.store.insert('PlacementFollowups', row);
  });
}

function ce_plcFor(P, user, id, op) {
  ce_require(P, user, 'placements', op || 'view');
  var p = ce_find(P, 'Placements', id);
  if (!p || !ce_inScope(P, user, CE_ENTITIES.placements, p)) throw ce_err('not_found', 'Placement not found.');
  return p;
}

/** Placement with its follow-ups. */
function ce_plcDetail(P, user, p) {
  var pl = ce_plcFor(P, user, p.id);
  var s = ce_find(P, 'Students', pl.student_id) || {};
  var b = pl.batch_id ? ce_find(P, 'Batches', pl.batch_id) : null;
  return {
    placement: ce_clean(pl), student: { id: s.id, name: s.name, phone: s.phone }, batch: b ? { id: b.id, code: b.code } : null,
    followups: ce_live(P.store.all('PlacementFollowups')).filter(function (f) { return String(f.placement_id) === String(pl.id); })
      .sort(function (a, c) { return Number(a.due_month) - Number(c.due_month); }).map(ce_clean)
  };
}

/** p: { followup_id, checked_on, still_employed: yes|no, salary, notes } */
function ce_plcFollowup(P, user, p) {
  ce_requireAny(P, user, 'placements', ['create', 'edit']);
  var f = ce_find(P, 'PlacementFollowups', p.followup_id);
  if (!f) throw ce_err('not_found', 'Follow-up not found.');
  var pl = ce_plcFor(P, user, f.placement_id);
  if (isNaN(ce_dateToUTC(p.checked_on))) throw ce_err('validation', 'Enter the date you checked.');
  if (['yes', 'no'].indexOf(p.still_employed) === -1) throw ce_err('validation', 'Is the person still working there (or still running the business)?');
  if (p.salary !== undefined && p.salary !== '' && isNaN(Number(p.salary))) throw ce_err('validation', 'Salary must be a number.');
  P.store.update('PlacementFollowups', f, { checked_on: p.checked_on, still_employed: p.still_employed, salary: p.salary === undefined ? '' : String(p.salary), notes: String(p.notes || '').slice(0, 1000), updated_at: P.now(), updated_by: user.email });
  if (p.still_employed === 'no' && pl.status !== 'Left') P.store.update('Placements', pl, { status: 'Left', updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'followup', 'placements', pl.id, f.due_month + '-month follow-up: ' + (p.still_employed === 'yes' ? 'still employed' : 'left'));
  return ce_plcDetail(P, user, { id: pl.id });
}

/** p: { owner: placement|followup, id, name, mime, data(base64) } — offer letter or salary slip into Drive. */
function ce_plcUpload(P, user, p) {
  ce_requireAny(P, user, 'placements', ['create', 'edit']);
  var mime = String(p.mime || '');
  if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(mime)) throw ce_err('validation', 'Upload a PDF or a photo (JPG or PNG).');
  var data = String(p.data || '');
  if (!data || data.length > 7000000) throw ce_err('validation', 'The file is empty or larger than 5 MB.');
  var f = p.owner === 'followup' ? ce_find(P, 'PlacementFollowups', p.id) : null;
  var pl = ce_plcFor(P, user, f ? f.placement_id : p.id);
  var centre = ce_find(P, 'Centres', pl.centre_id) || {};
  var safe = String(p.name || 'file').replace(/[^\w.\- ]/g, '_').slice(0, 80);
  var fileId = P.drive.saveFile(['Centres', centre.code || 'NA', 'Placements', pl.student_id], (f ? f.due_month + 'm-proof ' : 'offer ') + safe, mime, data);
  if (f) P.store.update('PlacementFollowups', f, { proof_file_id: fileId || '', updated_at: P.now(), updated_by: user.email });
  else P.store.update('Placements', pl, { offer_file_id: fileId || '', updated_at: P.now(), updated_by: user.email });
  return ce_plcDetail(P, user, { id: pl.id });
}

function ce_plcFile(P, user, p) {
  var f = p.owner === 'followup' ? ce_find(P, 'PlacementFollowups', p.id) : null;
  var pl = ce_plcFor(P, user, f ? f.placement_id : p.id);
  var fid = f ? f.proof_file_id : pl.offer_file_id;
  if (!fid) throw ce_err('not_found', 'No file uploaded.');
  var data = P.drive.readFile(fid);
  var kind = /^JVBER/.test(data) ? ['pdf', 'application/pdf'] : /^iVBOR/.test(data) ? ['png', 'image/png'] : ['jpg', 'image/jpeg'];
  return { name: (f ? 'proof-' + f.due_month + 'm-' : 'offer-') + pl.student_id + '.' + kind[0], mime: kind[1], data: data };
}

/** Follow-ups due (or overdue) within p.days (default 14) that are not recorded yet. */
function ce_plcDue(P, user, p) {
  ce_require(P, user, 'placements', 'view');
  var until = ce_addDays(ce_localToday(P), Number(p.days) || 14);
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s; });
  return ce_live(P.store.all('PlacementFollowups')).filter(function (f) { return !f.checked_on && f.due_date <= until; }).map(function (f) {
    var pl = ce_find(P, 'Placements', f.placement_id);
    if (!pl || ce_true(pl.is_deleted) || pl.status === 'Left' || !ce_inScope(P, user, CE_ENTITIES.placements, pl)) return null;
    var s = students[pl.student_id] || {};
    var r = ce_clean(f);
    r.student_name = s.name; r.phone = s.phone; r.employer_name = pl.employer_name; r.role = pl.role; r.joining_date = pl.joining_date; r.type = pl.type;
    return r;
  }).filter(Boolean).sort(function (a, c) { return String(a.due_date).localeCompare(String(c.due_date)); });
}

/** Drive with its candidates. */
function ce_plcDrive(P, user, p) {
  ce_require(P, user, 'placements', 'view');
  var d = ce_find(P, 'PlacementDrives', p.id);
  if (!d || !ce_inScope(P, user, CE_ENTITIES.drives, d)) throw ce_err('not_found', 'Drive not found.');
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s; });
  var placed = {};
  ce_live(P.store.all('Placements')).forEach(function (x) { if (String(x.drive_id) === String(d.id)) placed[x.student_id] = x.id; });
  var emp = ce_find(P, 'Employers', d.employer_id) || {};
  return {
    drive: ce_clean(d), employer: { id: emp.id, name: emp.name },
    candidates: ce_live(P.store.all('DriveCandidates')).filter(function (c) { return String(c.drive_id) === String(d.id); }).map(function (c) {
      var s = students[c.student_id] || {}, b = ce_latestBatchOf(P, c.student_id);
      var r = ce_clean(c); r.name = s.name || c.student_id; r.phone = s.phone || ''; r.batch_code = b ? b.code : ''; r.placement_id = placed[c.student_id] || '';
      return r;
    }).sort(function (a, c) { return a.name.localeCompare(c.name); }),
    stages: CE_CANDIDATE_STAGES, can_edit: ce_canAny(P, user, 'placements', ['create', 'edit'])
  };
}

/** p: { id (drive), add: [student_ids], updates: [{ candidate_id, stage, notes }], remove: [candidate_id] } */
function ce_plcCandidates(P, user, p) {
  ce_requireAny(P, user, 'placements', ['create', 'edit']);
  var d = ce_find(P, 'PlacementDrives', p.id);
  if (!d || !ce_inScope(P, user, CE_ENTITIES.drives, d)) throw ce_err('not_found', 'Drive not found.');
  var have = {};
  ce_live(P.store.all('DriveCandidates')).forEach(function (c) { if (String(c.drive_id) === String(d.id)) have[c.student_id] = c; });
  (p.add || []).forEach(function (sid) {
    var s = ce_find(P, 'Students', sid);
    if (!s || !ce_inScope(P, user, CE_ENTITIES.students, s)) throw ce_err('validation', 'Student ' + sid + ' not found.');
    if (have[sid]) return;
    var row = { id: P.store.nextId('DCN'), drive_id: d.id, student_id: sid, stage: 'Shortlisted', notes: '' };
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    P.store.insert('DriveCandidates', row);
    have[sid] = row;
  });
  (p.updates || []).forEach(function (u) {
    var c = ce_find(P, 'DriveCandidates', u.candidate_id);
    if (!c || String(c.drive_id) !== String(d.id)) throw ce_err('validation', 'Candidate not in this drive.');
    if (u.stage && CE_CANDIDATE_STAGES.indexOf(u.stage) === -1) throw ce_err('validation', 'Unknown stage.');
    P.store.update('DriveCandidates', c, { stage: u.stage || c.stage, notes: u.notes !== undefined ? String(u.notes).slice(0, 500) : c.notes, updated_at: P.now(), updated_by: user.email });
  });
  (p.remove || []).forEach(function (id) {
    var c = ce_find(P, 'DriveCandidates', id);
    if (c && String(c.drive_id) === String(d.id)) P.store.update('DriveCandidates', c, { is_deleted: true, updated_at: P.now(), updated_by: user.email });
  });
  return ce_plcDrive(P, user, { id: d.id });
}

/** Outcomes: placement % per batch / course / centre (only batches whose training is over count in the denominator). */
function ce_plcStats(P, user, p) {
  ce_require(P, user, 'placements', 'view');
  var by = ['batch', 'course', 'centre'].indexOf(p.by) !== -1 ? p.by : 'batch';
  var placements = ce_live(P.store.all('Placements'));
  var fus = ce_live(P.store.all('PlacementFollowups'));
  var groups = {};
  ce_live(P.store.all('Batches')).forEach(function (b) {
    if (!ce_inScope(P, user, CE_ENTITIES.batches, b) || b.status === 'Cancelled') return;
    var comp = ce_batchCompletion(P, b);
    var key = by === 'batch' ? b.id : by === 'course' ? b.course_id : b.centre_id;
    var g = groups[key] = groups[key] || { key: key, batches: 0, completed: 0, placed: 0, wage: 0, self: 0, appr: 0, salaries: [], fu: { 3: [0, 0], 6: [0, 0], 12: [0, 0] } };
    g.batches++;
    var ids = Object.keys(comp.students).filter(function (sid) { return comp.students[sid].completed; });
    g.completed += ids.length;
    ids.forEach(function (sid) {
      var mine = placements.filter(function (x) { return String(x.student_id) === String(sid) && String(x.batch_id) === String(b.id) && x.status !== 'Offered'; });
      var any = placements.filter(function (x) { return String(x.student_id) === String(sid) && String(x.batch_id) === String(b.id); })[0];
      if (!any) return;
      g.placed++;
      if (any.type === 'Self-employed') g.self++; else if (any.type === 'Apprenticeship') g.appr++; else g.wage++;
      if (Number(any.salary_monthly)) g.salaries.push(Number(any.salary_monthly));
      mine.forEach(function (x) {
        fus.forEach(function (f) {
          if (String(f.placement_id) !== String(x.id) || !f.checked_on || !g.fu[f.due_month]) return;
          g.fu[f.due_month][1]++; if (f.still_employed === 'yes') g.fu[f.due_month][0]++;
        });
      });
    });
  });
  var label = function (k) {
    if (by === 'batch') { var b = ce_find(P, 'Batches', k); return b ? b.code : k; }
    if (by === 'course') { var c = ce_find(P, 'Courses', k); return c ? c.name : k; }
    var ce = ce_find(P, 'Centres', k); return ce ? ce.code + ' · ' + ce.name : k;
  };
  return Object.keys(groups).map(function (k) {
    var g = groups[k];
    var pct = function (a) { return a[1] ? Math.round(a[0] * 100 / a[1]) : null; };
    return { key: k, label: label(k), batches: g.batches, completed: g.completed, placed: g.placed, placed_pct: g.completed ? Math.round(g.placed * 100 / g.completed) : null,
      wage: g.wage, self: g.self, apprenticeship: g.appr,
      avg_salary: g.salaries.length ? Math.round(g.salaries.reduce(function (a, b) { return a + b; }, 0) / g.salaries.length) : null,
      retained_3: pct(g.fu[3]), retained_6: pct(g.fu[6]), retained_12: pct(g.fu[12]) };
  }).filter(function (r) { return r.completed || r.placed; }).sort(function (a, b) { return String(a.label).localeCompare(String(b.label)); });
}

/** Placements of a batch, for the Final Report. */
function ce_plcForReport(P, batchId) {
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s; });
  return ce_live(P.store.all('Placements')).filter(function (x) { return String(x.batch_id) === String(batchId); }).map(function (x) {
    return { name: (students[x.student_id] || {}).name || x.student_id, type: x.type, employer: x.employer_name, role: x.role, salary_monthly: x.salary_monthly, joining_date: x.joining_date, status: x.status };
  }).sort(function (a, b) { return a.name.localeCompare(b.name); });
}

/* ====================================================================== */
/* 2f: Calendar (all dated things in one place), clash checks,            */
/*     public appointment booking ("open slots")                          */
/* ====================================================================== */
var CE_APPT_STATUSES = ['Booked', 'Done', 'No-show', 'Cancelled'];

function ce_hm(t) { var m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
function ce_hmStr(n) { return ce_pad(Math.floor(n / 60), 2) + ':' + ce_pad(n % 60, 2); }
function ce_timesOverlap(a1, a2, b1, b2) {
  var A1 = ce_hm(a1), A2 = ce_hm(a2), B1 = ce_hm(b1), B2 = ce_hm(b2);
  if (A1 === null || B1 === null) return true; // no times = whole day
  if (A2 === null) A2 = A1 + 60;
  if (B2 === null) B2 = B1 + 60;
  return A1 < B2 && B1 < A2;
}

CE_HOOKS.schedules = {
  validate: function (P, user, merged, current, isNew, data) {
    var u = ce_find(P, 'Users', merged.user_id);
    if (!u || !ce_true(u.active)) throw ce_err('validation', 'Choose who the appointments are with (an active user).');
    if (!ce_find(P, 'Centres', merged.centre_id)) throw ce_err('validation', 'Choose the centre.');
    var s = ce_hm(merged.start_time), e = ce_hm(merged.end_time), len = Number(merged.slot_minutes || 30);
    if (s === null || e === null || e <= s) throw ce_err('validation', 'Enter the daily start and end times (e.g. 10:00 to 13:00).');
    if (!(len >= 10 && len <= 240)) throw ce_err('validation', 'Each appointment should be 10 to 240 minutes long.');
    data.slot_minutes = len;
    var days = String(merged.days || '').split(',').map(function (d) { return d.trim(); }).filter(function (d) { return CE_WEEKDAYS.indexOf(d) !== -1; });
    if (!days.length) throw ce_err('validation', 'Choose the days slots are offered.');
    data.days = days.join(',');
    var ahead = Number(merged.days_ahead || 14);
    if (!(ahead >= 1 && ahead <= 90)) throw ce_err('validation', 'Booking window must be 1 to 90 days.');
    data.days_ahead = ahead;
    if (isNew && merged.active === undefined) data.active = true;
  },
  beforeInsert: function (P, user, data) {
    var codes = {};
    ce_live(P.store.all('AppointmentSchedules')).forEach(function (x) { codes[x.code] = true; });
    var code;
    do { code = ''; for (var i = 0; i < 8; i++) code += CE_CODE_ALPHABET.charAt(Math.floor(Math.random() * 32)); } while (codes[code]);
    data.code = code;
  }
};

CE_HOOKS.appointments = {
  prepare: function (P, user, merged, data) {
    var s = ce_find(P, 'AppointmentSchedules', merged.schedule_id);
    if (s) { merged.centre_id = s.centre_id; data.centre_id = s.centre_id; }
  },
  validate: function (P, user, merged, current, isNew, data) {
    if (CE_APPT_STATUSES.indexOf(merged.status || 'Booked') === -1) throw ce_err('validation', 'Unknown status.');
    if (isNew) {
      if (!ce_find(P, 'AppointmentSchedules', merged.schedule_id)) throw ce_err('validation', 'Choose the booking page.');
      if (isNaN(ce_dateToUTC(merged.date)) || ce_hm(merged.start_time) === null) throw ce_err('validation', 'Enter the date and time.');
      if (!merged.status) data.status = 'Booked';
      if (ce_apptTaken(P, merged.schedule_id, merged.date, merged.start_time)) throw ce_err('validation', 'That slot is already booked.');
    }
  }
};

function ce_apptTaken(P, scheduleId, date, start, exceptId) {
  return ce_live(P.store.all('Appointments')).some(function (a) {
    return String(a.schedule_id) === String(scheduleId) && a.date === date && a.start_time === start && a.status !== 'Cancelled' && String(a.id) !== String(exceptId || '');
  });
}

/** Free slots for a schedule, from today (later today only) up to days_ahead. */
function ce_apptSlots(P, sch) {
  var localNow = new Date(Date.parse(P.now()) + CE_TZ_OFFSET_MIN * 60000).toISOString();
  var today = localNow.slice(0, 10), nowMin = ce_hm(localNow.slice(11, 16));
  var days = String(sch.days || '').split(',');
  var holidays = ce_live(P.store.all('Holidays')).filter(function (x) { return !x.centre_id || String(x.centre_id) === String(sch.centre_id); }).map(function (x) { return x.date; });
  var booked = {};
  ce_live(P.store.all('Appointments')).forEach(function (a) { if (String(a.schedule_id) === String(sch.id) && a.status !== 'Cancelled') booked[a.date + ' ' + a.start_time] = true; });
  var s = ce_hm(sch.start_time), e = ce_hm(sch.end_time), len = Number(sch.slot_minutes) || 30;
  var out = [];
  for (var i = 0; i <= Number(sch.days_ahead || 14); i++) {
    var d = ce_addDays(today, i);
    if (days.indexOf(ce_weekday(d)) === -1 || holidays.indexOf(d) !== -1) continue;
    var times = [];
    for (var t = s; t + len <= e; t += len) {
      if (d === today && t <= nowMin + 30) continue; // at least 30 minutes' notice
      if (!booked[d + ' ' + ce_hmStr(t)]) times.push(ce_hmStr(t));
    }
    if (times.length) out.push({ date: d, times: times });
  }
  return out;
}

function ce_schByCode(P, code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  var s = code.length === 8 ? ce_live(P.store.all('AppointmentSchedules')).filter(function (x) { return x.code === code; })[0] : null;
  if (!s || !ce_true(s.active)) throw ce_err('not_found', 'This booking link is not active. Please contact us directly.');
  return s;
}

function ce_publicBookSlots(P, p) {
  var s = ce_schByCode(P, p.code);
  var centre = ce_find(P, 'Centres', s.centre_id) || {};
  var u = ce_find(P, 'Users', s.user_id) || {};
  var st = ce_settingsMap(P);
  return { org: st.org_name, org_phone: st.org_phone, name: s.name, with_name: u.name || '', centre: centre.name || '', location: s.location || centre.address || centre.name || '',
    note: s.note || '', slot_minutes: Number(s.slot_minutes), slots: ce_apptSlots(P, s) };
}

/** p: { code, date, start_time, name, phone, purpose, website } */
function ce_publicBook(P, p) {
  var s = ce_schByCode(P, p.code);
  if (p.website) return { ok: true, message: 'Booked.' };
  var name = String(p.name || '').trim().slice(0, 120), phone = String(p.phone || '').replace(/\D/g, '').slice(-10);
  if (!name || phone.length !== 10) throw ce_err('validation', 'Please give your name and a 10-digit mobile number.');
  var free = ce_apptSlots(P, s).filter(function (d) { return d.date === p.date; })[0];
  if (!free || free.times.indexOf(p.start_time) === -1) throw ce_err('taken', 'Sorry, that time is no longer free. Please pick another.');
  var today = ce_localToday(P);
  var mine = ce_live(P.store.all('Appointments')).filter(function (a) { return String(a.phone) === phone && a.date >= today && a.status === 'Booked'; });
  if (mine.length >= 2) throw ce_err('validation', 'You already have upcoming appointments with us. Please call us to change them.');
  // Link to an existing enquiry or student by phone; otherwise create an enquiry.
  var enq = ce_live(P.store.all('Enquiries')).filter(function (e) { return String(e.phone).slice(-10) === phone; })[0];
  var stu = ce_live(P.store.all('Students')).filter(function (x) { return String(x.phone).replace(/\D/g, '').slice(-10) === phone; })[0];
  if (!enq && !stu) {
    var stages = ce_enquiryStages(P);
    enq = { id: P.store.nextId('ENQ'), name: name, phone: phone, alt_phone: '', email: '', gender: '', dob: '', district: '', address: '', qualification: '', ee_reg_no: '',
      course_interest_id: '', centre_pref_id: s.centre_id, project_id: '', source: 'Website booking', referred_by: '', counsellor_user_id: s.user_id,
      stage: (stages[0] || {}).value || 'New', lost_reason: '', next_followup_date: p.date, notes: String(p.purpose || '').slice(0, 1000), converted_student_id: '' };
    var es = ce_stamp(P, 'booking-page'); Object.keys(es).forEach(function (k) { enq[k] = es[k]; });
    P.store.insert('Enquiries', enq);
  }
  var len = Number(s.slot_minutes) || 30;
  var row = { id: P.store.nextId('APT'), schedule_id: s.id, centre_id: s.centre_id, user_id: s.user_id, date: p.date, start_time: p.start_time, end_time: ce_hmStr(ce_hm(p.start_time) + len),
    name: name, phone: phone, purpose: String(p.purpose || '').trim().slice(0, 500), status: 'Booked', enquiry_id: enq ? enq.id : '', student_id: stu ? stu.id : '', notes: '' };
  var st = ce_stamp(P, 'booking-page'); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('Appointments', row);
  var who = ce_activeUser(P, s.user_id);
  if (who) ce_alertTask(P, { title: 'Appointment: ' + name + ', ' + ce_fmtDay(p.date) + ' ' + p.start_time, description: name + ' (' + phone + ') booked "' + s.name + '".' + (row.purpose ? ' Purpose: ' + row.purpose : ''),
    assignee: who, centre_id: s.centre_id, due_date: p.date, priority: 'Normal', related_type: enq ? 'Enquiry' : 'Student', related_id: enq ? enq.id : (stu ? stu.id : '') });
  ce_audit(P, 'booking-page', 'create', 'appointments', row.id, 'Booked ' + s.name + ' on ' + p.date + ' ' + p.start_time);
  var centre = ce_find(P, 'Centres', s.centre_id) || {};
  return { ok: true, message: 'Booked for ' + ce_fmtDay(p.date) + ' at ' + p.start_time + (s.location || centre.name ? ', ' + (s.location || centre.name) : '') + '. Please come 10 minutes early.' };
}

/** Everything with a date, for the calendar. p: { from, to, centre_id, batch_id, trainer_id, types: [] } */
function ce_calEvents(P, user, p) {
  ce_require(P, user, 'calendar', 'view');
  var from = String(p.from || ''), to = String(p.to || '');
  if (isNaN(ce_dateToUTC(from)) || isNaN(ce_dateToUTC(to)) || to < from) throw ce_err('validation', 'Choose a date range.');
  if ((ce_dateToUTC(to) - ce_dateToUTC(from)) / 86400000 > 100) throw ce_err('validation', 'Choose at most about three months at a time.');
  var want = function (t) { return !p.types || !p.types.length || p.types.indexOf(t) !== -1; };
  var inRange = function (d) { return d && d >= from && d <= to; };
  var ev = [];
  var batches = {};
  ce_live(P.store.all('Batches')).forEach(function (b) {
    if (!ce_can(P, user, 'batches', 'view') || !ce_inScope(P, user, CE_ENTITIES.batches, b) || b.status === 'Cancelled') return;
    if (p.centre_id && String(b.centre_id) !== String(p.centre_id)) return;
    if (p.batch_id && String(b.id) !== String(p.batch_id)) return;
    batches[b.id] = b;
  });
  var trainers = {};
  ce_live(P.store.all('Trainers')).forEach(function (t) { trainers[t.id] = t.name; });
  if (want('session')) ce_live(P.store.all('Sessions')).forEach(function (s) {
    var b = batches[s.batch_id];
    if (!b || !inRange(s.date) || s.status === 'Cancelled') return;
    var tid = s.trainer_id || b.lead_trainer_id;
    if (p.trainer_id && String(tid) !== String(p.trainer_id)) return;
    ev.push({ id: s.id, type: 'session', date: s.date, start: s.start_time || b.start_time, end: s.end_time || b.end_time, title: b.code + ' · Day ' + s.day_no,
      sub: [trainers[tid], b.venue].filter(Boolean).join(' · '), centre_id: b.centre_id, batch_id: b.id, trainer_id: tid || '', status: s.status, link: '#/batches/' + b.id });
  });
  if (want('assessment') && !p.trainer_id) ce_live(P.store.all('Assessments')).forEach(function (a) {
    var b = batches[a.batch_id];
    if (!b || !inRange(a.date)) return;
    ev.push({ id: a.id, type: 'assessment', date: a.date, title: a.name + ' · ' + b.code, sub: a.type, centre_id: b.centre_id, batch_id: b.id, link: '#/batches/' + b.id });
  });
  if (want('holiday')) ce_live(P.store.all('Holidays')).forEach(function (h) {
    if (!inRange(h.date) || (p.centre_id && h.centre_id && String(h.centre_id) !== String(p.centre_id))) return;
    if (h.centre_id && !ce_inScope(P, user, CE_ENTITIES.centres, { id: h.centre_id })) return;
    ev.push({ id: h.id, type: 'holiday', date: h.date, title: h.name, sub: h.centre_id ? ((ce_find(P, 'Centres', h.centre_id) || {}).code || '') : 'All centres', centre_id: h.centre_id || '' });
  });
  if (want('followup') && ce_can(P, user, 'enquiries', 'view') && !p.batch_id && !p.trainer_id) {
    var finals = ce_enquiryStages(P).filter(function (s) { return s.final; }).map(function (s) { return s.value; });
    ce_live(P.store.all('Enquiries')).forEach(function (e) {
      if (!inRange(e.next_followup_date) || finals.indexOf(e.stage) !== -1 || !ce_inScope(P, user, CE_ENTITIES.enquiries, e)) return;
      if (p.centre_id && e.centre_pref_id && String(e.centre_pref_id) !== String(p.centre_id)) return;
      ev.push({ id: e.id, type: 'followup', date: e.next_followup_date, title: 'Follow up: ' + e.name, sub: e.phone, centre_id: e.centre_pref_id || '', link: '#/enquiries/list/' + e.id });
    });
  }
  if (want('task') && ce_can(P, user, 'tasks', 'view') && !p.batch_id && !p.trainer_id) ce_live(P.store.all('Tasks')).forEach(function (t) {
    if (!inRange(t.due_date) || t.status === 'Done' || t.status === 'Cancelled' || !ce_inScope(P, user, CE_ENTITIES.tasks, t)) return;
    if (t.created_by === CE_ALERT_SYSTEM && /^Appointment: /.test(t.title)) return; // the appointment itself is shown
    if (p.centre_id && t.centre_id && String(t.centre_id) !== String(p.centre_id)) return;
    ev.push({ id: t.id, type: 'task', date: t.due_date, title: t.title, sub: t.priority, centre_id: t.centre_id || '', mine: String(t.assignee_user_id) === String(user.id), link: '#/tasks/list/' + t.id });
  });
  if (ce_can(P, user, 'placements', 'view') && !p.batch_id && !p.trainer_id) {
    if (want('drive')) ce_live(P.store.all('PlacementDrives')).forEach(function (d) {
      if (!inRange(d.date) || d.status === 'Cancelled' || !ce_inScope(P, user, CE_ENTITIES.drives, d)) return;
      if (p.centre_id && String(d.centre_id) !== String(p.centre_id)) return;
      ev.push({ id: d.id, type: 'drive', date: d.date, title: 'Drive: ' + (d.title || d.role || ''), sub: (ce_find(P, 'Employers', d.employer_id) || {}).name || '', centre_id: d.centre_id, link: '#/placements/drives/' + d.id });
    });
    if (want('placement')) ce_live(P.store.all('PlacementFollowups')).forEach(function (f) {
      if (f.checked_on || !inRange(f.due_date)) return;
      var pl = ce_find(P, 'Placements', f.placement_id);
      if (!pl || ce_true(pl.is_deleted) || pl.status === 'Left' || !ce_inScope(P, user, CE_ENTITIES.placements, pl)) return;
      if (p.centre_id && String(pl.centre_id) !== String(p.centre_id)) return;
      ev.push({ id: f.id, type: 'placement', date: f.due_date, title: f.due_month + '-month check: ' + ((ce_find(P, 'Students', pl.student_id) || {}).name || ''), sub: pl.employer_name || '', centre_id: pl.centre_id, link: '#/placements/list/' + pl.id });
    });
  }
  if (want('appointment') && !p.batch_id && !p.trainer_id) ce_live(P.store.all('Appointments')).forEach(function (a) {
    if (!inRange(a.date) || a.status === 'Cancelled' || !ce_inScope(P, user, CE_ENTITIES.appointments, a)) return;
    if (p.centre_id && String(a.centre_id) !== String(p.centre_id)) return;
    ev.push({ id: a.id, type: 'appointment', date: a.date, start: a.start_time, end: a.end_time, title: 'Appointment: ' + a.name, sub: a.purpose || a.phone, status: a.status, centre_id: a.centre_id,
      mine: String(a.user_id) === String(user.id), link: '#/calendar/appointments/' + a.id });
  });
  ev.sort(function (a, b) { return (a.date + (a.start || '00:00')).localeCompare(b.date + (b.start || '00:00')); });
  return { events: ev, clashes: ce_calClashes(P, user, from, to, batches) };
}

/** Double bookings among training sessions: the same trainer, the same room, or the same student in two places at once. */
function ce_calClashes(P, user, from, to, batchesIn) {
  var batches = batchesIn || {};
  if (!batchesIn) ce_live(P.store.all('Batches')).forEach(function (b) { if (ce_inScope(P, user, CE_ENTITIES.batches, b) && b.status !== 'Cancelled') batches[b.id] = b; });
  var sessions = ce_live(P.store.all('Sessions')).filter(function (s) { return batches[s.batch_id] && s.status !== 'Cancelled' && s.date >= from && s.date <= to; });
  var byDate = {};
  sessions.forEach(function (s) { (byDate[s.date] = byDate[s.date] || []).push(s); });
  var enrol = {};
  ce_live(P.store.all('BatchStudents')).forEach(function (x) { if (['dropped', 'removed'].indexOf(x.status) === -1) (enrol[x.batch_id] = enrol[x.batch_id] || []).push(x.student_id); });
  var trainers = {}, students = {};
  ce_live(P.store.all('Trainers')).forEach(function (t) { trainers[t.id] = t.name; });
  var out = [], seen = {};
  var hol = ce_live(P.store.all('Holidays'));
  sessions.forEach(function (s) {
    var B = batches[s.batch_id];
    var hd = hol.filter(function (x) { return x.date === s.date && (!x.centre_id || String(x.centre_id) === String(B.centre_id)); })[0];
    if (hd) out.push({ kind: 'holiday', date: s.date, batches: B.code, text: 'Training day ' + s.day_no + ' falls on a holiday (' + hd.name + ')' });
  });
  Object.keys(byDate).forEach(function (d) {
    var list = byDate[d];
    for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) {
      var a = list[i], b = list[j], A = batches[a.batch_id], B = batches[b.batch_id];
      if (a.batch_id === b.batch_id) continue;
      if (!ce_timesOverlap(a.start_time || A.start_time, a.end_time || A.end_time, b.start_time || B.start_time, b.end_time || B.end_time)) continue;
      var ta = a.trainer_id || A.lead_trainer_id, tb = b.trainer_id || B.lead_trainer_id;
      var pair = [A.code, B.code].sort().join(' & ');
      var add = function (kind, text) { var k = kind + '|' + d + '|' + pair + '|' + text; if (seen[k]) return; seen[k] = true; out.push({ kind: kind, date: d, batches: pair, text: text }); };
      if (ta && ta === tb) add('trainer', (trainers[ta] || 'Trainer') + ' is in two batches at once');
      if (A.venue && B.venue && String(A.centre_id) === String(B.centre_id) && String(A.venue).trim().toLowerCase() === String(B.venue).trim().toLowerCase()) add('room', 'Room "' + A.venue + '" is booked twice');
      var both = (enrol[A.id] || []).filter(function (sid) { return (enrol[B.id] || []).indexOf(sid) !== -1; });
      if (both.length) {
        if (!Object.keys(students).length) ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s.name; });
        add('student', both.length + ' student(s) in both batches: ' + both.slice(0, 5).map(function (sid) { return students[sid] || sid; }).join(', '));
      }
    }
  });
  return out.sort(function (a, b) { return a.date.localeCompare(b.date); });
}

/** Upcoming appointments for staff (with schedule names). */
function ce_apptList(P, user, p) {
  ce_require(P, user, 'calendar', 'view');
  var from = p.from || ce_addDays(ce_localToday(P), -7);
  var sch = {};
  ce_live(P.store.all('AppointmentSchedules')).forEach(function (s) { sch[s.id] = s.name; });
  return ce_live(P.store.all('Appointments')).filter(function (a) { return a.date >= from && ce_inScope(P, user, CE_ENTITIES.appointments, a); })
    .map(function (a) { var r = ce_clean(a); r.schedule_name = sch[a.schedule_id] || ''; return r; })
    .sort(function (a, b) { return (a.date + a.start_time).localeCompare(b.date + b.start_time); });
}

/* ====================================================================== */
/* 3a: Student fees — plans, accounts, discounts, receipts, refunds, dues */
/* Amounts are stored in rupees and added up in paise.                    */
/* ====================================================================== */
var CE_FEE_MODES = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'];
var CE_FEE_APPROVERS = ['super_admin', 'founder_ceo'];

function ce_feeInstalments(v) {
  var list = ce_json(v, []);
  return Array.isArray(list) ? list.map(function (x) { return { label: String(x.label || '').trim(), amount: ce_rupees(ce_paise(x.amount)), due_days: Number(x.due_days) || 0 }; }) : [];
}

CE_HOOKS.feeplans = {
  validate: function (P, user, merged, current, isNew, data) {
    var c = ce_find(P, 'Courses', merged.course_id);
    if (!c) throw ce_err('validation', 'Choose the course.');
    var inst = ce_feeInstalments(merged.instalments);
    if (!inst.length) throw ce_err('validation', 'Add at least one instalment (or one line for the full fee).');
    var total = 0;
    inst.forEach(function (x, i) {
      if (!x.label) x.label = inst.length === 1 ? 'Full fee' : 'Instalment ' + (i + 1);
      if (!(ce_paise(x.amount) > 0)) throw ce_err('validation', 'Each instalment needs an amount.');
      if (x.due_days < 0 || x.due_days > 730) throw ce_err('validation', 'Days after batch start must be 0 to 730.');
      total += ce_paise(x.amount);
    });
    data.instalments = JSON.stringify(inst);
    data.total = ce_rupees(total);
    if (isNew && merged.active === undefined) data.active = true;
  }
};

function ce_feeSums(P, fee) {
  var paid = 0, refunded = 0, pendingRefund = 0;
  ce_live(P.store.all('FeeReceipts')).forEach(function (r) {
    if (String(r.fee_id) !== String(fee.id) || r.status === 'cancelled') return;
    if (r.kind === 'payment') paid += ce_paise(r.amount);
    else if (r.kind === 'refund' && r.status === 'approved') refunded += ce_paise(r.amount);
    else if (r.kind === 'refund' && r.status === 'pending') pendingRefund += ce_paise(r.amount);
  });
  var gross = ce_paise(fee.gross), disc = fee.discount_status === 'approved' ? ce_paise(fee.discount) : 0;
  var net = gross - disc, balance = net - paid + refunded;
  return { gross: gross, discount: disc, net: net, paid: paid, refunded: refunded, pending_refund: pendingRefund, balance: balance };
}

/** Balance and what is due by a date (instalments due on/before it). */
function ce_feeStatus(P, fee, today) {
  var s = ce_feeSums(P, fee);
  var sched = ce_json(fee.schedule, []);
  var dueByToday = 0, nextDue = '', nextAmt = 0;
  var cum = 0;
  sched.forEach(function (x) { cum += ce_paise(x.amount); if (x.due_date <= today) dueByToday = cum; });
  // Instalments are scaled down proportionally when there is a discount.
  var scale = s.gross ? s.net / s.gross : 1;
  dueByToday = Math.round(dueByToday * scale);
  var paidNet = s.paid - s.refunded;
  var overdue = Math.max(0, dueByToday - paidNet);
  cum = 0;
  for (var i = 0; i < sched.length; i++) {
    cum += Math.round(ce_paise(sched[i].amount) * scale);
    if (cum > paidNet) { nextDue = sched[i].due_date; nextAmt = cum - paidNet; break; }
  }
  return {
    gross: ce_rupees(s.gross), discount: ce_rupees(s.discount), net: ce_rupees(s.net), paid: ce_rupees(s.paid), refunded: ce_rupees(s.refunded),
    pending_refund: ce_rupees(s.pending_refund), balance: ce_rupees(s.balance), overdue: ce_rupees(overdue),
    next_due_date: s.balance > 0 ? nextDue : '', next_due_amount: s.balance > 0 ? ce_rupees(Math.min(nextAmt, s.balance)) : 0,
    state: fee.status === 'cancelled' ? 'Cancelled' : s.balance <= 0 ? 'Paid' : overdue > 0 ? 'Overdue' : paidNet > 0 ? 'Part paid' : 'Due'
  };
}

function ce_feeFor(P, user, id, op) {
  ce_require(P, user, 'fees', op || 'view');
  var f = ce_find(P, 'StudentFees', id);
  if (!f) throw ce_err('not_found', 'Fee account not found.');
  var b = ce_find(P, 'Batches', f.batch_id);
  if (!b || !ce_inScope(P, user, CE_ENTITIES.batches, b)) throw ce_err('not_found', 'Fee account not found.');
  return f;
}

/** Creates fee accounts for enrolled students of a paid course's batch (idempotent). p: { batch_id, plan_id } */
function ce_feeSetup(P, user, p) {
  ce_requireAny(P, user, 'fees', ['create', 'edit']);
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var course = ce_find(P, 'Courses', b.course_id) || {};
  var plans = ce_live(P.store.all('FeePlans')).filter(function (x) { return String(x.course_id) === String(course.id) && ce_true(x.active); });
  var plan = p.plan_id ? plans.filter(function (x) { return x.id === p.plan_id; })[0] : plans[0];
  var inst;
  if (plan) inst = ce_feeInstalments(plan.instalments);
  else if (ce_true(course.is_paid) && ce_paise(course.fee_amount) > 0) inst = [{ label: 'Full fee', amount: ce_rupees(ce_paise(course.fee_amount)), due_days: 0 }];
  else throw ce_err('validation', 'This course has no fee. Mark the course as paid with a fee, or add a fee plan.');
  var start = b.start_date || ce_localToday(P);
  var schedule = inst.map(function (x) { return { label: x.label, amount: x.amount, due_date: ce_addDays(start, x.due_days) }; });
  var gross = schedule.reduce(function (a, x) { return a + ce_paise(x.amount); }, 0);
  var have = {};
  ce_live(P.store.all('StudentFees')).forEach(function (f) { if (String(f.batch_id) === String(b.id)) have[f.student_id] = true; });
  var made = 0;
  ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && ['removed', 'dropped'].indexOf(x.status) === -1; }).forEach(function (x) {
    if (have[x.student_id]) return;
    var row = { id: P.store.nextId('FEE'), student_id: x.student_id, batch_id: b.id, centre_id: b.centre_id, plan_id: plan ? plan.id : '', gross: ce_rupees(gross),
      discount: 0, discount_reason: '', discount_status: '', discount_requested_by: '', discount_approved_by: '', schedule: JSON.stringify(schedule), status: 'open', notes: '' };
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
    P.store.insert('StudentFees', row);
    made++;
  });
  if (made) ce_audit(P, user.email, 'create', 'fees', b.id, made + ' fee account(s) for ' + b.code);
  return ce_feeBatch(P, user, { batch_id: b.id });
}

function ce_feeRow(P, f, today, names) {
  var r = ce_clean(f);
  r.schedule = ce_json(f.schedule, []);
  r.student_name = names[f.student_id] ? names[f.student_id].name : f.student_id;
  r.phone = names[f.student_id] ? names[f.student_id].phone : '';
  var st = ce_feeStatus(P, f, today);
  Object.keys(st).forEach(function (k) { r[k] = st[k]; });
  return r;
}

function ce_feeBatch(P, user, p) {
  ce_require(P, user, 'fees', 'view');
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var course = ce_find(P, 'Courses', b.course_id) || {};
  var today = ce_localToday(P), names = {};
  ce_live(P.store.all('Students')).forEach(function (s) { names[s.id] = s; });
  var accounts = ce_live(P.store.all('StudentFees')).filter(function (f) { return String(f.batch_id) === String(b.id); }).map(function (f) { return ce_feeRow(P, f, today, names); })
    .sort(function (a, c) { return a.student_name.localeCompare(c.student_name); });
  var enrolled = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && ['removed', 'dropped'].indexOf(x.status) === -1; }).length;
  var tot = function (k) { return ce_rupees(accounts.reduce(function (a, x) { return a + (x.status === 'cancelled' ? 0 : ce_paise(x[k])); }, 0)); };
  return {
    batch: { id: b.id, code: b.code, start_date: b.start_date }, course: { name: course.name, is_paid: ce_true(course.is_paid), fee_amount: course.fee_amount },
    plans: ce_live(P.store.all('FeePlans')).filter(function (x) { return String(x.course_id) === String(course.id) && ce_true(x.active); }).map(ce_clean),
    accounts: accounts, missing: Math.max(0, enrolled - accounts.length),
    totals: { net: tot('net'), paid: tot('paid'), refunded: tot('refunded'), balance: tot('balance'), overdue: tot('overdue') },
    can_collect: ce_canAny(P, user, 'fees', ['create', 'edit']), can_approve: CE_FEE_APPROVERS.indexOf(user.role) !== -1
  };
}

/** One account with its receipts. */
function ce_feeDetail(P, user, p) {
  var f = ce_feeFor(P, user, p.id);
  var names = {};
  ce_live(P.store.all('Students')).forEach(function (s) { names[s.id] = s; });
  var r = ce_feeRow(P, f, ce_localToday(P), names);
  r.receipts = ce_live(P.store.all('FeeReceipts')).filter(function (x) { return String(x.fee_id) === String(f.id); })
    .sort(function (a, c) { return String(a.date + a.created_at).localeCompare(String(c.date + c.created_at)); }).map(ce_clean);
  r.can_collect = ce_canAny(P, user, 'fees', ['create', 'edit']);
  r.can_approve = CE_FEE_APPROVERS.indexOf(user.role) !== -1;
  return r;
}

/** p: { id, amount, reason } — a discount / scholarship. Approvers' own requests are approved at once. */
function ce_feeDiscount(P, user, p) {
  ce_requireAny(P, user, 'fees', ['create', 'edit']);
  var f = ce_feeFor(P, user, p.id);
  var amt = ce_paise(p.amount);
  if (amt < 0 || amt > ce_paise(f.gross)) throw ce_err('validation', 'Discount must be between 0 and the full fee.');
  if (!String(p.reason || '').trim()) throw ce_err('validation', 'Give the reason (e.g. scholarship, BPL card).');
  var self = CE_FEE_APPROVERS.indexOf(user.role) !== -1;
  P.store.update('StudentFees', f, { discount: ce_rupees(amt), discount_reason: String(p.reason).trim().slice(0, 300), discount_status: amt ? (self ? 'approved' : 'pending') : '',
    discount_requested_by: user.email, discount_approved_by: self && amt ? user.email : '', updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'discount', 'fees', f.id, 'Discount ₹' + ce_rupees(amt) + (self ? ' approved' : ' requested') + ': ' + p.reason);
  return ce_feeDetail(P, user, { id: f.id });
}

/** p: { id, approve } — approve or reject a pending discount (not your own request). */
function ce_feeDiscountDecide(P, user, p) {
  if (CE_FEE_APPROVERS.indexOf(user.role) === -1) throw ce_err('forbidden', 'Only the Founder & CEO or a Super Admin can approve discounts.');
  var f = ce_feeFor(P, user, p.id);
  if (f.discount_status !== 'pending') throw ce_err('validation', 'No discount is waiting for approval.');
  if (String(f.discount_requested_by).toLowerCase() === String(user.email).toLowerCase() && user.role !== 'super_admin') throw ce_err('forbidden', 'Someone else must approve your own request.');
  P.store.update('StudentFees', f, { discount_status: p.approve ? 'approved' : 'rejected', discount_approved_by: user.email, updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, p.approve ? 'approve' : 'reject', 'fees', f.id, 'Discount ₹' + f.discount + (p.approve ? ' approved' : ' rejected'));
  return ce_feeDetail(P, user, { id: f.id });
}

/** Payment receipts: PREFIX/FY/0001 with no gaps; refunds have their own series PREFIX/FY/R0001. */
function ce_nextReceiptNo(P, date, refund) {
  var prefix = String(ce_settingsMap(P).receipt_prefix || 'RCPT').trim();
  var stem = prefix + '/' + ce_fy(date) + '/' + (refund ? 'R' : '');
  var n = P.store.all('FeeReceipts').filter(function (r) { return String(r.receipt_no).indexOf(stem) === 0 && (refund || !/\/R\d+$/.test(String(r.receipt_no))); }).length + 1;
  return stem + ce_pad(n, 4);
}

/** p: { id, amount, date, mode, reference } — records a payment and returns the receipt data. */
function ce_feePay(P, user, p) {
  ce_requireAny(P, user, 'fees', ['create', 'edit']);
  var f = ce_feeFor(P, user, p.id);
  if (f.status === 'cancelled') throw ce_err('validation', 'This fee account is cancelled.');
  var amt = ce_paise(p.amount);
  if (!(amt > 0)) throw ce_err('validation', 'Enter the amount received.');
  var bal = ce_feeSums(P, f).balance;
  if (amt > bal) throw ce_err('validation', 'That is more than the balance (₹' + ce_rupees(bal) + ').');
  if (isNaN(ce_dateToUTC(p.date)) || p.date > ce_localToday(P)) throw ce_err('validation', 'Enter the date received (not in the future).');
  if (CE_FEE_MODES.indexOf(p.mode) === -1) throw ce_err('validation', 'Choose how it was paid.');
  if (p.mode !== 'Cash' && !String(p.reference || '').trim()) throw ce_err('validation', 'Enter the UPI / card / bank / cheque reference number.');
  var row = { id: P.store.nextId('RCP'), fee_id: f.id, student_id: f.student_id, batch_id: f.batch_id, centre_id: f.centre_id, kind: 'payment', receipt_no: ce_nextReceiptNo(P, p.date),
    date: p.date, amount: ce_rupees(amt), mode: p.mode, reference: String(p.reference || '').trim().slice(0, 80), status: 'valid', reason: '', requested_by: user.email, approved_by: '', file_id: '' };
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('FeeReceipts', row);
  ce_audit(P, user.email, 'payment', 'fees', f.id, 'Receipt ' + row.receipt_no + ': ₹' + row.amount + ' by ' + row.mode);
  return { receipt: ce_feeReceiptData(P, row), account: ce_feeDetail(P, user, { id: f.id }) };
}

/** Everything a printed receipt shows. */
function ce_feeReceiptData(P, r) {
  var f = ce_find(P, 'StudentFees', r.fee_id) || {};
  var s = ce_find(P, 'Students', r.student_id) || {};
  var b = ce_find(P, 'Batches', r.batch_id) || {};
  var c = ce_find(P, 'Courses', b.course_id) || {};
  var ce = ce_find(P, 'Centres', r.centre_id) || {};
  var st = ce_settingsMap(P);
  var sums = ce_feeSums(P, f);
  return { id: r.id, receipt_no: r.receipt_no, date: r.date, amount: r.amount, mode: r.mode, reference: r.reference, status: r.status, kind: r.kind,
    student: { id: s.id, name: s.name, phone: s.phone, guardian_name: s.guardian_name }, course: c.name || '', batch: b.code || '', centre: ce.name || '',
    fee: { net: ce_rupees(sums.net), paid: ce_rupees(sums.paid - sums.refunded), balance: ce_rupees(sums.balance) }, received_by: r.requested_by,
    org: { name: st.org_name, address: st.org_address, phone: st.org_phone, email: st.org_email, pan: st.org_pan, gstin: st.org_gstin, signatory_name: st.signatory_name, signatory_designation: st.signatory_designation } };
}

function ce_feeReceipt(P, user, p) {
  ce_require(P, user, 'fees', 'view');
  var r = ce_find(P, 'FeeReceipts', p.receipt_id);
  if (!r) throw ce_err('not_found', 'Receipt not found.');
  ce_feeFor(P, user, r.fee_id);
  return ce_feeReceiptData(P, r);
}

/** p: { receipt_id, html } — keep the receipt PDF in Drive. */
function ce_feeReceiptFile(P, user, p) {
  ce_requireAny(P, user, 'fees', ['create', 'edit']);
  var r = ce_find(P, 'FeeReceipts', p.receipt_id);
  if (!r) throw ce_err('not_found', 'Receipt not found.');
  ce_feeFor(P, user, r.fee_id);
  var html = String(p.html || '');
  if (html.length < 200 || html.length > 3000000) throw ce_err('validation', 'Receipt content missing or too large.');
  var ce = ce_find(P, 'Centres', r.centre_id) || {};
  var id = P.drive.saveHtmlAsPdf(['Centres', ce.code || 'NA', 'Fees', ce_fy(r.date)], String(r.receipt_no).replace(/\//g, '-') + '.pdf', html);
  P.store.update('FeeReceipts', r, { file_id: id || '', updated_at: P.now(), updated_by: user.email });
  return ce_clean(ce_find(P, 'FeeReceipts', r.id));
}

function ce_feeReceiptDownload(P, user, p) {
  ce_require(P, user, 'fees', 'view');
  var r = ce_find(P, 'FeeReceipts', p.receipt_id);
  if (!r) throw ce_err('not_found', 'Receipt not found.');
  ce_feeFor(P, user, r.fee_id);
  if (!r.file_id) throw ce_err('not_found', 'No PDF stored for this receipt yet.');
  return { name: String(r.receipt_no).replace(/\//g, '-') + '.pdf', mime: 'application/pdf', data: P.drive.readFile(r.file_id) };
}

/** p: { id, amount, reason } — refund request; an approver (not the requester) approves it. */
function ce_feeRefund(P, user, p) {
  ce_requireAny(P, user, 'fees', ['create', 'edit']);
  var f = ce_feeFor(P, user, p.id);
  var s = ce_feeSums(P, f);
  var amt = ce_paise(p.amount);
  if (!(amt > 0) || amt > s.paid - s.refunded - s.pending_refund) throw ce_err('validation', 'A refund can be at most what was paid (₹' + ce_rupees(s.paid - s.refunded - s.pending_refund) + ').');
  if (!String(p.reason || '').trim()) throw ce_err('validation', 'Give the reason for the refund.');
  var row = { id: P.store.nextId('RCP'), fee_id: f.id, student_id: f.student_id, batch_id: f.batch_id, centre_id: f.centre_id, kind: 'refund', receipt_no: '',
    date: ce_localToday(P), amount: ce_rupees(amt), mode: p.mode && CE_FEE_MODES.indexOf(p.mode) !== -1 ? p.mode : 'Bank transfer', reference: String(p.reference || '').slice(0, 80),
    status: 'pending', reason: String(p.reason).trim().slice(0, 300), requested_by: user.email, approved_by: '', file_id: '' };
  var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('FeeReceipts', row);
  ce_audit(P, user.email, 'refund_request', 'fees', f.id, 'Refund ₹' + row.amount + ' requested: ' + row.reason);
  return ce_feeDetail(P, user, { id: f.id });
}

/** p: { receipt_id, approve, reference, date } */
function ce_feeRefundDecide(P, user, p) {
  if (CE_FEE_APPROVERS.indexOf(user.role) === -1) throw ce_err('forbidden', 'Only the Founder & CEO or a Super Admin can approve refunds.');
  var r = ce_find(P, 'FeeReceipts', p.receipt_id);
  if (!r || r.kind !== 'refund' || r.status !== 'pending') throw ce_err('validation', 'No refund is waiting for approval.');
  ce_feeFor(P, user, r.fee_id);
  if (String(r.requested_by).toLowerCase() === String(user.email).toLowerCase() && user.role !== 'super_admin') throw ce_err('forbidden', 'Someone else must approve your own refund request.');
  var ch = { status: p.approve ? 'approved' : 'rejected', approved_by: user.email, updated_at: P.now(), updated_by: user.email };
  if (p.approve) { ch.date = p.date && !isNaN(ce_dateToUTC(p.date)) ? p.date : ce_localToday(P); if (p.reference) ch.reference = String(p.reference).slice(0, 80); ch.receipt_no = ce_nextReceiptNo(P, ch.date, true); }
  P.store.update('FeeReceipts', r, ch);
  ce_audit(P, user.email, p.approve ? 'approve' : 'reject', 'fees', r.fee_id, 'Refund ₹' + r.amount + (p.approve ? ' approved' : ' rejected'));
  return ce_feeDetail(P, user, { id: r.fee_id });
}

/** p: { receipt_id, reason } — Super Admin only; for receipts entered by mistake. */
function ce_feeCancelReceipt(P, user, p) {
  if (user.role !== 'super_admin') throw ce_err('forbidden', 'Only a Super Admin can cancel a receipt.');
  var r = ce_find(P, 'FeeReceipts', p.receipt_id);
  if (!r || r.kind !== 'payment' || r.status === 'cancelled') throw ce_err('validation', 'Receipt not found or already cancelled.');
  if (!String(p.reason || '').trim()) throw ce_err('validation', 'Give the reason.');
  P.store.update('FeeReceipts', r, { status: 'cancelled', reason: String(p.reason).trim().slice(0, 300), updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'cancel', 'fees', r.fee_id, 'Receipt ' + r.receipt_no + ' cancelled: ' + p.reason);
  return ce_feeDetail(P, user, { id: r.fee_id });
}

/** Dues across visible batches. p: { filter: all|due|overdue|paid, centre_id } */
function ce_feeDues(P, user, p) {
  ce_require(P, user, 'fees', 'view');
  var today = ce_localToday(P), names = {}, batches = {};
  ce_live(P.store.all('Students')).forEach(function (s) { names[s.id] = s; });
  ce_live(P.store.all('Batches')).forEach(function (b) { if (ce_inScope(P, user, CE_ENTITIES.batches, b)) batches[b.id] = b; });
  return ce_live(P.store.all('StudentFees')).filter(function (f) { return batches[f.batch_id] && f.status !== 'cancelled' && (!p.centre_id || String(f.centre_id) === String(p.centre_id)); })
    .map(function (f) { var r = ce_feeRow(P, f, today, names); r.batch_code = batches[f.batch_id].code; return r; })
    .filter(function (r) { return !p.filter || p.filter === 'all' || (p.filter === 'overdue' ? r.state === 'Overdue' : p.filter === 'paid' ? r.state === 'Paid' : r.state !== 'Paid'); })
    .sort(function (a, b) { return (b.overdue - a.overdue) || String(a.next_due_date || '9').localeCompare(String(b.next_due_date || '9')); });
}

/** Collections and refunds by date and mode. p: { from, to, centre_id } */
function ce_feeCollection(P, user, p) {
  ce_require(P, user, 'fees', 'view');
  var from = p.from || ce_localToday(P), to = p.to || from;
  var batches = {}, names = {};
  ce_live(P.store.all('Batches')).forEach(function (b) { if (ce_inScope(P, user, CE_ENTITIES.batches, b)) batches[b.id] = b; });
  ce_live(P.store.all('Students')).forEach(function (s) { names[s.id] = s.name; });
  var rows = ce_live(P.store.all('FeeReceipts')).filter(function (r) {
    return batches[r.batch_id] && r.date >= from && r.date <= to && (!p.centre_id || String(r.centre_id) === String(p.centre_id)) &&
      ((r.kind === 'payment' && r.status === 'valid') || (r.kind === 'refund' && r.status === 'approved'));
  }).map(function (r) { var c = ce_clean(r); c.student_name = names[r.student_id] || r.student_id; c.batch_code = batches[r.batch_id].code; return c; })
    .sort(function (a, b) { return String(a.date + a.receipt_no).localeCompare(String(b.date + b.receipt_no)); });
  var byMode = {}, total = 0, refunds = 0;
  rows.forEach(function (r) {
    var a = ce_paise(r.amount);
    if (r.kind === 'refund') { refunds += a; return; }
    total += a; byMode[r.mode] = (byMode[r.mode] || 0) + a;
  });
  Object.keys(byMode).forEach(function (k) { byMode[k] = ce_rupees(byMode[k]); });
  return { from: from, to: to, rows: rows, by_mode: byMode, collected: ce_rupees(total), refunded: ce_rupees(refunds), net: ce_rupees(total - refunds) };
}

/* ====================================================================== */
/* 3b: Stipends — rules per course, monthly runs from attendance,          */
/*     approval, payout with reference, bank sheet, register              */
/* ====================================================================== */
var CE_STIPEND_BASES = ['per_day', 'per_month', 'lump_sum'];
var CE_STIPEND_MODES = ['Bank transfer', 'UPI', 'Cash', 'Cheque', 'DBT'];

CE_HOOKS.stipendrules = {
  validate: function (P, user, merged, current, isNew, data) {
    if (!ce_find(P, 'Courses', merged.course_id)) throw ce_err('validation', 'Choose the course.');
    if (CE_STIPEND_BASES.indexOf(merged.basis) === -1) throw ce_err('validation', 'Choose how the stipend is paid: per day attended, per month or once at the end.');
    if (!(ce_paise(merged.rate) > 0)) throw ce_err('validation', 'Enter the amount.');
    data.rate = ce_rupees(ce_paise(merged.rate));
    var pct = merged.min_attendance_pct === '' || merged.min_attendance_pct === undefined ? 0 : Number(merged.min_attendance_pct);
    if (isNaN(pct) || pct < 0 || pct > 100) throw ce_err('validation', 'Minimum attendance must be 0–100 %.');
    data.min_attendance_pct = pct;
    data.require_bank = merged.require_bank === true || merged.require_bank === 'yes' || merged.require_bank === 'true' ? 'yes' : 'no';
    if (isNew && merged.active === undefined) data.active = true;
  }
};

function ce_monthBounds(period) {
  if (!/^\d{4}-\d{2}$/.test(String(period || ''))) throw ce_err('validation', 'Choose the month (YYYY-MM).');
  var y = Number(period.slice(0, 4)), m = Number(period.slice(5, 7));
  var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: period + '-01', to: period + '-' + ce_pad(last, 2) };
}

function ce_stpRunFor(P, user, id) {
  ce_require(P, user, 'stipends', 'view');
  var r = ce_find(P, 'StipendRuns', id);
  if (!r) throw ce_err('not_found', 'Stipend run not found.');
  ce_batchFor(P, user, r.batch_id, 'view');
  return r;
}

/** (Re)calculates a Draft run for one batch and month. p: { batch_id, period, rule_id } */
function ce_stpCalc(P, user, p) {
  ce_requireAny(P, user, 'stipends', ['create', 'edit']);
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var mb = ce_monthBounds(p.period);
  var rules = ce_live(P.store.all('StipendRules')).filter(function (r) { return String(r.course_id) === String(b.course_id) && ce_true(r.active); });
  var rule = p.rule_id ? rules.filter(function (r) { return r.id === p.rule_id; })[0] : rules[0];
  if (!rule) throw ce_err('validation', 'This course has no stipend rule. Add one on the Stipends page.');
  var run = ce_live(P.store.all('StipendRuns')).filter(function (r) { return String(r.batch_id) === String(b.id) && r.period === p.period && String(r.rule_id) === String(rule.id); })[0];
  if (run && run.status !== 'Draft') throw ce_err('validation', 'This month is already ' + run.status.toLowerCase() + '. Ask an approver to send it back to draft to recalculate.');
  if (!run) {
    run = { id: P.store.nextId('STR'), batch_id: b.id, centre_id: b.centre_id, rule_id: rule.id, period: p.period, status: 'Draft', submitted_by: '', approved_by: '', approved_at: '', notes: '' };
    var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { run[k] = st[k]; });
    P.store.insert('StipendRuns', run);
  }
  // Remove old draft lines, then rebuild.
  ce_live(P.store.all('StipendLines')).forEach(function (l) { if (String(l.run_id) === String(run.id)) P.store.update('StipendLines', l, { is_deleted: true, updated_at: P.now(), updated_by: user.email }); });
  var comp = ce_batchCompletion(P, b);
  var heldAll = ce_live(P.store.all('Sessions')).filter(function (s) { return String(s.batch_id) === String(b.id) && s.status === 'Held'; });
  var held = heldAll.filter(function (s) { return s.date >= mb.from && s.date <= mb.to; });
  var att = {};
  ce_live(P.store.all('Attendance')).forEach(function (a) { if (String(a.batch_id) === String(b.id)) att[a.session_id + '|' + a.student_id] = a.status; });
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s; });
  var rate = ce_paise(rule.rate), min = Number(rule.min_attendance_pct) || 0;
  var lastMonth = comp.training_over && heldAll.length && heldAll.map(function (s) { return s.date; }).sort().pop().slice(0, 7) === p.period;
  var rows = [];
  ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.batch_id) === String(b.id) && x.status !== 'removed'; }).forEach(function (x) {
    var s = students[x.student_id] || {};
    var mine = held.filter(function (se) { return !(x.status === 'dropped' && x.left_on && se.date > x.left_on); });
    var present = mine.filter(function (se) { var m = att[se.id + '|' + x.student_id]; return m === 'P' || m === 'L'; }).length;
    var pct = mine.length ? Math.round(present * 100 / mine.length) : null;
    var reasons = [], amount = 0;
    if (rule.basis === 'lump_sum') {
      var c = comp.students[x.student_id] || {};
      if (!lastMonth) reasons.push('Paid once, in the month training ends');
      else if (!c.completed) reasons.push('Did not complete training (attendance ' + (c.pct === null || c.pct === undefined ? '—' : c.pct + '%') + ')');
      amount = rate; pct = c.pct === undefined ? pct : c.pct;
    } else {
      if (!mine.length) reasons.push('No training days this month');
      else if (pct < min) reasons.push('Attendance ' + pct + '% is below ' + min + '%');
      amount = rule.basis === 'per_day' ? rate * present : rate;
    }
    if (x.status === 'dropped' && rule.basis !== 'per_day') reasons.push('Dropped out');
    if (rule.require_bank === 'yes' && (!s.bank_account_enc || !s.ifsc)) reasons.push('Bank account / IFSC missing');
    var eligible = !reasons.length;
    rows.push({ id: P.store.nextId('STL'), run_id: run.id, batch_id: b.id, student_id: x.student_id, days_held: mine.length, days_present: present, pct: pct === null ? '' : pct,
      eligible: eligible, reason: reasons.join('; '), amount: eligible ? ce_rupees(amount) : 0, status: eligible ? 'Pending' : 'Not eligible', paid_on: '', mode: '', reference: '' });
  });
  var stamp = ce_stamp(P, user.email);
  rows.forEach(function (r) { Object.keys(stamp).forEach(function (k) { r[k] = stamp[k]; }); });
  if (rows.length) P.store.insertMany('StipendLines', rows);
  ce_audit(P, user.email, 'calculate', 'stipends', run.id, b.code + ' ' + p.period + ': ' + rows.filter(function (r) { return r.eligible; }).length + ' eligible');
  return ce_stpRun(P, user, { id: run.id });
}

function ce_stpRun(P, user, p) {
  var r = ce_stpRunFor(P, user, p.id);
  var b = ce_find(P, 'Batches', r.batch_id) || {};
  var rule = ce_find(P, 'StipendRules', r.rule_id) || {};
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s; });
  var lines = ce_live(P.store.all('StipendLines')).filter(function (l) { return String(l.run_id) === String(r.id); }).map(function (l) {
    var c = ce_clean(l), s = students[l.student_id] || {};
    c.name = s.name || l.student_id; c.bank_account_masked = s.bank_account_masked || ''; c.ifsc = s.ifsc || ''; c.bank_name = s.bank_name || '';
    return c;
  }).sort(function (a, c) { return a.name.localeCompare(c.name); });
  var sum = function (st) { return ce_rupees(lines.filter(function (l) { return !st || st.indexOf(l.status) !== -1; }).reduce(function (a, l) { return a + ce_paise(l.amount); }, 0)); };
  var out = ce_clean(r);
  out.batch_code = b.code; out.rule = { name: rule.name, basis: rule.basis, rate: rule.rate, min_attendance_pct: rule.min_attendance_pct, require_bank: rule.require_bank };
  out.lines = lines;
  out.totals = { eligible: lines.filter(function (l) { return ce_true(l.eligible); }).length, amount: sum(['Pending', 'Approved', 'Paid']), paid: sum(['Paid']), unpaid: sum(['Pending', 'Approved']) };
  out.can_edit = ce_canAny(P, user, 'stipends', ['create', 'edit']);
  out.can_approve = CE_FEE_APPROVERS.indexOf(user.role) !== -1;
  out.can_bank_sheet = ['super_admin', 'founder_ceo', 'accounts'].indexOf(user.role) !== -1;
  return out;
}

/** p: { id, action: submit|approve|reject|withhold|release, line_id, reason } */
function ce_stpAction(P, user, p) {
  var r = ce_stpRunFor(P, user, p.id);
  var set = function (ch) { ch.updated_at = P.now(); ch.updated_by = user.email; P.store.update('StipendRuns', r, ch); };
  var lines = ce_live(P.store.all('StipendLines')).filter(function (l) { return String(l.run_id) === String(r.id); });
  if (p.action === 'submit') {
    ce_requireAny(P, user, 'stipends', ['create', 'edit']);
    if (r.status !== 'Draft') throw ce_err('validation', 'Only a draft can be submitted.');
    if (!lines.some(function (l) { return ce_true(l.eligible); })) throw ce_err('validation', 'Nobody is eligible this month.');
    set({ status: 'Submitted', submitted_by: user.email });
  } else if (p.action === 'approve' || p.action === 'reject') {
    if (CE_FEE_APPROVERS.indexOf(user.role) === -1) throw ce_err('forbidden', 'Only the Founder & CEO or a Super Admin can approve stipends.');
    if (r.status !== 'Submitted' && !(p.action === 'reject' && r.status === 'Approved' && !lines.some(function (l) { return l.status === 'Paid'; }))) throw ce_err('validation', 'Nothing waiting for approval.');
    if (p.action === 'approve' && String(r.submitted_by).toLowerCase() === String(user.email).toLowerCase() && user.role !== 'super_admin') throw ce_err('forbidden', 'Someone else must approve what you submitted.');
    if (p.action === 'approve') {
      set({ status: 'Approved', approved_by: user.email, approved_at: P.now() });
      lines.forEach(function (l) { if (l.status === 'Pending') P.store.update('StipendLines', l, { status: 'Approved', updated_at: P.now(), updated_by: user.email }); });
    } else {
      set({ status: 'Draft', approved_by: '', approved_at: '', notes: String(p.reason || '').slice(0, 300) });
      lines.forEach(function (l) { if (l.status === 'Approved') P.store.update('StipendLines', l, { status: 'Pending', updated_at: P.now(), updated_by: user.email }); });
    }
  } else if (p.action === 'withhold' || p.action === 'release') {
    if (CE_FEE_APPROVERS.indexOf(user.role) === -1) throw ce_err('forbidden', 'Only the Founder & CEO or a Super Admin can withhold a stipend.');
    var l = lines.filter(function (x) { return x.id === p.line_id; })[0];
    if (!l || !ce_true(l.eligible) || l.status === 'Paid') throw ce_err('validation', 'This line cannot be changed.');
    if (p.action === 'withhold' && !String(p.reason || '').trim()) throw ce_err('validation', 'Give the reason for withholding.');
    P.store.update('StipendLines', l, p.action === 'withhold' ? { status: 'Withheld', reason: String(p.reason).trim().slice(0, 300), updated_at: P.now(), updated_by: user.email }
      : { status: r.status === 'Approved' ? 'Approved' : 'Pending', reason: '', updated_at: P.now(), updated_by: user.email });
  } else throw ce_err('bad_request', 'Unknown action.');
  ce_audit(P, user.email, p.action, 'stipends', r.id, r.period + ' ' + p.action + (p.reason ? ': ' + p.reason : ''));
  return ce_stpRun(P, user, { id: r.id });
}

/** p: { id, line_ids (empty = all approved), paid_on, mode, reference } */
function ce_stpPay(P, user, p) {
  ce_requireAny(P, user, 'stipends', ['create', 'edit']);
  var r = ce_stpRunFor(P, user, p.id);
  if (r.status !== 'Approved') throw ce_err('validation', 'Stipends can be paid only after approval.');
  if (isNaN(ce_dateToUTC(p.paid_on)) || p.paid_on > ce_localToday(P)) throw ce_err('validation', 'Enter the payment date (not in the future).');
  if (CE_STIPEND_MODES.indexOf(p.mode) === -1) throw ce_err('validation', 'Choose how it was paid.');
  if (p.mode !== 'Cash' && !String(p.reference || '').trim()) throw ce_err('validation', 'Enter the bank / UPI / DBT reference (batch or UTR number).');
  var ids = p.line_ids && p.line_ids.length ? p.line_ids : null;
  var n = 0;
  ce_live(P.store.all('StipendLines')).forEach(function (l) {
    if (String(l.run_id) !== String(r.id) || l.status !== 'Approved' || (ids && ids.indexOf(l.id) === -1)) return;
    P.store.update('StipendLines', l, { status: 'Paid', paid_on: p.paid_on, mode: p.mode, reference: String(p.reference || '').trim().slice(0, 80), updated_at: P.now(), updated_by: user.email });
    n++;
  });
  if (!n) throw ce_err('validation', 'Nothing approved to pay.');
  var left = ce_live(P.store.all('StipendLines')).some(function (l) { return String(l.run_id) === String(r.id) && l.status === 'Approved'; });
  if (!left) P.store.update('StipendRuns', r, { status: 'Paid', updated_at: P.now(), updated_by: user.email });
  ce_audit(P, user.email, 'pay', 'stipends', r.id, n + ' stipend(s) paid ' + p.paid_on + ' ref ' + (p.reference || 'cash'));
  return ce_stpRun(P, user, { id: r.id });
}

/** Bank upload sheet with full account numbers (restricted roles; audited). */
function ce_stpBankSheet(P, user, p) {
  var r = ce_stpRunFor(P, user, p.id);
  if (['super_admin', 'founder_ceo', 'accounts'].indexOf(user.role) === -1) throw ce_err('forbidden', 'Your role cannot download bank details.');
  if (r.status !== 'Approved' && r.status !== 'Paid') throw ce_err('validation', 'Approve the stipends first.');
  var rows = [];
  ce_live(P.store.all('StipendLines')).forEach(function (l) {
    if (String(l.run_id) !== String(r.id) || l.status !== 'Approved') return;
    var s = ce_find(P, 'Students', l.student_id) || {};
    rows.push({ student_id: s.id, name: s.name, bank_name: s.bank_name || '', account: s.bank_account_enc ? P.crypto.decrypt(s.bank_account_enc) : '', ifsc: s.ifsc || '', amount: l.amount, phone: s.phone || '' });
  });
  ce_audit(P, user.email, 'reveal', 'stipends', r.id, 'Downloaded bank sheet (' + rows.length + ' accounts) for ' + r.period);
  return { period: r.period, rows: rows };
}

function ce_stpRuns(P, user, p) {
  ce_require(P, user, 'stipends', 'view');
  var batches = {};
  ce_live(P.store.all('Batches')).forEach(function (b) { if (ce_inScope(P, user, CE_ENTITIES.batches, b)) batches[b.id] = b; });
  var lines = ce_live(P.store.all('StipendLines'));
  return ce_live(P.store.all('StipendRuns')).filter(function (r) { return batches[r.batch_id] && (!p.batch_id || String(r.batch_id) === String(p.batch_id)); }).map(function (r) {
    var c = ce_clean(r), mine = lines.filter(function (l) { return String(l.run_id) === String(r.id); });
    c.batch_code = batches[r.batch_id].code;
    c.eligible = mine.filter(function (l) { return ce_true(l.eligible); }).length;
    c.amount = ce_rupees(mine.filter(function (l) { return ['Pending', 'Approved', 'Paid'].indexOf(l.status) !== -1; }).reduce(function (a, l) { return a + ce_paise(l.amount); }, 0));
    c.paid = ce_rupees(mine.filter(function (l) { return l.status === 'Paid'; }).reduce(function (a, l) { return a + ce_paise(l.amount); }, 0));
    return c;
  }).sort(function (a, b) { return (b.period + a.batch_code).localeCompare(a.period + b.batch_code); });
}

/** Register: one line per student per month. p: { from, to (YYYY-MM), batch_id, status } */
function ce_stpRegister(P, user, p) {
  ce_require(P, user, 'stipends', 'view');
  var runs = {};
  ce_stpRuns(P, user, { batch_id: p.batch_id }).forEach(function (r) { if ((!p.from || r.period >= p.from) && (!p.to || r.period <= p.to)) runs[r.id] = r; });
  var students = {};
  ce_live(P.store.all('Students')).forEach(function (s) { students[s.id] = s; });
  return ce_live(P.store.all('StipendLines')).filter(function (l) { return runs[l.run_id] && (!p.status || l.status === p.status); }).map(function (l) {
    var c = ce_clean(l), r = runs[l.run_id], s = students[l.student_id] || {};
    c.period = r.period; c.batch_code = r.batch_code; c.run_status = r.status; c.name = s.name || l.student_id; c.bank_account_masked = s.bank_account_masked || '';
    return c;
  }).sort(function (a, b) { return (a.period + a.batch_code + a.name).localeCompare(b.period + b.batch_code + b.name); });
}

/* ====================================================================== */
/* 3c: Expenses (approval, bills), trainer pay from sessions, costing     */
/* ====================================================================== */
var CE_EXPENSE_CATEGORIES = ['Trainer pay', 'Materials & kits', 'Venue / rent', 'Utilities', 'Travel', 'Food & refreshments', 'Printing & stationery', 'Assessment fee', 'Marketing & mobilisation', 'Staff salary', 'Other'];
var CE_EXPENSE_COUNTED = ['Approved', 'Paid'];

CE_HOOKS.expenses = {
  prepare: function (P, user, merged, data) {
    var b = merged.batch_id ? ce_find(P, 'Batches', merged.batch_id) : null;
    if (b) { merged.centre_id = b.centre_id; data.centre_id = b.centre_id; if (!merged.project_id) { merged.project_id = b.project_id; data.project_id = b.project_id; } }
  },
  validate: function (P, user, merged, current, isNew, data) {
    // Approval and payment fields change only through exp.decide / exp.paid / trainer pay.
    ['status', 'approved_by', 'approved_at', 'reject_reason', 'paid_on', 'mode', 'reference', 'bill_file_id', 'source', 'trainer_id', 'period'].forEach(function (k) { delete data[k]; });
    if (current && ['Approved', 'Paid'].indexOf(current.status) !== -1 && user.role !== 'super_admin') throw ce_err('validation', 'This expense is already ' + current.status.toLowerCase() + ' and cannot be changed.');
    if (merged.batch_id) { var b = ce_find(P, 'Batches', merged.batch_id); if (!b || !ce_inScope(P, user, CE_ENTITIES.batches, b)) throw ce_err('validation', 'Batch not found.'); }
    if (!ce_find(P, 'Centres', merged.centre_id)) throw ce_err('validation', 'Choose the centre (or a batch).');
    if (CE_EXPENSE_CATEGORIES.indexOf(merged.category) === -1) throw ce_err('validation', 'Choose a category.');
    if (!(ce_paise(merged.amount) > 0)) throw ce_err('validation', 'Enter the amount.');
    data.amount = ce_rupees(ce_paise(merged.amount));
    if (isNaN(ce_dateToUTC(merged.date)) || merged.date > ce_localToday(P)) throw ce_err('validation', 'Enter the expense date (not in the future).');
    if (!String(merged.description || '').trim()) throw ce_err('validation', 'Describe the expense.');
    if (isNew) { data.status = 'Submitted'; data.source = 'manual'; }
    else if (current && current.status === 'Rejected') { data.status = 'Submitted'; data.reject_reason = ''; } // resubmitted after a fix
  }
};

function ce_expFor(P, user, id) {
  ce_require(P, user, 'expenses', 'view');
  var e = ce_find(P, 'Expenses', id);
  if (!e || !ce_inScope(P, user, CE_ENTITIES.expenses, e)) throw ce_err('not_found', 'Expense not found.');
  return e;
}

/** p: { ids: [], approve, reason } — approver must not be the person who entered it (Super Admin excepted). */
function ce_expDecide(P, user, p) {
  if (CE_FEE_APPROVERS.indexOf(user.role) === -1) throw ce_err('forbidden', 'Only the Founder & CEO or a Super Admin can approve expenses.');
  if (!p.approve && !String(p.reason || '').trim()) throw ce_err('validation', 'Give the reason for rejecting.');
  var done = 0;
  (p.ids || []).forEach(function (id) {
    var e = ce_expFor(P, user, id);
    if (e.status !== 'Submitted') throw ce_err('validation', 'Expense ' + id + ' is not waiting for approval.');
    if (String(e.created_by).toLowerCase() === String(user.email).toLowerCase() && user.role !== 'super_admin') throw ce_err('forbidden', 'Someone else must approve expenses you entered.');
    P.store.update('Expenses', e, { status: p.approve ? 'Approved' : 'Rejected', approved_by: user.email, approved_at: P.now(), reject_reason: p.approve ? '' : String(p.reason).trim().slice(0, 300), updated_at: P.now(), updated_by: user.email });
    done++;
  });
  if (done) ce_audit(P, user.email, p.approve ? 'approve' : 'reject', 'expenses', '', done + ' expense(s) ' + (p.approve ? 'approved' : 'rejected'));
  return { updated: done };
}

/** p: { ids: [], paid_on, mode, reference } */
function ce_expPaid(P, user, p) {
  ce_requireAny(P, user, 'expenses', ['create', 'edit']);
  if (isNaN(ce_dateToUTC(p.paid_on)) || p.paid_on > ce_localToday(P)) throw ce_err('validation', 'Enter the payment date (not in the future).');
  if (!p.mode) throw ce_err('validation', 'Choose how it was paid.');
  if (p.mode !== 'Cash' && !String(p.reference || '').trim()) throw ce_err('validation', 'Enter the payment reference.');
  var done = 0;
  (p.ids || []).forEach(function (id) {
    var e = ce_expFor(P, user, id);
    if (e.status !== 'Approved') throw ce_err('validation', 'Expense ' + id + ' must be approved before it is paid.');
    P.store.update('Expenses', e, { status: 'Paid', paid_on: p.paid_on, mode: p.mode, reference: String(p.reference || '').trim().slice(0, 80), updated_at: P.now(), updated_by: user.email });
    done++;
  });
  if (done) ce_audit(P, user.email, 'pay', 'expenses', '', done + ' expense(s) paid ' + p.paid_on);
  return { updated: done };
}

/** p: { id, name, mime, data } — bill / voucher into Drive. */
function ce_expUpload(P, user, p) {
  ce_requireAny(P, user, 'expenses', ['create', 'edit']);
  var e = ce_expFor(P, user, p.id);
  var mime = String(p.mime || '');
  if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(mime)) throw ce_err('validation', 'Upload a PDF or a photo (JPG or PNG).');
  if (!p.data || String(p.data).length > 7000000) throw ce_err('validation', 'The file is empty or larger than 5 MB.');
  var centre = ce_find(P, 'Centres', e.centre_id) || {};
  var id = P.drive.saveFile(['Centres', centre.code || 'NA', 'Expenses', ce_fy(e.date)], e.id + ' ' + String(p.name || 'bill').replace(/[^\w.\- ]/g, '_').slice(0, 80), mime, p.data);
  P.store.update('Expenses', e, { bill_file_id: id || '', updated_at: P.now(), updated_by: user.email });
  return ce_clean(ce_find(P, 'Expenses', e.id));
}
function ce_expFile(P, user, p) {
  var e = ce_expFor(P, user, p.id);
  if (!e.bill_file_id) throw ce_err('not_found', 'No bill uploaded.');
  var data = P.drive.readFile(e.bill_file_id);
  var kind = /^JVBER/.test(data) ? ['pdf', 'application/pdf'] : /^iVBOR/.test(data) ? ['png', 'image/png'] : ['jpg', 'image/jpeg'];
  return { name: e.id + '-bill.' + kind[0], mime: kind[1], data: data };
}

/** Trainer pay worked out from the training days each trainer took. p: { batch_id, period (YYYY-MM, optional), commit } */
function ce_expTrainerPay(P, user, p) {
  ce_requireAny(P, user, 'expenses', ['create', 'edit']);
  var b = ce_batchFor(P, user, p.batch_id, 'view');
  var mb = p.period ? ce_monthBounds(p.period) : null;
  var held = ce_live(P.store.all('Sessions')).filter(function (s) { return String(s.batch_id) === String(b.id) && s.status === 'Held'; });
  var inPeriod = held.filter(function (s) { return !mb || (s.date >= mb.from && s.date <= mb.to); });
  var planned = ce_live(P.store.all('Sessions')).filter(function (s) { return String(s.batch_id) === String(b.id) && s.status !== 'Cancelled'; }).length;
  var checkins = {};
  ce_live(P.store.all('TrainerCheckins')).forEach(function (c) { if (String(c.batch_id) === String(b.id)) checkins[c.session_id] = c; });
  var byTrainer = {};
  inPeriod.forEach(function (s) {
    var tid = s.trainer_id || b.lead_trainer_id;
    if (!tid) return;
    var g = byTrainer[tid] = byTrainer[tid] || { days: 0, hours: 0, actual: 0 };
    g.days++;
    var c = checkins[s.id], h = 0;
    if (c && c.check_in_at && c.check_out_at) { h = (Date.parse(c.check_out_at) - Date.parse(c.check_in_at)) / 3600000; if (h > 0 && h < 14) g.actual++; else h = 0; }
    if (!h) { var a = ce_hm(s.start_time || b.start_time), z = ce_hm(s.end_time || b.end_time); h = a !== null && z !== null && z > a ? (z - a) / 60 : 0; }
    g.hours += h;
  });
  var existing = ce_live(P.store.all('Expenses')).filter(function (e) { return e.source === 'trainer_pay' && String(e.batch_id) === String(b.id) && String(e.period || '') === String(p.period || ''); });
  var lines = Object.keys(byTrainer).map(function (tid) {
    var t = ce_find(P, 'Trainers', tid) || {}, g = byTrainer[tid], rate = ce_paise(t.pay_rate), basis = t.pay_basis || '', amount = 0, note = '';
    g.hours = Math.round(g.hours * 4) / 4;
    if (!rate) note = 'No pay rate on the trainer record';
    else if (basis === 'Per hour') { amount = Math.round(rate * g.hours); note = g.hours + ' h × ₹' + ce_rupees(rate) + (g.actual ? ' (' + g.actual + ' day(s) from check-in/out)' : ' (scheduled hours)'); }
    else if (basis === 'Per day') { amount = rate * g.days; note = g.days + ' day(s) × ₹' + ce_rupees(rate); }
    else if (basis === 'Per batch') { amount = Math.round(rate * g.days / Math.max(planned, 1)); note = g.days + ' of ' + planned + ' day(s) of the batch fee ₹' + ce_rupees(rate); }
    else note = 'Paid monthly as staff: record the salary as a "Staff salary" expense';
    var cur = existing.filter(function (e) { return String(e.trainer_id) === String(tid); })[0];
    return { trainer_id: tid, trainer: t.name || tid, basis: basis, days: g.days, hours: g.hours, amount: ce_rupees(amount), note: note,
      existing: cur ? { id: cur.id, status: cur.status, amount: cur.amount } : null };
  });
  if (p.commit) {
    var made = 0;
    lines.forEach(function (l) {
      if (!ce_paise(l.amount)) return;
      var desc = 'Trainer pay: ' + l.trainer + ', ' + b.code + (p.period ? ' (' + p.period + ')' : '') + ' — ' + l.note;
      if (l.existing) {
        if (l.existing.status !== 'Submitted' && l.existing.status !== 'Rejected') return;
        P.store.update('Expenses', ce_find(P, 'Expenses', l.existing.id), { amount: l.amount, description: desc, status: 'Submitted', reject_reason: '', updated_at: P.now(), updated_by: user.email });
      } else {
        var row = { id: P.store.nextId('EXP'), date: mb ? (mb.to < ce_localToday(P) ? mb.to : ce_localToday(P)) : ce_localToday(P), centre_id: b.centre_id, batch_id: b.id, project_id: b.project_id,
          category: 'Trainer pay', description: desc, vendor: l.trainer, amount: l.amount, status: 'Submitted', source: 'trainer_pay', trainer_id: l.trainer_id, period: p.period || '',
          approved_by: '', approved_at: '', reject_reason: '', paid_on: '', mode: '', reference: '', bill_file_id: '' };
        var st = ce_stamp(P, user.email); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
        P.store.insert('Expenses', row);
      }
      made++;
    });
    if (made) ce_audit(P, user.email, 'create', 'expenses', b.id, 'Trainer pay for ' + b.code + (p.period ? ' ' + p.period : '') + ': ' + made + ' line(s)');
    return ce_expTrainerPay(P, user, { batch_id: b.id, period: p.period });
  }
  return { batch: { id: b.id, code: b.code }, period: p.period || '', held_days: held.length, lines: lines };
}

/** Costs, income and unit costs per batch (or summed per centre / project). p: { by: batch|centre|project, project_id } */
function ce_expCosting(P, user, p) {
  ce_require(P, user, 'expenses', 'view');
  var by = ['batch', 'centre', 'project'].indexOf(p.by) !== -1 ? p.by : 'batch';
  var exps = ce_live(P.store.all('Expenses')).filter(function (e) { return CE_EXPENSE_COUNTED.indexOf(e.status) !== -1; });
  var certs = ce_live(P.store.all('Certificates')).filter(function (c) { return c.status !== 'Revoked'; });
  var placements = ce_live(P.store.all('Placements'));
  var activeBills = {};
  ce_live(P.store.all('Bills')).forEach(function (x) { if (CE_ACTIVE_BILL.indexOf(x.status) !== -1) activeBills[x.id] = true; });
  var billLines = ce_live(P.store.all('BillLines')).filter(function (l) { return activeBills[l.bill_id]; });
  var receipts = ce_live(P.store.all('FeeReceipts'));
  var groups = {}, centreCost = {};
  // Centre-level costs (no batch) are shown separately, not spread over batches.
  exps.forEach(function (e) { if (!e.batch_id) { centreCost[e.centre_id] = (centreCost[e.centre_id] || 0) + ce_paise(e.amount); } });
  ce_live(P.store.all('Batches')).forEach(function (b) {
    if (!ce_inScope(P, user, CE_ENTITIES.batches, b) || b.status === 'Cancelled') return;
    if (p.project_id && String(b.project_id) !== String(p.project_id)) return;
    var key = by === 'batch' ? b.id : by === 'centre' ? b.centre_id : b.project_id;
    var g = groups[key] = groups[key] || { key: key, batches: 0, enrolled: 0, completed: 0, certified: 0, placed: 0, cost: 0, income: 0, cats: {} };
    g.batches++;
    var comp = ce_batchCompletion(P, b), ids = Object.keys(comp.students);
    g.enrolled += ids.length;
    g.completed += ids.filter(function (s) { return comp.students[s].completed; }).length;
    g.certified += certs.filter(function (c) { return String(c.batch_id) === String(b.id); }).length;
    g.placed += placements.filter(function (x) { return String(x.batch_id) === String(b.id); }).length;
    exps.forEach(function (e) { if (String(e.batch_id) === String(b.id)) { var a = ce_paise(e.amount); g.cost += a; g.cats[e.category] = (g.cats[e.category] || 0) + a; } });
    billLines.forEach(function (l) { if (String(l.batch_id) === String(b.id)) g.income += ce_paise(l.amount); });
    receipts.forEach(function (r) {
      if (String(r.batch_id) !== String(b.id)) return;
      if (r.kind === 'payment' && r.status === 'valid') g.income += ce_paise(r.amount);
      if (r.kind === 'refund' && r.status === 'approved') g.income -= ce_paise(r.amount);
    });
  });
  var label = function (k) {
    if (by === 'batch') { var b = ce_find(P, 'Batches', k); return b ? b.code : k; }
    if (by === 'centre') { var c = ce_find(P, 'Centres', k); return c ? c.code + ' · ' + c.name : k; }
    var pr = ce_find(P, 'Projects', k); return pr ? pr.code + ' · ' + pr.name : (k || 'No project');
  };
  var per = function (cost, n) { return n ? ce_rupees(Math.round(cost / n)) : null; };
  var rows = Object.keys(groups).map(function (k) {
    var g = groups[k], cats = {};
    Object.keys(g.cats).forEach(function (c) { cats[c] = ce_rupees(g.cats[c]); });
    return { key: k, label: label(k), batches: g.batches, enrolled: g.enrolled, completed: g.completed, certified: g.certified, placed: g.placed,
      cost: ce_rupees(g.cost), income: ce_rupees(g.income), margin: ce_rupees(g.income - g.cost), by_category: cats,
      per_student: per(g.cost, g.enrolled), per_completed: per(g.cost, g.completed), per_certified: per(g.cost, g.certified), per_placed: per(g.cost, g.placed) };
  }).sort(function (a, b) { return String(a.label).localeCompare(String(b.label)); });
  var centreRows = Object.keys(centreCost).filter(function (c) { return ce_inScope(P, user, CE_ENTITIES.centres, { id: c }); })
    .map(function (c) { var ce = ce_find(P, 'Centres', c) || {}; return { centre: ce.code || c, cost: ce_rupees(centreCost[c]) }; });
  return { by: by, rows: rows, centre_costs: centreRows };
}

/* ====================================================================== */
/* 3d: Student portal — sign in with student ID or mobile + date of birth */
/* Portal sessions carry { portal: true, student_id } and can only reach   */
/* the portal.* actions; they never resolve to a staff user.              */
/* ====================================================================== */
var CE_PORTAL_MAX_FAILS = 5;

function ce_portalEnabled(P) { return String(ce_settingsMap(P).portal_enabled || '').toLowerCase() === 'yes'; }

function ce_portalLogin(P, p) {
  if (!ce_portalEnabled(P)) throw ce_err('forbidden', 'The student portal is not open yet.');
  var ident = String(p.id || '').trim().toUpperCase();
  var digits = ident.replace(/\D/g, '');
  var dob = String(p.dob || '').trim();
  if (!ident || isNaN(ce_dateToUTC(dob))) throw ce_err('validation', 'Enter your student ID or mobile number, and your date of birth.');
  var key = /^STU-/.test(ident) ? ident : digits.slice(-10);
  var hourAgo = Date.parse(P.now()) - 3600000;
  var fails = ce_live(P.store.all('PortalAttempts')).filter(function (a) { return a.key === key && !ce_true(a.ok) && Date.parse(a.at) > hourAgo; }).length;
  if (fails >= CE_PORTAL_MAX_FAILS) throw ce_err('locked', 'Too many wrong tries. Please wait an hour, or ask your centre to check your date of birth.');
  var match = ce_live(P.store.all('Students')).filter(function (s) {
    var idOk = /^STU-/.test(ident) ? String(s.id).toUpperCase() === ident : (digits.length >= 10 && String(s.phone).replace(/\D/g, '').slice(-10) === digits.slice(-10));
    return idOk && String(s.dob || '').slice(0, 10) === dob;
  });
  var row = { id: P.store.nextId('PLA'), key: key, ok: match.length === 1, at: P.now() };
  var st = ce_stamp(P, 'portal'); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('PortalAttempts', row);
  if (match.length !== 1) throw ce_err('auth', match.length > 1 ? 'More than one record matches. Sign in with your student ID instead.' : 'Those details do not match our records. Check your student ID / mobile number and date of birth.');
  var s = match[0];
  var token = P.sessions.create({ portal: true, student_id: s.id });
  ce_audit(P, 'portal:' + s.id, 'login', 'students', s.id, 'Student portal sign-in');
  return { token: token, name: s.name };
}

function ce_portalStudent(P, token) {
  var sess = token ? P.sessions.get(token) : null;
  if (!sess || !sess.portal) throw ce_err('session', 'Please sign in again.');
  var s = ce_find(P, 'Students', sess.student_id);
  if (!s || ce_true(s.is_deleted)) throw ce_err('session', 'Your record is no longer available. Please contact your centre.');
  return s;
}

/** Everything the student may see about themselves. */
function ce_portalHome(P, s) {
  var today = ce_localToday(P);
  var settings = ce_settingsMap(P);
  var enrol = ce_live(P.store.all('BatchStudents')).filter(function (x) { return String(x.student_id) === String(s.id) && x.status !== 'removed'; });
  var trainers = {};
  ce_live(P.store.all('Trainers')).forEach(function (t) { trainers[t.id] = t; });
  var batches = enrol.map(function (x) {
    var b = ce_find(P, 'Batches', x.batch_id);
    if (!b || b.status === 'Cancelled') return null;
    var course = ce_find(P, 'Courses', b.course_id) || {}, centre = ce_find(P, 'Centres', b.centre_id) || {};
    var sessions = ce_live(P.store.all('Sessions')).filter(function (se) { return String(se.batch_id) === String(b.id) && se.status !== 'Cancelled'; })
      .sort(function (a, c) { return Number(a.day_no) - Number(c.day_no); });
    var att = {};
    ce_live(P.store.all('Attendance')).forEach(function (a) { if (String(a.batch_id) === String(b.id) && String(a.student_id) === String(s.id)) att[a.session_id] = a.status; });
    var comp = ce_batchCompletion(P, b).students[s.id] || {};
    var units = ce_json(course.units, []), covered = {};
    ce_live(P.store.all('DailyReports')).forEach(function (r) { if (String(r.batch_id) === String(b.id)) ce_ids(r.units_covered).forEach(function (u) { covered[u] = true; }); });
    var fin = ce_finalResults(P, b.id).results[s.id];
    var t = trainers[b.lead_trainer_id] || {};
    return {
      id: b.id, code: b.code, course: course.name || '', centre: centre.name || '', venue: b.venue || centre.address || '', start_date: b.start_date, end_date: b.end_date,
      start_time: b.start_time, end_time: b.end_time, status: b.status, enrol_status: x.status, trainer: t.name || '', trainer_phone: t.phone || '',
      attendance: { present: comp.present || 0, days: comp.days || 0, pct: comp.pct === undefined ? null : comp.pct, min_pct: Number(course.min_attendance_pct || settings.attendance_min_pct || 0) },
      timetable: sessions.map(function (se) { return { day_no: se.day_no, date: se.date, start: se.start_time || b.start_time, end: se.end_time || b.end_time, status: se.status, mark: att[se.id] || '' }; }),
      units: units.map(function (u) { return { seq: u.seq, title: u.title, done: !!covered[String(u.seq)] }; }),
      result: fin ? { name: fin.name, result: fin.result, grade: fin.grade, pct: fin.pct } : null
    };
  }).filter(Boolean).sort(function (a, c) { return String(c.start_date).localeCompare(String(a.start_date)); });
  var bids = batches.map(function (b) { return b.id; });
  var certs = ce_live(P.store.all('Certificates')).filter(function (c) { return String(c.student_id) === String(s.id) && c.status !== 'Revoked'; })
    .map(function (c) { return { id: c.id, cert_no: c.cert_no, course: c.course_name, issued_on: c.issued_on, grade: c.grade, verify_code: c.verify_code }; });
  var fees = ce_live(P.store.all('StudentFees')).filter(function (f) { return String(f.student_id) === String(s.id) && f.status !== 'cancelled'; }).map(function (f) {
    var st = ce_feeStatus(P, f, today), b = ce_find(P, 'Batches', f.batch_id) || {};
    return { batch: b.code, net: st.net, paid: st.paid - st.refunded, balance: st.balance, overdue: st.overdue, next_due_date: st.next_due_date, next_due_amount: st.next_due_amount, state: st.state,
      receipts: ce_live(P.store.all('FeeReceipts')).filter(function (r) { return String(r.fee_id) === String(f.id) && r.status !== 'cancelled' && r.receipt_no; })
        .map(function (r) { return { receipt_no: r.receipt_no, date: r.date, amount: r.amount, mode: r.mode, kind: r.kind }; }) };
  });
  var stipends = [];
  var runs = {};
  ce_live(P.store.all('StipendRuns')).forEach(function (r) { runs[r.id] = r; });
  ce_live(P.store.all('StipendLines')).forEach(function (l) {
    if (String(l.student_id) !== String(s.id) || !runs[l.run_id]) return;
    stipends.push({ period: runs[l.run_id].period, amount: l.amount, status: l.status === 'Pending' || l.status === 'Approved' ? 'Processing' : l.status, paid_on: l.paid_on, reason: l.status === 'Not eligible' || l.status === 'Withheld' ? l.reason : '' });
  });
  stipends.sort(function (a, b) { return b.period.localeCompare(a.period); });
  var messages = ce_live(P.store.all('Messages')).filter(function (m) { return (m.to_type === 'student' || m.to_type === 'guardian') && String(m.to_id) === String(s.id) && (m.channel === 'email' ? m.status === 'sent' : m.status !== 'prepared'); })
    .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); }).slice(0, 30)
    .map(function (m) { return { date: String(m.created_at).slice(0, 10), channel: m.channel, to_guardian: m.to_type === 'guardian', subject: m.subject, body: m.body }; });
  var complaints = ce_live(P.store.all('Complaints')).filter(function (c) { return String(c.student_id) === String(s.id) && !ce_true(c.is_anonymous); })
    .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); })
    .map(function (c) { return { ticket_no: c.ticket_no, date: String(c.created_at).slice(0, 10), category: c.category, description: c.description, status: c.status, resolution: CE_COMPLAINT_STATUSES.indexOf(c.status) >= 3 ? c.resolution : '' }; });
  var forms = {};
  ce_live(P.store.all('FeedbackForms')).forEach(function (f) { forms[f.id] = f; });
  var answered = {};
  ce_live(P.store.all('FeedbackResponses')).forEach(function (r) { if (String(r.student_id) === String(s.id)) answered[r.link_id] = true; });
  var feedback = ce_live(P.store.all('FeedbackLinks')).filter(function (l) { return bids.indexOf(String(l.batch_id)) !== -1 && l.status === 'open' && !(l.closes_on && l.closes_on < today); })
    .map(function (l) { return { form: (forms[l.form_id] || {}).name || 'Feedback', code: l.code, answered: !!answered[l.id] }; });
  return {
    profile: { id: s.id, name: s.name, phone: s.phone, email: s.email || '', guardian_name: s.guardian_name || '', district: s.district || '', qualification: s.qualification || '',
      ee_reg_no: s.ee_reg_no || '', bank: s.bank_account_masked ? (s.bank_name || 'Bank') + ' ' + s.bank_account_masked : '', ifsc: s.ifsc || '' },
    org: { name: settings.org_name, phone: settings.org_phone, email: settings.org_email },
    batches: batches, certificates: certs, fees: fees, stipends: stipends, messages: messages, complaints: complaints, feedback: feedback,
    complaint_categories: ce_live(P.store.all('Lists')).filter(function (x) { return x.list_name === 'complaint_category' && ce_true(x.active); }).map(function (x) { return x.value; })
  };
}

/** p: { batch_id, category, description } — complaints raised from the portal. */
function ce_portalComplaint(P, s, p) {
  var desc = String(p.description || '').trim();
  if (desc.length < 10) throw ce_err('validation', 'Please describe the problem (at least a sentence).');
  var b = p.batch_id ? ce_find(P, 'Batches', p.batch_id) : null;
  if (b && !ce_live(P.store.all('BatchStudents')).some(function (x) { return String(x.batch_id) === String(b.id) && String(x.student_id) === String(s.id); })) throw ce_err('validation', 'Choose one of your batches.');
  var open = ce_live(P.store.all('Complaints')).filter(function (c) { return String(c.student_id) === String(s.id) && ['Resolved', 'Closed'].indexOf(c.status) === -1; }).length;
  if (open >= 5) throw ce_err('validation', 'You already have 5 open complaints. Please wait for them to be answered, or call the centre.');
  var category = String(p.category || 'Other');
  var row = { id: P.store.nextId('CMP'), complainant_type: 'Student', complainant_name: s.name, complainant_phone: s.phone, student_id: s.id, batch_id: b ? b.id : '',
    centre_id: b ? b.centre_id : s.centre_id, category: category, description: desc.slice(0, 3000), priority: 'Normal', is_anonymous: false, is_sensitive: CE_SENSITIVE_RE.test(category),
    status: 'Open', assigned_user_id: '', due_date: ce_utcToDate(ce_dateToUTC(ce_localToday(P)) + (CE_COMPLAINT_SLA_DAYS.Normal || 7) * 86400000), resolution: '', resolved_at: '', closed_at: '' };
  CE_HOOKS.complaints.beforeInsert(P, { email: 'portal:' + s.id }, row);
  var st = ce_stamp(P, 'portal:' + s.id); Object.keys(st).forEach(function (k) { row[k] = st[k]; });
  P.store.insert('Complaints', row);
  ce_audit(P, 'portal:' + s.id, 'create', 'complaints', row.id, 'Complaint ' + row.ticket_no + ' raised from the student portal');
  return { ticket_no: row.ticket_no };
}

function ce_portalRoute(P, req) {
  var a = req.action, p = req.payload || {};
  if (a === 'portal.config') return { open: ce_portalEnabled(P), org: ce_settingsMap(P).org_name };
  if (a === 'portal.login') return P.lock(function () { return ce_portalLogin(P, p); });
  if (!ce_portalEnabled(P)) throw ce_err('forbidden', 'The student portal is closed.');
  var s = ce_portalStudent(P, req.token);
  switch (a) {
    case 'portal.home': return ce_portalHome(P, s);
    case 'portal.certificate': {
      var c = ce_find(P, 'Certificates', p.certificate_id);
      if (!c || String(c.student_id) !== String(s.id) || c.status === 'Revoked') throw ce_err('not_found', 'Certificate not found.');
      return ce_certRender(P, c, p.site_url);
    }
    case 'portal.complaint': return P.lock(function () { return ce_portalComplaint(P, s, p); });
    case 'portal.logout': P.sessions.remove(req.token); return true;
    default: throw ce_err('bad_request', 'Unknown action.');
  }
}

/* ====================================================================== */
/* Router                                                                 */
/* ====================================================================== */
/* ====================================================================== */
/* Reports (spec 5.21): one catalogue, shared filters (project, centre,   */
/* course, batch, dates), tables for the screen, Excel and PDF.           */
/* Reports only read. Everything is limited to the person's own batches.  */
/* ====================================================================== */
var CE_REPORTS = [
  { key: 'completion', title: 'Batch completion report', group: 'Training', module: 'batches', link: true, desc: 'The full Final Report for the approving department: register, photos, assessments, certificates, placements, declaration.' },
  { key: 'attendance', title: 'Monthly attendance register', group: 'Training', module: 'attendance', needs: 'batch', desc: 'Students × days grid for one batch, with daily totals and %.' },
  { key: 'assessments', title: 'Assessment results', group: 'Training', module: 'assessments', desc: 'Pass % and average marks by assessment, batch, trainer and course.' },
  { key: 'trainers', title: 'Trainer performance', group: 'Training', module: 'trainers', desc: 'Days and hours taught, check-ins, daily-report compliance, attendance, feedback and pass %.' },
  { key: 'enrolment', title: 'Enrolment vs target', group: 'Admissions', module: 'students', options: { by: ['centre', 'course', 'month'] }, desc: 'Enrolled, dropped out and completed against project targets.' },
  { key: 'demographics', title: 'Category, gender & district', group: 'Admissions', module: 'students', options: { dim: ['category', 'gender', 'district', 'qualification', 'disability'] }, desc: 'Trainee counts by gender for scheme compliance.' },
  { key: 'dropouts', title: 'Drop-out analysis', group: 'Admissions', module: 'students', desc: 'How many left, why, and at which stage of the course.' },
  { key: 'enquiries', title: 'Enquiry funnel', group: 'Admissions', module: 'enquiries', desc: 'Enquiries by stage; conversion by source and by counsellor.' },
  { key: 'placements', title: 'Placement report', group: 'Outcomes', module: 'placements', desc: 'Placed %, salary, employer and retention at 3, 6 and 12 months.' },
  { key: 'complaints', title: 'Complaint register', group: 'Outcomes', module: 'complaints', desc: 'Complaints by category and status, with time to resolve.' },
  { key: 'fees', title: 'Fees collection & dues', group: 'Money', module: 'fees', desc: 'Collections by date, course and mode; dues per student.' },
  { key: 'stipends', title: 'Stipend register', group: 'Money', module: 'stipends', desc: 'Stipends by month and batch, with each student line.' },
  { key: 'inventory', title: 'Kit issue & stock', group: 'Money', module: 'inventory', desc: 'Kits issued per batch and stock in hand per centre.' },
  { key: 'costs', title: 'Expense & cost per batch', group: 'Money', module: 'expenses', desc: 'Cost, income and cost per student, certified and placed trainee.' },
  { key: 'audit', title: 'Audit log', group: 'Admin', module: 'audit', desc: 'Who changed what, and when.' }
];

function ce_rptCanExport(P, user) { return ce_can(P, user, 'reports', 'export') || (user.role === 'viewer' && ce_true(user.can_download_reports)); }
function ce_rptCol(k, l, t) { return { k: k, l: l, t: t || 'text' }; }
function ce_rptPct(a, b) { return b ? Math.round(a * 1000 / b) / 10 : null; }
function ce_rptAvg(list) { return list.length ? Math.round(list.reduce(function (a, b) { return a + b; }, 0) * 10 / list.length) / 10 : null; }
function ce_rptSort(rows, k) { return rows.sort(function (a, b) { return String(a[k]).localeCompare(String(b[k])); }); }

function ce_rptCatalog(P, user) {
  ce_require(P, user, 'reports', 'view');
  return {
    reports: CE_REPORTS.filter(function (r) { return ce_can(P, user, r.module, 'view'); }).map(function (r) { return JSON.parse(JSON.stringify(r)); }),
    can_export: ce_rptCanExport(P, user)
  };
}

/** Everything a report needs: the person's batches after the filters, lookups, and date tests. */
function ce_rptCtx(P, user, f) {
  var from = String(f.from || ''), to = String(f.to || '');
  if ((from && isNaN(ce_dateToUTC(from))) || (to && isNaN(ce_dateToUTC(to)))) throw ce_err('validation', 'Enter dates as YYYY-MM-DD.');
  if (from && to && from > to) throw ce_err('validation', 'The start date is after the end date.');
  var maps = { centres: {}, courses: {}, students: {}, trainers: {}, projects: {}, users: {} };
  [['centres', 'Centres'], ['courses', 'Courses'], ['students', 'Students'], ['trainers', 'Trainers'], ['projects', 'Projects'], ['users', 'Users']].forEach(function (t) {
    ce_live(P.store.all(t[1])).forEach(function (r) { maps[t[0]][r.id] = r; });
  });
  var same = function (a, b) { return !b || String(a) === String(b); };
  var batches = ce_live(P.store.all('Batches')).filter(function (b) {
    return b.status !== 'Cancelled' && ce_inScope(P, user, CE_ENTITIES.batches, b) && same(b.id, f.batch_id) && same(b.centre_id, f.centre_id) &&
      same(b.course_id, f.course_id) && same(b.project_id, f.project_id);
  });
  var inRange = function (d) { d = String(d || '').slice(0, 10); return (!from || d >= from) && (!to || d <= to); };
  var overlaps = function (b) { var s = b.start_date || '', e = b.end_date || s; return (!to || !s || s <= to) && (!from || !e || e >= from); };
  var byId = {}, period = {};
  batches.forEach(function (b) { byId[b.id] = b; if (overlaps(b)) period[b.id] = b; });
  return {
    f: f, from: from, to: to, maps: maps, batches: batches, byId: byId, period: period, inRange: inRange, today: ce_localToday(P),
    centre: function (id) { var c = maps.centres[id]; return c ? c.code + ' · ' + c.name : (id || '—'); },
    course: function (id) { var c = maps.courses[id]; return c ? c.name : (id || '—'); },
    student: function (id) { return (maps.students[id] || {}).name || id; },
    trainer: function (id) { return (maps.trainers[id] || {}).name || (id ? id : 'No trainer'); },
    batch: function (id) { return (byId[id] || ce_find(P, 'Batches', id) || {}).code || id; }
  };
}

function ce_rptFilterText(x) {
  var f = x.f, parts = [];
  if (f.project_id) parts.push('Project: ' + ((x.maps.projects[f.project_id] || {}).code || f.project_id));
  if (f.centre_id) parts.push('Centre: ' + x.centre(f.centre_id));
  if (f.course_id) parts.push('Course: ' + x.course(f.course_id));
  if (f.batch_id) parts.push('Batch: ' + x.batch(f.batch_id));
  if (x.from || x.to) parts.push('Dates: ' + (x.from || 'start') + ' to ' + (x.to || 'today'));
  return parts.length ? parts.join(' · ') : 'All centres, courses and batches you can see · all dates';
}

/* ---------- Monthly attendance register ---------- */
function ce_rptAttendance(P, user, x) {
  if (!x.f.batch_id) throw ce_err('validation', 'Choose a batch for the attendance register.');
  var reg = ce_batchRegister(P, user, { batch_id: x.f.batch_id });
  var b = ce_find(P, 'Batches', x.f.batch_id);
  var left = {};
  ce_live(P.store.all('BatchStudents')).forEach(function (e) { if (String(e.batch_id) === String(b.id) && e.status === 'dropped') left[e.student_id] = e.left_on || ''; });
  var idx = [];
  reg.sessions.forEach(function (s, i) { if (s.status !== 'Cancelled' && x.inRange(s.date)) idx.push(i); });
  var cols = [ce_rptCol('n', '#', 'num'), ce_rptCol('name', 'Student'), ce_rptCol('student_id', 'ID'), ce_rptCol('gender', 'Gender'), ce_rptCol('category', 'Category')];
  idx.forEach(function (i) { var s = reg.sessions[i]; cols.push(ce_rptCol('d' + i, 'D' + s.day_no + ' ' + s.date.slice(8, 10) + '/' + s.date.slice(5, 7), 'mark')); });
  cols.push(ce_rptCol('present', 'Present', 'num'), ce_rptCol('days', 'Days', 'num'), ce_rptCol('pct', 'Attendance', 'pct'));
  var rows = reg.students.map(function (st, n) {
    var stu = x.maps.students[st.student_id] || {};
    var r = { n: n + 1, name: st.name + (st.status === 'dropped' ? ' (dropped out)' : ''), student_id: st.student_id, gender: stu.gender || '', category: stu.category || '' };
    var present = 0, days = 0;
    idx.forEach(function (i) {
      var s = reg.sessions[i], m = st.marks[i] || '';
      var gone = st.status === 'dropped' && left[st.student_id] && s.date > left[st.student_id];
      r['d' + i] = gone ? '–' : m;
      if (s.status === 'Held' && !gone) { days++; if (m === 'P' || m === 'L') present++; }
    });
    r.present = present; r.days = days; r.pct = days ? Math.round(present * 100 / days) : null;
    return r;
  });
  var total = { name: 'Present that day' };
  idx.forEach(function (i) { total['d' + i] = reg.sessions[i].status === 'Held' ? reg.sessions[i].present : ''; });
  var allP = rows.reduce(function (a, r) { return a + r.present; }, 0), allD = rows.reduce(function (a, r) { return a + r.days; }, 0);
  total.present = allP; total.days = allD; total.pct = allD ? Math.round(allP * 100 / allD) : null;
  return {
    subtitle: b.code + ' · ' + x.course(b.course_id) + ' · ' + x.centre(b.centre_id), wide: true,
    tables: [{ title: 'Attendance register', columns: cols, rows: rows, total: total }],
    notes: ['P = present, L = late (counts as present), A = absent, blank = not marked, – = after the student left.',
      'Minimum attendance for this course: ' + reg.min_pct + ' %.' + (idx.length ? '' : ' No training days in the chosen dates.')]
  };
}

/* ---------- Enrolment vs target ---------- */
function ce_rptEnrolment(P, user, x, opt) {
  var by = ['centre', 'course', 'month'].indexOf(opt.by) !== -1 ? opt.by : 'centre';
  var comps = {}, groups = {};
  var group = function (key) { return groups[key] = groups[key] || { key: key, batches: {}, enrolled: 0, dropped: 0, completed: 0, target: null }; };
  ce_live(P.store.all('BatchStudents')).forEach(function (e) {
    var b = x.byId[e.batch_id];
    if (!b || e.status === 'removed' || !x.inRange(e.enrolled_on || e.created_at)) return;
    var g = group(by === 'centre' ? b.centre_id : by === 'course' ? b.course_id : String(e.enrolled_on || e.created_at).slice(0, 7));
    g.batches[b.id] = true; g.enrolled++;
    if (e.status === 'dropped') g.dropped++;
    var c = comps[b.id] = comps[b.id] || ce_batchCompletion(P, b);
    if (c.students[e.student_id] && c.students[e.student_id].completed) g.completed++;
  });
  if (by !== 'month' && !x.f.batch_id) {
    ce_live(P.store.all('Projects')).forEach(function (pr) {
      if (!ce_inScope(P, user, CE_ENTITIES.projects, pr) || (x.f.project_id && String(pr.id) !== String(x.f.project_id))) return;
      if (by === 'centre') ce_json(pr.centre_targets, []).forEach(function (t) {
        if (!t || !t.centre_id || (x.f.centre_id && String(t.centre_id) !== String(x.f.centre_id))) return;
        if (!ce_inScope(P, user, CE_ENTITIES.centres, { id: t.centre_id })) return;
        var g = group(t.centre_id); g.target = (g.target || 0) + Number(t.students || 0);
      });
      var courses = ce_ids(pr.course_ids);
      if (by === 'course' && courses.length === 1 && Number(pr.target_students) && (!x.f.course_id || courses[0] === String(x.f.course_id))) {
        var gc = group(courses[0]); gc.target = (gc.target || 0) + Number(pr.target_students);
      }
    });
  }
  var rows = Object.keys(groups).map(function (k) {
    var g = groups[k];
    return { label: by === 'centre' ? x.centre(k) : by === 'course' ? x.course(k) : k, batches: Object.keys(g.batches).length, enrolled: g.enrolled,
      dropped: g.dropped, completed: g.completed, target: g.target, of_target: g.target ? ce_rptPct(g.enrolled, g.target) : null };
  });
  ce_rptSort(rows, 'label');
  var sum = function (k) { return rows.reduce(function (a, r) { return a + (Number(r[k]) || 0); }, 0); };
  var tt = sum('target');
  return {
    tables: [{
      title: 'Enrolment by ' + by,
      columns: [ce_rptCol('label', by === 'centre' ? 'Centre' : by === 'course' ? 'Course' : 'Month enrolled'), ce_rptCol('batches', 'Batches', 'num'), ce_rptCol('enrolled', 'Enrolled', 'num'),
        ce_rptCol('dropped', 'Dropped out', 'num'), ce_rptCol('completed', 'Completed', 'num'), ce_rptCol('target', 'Target', 'num'), ce_rptCol('of_target', '% of target', 'pct')],
      rows: rows,
      total: { label: 'Total', batches: sum('batches'), enrolled: sum('enrolled'), dropped: sum('dropped'), completed: sum('completed'), target: tt || null, of_target: tt ? ce_rptPct(sum('enrolled'), tt) : null }
    }],
    notes: ['Targets come from each project (students per centre). Completed = training over and minimum attendance met.']
  };
}

/* ---------- Category / gender / district ---------- */
function ce_rptDemographics(P, user, x, opt) {
  var dim = ['category', 'gender', 'district', 'qualification', 'disability'].indexOf(opt.dim) !== -1 ? opt.dim : 'category';
  var seen = {}, groups = {}, total = 0;
  var sex = function (g) { g = String(g || '').toLowerCase(); return g === 'male' || g === 'm' ? 'male' : g === 'female' || g === 'f' ? 'female' : 'other'; };
  ce_live(P.store.all('BatchStudents')).forEach(function (e) {
    if (!x.period[e.batch_id] || e.status === 'removed' || seen[e.student_id]) return;
    seen[e.student_id] = true;
    var s = x.maps.students[e.student_id] || {};
    var v = String(s[dim] || '').trim() || 'Not recorded';
    var g = groups[v] = groups[v] || { label: v, male: 0, female: 0, other: 0, total: 0 };
    g[sex(s.gender)]++; g.total++; total++;
  });
  var rows = ce_rptSort(Object.keys(groups).map(function (k) { var g = groups[k]; g.share = ce_rptPct(g.total, total); return g; }), 'label');
  var sum = function (k) { return rows.reduce(function (a, r) { return a + r[k]; }, 0); };
  var label = { category: 'Category', gender: 'Gender', district: 'District', qualification: 'Qualification', disability: 'Disability' }[dim];
  return {
    tables: [{
      title: 'Trainees by ' + label.toLowerCase(),
      columns: [ce_rptCol('label', label), ce_rptCol('male', 'Male', 'num'), ce_rptCol('female', 'Female', 'num'), ce_rptCol('other', 'Other / not recorded', 'num'), ce_rptCol('total', 'Total', 'num'), ce_rptCol('share', '% of trainees', 'pct')],
      rows: rows, total: { label: 'Total', male: sum('male'), female: sum('female'), other: sum('other'), total: total, share: total ? 100 : null }
    }],
    notes: ['Each trainee is counted once, from the batches in the filter (batches running in the chosen dates).']
  };
}

/* ---------- Drop-out analysis ---------- */
function ce_rptDropouts(P, user, x) {
  var sessions = {};
  ce_live(P.store.all('Sessions')).forEach(function (s) { if (x.period[s.batch_id] && s.status !== 'Cancelled') (sessions[s.batch_id] = sessions[s.batch_id] || []).push(s); });
  var perBatch = {}, reasons = {}, stages = {}, detail = [], enrolled = 0;
  var STAGES = ['Before training started', 'First quarter of the course', 'Second quarter', 'Third quarter', 'Last quarter', 'Date not recorded'];
  ce_live(P.store.all('BatchStudents')).forEach(function (e) {
    var b = x.period[e.batch_id];
    if (!b || e.status === 'removed') return;
    var pb = perBatch[b.id] = perBatch[b.id] || { batch: b.code, centre: x.centre(b.centre_id), enrolled: 0, dropped: 0 };
    pb.enrolled++; enrolled++;
    if (e.status !== 'dropped') return;
    pb.dropped++;
    var list = sessions[b.id] || [], reached = 0;
    list.forEach(function (s) { if (s.status === 'Held' && e.left_on && s.date <= e.left_on) reached++; });
    var ratio = list.length ? reached / list.length : 0;
    var stage = !e.left_on ? STAGES[5] : reached === 0 ? STAGES[0] : ratio <= 0.25 ? STAGES[1] : ratio <= 0.5 ? STAGES[2] : ratio <= 0.75 ? STAGES[3] : STAGES[4];
    var reason = String(e.reason || (x.maps.students[e.student_id] || {}).dropout_reason || '').trim() || 'Not recorded';
    reasons[reason] = (reasons[reason] || 0) + 1;
    stages[stage] = (stages[stage] || 0) + 1;
    detail.push({ name: x.student(e.student_id), student_id: e.student_id, batch: b.code, centre: x.centre(b.centre_id), left_on: e.left_on || '', reached: list.length ? reached + ' of ' + list.length : '', stage: stage, reason: reason });
  });
  var dropped = detail.length;
  var byReason = Object.keys(reasons).map(function (k) { return { label: k, count: reasons[k], share: ce_rptPct(reasons[k], dropped) }; }).sort(function (a, b) { return b.count - a.count; });
  var byStage = STAGES.filter(function (s) { return stages[s]; }).map(function (s) { return { label: s, count: stages[s], share: ce_rptPct(stages[s], dropped) }; });
  var batches = ce_rptSort(Object.keys(perBatch).map(function (k) { var r = perBatch[k]; r.rate = ce_rptPct(r.dropped, r.enrolled); return r; }), 'batch');
  var cnt = [ce_rptCol('label', 'Reason'), ce_rptCol('count', 'Drop-outs', 'num'), ce_rptCol('share', '% of drop-outs', 'pct')];
  return {
    summary: [{ l: 'Enrolled', v: enrolled }, { l: 'Dropped out', v: dropped }, { l: 'Drop-out rate', v: ce_rptPct(dropped, enrolled), t: 'pct' }],
    tables: [
      { title: 'Reasons', columns: cnt, rows: byReason, total: { label: 'Total', count: dropped, share: dropped ? 100 : null } },
      { title: 'Stage at which they left', columns: [ce_rptCol('label', 'Stage')].concat(cnt.slice(1)), rows: byStage },
      { title: 'By batch', columns: [ce_rptCol('batch', 'Batch'), ce_rptCol('centre', 'Centre'), ce_rptCol('enrolled', 'Enrolled', 'num'), ce_rptCol('dropped', 'Dropped out', 'num'), ce_rptCol('rate', 'Drop-out %', 'pct')], rows: batches },
      { title: 'Students who dropped out', columns: [ce_rptCol('name', 'Student'), ce_rptCol('student_id', 'ID'), ce_rptCol('batch', 'Batch'), ce_rptCol('left_on', 'Left on', 'date'), ce_rptCol('reached', 'Training days before leaving'), ce_rptCol('stage', 'Stage'), ce_rptCol('reason', 'Reason')], rows: detail }
    ]
  };
}

/* ---------- Assessment results ---------- */
function ce_rptAssessments(P, user, x) {
  var asm = {};
  ce_live(P.store.all('Assessments')).forEach(function (a) { if (x.period[a.batch_id] && x.inRange(a.date)) asm[a.id] = a; });
  var acc = function () { return { appeared: 0, absent: 0, passed: 0, pcts: [] }; };
  var add = function (g, m) {
    if (ce_true(m.absent) || m.result === 'Absent') { g.absent++; return; }
    if (m.pct === '' || m.pct === null || m.pct === undefined) return;
    g.appeared++; if (m.result === 'Pass') g.passed++; g.pcts.push(Number(m.pct));
  };
  var per = { asm: {}, batch: {}, trainer: {}, course: {} };
  ce_live(P.store.all('AssessmentMarks')).forEach(function (m) {
    var a = asm[m.assessment_id]; if (!a) return;
    var b = x.period[a.batch_id];
    [['asm', a.id], ['batch', b.id], ['trainer', b.lead_trainer_id || ''], ['course', b.course_id]].forEach(function (k) { add(per[k[0]][k[1]] = per[k[0]][k[1]] || acc(), m); });
  });
  var out = function (g, extra) { extra.appeared = g.appeared; extra.absent = g.absent; extra.passed = g.passed; extra.pass_pct = ce_rptPct(g.passed, g.appeared); extra.avg = ce_rptAvg(g.pcts); return extra; };
  var res = [ce_rptCol('appeared', 'Appeared', 'num'), ce_rptCol('absent', 'Absent', 'num'), ce_rptCol('passed', 'Passed', 'num'), ce_rptCol('pass_pct', 'Pass %', 'pct'), ce_rptCol('avg', 'Average marks %', 'pct')];
  var byAsm = Object.keys(per.asm).map(function (id) { var a = asm[id]; return out(per.asm[id], { batch: x.batch(a.batch_id), name: a.name, type: a.type || '', date: a.date }); })
    .sort(function (a, b) { return (a.batch + a.date).localeCompare(b.batch + b.date); });
  var all = acc();
  Object.keys(per.batch).forEach(function (k) { var g = per.batch[k]; all.appeared += g.appeared; all.absent += g.absent; all.passed += g.passed; all.pcts = all.pcts.concat(g.pcts); });
  var simple = function (key, label, name) { return ce_rptSort(Object.keys(per[key]).map(function (k) { return out(per[key][k], { label: name(k) }); }), 'label'); };
  return {
    tables: [
      { title: 'By assessment', columns: [ce_rptCol('batch', 'Batch'), ce_rptCol('name', 'Assessment'), ce_rptCol('type', 'Type'), ce_rptCol('date', 'Date', 'date')].concat(res), rows: byAsm, total: out(all, { batch: 'Total' }) },
      { title: 'By batch', columns: [ce_rptCol('label', 'Batch')].concat(res), rows: simple('batch', 'Batch', x.batch) },
      { title: 'By trainer (lead trainer of the batch)', columns: [ce_rptCol('label', 'Trainer')].concat(res), rows: simple('trainer', 'Trainer', x.trainer) },
      { title: 'By course', columns: [ce_rptCol('label', 'Course')].concat(res), rows: simple('course', 'Course', x.course) }
    ],
    notes: ['Counts every assessment held in the chosen dates (one line per student per assessment).']
  };
}

/* ---------- Placement report ---------- */
function ce_rptPlacements(P, user, x) {
  var stats = ce_plcStats(P, user, { by: 'batch' }).filter(function (r) { return x.period[r.key]; });
  var sum = function (k) { return stats.reduce(function (a, r) { return a + (Number(r[k]) || 0); }, 0); };
  var employers = {};
  ce_live(P.store.all('Employers')).forEach(function (e) { employers[e.id] = e.name; });
  var fus = {};
  ce_live(P.store.all('PlacementFollowups')).forEach(function (f) { (fus[f.placement_id] = fus[f.placement_id] || {})[f.due_month] = f; });
  var fuText = function (f) { if (!f) return ''; if (f.checked_on) return f.still_employed === 'yes' ? 'Employed' : 'Left'; return f.due_date <= x.today ? 'Overdue' : 'Due ' + f.due_date; };
  var salaries = [];
  var detail = ce_live(P.store.all('Placements')).filter(function (p) { return x.period[p.batch_id]; }).map(function (p) {
    if (Number(p.salary_monthly)) salaries.push(Number(p.salary_monthly));
    var f = fus[p.id] || {};
    return { name: x.student(p.student_id), student_id: p.student_id, batch: x.batch(p.batch_id), employer: p.employer_name || employers[p.employer_id] || '', type: p.type || '', role: p.role || '',
      salary: Number(p.salary_monthly) || null, joining: p.joining_date || '', status: p.status || '', m3: fuText(f[3]), m6: fuText(f[6]), m12: fuText(f[12]) };
  });
  ce_rptSort(detail, 'batch');
  return {
    summary: [{ l: 'Completed training', v: sum('completed') }, { l: 'Placed', v: sum('placed') }, { l: 'Placed %', v: ce_rptPct(sum('placed'), sum('completed')), t: 'pct' }, { l: 'Average salary / month', v: salaries.length ? Math.round(salaries.reduce(function (a, b) { return a + b; }, 0) / salaries.length) : null, t: 'inr' }],
    tables: [
      { title: 'By batch', columns: [ce_rptCol('label', 'Batch'), ce_rptCol('completed', 'Completed', 'num'), ce_rptCol('placed', 'Placed', 'num'), ce_rptCol('placed_pct', 'Placed %', 'pct'), ce_rptCol('wage', 'Wage', 'num'),
        ce_rptCol('self', 'Self-employed', 'num'), ce_rptCol('apprenticeship', 'Apprenticeship', 'num'), ce_rptCol('avg_salary', 'Avg salary', 'inr'), ce_rptCol('retained_3', 'Still employed 3 m', 'pct'), ce_rptCol('retained_6', '6 m', 'pct'), ce_rptCol('retained_12', '12 m', 'pct')],
        rows: stats, total: { label: 'Total', completed: sum('completed'), placed: sum('placed'), placed_pct: ce_rptPct(sum('placed'), sum('completed')), wage: sum('wage'), self: sum('self'), apprenticeship: sum('apprenticeship') } },
      { title: 'Placed students', wide: true, columns: [ce_rptCol('name', 'Student'), ce_rptCol('student_id', 'ID'), ce_rptCol('batch', 'Batch'), ce_rptCol('employer', 'Employer'), ce_rptCol('type', 'Type'), ce_rptCol('role', 'Role'),
        ce_rptCol('salary', 'Salary / month', 'inr'), ce_rptCol('joining', 'Joined', 'date'), ce_rptCol('status', 'Status'), ce_rptCol('m3', '3 months'), ce_rptCol('m6', '6 months'), ce_rptCol('m12', '12 months')], rows: detail }
    ],
    notes: ['Retention % counts only follow-ups that have been checked.']
  };
}

/* ---------- Trainer performance ---------- */
function ce_rptTrainers(P, user, x) {
  var hoursDefault = Number(ce_settingsMap(P).session_hours || 6);
  var mins = function (t) { var m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  var held = {}, g = {};
  var T = function (id) { return g[id] = g[id] || { days: 0, hours: 0, checkins: 0, reports: 0, marked: 0, present: 0, appeared: 0, passed: 0 }; };
  ce_live(P.store.all('Sessions')).forEach(function (s) {
    var b = x.period[s.batch_id];
    if (!b || s.status !== 'Held' || !x.inRange(s.date)) return;
    var tid = s.trainer_id || b.lead_trainer_id || '';
    held[s.id] = tid;
    var t = T(tid), a = mins(s.start_time || b.start_time), e = mins(s.end_time || b.end_time);
    t.days++; t.hours += a !== null && e !== null && e > a ? (e - a) / 60 : hoursDefault;
  });
  ce_live(P.store.all('TrainerCheckins')).forEach(function (c) { if (held[c.session_id] !== undefined && c.check_in_at) T(held[c.session_id]).checkins++; });
  var repDone = {};
  ce_live(P.store.all('DailyReports')).forEach(function (r) { if (held[r.session_id] !== undefined && r.submitted_at && !repDone[r.session_id]) { repDone[r.session_id] = true; T(held[r.session_id]).reports++; } });
  ce_live(P.store.all('Attendance')).forEach(function (a) { if (held[a.session_id] === undefined || !a.status) return; var t = T(held[a.session_id]); t.marked++; if (a.status === 'P' || a.status === 'L') t.present++; });
  var asm = {};
  ce_live(P.store.all('Assessments')).forEach(function (a) { var b = x.period[a.batch_id]; if (b && x.inRange(a.date)) asm[a.id] = b.lead_trainer_id || ''; });
  ce_live(P.store.all('AssessmentMarks')).forEach(function (m) {
    if (asm[m.assessment_id] === undefined || ce_true(m.absent) || m.result === 'Absent' || m.pct === '') return;
    var t = T(asm[m.assessment_id]); t.appeared++; if (m.result === 'Pass') t.passed++;
  });
  var fb = {};
  if (ce_can(P, user, 'feedback', 'view')) ce_fbOverview(P, user, { by: 'trainer' }).forEach(function (r) { fb[r.key] = r.score; });
  var rows = Object.keys(g).map(function (id) {
    var t = g[id], tr = x.maps.trainers[id] || {};
    return { label: x.trainer(id), qualifications: tr.qualifications || '', days: t.days, hours: Math.round(t.hours * 10) / 10, checkin_pct: ce_rptPct(t.checkins, t.days),
      report_pct: ce_rptPct(t.reports, t.days), att_pct: ce_rptPct(t.present, t.marked), feedback: fb[id] === undefined ? null : fb[id], pass_pct: ce_rptPct(t.passed, t.appeared) };
  });
  return {
    tables: [{
      title: 'Trainers', columns: [ce_rptCol('label', 'Trainer'), ce_rptCol('qualifications', 'Qualifications'), ce_rptCol('days', 'Days taught', 'num'), ce_rptCol('hours', 'Hours', 'num'),
        ce_rptCol('checkin_pct', 'Checked in', 'pct'), ce_rptCol('report_pct', 'Daily reports submitted', 'pct'), ce_rptCol('att_pct', 'Student attendance', 'pct'), ce_rptCol('feedback', 'Feedback (out of 5)', 'num'), ce_rptCol('pass_pct', 'Pass %', 'pct')],
      rows: ce_rptSort(rows, 'label')
    }],
    notes: ['Days taught = training days held in the chosen dates, by the trainer of that day.', 'Feedback is the average rating across all feedback received (not limited to the dates).']
  };
}

/* ---------- Enquiry funnel ---------- */
function ce_rptEnquiries(P, user, x) {
  var stages = ce_enquiryStages(P);
  var st = {};
  stages.forEach(function (s) { st[s.value] = s; });
  var rows = ce_live(P.store.all('Enquiries')).filter(function (e) {
    return ce_inScope(P, user, CE_ENTITIES.enquiries, e) && x.inRange(e.created_at) && (!x.f.centre_id || String(e.centre_pref_id) === String(x.f.centre_id)) &&
      (!x.f.course_id || String(e.course_interest_id) === String(x.f.course_id)) && (!x.f.project_id || String(e.project_id) === String(x.f.project_id));
  });
  var won = function (e) { return !!e.converted_student_id || !!(st[e.stage] && st[e.stage].success); };
  var lost = function (e) { return !!(st[e.stage] && st[e.stage].final && !st[e.stage].success); };
  var byStage = {}, bySource = {}, byUser = {};
  rows.forEach(function (e) {
    byStage[e.stage] = (byStage[e.stage] || 0) + 1;
    [[bySource, e.source || 'Not recorded'], [byUser, e.counsellor_user_id || '']].forEach(function (p) {
      var g = p[0][p[1]] = p[0][p[1]] || { total: 0, won: 0, lost: 0, open: 0, overdue: 0 };
      g.total++;
      if (won(e)) g.won++; else if (lost(e)) g.lost++; else { g.open++; if (e.next_followup_date && e.next_followup_date < x.today) g.overdue++; }
    });
  });
  var n = rows.length;
  var stageRows = stages.map(function (s) { return s.value; }).concat(Object.keys(byStage).filter(function (k) { return !st[k]; }))
    .filter(function (k) { return byStage[k]; }).map(function (k) { return { label: k, count: byStage[k], share: ce_rptPct(byStage[k], n) }; });
  var conv = function (map, name) {
    return Object.keys(map).map(function (k) { var g = map[k]; return { label: name(k), total: g.total, won: g.won, rate: ce_rptPct(g.won, g.total), lost: g.lost, open: g.open, overdue: g.overdue }; })
      .sort(function (a, b) { return b.total - a.total; });
  };
  var cols = function (l) { return [ce_rptCol('label', l), ce_rptCol('total', 'Enquiries', 'num'), ce_rptCol('won', 'Converted', 'num'), ce_rptCol('rate', 'Conversion %', 'pct'), ce_rptCol('lost', 'Lost', 'num'), ce_rptCol('open', 'Still open', 'num'), ce_rptCol('overdue', 'Follow-up overdue', 'num')]; };
  var wonAll = rows.filter(won).length;
  return {
    summary: [{ l: 'Enquiries', v: n }, { l: 'Converted', v: wonAll }, { l: 'Conversion', v: ce_rptPct(wonAll, n), t: 'pct' }],
    tables: [
      { title: 'By stage', columns: [ce_rptCol('label', 'Stage'), ce_rptCol('count', 'Enquiries', 'num'), ce_rptCol('share', '% of all', 'pct')], rows: stageRows },
      { title: 'By source', columns: cols('Source'), rows: conv(bySource, function (k) { return k; }) },
      { title: 'By counsellor', columns: cols('Counsellor'), rows: conv(byUser, function (k) { return k ? ((x.maps.users[k] || {}).name || k) : 'Not assigned'; }) }
    ],
    notes: ['Enquiries are filtered by preferred centre, course of interest and the date they were received. The batch filter does not apply.']
  };
}

/* ---------- Fees collection & dues ---------- */
function ce_rptFees(P, user, x) {
  var coll = ce_feeCollection(P, user, { from: x.from || '2000-01-01', to: x.to || x.today, centre_id: x.f.centre_id });
  var rec = coll.rows.filter(function (r) { return x.byId[r.batch_id]; });
  var byDate = {}, byCourse = {}, byMode = {}, tot = { c: 0, r: 0 };
  rec.forEach(function (r) {
    var a = ce_paise(r.amount), refund = r.kind === 'refund';
    var course = x.byId[r.batch_id].course_id;
    [[byDate, r.date], [byCourse, course]].forEach(function (p) { var g = p[0][p[1]] = p[0][p[1]] || { n: 0, c: 0, r: 0 }; g.n++; if (refund) g.r += a; else g.c += a; });
    if (refund) tot.r += a; else { tot.c += a; byMode[r.mode || 'Other'] = (byMode[r.mode || 'Other'] || 0) + a; }
  });
  var money = function (map, name) { return Object.keys(map).sort().map(function (k) { var g = map[k]; return { label: name(k), n: g.n, collected: ce_rupees(g.c), refunded: ce_rupees(g.r), net: ce_rupees(g.c - g.r) }; }); };
  var mcols = function (l) { return [ce_rptCol('label', l), ce_rptCol('n', 'Receipts', 'num'), ce_rptCol('collected', 'Collected', 'inr'), ce_rptCol('refunded', 'Refunded', 'inr'), ce_rptCol('net', 'Net', 'inr')]; };
  var mtotal = { label: 'Total', n: rec.length, collected: ce_rupees(tot.c), refunded: ce_rupees(tot.r), net: ce_rupees(tot.c - tot.r) };
  var dues = ce_feeDues(P, user, { centre_id: x.f.centre_id }).filter(function (d) { return x.byId[d.batch_id] && d.state !== 'Paid'; });
  var dsum = function (k) { return ce_rupees(dues.reduce(function (a, d) { return a + ce_paise(d[k]); }, 0)); };
  return {
    summary: [{ l: 'Collected', v: ce_rupees(tot.c), t: 'inr' }, { l: 'Refunded', v: ce_rupees(tot.r), t: 'inr' }, { l: 'Outstanding now', v: dsum('balance'), t: 'inr' }, { l: 'Overdue now', v: dsum('overdue'), t: 'inr' }],
    tables: [
      { title: 'Collection by date', columns: mcols('Date'), rows: money(byDate, function (k) { return k; }), total: mtotal },
      { title: 'Collection by course', columns: mcols('Course'), rows: money(byCourse, x.course), total: mtotal },
      { title: 'Collection by mode', columns: [ce_rptCol('label', 'Mode'), ce_rptCol('amount', 'Collected', 'inr')], rows: Object.keys(byMode).sort().map(function (k) { return { label: k, amount: ce_rupees(byMode[k]) }; }) },
      { title: 'Dues today (students who have not paid in full)', columns: [ce_rptCol('student_name', 'Student'), ce_rptCol('student_id', 'ID'), ce_rptCol('batch_code', 'Batch'), ce_rptCol('net', 'Fee', 'inr'),
        ce_rptCol('paid', 'Paid', 'inr'), ce_rptCol('balance', 'Balance', 'inr'), ce_rptCol('overdue', 'Overdue', 'inr'), ce_rptCol('next_due_date', 'Next due', 'date'), ce_rptCol('state', 'Status')],
        rows: dues.map(function (d) { return { student_name: d.student_name, student_id: d.student_id, batch_code: d.batch_code, net: d.net, paid: d.paid, balance: d.balance, overdue: d.overdue, next_due_date: d.next_due_date, state: d.state }; }),
        total: { student_name: 'Total', net: dsum('net'), paid: dsum('paid'), balance: dsum('balance'), overdue: dsum('overdue') } },
      { title: 'Receipts', columns: [ce_rptCol('date', 'Date', 'date'), ce_rptCol('receipt_no', 'Receipt'), ce_rptCol('student_name', 'Student'), ce_rptCol('batch_code', 'Batch'), ce_rptCol('kind', 'Type'), ce_rptCol('mode', 'Mode'), ce_rptCol('amount', 'Amount', 'inr')],
        rows: rec.map(function (r) { return { date: r.date, receipt_no: r.receipt_no, student_name: r.student_name, batch_code: r.batch_code, kind: r.kind === 'refund' ? 'Refund' : 'Payment', mode: r.mode, amount: Number(r.amount) }; }) }
    ],
    notes: ['Collections use the receipt date. Dues are as of today and ignore the date filter.']
  };
}

/* ---------- Stipend register ---------- */
function ce_rptStipends(P, user, x) {
  var lines = ce_stpRegister(P, user, { from: x.from ? x.from.slice(0, 7) : '', to: x.to ? x.to.slice(0, 7) : '' }).filter(function (l) { return x.byId[l.batch_id]; });
  var groups = {}, tot = { n: 0, e: 0, a: 0, p: 0 };
  lines.forEach(function (l) {
    var k = l.period + '|' + l.batch_code, a = ce_true(l.eligible) ? ce_paise(l.amount) : 0, paid = l.status === 'Paid' || !!l.paid_on;
    var g = groups[k] = groups[k] || { period: l.period, batch: l.batch_code, run_status: l.run_status, n: 0, e: 0, a: 0, p: 0 };
    g.n++; tot.n++; if (ce_true(l.eligible)) { g.e++; tot.e++; } g.a += a; tot.a += a; if (paid) { g.p += a; tot.p += a; }
  });
  var rows = Object.keys(groups).sort().map(function (k) { var g = groups[k]; return { period: g.period, batch: g.batch, run_status: g.run_status, n: g.n, e: g.e, amount: ce_rupees(g.a), paid: ce_rupees(g.p) }; });
  return {
    tables: [
      { title: 'By month and batch', columns: [ce_rptCol('period', 'Month'), ce_rptCol('batch', 'Batch'), ce_rptCol('run_status', 'Run status'), ce_rptCol('n', 'Students', 'num'), ce_rptCol('e', 'Eligible', 'num'), ce_rptCol('amount', 'Amount', 'inr'), ce_rptCol('paid', 'Paid', 'inr')],
        rows: rows, total: { period: 'Total', n: tot.n, e: tot.e, amount: ce_rupees(tot.a), paid: ce_rupees(tot.p) } },
      { title: 'Register', wide: true, columns: [ce_rptCol('period', 'Month'), ce_rptCol('batch_code', 'Batch'), ce_rptCol('name', 'Student'), ce_rptCol('student_id', 'ID'), ce_rptCol('days', 'Days present / held'), ce_rptCol('pct', 'Attendance', 'pct'),
        ce_rptCol('eligible', 'Eligible'), ce_rptCol('amount', 'Amount', 'inr'), ce_rptCol('status', 'Status'), ce_rptCol('bank', 'Bank account'), ce_rptCol('paid_on', 'Paid on', 'date'), ce_rptCol('reference', 'Reference')],
        rows: lines.map(function (l) { return { period: l.period, batch_code: l.batch_code, name: l.name, student_id: l.student_id, days: l.days_present + ' / ' + l.days_held, pct: l.pct === '' ? null : Number(l.pct),
          eligible: ce_true(l.eligible) ? 'Yes' : 'No' + (l.reason ? ' – ' + l.reason : ''), amount: ce_true(l.eligible) ? Number(l.amount) : 0, status: l.status, bank: l.bank_account_masked, paid_on: l.paid_on || '', reference: l.reference || '' }; }) }
    ],
    notes: ['Bank accounts are shown masked. Months follow the stipend run period.']
  };
}

/* ---------- Kit issue & stock ---------- */
function ce_rptInventory(P, user, x) {
  var per = {}, notIssued = [];
  ce_live(P.store.all('BatchStudents')).forEach(function (e) {
    var b = x.period[e.batch_id];
    if (!b || e.status === 'removed') return;
    (per[b.id] = per[b.id] || { batch: b.code, centre: x.centre(b.centre_id), enrolled: 0, issued: 0, not_issued: 0, students: {} }).enrolled++;
    per[b.id].students[e.student_id] = true;
  });
  ce_live(P.store.all('KitIssues')).forEach(function (k) {
    var g = per[k.batch_id];
    if (!g || !g.students[k.student_id]) return;
    if (k.status === 'issued') g.issued++;
    else if (k.status === 'not_issued') { g.not_issued++; notIssued.push({ batch: g.batch, name: x.student(k.student_id), student_id: k.student_id, reason: k.reason || '' }); }
  });
  var rows = ce_rptSort(Object.keys(per).map(function (k) { var g = per[k]; return { batch: g.batch, centre: g.centre, enrolled: g.enrolled, issued: g.issued, not_issued: g.not_issued, pending: Math.max(0, g.enrolled - g.issued - g.not_issued) }; }), 'batch');
  var sum = function (k) { return rows.reduce(function (a, r) { return a + r[k]; }, 0); };
  var stock = ce_stockList(P, user, { centre_id: x.f.centre_id }).balances.map(function (b) { return { centre: x.centre(b.centre_id), item: b.item, balance: b.balance }; });
  stock.sort(function (a, b) { return (a.centre + a.item).localeCompare(b.centre + b.item); });
  return {
    tables: [
      { title: 'Kits by batch', columns: [ce_rptCol('batch', 'Batch'), ce_rptCol('centre', 'Centre'), ce_rptCol('enrolled', 'Students', 'num'), ce_rptCol('issued', 'Issued', 'num'), ce_rptCol('not_issued', 'Not issued (reason given)', 'num'), ce_rptCol('pending', 'Still to issue', 'num')],
        rows: rows, total: { batch: 'Total', enrolled: sum('enrolled'), issued: sum('issued'), not_issued: sum('not_issued'), pending: sum('pending') } },
      { title: 'Kits not issued', columns: [ce_rptCol('batch', 'Batch'), ce_rptCol('name', 'Student'), ce_rptCol('student_id', 'ID'), ce_rptCol('reason', 'Reason')], rows: notIssued },
      { title: 'Stock in hand', columns: [ce_rptCol('centre', 'Centre'), ce_rptCol('item', 'Item'), ce_rptCol('balance', 'In stock', 'num')], rows: stock }
    ],
    notes: ['Stock in hand is as of today.']
  };
}

/* ---------- Expense & cost per batch ---------- */
function ce_rptCosts(P, user, x) {
  var c = ce_expCosting(P, user, { by: 'batch', project_id: x.f.project_id });
  var rows = c.rows.filter(function (r) { return x.period[r.key]; });
  var cats = {}, s = {};
  ['enrolled', 'completed', 'certified', 'placed'].forEach(function (k) { s[k] = rows.reduce(function (a, r) { return a + r[k]; }, 0); });
  ['cost', 'income'].forEach(function (k) { s[k] = rows.reduce(function (a, r) { return a + ce_paise(r[k]); }, 0); });
  rows.forEach(function (r) { Object.keys(r.by_category || {}).forEach(function (k) { cats[k] = (cats[k] || 0) + ce_paise(r.by_category[k]); }); });
  var per = function (n) { return n ? ce_rupees(Math.round(s.cost / n)) : null; };
  var centre = x.f.centre_id ? (x.maps.centres[x.f.centre_id] || {}).code : '';
  return {
    summary: [{ l: 'Batch costs', v: ce_rupees(s.cost), t: 'inr' }, { l: 'Income', v: ce_rupees(s.income), t: 'inr' }, { l: 'Cost per student', v: per(s.enrolled), t: 'inr' }, { l: 'Cost per placed', v: per(s.placed), t: 'inr' }],
    tables: [
      { title: 'By batch', wide: true, columns: [ce_rptCol('label', 'Batch'), ce_rptCol('enrolled', 'Students', 'num'), ce_rptCol('completed', 'Completed', 'num'), ce_rptCol('certified', 'Certified', 'num'), ce_rptCol('placed', 'Placed', 'num'),
        ce_rptCol('cost', 'Cost', 'inr'), ce_rptCol('income', 'Income', 'inr'), ce_rptCol('margin', 'Income − cost', 'inr'), ce_rptCol('per_student', 'Per student', 'inr'), ce_rptCol('per_certified', 'Per certified', 'inr'), ce_rptCol('per_placed', 'Per placed', 'inr')],
        rows: rows.map(function (r) { var o = {}; Object.keys(r).forEach(function (k) { if (k !== 'by_category') o[k] = r[k]; }); return o; }),
        total: { label: 'Total', enrolled: s.enrolled, completed: s.completed, certified: s.certified, placed: s.placed, cost: ce_rupees(s.cost), income: ce_rupees(s.income), margin: ce_rupees(s.income - s.cost),
          per_student: per(s.enrolled), per_certified: per(s.certified), per_placed: per(s.placed) } },
      { title: 'Batch costs by category', columns: [ce_rptCol('label', 'Category'), ce_rptCol('amount', 'Amount', 'inr'), ce_rptCol('share', '% of cost', 'pct')],
        rows: Object.keys(cats).sort().map(function (k) { return { label: k, amount: ce_rupees(cats[k]), share: ce_rptPct(cats[k], s.cost) }; }) },
      { title: 'Centre costs not tied to a batch', columns: [ce_rptCol('centre', 'Centre'), ce_rptCol('cost', 'Cost', 'inr')],
        rows: x.f.batch_id ? [] : (c.centre_costs || []).filter(function (r) { return !centre || r.centre === centre; }) }
    ],
    notes: ['Counts approved and paid expenses. Income = bills submitted to the funder for the batch plus student fees received.']
  };
}

/* ---------- Complaint register ---------- */
function ce_rptComplaints(P, user, x) {
  var rows = ce_live(P.store.all('Complaints')).filter(function (c) {
    return ce_inScope(P, user, CE_ENTITIES.complaints, c) && x.inRange(c.created_at) && (!x.f.centre_id || String(c.centre_id) === String(x.f.centre_id)) && (!x.f.batch_id || String(c.batch_id) === String(x.f.batch_id));
  });
  var done = function (c) { return c.status === 'Resolved' || c.status === 'Closed'; };
  var cats = {}, statuses = {};
  var detail = rows.map(function (c) {
    var opened = String(c.created_at).slice(0, 10), fin = String(c.resolved_at || c.closed_at || '').slice(0, 10);
    var days = done(c) && fin ? ce_daysBetween(opened, fin) : null, overdue = !done(c) && c.due_date && c.due_date < x.today;
    var g = cats[c.category] = cats[c.category] || { total: 0, open: 0, resolved: 0, overdue: 0, days: [] };
    g.total++; if (done(c)) { g.resolved++; if (days !== null) g.days.push(days); } else g.open++; if (overdue) g.overdue++;
    statuses[c.status] = (statuses[c.status] || 0) + 1;
    var who = x.maps.users[c.assigned_user_id];
    return { ticket: c.ticket_no || c.id, opened: opened, category: c.category, priority: c.priority, status: c.status, centre: c.centre_id ? x.centre(c.centre_id) : '', batch: c.batch_id ? x.batch(c.batch_id) : '',
      assigned: who ? who.name : '', due: c.due_date || '', resolved: fin, days: days, overdue: overdue ? 'Yes' : '', sensitive: ce_true(c.is_sensitive) ? 'Yes' : '' };
  }).sort(function (a, b) { return b.opened.localeCompare(a.opened); });
  var allDays = [];
  Object.keys(cats).forEach(function (k) { allDays = allDays.concat(cats[k].days); });
  return {
    summary: [{ l: 'Complaints', v: rows.length }, { l: 'Open', v: rows.filter(function (c) { return !done(c); }).length }, { l: 'Average days to resolve', v: ce_rptAvg(allDays) }],
    tables: [
      { title: 'By category', columns: [ce_rptCol('label', 'Category'), ce_rptCol('total', 'Complaints', 'num'), ce_rptCol('open', 'Open', 'num'), ce_rptCol('resolved', 'Resolved / closed', 'num'), ce_rptCol('overdue', 'Past due date', 'num'), ce_rptCol('avg', 'Average days to resolve', 'num')],
        rows: Object.keys(cats).sort().map(function (k) { var g = cats[k]; return { label: k, total: g.total, open: g.open, resolved: g.resolved, overdue: g.overdue, avg: ce_rptAvg(g.days) }; }) },
      { title: 'By status', columns: [ce_rptCol('label', 'Status'), ce_rptCol('count', 'Complaints', 'num')], rows: CE_COMPLAINT_STATUSES.filter(function (s) { return statuses[s]; }).map(function (s) { return { label: s, count: statuses[s] }; }) },
      { title: 'Register', wide: true, columns: [ce_rptCol('ticket', 'Ticket'), ce_rptCol('opened', 'Opened', 'date'), ce_rptCol('category', 'Category'), ce_rptCol('priority', 'Priority'), ce_rptCol('status', 'Status'), ce_rptCol('centre', 'Centre'),
        ce_rptCol('batch', 'Batch'), ce_rptCol('assigned', 'Assigned to'), ce_rptCol('due', 'Due', 'date'), ce_rptCol('resolved', 'Resolved', 'date'), ce_rptCol('days', 'Days', 'num'), ce_rptCol('overdue', 'Overdue'), ce_rptCol('sensitive', 'Sensitive')], rows: detail }
    ],
    notes: ['Complainant names and complaint text are not included. Sensitive complaints appear only for the people handling them.']
  };
}

/* ---------- Audit log ---------- */
function ce_rptAudit(P, user, x, opt) {
  var who = String(opt.user || '').toLowerCase().trim();
  var local = function (at) { var t = Date.parse(at); return isNaN(t) ? String(at || '') : new Date(t + CE_TZ_OFFSET_MIN * 60000).toISOString().slice(0, 16).replace('T', ' '); };
  var rows = [];
  var all = P.store.all('AuditLog');
  for (var i = all.length - 1; i >= 0 && rows.length < 5000; i--) {
    var a = all[i], when = local(a.at);
    if (!x.inRange(when) || (who && String(a.user_email).toLowerCase().indexOf(who) === -1)) continue;
    rows.push({ when: when, user: a.user_email, action: a.action, entity: a.entity, record: a.record_id, summary: a.summary });
  }
  return {
    tables: [{ title: 'Changes', wide: true, columns: [ce_rptCol('when', 'When (IST)'), ce_rptCol('user', 'User'), ce_rptCol('action', 'Action'), ce_rptCol('entity', 'Area'), ce_rptCol('record', 'Record'), ce_rptCol('summary', 'What')], rows: rows }],
    notes: ['Newest first' + (rows.length >= 5000 ? '; only the latest 5,000 entries are shown — narrow the dates for more.' : '.') + ' Centre and batch filters do not apply to the audit log.']
  };
}

var CE_REPORT_FNS = {
  attendance: ce_rptAttendance, enrolment: ce_rptEnrolment, demographics: ce_rptDemographics, dropouts: ce_rptDropouts, assessments: ce_rptAssessments,
  placements: ce_rptPlacements, trainers: ce_rptTrainers, enquiries: ce_rptEnquiries, fees: ce_rptFees, stipends: ce_rptStipends, inventory: ce_rptInventory,
  costs: ce_rptCosts, complaints: ce_rptComplaints, audit: ce_rptAudit
};

/** p: { key, filters: { project_id, centre_id, course_id, batch_id, from, to }, options } */
function ce_rptRun(P, user, p) {
  ce_require(P, user, 'reports', 'view');
  var def = CE_REPORTS.filter(function (r) { return r.key === p.key; })[0];
  if (!def || !CE_REPORT_FNS[def.key]) throw ce_err('bad_request', 'Unknown report.');
  ce_require(P, user, def.module, 'view');
  var x = ce_rptCtx(P, user, p.filters || {});
  var out = CE_REPORT_FNS[def.key](P, user, x, p.options || {});
  var s = ce_settingsMap(P);
  out.key = def.key; out.title = def.title; out.filters_text = ce_rptFilterText(x);
  out.generated_at = P.now(); out.generated_by = user.name || user.email; out.org = s.org_name || 'The Beginners';
  out.can_export = ce_rptCanExport(P, user);
  return out;
}

/** Logged when someone downloads a report as Excel or PDF. */
function ce_rptExported(P, user, p) {
  ce_require(P, user, 'reports', 'view');
  if (!ce_rptCanExport(P, user)) throw ce_err('forbidden', 'Your account cannot download reports.');
  var def = CE_REPORTS.filter(function (r) { return r.key === p.key; })[0];
  if (!def) throw ce_err('bad_request', 'Unknown report.');
  ce_audit(P, user.email, 'export', 'reports', def.key, def.title + ' downloaded as ' + (p.format === 'pdf' ? 'PDF' : 'Excel') + (p.filters_text ? ' (' + String(p.filters_text).slice(0, 200) + ')' : ''));
  return true;
}

function ce_route(P, req) {
  var a = req.action;
  var p = req.payload || {};
  if (a === 'ping') return { version: CE_VERSION, time: P.now() };
  if (a === 'auth.login') return ce_login(P, p);
  if (a === 'public.enquiry') return P.lock(function () { return ce_publicEnquiry(P, p); });
  if (a === 'public.verify') return ce_publicVerify(P, p);
  if (String(a).indexOf('portal.') === 0) return ce_portalRoute(P, req);
  if (a === 'public.bookSlots') return ce_publicBookSlots(P, p);
  if (a === 'public.book') return P.lock(function () { return ce_publicBook(P, p); });
  if (a === 'public.feedbackForm') return ce_publicFeedbackForm(P, p);
  if (a === 'public.feedbackSubmit') return P.lock(function () { return ce_publicFeedbackSubmit(P, p); });
  if (a === 'public.config') return { enquiry_open: String(ce_settingsMap(P).public_enquiry_enabled || '').toLowerCase() === 'yes', org: ce_settingsMap(P).org_name };
  var user = ce_sessionUser(P, req.token);
  var locked = function (fn) { return P.lock(fn); };
  switch (a) {
    case 'auth.logout': P.sessions.remove(req.token); return true;
    case 'meta.get': return ce_meta(P, user);
    case 'entity.list': return ce_list(P, user, p);
    case 'entity.get': return ce_get(P, user, p);
    case 'entity.save': return locked(function () { return ce_save(P, user, p); });
    case 'entity.setActive': return locked(function () { return ce_setActive(P, user, p); });
    case 'entity.delete': return locked(function () { return ce_delete(P, user, p); });
    case 'secret.reveal': return ce_reveal(P, user, p);
    case 'settings.save': return locked(function () { return ce_saveSettings(P, user, p); });
    case 'roles.get': ce_require(P, user, 'settings', 'view'); return { roles: CE_ROLES, modules: CE_MODULES, matrix: ce_matrix(P), money_group: CE_MONEY_GROUP, money_roles: CE_MONEY_ROLES };
    case 'roles.saveMatrix': return locked(function () { return ce_saveMatrix(P, user, p); });
    case 'batch.detail': return ce_batchDetail(P, user, p);
    case 'batch.enroll': return locked(function () { return ce_batchEnroll(P, user, p); });
    case 'batch.unenroll': return locked(function () { return ce_batchUnenroll(P, user, p); });
    case 'batch.generate': return locked(function () { return ce_batchGenerate(P, user, p); });
    case 'session.update': return locked(function () { return ce_sessionUpdate(P, user, p); });
    case 'students.import': return p.commit ? locked(function () { return ce_importStudents(P, user, p); }) : ce_importStudents(P, user, p);
    case 'sessions.day': return ce_sessionsDay(P, user, p);
      case 'daily.log': return ce_dailyLog(P, user, p);
    case 'session.detail': return ce_sessionDetail(P, user, p);
    case 'attendance.save': return locked(function () { return ce_attendanceSave(P, user, p); });
    case 'checkin': return locked(function () { return ce_checkin(P, user, p); });
    case 'report.save': return locked(function () { return ce_reportSave(P, user, p); });
    case 'photo.upload': return locked(function () { return ce_photoUpload(P, user, p); });
    case 'photo.get': return ce_photoGet(P, user, p);
    case 'photo.delete': return locked(function () { return ce_photoDelete(P, user, p); });
    case 'batch.register': return ce_batchRegister(P, user, p);
    case 'kit.batch': return ce_kitBatch(P, user, p);
    case 'kit.issue': return locked(function () { return ce_kitIssue(P, user, p); });
    case 'kit.notIssued': return locked(function () { return ce_kitNotIssued(P, user, p); });
    case 'stock.list': return ce_stockList(P, user, p);
    case 'stock.move': return locked(function () { return ce_stockMove(P, user, p); });
    case 'external.batch': return ce_externalBatch(P, user, p);
    case 'external.save': return locked(function () { return ce_externalSave(P, user, p); });
    case 'external.import': return p.commit ? locked(function () { return ce_externalImport(P, user, p); }) : ce_externalImport(P, user, p);
    case 'people.log': return ce_peopleLog(P, user, p);
    case 'support.add': return locked(function () { return ce_supportAdd(P, user, p); });
    case 'followup.add': return locked(function () { return ce_followupAdd(P, user, p); });
    case 'report.data': return ce_reportData(P, user, p);
    case 'report.notes': return locked(function () { return ce_reportNotesSave(P, user, p); });
    case 'report.file': return locked(function () { return ce_reportFile(P, user, p); });
    case 'report.submitted': return locked(function () { return ce_reportSubmitted(P, user, p); });
    case 'report.download': return ce_reportDownload(P, user, p);
    case 'notes.list': return ce_notesList(P, user, p);
    case 'notes.add': return locked(function () { return ce_notesAdd(P, user, p); });
    case 'enquiry.convert': return locked(function () { return ce_enquiryConvert(P, user, p); });
    case 'counts.mine': return ce_myCounts(P, user);
    case 'exp.decide': return locked(function () { return ce_expDecide(P, user, p); });
    case 'exp.paid': return locked(function () { return ce_expPaid(P, user, p); });
    case 'exp.upload': return locked(function () { return ce_expUpload(P, user, p); });
    case 'exp.file': return ce_expFile(P, user, p);
    case 'exp.trainerPay': return p.commit ? locked(function () { return ce_expTrainerPay(P, user, p); }) : ce_expTrainerPay(P, user, p);
    case 'exp.costing': return ce_expCosting(P, user, p);
    case 'rpt.catalog': return ce_rptCatalog(P, user);
    case 'rpt.run': return ce_rptRun(P, user, p);
    case 'rpt.exported': return locked(function () { return ce_rptExported(P, user, p); });
    case 'stp.calc': return locked(function () { return ce_stpCalc(P, user, p); });
    case 'stp.run': return ce_stpRun(P, user, p);
    case 'stp.action': return locked(function () { return ce_stpAction(P, user, p); });
    case 'stp.pay': return locked(function () { return ce_stpPay(P, user, p); });
    case 'stp.bankSheet': return ce_stpBankSheet(P, user, p);
    case 'stp.runs': return ce_stpRuns(P, user, p);
    case 'stp.register': return ce_stpRegister(P, user, p);
    case 'fee.setup': return locked(function () { return ce_feeSetup(P, user, p); });
    case 'fee.batch': return ce_feeBatch(P, user, p);
    case 'fee.detail': return ce_feeDetail(P, user, p);
    case 'fee.discount': return locked(function () { return ce_feeDiscount(P, user, p); });
    case 'fee.discountDecide': return locked(function () { return ce_feeDiscountDecide(P, user, p); });
    case 'fee.pay': return locked(function () { return ce_feePay(P, user, p); });
    case 'fee.receipt': return ce_feeReceipt(P, user, p);
    case 'fee.receiptFile': return locked(function () { return ce_feeReceiptFile(P, user, p); });
    case 'fee.receiptDownload': return ce_feeReceiptDownload(P, user, p);
    case 'fee.refund': return locked(function () { return ce_feeRefund(P, user, p); });
    case 'fee.refundDecide': return locked(function () { return ce_feeRefundDecide(P, user, p); });
    case 'fee.cancelReceipt': return locked(function () { return ce_feeCancelReceipt(P, user, p); });
    case 'fee.dues': return ce_feeDues(P, user, p);
    case 'fee.collection': return ce_feeCollection(P, user, p);
    case 'cal.events': return ce_calEvents(P, user, p);
    case 'appt.list': return ce_apptList(P, user, p);
    case 'plc.detail': return ce_plcDetail(P, user, p);
    case 'plc.followup': return locked(function () { return ce_plcFollowup(P, user, p); });
    case 'plc.upload': return locked(function () { return ce_plcUpload(P, user, p); });
    case 'plc.file': return ce_plcFile(P, user, p);
    case 'plc.due': return ce_plcDue(P, user, p);
    case 'plc.drive': return ce_plcDrive(P, user, p);
    case 'plc.candidates': return locked(function () { return ce_plcCandidates(P, user, p); });
    case 'plc.stats': return ce_plcStats(P, user, p);
    case 'fb.batch': return ce_fbBatch(P, user, p);
    case 'fb.link': return locked(function () { return ce_fbLink(P, user, p); });
    case 'fb.close': return locked(function () { return ce_fbClose(P, user, p); });
    case 'fb.overview': return ce_fbOverview(P, user, p);
    case 'alerts.info': return ce_alertsInfo(P, user);
    case 'alerts.save': return locked(function () { return ce_alertsSave(P, user, p); });
    case 'alerts.run':
      if (user.role !== 'super_admin') throw ce_err('forbidden', 'Only a Super Admin can run alerts by hand.');
      return locked(function () { return ce_alertsRun(P, { dry: p.dry === true }); });
    case 'msg.preview': return ce_msgPreview(P, user, p);
    case 'msg.send': return locked(function () { return ce_msgSend(P, user, p); });
    case 'msg.mark': return locked(function () { return ce_msgMark(P, user, p); });
    case 'msg.log': return ce_msgLog(P, user, p);
    case 'ann.list': return ce_annList(P, user);
    case 'ann.read': return locked(function () { return ce_annRead(P, user, p); });
    case 'assess.batch': return ce_assessBatch(P, user, p);
    case 'assess.marks': return locked(function () { return ce_assessMarks(P, user, p); });
    case 'cert.batch': return ce_certBatch(P, user, p);
    case 'cert.issue': return locked(function () { return ce_certIssue(P, user, p); });
    case 'cert.data': return ce_certData(P, user, p);
    case 'cert.file': return locked(function () { return ce_certFile(P, user, p); });
    case 'cert.download': return ce_certDownload(P, user, p);
    case 'cert.revoke': return locked(function () { return ce_certRevoke(P, user, p); });
    case 'cert.list': return ce_certList(P, user, p);
    case 'users.directory': // names of active users for assignment pickers (no emails or roles)
      return ce_live(P.store.all('Users')).filter(function (u) { return ce_true(u.active); }).map(function (u) { return { id: u.id, name: u.name, role: u.role }; });
    case 'finance.overview': return ce_finOverview(P, user, p);
    case 'finance.sanction': return locked(function () { return ce_finSanction(P, user, p); });
    case 'finance.budget': return locked(function () { return ce_finBudget(P, user, p); });
    case 'finance.rule': return locked(function () { return ce_finRule(P, user, p); });
    case 'finance.bill.save': return locked(function () { return ce_finBillSave(P, user, p); });
    case 'finance.bill.submit': return locked(function () { return ce_finBillSubmit(P, user, p); });
    case 'finance.bill.action': return locked(function () { return ce_finBillAction(P, user, p); });
    case 'finance.bill.download': return ce_finBillDownload(P, user, p);
    case 'finance.payment': return locked(function () { return ce_finPayment(P, user, p); });
    case 'finance.allocate': return locked(function () { return ce_finAllocate(P, user, p); });
    case 'finance.adjust': return locked(function () { return ce_finAdjust(P, user, p); });
    case 'admin.pdfTest': // Super Admin diagnostic: convert HTML to PDF and return it, saving nothing.
      if (user.role !== 'super_admin') throw ce_err('forbidden', 'Super Admin only.');
      return { data: P.drive.htmlToPdfBase64(String(p.html || '')) };
    default: throw ce_err('bad_request', 'Unknown action "' + a + '".');
  }
}

/** Entry point used by both platforms. Never throws. */
function ce_handle(P, req) {
  try {
    return { ok: true, data: ce_route(P, req || {}) };
  } catch (e) {
    return { ok: false, error: { code: e.code || 'error', message: e.code ? e.message : 'Server error: ' + e.message } };
  }
}
