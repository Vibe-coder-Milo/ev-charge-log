// Pure data helpers — no DOM, no Firebase. Unit-tested in tests/model.test.mjs.
// A Session is { id, date: 'YYYY-MM-DD', kwh: number|null, cost: number, charger: string|null, note: string|null,
//                 source: 'manual'|'gmail'|'import' }
// kwh is null only for sessions auto-added from a receipt that has no kWh ("kWh needed").

export const needsKwh = (s) => s.kwh == null;

export const FLAG_MIN_RATE = 0.2;
export const FLAG_MAX_RATE = 1.2;
export const FLAG_MIN_KWH = 1;

export const rate = (s) => (s.kwh > 0 ? s.cost / s.kwh : null);

/** Returns a human reason string if the session looks suspicious, else null. */
export function flagOf(s) {
  if (needsKwh(s)) return null; // shown as "kWh needed" instead
  const reasons = [];
  if (s.kwh < FLAG_MIN_KWH) reasons.push(`only ${s.kwh} kWh`);
  const r = rate(s);
  if (r !== null && r > FLAG_MAX_RATE) reasons.push(`$${r.toFixed(2)}/kWh is unusually high`);
  if (r !== null && r < FLAG_MIN_RATE) reasons.push(`$${r.toFixed(2)}/kWh is unusually low`);
  return reasons.length ? reasons.join(' · ') : null;
}

/** Validates user input; returns { ok, value, error }. Mirrors firestore.rules limits. */
export function validate({ date, kwh, cost, charger, note }) {
  const k = typeof kwh === 'number' ? kwh : parseFloat(kwh);
  const c = typeof cost === 'number' ? cost : parseFloat(cost);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return { ok: false, error: 'Pick a date' };
  if (!(k > 0 && k < 200)) return { ok: false, error: 'kWh must be between 0 and 200' };
  if (!(c >= 0 && c < 500)) return { ok: false, error: 'Cost must be between $0 and $500' };
  const ch = (charger || '').trim().slice(0, 40) || null;
  const n = (note || '').trim().slice(0, 300) || null;
  return { ok: true, value: { date, kwh: round(k, 3), cost: round(c, 2), charger: ch, note: n } };
}

export const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
export const monthKey = (date) => date.slice(0, 7); // 'YYYY-MM'
export const todayISO = (now = new Date()) =>
  new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const shiftMonth = (key, d) => {
  const [y, m] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + d, 1));
  return t.toISOString().slice(0, 7);
};

/** Continuous monthly series from first session's month to current month (zero-filled). */
export function monthlySeries(sessions, now = new Date()) {
  if (!sessions.length) return [];
  const map = {};
  for (const s of sessions) {
    const k = monthKey(s.date);
    const a = (map[k] ||= { key: k, cost: 0, kwh: 0, n: 0 });
    a.cost += s.cost; a.kwh += s.kwh ?? 0; a.n++;
  }
  const keys = Object.keys(map).sort();
  const end = [keys.at(-1), monthKey(todayISO(now))].sort().at(-1);
  const out = [];
  for (let k = keys[0]; k <= end; k = shiftMonth(k, 1)) out.push(map[k] || { key: k, cost: 0, kwh: 0, n: 0 });
  return out;
}

/** Summary tiles. `current` = this calendar month; `previous` = last calendar month.
 *  If this month is empty, `latest` = most recent month with data and `latestPrev` the one before it. */
export function summary(sessions, now = new Date()) {
  const series = monthlySeries(sessions, now);
  const byKey = Object.fromEntries(series.map((m) => [m.key, m]));
  const cur = monthKey(todayISO(now));
  const empty = (key) => ({ key, cost: 0, kwh: 0, n: 0 });
  const current = byKey[cur] || empty(cur);
  const previous = byKey[shiftMonth(cur, -1)] || empty(shiftMonth(cur, -1));
  const withData = series.filter((m) => m.n > 0);
  const latest = withData.at(-1) || null;
  const latestPrev = withData.at(-2) || null;
  const cost = sessions.reduce((a, s) => a + s.cost, 0);
  const kwh = sessions.reduce((a, s) => a + (s.kwh ?? 0), 0);
  // Avg $/kWh only over sessions whose kWh is known, so receipt-only sessions don't skew it.
  const known = sessions.filter((s) => !needsKwh(s));
  const knownCost = known.reduce((a, s) => a + s.cost, 0);
  const needKwh = sessions.filter(needsKwh);
  return { current, previous, latest, latestPrev, needKwh,
    total: { cost, kwh, n: sessions.length, avgRate: kwh ? knownCost / kwh : 0 } };
}

export const sortNewestFirst = (sessions) =>
  [...sessions].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));

export function toCSV(sessions) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['date', 'kwh', 'cost_sgd', 'sgd_per_kwh', 'charger', 'note', 'flag', 'source'];
  const rows = [...sessions].sort((a, b) => a.date.localeCompare(b.date)).map((s) =>
    [s.date, s.kwh ?? '', s.cost.toFixed(2), rate(s)?.toFixed(3) ?? '', s.charger, s.note, flagOf(s) ?? (needsKwh(s) ? 'kWh needed' : ''), s.source ?? 'manual'].map(q).join(','));
  return [head.join(','), ...rows].join('\n') + '\n';
}

export const DEFAULT_CHARGERS = ['Home', 'SP', 'Shell Recharge', 'Charge+', 'ENEREADY', 'Union Energy'];
