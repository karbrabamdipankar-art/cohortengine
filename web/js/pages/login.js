// Sign-in page: Google Identity Services button, or demo-role picker in demo mode.
import { h, clear, avatar, spinner } from '../ui.js?v=0.15.0';
import { api, setToken, DEMO } from '../api.js?v=0.15.0';

const cfg = window.COHORT_CONFIG || {};

export function showLogin(root, { message, onSignedIn }) {
  clear(root);
  const err = h('div', { class: 'login-err', style: { display: message ? '' : 'none' } }, message || '');
  const body = h('div');
  const card = h('div', { class: 'login-card' },
    h('img', { class: 'login-logo', src: 'assets/logo.png', alt: 'The Beginners — Where we create leaders' }),
    h('div', { class: 'login-title' }, 'CohortEngine'),
    h('div', { class: 'login-org' }, 'Training management platform · The Beginners'),
    err,
    body,
    h('div', { class: 'login-foot' }, 'Access is limited to registered staff. Sign-in activity is logged.')
  );
  root.append(h('div', { class: 'login' }, card));

  const showError = (m) => { err.textContent = m; err.style.display = m ? '' : 'none'; };
  const finish = async (payload) => {
    showError('');
    const busy = h('div', { style: { padding: '12px' } }, spinner(), ' Signing in…');
    clear(body).append(busy);
    try {
      const res = await api.login(payload);
      setToken(res.token);
      await onSignedIn();
    } catch (e) {
      showError(e.message);
      renderButtons();
    }
  };

  function renderButtons() {
    clear(body);
    if (DEMO) {
      body.append(h('div', { class: 'login-msg' }, 'Demo mode with sample data. Pick a role to explore. Everything stays in this browser only and never reaches the real records.'));
      const box = h('div', { class: 'demo-roles' });
      body.append(box);
      import('../mock.js?v=0.15.0').then((m) => {
        for (const u of m.demoUsers()) {
          box.append(h('button', { class: 'demo-role', onclick: () => finish({ demoEmail: u.email }) },
            avatar(u.name, '', 34),
            h('span', { class: 'demo-role-text' }, h('b', null, u.name), h('span', null, u.roleLabel))));
        }
        box.append(h('button', { class: 'btn btn-text btn-sm', style: { marginTop: '4px' }, onclick: () => { m.resetDemo(); location.reload(); } }, 'Reset demo data'));
      });
      return;
    }
    if (!cfg.GOOGLE_CLIENT_ID) {
      showError('GOOGLE_CLIENT_ID is missing in config.js. See docs/SETUP.md.');
      return;
    }
    const slot = h('div', { class: 'gbtn' });
    body.append(h('div', { class: 'login-msg' }, 'Sign in with the Google account registered for you.'), slot);
    waitForGoogle().then((google) => {
      google.accounts.id.initialize({
        client_id: cfg.GOOGLE_CLIENT_ID,
        callback: (resp) => finish({ idToken: resp.credential }),
        auto_select: false,
        cancel_on_tap_outside: true
      });
      google.accounts.id.renderButton(slot, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: 280 });
    }).catch(() => showError('Could not load Google Sign-In. Check your internet connection and reload.'));
  }
  renderButtons();
}

function waitForGoogle(timeout = 10000) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function poll() {
      if (window.google?.accounts?.id) return resolve(window.google);
      if (Date.now() - t0 > timeout) return reject(new Error('timeout'));
      setTimeout(poll, 100);
    })();
  });
}
