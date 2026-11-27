/**
 * CohortEngine — sign-in and permissions.
 * Staff sign in with their own Google account on the web page (Google Identity Services).
 * The page sends us the Google ID token; we verify it with Google, check the Users tab,
 * and hand back a session token (valid 6 hours, stored in the script cache).
 */

const SESSION_SECONDS = 6 * 60 * 60;

function verifyGoogleToken_(idToken) {
  if (!idToken) throw err_('auth', 'Missing Google sign-in token.');
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw err_('auth', 'Google sign-in could not be verified. Please try again.');
  const p = JSON.parse(res.getContentText());
  if (p.aud !== prop_('GOOGLE_CLIENT_ID', true)) throw err_('auth', 'Sign-in token is not for CohortEngine.');
  if (!(p.email_verified === true || p.email_verified === 'true')) throw err_('auth', 'Google email is not verified.');
  if (Number(p.exp) * 1000 < Date.now()) throw err_('auth', 'Sign-in expired. Please sign in again.');
  return { email: String(p.email).toLowerCase(), name: p.name || '', picture: p.picture || '' };
}

function findUserByEmail_(email) {
  email = String(email || '').toLowerCase();
  const rows = readAll_('Users');
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].email).toLowerCase() === email && !isTrue_(rows[i].is_deleted)) return rows[i];
  }
  return null;
}

function login_(idToken) {
  const g = verifyGoogleToken_(idToken);
  const user = findUserByEmail_(g.email);
  if (!user) throw err_('auth', g.email + ' is not registered in CohortEngine. Ask an administrator to add you.');
  if (!isTrue_(user.active)) throw err_('auth', 'Your CohortEngine account is deactivated. Contact an administrator.');
  const token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  CacheService.getScriptCache().put('s:' + token, JSON.stringify({ email: g.email, picture: g.picture }), SESSION_SECONDS);
  withLock_(function () {
    updateRow_('Users', user, { last_login: nowIso_() });
    audit_(g.email, 'login', 'users', user.id, 'Signed in');
  });
  return { token: token, expiresIn: SESSION_SECONDS };
}

/** Returns the signed-in user for a session token, re-checking that the account is still active. */
function sessionUser_(token) {
  if (!token) throw err_('session', 'Please sign in.');
  const raw = CacheService.getScriptCache().get('s:' + token);
  if (!raw) throw err_('session', 'Your session has expired. Please sign in again.');
  const s = JSON.parse(raw);
  const user = findUserByEmail_(s.email);
  if (!user || !isTrue_(user.active)) {
    CacheService.getScriptCache().remove('s:' + token);
    throw err_('session', 'Your account is no longer active.');
  }
  user._picture = s.picture;
  return user;
}

function logout_(token) {
  if (token) CacheService.getScriptCache().remove('s:' + token);
  return true;
}

/* ---------- Permissions ---------- */

function roleMatrix_() {
  const m = {};
  readAll_('Roles').forEach(function (r) {
    if (isTrue_(r.is_deleted)) return;
    m[r.role] = m[r.role] || {};
    m[r.role][r.module] = {
      view: isTrue_(r.can_view), create: isTrue_(r.can_create), edit: isTrue_(r.can_edit),
      delete: isTrue_(r.can_delete), export: isTrue_(r.can_export)
    };
  });
  return m;
}

function permissionsFor_(user) {
  const out = {};
  const all = user.role === 'super_admin';
  const m = all ? {} : (roleMatrix_()[user.role] || {});
  MODULES.forEach(function (mod) {
    const p = m[mod.key] || {};
    out[mod.key] = {
      view: all || !!p.view, create: all || !!p.create, edit: all || !!p.edit,
      delete: all || !!p.delete, export: all || !!p.export
    };
  });
  return out;
}

function can_(user, module, op) {
  if (user.role === 'super_admin') return true;
  const p = permissionsFor_(user)[module];
  return !!(p && p[op]);
}

function require_(user, module, op) {
  if (!can_(user, module, op)) throw err_('forbidden', 'You do not have permission to ' + op + ' ' + module + '.');
}

function publicUser_(u) {
  return {
    id: u.id, name: u.name, email: u.email, phone: u.phone, designation: u.designation, role: u.role,
    centre_ids: u.centre_ids, project_ids: u.project_ids, can_download_reports: isTrue_(u.can_download_reports),
    picture: u._picture || ''
  };
}
