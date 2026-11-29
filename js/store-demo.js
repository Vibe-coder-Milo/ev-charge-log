// In-memory stand-in for store.js (same API). Used by ?demo and when Firebase isn't configured yet.
import { validate, todayISO, DEFAULT_CHARGERS } from './model.js';

let sessions = [];
let settings = { chargers: [...DEFAULT_CHARGERS], lastCharger: null };
const sessionSubs = new Set();
const settingsSubs = new Set();
const emit = () => {
  sessionSubs.forEach((cb) => cb([...sessions], { fromCache: false, pendingWrites: false }));
  settingsSubs.forEach((cb) => cb({ ...settings }));
};
let seq = 0;

export async function loadDemoData() {
  const rows = await fetch('data/history.json').then((r) => r.json());
  sessions = rows.map((r, i) => ({ id: `demo-${i}`, charger: null, note: null, createdAt: i, ...r }));
  sessions.push({ id: 'demo-gmail-1', date: todayISO(), kwh: null, cost: 19.32, charger: 'ENEREADY', note: null, source: 'gmail', createdAt: rows.length });
  emit();
}

export function setUser() {}
export function watchSessions(cb) { sessionSubs.add(cb); cb([...sessions], { fromCache: false, pendingWrites: false }); return () => sessionSubs.delete(cb); }
export function watchSettings(cb) { settingsSubs.add(cb); cb({ ...settings }); return () => settingsSubs.delete(cb); }

export function addSession(input) {
  const v = validate(input);
  if (!v.ok) return { ok: false, error: v.error };
  sessions.push({ id: `new-${++seq}`, createdAt: Date.now(), ...v.value });
  if (v.value.charger) settings.lastCharger = v.value.charger;
  emit();
  return { ok: true };
}
export function updateSession(id, input) {
  const v = validate(input);
  if (!v.ok) return { ok: false, error: v.error };
  sessions = sessions.map((s) => (s.id === id ? { ...s, ...v.value } : s));
  emit();
  return { ok: true };
}
export function deleteSession(id) { sessions = sessions.filter((s) => s.id !== id); emit(); return { ok: true }; }
export function saveChargers(list) { settings.chargers = [...new Set(list.map((c) => c.trim()).filter(Boolean))]; emit(); }
export async function importHistory() { throw new Error('Import is not available in demo mode'); }
export const setErrorHandler = () => {};
