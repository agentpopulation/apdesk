// Outlook / Microsoft 365 sign-in: the device code flow and the token, with Microsoft's sign-in host and the IMAP client as stand-ins.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { microsoftSignIn, SAY } from './oauth-microsoft.js';
import { PROVIDERS } from './providers.js';
import { testDesk } from '../../test/helpers/desk.js';
import { imap } from './server.js';

const CLIENT = '11112222-bbbb-3333-cccc-4444dddd5555';
const LOGIN = `https://${PROVIDERS.outlook.signIn.host}/${PROVIDERS.outlook.signIn.tenant}/oauth2/v2.0/`;
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const DEVICE = { device_code: 'DEVICE-CODE-NEVER-SHOWN', user_code: 'B7QK-2MXP', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 900, interval: 7, message: 'To sign in, use a web browser...' };

/** A stand-in for Microsoft's sign-in host: answers the device code request, then each token request from `answers` in turn. */
function fakeMicrosoft(answers = [], device = DEVICE) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const form = Object.fromEntries(new URLSearchParams(String(init.body || '')));
    calls.push({ url: String(url), form });
    if (String(url) === LOGIN + 'devicecode') return reply(200, device);
    if (String(url) === LOGIN + 'token') { const a = answers.shift(); if (!a) return reply(400, { error: 'authorization_pending' }); return typeof a === 'function' ? a(form) : a; }
    throw new Error('unexpected host');
  };
  return { fetch, calls };
}
function store() {
  const s = new Map(); const k = new Map();
  return { secrets: { get: (n) => s.get(n) ?? null, set: (n, v) => (v == null || v === '' ? s.delete(n) : s.set(n, String(v))), has: (n) => s.has(n) }, kv: { get: (n, f) => (k.has(n) ? k.get(n) : f), set: (n, v) => k.set(n, v), del: (n) => k.delete(n) }, s, k };
}
function setup(answers, o = {}) {
  const m = fakeMicrosoft(answers, o.device); const st = store(); const slept = [];
  let clock = 1_000_000;
  const sign = microsoftSignIn({ fetch: m.fetch, secrets: st.secrets, kv: st.kv, isOffline: () => !!o.offline?.(), isHalted: () => false, now: () => clock,
    sleep: async (ms) => { slept.push(ms); clock += ms; await new Promise((r) => setImmediate(r)); } });
  return { ...m, ...st, slept, sign, tick: (ms) => { clock += ms; } };
}
const settle = async (sign, id) => { for (let i = 0; i < 200; i++) { const s = sign.status(id); if (s.state !== 'waiting') return s; await new Promise((r) => setTimeout(r, 2)); } return sign.status(id); };

test('an account without an application id cannot start a sign-in and says why; nothing is asked of Microsoft', async () => {
  const x = setup([]);
  await assert.rejects(x.sign.start({ clientId: '', save: async () => {} }), (e) => e.code === 'no_client_id' && e.message === SAY.noClient);
  await assert.rejects(x.sign.start({ clientId: 'my-app', save: async () => {} }), (e) => e.code === 'bad_client_id' && /Application \(client\) ID/.test(e.message));
  assert.equal(x.calls.length, 0);
});

test('offline refuses before any request', async () => {
  const x = setup([], { offline: () => true });
  await assert.rejects(x.sign.start({ clientId: CLIENT, save: async () => {} }), (e) => e.code === 'offline' && e.message === SAY.offline);
  assert.equal(x.calls.length, 0);
});

test('the code is shown and polled at the pace the answer asks; authorization_pending keeps waiting; slow_down waits 5 seconds more; success saves the tokens', async () => {
  let saved = null;
  const x = setup([reply(400, { error: 'authorization_pending' }), reply(400, { error: 'slow_down' }), reply(400, { error: 'authorization_pending' }), reply(200, { token_type: 'Bearer', expires_in: 3599, access_token: 'ACCESS-1', refresh_token: 'REFRESH-1' })]);
  const s = await x.sign.start({ clientId: CLIENT, save: async (tok) => { saved = tok; return 'Signed in as me@contoso.example.'; } });
  assert.equal(s.userCode, 'B7QK-2MXP'); assert.equal(s.verificationUri, 'https://microsoft.com/devicelogin'); assert.equal(s.state, 'waiting'); assert.equal(s.expiresIn, 900);
  assert.equal(JSON.stringify(s).includes('DEVICE-CODE'), false, 'the device code is never handed out');
  assert.match(s.text, /B7QK-2MXP/); assert.match(s.text, /microsoft\.com\/devicelogin/);
  const end = await settle(x.sign, s.id);
  assert.equal(end.state, 'done'); assert.equal(end.text, 'Signed in as me@contoso.example.');
  assert.deepEqual(x.slept, [7000, 7000, 12000, 12000], 'waits the interval it was given, plus 5 seconds after slow_down');
  const dc = x.calls[0].form; assert.equal(dc.client_id, CLIENT); assert.deepEqual(dc.scope.split(' '), PROVIDERS.outlook.signIn.scopes);
  const poll = x.calls[1].form; assert.equal(poll.grant_type, 'urn:ietf:params:oauth:grant-type:device_code'); assert.equal(poll.device_code, 'DEVICE-CODE-NEVER-SHOWN'); assert.equal(poll.client_id, CLIENT);
  assert.equal(x.calls.length, 5); assert.ok(x.calls.every((c) => c.url.startsWith(LOGIN)));
  assert.equal(saved.access, 'ACCESS-1'); assert.equal(saved.refresh, 'REFRESH-1'); assert.ok(saved.exp > 1_000_000);
  assert.equal(JSON.stringify(end).includes('ACCESS-1'), false);
});

test('authorization_declined and expired_token stop with their plain sentence; no request after', async () => {
  for (const [error, state, line] of [['authorization_declined', 'declined', SAY.declined], ['expired_token', 'expired', SAY.expired]]) {
    const x = setup([reply(400, { error: 'authorization_pending' }), reply(400, { error })]);
    let saved = false;
    const s = await x.sign.start({ clientId: CLIENT, save: async () => { saved = true; } });
    const end = await settle(x.sign, s.id);
    assert.equal(end.state, state); assert.equal(end.text, line); assert.equal(saved, false);
    const n = x.calls.length; await new Promise((r) => setTimeout(r, 20)); assert.equal(x.calls.length, n);
  }
  // the code runs out on this side too, even if Microsoft keeps saying "pending"
  const x = setup([], { device: { ...DEVICE, expires_in: 20, interval: 7 } });
  const s = await x.sign.start({ clientId: CLIENT, save: async () => {} });
  const end = await settle(x.sign, s.id);
  assert.equal(end.state, 'expired'); assert.equal(end.text, SAY.expired); assert.ok(x.calls.length <= 4);
});

test('Cancel and Panic stop a waiting sign-in; a new start replaces the old one', async () => {
  const x = setup([]);
  const gate = [];
  const slow = microsoftSignIn({ fetch: x.fetch, secrets: x.secrets, kv: x.kv, sleep: (ms, signal) => new Promise((r) => { gate.push(r); signal?.addEventListener('abort', r, { once: true }); }) });
  const a = await slow.start({ clientId: CLIENT, save: async () => {} });
  assert.equal(slow.cancel(a.id).state, 'cancelled'); assert.equal(slow.status(a.id).text, SAY.cancelled);
  const b = await slow.start({ clientId: CLIENT, save: async () => {} });
  const c = await slow.start({ clientId: CLIENT, save: async () => {} });
  assert.equal(slow.status(b.id).state, 'cancelled', 'only one sign-in waits at a time');
  slow.stopAll();
  assert.equal(slow.status(c.id).state, 'stopped'); assert.equal(slow.status(c.id).text, SAY.stopped);
  const n = x.calls.length; gate.forEach((r) => r()); await new Promise((r) => setTimeout(r, 20));
  assert.equal(x.calls.length, n, 'no token request after Cancel or Panic');
});

test('the access token is renewed before it runs out; the renewed tokens replace the old ones', async () => {
  const x = setup([(form) => (form.grant_type === 'refresh_token' && form.refresh_token === 'REFRESH-1' ? reply(200, { expires_in: 3599, access_token: 'ACCESS-2', refresh_token: 'REFRESH-2' }) : reply(400, { error: 'invalid_grant' }))]);
  x.sign.keep('ma_1', CLIENT, { access: 'ACCESS-1', refresh: 'REFRESH-1', exp: 1_000_000 + 3599_000 });
  assert.equal((await x.sign.token('ma_1')).token, 'ACCESS-1'); assert.equal(x.calls.length, 0, 'a fresh token is used as it is');
  x.tick(3599_000 - 4 * 60_000);   // four minutes left: renewed now
  const t = await x.sign.token('ma_1');
  assert.equal(t.token, 'ACCESS-2'); assert.equal(x.calls.length, 1);
  const f = x.calls[0].form; assert.equal(f.client_id, CLIENT); assert.equal(f.grant_type, 'refresh_token'); assert.equal(f.client_secret, undefined, 'no client secret, ever');
  assert.equal(JSON.parse(x.secrets.get('ms_access_ma_1')).token, 'ACCESS-2'); assert.equal(x.secrets.get('ms_refresh_ma_1'), 'REFRESH-2');
  assert.equal((await x.sign.token('ma_1')).token, 'ACCESS-2'); assert.equal(x.calls.length, 1);
});

test('a refused renewal marks the account "sign in again" and stops, with no loop; forget clears the tokens', async () => {
  const x = setup([reply(400, { error: 'invalid_grant', error_description: 'AADSTS70000 ... REFRESH-1' })]);
  x.sign.keep('ma_1', CLIENT, { access: 'ACCESS-1', refresh: 'REFRESH-1', exp: 1_000_000 - 1 });
  await assert.rejects(x.sign.token('ma_1', 'me@contoso.example'), (e) => e.code === 'sign_in_again' && /sign in again/i.test(e.message) && !/REFRESH|ACCESS|AADSTS/.test(e.message));
  assert.equal(x.sign.needsSignIn('ma_1'), true); assert.equal(x.secrets.get('ms_access_ma_1'), null); assert.equal(x.secrets.get('ms_refresh_ma_1'), null);
  await assert.rejects(x.sign.token('ma_1'), (e) => e.code === 'sign_in_again');
  assert.equal(x.calls.length, 1, 'no second request after a refusal');
  // a renewal that cannot reach Microsoft is not a refusal: the account keeps its tokens
  const y = setup([reply(503, { error: 'temporarily_unavailable' })]);
  y.sign.keep('ma_2', CLIENT, { access: 'A', refresh: 'R', exp: 0 });
  await assert.rejects(y.sign.token('ma_2'), (e) => e.code === 'renew_failed');
  assert.equal(y.sign.needsSignIn('ma_2'), false); assert.equal(y.secrets.get('ms_refresh_ma_2'), 'R');
  y.sign.forget('ma_2');
  assert.equal(y.secrets.get('ms_refresh_ma_2'), null); assert.equal(y.secrets.get('ms_access_ma_2'), null); assert.equal(y.kv.get('ms_client:ma_2', null), null);
});

// ---- on a test desk: the routes, the account, IMAP and SMTP with the token, and where the token never appears ----
function fakeImapClient() {
  const made = [];
  class Client {
    constructor(o) { made.push(o); }
    async connect() {} async logout() {} close() {}
    get mailbox() { return { exists: 0, uidValidity: 3n }; }
    async getMailboxLock() { return { release() {} }; }
    async *fetch() {} async fetchOne() { return null; } async search() { return []; }
  }
  return { Client, made };
}

test('on a desk: Sign in with Microsoft adds the account; IMAP and SMTP use the token; a refused renewal stops fetching; no token text in any row, log line or route answer', async () => {
  const realFetch = globalThis.fetch;
  const answers = [];
  const ms = fakeMicrosoft(answers);
  globalThis.fetch = (u, i) => (String(u).startsWith(`https://${PROVIDERS.outlook.signIn.host}/`) ? ms.fetch(u, i) : realFetch(u, i));
  const im = fakeImapClient(); imap.Client = im.Client;
  const { SMTPServer } = createRequire(import.meta.url)('smtp-server');
  const got = [];
  const srv = new SMTPServer({ authMethods: ['XOAUTH2'], disabledCommands: ['STARTTLS'], allowInsecureAuth: true, logger: false,
    onAuth(auth, sess, cb) { got.push({ user: auth.username, token: auth.accessToken }); return auth.method === 'XOAUTH2' && auth.accessToken === 'ACCESS-2' ? cb(null, { user: auth.username }) : cb(null, { data: { status: '401', schemes: 'bearer' } }); },
    onData(s, sess, cb) { s.resume(); s.on('end', () => cb()); } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const t = await testDesk({ modules: ['mail'] });
  const logs = []; const coreLog = t.core.log; t.core.log = (...a) => { logs.push(a.map(String).join(' ')); return coreLog?.(...a); };
  const answersSeen = [];
  const call = async (p, o) => { const r = await t.call(p, o); answersSeen.push(r.text); return r; };
  const secretWords = ['ACCESS-1', 'ACCESS-2', 'REFRESH-1', 'REFRESH-2', 'DEVICE-CODE-NEVER-SHOWN'];
  try {
    await call('/api/modules/mail/on', { method: 'POST' });
    // no application id: refused with the reason, nothing asked of Microsoft
    let r = await call('/api/m/mail/accounts/microsoft/start', { body: { email: 'me@contoso.example' } });
    assert.equal(r.status, 400); assert.equal(r.json.error, SAY.noClient); assert.equal(ms.calls.length, 0);
    // offline: refused before any request
    t.core.settings.set('online', false);
    r = await call('/api/m/mail/accounts/microsoft/start', { body: { email: 'me@contoso.example', clientId: CLIENT } });
    assert.equal(r.status, 409); assert.equal(r.json.code, 'offline'); assert.equal(ms.calls.length, 0);
    t.core.settings.set('online', true);
    // Panic stops a waiting sign-in
    r = await call('/api/m/mail/accounts/microsoft/start', { body: { email: 'me@contoso.example', clientId: CLIENT } });
    assert.equal(r.status, 200, r.text); assert.equal(r.json.signIn.userCode, 'B7QK-2MXP'); assert.equal(r.json.signIn.state, 'waiting');
    await call('/api/panic', { body: {} });
    assert.equal((await call(`/api/m/mail/accounts/microsoft/${r.json.signIn.id}`)).json.signIn.state, 'stopped');
    await call('/api/panic/resume', { method: 'POST' });
    // the whole sign-in: the desk waits at the pace Microsoft asks (made short here), then adds the account
    answers.push(reply(400, { error: 'authorization_pending' }), reply(200, { expires_in: 3599, access_token: 'ACCESS-1', refresh_token: 'REFRESH-1' }));
    const fast = { ...DEVICE, interval: 0 }; ms.calls.length = 0;
    globalThis.fetch = (u, i) => (String(u).endsWith('/devicecode') ? Promise.resolve(reply(200, fast)) : String(u).startsWith(`https://${PROVIDERS.outlook.signIn.host}/`) ? ms.fetch(u, i) : realFetch(u, i));
    r = await call('/api/m/mail/accounts/microsoft/start', { body: { email: 'Me@Contoso.example', name: 'Me', clientId: CLIENT } });
    let s = r.json.signIn;
    for (let i = 0; i < 200 && s.state === 'waiting'; i++) { await new Promise((ok) => setTimeout(ok, 30)); s = (await call(`/api/m/mail/accounts/microsoft/${s.id}`)).json.signIn; }
    assert.equal(s.state, "done", JSON.stringify(s) + JSON.stringify(ms.calls.map((c) => c.url + " " + (c.form.grant_type || "")))); assert.match(s.text, /me@contoso\.example/);
    const st = (await call('/api/m/mail/state')).json;
    const acct = st.accounts.find((a) => a.email === 'me@contoso.example');
    assert.equal(acct.provider, 'outlook'); assert.equal(acct.signIn, 'ok'); assert.equal(acct.hasPassword, false); assert.equal(acct.imap.host, 'outlook.office365.com'); assert.equal(acct.smtp.host, 'smtp.office365.com');
    // IMAP gets the access token, never a password
    await call('/api/m/mail/fetch', { body: {} });
    assert.deepEqual(im.made.at(-1).auth, { user: 'me@contoso.example', accessToken: 'ACCESS-1' });
    // the token runs out: renewed before use, and the new one replaces the old
    t.core.storage.run("UPDATE secrets SET value = ? WHERE kind = 'module:mail' AND label = ?", JSON.stringify({ token: 'ACCESS-1', exp: Date.now() + 60_000 }), 'ms_access_' + acct.id);
    answers.push((form) => (form.refresh_token === 'REFRESH-1' ? reply(200, { expires_in: 3599, access_token: 'ACCESS-2', refresh_token: 'REFRESH-2' }) : reply(400, { error: 'invalid_grant' })));
    await call('/api/m/mail/fetch', { body: {} });
    assert.equal(im.made.at(-1).auth.accessToken, 'ACCESS-2');
    // sending stays the same: only after the owner's approval; SMTP signs in with XOAUTH2 and the token
    t.core.storage.run("UPDATE m_mail_accounts SET smtp_host = '127.0.0.1', smtp_port = ?, smtp_tls = 'none' WHERE id = ?", srv.server.address().port, acct.id);
    const d = (await call('/api/m/mail/drafts', { body: { to: 'a@x.example', subject: 'Hi', body: 'Hello.' } })).json.draft;
    assert.equal(got.length, 0, 'saving a draft signs in nowhere');
    const ask = (await call(`/api/m/mail/drafts/${d.id}/send`, { body: (await call(`/api/m/mail/drafts/${d.id}`)).json.send })).json;
    await call(`/api/approvals/${ask.approvalId}/approve`, { method: 'POST' });
    for (let i = 0; i < 50 && t.core.modules.api('mail').drafts().find((x) => x.id === d.id).status !== 'sent'; i++) await new Promise((ok) => setTimeout(ok, 50));
    assert.equal(t.core.modules.api('mail').drafts().find((x) => x.id === d.id).status, 'sent');
    assert.deepEqual(got.at(-1), { user: 'me@contoso.example', token: 'ACCESS-2' });
    // a refused renewal: the account says "sign in again" and Check mail stops before any request
    t.core.storage.run("UPDATE secrets SET value = ? WHERE kind = 'module:mail' AND label = ?", JSON.stringify({ token: 'ACCESS-2', exp: 0 }), 'ms_access_' + acct.id);
    answers.push(reply(400, { error: 'invalid_grant' }));
    const before = ms.calls.length; const madeBefore = im.made.length;
    r = await call('/api/m/mail/fetch', { body: {} });
    assert.match(r.json.text || r.json.error, /sign in again/i);
    assert.equal((await call('/api/m/mail/state')).json.accounts.find((a) => a.id === acct.id).signIn, 'again');
    r = await call('/api/m/mail/fetch', { body: {} });
    assert.equal(r.status, 409); assert.equal(r.json.code, 'sign_in_again');
    assert.equal(ms.calls.length, before + 1, 'one refused renewal, then no more requests'); assert.equal(im.made.length, madeBefore);
    // no token text in any stored row (other than the key store), log line or route answer
    const tables = t.core.storage.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name != 'secrets' AND name NOT LIKE '%fts%'").map((x) => x.name);
    for (const name of tables) { const dump = JSON.stringify(t.core.storage.all(`SELECT * FROM "${name}"`)); for (const w of secretWords) assert.equal(dump.includes(w), false, `${w} in ${name}`); }
    for (const w of secretWords) { assert.equal(logs.some((l) => l.includes(w)), false, `${w} in a log line`); assert.equal(answersSeen.some((a) => a.includes(w)), false, `${w} in a route answer`); }
    // removing the account forgets the tokens
    await call(`/api/m/mail/accounts/${acct.id}`, { method: 'DELETE' });
    assert.equal(t.core.storage.all("SELECT label FROM secrets WHERE kind = 'module:mail' AND label LIKE ?", '%' + acct.id).length, 0);
  } finally { globalThis.fetch = realFetch; imap.Client = null; t.core.log = coreLog; await t.close(); await new Promise((r) => srv.close(r)); }
});

// ---- Offline and Panic hand out no token; a removed account's tokens never come back ----
test('while everything is stopped or offline, token() hands out no token, not even a fresh cached one', async () => {
  for (const which of ['halted', 'offline']) {
    const m = fakeMicrosoft([]); const st = store();
    const sign = microsoftSignIn({ fetch: m.fetch, secrets: st.secrets, kv: st.kv, isOffline: () => which === 'offline', isHalted: () => which === 'halted', now: () => 1_000_000 });
    sign.keep('ma_1', CLIENT, { access: 'SECRET-ACCESS', refresh: 'R', exp: 1_000_000 + 3_000_000 });
    await assert.rejects(sign.token('ma_1'), (e) => e.code === which && !/SECRET/.test(e.message), which);
    assert.equal(m.calls.length, 0, `${which}: nothing asked of Microsoft`);
  }
});

test('removing the account while a renewal is waiting for Microsoft: the renewed tokens are not kept', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const x = setup([async () => { await gate; return reply(200, { expires_in: 3599, access_token: 'NEW_ACCESS', refresh_token: 'NEW_REFRESH' }); }]);
  x.sign.keep('ma_1', CLIENT, { access: 'OLD', refresh: 'R', exp: 0 });
  const renewing = x.sign.token('ma_1', 'me@contoso.example', { force: true });
  await new Promise((r) => setImmediate(r));
  x.sign.forget('ma_1');
  release();
  await assert.rejects(renewing, (e) => e.code === 'sign_in_again' && !/NEW_/.test(e.message));
  assert.equal(x.secrets.get('ms_access_ma_1'), null); assert.equal(x.secrets.get('ms_refresh_ma_1'), null);
  assert.equal(x.sign.signedIn('ma_1'), false);
});

test('on a desk: Test reaches no mail server while everything is stopped or offline', async () => {
  const { SMTPServer } = createRequire(import.meta.url)('smtp-server');
  const seen = [];
  const srv = new SMTPServer({ authOptional: true, disabledCommands: ['STARTTLS'], allowInsecureAuth: true, logger: false, onConnect(s, cb) { seen.push('connect'); cb(); }, onAuth(auth, s, cb) { cb(null, { user: auth.username }); } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const t = await testDesk({ modules: ['mail'] });
  try {
    await t.call('/api/modules/mail/on', { method: 'POST' });
    const a = (await t.call('/api/m/mail/accounts', { body: { provider: 'other', email: 'me@desk.example', password: 'x', smtp: { host: '127.0.0.1', port: srv.server.address().port, tls: 'none' } } })).json.account;
    let r = await t.call(`/api/m/mail/accounts/${a.id}/test`, { method: 'POST' });
    assert.equal(r.json.ok, true, r.text); assert.equal(seen.length, 1, 'control: the stand-in is reached when nothing stops it');
    await t.call('/api/panic', { body: {} });
    r = await t.call(`/api/m/mail/accounts/${a.id}/test`, { method: 'POST' });
    assert.equal(r.status, 409); assert.equal(r.json.code, 'halted'); assert.equal(seen.length, 1, 'Panic: no connection');
    await t.call('/api/panic/resume', { method: 'POST' });
    t.core.settings.set('online', false);
    const far = (await t.call('/api/m/mail/accounts', { body: { provider: 'other', email: 'you@desk.example', password: 'x', smtp: { host: 'smtp.desk.example', port: 465, tls: 'ssl' } } })).json.account;
    r = await t.call(`/api/m/mail/accounts/${far.id}/test`, { method: 'POST' });
    assert.equal(r.status, 409); assert.equal(r.json.code, 'offline'); assert.match(r.json.text, /offline/);
  } finally { await t.close(); await new Promise((r) => srv.close(r)); }
});

test('on a desk: an account removed while its "Sign in again" waits is not brought back, and its tokens are not kept', async () => {
  const realFetch = globalThis.fetch;
  const answers = []; const ms = fakeMicrosoft(answers, { ...DEVICE, interval: 0 });
  globalThis.fetch = (u, i) => (String(u).startsWith(`https://${PROVIDERS.outlook.signIn.host}/`) ? ms.fetch(u, i) : realFetch(u, i));
  const t = await testDesk({ modules: ['mail'] });
  try {
    await t.call('/api/modules/mail/on', { method: 'POST' });
    t.core.storage.run("INSERT INTO m_mail_accounts (id, label, email, provider, smtp_host, smtp_port, smtp_tls, imap_host, imap_port, imap_tls, username, created) VALUES ('ma_gone', 'x', 'me@contoso.example', 'outlook', 'smtp.office365.com', 587, 'starttls', 'outlook.office365.com', 993, 'ssl', 'me@contoso.example', '2026-12-01')");
    const r = await t.call('/api/m/mail/accounts/microsoft/start', { body: { accountId: 'ma_gone', clientId: CLIENT } });
    assert.equal(r.status, 200, r.text);
    await t.call('/api/m/mail/accounts/ma_gone', { method: 'DELETE' });
    answers.push(reply(200, { expires_in: 3599, access_token: 'GONE-ACCESS', refresh_token: 'GONE-REFRESH' }));
    let s = r.json.signIn;
    for (let i = 0; i < 200 && s.state === 'waiting'; i++) { await new Promise((ok) => setTimeout(ok, 20)); s = (await t.call(`/api/m/mail/accounts/microsoft/${s.id}`)).json.signIn; }
    assert.equal(s.state, 'failed'); assert.match(s.text, /removed/);
    assert.equal(t.core.storage.all("SELECT label FROM secrets WHERE kind = 'module:mail' AND label LIKE '%ma_gone'").length, 0, 'no token kept for the removed account');
    assert.equal(t.core.storage.all("SELECT id FROM m_mail_accounts WHERE id = 'ma_gone'").length, 0);
  } finally { globalThis.fetch = realFetch; await t.close(); }
});
