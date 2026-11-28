// CohortEngine — startup: sign-in → load meta → shell → router.
import { api, hasToken, setToken } from './api.js?v=0.18.0';
import { state } from './state.js?v=0.18.0';
import { renderShell } from './shell.js?v=0.18.0';
import { startRouter, stopRouter } from './router.js?v=0.18.0';
import { showLogin } from './pages/login.js?v=0.18.0';
import { closePanel } from './ui.js?v=0.18.0';
import * as offline from './offline.js?v=0.18.0';

// App files are kept on the device so the app opens without internet (not on localhost while developing, unless ?sw).
if ('serviceWorker' in navigator && (location.hostname !== 'localhost' || new URLSearchParams(location.search).has('sw'))) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

const root = document.getElementById('app');

async function startApp() {
  state.meta = await api.meta();
  offline.setUser(state.meta.me.email);
  if (!state.meta._offline) offline.cachePut('meta.get', {}, state.meta); // keep under this person's name for offline restarts
  document.title = 'CohortEngine · ' + (state.meta.settings.org_name || 'The Beginners');
  const view = renderShell(root, signOut);
  startRouter(view);
}

/** Pages fire 'ce:refresh-meta' after changing users/settings/centres: reload meta, redraw shell, keep page. */
window.addEventListener('ce:refresh-meta', async () => {
  if (!state.meta) return;
  try {
    state.meta = await api.meta();
    const view = renderShell(root, signOut);
    startRouter(view);
  } catch (_) { /* session errors are handled by the api layer */ }
});

async function signOut() {
  try { await api.logout(); } catch (_) { /* ignore */ }
  setToken(null);
  offline.setUser('');
  offline.clearCache(); // saved copies are personal; queued (unsent) work stays on the device for that person
  try { window.google?.accounts?.id?.disableAutoSelect(); } catch (_) { /* ignore */ }
  history.replaceState(null, '', location.pathname + location.search + '#/dashboard'); // next person starts on the dashboard
  goToLogin();
}

function goToLogin(message) {
  closePanel();
  stopRouter();
  document.body.classList.remove('drawer-open');
  state.meta = null;
  showLogin(root, { message, onSignedIn: startApp });
}

window.addEventListener('ce:session-expired', (e) => goToLogin(e.detail));

(async function boot() {
  if (hasToken()) {
    try { await startApp(); return; } catch (e) { setToken(null); goToLogin(e.code === 'network' ? e.message : undefined); return; }
  }
  goToLogin();
})();
