// Add / edit / delete bottom sheet. All user text goes through textContent / .value (never innerHTML).
import { rate, flagOf, needsKwh, todayISO } from '../model.js';
import { toast } from './toast.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const labelled = (text, input, id) => {
  const w = el('div', 'sh-field');
  const l = el('label', null, text);
  input.id = id; l.htmlFor = id;
  w.append(l, input);
  return w;
};
const parse = (v) => parseFloat(String(v).replace(',', '.'));

export function openSheet({ session, state, store }) {
  const root = document.getElementById('overlay-root');
  root.querySelector('.sh-wrap')?.remove();
  const editing = !!session;
  const opener = document.activeElement;

  const wrap = el('div', 'sh-wrap');
  const backdrop = el('div', 'sh-backdrop');
  const sheet = el('div', 'sh-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', editing ? 'Edit charge' : 'Log a charge');

  // header
  const head = el('div', 'sh-head');
  head.append(el('div', 'sh-grab'));
  const bar = el('div', 'sh-bar');
  const close = el('button', 'sh-x', '✕');
  close.type = 'button'; close.setAttribute('aria-label', 'Cancel');
  bar.append(el('h2', 'sh-title', editing ? 'Edit charge' : 'Log a charge'), close);
  head.append(bar);

  // body
  const body = el('div', 'sh-body');
  const kwh = el('input', 'sh-big'); kwh.inputMode = 'decimal'; kwh.placeholder = '0.0'; kwh.autocomplete = 'off';
  const cost = el('input', 'sh-big'); cost.inputMode = 'decimal'; cost.placeholder = '0.00'; cost.autocomplete = 'off';
  const needK = editing && needsKwh(session);
  const kwhField = labelled('kWh', kwh, 'sh-kwh');
  if (needK) {
    const h = el('div', 'sh-help', 'Check kWh in the ENEREADY app');
    h.id = 'sh-kwh-help'; kwh.setAttribute('aria-describedby', h.id);
    kwhField.append(h);
  }
  const row2 = el('div', 'sh-g2');
  row2.append(kwhField, labelled('Cost (SGD)', cost, 'sh-cost'));
  const readout = el('div', 'sh-rate num');
  readout.setAttribute('aria-live', 'polite');
  const rateText = el('span'); const flagText = el('span', 'badge');
  readout.append(rateText, ' ', flagText);

  // chargers
  let charger = editing ? session.charger : state.settings.lastCharger;
  const chips = el('div', 'sh-chips');
  chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Charger');
  const names = [...(state.settings.chargers || [])];
  if (charger && !names.includes(charger)) names.push(charger); // keep a removed charger visible when editing
  const chipEls = names.map((name) => {
    const b = el('button', 'chip', name);
    b.type = 'button';
    b.addEventListener('click', () => { charger = charger === name ? null : name; paintChips(); });
    chips.append(b);
    return [name, b];
  });
  const paintChips = () => chipEls.forEach(([n, b]) => {
    b.classList.toggle('on', n === charger); b.setAttribute('aria-pressed', String(n === charger));
  });
  paintChips();
  const chargerField = el('div', 'sh-field');
  chargerField.append(el('div', 'sh-lbl', 'Charger'), chips);

  const date = el('input'); date.type = 'date'; date.value = editing ? session.date : todayISO();
  const dateField = labelled('Date', date, 'sh-date');

  const note = el('textarea'); note.rows = 2; note.maxLength = 300; note.placeholder = 'Optional';
  note.value = (editing && session.note) || '';
  const noteField = labelled('Note', note, 'sh-note');
  const noteToggle = el('button', 'sh-link', '+ Add a note'); noteToggle.type = 'button';
  const showNote = () => { noteToggle.hidden = true; noteField.hidden = false; };
  noteField.hidden = true;
  if (note.value) showNote();
  noteToggle.addEventListener('click', () => { showNote(); note.focus(); });

  const err = el('div', 'sh-err'); err.setAttribute('role', 'alert');
  body.append(row2, readout, chargerField, dateField, noteToggle, noteField, err);

  // footer
  const foot = el('div', 'sh-foot');
  let del = null;
  if (editing) { del = el('button', 'btn btn-danger sh-del', 'Delete'); del.type = 'button'; foot.append(del); }
  const save = el('button', 'btn btn-primary sh-save', editing ? 'Save changes' : 'Save'); save.type = 'button';
  foot.append(save);

  sheet.append(head, body, foot);
  wrap.append(backdrop, sheet);
  root.append(wrap);

  // live readout
  const update = () => {
    const k = parse(kwh.value), c = parse(cost.value);
    if (k > 0 && c >= 0) {
      const s = { kwh: k, cost: c };
      rateText.textContent = `$${rate(s).toFixed(3)} / kWh`;
      const f = flagOf(s);
      flagText.textContent = f ? `⚠ ${f}` : '';
      flagText.hidden = !f;
    } else { rateText.textContent = ''; flagText.textContent = ''; flagText.hidden = true; }
  };
  kwh.addEventListener('input', update); cost.addEventListener('input', update);
  if (editing) { kwh.value = needK ? '' : session.kwh; cost.value = session.cost.toFixed(2); }
  update();

  // lifecycle
  let closed = false, delTimer;
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeSheet(); return; }
    if (e.key === 'Tab') { // simple focus trap
      const f = [...sheet.querySelectorAll('button, input, textarea')].filter((x) => !x.hidden && x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  function closeSheet() {
    if (closed) return;
    closed = true;
    clearTimeout(delTimer);
    document.removeEventListener('keydown', onKey, true);
    const done = () => { wrap.remove(); if (opener && opener.isConnected) opener.focus?.({ preventScroll: true }); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
    else { wrap.classList.add('closing'); setTimeout(done, 200); }
  }
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('click', closeSheet);
  close.addEventListener('click', closeSheet);

  const read = () => ({
    date: date.value, kwh: parse(kwh.value), cost: parse(cost.value), charger, note: note.value,
  });

  save.addEventListener('click', () => {
    err.textContent = '';
    const input = read();
    if (Number.isNaN(input.kwh) || Number.isNaN(input.cost)) { err.textContent = 'Enter kWh and cost'; return; }
    const res = editing ? store.updateSession(session.id, input) : store.addSession(input);
    if (!res.ok) { err.textContent = res.error || 'Could not save'; return; }
    closeSheet();
    toast(navigator.onLine ? 'Saved' : 'Saved — will sync when online');
  });

  if (del) {
    let armed = false;
    del.addEventListener('click', () => {
      if (!armed) {
        armed = true; del.textContent = 'Tap again to delete'; del.classList.add('armed');
        delTimer = setTimeout(() => { armed = false; del.textContent = 'Delete'; del.classList.remove('armed'); }, 3000);
        return;
      }
      clearTimeout(delTimer);
      const { id, date: d, kwh: k, cost: c, charger: ch, note: n } = session;
      const res = store.deleteSession(id);
      if (!res.ok) { err.textContent = res.error || 'Could not delete'; return; }
      closeSheet();
      toast('Deleted', 5000);
      const t = document.getElementById('toast');
      const undo = el('button', 'sh-undo', 'Undo'); undo.type = 'button';
      undo.addEventListener('click', () => {
        const r = store.addSession({ date: d, kwh: k, cost: c, charger: ch, note: n });
        toast(r.ok ? 'Restored' : (r.error || 'Could not restore'));
      });
      t.append(' ', undo);
    });
  }

  // iOS: keep focused field visible above the keyboard
  sheet.addEventListener('focusin', (e) => {
    if (e.target.matches('input, textarea')) setTimeout(() => e.target.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 250);
  });

  if (!editing || needK) kwh.focus({ preventScroll: true });
  else save.focus({ preventScroll: true });
}
