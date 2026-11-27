// Roles, modules and default permissions.
// Mirrors backend/Config.gs — keep both in sync.

export const ROLES = [
  { key: 'super_admin', label: 'Super Admin', desc: 'Full access to everything, including users, settings and finance.' },
  { key: 'centre_manager', label: 'Centre Manager', desc: 'Runs assigned centres: batches, trainers, students, reports.' },
  { key: 'counsellor', label: 'Counsellor / Mobiliser', desc: 'Enquiries, registrations, documents and follow-ups.' },
  { key: 'trainer', label: 'Trainer', desc: 'Own batches: attendance, photos, daily reports, assessments.' },
  { key: 'accounts', label: 'Accounts', desc: 'Project finance, bills, payments, fees, stipends, expenses.' },
  { key: 'placement_officer', label: 'Placement Officer', desc: 'Employers, placements and follow-ups.' },
  { key: 'viewer', label: 'Viewer (read-only)', desc: 'Read-only access to assigned centres/projects, e.g. Employment Exchange officers.' }
];

export const MODULES = [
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

export const ROLE_DEFAULTS = {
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

export const OP_KEYS = ['view', 'create', 'edit', 'delete', 'export'];
export const OP_LETTERS = { view: 'V', create: 'C', edit: 'E', delete: 'D', export: 'X' };

/** What each not-yet-built module will do (shown on its "coming soon" page). */
export const MODULE_INFO = {
  enquiries: 'Lead pipeline from Employment Exchange referrals and other sources: Kanban, follow-up board, bulk import, convert to student.',
  students: 'Registration, Employment Exchange registration no., documents checklist, profile with full timeline.',
  courses: 'Courses with units / lesson plans, eligibility rules, kit, certificate issuer, fee & stipend switches.',
  batches: 'Batches per centre and project: allot students and trainers, timetable, transfers, close batch.',
  attendance: 'One-tap daily attendance for students and trainer check-in/out, monthly registers.',
  daily_reports: 'Daily session report with units covered and time/location-stamped class photos.',
  assessments: 'Assessments, marks, re-tests, certificates (own or external) with verification QR.',
  calendar: 'Sessions, assessments, holidays, follow-ups and counselling slots in one calendar.',
  trainers: 'Trainer profiles, qualifications, availability, activation, performance.',
  tasks: 'Tasks with deadlines, overdue counters, Kanban and recurring tasks.',
  complaints: 'Complaint tickets with categories, SLA, escalation and resolution tracking.',
  messaging: 'WhatsApp click-to-send, templates, batch announcements; WhatsApp API later.',
  feedback: 'Mid- and end-of-course feedback forms with summaries per batch and trainer.',
  placements: 'Job Affinity Test results import, placement support, employers and follow-ups.',
  finance: 'Flexible billing: bills in any portions, payments with deductions, reconciliation to the sanctioned amount.',
  inventory: 'Kit issue per student with acknowledgement, stock per centre.',
  fees: 'Fee plans, receipts and dues for paid courses.',
  stipends: 'Stipend rules, monthly calculation from attendance and payout tracking.',
  expenses: 'Expenses per batch/centre and cost per student.',
  reports: 'Batch Final Report (evidence pack), registers, project summaries and exports.'
};
