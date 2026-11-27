// Roles, modules and statuses come from the shared core (single source of truth).
import { CE_ROLES, CE_MODULES, CE_ROLE_DEFAULTS, CE_WEEKDAYS } from './core.gen.js?v=0.7.0';

export const ROLES = CE_ROLES;
export const MODULES = CE_MODULES;
export const ROLE_DEFAULTS = CE_ROLE_DEFAULTS;
export const WEEKDAYS = CE_WEEKDAYS;

export const OP_KEYS = ['view', 'create', 'edit', 'delete', 'export'];
export const OP_LETTERS = { view: 'V', create: 'C', edit: 'E', delete: 'D', export: 'X' };

/** What each not-yet-built module will do (shown on its "coming soon" page). */
export const MODULE_INFO = {
  assessments: 'Assessments, marks, re-tests, certificates (own or external) with verification QR.',
  calendar: 'Sessions, assessments, holidays, follow-ups and counselling slots in one calendar.',
  messaging: 'WhatsApp click-to-send, templates, batch announcements; WhatsApp API later.',
  feedback: 'Mid- and end-of-course feedback forms with summaries per batch and trainer.',
  placements: 'Job Affinity Test results import, placement support, employers and follow-ups.',
  fees: 'Fee plans, receipts and dues for paid courses.',
  stipends: 'Stipend rules, monthly calculation from attendance and payout tracking.',
  expenses: 'Expenses per batch/centre and cost per student.',
  reports: 'Batch Final Report (evidence pack), registers, project summaries and exports.'
};
