// Overflow menu: popover with Export CSV / Manage chargers / Sign out, plus a chargers editor panel.
import { toCSV, todayISO } from '../model.js';
import { toast } from './toast.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

function exportCSV(state) {
  const blob = new Blob([toCSV(state.sessions)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `ev-charge-log-${todayISO()}.csv`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function openMenu({ state, store, signOut }) {
  const root = document.getElementById('overlay-root');
  root.querySelector('.mn-wrap')?.remove();
  const opener = document.activeElement;
  const wrap = el('div', 'mn-wrap');
  const backdrop = el('div', 'mn-backdrop');
  const pop = el('div', 'mn-pop');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Menu');
  wrap.append(backdrop, pop);
  root.append(wrap);

  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  function close() {
    document.removeEventListener('keydown', onKey, true);
    wrap.remove();
    if (opener && opener.isConnected) opener.focus?.({ preventScroll: true });
  }
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('click', close);

  const item = (text, fn) => {
    const b = el('button', 'mn-item', text); b.type = 'button'; b.addEventListener('click', fn); return b;
  };

  function showMain() {
    const items = [
      item('Export CSV', () => { exportCSV(state); close(); toast('CSV downloaded'); }),
      item('Manage chargers', showChargers),
      item('Gmail auto-import', showGmail),
    ];
    if (!state.demo) items.splice(2, 0, item('Password for other devices', showPassword));
    if (!state.demo) items.push(item('Sign out', () => { close(); signOut?.(); }));
    const foot = el('div', 'mn-foot muted', state.demo ? "Demo mode — changes aren't saved" : (state.user?.name || 'Signed in'));
    pop.replaceChildren(...items, foot);
    items[0].focus({ preventScroll: true });
  }

  function showGmail() {
    const head = el('div', 'mn-head');
    const back = el('button', 'mn-back', '‹ Back'); back.type = 'button';
    head.append(back, el('b', null, 'Gmail auto-import'));
    back.addEventListener('click', showMain);
    const body = el('div', 'mn-gmail');
    const uid = state.user?.uid;
    if (!uid) body.append(el('p', 'muted', 'Sign in to see your user ID'));
    else {
      const copy = el('button', 'btn btn-secondary mn-copy', 'Copy'); copy.type = 'button';
      copy.addEventListener('click', () => {
        navigator.clipboard.writeText(uid).then(() => toast('Copied'), () => toast('Could not copy'));
      });
      body.append(el('p', null, 'Your user ID (for the Gmail script):'), el('code', 'mn-uid', uid), copy);
    }
    pop.replaceChildren(head, body);
    (body.querySelector('button') || back).focus({ preventScroll: true });
  }

  async function showPassword() {
    const head = el('div', 'mn-head');
    const back = el('button', 'mn-back', '‹ Back'); back.type = 'button';
    head.append(back, el('b', null, 'Password'));
    back.addEventListener('click', showMain);
    const fb = await import('../firebase.js');
    const body = el('form', 'mn-gmail');
    body.noValidate = true;
    const status = el('p', 'muted');
    const paintStatus = () => { status.textContent = fb.hasPassword() ? 'Password is set' : 'No password yet'; };
    paintStatus();
    const input = el('input'); input.type = 'password'; input.minLength = 8; input.autocomplete = 'new-password';
    input.placeholder = 'New password (8+ characters)'; input.setAttribute('aria-label', 'New password');
    const save = el('button', 'btn btn-primary mn-copy', 'Save'); save.type = 'submit';
    body.append(el('p', null, 'Signed in as:'), el('code', 'mn-uid', state.user?.email || 'unknown'), status, input, save);
    body.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (input.value.length < 8) { toast('Use at least 8 characters'); return; }
      save.disabled = true;
      try {
        await fb.setPassword(input.value);
        input.value = '';
        paintStatus();
        toast('Password saved — use it to sign in on your iPad');
      } catch (e) {
        const c = e && e.code;
        toast(c === 'auth/operation-not-allowed' ? 'Turn on Email/Password in Firebase first (Authentication → Sign-in method)'
          : c === 'auth/weak-password' ? 'Use at least 8 characters'
          : ['auth/credential-already-in-use', 'auth/email-already-in-use'].includes(c) ? 'That email already has a separate account — contact support'
          : 'Could not save password', 4500);
      } finally { save.disabled = false; }
    });
    pop.replaceChildren(head, body);
    input.focus({ preventScroll: true });
  }

  function showChargers() {
    const list = [...(state.settings.chargers || [])];
    const head = el('div', 'mn-head');
    const back = el('button', 'mn-back', '‹ Back'); back.type = 'button';
    head.append(back, el('b', null, 'Chargers'));
    const ul = el('ul', 'mn-list');
    const input = el('input'); input.placeholder = 'Add charger'; input.maxLength = 40;
    input.setAttribute('aria-label', 'New charger name');
    const add = el('button', 'btn btn-secondary mn-add', 'Add'); add.type = 'button';
    const addRow = el('div', 'mn-addrow'); addRow.append(input, add);
    const save = el('button', 'btn btn-primary mn-save', 'Save'); save.type = 'button';

    const paint = () => {
      ul.replaceChildren(...list.map((name, i) => {
        const li = el('li');
        const x = el('button', 'mn-rm', '×'); x.type = 'button'; x.setAttribute('aria-label', `Remove ${name}`);
        x.addEventListener('click', () => { list.splice(i, 1); paint(); });
        li.append(el('span', 'mn-name', name), x);
        return li;
      }));
    };
    const doAdd = () => {
      const v = input.value.trim().slice(0, 40);
      if (v && !list.includes(v) && list.length < 20) { list.push(v); paint(); }
      input.value = ''; input.focus();
    };
    add.addEventListener('click', doAdd);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
    back.addEventListener('click', showMain);
    save.addEventListener('click', () => {
      doAdd();
      store.saveChargers(list);
      close();
      toast('Chargers saved');
    });
    paint();
    pop.replaceChildren(head, ul, addRow, save);
    input.focus({ preventScroll: true });
  }

  showMain();
}
