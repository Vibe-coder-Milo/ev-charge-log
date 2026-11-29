import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flagOf, validate, monthlySeries, summary, toCSV, shiftMonth, needsKwh, rate } from '../js/model.js';

const history = JSON.parse(readFileSync(new URL('../data/history.json', import.meta.url)));
const NOW = new Date('2026-11-29T10:00:00');

test('history totals match the Google Sheet', () => {
  assert.equal(history.length, 79);
  assert.equal(history.reduce((a, s) => a + s.kwh, 0).toFixed(3), '2606.681');
  assert.equal(history.reduce((a, s) => a + s.cost, 0).toFixed(2), '1198.75');
  for (const r of history) assert.ok(validate(r).ok, r.date);
});

test('flags only the 0.057 kWh row in history', () => {
  const flagged = history.filter(flagOf);
  assert.deepEqual(flagged.map((s) => s.date), ['2026-09-25']);
  assert.match(flagOf(flagged[0]), /kWh/);
});

test('validate rejects junk and trims text', () => {
  assert.equal(validate({ date: '2026-11-01', kwh: 0, cost: 1 }).ok, false);
  assert.equal(validate({ date: '', kwh: 10, cost: 1 }).ok, false);
  assert.equal(validate({ date: '2026-11-01', kwh: 10, cost: -1 }).ok, false);
  const v = validate({ date: '2026-11-01', kwh: '12.3456', cost: '5.678', charger: '  Home ', note: '' });
  assert.deepEqual(v.value, { date: '2026-11-01', kwh: 12.346, cost: 5.68, charger: 'Home', note: null });
});

test('monthly series is chronological and zero-filled to the current month', () => {
  const s = monthlySeries(history, NOW);
  assert.equal(s[0].key, '2025-03');
  assert.equal(s.at(-1).key, '2026-11');
  assert.equal(s.length, 21);
  assert.equal(s.find((m) => m.key === '2026-10').n, 0);
  assert.equal(s.find((m) => m.key === '2025-12').cost.toFixed(2), '99.54');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});

test('summary handles an empty current month', () => {
  const x = summary(history, NOW);
  assert.equal(x.current.n, 0);
  assert.equal(x.latest.key, '2026-09');
  assert.equal(x.latestPrev.key, '2026-08');
  assert.equal(x.total.avgRate.toFixed(3), '0.460');
  assert.deepEqual(summary([], NOW).latest, null);
});

test('CSV escapes quotes and includes header', () => {
  const csv = toCSV([{ date: '2026-01-01', kwh: 10, cost: 5, charger: 'Home', note: 'said "hi"' }]);
  assert.match(csv, /^date,kwh,cost_sgd/);
  assert.match(csv, /"said ""hi"""/);
});

test('receipt-only sessions (kwh null) count in cost but not kWh or avg rate', () => {
  const r = { date: '2026-11-28', kwh: null, cost: 19.32, charger: 'ENEREADY', source: 'gmail' };
  assert.equal(needsKwh(r), true);
  assert.equal(rate(r), null);
  assert.equal(flagOf(r), null);
  const x = summary([...history, r], NOW);
  assert.equal(x.total.cost.toFixed(2), '1218.07');
  assert.equal(x.total.kwh.toFixed(3), '2606.681');
  assert.equal(x.total.avgRate.toFixed(3), '0.460');
  assert.equal(x.needKwh.length, 1);
  assert.equal(x.current.cost, 19.32);
  assert.match(toCSV([r]), /kWh needed/);
});
