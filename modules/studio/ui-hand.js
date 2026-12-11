// Studio › Write by hand: a short typed note drawn as handwriting by the PenGPT handwriting model, on this PC. The model
// runs in a sandboxed frame (/outside/pen.html) that cannot reach the network or the desk: this page hands it the checked
// model file and the note, and gets back numbers only (pen points). The desk draws the picture from those numbers and
// saves it in the workspace through the Files door.
import { HAND_LETTERS, handCannotLine } from './ui-hand-letters.js';
const HAND_MAX = 200;
const put = (el, ...xs) => el.replaceChildren(...xs.flat().filter((x) => x != null && x !== false));

export async function writeByHand(ui, body) {
  const { h, api, card, btn, fmt, toast } = ui;
  const wrap = h('div', { class: 'stack', 'data-apd': 'hand' });
  body.append(wrap);
  let info = null;
  const load = async () => { try { info = await api('outside/pen'); } catch (e) { put(wrap, card(h('p', { class: 'sub' }, 'Could not read it now: ' + e.message))); return; } paint(); };
  ui.on('downloads', ({ download } = {}) => { if (download?.kind === 'outside.pen') load(); });
  ui.onLeave(() => frameOff());
  await load();

  function aboutLine(a) {
    return h('p', { class: 'sub' }, `${a.name} by ${a.author} (on GitHub: ${a.handle}). ${a.licence}. ${fmt.bytes(a.size)}. From ${a.source}, ${a.version}, read on ${a.read}. ${a.notMadeHere}`);
  }
  function paint() {
    const a = info.about; const d = info.download;
    if (!info.ready) {
      const st = d?.state === 'waiting' ? 'Waiting for your yes on the approval card.'
        : d && ['queued', 'running'].includes(d.state) ? `Downloading: ${d.doneText} of ${d.totalText}.`
        : d?.state === 'paused' ? 'The download is paused. Resume it from the downloads list at the top.'
        : d?.state === 'cancelled' ? 'Not downloaded: ' + (d.reason || 'cancelled')
        : d?.state === 'failed' ? 'The download failed: ' + (d.reason || '') : null;
      const say = h('p', { class: 'sub', 'aria-live': 'polite' }, st || '');
      const get = btn('Download it', { onClick: async () => {
        get.disabled = true; say.textContent = 'Asking…';
        try { const r = await api('outside/pen/get', { method: 'POST' }); info = r; paint(); }
        catch (e) { say.textContent = e.message; get.disabled = false; }
      }, disabled: !!(d && ['waiting', 'queued', 'running'].includes(d.state)) });
      put(wrap, card(h('h3', null, 'Write by hand'),
        h('p', null, 'Type a short note and the desk writes it out as handwriting, on this PC, and saves it as a picture in your workspace.'),
        h('p', { class: 'sub' }, `It needs a small handwriting model and its program, ${fmt.bytes(a.size)} in all, downloaded once. You are asked first.`),
        aboutLine(a), h('p', { class: 'sub' }, a.whatItDoes),
        h('div', { class: 'row' }, get), say));
      return;
    }
    drawReady(info.about);
  }

  // ---- the frame that runs the model, and the messages to and from it
  let frame = null, hands = 0, hand = 0, pending = new Map(), seq = 0, readyWait = null;
  function frameOff() { window.removeEventListener('message', onMessage); frame?.remove(); frame = null; for (const [, p] of pending) p.reject(new Error('Stopped.')); pending.clear(); }
  function onMessage(e) {
    if (!frame || e.source !== frame.contentWindow) return;          // only the frame this page made
    const m = e.data; if (!m || typeof m !== 'object') return;
    if (m.kind === 'frame') { feedModel().catch((err) => readyWait?.reject(err)); return; }
    if (m.kind === 'ready') { hands = Math.max(1, m.hands | 0); hand = Math.max(0, Math.min(hands - 1, m.first | 0)); readyWait?.resolve(); return; }
    if (m.kind === 'words') { const p = pending.get(m.id | 0); if (p) { pending.delete(m.id | 0); p.resolve({ words: Array.isArray(m.words) ? m.words : [], ms: Number(m.ms) || 0 }); } return; }
    if (m.kind === 'error') { const line = String(m.line || 'The handwriting model stopped.').slice(0, 200); const p = pending.get(m.id | 0); if (p) { pending.delete(m.id | 0); p.reject(new Error(line)); } else readyWait?.reject(new Error(line)); }
  }
  async function feedModel() {
    const r = await fetch('/api/outside/pen/model', { headers: { 'x-apd-session': ui.session() } });
    if (!r.ok) throw new Error('Download the handwriting model first.');
    const bytes = await r.arrayBuffer();
    frame?.contentWindow?.postMessage({ kind: 'model', bytes }, '*', [bytes]);
  }
  function frameOn() {
    if (frame) return readyWait.promise;
    let res, rej; const promise = new Promise((a, b) => { res = a; rej = b; }); readyWait = { promise, resolve: res, reject: rej };
    window.addEventListener('message', onMessage);
    frame = h('iframe', { src: '/outside/pen.html', sandbox: 'allow-scripts', allow: '', referrerpolicy: 'no-referrer', tabindex: '-1', 'aria-hidden': 'true', title: 'Handwriting model', style: { width: '0', height: '0', border: '0', position: 'absolute' } });
    document.body.append(frame);
    setTimeout(() => rej(new Error('The handwriting model did not start in this browser.')), 60000);
    return promise;
  }
  const write = async (text, loose) => {
    await frameOn();
    const id = ++seq;
    const p = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    frame.contentWindow.postMessage({ kind: 'write', id, text, hand, loose, seed: id }, '*');
    return p;
  };

  function drawReady(a) {
    const text = h('textarea', { maxlength: String(HAND_MAX), placeholder: 'For example: Thank you for the lovely dinner, Lena. See you on Sunday.', 'aria-label': 'The note to write by hand', style: { minHeight: '80px' } });
    const count = h('span', { class: 'sub' }, `0 of ${HAND_MAX} characters`);
    text.addEventListener('input', () => { count.textContent = `${text.value.length} of ${HAND_MAX} characters`; });
    const loose = h('select', { 'aria-label': 'How neat' }, h('option', { value: '0' }, 'Neat'), h('option', { value: '0.3' }, 'Relaxed'), h('option', { value: '0.6' }, 'Loose'));
    const status = h('p', { class: 'sub', 'aria-live': 'polite' });
    const out = h('div', { style: { background: '#fff', border: '1px solid var(--line)', borderRadius: 'var(--r-s)', minHeight: '160px', display: 'grid', placeItems: 'center', padding: '8px' } }, h('span', { class: 'sub' }, 'The handwriting shows here.'));
    const savedLine = h('div', { class: 'row' });
    let last = null;
    const go = btn('Write', { onClick: async () => {
      const note = text.value.trim();
      if (!note) { status.textContent = 'Type a short note first.'; text.focus(); return; }
      const cannot = handCannotLine(note);
      if (cannot) { status.textContent = cannot; last = null; save.disabled = true; put(savedLine); put(out, h('span', { class: 'sub' }, 'The handwriting shows here.')); text.focus(); return; }
      go.disabled = true; save.disabled = true; put(savedLine); status.textContent = hands ? 'Writing…' : 'Starting the handwriting model on this PC…';
      try {
        const r = await write(note, Number(loose.value));
        const d = await api('m/studio/hand/draw', { body: { text: note, words: r.words } });
        last = { text: note, words: r.words };
        put(out, h('img', { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(d.svg), alt: note, style: { maxWidth: '100%', height: 'auto' } }));
        status.textContent = `Written on this PC in ${(r.ms / 1000).toFixed(1)} s, hand ${hand + 1} of ${hands.toLocaleString()}. Press Save to keep it.`;
        save.disabled = false;
      } catch (e) { status.textContent = 'Not written: ' + e.message; if (!hands) frameOff(); }   // it did not start: the next Write starts it afresh
      finally { go.disabled = false; }
    } });
    const other = btn('Another hand', { kind: 'ghost sm', onClick: () => { if (!hands) { status.textContent = 'Press Write first: the model starts then.'; return; } hand = Math.floor(Math.random() * hands); status.textContent = `Hand ${hand + 1} of ${hands.toLocaleString()} chosen. Press Write.`; } });
    const save = btn('Save picture', { disabled: true, onClick: async () => {
      if (!last) return;
      save.disabled = true; status.textContent = 'Saving… your approval rules for writing files apply.';
      try {
        const r = await api('m/studio/hand/save', { body: last });
        status.textContent = `Saved in Workspace › handwriting as ${r.name} (${fmt.bytes(r.size)}).`;
        put(savedLine, btn('Open', { kind: 'ghost sm', onClick: () => ui.openFile(r.path) }));
        toast('Saved: ' + r.name, 'ok');
      } catch (e) { status.textContent = 'Not saved: ' + e.message; save.disabled = false; }
    } });
    put(wrap, card(h('h3', null, 'Write by hand'),
      h('p', { class: 'sub' }, 'Type a short note. The handwriting model writes it on this PC: nothing you type leaves it.'),
      text, h('p', { class: 'sub', 'data-hand-letters': '' }, HAND_LETTERS), h('div', { class: 'row' }, count, h('span', { class: 'grow' }), loose, other, go)),
      card(out, status, h('div', { class: 'row' }, save, savedLine)),
      h('div', null, aboutLine(a)));
  }
}
