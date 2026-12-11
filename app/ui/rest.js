// The rest screen (Settings › Appearance): after the chosen minutes without a click, a key or a mouse move in this window,
// the desk shows a rest screen inside its own window. Three are drawn by the desk's own code and need no download, no
// graphics card and no network: Clock (the default), Team at rest and Glass mark (app/ui/rest/*.js). The fourth, Abyssal
// Garden, is downloaded and shown in a sandboxed frame (/outside/garden.html) that cannot reach the network, the desk's
// data or its routes. Nothing under the cover ever gets a key or the mouse: any key, click or pointer move closes it. It
// waits, and stops at once, while the desk is busy (a reply, a model on this PC, a download, Bench), and never starts while
// something waits for the owner.
const CHECK_MS = 15000, BUSY_MS = 3000, MOVE_PX = 4;
const MISMATCH = 'The saved rest screen no longer matches the version checked, so it is not shown. Choose it again in Settings to download it again.';
const FAILED = 'The rest screen could not start in this browser, so the desk is back. Reload the desk window to start it again.';
/** The rest screens drawn by the desk itself (nothing to download), with their names in Settings. */
export const OWN_SCREENS = Object.freeze(['clock', 'team', 'mark']);
export const SCREEN_NAMES = Object.freeze({ clock: 'Clock', team: 'Team at rest', mark: 'Glass mark', off: 'Off' });
const own = (screen) => OWN_SCREENS.includes(screen);

/** Can this browser draw it? The garden needs WebGPU and no reduced motion; the desk's own screens draw anywhere (with
 *  reduced motion asked for they show a still picture). */
export function restCan(win = globalThis, screen = 'garden') {
  const gpu = !!win.navigator?.gpu;
  let still = false; try { still = !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch {}
  return { gpu, still, ok: own(screen) ? true : gpu && !still };
}
/** Should it start now? Pure, so the shell's rule can be tested: chosen (the garden also fetched and checked), idle long
 *  enough, shown, drawable, not busy, and nothing waiting on the owner (an approval card open). */
export function restDue({ conf, idleMs, hidden, can, busy, asking }) {
  return !!conf && (own(conf.screen) || (conf.screen === 'garden' && conf.ready === true)) && !hidden && can.ok && !busy && !asking && idleMs >= conf.minutes * 60000;
}

/** Is anything waiting on the owner? An approval card, or a dialog ON SCREEN (the page always holds a closed one). */
export function restAsking(doc, state) {
  const m = doc?.getElementById?.('modal');
  return (state?.pendingApprovals?.length || 0) > 0 || !!(m && !m.hasAttribute('hidden'));
}

function cssOnce() {
  if (typeof document === 'undefined' || document.getElementById('apd-rest-css')) return;
  document.head.append(Object.assign(document.createElement('link'), { id: 'apd-rest-css', rel: 'stylesheet', href: '/ui/rest.css' }));
}

let shown = null;   // { el, stop } while on screen
export function restShown() { return !!shown; }

/** Show it now. Returns false (and says why) when it cannot. screen: the choice to show (default: the saved one). */
let starting = null;   // one start at a time: the watch's tick and "Show it now" may both ask while the checks are read
export function restShow(ui, { why = null, screen = null } = {}) {
  if (shown) return Promise.resolve(true);
  return starting ||= showNow(ui, why, screen).finally(() => { starting = null; });
}
async function showNow(ui, why, screen) {
  if (shown) return true;
  let c = null;
  if (!screen) { try { c = await ui.api('outside/rest'); } catch {} screen = c?.screen; }
  const mine = own(screen);
  const can = restCan(globalThis, mine ? screen : 'garden');
  if (!mine) {
    if (!can.gpu) { why?.('This browser cannot draw it.'); return false; }
    if (can.still) { why?.('Your PC asks for reduced motion, so it does not start.'); return false; }
  }
  let b = null; try { b = await ui.api('outside/rest/busy'); } catch {}
  if (b?.busy) { why?.(b.line); return false; }
  let scene = null, frame = null;
  const { h } = ui;
  const el = h('div', { id: 'rest-screen', role: 'presentation', tabindex: '-1', style: { position: 'fixed', inset: '0', zIndex: '2147483000', cursor: 'none' } });
  if (mine) {
    cssOnce();
    scene = (await import('./rest/scene.js')).restScene(screen, ui);
    el.append(scene.el);
  } else {
    if (restWatch.failed) { why?.(FAILED); return false; }
    if (!c) { try { c = await ui.api('outside/rest'); } catch {} }
    if (!c?.ready) { why?.(MISMATCH); restWatch.reload?.(); return false; }   // the saved file no longer matches (or is gone): never frame the refusal page
    frame = h('iframe', { src: '/outside/garden.html', sandbox: 'allow-scripts', allow: '', referrerpolicy: 'no-referrer', tabindex: '-1', 'aria-hidden': 'true', title: 'Rest screen',
      style: { position: 'absolute', inset: '0', width: '100%', height: '100%', border: '0', pointerEvents: 'none', background: '#03131c' } });
    const hint = h('div', { style: { position: 'absolute', left: '0', right: '0', bottom: '24px', textAlign: 'center', color: '#e8fbff', font: '14px system-ui, sans-serif', opacity: '0.85', transition: 'opacity 1.5s', pointerEvents: 'none' } }, 'Rest screen. Any key, click or mouse move brings the desk back.');
    el.style.background = '#03131c';
    el.append(frame, hint);
    setTimeout(() => { hint.style.opacity = '0'; }, 5000);
  }
  if (shown) return true;
  document.body.append(el);
  // the desk under the cover is not drawn while the rest screen is up (its own moving parts would cost the processor)
  if (mine) document.body.classList.add('resting');
  // the garden page may focus its own button (it does, 100 ms after its menu shows): keys would then go to the frame,
  // not to this window. Keep the focus on the cover, so any key still brings the desk back.
  try { el.focus({ preventScroll: true }); } catch {}
  const keep = () => setTimeout(() => { if (shown && frame && document.activeElement === frame) try { el.focus({ preventScroll: true }); } catch {} }, 0);
  window.addEventListener('blur', keep);
  let first = null;
  const close = () => stop();
  const onMove = (e) => { if (!first) { first = [e.clientX, e.clientY]; return; } if (Math.abs(e.clientX - first[0]) + Math.abs(e.clientY - first[1]) >= MOVE_PX) close(); };
  const types = ['keydown', 'pointerdown', 'wheel', 'touchstart'];
  for (const t of types) window.addEventListener(t, close, { capture: true });
  window.addEventListener('pointermove', onMove, { capture: true });
  // the garden stops when reduced motion is asked for; the desk's own screens just hold still from the next start
  const media = mine ? null : (() => { try { return matchMedia('(prefers-reduced-motion: reduce)'); } catch { return null; } })();
  media?.addEventListener?.('change', close);
  // the desk is busy (a reply, a model on this PC, a download, Bench): stop at once
  const timer = setInterval(async () => { try { if ((await ui.api('outside/rest/busy')).busy) close(); } catch {} }, BUSY_MS);
  // the garden frame says one word only: "failed" (the page could not draw here) closes it, and it is not tried again until reload
  const onWord = (e) => { if (!frame || e.source !== frame.contentWindow || e.data?.rest !== 'failed') return; restWatch.failed = true; close(); ui.toast(FAILED, '', 12000); why?.(FAILED); };
  window.addEventListener('message', onWord);
  // the numbers on the desk's own screens: the ones Home shows, read when it opens and every 15 s
  const read = async () => { if (!scene) return; try { const { restCounts } = await import('./rest/common.js'); scene.set(restCounts(await ui.api('home'), (ui.state?.agents || []).map((a) => a.id))); } catch {} };
  const counts = scene ? setInterval(read, CHECK_MS) : 0;
  const offs = [ui.on('downloads', (d) => { if (d?.summary?.active > 0) close(); }), ui.on('approval', (a) => { if (a?.status === 'pending') close(); }), ui.on('chat', close)];
  const stop = () => {
    if (!shown) return;
    shown = null;
    clearInterval(timer); clearInterval(counts);
    for (const t of types) window.removeEventListener(t, close, { capture: true });
    window.removeEventListener('pointermove', onMove, { capture: true });
    media?.removeEventListener?.('change', close);
    window.removeEventListener('message', onWord);
    window.removeEventListener('blur', keep);
    for (const off of offs) try { off?.(); } catch {}
    scene?.stop();
    if (frame) frame.src = 'about:blank';   // the page and its drawing end with the frame
    el.remove(); document.body.classList.remove('resting');
    restWatch.touched?.();
  };
  shown = { el, stop };
  if (scene) { scene.set({}); scene.start(); read(); }
  return true;
}
export function restHide() { shown?.stop(); }

/** The idle watch, started once by the shell. Reads the choice when it starts and whenever Settings changes it. */
export function restWatch(ui) {
  if (restWatch.on) return; restWatch.on = true;
  let last = Date.now(), conf = null;
  restWatch.touched = () => { last = Date.now(); };
  restWatch.reload = async () => { try { conf = await ui.api('outside/rest'); } catch { conf = null; } };
  for (const t of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll']) document.addEventListener(t, restWatch.touched, { capture: true, passive: true });
  document.addEventListener('visibilitychange', restWatch.touched);
  restWatch.reload();
  setInterval(async () => {
    if (shown || !conf || !(own(conf.screen) || conf.screen === 'garden')) return;
    if (conf.screen === 'garden') {
      if (restWatch.failed) return;
      if (!conf.ready) { await restWatch.reload(); if (!conf?.ready) return; }   // fetched and checked since the last read (the yes came after Settings saved)
    }
    const asking = restAsking(document, ui.state);
    if (!restDue({ conf, idleMs: Date.now() - last, hidden: document.hidden, can: restCan(globalThis, conf.screen), busy: false, asking })) return;
    await restShow(ui, { screen: conf.screen });
  }, CHECK_MS);
}

/** Settings › Appearance › Rest screen: the choice as small preview tiles (a radio group), the minutes, "Show it now". */
export function restCard(ui) {
  const { h, api, card, btn, fmt, icon, hint } = ui;
  cssOnce();
  const box = h('div', { class: 'stack rest-card', 'data-apd': 'rest' });
  const say = h('p', { class: 'sub', 'aria-live': 'polite' });
  let picked = null;
  const paint = (c) => {
    const garden = restCan(globalThis, 'garden');
    const d = c.download; const a = c.about;
    const choices = [...OWN_SCREENS, 'garden', 'off'];
    const name = (k) => k === 'garden' ? a.name : SCREEN_NAMES[k];
    // the garden's line on its tile: why it cannot be chosen here, or that it is a download and how big
    const gardenNote = !garden.gpu ? 'This browser cannot draw it.' : garden.still ? 'Your PC asks for reduced motion, so it does not start.' : c.ready ? 'Downloaded' : 'Download ' + fmt.bytes(a.size);
    const preview = (k) => {
      if (k === 'clock') { let t = ''; try { const s = ui.state?.settings || {}; t = new Intl.DateTimeFormat(s.locale || undefined, { hour: 'numeric', minute: '2-digit', timeZone: s.timeZone || undefined }).formatToParts(new Date()).filter(p => p.type !== 'dayPeriod').map(p => p.value).join('').trim(); } catch {} return h('span', { class: 'pv pv-clock' }, h('b', null, t)); }
      if (k === 'team') return h('span', { class: 'pv pv-team' }, ...[[50, 80, 'lv'], [17, 52, 'lv'], [30, 20, 'sl'], [70, 20, ''], [83, 52, '']].map(([x, y, cl]) => h('i', { class: cl, style: { left: `calc(${x}% - 7px)`, top: `calc(${y}% - 7px)` } })), h('span', null, h('i'), h('i')));
      if (k === 'mark') return h('span', { class: 'pv pv-mark' }, h('span', null, h('i'), h('i')), h('em'));
      if (k === 'garden') return h('span', { class: 'pv pv-garden' }, icon('download'));
      return h('span', { class: 'pv pv-off' }, icon('minus'));
    };
    const tiles = choices.map((k) => {
      const on = c.screen === k, off = k === 'garden' && !garden.gpu;
      return h('button', { type: 'button', class: 'rp', role: 'radio', 'aria-checked': String(on), 'aria-disabled': off ? 'true' : null, tabindex: on ? '0' : '-1', 'data-screen': k,
        'aria-label': k === 'garden' ? `${name(k)}, ${gardenNote}` : name(k), title: k === 'garden' ? gardenNote : null,
        onclick: () => { if (!off && !on) choose(k); } },
        preview(k), on ? h('span', { class: 'ok', 'aria-hidden': 'true' }, icon('check')) : null, h('span', { class: 'nm' }, name(k)),
        k === 'garden' ? h('span', { class: 'sz' }, icon(c.ready ? 'check' : 'download'), garden.ok && !c.ready ? fmt.bytes(a.size) : gardenNote) : null);
    });
    if (!c.screen || !choices.includes(c.screen)) tiles[0].tabIndex = 0;
    // a radio group: Tab reaches the chosen tile, the arrows move between tiles, Space or Enter chooses (the arrows do not
    // choose by themselves, so moving past the garden never asks to download it)
    const group = h('div', { class: 'rest-pick', role: 'radiogroup', 'aria-label': 'Rest screen', onkeydown: (e) => {
      const i = tiles.indexOf(document.activeElement); if (i < 0) return;
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -i, End: tiles.length - 1 - i }[e.key];
      if (step == null) return;
      e.preventDefault(); const n = tiles[(i + step + tiles.length) % tiles.length];
      for (const t of tiles) t.tabIndex = t === n ? 0 : -1; n.focus();
    } }, ...tiles);
    const mins = h('select', { 'aria-label': 'Minutes without touching the desk', onchange: (e) => save({ minutes: Number(e.target.value) }) }, c.minuteChoices.map(m => h('option', { value: m, selected: m === c.minutes }, `${m} minutes`)));
    const state = c.screen !== 'garden' ? null
      : c.ready ? 'Downloaded and checked.'
      : d?.state === 'waiting' ? 'Waiting for your yes on the approval card.'
      : d && ['queued', 'running'].includes(d.state) ? `Downloading: ${d.doneText} of ${d.totalText}.`
      : d?.state === 'cancelled' ? 'Not downloaded: ' + (d.reason || 'cancelled') + ' Choose it again to be asked again.'
      : d?.state === 'failed' ? 'The download failed: ' + (d.reason || '') + ' Choose it again to try again.'
      : d?.state === 'paused' ? 'The download is paused. Resume it from the downloads list at the top.'
      : 'Not downloaded.';
    // what is downloaded and how big, and who made it: in sight while the garden is the choice; the rest behind its "i"
    const facts = h('div', { class: 'rest-facts', 'data-apd': 'rest-maker', hidden: c.screen !== 'garden' },
      ...[`${a.name} by ${a.author} (on GitHub: ${a.handle}).`, `${a.licence}. Download ${fmt.bytes(a.size)}.`, `From ${a.source}, ${a.version}.`, `${a.notMadeHere}`]
        .map(t => h('p', { 'data-maker-line': '' }, t)),
      h('p', { class: 'row', style: { gap: '6px' } }, 'Asks you before it downloads.', hint(`Read on ${a.read}. ${a.whatItDoes} Shown in a closed frame: it cannot reach the internet, your files or the desk.`, { title: a.name })));
    const canShow = own(c.screen) || (c.ready && c.screen === 'garden' && garden.ok);
    box.replaceChildren(...[
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } }, h('h3', null, 'Rest screen'),
        hint('Shown inside the desk window after a quiet while. Any key, click or mouse move brings the desk back.', { title: 'Rest screen' })),
      group,
      state ? h('p', { class: 'sub', 'data-rest-state': '' }, state) : null,
      facts,
      h('div', { class: 'line' }, h('div', null, h('b', null, 'Start after'), ' ', hint('Minutes without a click, a key or a mouse move here. It waits while a reply, a local model, a download or While away is working.', { title: 'Start after' })), h('span', { class: 'field' }, mins)),
      canShow ? h('div', { class: 'row' }, btn([icon('play'), 'Show it now'], { kind: 'ghost sm', onClick: async () => { say.textContent = ''; setTimeout(() => restShow(ui, { screen: c.screen, why: (w) => { say.textContent = w; } }), 300); } })) : null,
      say].filter(Boolean));   // a part not shown is left out, never written as text
    if (picked) { box.querySelector(`[data-screen="${picked}"]`)?.focus(); picked = null; }
  };
  const choose = (k) => { picked = k; save({ screen: k }); };
  const save = async (patch) => {
    say.textContent = 'Saving…';
    try { const c = await api('outside/rest', { body: patch }); paint(c); say.textContent = patch.screen === 'garden' && !c.ready ? 'Asked: see the approval card.' : 'Saved.'; restWatch.reload?.(); }
    catch (e) { say.textContent = e.message; load(); }
  };
  const load = async () => { try { paint(await api('outside/rest')); } catch (e) { box.replaceChildren(h('h3', null, 'Rest screen'), h('p', { class: 'sub' }, 'Could not read it now: ' + e.message)); } };
  load();
  ui.on('downloads', ({ download } = {}) => { if (download?.kind === 'outside.rest') load(); });
  return card(box);
}
