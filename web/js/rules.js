// Roles, modules and statuses come from the shared core (single source of truth).
import { CE_ROLES, CE_MODULES, CE_ROLE_DEFAULTS, CE_WEEKDAYS } from './core.gen.js';

export const ROLES = CE_ROLES;
export const MODULES = CE_MODULES;
export const ROLE_DEFAULTS = CE_ROLE_DEFAULTS;
export const WEEKDAYS = CE_WEEKDAYS;

export const OP_KEYS = ['view', 'create', 'edit', 'delete', 'export'];
export const OP_LETTERS = { view: 'V', create: 'C', edit: 'E', delete: 'D', export: 'X' };

/** What each not-yet-built module will do (shown on its "coming soon" page). */
export const MODULE_INFO = {
  enquiries: 'Lead pipeline from Employment Exchange referrals and other sources: Kanban, follow-up board, convert to student.',
  attendance: 'One-tap daily attendance for students and trainer check-in/out, monthly registers.',
  daily_reports: 'Daily session report with units covered and time/location-stamped class photos.',
  assessments: 'Assessments, marks, re-tests, certificates (own or external) with verification QR.',
  calendar: 'Sessions, assessments, holidays, follow-ups and counselling slots in one calendar.',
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
