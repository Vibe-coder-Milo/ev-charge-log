// Data layer. The ONLY module that talks to Firestore for sessions/settings.
// Layout: users/{uid}                -> { chargers: string[], lastCharger: string|null }
//         users/{uid}/sessions/{id}  -> { date, kwh, cost, charger, note, createdAt, updatedAt }
import {
  collection, doc, onSnapshot, addDoc, setDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';
import { db } from './firebase.js';
import { validate, DEFAULT_CHARGERS } from './model.js';

let uid = null;
const sessionsCol = () => collection(db, 'users', uid, 'sessions');
const userDoc = () => doc(db, 'users', uid);

export function setUser(id) { uid = id; }

/** Live subscription. cb(sessions[], { fromCache, pendingWrites }). Returns unsubscribe. */
export function watchSessions(cb) {
  return onSnapshot(sessionsCol(), { includeMetadataChanges: true }, (snap) => {
    const list = snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id, date: x.date, kwh: x.kwh, cost: x.cost, charger: x.charger ?? null, note: x.note ?? null,
        source: x.source ?? 'manual',
        createdAt: x.createdAt?.toMillis?.() ?? Date.now(),
      };
    });
    cb(list, { fromCache: snap.metadata.fromCache, pendingWrites: snap.metadata.hasPendingWrites });
  });
}

/** cb({ chargers, lastCharger }) */
export function watchSettings(cb) {
  return onSnapshot(userDoc(), (snap) => {
    const x = snap.exists() ? snap.data() : {};
    cb({ chargers: x.chargers?.length ? x.chargers : DEFAULT_CHARGERS, lastCharger: x.lastCharger ?? null });
  });
}

// Writes resolve when the server acks; while offline they stay pending, so callers
// must NOT await them for UI updates — the snapshot listener updates the UI immediately.
export function addSession(input) {
  const v = validate(input);
  if (!v.ok) return { ok: false, error: v.error };
  addDoc(sessionsCol(), { ...v.value, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }).catch(report);
  if (v.value.charger) setDoc(userDoc(), { lastCharger: v.value.charger }, { merge: true }).catch(report);
  return { ok: true };
}

export function updateSession(id, input) {
  const v = validate(input);
  if (!v.ok) return { ok: false, error: v.error };
  updateDoc(doc(sessionsCol(), id), { ...v.value, updatedAt: serverTimestamp() }).catch(report);
  return { ok: true };
}

export function deleteSession(id) {
  deleteDoc(doc(sessionsCol(), id)).catch(report);
  return { ok: true };
}

export function saveChargers(chargers) {
  const clean = [...new Set(chargers.map((c) => c.trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
  setDoc(userDoc(), { chargers: clean }, { merge: true }).catch(report);
}

/** Idempotent bulk import: deterministic ids (`import-<date>-<n>`) so re-running overwrites, never duplicates. */
export async function importHistory(rows) {
  const seen = {};
  const docs = rows.map((r) => {
    const n = (seen[r.date] = (seen[r.date] || 0) + 1);
    const v = validate(r);
    if (!v.ok) throw new Error(`Bad row ${r.date}: ${v.error}`);
    return [`import-${r.date}-${n}`, v.value];
  });
  for (let i = 0; i < docs.length; i += 400) {
    const batch = writeBatch(db);
    for (const [id, val] of docs.slice(i, i + 400)) {
      batch.set(doc(sessionsCol(), id), { ...val, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    await batch.commit();
  }
  return docs.length;
}

let onError = (e) => console.error(e);
export const setErrorHandler = (fn) => { onError = fn; };
function report(e) { onError(e); }
