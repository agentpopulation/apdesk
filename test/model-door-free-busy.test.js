// The built-in free hosts when they are busy: a "402 Free limit reached" from a keyless free host is a busy answer with the
// host's own wait, never "out of credit"; a short named wait is waited out inside the call; the line and the hold name
// the SOONEST free host; a local engine that is still loading is not a model that failed to answer.
// No real model or network: the stand-in host and a stand-in engine. Proves the plumbing only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from './helpers/desk.js';
import { plainFailure, retryAfterMs } from '../app/core/model-door.js';

const ask = (t, extra = {}) => t.core.model.chat({ messages: [{ role: 'user', content: 'hi' }], purpose: 'small', ...extra });
const OFF = [{ id: 'ovh', enabled: false }, { id: 'pollinations', enabled: false }];
const ups = (t, list) => t.core.settings.set('router.upstreams', [...OFF, ...list]);
async function freeDesk(script, hosts = [{ id: 'hostA', name: 'Host A', models: ['a1'] }]) {
  const t = await testDesk({ script: (b, n) => script(b.model, n) });
  t.core.settings.set('router.baseUrl', 'http://127.0.0.1:1/v1'); t.core.settings.set('router.builtin', true);
  ups(t, hosts.map(h => ({ ...h, baseUrl: t.fake.baseUrl })));
  t.core.model.cache.clear();
  Object.assign(t.core.model.backoff, { busyMs: 400, unavailableMs: 5000, timeoutMs: 1000, otherMs: 200 });
  return t;
}
const limit = (s) => ({ status: 402, text: `Free limit reached: 1 reply every ${s} seconds per IP.` });
const left = (t, host, m) => (t.core.model.cooldown.get(`router|builtin:${host}:${m}`) || 0) - Date.now();
const tools = [{ name: 'x', description: 'x', parameters: { type: 'object', properties: {} } }];

test('a host\'s "1 reply every 45 seconds" is the wait it names', () => {
  assert.equal(retryAfterMs('Free limit reached: 1 reply every 45 seconds per IP.'), 45000);
  assert.equal(retryAfterMs('one request every 2 minutes'), 120000);
  assert.equal(retryAfterMs('1 reply every 45 seconds per IP. Retry after 28s'), 28000, 'a retry time stated outright comes first');
  assert.equal(retryAfterMs('Free limit reached.'), 0);
});

test('a 402 "Free limit reached" from a built-in free host is busy, with the host\'s wait; never the key or credit line', async () => {
  const t = await freeDesk(() => limit(45));
  try {
    const e = await ask(t, { deadlineMs: 5000 }).catch(x => x);
    assert.equal(e.code, 'all_failed');
    assert.doesNotMatch(e.message, /credit|payment|key is/i, e.message);
    assert.equal(e.message, 'The free models are busy. Their hosts asked the desk to wait, so the next one may answer in about 45 seconds. To go on now, add a free key or a local model in Models.');
    assert.equal(plainFailure(e).code, 'busy');
    assert.equal(e.attempts.find(a => !a.skipped).kind, 'busy');
    const l = left(t, 'hostA', 'a1'); assert.ok(l > 43000 && l <= 45000, 'held for the 45 seconds the host named: ' + l);
    assert.equal(t.core.model.routerCooling().hostA.a1.why, 'busy');
    assert.ok(e.retryAt && Date.parse(e.retryAt) - Date.now() > 40000);
  } finally { await t.close(); }
});

test('a short named wait and nothing else can answer: the call waits it out and tries that host once more', async () => {
  const t = await freeDesk((m, n) => n === 1 ? limit(1) : 'the reply');
  try {
    const t0 = Date.now();
    const r = await ask(t);
    const ms = Date.now() - t0;
    assert.equal(r.text, 'the reply');
    assert.ok(ms >= 900 && ms < 4000, 'waited about the second the host named: ' + ms);
    assert.equal(t.fake.calls.length, 2);
    assert.equal(r.attempts.filter(a => !a.skipped).length, 2);
  } finally { await t.close(); }
});

test('the wait never runs past the caller\'s deadline or signal, and a long named wait is not waited', async () => {
  const t = await freeDesk(() => limit(2));
  try {
    let t0 = Date.now();
    let e = await ask(t, { deadlineMs: 1500 }).catch(x => x);
    assert.equal(e.code, 'all_failed'); assert.ok(Date.now() - t0 < 1000, 'the wait does not fit the deadline: no wait');
    assert.equal(t.fake.calls.length, 1);
    t.core.model.cooldown.clear(); t.core.model.coolWhy.clear();
    const ac = new AbortController(); setTimeout(() => ac.abort('stopped'), 300);
    t0 = Date.now();
    e = await ask(t, { signal: ac.signal }).catch(x => x);
    assert.equal(e.code, 'aborted'); assert.ok(Date.now() - t0 < 1200, 'Stop ends the wait at once: ' + (Date.now() - t0));
    assert.equal(t.fake.calls.length, 2, 'no try after Stop');
  } finally { await t.close(); }
  const t2 = await freeDesk(() => limit(61));
  try {
    const t0 = Date.now();
    const e = await ask(t2).catch(x => x);
    assert.equal(e.code, 'all_failed'); assert.ok(Date.now() - t0 < 1000, 'more than 60 seconds: not waited');
    assert.match(e.message, /about 1 minute/);
  } finally { await t2.close(); }
});

test('the owner\'s own key that answers 402 keeps the key and credit line, and the call does not wait', async () => {
  const t = await testDesk({ withFake: false });
  try {
    t.core.settings.set('router.enabled', false); t.core.settings.set('ollama.baseUrl', 'http://127.0.0.1:1');
    t.core.model.addKey('groq', 'test-key-groq-123456', 'Test', { tier: 'free' });
    t.core.settings.set('model.defaultChain', ['keyed']);
    t.core.model.fetch = async () => new Response(JSON.stringify({ error: { message: 'Insufficient credits. Retry after 5s' } }), { status: 402, headers: { 'content-type': 'application/json' } });
    const t0 = Date.now();
    const e = await ask(t).catch(x => x);
    assert.ok(Date.now() - t0 < 2000);
    assert.equal(plainFailure(e).code, 'no_credit');
    assert.equal(e.message, 'No model answered: the key is out of credit or needs payment. Check the key and its credit in Models.');
  } finally { await t.close(); }
});

test('tools offered: the line and the hold name the soonest free host, a model without tools that answers sooner included', async () => {
  const t = await freeDesk((m) => m === 'a1' ? { status: 429, text: 'API rate limit exceeded' } : limit(40), [{ id: 'hostA', name: 'Host A', models: ['a1'] }, { id: 'hostB', name: 'Host B', models: ['b1'], noTools: ['b1'] }]);
  try {
    const real = t.core.model.fetch;
    t.core.model.fetch = async (url, init) => { const r = await real(url, init); return r.status === 429 ? new Response(await r.text(), { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '7200' } }) : r; };
    await ask(t, { tools }).catch(() => {});          // a1 (tools) is held for 2 hours
    await ask(t, { deadlineMs: 3000 }).catch(() => {}); // b1 (no tools) says 1 reply every 40 seconds
    assert.ok(left(t, 'hostA', 'a1') > 7000000 && left(t, 'hostB', 'b1') <= 40000);
    const e = await ask(t, { tools }).catch(x => x);
    assert.equal(e.message, "The free models that can use the desk's tools are busy. A free model that cannot use tools may answer in about 40 seconds, the wait its host asked for, but this step needs tools, so it did not run. To go on now, add a free key or a local model in Models.");
    const soon = Date.parse(e.retryAt) - Date.now(); assert.ok(soon > 30000 && soon <= 40000, 'the hold ends when the soonest free host may answer: ' + soon);
    assert.ok(e.attempts.some(a => a.skipped && a.kind === 'busy' && /about 40 seconds/.test(a.error)), JSON.stringify(e.attempts));
    // without tools the soonest is the same host: one line, no "tools" part
    const e2 = await ask(t, { deadlineMs: 3000 }).catch(x => x);
    assert.equal(e2.message, 'The free models are busy. Their hosts asked the desk to wait, so the next one may answer in about 40 seconds. To go on now, add a free key or a local model in Models.');
  } finally { await t.close(); }
});

test('a local engine still loading its model: the load does not count against the caller\'s deadline', async () => {
  const t = await testDesk({ withFake: false });
  try {
    const s = t.core.settings;
    s.set('router.enabled', false); s.set('ollama.baseUrl', 'http://127.0.0.1:1'); s.set('model.defaultChain', ['llama']);
    let waitMs = null;
    t.core.model.localEngine = { usable: () => true, toolsOk: () => true, visionOk: () => false, status: () => ({ model: { size: 9e9 } }), modelId: () => 'm', nameOf: () => 'M', touch() {},
      target: async (o) => { waitMs = o.waitMs; await new Promise(r => setTimeout(r, 600)); return { baseUrl: 'http://llama.test/v1', key: 'k', model: 'm' }; } };
    t.core.model.fetch = async () => { await new Promise(r => setTimeout(r, 300)); return new Response(JSON.stringify({ choices: [{ message: { content: 'loaded and answered' }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } }); };
    const r = await ask(t, { deadlineMs: 500 });
    assert.equal(r.text, 'loaded and answered');
    assert.equal(waitMs, 150000, 'the engine gets its full load time, not what is left of a short deadline');
  } finally { await t.close(); }
});
