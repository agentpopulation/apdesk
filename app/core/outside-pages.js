// Two things made by others that the owner may fetch, each pinned to one version and checked by its SHA-256 before it is
// used: the rest screen "Abyssal Garden" (Settings › Appearance) and the PenGPT handwriting model (Studio › Write by hand).
// Neither is in the desk's repository. Each is fetched only through the downloads door (one approval card that names the
// size, the licence, the author, the source and "Not made by AP Desk"), saved under <data>/outside, and shown only inside
// a sandboxed frame served here with its own strict policy: no connections, no forms, no top navigation, no desk origin.
// Registered from app/server.js with two lines: the routes (outsideRoutes) and the frame pages (serveOutside).
//   GET  /api/outside/rest          the rest screen: choice, minutes, ready, its download, the facts read about it
//   POST /api/outside/rest          { screen: 'off' | 'clock' | 'team' | 'mark' | 'garden', minutes }: choosing the garden before it is here asks to fetch it (Admin)
//   GET  /api/outside/rest/busy     { busy, line }: a model answering, a download running or Bench working (the rest screen waits)
//   GET  /api/outside/pen           the handwriting model: ready, its download, the facts read about it
//   POST /api/outside/pen/get       ask to fetch it (Admin)
//   GET  /api/outside/pen/model     the checked model file, for the Studio page to hand to its frame
//   GET  /outside/garden.html       the checked page, in its sandbox (no session: it holds nothing private)
//   GET  /outside/pen.html          the frame that runs the handwriting model, in its sandbox
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sendJson } from './modules.js';

const NS = 'core.outside';
/** Read and checked by the desk's makers on 8 Dec 2026. Sizes and fingerprints are of the files as fetched that day. */
export const PINS = Object.freeze({
  garden: Object.freeze({
    name: 'Abyssal Garden', author: 'Maksymilian Dendura', handle: 'Noniv', licence: 'MIT licence', source: 'github.com/Noniv/abyssal-garden',
    version: 'the version of 14 Nov 2026', read: '8 Dec 2026', kind: 'outside.rest',
    files: Object.freeze([Object.freeze({ url: 'https://raw.githubusercontent.com/Noniv/abyssal-garden/a596354eff400d458bc2aeb9bdf5e0a9734b2bcf/index.html', size: 99514, sha256: 'ac151ea4a84092e529b98ac21feedc7905c170a7959f6bd6d829ef1b85e56767', file: 'abyssal-garden.html' })]),
    allowHosts: Object.freeze(['raw.githubusercontent.com']),
  }),
  pen: Object.freeze({
    name: 'PenGPT handwriting model', author: 'Sam Greydanus', handle: 'greydanus', licence: 'Apache-2.0 licence', source: 'github.com/greydanus/pengpt',
    version: 'the program of 7 Dec 2026 and the model released on 16 Nov 2026', read: '8 Dec 2026', kind: 'outside.pen',
    files: Object.freeze([
      Object.freeze({ url: 'https://raw.githubusercontent.com/greydanus/pengpt/3b611110c65ad7f21615b300d90c86b83c5ac494/web/index.html', size: 44990, sha256: 'f135e76602c9d65e94c8dea1d0a81f555b5b112becd62d4ba35650506102e635', file: 'pengpt-index.html' }),
      Object.freeze({ url: 'https://github.com/greydanus/pengpt/releases/download/models-2026-11-16/hand.npz', size: 5800624, sha256: '4470544dc428d1da41a7c5c6096652556b1dc6afc4c87d1ccd1ee62716153514', file: 'pengpt-hand.npz' }),
    ]),
    allowHosts: Object.freeze(['raw.githubusercontent.com', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']),
  }),
});
export const REST_MINUTES = Object.freeze([2, 5, 10, 15, 30, 60]);
/** The rest screen choices: Off, the three drawn by the desk's own code (no download), and the downloaded garden. */
export const REST_SCREENS = Object.freeze(['off', 'clock', 'team', 'mark', 'garden']);

/** What the page does, as read in its file on 8 Dec 2026 (said on screen, so the owner knows what he lets in). */
const READ_NOTES = Object.freeze({
  garden: 'Read in full on 8 Dec 2026: it draws with WebGPU and plays sound made in the page; it keeps its detail level in the browser\'s storage, which this frame does not have; it has two links, to its GitHub page and to the author\'s Ko-fi page, which this frame cannot open. It calls no address and loads no other code.',
  pen: 'Read on 8 Dec 2026: the program runs the model in the browser with no server; it fetches the model file and keeps it in the browser\'s cache. Here the desk hands it the checked file instead, and its frame can reach no address.',
});

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const cspHash = (text) => `'sha256-${crypto.createHash('sha256').update(text, 'utf8').digest('base64')}'`;

/** The rest screen's own small script, added after the page's own: it presses "Dive in" once the scene is built (no
 *  sound starts: the frame never gets a click from the owner), moves to the next of the page's six viewpoints every
 *  40 s, and tells the desk only one word, "running" or "failed" (the page shows an error, or is not built in 2 minutes),
 *  so the desk closes a rest screen that could not start instead of showing an error. */
export const GARDEN_HELPER = "(()=>{let n=0,said='';const tell=(s)=>{if(s!==said){said=s;parent.postMessage({rest:s},'*')}};const bad=()=>/(^| )e( |$)/.test(document.body.className);const go=()=>{if(bad())return tell('failed');const d=document.getElementById('d');if(d&&document.body.className==='m'){d.click();return tell('running')}if(++n<240)setTimeout(go,500);else tell('failed')};setTimeout(go,500);setInterval(()=>{if(bad())tell('failed')},2000);let v=0;setInterval(()=>{v=v%6+1;const o={code:'Digit'+v,key:String(v),bubbles:true};dispatchEvent(new KeyboardEvent('keydown',o));dispatchEvent(new KeyboardEvent('keyup',o))},40000)})()";

/** The page's one inline script, exactly as in the file (for the policy's hash); null when the file is not the one read. */
export function gardenScript(html) {
  const all = [...String(html).matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (all.length !== 1 || /<script[^>]*\ssrc=/i.test(html)) return null;
  return all[0][1];
}
/** The garden page with the helper added before </body>, and the policy that lets exactly those two scripts run. */
export function gardenFrame(html) {
  const own = gardenScript(html); if (own == null) return null;
  const at = html.lastIndexOf('</body>'); if (at < 0) return null;
  const body = html.slice(0, at) + '<script>' + GARDEN_HELPER + '</script>' + html.slice(at);
  const csp = `default-src 'none'; script-src ${cspHash(own)} ${cspHash(GARDEN_HELPER)}; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'; sandbox allow-scripts`;
  return { body, csp };
}

/** The PenGPT program's model code (its <script type="module" id="pen">), exactly as in the file; null if not found. */
export function penModule(html) {
  const m = /<script type="module" id="pen">([\s\S]*?)<\/script>/.exec(String(html));
  return m && /export class Pen\b/.test(m[1]) && /export async function npz\b/.test(m[1]) ? m[1] : null;
}
/** Run inside the worker, after the program's code: the desk's messages only (the model's bytes, then a note to write). */
export const PEN_WORKER = `
let pen = null;
self.onmessage = async ({ data: m }) => {
  try {
    if (m && m.kind === 'model') {
      pen = new Pen(await npz(m.bytes));
      let fast = true; await accelerate(pen).catch(() => { fast = false; });
      return postMessage({ kind: 'ready', hands: pen.writers.length, first: Math.max(0, pen.writers.indexOf('sam')), fast });
    }
    if (m && m.kind === 'write' && pen) {
      const writer = pen.writers[Math.max(0, Math.min(pen.writers.length - 1, m.hand | 0))] || '';
      const words = [], t0 = performance.now();
      for await (const p of pen.write(String(m.text || '').slice(0, 200), writer, Math.max(0, Math.min(0.7, +m.loose || 0)), null, m.seed | 0)) words.push(Array.from(p));
      return postMessage({ kind: 'words', id: m.id, words, ms: Math.round(performance.now() - t0) });
    }
  } catch (e) { postMessage({ kind: 'error', id: m && m.id, line: String(e && e.message || e).slice(0, 200) }); }
};`;
/** The frame page: the program's code as text, started as a classic worker in strict mode; messages pass only between it and the desk's page. */
export const PEN_GLUE = "(()=>{const code='\"use strict\";\\n'+document.getElementById('pen').textContent+document.getElementById('glue').textContent;let w=null;try{w=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})))}catch(e){parent.postMessage({kind:'error',line:'This browser cannot start the handwriting model.'},'*');return}w.onmessage=(e)=>parent.postMessage(e.data,'*');w.onerror=()=>parent.postMessage({kind:'error',line:'This browser cannot run the handwriting model.'},'*');addEventListener('message',(e)=>{if(e.source!==parent||!e.data||typeof e.data!=='object')return;const m=e.data;if(m.kind==='model'&&m.bytes instanceof ArrayBuffer)w.postMessage({kind:'model',bytes:m.bytes},[m.bytes]);else if(m.kind==='write')w.postMessage({kind:'write',id:m.id|0,text:String(m.text||''),hand:m.hand|0,loose:+m.loose||0,seed:m.seed|0})});parent.postMessage({kind:'frame'},'*')})()";
/** The frame runs the program's code as a classic worker, with the word "export" taken off the start of its lines (a
 *  sandboxed frame cannot start a module worker: Chrome refused even a one-line one, checked 8 Dec 2026). Nothing else
 *  in the code is changed. */
export function penFrame(html) {
  let mod = penModule(html); if (mod == null) return null;
  mod = mod.replace(/^export /gm, '');
  const body = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Handwriting</title>'
    + '<script type="text/plain" id="pen">' + mod + '</script><script type="text/plain" id="glue">' + PEN_WORKER + '</script>'
    + '<script>' + PEN_GLUE + '</script></html>';
  const csp = `default-src 'none'; script-src ${cspHash(PEN_GLUE)} 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'; sandbox allow-scripts`;
  return { body, csp };
}

const FRAME_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'permissions-policy': 'camera=(), microphone=(), geolocation=(), fullscreen=(), payment=(), usb=()' };

export class OutsidePages {
  /** pins: PINS (tests hand in stand-in pins served on loopback; the real ones are fetched only by the real check) */
  constructor({ storage, downloads, settings = null, pins = PINS, modules = null, localEngine = null }) {
    this.s = storage; this.dl = downloads; this.settings = settings; this.pins = pins; this.modules = modules; this.localEngine = localEngine;
    this.dir = path.join(storage.dataDir, 'outside');
    this.checked = new Map();   // file -> { mtime, size, ok }
  }
  fileOf(what, f) { return path.join(this.dir, what, path.basename(f.file)); }
  /** Every file of it is here and matches its fingerprint (checked again whenever the file changed on disk). */
  ready(what) {
    const p = this.pins[what];
    return p.files.every(f => {
      const file = this.fileOf(what, f); let st; try { st = fs.statSync(file); } catch { return false; }
      const c = this.checked.get(file); if (c && c.mtime === st.mtimeMs && c.size === st.size) return c.ok;
      let ok = false; try { ok = st.size === f.size && sha256(fs.readFileSync(file)) === f.sha256; } catch {}
      this.checked.set(file, { mtime: st.mtimeMs, size: st.size, ok });
      return ok;
    });
  }
  read(what, i = 0) { const f = this.pins[what].files[i]; return this.ready(what) ? fs.readFileSync(this.fileOf(what, f)) : null; }
  download(what) { const id = this.s.kvGet(NS, 'dl.' + what, null); const d = id ? this.dl.get(id) : null; return d ? this.dl.out(d) : null; }
  about(what) {
    const p = this.pins[what]; const size = p.files.reduce((n, f) => n + f.size, 0);
    return { name: p.name, author: p.author, handle: p.handle, licence: p.licence, source: p.source, version: p.version, read: p.read, size, notMadeHere: 'Not made by AP Desk.', whatItDoes: READ_NOTES[what] || '' };
  }
  /** Ask the owner (one approval card) to fetch it; the card names the size, licence, author, source and "Not made by AP Desk". */
  async fetchAsk(what) {
    if (this.ready(what)) return { ready: true, download: this.download(what) };
    const cur = this.download(what);
    if (cur && ['waiting', 'queued', 'running'].includes(cur.state)) return { ready: false, download: cur };
    const p = this.pins[what];
    const note = `${p.licence}. Made by ${p.author} (on GitHub: ${p.handle}), from ${p.source}, ${p.version}, read on ${p.read}. Not made by AP Desk.`;
    const files = p.files.map(f => ({ url: f.url, size: f.size, sha256: f.sha256, to: this.fileOf(what, f) }));
    const d = await this.dl.start({ title: what === 'garden' ? 'The rest screen Abyssal Garden' : 'The PenGPT handwriting model', ...(files.length > 1 ? { files } : files[0]), allowHosts: [...p.allowHosts], kind: p.kind, note });
    this.s.kvSet(NS, 'dl.' + what, d.id);
    return { ready: false, download: d };
  }
  rest() {
    const c = this.s.kvGet(NS, 'rest', null) || {};
    const minutes = REST_MINUTES.includes(c.minutes) ? c.minutes : 10;
    // no saved choice: the Clock (drawn by the desk itself, nothing to download); a saved Off or garden stays as chosen
    return { screen: REST_SCREENS.includes(c.screen) ? c.screen : 'clock', minutes, minuteChoices: REST_MINUTES, ready: this.ready('garden'), download: this.download('garden'), about: this.about('garden') };
  }
  setRest({ screen, minutes } = {}) {
    const cur = this.rest();
    const next = { screen: screen === undefined ? cur.screen : REST_SCREENS.includes(screen) ? screen : null, minutes: minutes === undefined ? cur.minutes : Number(minutes) };
    if (!next.screen) throw Object.assign(new Error('The rest screen is Off, Clock, Team at rest, Glass mark or Abyssal Garden.'), { status: 400 });
    if (!REST_MINUTES.includes(next.minutes)) throw Object.assign(new Error(`Pick ${REST_MINUTES.join(', ')} minutes.`), { status: 400 });
    this.s.kvSet(NS, 'rest', next);
    return this.rest();
  }
  /** Is the graphics card wanted for work right now? A reply being written, a model on this PC used in the last 30 s,
   *  a download running, or Bench working. Reads only. */
  busy() {
    const why = [];
    try { if (this.dl.summary().active > 0) why.push('a download is running'); } catch {}
    try {
      const since = new Date(Date.now() - 15 * 60000).toISOString();
      const live = (this.modules?.api?.('chat')?.messagesSince?.(since, 500) || []).some(m => m.role === 'assistant' && m.status === 'streaming');
      if (live) why.push('a reply is being written');
    } catch {}
    try { const le = this.localEngine?.(); if (le && le.proc && Date.now() - (le.lastUse || 0) < 30000) why.push('a model on this PC is answering'); } catch {}
    try { if (this.modules?.api?.('bench')?.current?.()) why.push('While away is working'); } catch {}
    return { busy: why.length > 0, line: why.length ? 'Waiting: ' + why.join(', ') + '.' : null };
  }
  /** The frame pages. Anything else under /outside/ is not found. */
  frame(name) {
    if (name === 'garden.html') { const b = this.read('garden'); return b ? gardenFrame(b.toString('utf8')) : null; }
    if (name === 'pen.html') { const b = this.read('pen', 0); return b ? penFrame(b.toString('utf8')) : null; }
    return null;
  }
}

/** GET /outside/<name>: the checked page in its sandbox, or a plain "not here" page. */
export function serveOutside(core, req, res, p) {
  const name = p.slice('/outside/'.length);
  const f = core.outside && /^[a-z]+\.html$/.test(name) ? core.outside.frame(name) : null;
  if (!f) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); return res.end('Not here yet: it has not been downloaded, or the saved file no longer matches.'); }
  res.writeHead(200, { ...FRAME_HEADERS, 'content-security-policy': f.csp });
  res.end(f.body);
}

/**
 * incognito(req): true when the request comes from a window in Incognito. These are house routes (served from the
 * keeper's space whatever the window), so Incognito is refused here by name: it remembers nothing, and both outside
 * things are fetched through the downloads door, which does not run in Incognito.
 */
export function outsideRoutes(core, { sessionOk, isKeeper, incognito = () => false }) {
  if (!core.outside) core.outside = new OutsidePages({ storage: core.storage, downloads: core.downloads, settings: core.settings, modules: core.modules, localEngine: () => core.localEngine });
  const o = () => core.outside;
  core.serveOutside = (req, res, p) => serveOutside(core, req, res, p);
  const answer = async (res, fn) => { try { sendJson(res, await fn()); } catch (e) { sendJson(res, { error: String(e?.message || e), code: e?.code || undefined }, e?.status || 400); } };
  const admin = (req, res) => { if (isKeeper(req)) return true; sendJson(res, { error: sessionOk(req) ? 'Only the Admin of this PC can download this.' : 'Only the owner can do this, from the desk window.' }, 403); return false; };
  const noIncognito = (req, res, line) => { if (!incognito(req)) return true; sendJson(res, { error: line, code: 'incognito' }, 403); return false; };
  const owner = (req, res) => { if (sessionOk(req)) return true; sendJson(res, { error: 'Only the owner can do this, from the desk window.' }, 403); return false; };
  return {
    'GET /api/outside/rest': (req, res) => sendJson(res, o().rest()),
    'POST /api/outside/rest': (req, res, { body }) => owner(req, res) && noIncognito(req, res, 'The rest screen is not changed in Incognito: it remembers nothing, and downloads do not run there.') && answer(res, async () => {
      const wantsGarden = body?.screen === 'garden' && !o().ready('garden');
      if (wantsGarden && !isKeeper(req)) throw Object.assign(new Error('Only the Admin of this PC can download the rest screen.'), { status: 403 });
      o().setRest({ screen: body?.screen, minutes: body?.minutes });
      if (wantsGarden) await o().fetchAsk('garden');
      return o().rest();
    }),
    'GET /api/outside/rest/busy': (req, res) => sendJson(res, o().busy()),
    'GET /api/outside/pen': (req, res) => sendJson(res, { ready: o().ready('pen'), download: o().download('pen'), about: o().about('pen') }),
    'POST /api/outside/pen/get': (req, res) => admin(req, res) && noIncognito(req, res, 'Downloads do not run in Incognito.') && answer(res, async () => { await o().fetchAsk('pen'); return { ready: o().ready('pen'), download: o().download('pen'), about: o().about('pen') }; }),
    'GET /api/outside/pen/model': (req, res) => {
      const b = o().read('pen', 1);
      if (!b) return sendJson(res, { error: 'The handwriting model is not here yet.' }, 404);
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-length': String(b.length) });
      res.end(b);
    },
  };
}
