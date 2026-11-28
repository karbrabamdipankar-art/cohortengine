// Import students from a CSV file or cells pasted from Excel / Google Sheets.
// Steps: 1) choose project/centre + load data, 2) match columns, 3) check (dry run), 4) import.
import { h, clear, openPanel, toast, spinner } from '../ui.js?v=0.13.0';
import { api } from '../api.js?v=0.13.0';
import { state, centreOptions, projectOptions } from '../state.js?v=0.13.0';

const FIELDS = [
  ['', '— ignore —'], ['name', 'Full name'], ['phone', 'Mobile'], ['ee_reg_no', 'Exchange registration no.'], ['gender', 'Gender'],
  ['dob', 'Date of birth'], ['qualification', 'Qualification'], ['guardian_name', 'Father / guardian'], ['guardian_phone', 'Guardian phone'],
  ['alt_phone', 'Alternate phone'], ['email', 'Email'], ['address', 'Address'], ['district', 'District'], ['pincode', 'PIN code'],
  ['category', 'Category'], ['disability', 'Disability'], ['referred_on', 'Referred on'], ['currently_employed', 'Currently employed'],
  ['id_type', 'ID type'], ['id_number', 'ID number (encrypted)'], ['notes', 'Notes']
];

// Header words → field. Checked in order; first match wins.
const GUESS = [
  [/reg(istration)?\.?\s*(no|number|#)|exchange|ee\s*no|card\s*no/i, 'ee_reg_no'],
  [/guardian|father|mother|parent/i, 'guardian_name'],
  [/alt|alternate|second(ary)?\s*(phone|mobile)/i, 'alt_phone'],
  [/mobile|phone|contact|cell/i, 'phone'],
  [/^(full\s*)?name|candidate|student|applicant/i, 'name'],
  [/gender|sex/i, 'gender'],
  [/d\.?\s*o\.?\s*b|birth/i, 'dob'],
  [/qualif|education|edu/i, 'qualification'],
  [/e-?mail/i, 'email'],
  [/address|village|locality/i, 'address'],
  [/district/i, 'district'],
  [/pin\s*(code)?|postal/i, 'pincode'],
  [/category|caste/i, 'category'],
  [/disab|pwd/i, 'disability'],
  [/referr?ed|referral\s*date/i, 'referred_on'],
  [/employed|employment\s*status/i, 'currently_employed'],
  [/aadhaar|aadhar|id\s*(no|number)|epic|voter/i, 'id_number'],
  [/id\s*type/i, 'id_type'],
  [/remark|note/i, 'notes']
];

const TEMPLATE = 'Name,Mobile,Exchange Registration No,Gender,Date of Birth,Qualification,Father/Guardian,District,Address,Aadhaar\n' +
  'Example Person,9876543210,EE/SHL/2026/0001,Female,2001-05-14,Graduate,Example Guardian,East Khasi Hills,Mawkhar Shillong,\n';

export function openImport({ onDone }) {
  const s = { rows: [], headers: [], mapping: [], defaults: { project_id: state.meta.projects[0]?.id || '', centre_id: state.meta.centres.length === 1 ? state.meta.centres[0].id : '' } };
  const panel = openPanel({ title: 'Import students', subtitle: 'From the Employment Exchange referral list (CSV, or paste from Excel)', width: 'min(1000px, 96vw)' });
  step1();

  function step1() {
    const proj = h('select', null, h('option', { value: '' }, 'Not set'), projectOptions().map((o) => h('option', { value: o.value }, o.label)));
    proj.value = s.defaults.project_id;
    const cen = h('select', null, h('option', { value: '' }, 'Not set'), centreOptions().map((o) => h('option', { value: o.value }, o.label)));
    cen.value = s.defaults.centre_id;
    const file = h('input', { type: 'file', accept: '.csv,.tsv,.txt,text/csv' });
    const paste = h('textarea', { placeholder: 'Or paste the rows here, copied straight from Excel or Google Sheets (include the header row).', style: { minHeight: '140px' } });
    const err = h('div', { class: 'form-error-box', style: { display: 'none' } });
    file.addEventListener('change', async () => { if (file.files[0]) paste.value = await file.files[0].text(); });
    panel.setBody(h('div', null,
      err,
      h('div', { class: 'form-section' },
        h('div', { class: 'form-section-title' }, '1 · Where do these students belong?'),
        h('div', { class: 'form-grid' },
          h('div', { class: 'field' }, h('label', null, 'Project'), proj),
          h('div', { class: 'field' }, h('label', null, 'Centre / Employment Exchange'), cen))),
      h('div', { class: 'form-section' },
        h('div', { class: 'form-section-title' }, '2 · The list'),
        h('div', { class: 'form-note' }, 'In Excel use File → Save As → CSV, or simply select the cells (with the header row) and paste below. Dates like 14/05/2001 are converted automatically.'),
        h('div', { class: 'field' }, h('label', null, 'CSV file'), file),
        h('div', { class: 'field' }, paste),
        h('a', { href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(TEMPLATE), download: 'cohortengine-students-template.csv' }, 'Download a template CSV'))));
    panel.setFooter(h('div', { style: { display: 'flex', gap: '10px' } },
      h('button', { class: 'btn btn-blue', onclick: () => {
        const parsed = parseTable(paste.value);
        if (parsed.length < 2) { err.textContent = 'Add a header row and at least one student row.'; err.style.display = ''; return; }
        s.headers = parsed[0].map((x) => x.trim());
        s.rows = parsed.slice(1).filter((r) => r.some((c) => String(c).trim() !== ''));
        s.defaults = { project_id: proj.value, centre_id: cen.value, ee_centre_id: cen.value };
        s.mapping = s.headers.map(guessField);
        step2();
      } }, 'Next: match columns'),
      h('button', { class: 'btn btn-text', onclick: () => panel.close() }, 'Cancel')));
  }

  function step2() {
    const used = () => s.mapping.filter(Boolean);
    const selects = s.headers.map((hd, i) => {
      const sel = h('select', { onchange: (e) => { s.mapping[i] = e.target.value; } }, FIELDS.map(([v, l]) => h('option', { value: v }, l)));
      sel.value = s.mapping[i];
      return sel;
    });
    panel.setBody(h('div', null,
      h('div', { class: 'form-note' }, `${s.rows.length} row(s) found. Check that each column goes to the right field. Name and Mobile are required.`),
      h('div', { class: 'card', style: { padding: '0' } }, h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
        h('thead', null, h('tr', null, h('th', null, 'Column in your file'), h('th', null, 'CohortEngine field'), h('th', null, 'First values'))),
        h('tbody', null, s.headers.map((hd, i) => h('tr', { style: { cursor: 'default' } },
          h('td', null, h('b', null, hd || `(column ${i + 1})`)),
          h('td', null, selects[i]),
          h('td', { class: 'muted' }, s.rows.slice(0, 3).map((r) => r[i]).filter(Boolean).join(' · ').slice(0, 80))))))))));
    panel.setFooter(h('div', { style: { display: 'flex', gap: '10px' } },
      h('button', { class: 'btn btn-text', onclick: step1 }, 'Back'),
      h('button', { class: 'btn btn-blue', onclick: () => {
        if (!used().includes('name') || !used().includes('phone')) { toast('Match the Full name and Mobile columns first.', 'error'); return; }
        const dupe = used().find((f, i, a) => a.indexOf(f) !== i);
        if (dupe) { toast(`Two columns are matched to the same field (${dupe}).`, 'error'); return; }
        step3();
      } }, 'Next: check the list')));
  }

  function records() {
    return s.rows.map((r) => {
      const o = {};
      s.mapping.forEach((f, i) => { if (f) o[f] = normalise(f, r[i]); });
      if (o.id_number && !o.id_type) o.id_type = 'Aadhaar';
      return o;
    });
  }

  async function step3() {
    panel.setBody(h('div', { style: { padding: '30px' } }, spinner(), ' Checking for missing details and duplicates…'));
    panel.setFooter(null);
    let rep;
    try { rep = await api.importStudents(records(), s.defaults, false); }
    catch (e) { panel.setBody(h('div', { class: 'form-error-box' }, e.message)); panel.setFooter(h('button', { class: 'btn btn-text', onclick: step2 }, 'Back')); return; }
    panel.setBody(report(rep, false));
    panel.setFooter(h('div', { style: { display: 'flex', gap: '10px' } },
      h('button', { class: 'btn btn-text', onclick: step2 }, 'Back'),
      h('button', { class: 'btn btn-green', disabled: !rep.valid, onclick: commit }, `Import ${rep.valid} student${rep.valid === 1 ? '' : 's'}`)));
  }

  async function commit() {
    panel.setBody(h('div', { style: { padding: '30px' } }, spinner(), ' Importing…'));
    panel.setFooter(null);
    try {
      const rep = await api.importStudents(records(), s.defaults, true);
      panel.setBody(report(rep, true));
      panel.setFooter(h('button', { class: 'btn btn-blue', onclick: () => panel.close() }, 'Done'));
      toast(`${rep.inserted.length} students imported`, 'success');
      onDone && onDone();
    } catch (e) {
      panel.setBody(h('div', { class: 'form-error-box' }, e.message));
      panel.setFooter(h('button', { class: 'btn btn-text', onclick: step2 }, 'Back'));
    }
  }
}

function report(rep, done) {
  const box = (title, kind, items, render) => items.length ? h('div', { class: 'form-section' },
    h('div', { class: 'form-section-title' }, `${title} (${items.length})`),
    h('div', { class: 'table-wrap' }, h('table', { class: 'grid' }, h('tbody', null, items.slice(0, 200).map((x) => h('tr', { style: { cursor: 'default' } }, render(x))))))) : null;
  return h('div', null,
    h('div', { class: 'kpis', style: { marginBottom: '14px' } },
      tile(done ? 'Imported' : 'Ready to import', done ? rep.inserted.length : rep.valid, '#29ad49'),
      tile('Duplicates (skipped)', rep.duplicates.length, '#ffa900'),
      tile('Rows with errors (skipped)', rep.errors.length, '#ff5752'),
      tile('Warnings', rep.warnings.length, '#39a8ef')),
    box('Rows with errors', 'red', rep.errors, (x) => [h('td', null, 'Row ' + x.row), h('td', null, x.name || '—'), h('td', { style: { color: '#c21b16' } }, x.messages.join(', '))]),
    box('Duplicates', 'orange', rep.duplicates, (x) => [h('td', null, 'Row ' + x.row), h('td', null, x.name), h('td', { class: 'muted' }, `${x.reason}: ${x.existing_name}${x.existing_id ? ' (' + x.existing_id + ')' : ''}`)]),
    box('Warnings', 'blue', rep.warnings, (x) => [h('td', null, 'Row ' + x.row), h('td', null, x.name), h('td', { class: 'muted' }, x.message)]),
    !done && rep.valid ? h('div', { class: 'form-note' }, 'Nothing has been saved yet. Click “Import” to add the ready rows. You can then add them to a batch from the batch page.') : null);
}

function tile(label, value, color) {
  return h('div', { class: 'card kpi' }, h('span', { class: 'kpi-ic', style: { background: color } }, String(value).length > 3 ? '…' : ''), h('div', null, h('div', { class: 'kpi-val' }, value), h('div', { class: 'kpi-label' }, label)));
}

function guessField(header) {
  for (const [re, f] of GUESS) if (re.test(header)) return f;
  return '';
}

function normalise(field, v) {
  let s = String(v ?? '').trim();
  if (['dob', 'referred_on'].includes(field) && s) {
    let m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/); // dd/mm/yyyy (Indian format)
    if (m) s = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = s.match(/^(\d{4})[\/.](\d{1,2})[\/.](\d{1,2})$/);
    if (m) s = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  if (field === 'gender') {
    const g = s.toLowerCase();
    if (/^m(ale)?$/.test(g)) s = 'Male'; else if (/^f(emale)?$/.test(g)) s = 'Female';
  }
  return s;
}

/** Parses CSV (quotes supported) or tab-separated text pasted from a spreadsheet. */
export function parseTable(text) {
  text = String(text || '').replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/)[0] || '';
  const sep = firstLine.includes('\t') ? '\t' : (firstLine.split(';').length > firstLine.split(',').length ? ';' : ',');
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
