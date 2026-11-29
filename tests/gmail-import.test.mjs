// Tests the pure parsers in gmail-import/Code.gs using real receipt layouts (personal details removed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { module: { exports: {} } };
vm.runInNewContext(readFileSync(new URL('../gmail-import/Code.gs', import.meta.url), 'utf8'), ctx);
const { parseEneready, parseUnionEnergy, findDuplicate } = ctx.module.exports;
const history = JSON.parse(readFileSync(new URL('../data/history.json', import.meta.url)));

const ENEREADY_BODY = `Receipt from ENEREADY PTE. LTD. Receipt #1949-9180
Amount paid
S$19.32

Date paid
November 4, 2026 at 5:27:09 PM GMT+8

Payment method
- 0000

Summary

- - Payment to ENEREADY PTE. LTD. : S$19.32

- Amount paid : S$19.32`;

const UNION_BODY = `| |
| Electric Vehicle Charging Summary |
| Receipt To: someone@example.com |
| RECEIPT DETAILS |
| Transaction ID | 54965 |
| Receipt No. | UPS2026091200025 |
| Charging Start Time | 12/09/2026 13:17:23 GMT+8.00 |
| Site Name | Lock + Store Chai Chee |
| Charger Type | DC |
| CHARGING FEES BREAKDOWN | S$23.77 (Includes 9% GST) |
| Charging Fee Period 1 | 12/09/2026 13:17 To 12/09/2026 14:19 |
| | 52.825kWh Delivered |
| | S$0.50/kWh, With Discount 10.00% |
| | S$23.77 |
| VOUCHERS | (S$1.50) |
| Charging Fee Subtotal | S$23.77 |
| Idle Fee Subtotal | S$0.00 |
| Voucher Fee Subtotal | (S$1.50) |
| Final Payment Amount (After Applicable Discount) | S$22.27 |`;

test('ENEREADY: amount + Singapore date of the email, no kWh', () => {
  const r = parseEneready(ENEREADY_BODY, 'Your ENEREADY PTE. LTD. receipt [#1949-9180]', new Date('2026-11-04T09:28:28Z'));
  assert.deepEqual({ ...r }, { date: '2026-11-04', cost: 19.32, kwh: null, note: null });
  // 11pm UTC = 7am next day in Singapore
  assert.equal(parseEneready(ENEREADY_BODY, 'receipt', new Date('2026-11-04T23:30:00Z')).date, '2026-11-05');
  assert.equal(parseEneready('Amount paid S$5.00', 'Your refund from ENEREADY', new Date()), null);
  assert.equal(parseEneready('Receipt from OTHER CO. Amount paid S$5.00', 'receipt', new Date()), null);
});

test('Union Energy: final paid amount (after voucher), kWh, charging date, site', () => {
  const r = parseUnionEnergy(UNION_BODY, 'EV Charging Receipt', new Date('2026-09-12T06:31:00Z'));
  assert.deepEqual({ ...r }, { date: '2026-09-12', cost: 22.27, kwh: 52.825, note: 'Lock + Store Chai Chee' });
  const two = UNION_BODY.replace('| | 52.825kWh Delivered |', '| | 50kWh Delivered |\n| | 2.5kWh Delivered |');
  assert.equal(parseUnionEnergy(two, '', new Date()).kwh, 52.5);
  assert.equal(parseUnionEnergy('no amounts here', '', new Date()), null);
});

test('duplicates: both Union Energy receipts already in history are skipped', () => {
  const s = history.map((h, i) => ({ id: 'h' + i, ...h }));
  const r1 = parseUnionEnergy(UNION_BODY, '', new Date());
  assert.ok(findDuplicate(r1, s, 'gmail-x'));
  const r2 = { date: '2026-09-25', cost: 8.64, kwh: 22.546 };
  assert.ok(findDuplicate(r2, s, 'gmail-y'));
});

test('duplicates: new or different charges are NOT skipped', () => {
  const s = history.map((h, i) => ({ id: 'h' + i, ...h }));
  assert.equal(findDuplicate({ date: '2026-11-04', cost: 19.32, kwh: null }, s, 'gmail-z'), null);
  // same cost & date but very different kWh → different charge
  assert.equal(findDuplicate({ date: '2026-09-12', cost: 22.27, kwh: 10 }, s, 'gmail-z'), null);
  // ±1 day tolerance, but not 2 days
  assert.ok(findDuplicate({ date: '2026-09-13', cost: 22.27, kwh: null }, s, 'gmail-z'));
  assert.equal(findDuplicate({ date: '2026-09-14', cost: 22.27, kwh: null }, s, 'gmail-z'), null);
  // same document id = already imported
  assert.ok(findDuplicate({ date: '2030-01-01', cost: 1, kwh: null }, [{ id: 'gmail-z', date: '2026-01-01', cost: 9 }], 'gmail-z'));
});
