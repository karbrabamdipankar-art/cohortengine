/** CohortEngine — generic list / get / save / activate / delete for API entities. */

function entityDef_(name) {
  const def = ENTITIES[name];
  if (!def) throw err_('bad_request', 'Unknown entity "' + name + '".');
  return def;
}

function inScope_(user, def, row) {
  if (!def.scope || user.role === 'super_admin') return true;
  const allowed = splitIds_(user[def.scope.userField]);
  if (!allowed.length) return true; // empty = all
  return allowed.indexOf(String(row[def.scope.field])) !== -1;
}

function listEntity_(user, p) {
  const def = entityDef_(p.entity);
  require_(user, def.module, 'view');
  let rows = readAll_(def.tab).filter(function (r) { return !isTrue_(r.is_deleted) && inScope_(user, def, r); });
  if (p.entity === 'audit') rows = rows.slice().reverse().slice(0, Number(p.limit) || 500);
  return rows.map(clean_);
}

function getEntity_(user, p) {
  const def = entityDef_(p.entity);
  require_(user, def.module, 'view');
  const row = findById_(def.tab, p.id);
  if (!row || isTrue_(row.is_deleted) || !inScope_(user, def, row)) throw err_('not_found', 'Record not found.');
  return clean_(row);
}

function allowedFields_(def) {
  const system = ['id', '_row'].concat(COMMON_COLS);
  return SCHEMA[def.tab].filter(function (c) { return system.indexOf(c) === -1; });
}

function saveEntity_(user, p) {
  const def = entityDef_(p.entity);
  if (def.readOnly) throw err_('forbidden', 'This list is read-only.');
  const input = p.record || {};
  const isNew = !input.id;
  require_(user, def.module, isNew ? 'create' : 'edit');

  // Keep only known fields, normalise.
  const data = {};
  allowedFields_(def).forEach(function (k) {
    if (Object.prototype.hasOwnProperty.call(input, k)) {
      let v = input[k];
      if (typeof v === 'string') v = v.trim();
      if (def.lower && def.lower.indexOf(k) !== -1) v = String(v).toLowerCase();
      if (def.upper && def.upper.indexOf(k) !== -1) v = String(v).toUpperCase();
      data[k] = v;
    }
  });
  // System-managed fields are never set from the browser.
  delete data.last_login;
  delete data.drive_folder_id;
  if (def.hasActive && !isNew) delete data.active; // use entity.setActive instead

  const current = isNew ? null : findById_(def.tab, input.id);
  if (!isNew && (!current || isTrue_(current.is_deleted))) throw err_('not_found', 'Record not found.');
  if (!isNew && !inScope_(user, def, current)) throw err_('forbidden', 'This record is outside your assigned centres/projects.');

  const merged = Object.assign({}, current || {}, data);
  (def.required || []).forEach(function (k) {
    if (merged[k] === undefined || String(merged[k]).trim() === '') throw err_('validation', 'Field "' + k + '" is required.');
  });
  (def.unique || []).forEach(function (k) {
    const val = String(merged[k]).toLowerCase();
    const clash = readAll_(def.tab).some(function (r) {
      return !isTrue_(r.is_deleted) && String(r[k]).toLowerCase() === val && String(r.id) !== String(merged.id || '');
    });
    if (clash) throw err_('validation', 'Another record already uses this ' + k + ': ' + merged[k]);
  });

  if (p.entity === 'users') validateUser_(user, current, merged, isNew);

  const now = nowIso_();
  let saved;
  if (isNew) {
    data.id = nextId_(def.prefix);
    data.created_at = now; data.created_by = user.email;
    data.updated_at = now; data.updated_by = user.email;
    data.is_deleted = false;
    if (def.hasActive && data.active === undefined) data.active = true;
    if (p.entity === 'centres') data.drive_folder_id = ensureCentreFolder_(data.code);
    saved = insertRow_(def.tab, data);
    audit_(user.email, 'create', p.entity, data.id, describe_(p.entity, saved), null);
  } else {
    const changes = diff_(current, data);
    if (!Object.keys(changes).length) return clean_(current);
    data.updated_at = now; data.updated_by = user.email;
    saved = updateRow_(def.tab, current, data);
    audit_(user.email, 'update', p.entity, current.id, describe_(p.entity, saved), changes);
  }
  return clean_(saved);
}

function setActive_(user, p) {
  const def = entityDef_(p.entity);
  if (!def.hasActive) throw err_('bad_request', 'This record type cannot be activated/deactivated.');
  require_(user, def.module, 'edit');
  const current = findById_(def.tab, p.id);
  if (!current || isTrue_(current.is_deleted)) throw err_('not_found', 'Record not found.');
  if (!inScope_(user, def, current)) throw err_('forbidden', 'This record is outside your assigned centres/projects.');
  const active = !!p.active;
  if (p.entity === 'users') {
    if (!active && String(current.email).toLowerCase() === String(user.email).toLowerCase()) {
      throw err_('validation', 'You cannot deactivate your own account.');
    }
    if (!active && current.role === 'super_admin') assertNotLastAdmin_(current.id);
    if (current.role === 'super_admin' && user.role !== 'super_admin') throw err_('forbidden', 'Only a Super Admin can change a Super Admin account.');
  }
  const saved = updateRow_(def.tab, current, { active: active, updated_at: nowIso_(), updated_by: user.email });
  audit_(user.email, active ? 'activate' : 'deactivate', p.entity, current.id, describe_(p.entity, saved), { active: [isTrue_(current.active), active] });
  return clean_(saved);
}

function deleteEntity_(user, p) {
  const def = entityDef_(p.entity);
  if (def.readOnly) throw err_('forbidden', 'This list is read-only.');
  require_(user, def.module, 'delete');
  const current = findById_(def.tab, p.id);
  if (!current || isTrue_(current.is_deleted)) throw err_('not_found', 'Record not found.');
  if (p.entity === 'users') {
    if (String(current.email).toLowerCase() === String(user.email).toLowerCase()) throw err_('validation', 'You cannot delete your own account.');
    if (current.role === 'super_admin') assertNotLastAdmin_(current.id);
  }
  updateRow_(def.tab, current, { is_deleted: true, updated_at: nowIso_(), updated_by: user.email });
  audit_(user.email, 'delete', p.entity, current.id, describe_(p.entity, current), null);
  return true;
}

/* ---------- Users rules ---------- */

function validateUser_(actor, current, merged, isNew) {
  const roleKeys = ROLES.map(function (r) { return r.key; });
  if (roleKeys.indexOf(merged.role) === -1) throw err_('validation', 'Unknown role "' + merged.role + '".');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(merged.email)) throw err_('validation', 'Please enter a valid email address.');
  const touchesAdmin = merged.role === 'super_admin' || (current && current.role === 'super_admin');
  if (touchesAdmin && actor.role !== 'super_admin') throw err_('forbidden', 'Only a Super Admin can create or change Super Admin accounts.');
  if (!isNew && current.role === 'super_admin' && merged.role !== 'super_admin') {
    if (String(current.email).toLowerCase() === String(actor.email).toLowerCase()) throw err_('validation', 'You cannot remove your own Super Admin role.');
    assertNotLastAdmin_(current.id);
  }
}

function assertNotLastAdmin_(exceptId) {
  const others = readAll_('Users').filter(function (u) {
    return u.role === 'super_admin' && isTrue_(u.active) && !isTrue_(u.is_deleted) && String(u.id) !== String(exceptId);
  });
  if (!others.length) throw err_('validation', 'CohortEngine needs at least one active Super Admin.');
}

/* ---------- Helpers ---------- */

function diff_(before, after) {
  const out = {};
  Object.keys(after).forEach(function (k) {
    const a = before[k] === undefined ? '' : String(before[k]);
    const b = after[k] === undefined || after[k] === null ? '' : (typeof after[k] === 'object' ? JSON.stringify(after[k]) : String(after[k]));
    const norm = function (x) { return x === 'TRUE' ? 'true' : x === 'FALSE' ? 'false' : x; };
    if (norm(a) !== norm(b)) out[k] = [a, b];
  });
  return out;
}

function describe_(entity, r) {
  if (entity === 'users') return r.name + ' <' + r.email + '>';
  if (entity === 'centres' || entity === 'projects') return r.code + ' — ' + r.name;
  if (entity === 'lists') return r.list_name + ': ' + r.label;
  return String(r.id);
}

function ensureCentreFolder_(code) {
  try {
    const root = DriveApp.getFolderById(prop_('DRIVE_ROOT_ID', true));
    const centres = getOrCreateFolder_(root, 'Centres');
    return getOrCreateFolder_(centres, String(code).toUpperCase()).getId();
  } catch (e) {
    return '';
  }
}

function getOrCreateFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
