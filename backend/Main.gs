/**
 * CohortEngine — web app entry point.
 * The browser sends POST requests with a text/plain JSON body:
 *   { action: "entity.list", token: "...", payload: {...} }
 * and always gets back { ok: true, data } or { ok: false, error: { code, message } }.
 */

function doGet() {
  return json_({ ok: true, data: { app: 'CohortEngine API', version: VERSION } });
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = { ok: true, data: route_(req) };
  } catch (ex) {
    out = { ok: false, error: { code: ex.code || 'error', message: ex.code ? ex.message : 'Server error: ' + ex.message } };
    if (!ex.code) console.error(ex && ex.stack);
  }
  return json_(out);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function route_(req) {
  const a = req.action;
  const p = req.payload || {};
  if (a === 'ping') return { version: VERSION, time: nowIso_() };
  if (a === 'auth.login') return login_(p.idToken);

  const user = sessionUser_(req.token);
  switch (a) {
    case 'auth.logout': return logout_(req.token);
    case 'meta.get': return meta_(user);
    case 'entity.list': return listEntity_(user, p);
    case 'entity.get': return getEntity_(user, p);
    case 'entity.save': return withLock_(function () { return saveEntity_(user, p); });
    case 'entity.setActive': return withLock_(function () { return setActive_(user, p); });
    case 'entity.delete': return withLock_(function () { return deleteEntity_(user, p); });
    case 'settings.save': return withLock_(function () { return saveSettings_(user, p); });
    case 'roles.get': return rolesGet_(user);
    case 'roles.saveMatrix': return withLock_(function () { return saveMatrix_(user, p); });
    default: throw err_('bad_request', 'Unknown action "' + a + '".');
  }
}

/** Everything the app needs after sign-in: who I am, what I can do, dropdowns, org details. */
function meta_(user) {
  const lists = readAll_('Lists').filter(function (r) { return !isTrue_(r.is_deleted); }).map(clean_);
  const centreDef = ENTITIES.centres;
  const centres = readAll_('Centres')
    .filter(function (r) { return !isTrue_(r.is_deleted) && inScope_(user, centreDef, r); })
    .map(function (r) { return { id: r.id, code: r.code, name: r.name, district: r.district, active: isTrue_(r.active) }; });
  const projDef = ENTITIES.projects;
  const projects = readAll_('Projects')
    .filter(function (r) { return !isTrue_(r.is_deleted) && inScope_(user, projDef, r); })
    .map(function (r) { return { id: r.id, code: r.code, name: r.name, status: r.status }; });
  return {
    version: VERSION,
    me: publicUser_(user),
    permissions: permissionsFor_(user),
    roles: ROLES,
    modules: MODULES,
    lists: lists,
    settings: getSettingsMap_(),
    centres: centres,
    projects: projects,
    driveRootId: user.role === 'super_admin' ? prop_('DRIVE_ROOT_ID') : ''
  };
}

const EDITABLE_SETTINGS = ['org_name', 'org_tagline', 'org_address', 'org_phone', 'org_email', 'org_website',
  'org_pan', 'org_gstin', 'signatory_name', 'signatory_designation', 'attendance_min_pct', 'photos_min_per_day',
  'session_hours'];

function saveSettings_(user, p) {
  require_(user, 'settings', 'edit');
  const current = getSettingsMap_();
  const changes = {};
  Object.keys(p.values || {}).forEach(function (k) {
    if (EDITABLE_SETTINGS.indexOf(k) === -1) return;
    const v = String(p.values[k] === null || p.values[k] === undefined ? '' : p.values[k]).trim();
    if (String(current[k] || '') !== v) { setSetting_(k, v); changes[k] = [current[k] || '', v]; }
  });
  if (Object.keys(changes).length) audit_(user.email, 'update', 'settings', '', 'Organisation settings', changes);
  return getSettingsMap_();
}

function rolesGet_(user) {
  require_(user, 'settings', 'view');
  return { roles: ROLES, modules: MODULES, matrix: roleMatrix_() };
}

/** p.matrix = { role: { module: { view, create, edit, delete, export } } } — Super Admin only. */
function saveMatrix_(user, p) {
  if (user.role !== 'super_admin') throw err_('forbidden', 'Only a Super Admin can change permissions.');
  const incoming = p.matrix || {};
  const rows = readAll_('Roles').filter(function (r) { return !isTrue_(r.is_deleted); });
  const byKey = {};
  rows.forEach(function (r) { byKey[r.role + '|' + r.module] = r; });
  const changes = {};
  const inserts = [];
  const now = nowIso_();
  ROLES.forEach(function (role) {
    if (role.key === 'super_admin' || !incoming[role.key]) return;
    MODULES.forEach(function (mod) {
      const want = incoming[role.key][mod.key];
      if (!want) return;
      const vals = {
        can_view: !!want.view, can_create: !!want.create, can_edit: !!want.edit,
        can_delete: !!want.delete, can_export: !!want.export
      };
      if (!vals.can_view) { vals.can_create = vals.can_edit = vals.can_delete = vals.can_export = false; }
      const cur = byKey[role.key + '|' + mod.key];
      if (cur) {
        const d = diff_(cur, vals);
        if (Object.keys(d).length) {
          updateRow_('Roles', cur, Object.assign(vals, { updated_at: now, updated_by: user.email }));
          changes[role.key + '.' + mod.key] = d;
        }
      } else if (vals.can_view) {
        inserts.push(Object.assign({ id: nextId_('ROL'), role: role.key, module: mod.key, created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, is_deleted: false }, vals));
        changes[role.key + '.' + mod.key] = { added: true };
      }
    });
  });
  insertRows_('Roles', inserts);
  if (Object.keys(changes).length) audit_(user.email, 'update', 'roles', '', 'Roles & permissions', changes);
  return { matrix: roleMatrix_() };
}
