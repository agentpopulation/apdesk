// The connection for a page read for an agent. The name is looked up here, every address it answers is checked, and the
// connection goes to exactly the address checked: a name that points at this PC, the home network or a cloud metadata
// address is refused, also when it answers differently the second time. A failed look-up is a refusal, not a pass.
// Used only for agent-facing page reads (ctx.fetch with publicOnly); calls to a model server on this PC or the LAN do not
// come here. Redirects are never followed here: the reader checks each hop and asks again.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import dns from 'node:dns';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { privateHost } from './guard.js';

const refuse = (host, address) => Object.assign(new Error(address
  ? `${host} points at ${address}, which is on this computer or the local network; not read.`
  : `The address of ${host} could not be checked, so the desk did not connect to it.`), { code: address ? 'private' : 'unchecked' });

/** A look-up for net.connect that refuses the whole name when any address it answers is private (IPv4, IPv6, IPv4-mapped). */
export function publicLookup(lookup = dns.lookup, publicAddr = null, port = 0) {
  return (host, opts, cb) => {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    if (typeof opts === 'number') opts = { family: opts };
    lookup(host, { ...opts, all: true }, (e, addrs) => {
      if (e || !addrs?.length) return cb(refuse(host));
      const list = addrs.map((a) => (typeof a === 'string' ? { address: a, family: net.isIP(a) } : a));
      const bad = list.find((a) => privateHost(a.address) && !publicAddr?.(a.address, port));
      if (bad) return cb(refuse(host, bad.address));
      if (opts.all) return cb(null, list);
      cb(null, list[0].address, list[0].family);
    });
  };
}

export const REFUSED = new Set(['private', 'unchecked']);
const NULL_BODY = new Set([101, 204, 205, 304]);

/**
 * fetch-shaped: publicFetch(url, { method, headers, body, signal }) -> Promise<Response>. Answers redirects as they are
 * (like redirect: 'manual', with the location header readable). gzip, deflate and br are undone as fetch does.
 * For tests only, set in code (ctx.fetch passes neither): lookup (a stand-in for dns.lookup, callback style) and
 * publicAddr(address, port) (a stand-in site on loopback that plays a public one).
 */
export function publicFetch(url, init = {}, { lookup, publicAddr = null } = {}) {
  const u = new URL(String(url));
  const signal = init.signal || null;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    if (!/^https?:$/.test(u.protocol)) return reject(Object.assign(new Error('Only http and https pages can be read.'), { code: 'bad_url' }));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (privateHost(host)) return reject(Object.assign(new Error('Pages on this computer or the local network are not read by agents.'), { code: 'private' }));   // a literal is not looked up
    const headers = {};
    new Headers(init.headers || {}).forEach((v, k) => { headers[k] = v; });
    headers['accept-encoding'] ??= 'gzip, deflate, br';
    const body = init.body == null ? null : typeof init.body === 'string' || init.body instanceof Uint8Array ? init.body : null;
    if (init.body != null && body == null) return reject(new TypeError('publicFetch sends only a text or bytes body.'));
    const mod = u.protocol === 'https:' ? https : http;
    let req = null; let res = null;
    const onAbort = () => { const r = signal.reason; res?.destroy(r); req?.destroy(r); reject(r); };
    signal?.addEventListener('abort', onAbort, { once: true });
    const done = () => signal?.removeEventListener('abort', onAbort);
    req = mod.request({
      protocol: u.protocol, hostname: host, port: u.port || undefined, path: u.pathname + u.search, method: init.method || 'GET',
      headers, agent: false, lookup: publicLookup(lookup, publicAddr, Number(u.port) || (u.protocol === 'https:' ? 443 : 80)), servername: net.isIP(host) ? undefined : host,
    }, (r) => {
      res = r;
      const h = new Headers();
      for (let i = 0; i < r.rawHeaders.length; i += 2) { try { h.append(r.rawHeaders[i], r.rawHeaders[i + 1]); } catch {} }
      const enc = String(r.headers['content-encoding'] || '').trim().toLowerCase();
      let stream = r;
      if (enc === 'gzip' || enc === 'x-gzip') stream = r.pipe(zlib.createGunzip());
      else if (enc === 'deflate') stream = r.pipe(zlib.createInflate());
      else if (enc === 'br') stream = r.pipe(zlib.createBrotliDecompress());
      if (stream !== r) { r.on('error', (e) => stream.destroy(e)); stream.on('close', () => r.destroy()); }
      r.on('close', done);
      const empty = NULL_BODY.has(r.statusCode) || init.method === 'HEAD';
      try { resolve(new Response(empty ? null : Readable.toWeb(stream), { status: r.statusCode, statusText: r.statusMessage || '', headers: h })); }
      catch (e) { r.destroy(); done(); reject(Object.assign(new TypeError('fetch failed'), { cause: e })); }
    });
    req.on('error', (e) => { done(); reject(signal?.aborted ? signal.reason : REFUSED.has(e.code) ? e : Object.assign(new TypeError('fetch failed'), { cause: e })); });
    req.end(body ?? undefined);
  });
}
