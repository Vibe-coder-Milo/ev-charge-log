// One-time import of the old Google Sheet history (data/history.json) into the signed-in account.
const $ = (id) => document.getElementById(id);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CONFIG_MSG = 'Set up js/firebase-config.js first (see README)';
const money = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

function show(el, text, cls = '') {
  el.textContent = '';
  const p = document.createElement('p');
  p.textContent = text;
  if (cls) p.className = cls;
  el.append(p);
}

function button(label, onClick, primary = true) {
  const b = document.createElement('button');
  b.className = `btn ${primary ? 'btn-primary' : 'btn-secondary'}`;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

function errorText(e) {
  if (e?.code === 'permission-denied') return 'Firestore refused the write (permission denied). Check that firestore.rules is published in the Firebase console (Firestore → Rules → Publish) for the (default) database.';
  return `Something went wrong: ${e?.message || e}`;
}

async function loadHistory() {
  const res = await fetch('data/history.json');
  if (!res.ok) throw new Error(`could not read data/history.json (HTTP ${res.status})`);
  return res.json();
}

function summarise(rows) {
  const first = rows.reduce((a, r) => (r.date < a ? r.date : a), rows[0].date);
  const last = rows.reduce((a, r) => (r.date > a ? r.date : a), rows[0].date);
  const label = (d) => {
    const [y, m] = d.split('-').map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  };
  const cents = rows.reduce((sum, r) => sum + Math.round(r.cost * 100), 0);
  return `${rows.length} sessions from your Google Sheet (${label(first)} – ${label(last)}), total ${money(cents / 100)}`;
}

async function showSignedIn(fb, store, user) {
  store.setUser(user.uid);
  const status = $('status');
  const actions = $('actions');
  actions.textContent = '';
  show(status, 'Loading your history…');

  let rows;
  try {
    rows = await loadHistory();
  } catch (e) {
    show(status, errorText(e), 'error');
    return;
  }
  if (!rows.length) { show(status, 'The history file is empty — nothing to import.'); return; }

  show(status, summarise(rows));
  const importBtn = button('Import', async () => {
    importBtn.disabled = true;
    importBtn.textContent = 'Importing…';
    show(status, 'Importing… (needs an internet connection)');
    try {
      const n = await store.importHistory(rows);
      actions.textContent = '';
      show(status, `Imported ${n} sessions. Safe to run again — it won't create duplicates.`, 'success');
      const back = document.createElement('p');
      const a = document.createElement('a');
      a.href = './';
      a.textContent = 'Back to the app';
      back.append(a);
      actions.append(back);
    } catch (e) {
      importBtn.disabled = false;
      importBtn.textContent = 'Import';
      show(status, errorText(e), 'error');
    }
  });
  actions.append(importBtn);
}

function showSignedOut(fb) {
  const status = $('status');
  const actions = $('actions');
  show(status, 'Sign in to import your history into your account.');
  actions.textContent = '';
  actions.append(button('Sign in with Google', async () => {
    try {
      await fb.signIn();
    } catch (e) {
      show(status, `Sign-in failed: ${e?.message || e}`, 'error');
    }
  }));
}

async function start() {
  const status = $('status');
  let fb;
  try {
    fb = await import('./firebase.js');
  } catch {
    // The Firebase SDK could not load (offline or blocked). Still tell the user if the config is unset.
    const { firebaseConfig } = await import('./firebase-config.js');
    const unset = String(firebaseConfig.apiKey).includes('REPLACE_ME');
    show(status, unset ? CONFIG_MSG : 'Could not load Firebase. Check your internet connection and reload.', 'error');
    return;
  }
  if (!fb.isConfigured) {
    show(status, CONFIG_MSG, 'error');
    return;
  }
  const store = await import('./store.js');
  fb.onUser((user) => (user ? showSignedIn(fb, store, user) : showSignedOut(fb)));
}

start();
