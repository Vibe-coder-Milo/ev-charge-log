/**
 * EV Charge Log — Gmail receipt auto-import (Google Apps Script).
 *
 * Every hour: finds charging receipts in your Gmail (ENEREADY, Union Energy), compares each
 * one with the sessions already in your EV Charge Log, and adds only the ones that are
 * missing. Processed emails get the Gmail label `ev-logged` so they're never looked at twice.
 *   • Union Energy receipts include kWh → added complete (site name goes in the note).
 *   • ENEREADY (Stripe) receipts have no kWh → added with "kWh needed"; fill it in from the app.
 *
 * Setup (once): set CONFIG.USER_ID, run previewImport (writes nothing), then run setup.
 * See README → "Gmail auto-import".
 */
const CONFIG = {
  FIREBASE_PROJECT_ID: 'ev-charge-log-2b85b',
  USER_ID: 'PASTE_YOUR_USER_ID_FROM_THE_APP_MENU', // App → ⋯ → Gmail auto-import → Copy
  LABEL: 'ev-logged',
};

const PROVIDERS = [
  {
    name: 'ENEREADY',
    // "Your ENEREADY PTE. LTD. receipt [#1949-9180]" from receipts+acct_…@stripe.com
    query: 'from:stripe.com subject:(ENEREADY receipt)',
    parse: parseEneready,
  },
  {
    name: 'Union Energy',
    // "EV Charging Receipt" from evc-noreply@unionenergy.com.sg
    query: 'from:evc-noreply@unionenergy.com.sg',
    parse: parseUnionEnergy,
    html: true, // HTML-only email: read the table, not Gmail's flattened plain text
  },
];

/** Dry run: lists what would be added / skipped. Writes nothing, labels nothing. */
function previewImport() {
  run_(true);
}

/** Runs hourly via the trigger (safe to run by hand any time). */
function checkReceipts() {
  run_(false);
}

/** Run once after previewImport looks right: imports now and schedules hourly checks. */
function setup() {
  checkConfig_();
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'checkReceipts')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkReceipts').timeBased().everyHours(1).create();
  run_(false);
  Logger.log('Hourly check scheduled.');
}

function run_(dryRun) {
  checkConfig_();
  const existing = listSessions_();
  Logger.log('%s session(s) already in the app.', existing.length);
  const label = dryRun ? null : getLabel_();
  let added = 0, skipped = 0, unreadable = 0;
  PROVIDERS.forEach((p) => {
    const threads = GmailApp.search(`${p.query} -label:${CONFIG.LABEL}`, 0, 100);
    threads.forEach((thread) => {
      let allOk = true;
      thread.getMessages().forEach((msg) => {
        const body = p.html ? htmlToText(msg.getBody()) : msg.getPlainBody();
        const r = p.parse(body, msg.getSubject(), msg.getDate());
        if (!r) {
          unreadable++; allOk = false;
          Logger.log('? Could not read: %s (%s)', msg.getSubject(), msg.getDate());
          return;
        }
        const docId = 'gmail-' + msg.getId();
        const desc = `${p.name} ${r.date} $${r.cost.toFixed(2)}${r.kwh != null ? ' ' + r.kwh + ' kWh' : ' (kWh needed)'}`;
        const dup = findDuplicate(r, existing, docId);
        if (dup) {
          skipped++;
          Logger.log('= Already in app, skip: %s  (matches %s $%s)', desc, dup.date, dup.cost);
          return;
        }
        Logger.log('%s %s', dryRun ? '+ Would add:' : '+ Added:', desc);
        if (!dryRun) {
          writeSession_(docId, msg.getId(), r, p.name);
          existing.push({ id: docId, date: r.date, cost: r.cost, kwh: r.kwh });
        }
        added++;
      });
      if (!dryRun && allOk) thread.addLabel(label);
    });
  });
  Logger.log('%s: %s %s, %s already in app, %s unreadable.',
    dryRun ? 'PREVIEW' : 'DONE', added, dryRun ? 'would be added' : 'added', skipped, unreadable);
}

// ---------- Pure functions (unit-tested in tests/gmail-import.test.mjs) ----------

function sgDate_(d) { return new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 10); } // UTC+8
/** HTML email → text with table cells as "a | b" and rows/breaks as new lines. */
function htmlToText(html) {
  return String(html || '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<(br|\/tr|\/p|\/div)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#36;/g, '$')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n');
}

function money_(str) { return Math.round(parseFloat(String(str).replace(/,/g, '')) * 100) / 100; }

/** ENEREADY Stripe receipt → { date, cost, kwh: null, note: null } | null */
function parseEneready(body, subject, emailDate) {
  const text = `${subject || ''}\n${body || ''}`;
  if (!/ENEREADY/i.test(text) || /refund/i.test(subject || '')) return null;
  const m = /Amount paid\s*:?\s*S\$\s*([\d,]+(?:\.\d{1,2})?)/i.exec(text);
  if (!m) return null;
  const cost = money_(m[1]);
  if (!(cost > 0 && cost < 500)) return null;
  return { date: sgDate_(emailDate), cost: cost, kwh: null, note: null };
}

/** Union Energy receipt → { date, cost, kwh, note: site name } | null */
function parseUnionEnergy(body, subject, emailDate) {
  const text = body || '';
  const amt = /Final Payment Amount[^|\n]*[|\s]*S\$\s*([\d,]+(?:\.\d{1,2})?)/i.exec(text);
  if (!amt) return null;
  const cost = money_(amt[1]);
  if (!(cost >= 0 && cost < 500)) return null;
  let kwh = 0, any = false, k;
  const re = /([\d.]+)\s*kWh Delivered/gi;
  while ((k = re.exec(text))) { kwh += parseFloat(k[1]); any = true; } // sum every fee period
  const start = /Charging Start Time[\s|]*(\d{2})\/(\d{2})\/(\d{4})/i.exec(text);
  const site = /Site Name\s*\|\s*([^|\n]+?)\s*(?:\||\n|$)/i.exec(text);
  return {
    date: start ? `${start[3]}-${start[2]}-${start[1]}` : sgDate_(emailDate),
    cost: cost,
    kwh: any && kwh > 0 && kwh < 200 ? Math.round(kwh * 1000) / 1000 : null,
    note: site ? site[1].trim().slice(0, 300) : null,
  };
}

/** A session already in the app is the same charge if: same doc id, OR same cost (to the cent),
 *  date within ±1 day, and (when both have kWh) kWh within 0.1. Returns the match or null. */
function findDuplicate(r, sessions, docId) {
  const day = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;
  for (const s of sessions) {
    if (s.id === docId) return s;
    if (!s.date || Math.abs(s.cost - r.cost) > 0.005) continue;
    if (Math.abs(day(s.date) - day(r.date)) > 1) continue;
    if (r.kwh != null && s.kwh != null && Math.abs(s.kwh - r.kwh) > 0.1) continue;
    return s;
  }
  return null;
}

// ---------- Firestore (REST API, authorised as you — you own the Firebase project) ----------

function sessionsPath_() {
  return `projects/${CONFIG.FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${CONFIG.USER_ID}/sessions`;
}

function listSessions_() {
  const out = [];
  let token = '';
  do {
    const q = `?pageSize=300${token ? '&pageToken=' + encodeURIComponent(token) : ''}`;
    const json = JSON.parse(firestoreRequest_('get', sessionsPath_() + q).getContentText() || '{}');
    (json.documents || []).forEach((d) => {
      const f = d.fields || {};
      const num = (v) => (v ? Number(v.doubleValue !== undefined ? v.doubleValue : v.integerValue) : NaN);
      out.push({
        id: d.name.split('/').pop(),
        date: f.date ? f.date.stringValue : null,
        cost: num(f.cost),
        kwh: f.kwh && f.kwh.nullValue === undefined ? num(f.kwh) : null,
      });
    });
    token = json.nextPageToken || '';
  } while (token);
  return out;
}

function writeSession_(docId, messageId, r, charger) {
  const now = new Date().toISOString();
  const body = {
    fields: {
      date: { stringValue: r.date },
      kwh: r.kwh == null ? { nullValue: null } : { doubleValue: r.kwh },
      cost: { doubleValue: r.cost },
      charger: { stringValue: charger },
      note: r.note ? { stringValue: r.note } : { nullValue: null },
      source: { stringValue: 'gmail' },
      receiptId: { stringValue: messageId },
      createdAt: { timestampValue: now },
      updatedAt: { timestampValue: now },
    },
  };
  const res = firestoreRequest_('post', `${sessionsPath_()}?documentId=${encodeURIComponent(docId)}`, body, true);
  if (res.getResponseCode() === 409) return false; // ALREADY_EXISTS — added on an earlier run
  if (res.getResponseCode() >= 300) throw new Error('Firestore write failed: ' + res.getContentText());
  return true;
}

function firestoreRequest_(method, path, payload, muteErrors) {
  const res = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/' + path, {
    method: method,
    contentType: 'application/json',
    payload: payload ? JSON.stringify(payload) : undefined,
    headers: {
      Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
      // Use your Firebase project for API access/quota, not Apps Script's hidden default project.
      'x-goog-user-project': CONFIG.FIREBASE_PROJECT_ID,
    },
    muteHttpExceptions: true,
  });
  if (!muteErrors && res.getResponseCode() >= 300) {
    throw new Error(`Firestore ${method.toUpperCase()} failed (${res.getResponseCode()}): ${res.getContentText()}`);
  }
  return res;
}

function getLabel_() {
  return GmailApp.getUserLabelByName(CONFIG.LABEL) || GmailApp.createLabel(CONFIG.LABEL);
}

function checkConfig_() {
  if (!/^[A-Za-z0-9]{20,40}$/.test(CONFIG.USER_ID)) {
    throw new Error('Set CONFIG.USER_ID first — copy it from the app: ⋯ menu → Gmail auto-import.');
  }
}

if (typeof module !== 'undefined') module.exports = { parseEneready, parseUnionEnergy, findDuplicate, htmlToText };
