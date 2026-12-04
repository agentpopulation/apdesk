// Outlook / Microsoft 365 sign-in for IMAP and SMTP: the OAuth 2.0 device code flow, then a token renewed before it runs out.
// The desk opens nothing by itself and listens on no port: the owner types a short code on Microsoft's page in any browser.
// Only Microsoft's sign-in host (providers.js, outlook.signIn) is asked. No client secret is used or kept.
// Tokens live only in the module's key store (ctx.secrets), never in a table, a log line, an error or an answer.
import { PROVIDERS } from './providers.js';

const MS = PROVIDERS.outlook.signIn;
const BASE = `https://${MS.host}/${MS.tenant}/oauth2/v2.0/`;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RENEW_BEFORE = 5 * 60 * 1000;   // renew when less than five minutes are left
const KEEP_ENDED = 10 * 60 * 1000;    // an ended sign-in can still be asked about for ten minutes

/** Every outcome in one plain sentence. */
export const SAY = Object.freeze({
  noClient: 'Type the Application (client) ID first. Microsoft needs it to know which program is asking.',
  badClient: 'That does not look like an Application (client) ID. It is five groups of letters and numbers joined by dashes, as shown on the app\'s Overview page.',
  offline: 'The desk is offline. Signing in with Microsoft needs the internet.',
  halted: 'Everything is stopped. Press Resume first.',
  waiting: (code, uri) => `Open ${uri} in any browser, type the code ${code} and sign in. The desk waits here.`,
  declined: 'Microsoft says the sign-in was turned down, so nothing was added.',
  expired: 'The code ran out before the sign-in finished. Press Sign in with Microsoft to get a new code.',
  cancelled: 'Sign-in cancelled. Nothing was added.',
  stopped: 'Sign-in stopped, because everything was stopped.',
  badCode: 'Microsoft did not recognise this sign-in. Press Sign in with Microsoft to start again.',
  refused: (code) => `Microsoft refused the sign-in (${code}). Check the Application (client) ID and that the app allows public client flows.`,
  unreachable: 'Microsoft could not be reached. Check the internet and press Sign in with Microsoft again.',
  again: (email) => `Microsoft asks you to sign in again${email ? ' for ' + email : ''}. Open Settings › Mail accounts and press Sign in again.`,
  renewFailed: 'Microsoft could not be reached to renew the sign-in. Try again in a while.',
});
const fail = (message, extra = {}) => Object.assign(new Error(message), extra);
const defaultSleep = (ms, signal) => new Promise((r) => { const t = setTimeout(r, ms); signal?.addEventListener?.('abort', () => { clearTimeout(t); r(); }, { once: true }); });

/**
 * microsoftSignIn({ fetch, secrets, kv, log, isOffline, isHalted, now, sleep })
 *   start({ clientId, save }) -> { id, state: 'waiting', userCode, verificationUri, expiresIn, interval, text }; polls in the background.
 *       save({ access, refresh, exp }) runs once Microsoft says yes; it stores the account and returns the sentence to show.
 *   status(id) / cancel(id) / stopAll()       an ended sign-in has state done | declined | expired | cancelled | stopped | failed, and text.
 *   keep(accountId, clientId, tokens)          store the tokens for an account in the key store
 *   token(accountId, email, { force })         -> { token, exp }; renewed before it runs out; a refused renewal marks "sign in again"
 *   needsSignIn(accountId) / signedIn(accountId) / clientOf(accountId) / forget(accountId)
 */
export function microsoftSignIn({ fetch, secrets, kv, log = () => {}, isOffline = () => false, isHalted = () => false, now = Date.now, sleep = defaultSleep }) {
  const sessions = new Map();
  const renewing = new Map();
  const ready = () => { if (isOffline()) throw fail(SAY.offline, { code: 'offline', status: 409 }); if (isHalted()) throw fail(SAY.halted, { code: 'halted', status: 409 }); };
  async function post(path, form, signal) {
    const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(form).toString(), signal });
    let j = {}; try { j = (await r.json()) || {}; } catch {}
    return { ok: r.ok, status: r.status, j };
  }
  const view = (s) => s && ({ id: s.id, state: s.state, userCode: s.userCode, verificationUri: s.verificationUri, expiresIn: Math.max(0, Math.round((s.expiresAt - now()) / 1000)), interval: s.interval, text: s.text });
  function end(s, state, text) {
    if (s.state !== 'waiting') return view(s);
    s.state = state; s.text = text; s.ac.abort(); s.endedAt = now();
    log('microsoft sign-in', state);
    return view(s);
  }
  function tidy() { for (const [id, s] of sessions) if (s.state !== 'waiting' && now() - s.endedAt > KEEP_ENDED) sessions.delete(id); }

  async function start({ clientId, save }) {
    const cid = String(clientId ?? '').trim();
    if (!cid) throw fail(SAY.noClient, { code: 'no_client_id', status: 400 });
    if (!GUID.test(cid)) throw fail(SAY.badClient, { code: 'bad_client_id', status: 400 });
    ready();
    tidy();
    for (const s of sessions.values()) end(s, 'cancelled', SAY.cancelled);   // one sign-in waits at a time
    let r;
    try { r = await post('devicecode', { client_id: cid, scope: MS.scopes.join(' ') }); }
    catch (e) { if (e.code === 'offline' || e.code === 'halted') throw fail(e.code === 'offline' ? SAY.offline : SAY.halted, { code: e.code, status: 409 }); throw fail(SAY.unreachable, { code: 'unreachable', status: 502 }); }
    if (!r.ok || !r.j.device_code || !r.j.user_code) throw fail(SAY.refused(String(r.j.error || r.status).replace(/[^a-z0-9_]/gi, '').slice(0, 40)), { code: 'refused', status: 502 });
    const s = { id: 'msi_' + now().toString(36) + Math.random().toString(36).slice(2, 7), state: 'waiting', userCode: String(r.j.user_code).slice(0, 40), verificationUri: String(r.j.verification_uri || '').slice(0, 200),
      expiresAt: now() + Math.max(1, Number(r.j.expires_in) || 900) * 1000, interval: Math.max(1, r.j.interval == null || !Number.isFinite(Number(r.j.interval)) ? 5 : Number(r.j.interval)), text: '', ac: new AbortController() };
    s.text = SAY.waiting(s.userCode, s.verificationUri);
    const device = String(r.j.device_code);   // kept in this closure only
    sessions.set(s.id, s);
    const shown = view(s);
    (async () => {
      let wait = s.interval;
      for (;;) {
        await sleep(wait * 1000, s.ac.signal);
        if (s.state !== 'waiting') return;
        if (now() >= s.expiresAt) return end(s, 'expired', SAY.expired);
        let a;
        try { a = await post('token', { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: cid, device_code: device }, s.ac.signal); }
        catch (e) {
          if (s.state !== 'waiting') return;
          if (e.code === 'offline') return end(s, 'failed', SAY.offline);
          if (e.code === 'halted' || isHalted()) return end(s, 'stopped', SAY.stopped);
          continue;   // a passing network fault: ask again at the same pace, until the code runs out
        }
        if (s.state !== 'waiting') return;
        if (a.ok && a.j.access_token) {
          try { const text = await save({ access: String(a.j.access_token), refresh: a.j.refresh_token ? String(a.j.refresh_token) : null, exp: now() + Math.max(60, Number(a.j.expires_in) || 3600) * 1000, clientId: cid }); return end(s, 'done', text || 'Signed in.'); }
          catch (e) { return end(s, 'failed', String(e?.message || 'The account could not be saved.')); }
        }
        const err = String(a.j.error || '');
        if (err === 'authorization_pending') continue;
        if (err === 'slow_down') { wait += 5; continue; }
        if (err === 'authorization_declined' || err === 'access_denied') return end(s, 'declined', SAY.declined);
        if (err === 'expired_token') return end(s, 'expired', SAY.expired);
        if (err === 'bad_verification_code') return end(s, 'failed', SAY.badCode);
        return end(s, 'failed', SAY.refused(err.replace(/[^a-z0-9_]/gi, '').slice(0, 40) || String(a.status)));
      }
    })().catch(() => end(s, 'failed', SAY.unreachable));
    return shown;
  }
  const status = (id) => view(sessions.get(String(id || ''))) || null;
  const cancel = (id) => { const s = sessions.get(String(id || '')); return s ? end(s, 'cancelled', SAY.cancelled) : null; };
  const stopAll = () => { for (const s of sessions.values()) end(s, 'stopped', SAY.stopped); };

  // ---- tokens: the key store only ----
  const A = (id) => 'ms_access_' + id; const R = (id) => 'ms_refresh_' + id;
  function keep(accountId, clientId, { access, refresh, exp }) {
    secrets.set(A(accountId), JSON.stringify({ token: access, exp }));
    if (refresh) secrets.set(R(accountId), refresh);
    if (clientId) kv.set('ms_client:' + accountId, clientId);
    kv.del('ms_state:' + accountId);
  }
  const needsSignIn = (id) => kv.get('ms_state:' + id, null) === 'again';
  const signedIn = (id) => !needsSignIn(id) && !!secrets.get(R(id));
  const clientOf = (id) => kv.get('ms_client:' + id, null);
  function again(id) { kv.set('ms_state:' + id, 'again'); secrets.set(A(id), null); secrets.set(R(id), null); log('microsoft sign-in', 'renewal refused'); }
  async function renew(id, email) {
    const refresh = secrets.get(R(id)); const cid = clientOf(id);
    if (!refresh || !cid) { again(id); throw fail(SAY.again(email), { code: 'sign_in_again', status: 409 }); }
    ready();
    let r;
    try { r = await post('token', { grant_type: 'refresh_token', client_id: cid, refresh_token: refresh, scope: MS.scopes.join(' ') }); }
    catch (e) { if (e.code === 'offline' || e.code === 'halted') throw fail(e.code === 'offline' ? SAY.offline : SAY.halted, { code: e.code, status: 409 }); throw fail(SAY.renewFailed, { code: 'renew_failed', status: 502 }); }
    // the account was removed (or signed in again) while Microsoft answered: nothing from this renewal is kept
    if (secrets.get(R(id)) !== refresh) {
      let cur = null; try { cur = JSON.parse(secrets.get(A(id)) || 'null'); } catch {}
      if (secrets.get(R(id)) && cur?.token) return cur;
      throw fail(SAY.again(email), { code: 'sign_in_again', status: 409 });
    }
    if (r.ok && r.j.access_token) {
      const t = { token: String(r.j.access_token), exp: now() + Math.max(60, Number(r.j.expires_in) || 3600) * 1000 };
      secrets.set(A(id), JSON.stringify(t));
      if (r.j.refresh_token) secrets.set(R(id), String(r.j.refresh_token));   // Microsoft says: replace the old one with the new one
      return t;
    }
    if (r.status >= 500 || r.j.error === 'temporarily_unavailable' || !r.j.error) throw fail(SAY.renewFailed, { code: 'renew_failed', status: 502 });
    again(id);   // refused: stop here; nothing asks again until the owner signs in again
    throw fail(SAY.again(email), { code: 'sign_in_again', status: 409 });
  }
  async function token(accountId, email = '', { force = false } = {}) {
    const id = String(accountId);
    if (needsSignIn(id)) throw fail(SAY.again(email), { code: 'sign_in_again', status: 409 });
    ready();   // Offline and Panic: no token is handed out, kept or renewed, so nothing can use it
    let cur = null; try { cur = JSON.parse(secrets.get(A(id)) || 'null'); } catch {}
    if (!force && cur?.token && cur.exp - now() > RENEW_BEFORE) return cur;
    if (!renewing.has(id)) renewing.set(id, renew(id, email).finally(() => renewing.delete(id)));
    return renewing.get(id);
  }
  function forget(accountId) { secrets.set(A(accountId), null); secrets.set(R(accountId), null); kv.del('ms_client:' + accountId); kv.del('ms_state:' + accountId); }
  return { start, status, cancel, stopAll, keep, token, needsSignIn, signedIn, clientOf, forget };
}
