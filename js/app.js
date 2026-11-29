// App shell: picks the data backend, gates on sign-in, owns state, re-renders views.
// UI modules contract (each owns its own DOM subtree + its own CSS file):
//   dashboard.js  renderDashboard(el, state)                      -> hero, tiles, monthly chart
//   sessions.js   renderSessions(el, state, { onOpen(session) })  -> recent sessions list
//   sheet.js      openSheet({ session|null, state, store })       -> add / edit / delete bottom sheet
//   menu.js       openMenu({ state, store, signOut })             -> overflow menu (Export CSV, chargers, sign out)
// `state` = { sessions, settings: { chargers, lastCharger }, sync: { pendingWrites, fromCache }, demo: bool, user }
import { renderDashboard } from './ui/dashboard.js';
import { renderSessions } from './ui/sessions.js';
import { openSheet } from './ui/sheet.js';
import { openMenu } from './ui/menu.js';
import { toast } from './ui/toast.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

const state = { sessions: [], settings: { chargers: [], lastCharger: null }, sync: {}, demo: false, user: null };
let store;
let signOutFn = () => {};

function render() {
  renderDashboard($('dashboard'), state);
  renderSessions($('sessions'), state, { onOpen: (session) => openSheet({ session, state, store }) });
  const s = state.sync;
  $('sync').textContent = state.demo ? 'Demo · not saved' : s.pendingWrites ? 'Saving… (offline ok)' : '';
}

let started = false;
function startData() {
  if (started) { $('app').hidden = false; $('signin').hidden = true; return; } // onAuthStateChanged can fire again (token refresh)
  started = true;
  store.watchSessions((sessions, meta) => { state.sessions = sessions; state.sync = meta; render(); });
  store.watchSettings((settings) => { state.settings = settings; render(); });
  $('app').hidden = false;
  $('signin').hidden = true;
}

async function boot() {
  $('fab').addEventListener('click', () => openSheet({ session: null, state, store }));
  $('menu-btn').addEventListener('click', () => openMenu({ state, store, signOut: () => signOutFn() }));

  const fb = await import('./firebase.js').catch(() => ({ isConfigured: false }));
  if (params.has('demo') || !fb.isConfigured) {
    state.demo = true;
    store = await import('./store-demo.js');
    await store.loadDemoData();
    if (!fb.isConfigured && !params.has('demo')) toast('Firebase not configured yet — showing demo data');
    startData();
    return;
  }

  store = await import('./store.js');
  store.setErrorHandler((e) => toast(e.code === 'permission-denied' ? 'Permission denied — check Firestore rules are published' : 'Sync error: ' + (e.message || e)));
  signOutFn = async () => { await fb.signOut(); location.reload(); };
  $('signin-btn').addEventListener('click', () => fb.signIn().catch((e) => toast('Sign-in failed: ' + e.message)));
  const emailErr = (e) => {
    const c = e && e.code;
    if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(c)) return "Wrong email or password — or you haven't set a password yet (⋯ menu → Password for other devices)";
    if (c === 'auth/operation-not-allowed') return "Email sign-in isn't turned on in Firebase yet";
    if (c === 'auth/too-many-requests') return 'Too many attempts, try again later';
    if (c === 'auth/invalid-email') return 'Enter a valid email address';
    return 'Sign-in failed: ' + ((e && e.message) || e);
  };
  $('email-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('email-btn');
    const email = $('email-input').value.trim(), pass = $('email-pass').value;
    if (!email || !pass) { toast('Enter your email and password'); return; }
    btn.disabled = true;
    try { await fb.signInWithEmail(email, pass); } catch (e) { toast(emailErr(e), 4500); } finally { btn.disabled = false; }
  });
  $('forgot-btn').addEventListener('click', async () => {
    const email = $('email-input').value.trim();
    if (!email) { toast('Type your email first'); return; }
    try { await fb.resetPassword(email); toast('Reset email sent'); } catch (e) { toast(emailErr(e), 4500); }
  });
  fb.onUser((user) => {
    if (!user) { $('signin').hidden = false; $('app').hidden = true; return; }
    state.user = { uid: user.uid, name: user.displayName, email: user.email };
    store.setUser(user.uid);
    startData();
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();
