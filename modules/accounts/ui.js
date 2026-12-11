// Settings › Accounts and lock, and the lock overlay. The manifest says "boot": true, so the shell loads this file at start
// and the overlay is installed once for the whole page.
const A = '/api/m/accounts';

function lockManager() {
  if (window.__apdLock) return window.__apdLock;
  const ui = window.apd;
  const { h } = ui;
  let el = null, st = null, lastInput = Date.now(), lastPing = 0, alive = true;
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'off', placeholder: 'PIN', id: 'lock-pin', style: { width: '180px', textAlign: 'center', fontSize: '18px', letterSpacing: '.2em' } });
  const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: 'Code from your app', id: 'lock-code', style: { width: '180px', textAlign: 'center' } });
  const msg = h('div', { class: 'sub', id: 'lock-msg', style: { minHeight: '18px' } });
  const unlock = async () => {
    msg.textContent = '';
    try { st = await ui.api('m/accounts/unlock', { body: { pin: pin.value, code: code.value } }); pin.value = ''; code.value = ''; paint(); }
    catch (e) { msg.textContent = e.message; pin.value = ''; pin.focus(); }
  };
  for (const i of [pin, code]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });
  const build = () => h('div', { id: 'apd-lock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'The desk is locked', style: { position: 'fixed', inset: '0', zIndex: '2147483000', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'color-mix(in srgb, var(--desk) 88%, transparent)', backdropFilter: 'blur(14px)', padding: '16px' } },
    h('button', { class: 'panic', id: 'lock-panic', title: 'Stop everything now', style: { position: 'absolute', top: '14px', right: '18px' }, onclick: () => ui.panic() }, 'Panic'),
    h('div', { class: 'card', style: { width: 'min(360px, 100%)', display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center', textAlign: 'center', padding: '22px' } },
      h('h2', null, 'The desk is locked'), h('p', { class: 'sub' }, 'Agents keep working. Type the desk\'s lock PIN to come back (the one set in Settings › Lock).'), pin, code, msg,
      h('button', { class: 'btn', id: 'lock-unlock', type: 'button', onclick: unlock }, 'Unlock')));
  // while locked the desk's API answered 423 to the screen behind the lock: load it again now it is open
  const reopen = async () => { try { await ui.refresh(); } catch {} window.dispatchEvent(new HashChangeEvent('hashchange')); };
  const paint = () => {
    const show = !!(alive && st?.locked);
    if (show && !el) { el = build(); document.body.append(el); setTimeout(() => pin.focus(), 30); }
    if (!show && el) { el.remove(); el = null; if (alive) reopen(); }
    if (el) { code.hidden = !st.totp; if (st.waitSeconds) msg.textContent = `Too many wrong tries. Wait ${ui.plural(st.waitSeconds, 'second')}.`; }
  };
  const refresh = async () => {
    // through the kit, so this window's session goes with it: a person who entered with their own PIN is not "nobody"
    try { const r = await ui.api(A + '/state', { raw: true }); if (r.status === 404) { alive = false; st = null; } else { alive = true; st = await r.json(); } }
    catch { /* the desk may be restarting */ }
    paint();
  };
  // activity: tell the desk the owner is here (it locks after the quiet time you set)
  const touch = () => { lastInput = Date.now(); if (alive && st?.hasPin && !st.locked && Date.now() - lastPing > 30000) { lastPing = Date.now(); ui.api('m/accounts/ping', { method: 'POST' }).then(s => { st = s; paint(); }).catch(() => {}); } };
  for (const ev of ['mousemove', 'keydown', 'pointerdown', 'wheel']) window.addEventListener(ev, touch, { passive: true, capture: true });
  // an event stream cannot send a header: this window's session goes in the address, as the shell's own stream does
  try { const es = new EventSource('/api/events' + (ui.session() ? '?session=' + encodeURIComponent(ui.session()) : '')); es.addEventListener('accounts', () => refresh()); es.addEventListener('modules', () => refresh()); } catch {}
  setInterval(refresh, 20000);
  refresh();
  window.__apdLock = { refresh, get state() { return st; }, get lastInput() { return lastInput; } };
  return window.__apdLock;
}
const lock = lockManager();
/** Called by the shell at start for modules with "boot": true, so the lock shows on every screen. */
export function boot() { lockManager().refresh(); }

const CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];
const LOCK_ABOUT = 'It is a screen lock for the desk\'s window in this browser. It stops someone at your PC from using the desk while you are away. It does not encrypt your data folder, it does not stop programs on this PC from talking to the desk directly, and other people on your network cannot reach the desk anyway (it answers only on this PC).';

export const settings = {
  accounts: { title: 'Lock', async render(el, ui) {
    const { h, api, card, btn, toast, empty } = ui;
    ui.linkCss(...CSS);
    const row = ui.formRow; const field = (...k) => h('span', { class: 'field' }, ...k);
    const body = h('div', { class: 'stack' });
    const pinIn = (ph, id) => h('input', { type: 'password', inputmode: 'numeric', placeholder: ph, id, autocomplete: 'off', 'aria-label': ph });
    const go = async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok, 'ok'); await paint(); return r; } catch (e) { toast(e.message, 'err'); } };
    const paint = async () => {
      let s; try { s = await api('m/accounts/state'); } catch (e) { body.replaceChildren(card({ class: 'ss ss-acc' }, empty(e.message, 'warning'))); return; }
      await lock.refresh();
      const newPin = pinIn(s.hasPin ? 'New PIN' : 'PIN, 4 to 12 digits', 'acc-pin'), curPin = pinIn('Current PIN', 'acc-cur');
      const idle = h('select', { id: 'acc-idle', 'aria-label': 'Lock after a quiet time', onchange: () => go(() => api('m/accounts/options', { body: { idleMinutes: Number(idle.value) } }), 'Saved') }, [[0, 'Never'], [5, 'After 5 minutes'], [10, 'After 10 minutes'], [30, 'After 30 minutes'], [60, 'After 1 hour']].map(([v, l]) => h('option', { value: v, selected: Number(s.idleMinutes) === v }, l)));
      const totpBox = h('div');
      const code = h('input', { type: 'text', inputmode: 'numeric', placeholder: '6-digit code', id: 'acc-code', 'aria-label': '6-digit code' });
      const offPin = pinIn('PIN', 'acc-offpin'), rmPin = pinIn('PIN', 'acc-rmpin');
      body.replaceChildren(
        card({ class: 'ss ss-acc' }, ui.formHead('lock', 'Screen lock', { more: LOCK_ABOUT }),
          ui.keep(ui.safety('Does not encrypt your data folder', 'slow', 'lock')),
          row('PIN', s.hasPin ? 'The desk window asks for it when it is locked.' : 'Set a PIN to use the lock.', field(ui.chip(s.hasPin ? 'Set' : 'Not set', { kind: s.hasPin ? 'live' : 'idle' }), s.hasPin ? curPin : null, newPin,
            btn([ui.icon('key'), s.hasPin ? 'Change PIN' : 'Set PIN'], { id: 'acc-setpin', kind: 'ghost sm', onClick: () => go(() => api('m/accounts/pin', { body: { pin: newPin.value, current: curPin.value } }), 'PIN saved') }))),
          s.hasPin ? row('Lock now', 'Covers the desk window until the PIN is typed. Agents keep working; Panic stays reachable.', btn([ui.icon('lock'), 'Lock now'], { id: 'acc-lock', kind: 'ghost sm', onClick: () => go(() => api('m/accounts/lock', { method: 'POST' })) })) : null,
          s.hasPin ? row('Lock after', 'No mouse or keys in the desk window for this long.', field(idle)) : null,
          s.hasPin ? row('Remove the lock', 'Needs the PIN.', field(rmPin, btn([ui.icon('unpin'), 'Remove'], { kind: 'ghost sm', onClick: () => go(() => api('m/accounts/pin/remove', { body: { pin: rmPin.value } }), 'Lock removed') }))) : null),
        card({ class: 'ss ss-acc' }, ui.formHead('shield', 'Two-step codes', { tone: 'info' }),
          s.totp ? row('Status', 'Unlocking needs the PIN and a code from your authenticator app.', field(ui.chip('On', { kind: 'live' }), offPin, btn([ui.icon('close'), 'Switch off'], { kind: 'ghost sm', onClick: () => go(() => api('m/accounts/totp/off', { body: { pin: offPin.value } }), 'Two-step codes off') })))
            : row('Status', s.hasPin ? 'Add a code from an authenticator app (Google Authenticator, Microsoft Authenticator, Aegis…) to the PIN.' : null,
              field(ui.chip('Off', { kind: 'idle' }), s.hasPin ? btn([ui.icon('add'), 'Set up'], { id: 'acc-totp', kind: 'ghost sm', onClick: async () => {
                let r; try { r = await api('m/accounts/totp/setup', { method: 'POST' }); } catch (e) { return toast(e.message, 'err'); }
                totpBox.replaceChildren(
                  row('1. Add this key to your app', 'Choose "enter a setup key", time based.', h('span', { class: 'val ss-secret', id: 'acc-secret' }, r.secret)),
                  row('Or paste this link', 'Into an app that takes a setup link.', h('span', { class: 'val ss-uri', id: 'acc-uri' }, r.uri)),
                  row('2. Type the code it shows', null, field(code, btn([ui.icon('check'), 'Confirm'], { id: 'acc-confirm', kind: 'sm', onClick: () => go(() => api('m/accounts/totp/confirm', { body: { code: code.value } }), 'Two-step codes on') }))));
              } }) : h('span', { class: 'val' }, 'Set a PIN first'))),
          totpBox),
      );
    };
    el.append(body); await paint();
    ui.on('accounts', paint);
  } },
};
