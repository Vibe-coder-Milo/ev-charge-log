// Firebase bootstrap: auth (Google) + Firestore with offline persistence.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut as fbSignOut, connectAuthEmulator,
  signInWithEmailAndPassword, sendPasswordResetEmail, updatePassword, linkWithCredential,
  EmailAuthProvider, reauthenticateWithPopup,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

export const isConfigured = !String(firebaseConfig.apiKey).includes('REPLACE_ME');

export const app = isConfigured ? initializeApp(firebaseConfig) : null;
export const auth = app ? getAuth(app) : null;
// Offline-first: writes made with no signal are queued and synced later.
export const db = app
  ? initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
  : null;

// Local testing against the Firebase emulators: http://localhost:8080/?emulator (localhost only).
if (app && location.hostname === 'localhost' && new URLSearchParams(location.search).has('emulator')) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8085);
}

if (auth) getRedirectResult(auth).catch(() => {});

export async function signIn() {
  const provider = new GoogleAuthProvider();
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    // Popups can be blocked (e.g. some installed-PWA contexts) — fall back to redirect.
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) {
      await signInWithRedirect(auth, provider);
    } else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
      throw e;
    }
  }
}

export const signOut = () => fbSignOut(auth);
export const onUser = (cb) => onAuthStateChanged(auth, cb);

// Email + password (linked to the same account as Google, so the uid and data path stay the same).
export const signInWithEmail = (email, password) => signInWithEmailAndPassword(auth, email, password);
export const resetPassword = (email) => sendPasswordResetEmail(auth, email);
export const hasPassword = () => !!auth?.currentUser?.providerData?.some((p) => p.providerId === 'password');

export async function setPassword(password) {
  const attempt = () => {
    const u = auth.currentUser;
    return hasPassword() ? updatePassword(u, password) : linkWithCredential(u, EmailAuthProvider.credential(u.email, password));
  };
  try {
    await attempt();
  } catch (e) {
    if (e.code !== 'auth/requires-recent-login') throw e;
    await reauthenticateWithPopup(auth.currentUser, new GoogleAuthProvider());
    await attempt();
  }
}
