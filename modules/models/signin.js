// Provider account sign-in, for a maker that officially offers it to outside apps (providers.json `signIn`, kind 'pkce').
// Authorization code with PKCE S256 and a one-shot callback on loopback: no client id, no secret, no password seen here.
// The result is an ordinary key, handed once to onDone for the key store; it is never logged, kept here or shown.
// One flow at a time. Offline and Panic refuse and end it; the exchange goes through the fetch given (so Offline applies).
// Errors keep only a cleaned code and an HTTP status: the maker's answer body reaches no log, result or page.
import http from 'node:http';
import crypto from 'node:crypto';

/** Key stores that seal a saved key at rest (core/seal.js keyDoor().where). 'data' and 'memory' keep it open; 'closed' cannot save. */
export const SEALING = Object.freeze(new Set(['windows', 'keychain', 'secret-tool', 'file']));
const WAIT_MS = 10 * 60 * 1000;          // the maker's code lives ten minutes; the listener no longer
const EXCHANGE_MS = 30 * 1000;
const LOOP = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Every outcome in one plain sentence, by code. */
export const SAY = Object.freeze({
  no_signin: 'This provider offers no sign-in. Add a key instead.',
  not_sealed: 'Sign-in needs a key store that locks keys on this PC. Add a key by hand instead.',
  offline: 'The desk is offline. Signing in needs the internet.',
  halted: 'Everything is stopped. Press Resume first.',
  expired: 'The sign-in ran out of time. Press Sign in again.',
  replaced: 'A newer sign-in took its place.',
  stopped: 'Sign-in cancelled. Nothing was added.',
  declined: 'The sign-in was turned down, so nothing was added.',
  refused: 'The provider refused the sign-in. Press Sign in again.',
  unreachable: 'The provider could not be reached. Check the internet and press Sign in again.',
  no_key: 'The provider sent no key. Press Sign in again.',
  not_saved: 'The key could not be saved.',
  page_ok: 'Signed in. You can close this tab.',
  page_failed: 'Sign-in did not finish. Go back to the desk.',
});

const fail = (code, extra = {}) => Object.assign(new Error(SAY[code]), { code }, extra);
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The PKCE S256 challenge of a verifier. */
export const challengeOf = (verifier) => b64url(crypto.createHash('sha256').update(String(verifier)).digest());
/** A fresh verifier (64 random bytes, base64url) and its challenge. */
export function pkcePair() { const verifier = b64url(crypto.randomBytes(64)); return { verifier, challenge: challengeOf(verifier) }; }
/** Constant-time state check; a different length or a missing value is simply false. */
export function sameState(want, got) {
  if (typeof want !== 'string' || typeof got !== 'string' || !want) return false;
  const a = Buffer.from(want); const b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
/** True only for a key store that seals. */
export const sealsKeys = (where) => SEALING.has(where);

/** The maker's sign-in address. The cap goes as `limit` (in the provider's currency, dollars for OpenRouter) only when it is above 0 and below 1,000,000. */
export function authAddress({ authUrl, callback, challenge, limit }) {
  const u = new URL(authUrl);
  u.searchParams.set('callback_url', callback);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 'S256');
  const n = typeof limit === 'number' ? Math.round(limit * 100) / 100 : NaN;
  if (Number.isFinite(n) && n > 0 && n < 1e6) u.searchParams.set('limit', String(n));
  return u.href;
}

function goodUrl(s) {
  let u; try { u = new URL(String(s)); } catch { return false; }
  return u.protocol === 'https:' || (u.protocol === 'http:' && LOOP.has(u.hostname));   // plain http only on this PC
}
const validSignIn = (s) => !!s && s.kind === 'pkce' && goodUrl(s.authUrl) && goodUrl(s.exchangeUrl);

let current = null;
/** Ends the waiting flow, if any (Panic, sign-out, a closing desk). */
export function stopSignIn(code = 'stopped') { current?.end({ ok: false, code }); }

/**
 * startSignIn({ provider, signIn, fetch, limit, signal, onDone, keyStore, isOffline, isHalted, log, timeoutMs })
 *   -> Promise<{ url, state, stop() }>. Open `url` in the person's browser; the flow then waits for the maker's callback.
 * onDone is called exactly once: { ok: true, provider, key } (save it, e.g. ctx.model.keys.add(provider, key, label, { via: 'signin' }))
 * or { ok: false, provider, code[, status] } with code in SAY. Throws (with .code) for no_signin, not_sealed, offline, halted.
 * keyStore is core.model.keysKept().where; anything but a sealing store refuses. signal aborts on Panic.
 */
export async function startSignIn({ provider, signIn, fetch, limit = null, signal = null, onDone = () => {}, keyStore, isOffline = () => false, isHalted = () => false, log = () => {}, timeoutMs = WAIT_MS }) {
  if (!validSignIn(signIn)) throw fail('no_signin');
  if (!sealsKeys(keyStore)) throw fail('not_sealed');
  if (signal?.aborted || isHalted()) throw fail('halted');
  if (isOffline()) throw fail('offline');
  stopSignIn('replaced');

  let { verifier, challenge } = pkcePair();   // the verifier lives in this closure only
  const state = b64url(crypto.randomBytes(32));
  const host = signIn.callbackHost === 'localhost' ? 'localhost' : '127.0.0.1';
  const ac = new AbortController();
  const servers = [];
  let ended = false; let taken = false; let timer = null;
  const onAbort = () => flow.end({ ok: false, code: 'halted' });

  const flow = {
    end(result, { quiet = false } = {}) {
      if (ended) return;
      ended = true; verifier = null;
      clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); ac.abort();
      for (const s of servers) { s.close(); s.closeIdleConnections?.(); }
      if (current === flow) current = null;
      log('provider sign-in', String(provider), result.ok ? 'done' : result.code);
      if (!quiet) { try { onDone({ ...result, provider }); } catch {} }
    },
  };

  async function exchange(code) {
    let r;
    try {
      r = await fetch(signIn.exchangeUrl, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }), signal: AbortSignal.any([ac.signal, AbortSignal.timeout(EXCHANGE_MS)]) });
    } catch (e) {
      if (e?.code === 'offline' || e?.code === 'halted') return { ok: false, code: e.code };
      return { ok: false, code: ended ? 'stopped' : 'unreachable' };
    }
    const status = Number(r.status) || 0;
    if (!r.ok) { try { await r.body?.cancel?.(); } catch {} return { ok: false, code: 'refused', status }; }
    let j = null; try { j = await r.json(); } catch {}
    const key = j && typeof j.key === 'string' ? j.key.trim() : '';
    if (!/^[\x21-\x7e]{8,512}$/.test(key)) return { ok: false, code: 'no_key' };
    return { ok: true, key };
  }

  async function handle(req, res) {
    const answer = (status, text, after) => { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); res.end(text, after); };
    let u; try { u = new URL(req.url, 'http://loopback'); } catch { return answer(404, ''); }
    const got = u.pathname.startsWith('/callback/') ? u.pathname.slice('/callback/'.length) : null;
    if (ended || taken || req.method !== 'GET' || !sameState(state, got)) return answer(404, '');   // junk does not end the flow
    taken = true;
    const done = () => { for (const s of servers) s.closeAllConnections?.(); };
    const code = u.searchParams.get('code');
    let result;
    if (!code) result = { ok: false, code: 'declined' };
    else if (signal?.aborted || isHalted()) result = { ok: false, code: 'halted' };
    else if (isOffline()) result = { ok: false, code: 'offline' };
    else result = await exchange(code);
    if (ended) return answer(200, SAY.page_failed, done);
    if (!result.ok) { flow.end(result); return answer(200, SAY.page_failed, done); }
    flow.end(result, { quiet: true });
    let saved = true;
    try { await onDone({ ok: true, provider, key: result.key }); } catch { saved = false; log('provider sign-in', String(provider), 'not_saved'); }
    answer(200, saved ? SAY.page_ok : SAY.page_failed, done);
  }

  const listen = (s, addr, port) => new Promise((res, rej) => { s.once('error', rej); s.listen(port, addr, () => { s.off('error', rej); res(); }); });
  const make = () => { const s = http.createServer((req, res) => { handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} }); }); servers.push(s); return s; };
  current = flow;
  try { await listen(make(), '127.0.0.1', 0); } catch { flow.end({ ok: false, code: 'stopped' }, { quiet: true }); throw fail('unreachable'); }
  const port = servers[0].address().port;
  if (host === 'localhost') { const s6 = make(); try { await listen(s6, '::1', port); } catch { servers.pop(); } }   // a PC without ::1 keeps 127.0.0.1
  if (ended) throw fail('replaced');   // a newer start came while this one opened its port
  if (signal?.aborted) { flow.end({ ok: false, code: 'halted' }, { quiet: true }); throw fail('halted'); }

  const callback = `http://${host}:${port}/callback/${state}`;
  const url = authAddress({ authUrl: signIn.authUrl, callback, challenge, limit });
  timer = setTimeout(() => flow.end({ ok: false, code: 'expired' }), timeoutMs); timer.unref?.();
  signal?.addEventListener?.('abort', onAbort, { once: true });
  return { url, state, stop: () => flow.end({ ok: false, code: 'stopped' }) };
}
