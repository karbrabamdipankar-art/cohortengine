// API client. Talks to the Apps Script web app, or to the in-browser demo backend
// when config.js has no API_URL.

const cfg = window.COHORT_CONFIG || {};
export const DEMO = !cfg.API_URL;

let token = sessionStorage.getItem('ce_token');
let mock = null;

export function setToken(t) {
  token = t || null;
  if (t) sessionStorage.setItem('ce_token', t);
  else sessionStorage.removeItem('ce_token');
}
export const hasToken = () => !!token;

export async function call(action, payload = {}) {
  const req = { action, payload, token };
  let res;
  try {
    if (DEMO) {
      mock = mock || (await import('./mock.js'));
      res = await mock.handle(JSON.parse(JSON.stringify(req)));
    } else {
      // text/plain body = "simple" request, so no CORS preflight against Apps Script.
      const r = await fetch(cfg.API_URL, { method: 'POST', body: JSON.stringify(req), redirect: 'follow' });
      res = await r.json();
    }
  } catch (e) {
    const err = new Error('Could not reach the CohortEngine server. Check your internet connection and try again.');
    err.code = 'network';
    throw err;
  }
  if (!res.ok) {
    const err = new Error(res.error?.message || 'Something went wrong.');
    err.code = res.error?.code || 'error';
    if (err.code === 'session') {
      setToken(null);
      window.dispatchEvent(new CustomEvent('ce:session-expired', { detail: err.message }));
    }
    throw err;
  }
  return res.data;
}

export const api = {
  login: (payload) => call('auth.login', payload),
  logout: () => call('auth.logout'),
  meta: () => call('meta.get'),
  list: (entity, extra = {}) => call('entity.list', { entity, ...extra }),
  get: (entity, id) => call('entity.get', { entity, id }),
  save: (entity, record) => call('entity.save', { entity, record }),
  setActive: (entity, id, active) => call('entity.setActive', { entity, id, active }),
  remove: (entity, id) => call('entity.delete', { entity, id }),
  saveSettings: (values) => call('settings.save', { values }),
  rolesGet: () => call('roles.get'),
  saveMatrix: (matrix) => call('roles.saveMatrix', { matrix })
};
