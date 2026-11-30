// Import students from a CSV file or cells pasted from Excel / Google Sheets.
// Steps: 1) choose project/centre + load data, 2) match columns, 3) check (dry run), 4) import.
import { h, clear, openPanel, toast, spinner } from '../ui.js?v=0.20.2';
import { api } from '../api.js?v=0.20.2';
import { state, centreOptions, projectOptions } from '../state.js?v=0.20.2';

const FIELDS = [
  ['', '— ignore —'], ['name', 'Full name'], ['phone', 'Mobile'], ['ee_reg_no', 'Exchange registration no.'], ['gender', 'Gender'],
  ['dob', 'Date of birth'], ['qualification', 'Qualification'], ['guardian_name', 'Father / guardian'], ['guardian_phone', 'Guardian phone'],
  ['alt_phone', 'Alternate phone'], ['email', 'Email'], ['address', 'Address'], ['district', 'District'], ['pincode', 'PIN code'],
  ['category', 'Category'], ['disability', 'Disability'], ['referred_on', 'Referred on'], ['currently_employed', 'Currently employed'],
  ['id_type', 'ID type'], ['id_number', 'ID number (encrypted)'], ['notes', 'Notes']
];

// Header words → field. Checked in order; first match wins.
const GUESS = [
  [/(father|mother|guardian|parent|emergency).*(mobile|phone|contact|cell|no\b|number)|emergency\s*contact/i, 'guardian_phone'],
  [/guardian|father|mother|parent/i, 'guardian_name'],
  [/aadhaa?r|adhaa?r|epic|voter/i, 'id_number'],
  [/id\s*type/i, 'id_type'],
  [/\breg(istration|istn|n|d)?\b\.?\s*(no|num|number|#|id\b)|\b(exchange|ee|employment)\b.*\b(card|reg\w*)\b\.?\s*(no|num|number|#)?\s*\.?$|\bee\s*no\b/i, 'ee_reg_no'],
  [/\balt(ernate|ernative)?\b|second(ary)?\s*(phone|mobile|contact)/i, 'alt_phone'],
  [/e-?mail/i, 'email'],
  [/address|village|locality/i, 'address'],
  [/mobile|phone|contact\s*(no|num|number|#)|^contact$|cell/i, 'phone'],
  [/^(full\s*)?name$|name\s*of\s*(the\s*)?(candidate|student|applicant|trainee|participant)|^(candidate|student|applicant|trainee|participant)('?s)?(\s*(full\s*)?name)?$|^full\s*name/i, 'name'],
  [/gender|\bsex\b/i, 'gender'],
  [/d\.?\s*o\.?\s*b\b|birth/i, 'dob'],
  [/qualif|education/i, 'qualification'],
  [/district/i, 'district'],
  [/\bpin\b\s*(code)?|postal/i, 'pincode'],
  [/category|caste/i, 'category'],
  [/disab|pwd/i, 'disability'],
  [/referr?ed\s*(on|date)|referral\s*date/i, 'referred_on'],
  [/\bemployed\b|employment\s*status/i, 'currently_employed'],
  [/\bid\s*(no|number)\b/i, 'id_number'],
  [/remark|\bnotes?\b/i, 'notes']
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
        s.mapping = guessAll(s.headers);
        s.ticked = new Set();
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
      const o = { _row: r.line }; // the row number the person sees in their own file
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
    const go = h('button', { class: 'btn btn-green', onclick: () => commit([...s.ticked]) });
    const count = () => { const n = rep.valid + s.ticked.size; go.textContent = `Import ${n} student${n === 1 ? '' : 's'}`; go.disabled = !n; };
    const can = new Set(rep.duplicates.filter((d) => d.can_import).map((d) => d.row));
    s.ticked = new Set([...s.ticked].filter((r) => can.has(r)));
    panel.setBody(report(rep, false, s.ticked, count));
    count();
    panel.setFooter(h('div', { style: { display: 'flex', gap: '10px' } }, h('button', { class: 'btn btn-text', onclick: step2 }, 'Back'), go));
  }

  async function commit(allow) {
    panel.setBody(h('div', { style: { padding: '30px' } }, spinner(), ' Importing…'));
    panel.setFooter(null);
    try {
      const rep = await api.importStudents(records(), s.defaults, true, allow);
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

const FIELD_LABEL = { phone: 'Mobile', ee_reg_no: 'Registration no.', name: 'Name' };

function report(rep, done, ticked, onTick) {
  const section = (title, count, note, ...body) => count ? h('div', { class: 'form-section' },
    h('div', { class: 'form-section-title' }, `${title} (${count})`),
    note ? h('div', { class: 'muted', style: { fontSize: '13px', margin: '-4px 0 8px' } }, note) : null, ...body) : null;
  const grid = (head, rows) => h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
    h('thead', null, h('tr', null, head.map((t) => h('th', null, t)))), h('tbody', null, rows)));
  const plain = (cells) => h('tr', { style: { cursor: 'default' } }, cells.map((c) => h('td', { style: { verticalAlign: 'top' } }, c)));
  const sure = rep.duplicates.filter((d) => !d.can_import), maybe = rep.duplicates.filter((d) => d.can_import);
  const warn = rep.warnings || [];
  return h('div', null,
    h('div', { class: 'kpis', style: { marginBottom: '14px' } },
      tile(done ? 'Imported' : 'Ready to import', done ? rep.inserted.length : rep.valid, '#29ad49'),
      tile('Duplicates (skipped)', sure.length, '#ffa900'),
      tile(done ? 'Shared mobile (not imported)' : 'Shared mobile: please check', maybe.length, '#ffa900'),
      tile('Rows with errors (skipped)', rep.errors.length, '#ff5752'),
      tile('Warnings', warn.length, '#39a8ef')),
    (rep.alerts || []).map((a) => h('div', { class: 'form-note form-warn' }, a)),
    section('Rows with errors', rep.errors.length, 'Correct these in your file. The value that caused the problem is shown.',
      grid(['Row', 'Name', 'Problem'], rep.errors.map((x) => plain(['Row ' + x.row, x.name || '(empty)', h('div', { style: { color: '#c21b16' } }, x.messages.map((m) => h('div', null, m)))])))),
    section('Duplicates', sure.length, 'Same registration number, or same mobile and same name. The matching data are in red.',
      dupTable(sure)),
    section('Shared mobile, different name', maybe.length, done ? 'These were not ticked, so they were not imported.' : 'These look like different people using one mobile (for example a family). Tick the ones that really are different students.',
      dupTable(maybe, done ? null : ticked, onTick),
      done ? null : h('div', { class: 'muted', style: { fontSize: '12px', marginTop: '6px' } }, 'Students who share a mobile use their student ID in the student portal. A feedback link counts one answer per mobile in a batch.')),
    section('Warnings', warn.length, 'These rows are still imported.',
      grid(['Row', 'Name', 'Note'], warn.map((x) => plain(['Row ' + x.row, x.name, h('span', { class: 'muted' }, x.message)])))),
    !done && (rep.valid || maybe.length) ? h('div', { class: 'form-note' }, 'Nothing has been saved yet. Click “Import” to add the ready rows. You can then add them to a batch from the batch page.') : null);
}

/** One block per duplicate row: the row in the person's file, and under it each record it clashes with; matching values in red. */
function dupTable(list, ticked, onTick) {
  if (!list.length) return null;
  const cell = (v, hit) => h('td', { style: hit ? { color: '#c21b16', fontWeight: 600 } : {} }, v || '—');
  const boxes = [];
  const body = list.flatMap((d) => {
    const all = new Set(d.matches.flatMap((m) => m.fields));
    let tick = null;
    if (ticked) {
      tick = h('input', { type: 'checkbox', checked: ticked.has(d.row), 'aria-label': `Import row ${d.row}, ${d.name}`, onchange: () => { if (tick.checked) ticked.add(d.row); else ticked.delete(d.row); onTick(); } });
      boxes.push([tick, d.row]);
    }
    return [
      h('tr', { style: { cursor: 'default', background: 'var(--bg-soft-2)' } }, ticked ? h('td', null, tick) : null,
        h('td', null, h('b', null, 'Row ' + d.row), ' in your file'), cell(d.name, all.has('name')), cell(d.phone, all.has('phone')), cell(d.ee_reg_no, all.has('ee_reg_no')), h('td', null, d.dob || '—'),
        h('td', null, 'Same ' + [...all].map((f) => FIELD_LABEL[f].toLowerCase()).join(' and '))),
      ...d.matches.map((m) => {
        const o = m.other, hit = (f) => m.fields.includes(f);
        const where = o.row ? `matches row ${o.row} in your file` : h('span', null, 'matches ', h('b', null, o.id), ' already registered');
        return h('tr', { style: { cursor: 'default' } }, ticked ? h('td') : null, h('td', { style: { paddingLeft: '22px' } }, where),
          o.hidden ? h('td', { colspan: 4, class: 'muted' }, o.centre ? `A student you cannot see (centre ${o.centre}). Ask that centre or a Super Admin.` : 'A student you cannot see (no centre set). Ask a Super Admin.')
            : [cell(o.name, hit('name')), cell(o.phone, hit('phone')), cell(o.ee_reg_no, hit('ee_reg_no')), h('td', null, o.dob || '—')],
          h('td', { class: 'muted' }, [o.hidden ? '' : o.centre, o.status, o.row ? '' : 'same ' + m.fields.map((f) => FIELD_LABEL[f].toLowerCase()).join(' and ')].filter(Boolean).join(' · ')));
      })
    ];
  });
  return h('div', null,
    ticked && list.length > 1 ? h('button', { class: 'btn btn-light btn-sm', style: { marginBottom: '8px' }, onclick: () => {
      const on = boxes.some(([b]) => !b.checked);
      boxes.forEach(([b, row]) => { b.checked = on; if (on) ticked.add(row); else ticked.delete(row); });
      onTick();
    } }, 'Tick / untick all') : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'grid' },
      h('thead', null, h('tr', null, ticked ? h('th', null, 'Import') : null, ['', 'Name', 'Mobile', 'Registration no.', 'Date of birth', 'What matches'].map((t) => h('th', null, t)))),
      h('tbody', null, body))));
}

function tile(label, value, color) {
  return h('div', { class: 'card kpi' }, h('span', { class: 'kpi-ic', style: { background: color } }, String(value).length > 3 ? '…' : ''), h('div', null, h('div', { class: 'kpi-val' }, value), h('div', { class: 'kpi-label' }, label)));
}

function guessField(header) {
  for (const [re, f] of GUESS) if (re.test(header)) return f;
  return '';
}

/** Each field is guessed for one column only; a second look-alike column starts as "ignore". */
function guessAll(headers) {
  const used = new Set();
  return headers.map((hd) => { const f = guessField(hd); if (!f || used.has(f)) return ''; used.add(f); return f; });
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
  rows.forEach((r, i) => { r.line = i + 1; }); // blank rows are dropped below, but keep the spreadsheet's own row numbers
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
