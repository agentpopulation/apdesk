// Offline is held inside the desk process, not only in the browser.
// While a desk is Offline, every fetch from this process is refused unless it goes to a local model server
// the owner set up (Ollama, a LAN model node) or to the desk itself. A router or search engine on this PC is
// NOT local for this purpose: it forwards to the internet.
import { otherSpace } from './space-context.js';
const desks = new Set();
let installed = false;

function install() {
  if (installed) return; installed = true;
  const real = globalThis.fetch;
  globalThis.fetch = function guardedFetch(input, init) {
    let url = null;
    try { url = new URL(typeof input === 'string' ? input : (input && input.url) || String(input)); } catch { return real.call(this, input, init); }
    for (const d of desks) {
      let blocked = false;
      try { blocked = d.isOffline() && !d.allows(url); } catch { blocked = false; }
      if (blocked) {
        try { d.onRefused?.(url); } catch {}
        return Promise.reject(Object.assign(new Error(`The desk is offline, so ${url.hostname} was not called.` + (isLocalAddress(url.href) ? '' : ' It is not on this PC or your own network.')), { code: 'offline' }));
      }
    }
    // an allowed local address must not hand the call on to an outside one while Offline
    for (const d of desks) { let off = false; try { off = d.isOffline(); } catch {} if (off && !(init && init.redirect)) { init = { ...(init || {}), redirect: 'error' }; break; } }
    const space = otherSpace();   // the call is counted in the space that made it
    return byteSinks.size ? real.call(this, input, init).then((res) => counted(url, init, res, space)) : real.call(this, input, init);
  };
}

// Data use: what the desk itself sends and receives, per host. The Network module registers a sink; nothing else changes.
// A sink hears only the calls made in its own space (contracts/PEOPLE.md); the main space also hears calls made outside every space.
const byteSinks = new Set();
/** fn(host, sentBytes, receivedBytes) for every outbound call made in the caller's space. Returns a function that removes it. */
export function onOutboundBytes(fn) { const sink = { fn, space: otherSpace() }; byteSinks.add(sink); return () => byteSinks.delete(sink); }
function bodySize(b) {
  if (b == null) return 0;
  if (typeof b === 'string') return Buffer.byteLength(b);
  if (b instanceof ArrayBuffer || ArrayBuffer.isView(b)) return b.byteLength;
  if (b instanceof URLSearchParams) return Buffer.byteLength(String(b));
  if (typeof Blob !== 'undefined' && b instanceof Blob) return b.size;
  return 0;                                   // a stream or form: not counted
}
function counted(url, init, res, space = null) {
  const host = url.hostname.toLowerCase();
  const sent = bodySize(init && init.body) + url.href.length;
  let told = false;
  const tell = (received) => { if (told) return; told = true; for (const s of byteSinks) { if (s.space !== space) continue; try { s.fn(host, sent, received); } catch {} } };
  if (!res.body || [101, 103, 204, 205, 304].includes(res.status)) { tell(0); return res; }
  let n = 0;
  const body = res.body.pipeThrough(new TransformStream({ transform(chunk, c) { n += chunk.byteLength; c.enqueue(chunk); }, flush() { tell(n); }, cancel() { tell(n); } }));
  const out = new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  for (const k of ['url', 'redirected', 'type']) Object.defineProperty(out, k, { value: res[k] });
  return out;
}

/** Register a desk: { isOffline(), allows(URL), onRefused?(URL) }. Returns a function that removes it. */
export function guardOutbound(desk) { desks.add(desk); install(); return () => desks.delete(desk); }

// localhost, 127.0.0.1 and ::1 are the same PC: compare them as one host
const LOOP = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
export const hostKey = (u) => { try { const x = new URL(String(u)); const h = LOOP.has(x.hostname) ? 'loopback' : x.hostname.toLowerCase(); return `${x.protocol}//${h}:${x.port || (x.protocol === 'https:' ? 443 : 80)}`; } catch { return null; } };
const origin = hostKey;

// The desk's own local engine (llama-server, started by the desk on a loopback port it picked). Only loopback http
// addresses are accepted here: the engine never forwards anything online.
const localEngines = new Set();
/** Register the local engine's address while it runs. Returns a function that removes it. */
export function allowLocalEngine(url) {
  let u; try { u = new URL(String(url)); } catch { throw new Error('Not an address'); }
  if (u.protocol !== 'http:' || !LOOP.has(u.hostname) || !u.port) throw new Error('Only a loopback address can be a local engine.');
  const k = hostKey(u.href); localEngines.add(k);
  return () => localEngines.delete(k);
}

// Addresses that answered as a model gateway when the model door asked who they are (/api/hello): such a program may pass
// a call on to an online key, so it is never local while Offline. An address that answers clearly as something else leaves
// the set; one that does not answer, or answers busy, keeps what was known (the model door decides which answer is clear).
const gateways = new Map();   // address -> the name it gave
/** The port such a gateway listens on by default (contracts/MODEL-DOOR.md): a LAN node there is one without asking. */
export const GATEWAY_PORT = 3425;
const onGatewayPort = (u) => { try { return Number(new URL(String(u)).port) === GATEWAY_PORT; } catch { return false; } };
/** The model door's clear answer for one address: the name a gateway gave, or null when it answered as something else. */
export function gatewayFound(url, name) { const k = hostKey(url); if (!k) return; if (name) gateways.set(k, String(name)); else gateways.delete(k); }
/** The name of the gateway last known at this address, or null. */
export function knownGateway(url) { const k = hostKey(url); return (k && gateways.get(k)) || null; }

/** What counts as local while Offline, in the words the pages show when an address is not. */
export const LOCAL_WORDS = 'Local means this PC, an address on your own network (10.x, 172.16 to 172.31, 192.168.x, 169.254.x, 100.64 to 100.127 used by mesh VPNs, or fc00:: to fdff:: and fe80::), or a local name such as nas, nas.local, .lan, .home, .home.arpa, .internal, .localdomain, .ts.net or .fritz.box.';
const LOCAL_SUFFIX = /\.(local|lan|home|home\.arpa|internal|localdomain|ts\.net|fritz\.box)$/;
const privateV4 = (a, b) => a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
/** True for an address on this PC or the owner's own network: loopback, a private, link-local or carrier-grade (mesh VPN)
 *  address, an IPv4 one written as IPv6, or a plain local name (one word, or one of the home and VPN endings above).
 *  Anything else is on the internet. */
export function isLocalAddress(u) {
  let x; try { x = new URL(String(u)); } catch { return false; }
  const host = x.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (LOOP.has(host) || LOOP.has(x.hostname)) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) return privateV4(Number(v4[1]), Number(v4[2]));
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);   // ::ffff:192.168.1.5, as the address parser writes it
  if (mapped) { const hi = parseInt(mapped[1], 16); return privateV4(hi >> 8, hi & 255); }
  if (host.includes(':')) return /^(fc|fd|fe8|fe9|fea|feb)/.test(host) || host === '::1';
  return !host.includes('.') || LOCAL_SUFFIX.test(host);
}

/** The addresses a desk may still call while Offline: itself, Ollama, the desk's local engine, and the owner's LAN model
 *  nodes, each only when it is on this PC or the owner's own network: an outside address set as Ollama or a node does not
 *  open a way out while Offline, and neither does one that answered as a model gateway. */
export function offlineAllowList({ settings, port }) {
  const list = new Set(localEngines);
  if (port()) list.add(hostKey(`http://127.0.0.1:${port()}`));
  const local = (u) => isLocalAddress(u) && !gateways.has(origin(u)) ? origin(u) : null;
  const o = local(settings.get('ollama.baseUrl')); if (o) list.add(o);
  for (const n of settings.get('network.lanNodes') || []) { const x = !onGatewayPort(n && n.baseUrl) && local(n && n.baseUrl); if (x) list.add(x); }
  return list;
}
