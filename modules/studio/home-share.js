// Share a built site at home: the owner picks one network adapter by name and address, looks at a snapshot of the
// site's plain files (each with its sha256), and only then a small listener serves that snapshot on that one address.
// Nothing from the URL becomes a path: the request is looked up in the snapshot's list. A file that changed since the
// share is not served. Every response forbids scripts. It stops on his switch, Panic, desk stop, module off, a rebuild,
// or when that adapter's address changes or goes away. Nothing is kept as "on" across a restart.
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { isLocalAddress } from '../../app/core/offline.js';

export const SHARE_CSP = "default-src 'self'; script-src 'none'; connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'";
export const MAX_FILES = 500;
export const MAX_BYTES = 50 * 1024 * 1024;
export const MAX_SITES = 3;
const TYPES = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' };
const TEXT = new Set(['.html', '.htm', '.css', '.txt', '.json', '.svg']);
const HEAD = { 'content-security-policy': SHARE_CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' };
export const WHY = { hidden: 'A hidden file', link: 'Reached through a link', script: 'A script', runs: 'A page with a script', kind: 'Not a page, picture, sound or font', other: 'Not a plain file' };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** Test seams: the adapters and the ports. A real desk uses this PC's adapters and the desk's port + 10 to + 12. */
export const seams = { interfaces: () => os.networkInterfaces(), ports: null, watchMs: 30_000 };

const privateV4 = (a) => { const [x, y] = String(a).split('.').map(Number); return x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || x === 127; };
/** Every home-network IPv4 address of this PC, with its adapter's name, in the order the system lists them. Never picks one. */
export function adapters(ifaces = seams.interfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(ifaces || {})) for (const a of list || []) {
    if (a.internal || (a.family !== 'IPv4' && a.family !== 4) || !privateV4(a.address)) continue;
    out.push({ name, address: String(a.address) });
  }
  return out;
}

/** The plain files of a site folder that may be served, each with its hash, and what is left out with the reason. */
export function snapshot(dir) {
  const root = fs.realpathSync(dir);
  const files = []; const left = []; let bytes = 0;
  const walk = (abs, rel) => {
    for (const e of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? rel + '/' + e.name : e.name; const p = path.join(abs, e.name);
      const st = fs.lstatSync(p);
      if (e.name.startsWith('.')) { left.push({ path: r, why: WHY.hidden }); continue; }
      if (st.isSymbolicLink()) { left.push({ path: r, why: WHY.link }); continue; }
      if (st.isDirectory()) { walk(p, r); continue; }
      if (!st.isFile() || st.nlink > 1) { left.push({ path: r, why: WHY.other }); continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (ext === '.js' || ext === '.mjs') { left.push({ path: r, why: WHY.script }); continue; }
      if (!TYPES[ext]) { left.push({ path: r, why: WHY.kind }); continue; }
      if (files.length >= MAX_FILES || (bytes += st.size) > MAX_BYTES) throw Object.assign(new Error(`Too large to share (limit ${MAX_BYTES / 1048576} MB and ${MAX_FILES} files).`), { status: 413 });
      const data = fs.readFileSync(p);
      if ((ext === '.html' || ext === '.htm') && /<script[\s>/]/i.test(data.toString('utf8'))) { left.push({ path: r, why: WHY.runs }); continue; }
      files.push({ path: r, size: st.size, sha256: sha(data), text: TEXT.has(ext) ? data.toString('utf8') : null });
    }
  };
  walk(root, '');
  const look = sha(JSON.stringify(files.map((f) => [f.path, f.sha256])));
  return { root, files, left, look };
}

/** Serve one snapshot on one address. -> { host, port, close() } */
export async function serveSnapshot({ snap, host, ports = [0] }) {
  if (!host || host === '0.0.0.0' || host === '::' || !adapters({ x: [{ address: host, family: 'IPv4' }] }).length) throw Object.assign(new Error('Pick one home network adapter.'), { status: 400 });
  const map = new Map(snap.files.map((f) => [f.path, f]));
  let self = '';
  const handle = (req, res) => {
    if (String(req.headers.host || '').toLowerCase() !== self) { res.writeHead(403, HEAD); return res.end(); }
    const from = String(req.socket.remoteAddress || '');
    if (!isLocalAddress(`http://${from.includes(':') ? `[${from}]` : from}/`)) { res.writeHead(403, HEAD); return res.end(); }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { ...HEAD, allow: 'GET, HEAD' }); return res.end(); }
    let key = String(req.url || '/').split(/[?#]/)[0];
    try { key = decodeURIComponent(key); } catch { key = ''; }
    key = key.replace(/^\//, ''); if (key === '' || key.endsWith('/')) key += 'index.html';
    const f = map.get(key);
    let data = null;
    if (f) {
      // read again from the folder, with no link on the way, and only while it still matches its hash
      let p = snap.root; let ok = true;
      for (const part of key.split('/')) { p = path.join(p, part); try { if (fs.lstatSync(p).isSymbolicLink()) { ok = false; break; } } catch { ok = false; break; } }
      if (ok) { try { data = fs.readFileSync(p); } catch { data = null; } }
      if (data && sha(data) !== f.sha256) data = null;
    }
    if (!data) { res.writeHead(404, { ...HEAD, 'content-type': 'text/plain; charset=utf-8' }); return res.end(req.method === 'HEAD' ? undefined : (f ? 'Changed since it was shared.' : 'Not found')); }
    res.writeHead(200, { ...HEAD, 'content-type': TYPES[path.extname(key).toLowerCase()], 'content-length': data.length });
    res.end(req.method === 'HEAD' ? undefined : data);
  };
  const s = http.createServer(handle);
  s.headersTimeout = 10_000; s.requestTimeout = 10_000; s.maxConnections = 40;
  let last;
  for (const want of ports) {
    try { await new Promise((resolve, reject) => { s.once('error', reject); s.listen(want, host, () => { s.off('error', reject); resolve(); }); }); last = null; break; }
    catch (e) { last = e; }
  }
  if (last || !s.listening) throw Object.assign(new Error('No free port to share on.'), { status: 409 });
  const port = s.address().port; self = `${host}:${port}`;
  return { host: s.address().address, port, close: () => new Promise((r) => { s.close(() => r()); s.closeAllConnections(); }) };
}

/** The Studio side: owner routes call these. ctx: the module's context; siteDir(name) -> folder. */
export function homeShare(ctx, { siteDir }) {
  const shared = new Map();   // site -> { host, port, adapter, at, files, close }
  const view = () => [...shared.entries()].map(([site, s]) => ({ site, adapter: s.adapter, address: s.host, port: s.port, url: `http://${s.host}:${s.port}/`, at: s.at, files: s.files }));
  const look = async (site) => {
    const snap = snapshot(siteDir(site));
    const scan = ctx.modules.api('store')?.scan;
    let hits = []; let scanned = false; let scanNote = null;
    if (typeof scan === 'function') {
      try { hits = ((await scan({ files: snap.files.filter((f) => f.text != null).map((f) => ({ path: f.path, text: f.text })) }))?.hits || []).map((h) => ({ file: h.file, kind: h.kind, line: h.line, text: h.text })); scanned = true; }
      catch (e) { scanned = false; if (e?.status === 413) scanNote = 'Too large for the key check (5 MB of text).'; }
    }
    return { snap, out: { files: snap.files.map((f) => ({ path: f.path, size: f.size })), left: snap.left, hits, scanned, scanNote, needsTick: !scanned || hits.length > 0, look: snap.look, adapters: adapters() } };
  };
  const stop = async (site, why) => {
    const s = shared.get(site); if (!s) return false;
    shared.delete(site); await s.close();
    ctx.activity(`Stopped sharing ${site} at home`, why || null);
    ctx.events.emit('studio', { share: site, on: false });
    return true;
  };
  const stopAll = async (why) => { for (const site of [...shared.keys()]) await stop(site, why); };
  let ended = false;
  const pending = new Set();   // sites whose start is still under way: a second press does not start a second listener
  const halted = () => Object.assign(new Error('Everything is stopped. Press Resume first.'), { status: 409, code: 'halted' });
  async function start(site, { adapter, address, look: want, tick } = {}) {
    if (shared.has(site)) return view().find((x) => x.site === site);
    if (pending.has(site)) throw Object.assign(new Error('This site is already being shared.'), { status: 409, code: 'busy' });
    if (shared.size + pending.size >= MAX_SITES) throw Object.assign(new Error(`At most ${MAX_SITES} sites at a time. Stop one first.`), { status: 409 });
    const pick = adapters().find((a) => a.name === adapter && a.address === address);
    if (!pick) throw Object.assign(new Error('Pick a home network adapter from the list.'), { status: 409, code: 'adapter' });
    pending.add(site);
    try {
      const { snap, out } = await look(site);
      if (ctx.panic.halted) throw halted();
      if (!want || want !== snap.look) throw Object.assign(new Error('The files changed since you looked. Look again.'), { status: 409, code: 'changed' });
      if (!snap.files.some((f) => f.path === 'index.html')) throw Object.assign(new Error('This site has no index.html to share.'), { status: 409 });
      if (out.needsTick && tick !== true) throw Object.assign(new Error(out.scanned ? 'Some files hold a saved key or your details. Tick to share anyway.' : `${out.scanNote || 'The key check is off.'} Tick to share anyway.`), { status: 409, code: 'needs_tick', hits: out.hits });
      const base = Number(ctx.port) || 0;
      const ports = seams.ports || (base ? [base + 10, base + 11, base + 12] : [0]);
      const s = await serveSnapshot({ snap, host: pick.address, ports });
      if (ctx.panic.halted || ended) { await s.close(); throw halted(); }   // Panic or module off came while it was starting
      shared.set(site, { ...s, adapter: pick.name, at: new Date().toISOString(), files: snap.files.length });
      ctx.activity(`Shared ${site} at home`, `On ${pick.name}, ${snap.files.length} files`);
      ctx.events.emit('studio', { share: site, on: true });
      return view().find((x) => x.site === site);
    } finally { pending.delete(site); }
  }
  /** Stop every share whose adapter no longer has its address. */
  async function check() {
    const now = adapters();
    for (const [site, s] of [...shared.entries()]) if (!now.some((a) => a.name === s.adapter && a.address === s.host)) await stop(site, 'The network address changed.');
  }
  const timer = setInterval(() => { check().catch(() => {}); }, seams.watchMs); timer.unref?.();
  const offPanic = ctx.panic.onStop(() => stopAll('Panic'));
  return { view, look: async (site) => (await look(site)).out, start, stop, stopAll, check,
    async close() { ended = true; clearInterval(timer); offPanic?.(); await stopAll(); } };
}
