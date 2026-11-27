/**
 * CohortEngine — configuration: sheet schema, roles, modules, default permissions.
 * NOTE: ROLES / MODULES / ROLE_DEFAULTS are mirrored in web/js/rules.js (demo mode).
 * Keep both in sync when changing them.
 */
const VERSION = '0.1.0';

const COMMON_COLS = ['created_at', 'created_by', 'updated_at', 'updated_by', 'is_deleted'];
function withCommon_(cols) { return cols.concat(COMMON_COLS); }

/** Sheet tabs and their columns. setup() creates/extends tabs from this. */
const SCHEMA = {
  Settings: ['key', 'value'],
  Lists: withCommon_(['id', 'list_name', 'value', 'label', 'color', 'sort_order', 'is_final', 'is_success', 'active']),
  Users: withCommon_(['id', 'name', 'email', 'phone', 'designation', 'role', 'centre_ids', 'project_ids',
    'can_download_reports', 'active', 'last_login']),
  Roles: withCommon_(['id', 'role', 'module', 'can_view', 'can_create', 'can_edit', 'can_delete', 'can_export']),
  Centres: withCommon_(['id', 'code', 'name', 'type', 'address', 'district', 'state', 'pincode', 'lat', 'lng',
    'contact_person', 'contact_phone', 'contact_email', 'capacity', 'drive_folder_id', 'active']),
  Projects: withCommon_(['id', 'code', 'name', 'ref_no', 'ref_date', 'funder', 'funder_address', 'status',
    'start_date', 'end_date', 'description', 'course_name', 'batch_size', 'target_batches', 'target_students',
    'sanctioned_amount', 'centre_targets', 'drive_folder_id', 'notes']),
  AuditLog: ['id', 'at', 'user_email', 'action', 'entity', 'record_id', 'summary', 'changes']
};

/**
 * API entities. module = permission module; scope = restrict rows to the user's assigned ids.
 */
const ENTITIES = {
  users: { tab: 'Users', module: 'users', prefix: 'USR', required: ['name', 'email', 'role'], unique: ['email'], lower: ['email'], hasActive: true },
  centres: { tab: 'Centres', module: 'centres', prefix: 'CEN', required: ['code', 'name', 'district'], unique: ['code'], upper: ['code'], hasActive: true, scope: { field: 'id', userField: 'centre_ids' } },
  projects: { tab: 'Projects', module: 'projects', prefix: 'PRJ', required: ['code', 'name'], unique: ['code'], upper: ['code'], scope: { field: 'id', userField: 'project_ids' } },
  lists: { tab: 'Lists', module: 'settings', prefix: 'LST', required: ['list_name', 'value', 'label'], hasActive: true },
  audit: { tab: 'AuditLog', module: 'audit', readOnly: true }
};

const ROLES = [
  { key: 'super_admin', label: 'Super Admin', desc: 'Full access to everything, including users, settings and finance.' },
  { key: 'centre_manager', label: 'Centre Manager', desc: 'Runs assigned centres: batches, trainers, students, reports.' },
  { key: 'counsellor', label: 'Counsellor / Mobiliser', desc: 'Enquiries, registrations, documents and follow-ups.' },
  { key: 'trainer', label: 'Trainer', desc: 'Own batches: attendance, photos, daily reports, assessments.' },
  { key: 'accounts', label: 'Accounts', desc: 'Project finance, bills, payments, fees, stipends, expenses.' },
  { key: 'placement_officer', label: 'Placement Officer', desc: 'Employers, placements and follow-ups.' },
  { key: 'viewer', label: 'Viewer (read-only)', desc: 'Read-only access to assigned centres/projects, e.g. Employment Exchange officers.' }
];

const MODULES = [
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

/** Default permissions. Letters: V view, C create, E edit, D delete, X export. super_admin = everything. */
const ROLE_DEFAULTS = {
  centre_manager: {
    dashboard: 'V', enquiries: 'VCEDX', students: 'VCEX', courses: 'V', batches: 'VCEX', attendance: 'VCEX',
    daily_reports: 'VCEX', assessments: 'VCEX', calendar: 'VCE', trainers: 'VCEX', centres: 'VE', tasks: 'VCEDX',
    complaints: 'VCEX', messaging: 'VCX', feedback: 'VCX', placements: 'VCEX', projects: 'V', finance: 'V',
    inventory: 'VCEX', fees: 'VX', stipends: 'VX', expenses: 'VCX', reports: 'VX', users: 'V', settings: 'V', audit: 'V'
  },
  counsellor: {
    dashboard: 'V', enquiries: 'VCEX', students: 'VCE', courses: 'V', batches: 'V', calendar: 'VCE', centres: 'V',
    tasks: 'VCE', complaints: 'VCE', messaging: 'VC', feedback: 'V', placements: 'V', reports: 'V'
  },
  trainer: {
    dashboard: 'V', students: 'V', courses: 'V', batches: 'V', attendance: 'VCE', daily_reports: 'VCE',
    assessments: 'VCE', calendar: 'V', tasks: 'VE', complaints: 'VC', messaging: 'VC', feedback: 'V', inventory: 'VE'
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
    dashboard: 'V', students: 'V', batches: 'V', attendance: 'V', daily_reports: 'V', centres: 'V', projects: 'V', reports: 'V'
  }
};

const OPS = { V: 'view', C: 'create', E: 'edit', D: 'delete', X: 'export' };
