// Recent sessions list, grouped by month. Rebuilt on every data change (cheap; <=1000 rows).
import { rate, flagOf, needsKwh, sortNewestFirst, monthKey } from '../model.js';

const INITIAL = 20;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let expanded = false;

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const money = (v) => `$${v.toFixed(2)}`;

function rowFor(s, onOpen) {
  const b = el('button', 'ss-row');
  b.type = 'button';
  b.dataset.id = s.id;
  const dt = el('div', 'ss-date');
  dt.append(el('b', null, String(+s.date.slice(8, 10))), MONTHS[+s.date.slice(5, 7) - 1] || '');
  const mid = el('div', 'ss-mid');
  const top = el('div', 'ss-top');
  if (needsKwh(s)) top.append(el('span', 'badge ss-need', 'kWh needed'));
  else top.append(el('b', 'num', `${s.kwh} kWh`));
  const r = rate(s);
  if (r !== null) top.append(' ', el('span', 'muted num ss-rate', `$${r.toFixed(3)}`));
  if (s.source === 'gmail') {
    const gm = el('span', 'badge ss-gmail', '✉');
    gm.title = 'Added automatically from a Gmail receipt'; gm.setAttribute('aria-label', 'From Gmail receipt');
    top.append(' ', gm);
  }
  const f = flagOf(s);
  if (f) {
    const bd = el('span', 'badge', '⚠ check');
    bd.title = f; bd.setAttribute('aria-label', `Check: ${f}`);
    top.append(' ', bd);
  }
  const sub = el('div', 'muted ss-sub', (s.charger || '—') + (s.note ? ` · ${s.note.replace(/\s+/g, ' ')}` : ''));
  mid.append(top, sub);
  b.append(dt, mid, el('b', 'num ss-cost', money(s.cost)));
  b.addEventListener('click', () => onOpen?.(s));
  return b;
}

export function renderSessions(root, state, { onOpen } = {}) {
  const frag = document.createDocumentFragment();
  frag.append(el('h2', 'ss-h2', 'RECENT SESSIONS'));
  const all = sortNewestFirst(state.sessions || []);
  if (!all.length) {
    const e = el('div', 'ss-empty muted');
    e.append(el('div', null, 'No sessions yet'), el('div', null, 'Tap + to log your first charge.'));
    frag.append(e);
  } else {
    const shown = expanded ? all : all.slice(0, INITIAL);
    // month totals cover ALL sessions in that month, not just the visible ones
    const totals = {};
    for (const s of all) totals[monthKey(s.date)] = (totals[monthKey(s.date)] || 0) + s.cost;
    let cur = null;
    for (const s of shown) {
      const k = monthKey(s.date);
      if (k !== cur) {
        cur = k;
        frag.append(el('h3', 'ss-month num', `${MONTHS[+k.slice(5, 7) - 1]} ${k.slice(0, 4)} · ${money(totals[k])}`));
      }
      frag.append(rowFor(s, onOpen));
    }
    if (all.length > INITIAL) {
      const more = el('button', 'btn btn-secondary ss-more', expanded ? 'Show recent only' : `Show all (${all.length})`);
      more.type = 'button';
      more.addEventListener('click', () => { expanded = !expanded; renderSessions(root, state, { onOpen }); });
      frag.append(more);
    }
  }
  root.replaceChildren(frag);
}
