// The wait for a model's first word (firstWait), a call cut by its caller's wait, and the door's line for a request that
// is too long. A model on this PC reads the whole prompt before its first word, so its wait follows the request's size;
// a hosted model keeps 150 seconds. No real model or network: the door's fetch is a stand-in. Proves the plumbing only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from './helpers/desk.js';
import { LOCAL_WAIT, localWaitMs, requestChars, tooLongLine } from '../app/core/model-door.js';

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const LLAMA = 'http://llama.test/v1';
/** A stand-in for the desk's own engine: a 3B model (small), tools on. */
const engine = () => ({ usable: () => true, toolsOk: () => true, visionOk: () => false, status: () => ({ model: { size: 2e9 } }), modelId: () => 'granite-3b', nameOf: () => 'Granite 3B', touch() {}, target: async () => ({ baseUrl: LLAMA, key: 'engine-key', model: 'granite-3b' }) });
async function door({ chain = ['llama'], keys = [], fetch } = {}) {
  const t = await testDesk({ withFake: false });
  const s = t.core.settings;
  s.set('router.enabled', false); s.set('ollama.baseUrl', 'http://127.0.0.1:1'); s.set('model.defaultChain', chain);
  for (const p of keys) t.core.model.addKey(p, 'test-key-' + p + '-123456', 'Test', { tier: 'free' });
  t.core.model.localEngine = engine();
  t.core.model.fetch = fetch || (async () => json({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }));
  return t;
}
const big = (n) => 'The desk reads this line. '.repeat(Math.ceil(n / 26)).slice(0, n);
const tool = { name: 'crm_find', description: 'Find people in the CRM. ' + big(3000), parameters: { type: 'object', properties: { q: { type: 'string' } } } };

test('the local wait is sized from the request: never under 150 seconds, never over 10 minutes', () => {
  assert.equal(localWaitMs(0), LOCAL_WAIT.minMs);
  assert.equal(localWaitMs(2000), 150000, 'a short ask keeps the hosted wait');
  // 30,000 characters: about 10,000 tokens at 3 a token, 400 s at 25 tokens a second, plus 30 s to load
  assert.equal(localWaitMs(30000), 430000);
  assert.equal(localWaitMs(5e6), 600000);
  assert.equal(requestChars({ messages: [{ role: 'user', content: 'abcd' }, { role: 'user', content: [{ type: 'text', text: 'xy' }, { type: 'image_url', image_url: 'data:' }] }], tools: [{ name: 'a' }] }), 4 + 2 + JSON.stringify([{ name: 'a' }]).length);
});

test('firstWait: the desk\'s own engine first gives a wait sized from the request; a hosted model first gives 150 seconds', async () => {
  const t = await door();
  try {
    const m = t.core.model;
    const long = { agentId: null, messages: [{ role: 'system', content: big(24000) }, { role: 'user', content: 'Make me a price list.' }], tools: [tool] };
    const w = m.firstWait(long);
    assert.equal(w.local, true);
    assert.equal(w.ms, localWaitMs(requestChars(long)));
    assert.ok(w.ms > 150000 && w.ms <= 600000, String(w.ms));
    assert.deepEqual(m.firstWait({ messages: [{ role: 'user', content: 'hi' }] }), { ms: 150000, local: true }, 'a short ask on the local model: the floor');
    // modules reach it as ctx.model.firstWait
    assert.equal(typeof m.forModule('chat').firstWait, 'function');
    assert.deepEqual(m.forModule('chat').firstWait(long), w);
    // a keyed (hosted) model first: 150 seconds, not local
    t.core.model.addKey('groq', 'test-key-groq-123456', 'Test', { tier: 'free' });
    t.core.settings.set('model.defaultChain', ['keyed', 'llama']);
    assert.deepEqual(m.firstWait(long), { ms: 150000, local: false });
    // an explicit pick of the local engine is local whatever the chain says
    assert.equal(m.firstWait({ ...long, model: { provider: 'llama' } }).local, true);
    // the free hosts first, with tools: hosted
    t.core.settings.set('router.enabled', true); t.core.settings.set('router.builtin', true); t.core.settings.set('model.defaultChain', ['router', 'llama']);
    assert.equal(m.firstWait(long).local, false);
  } finally { await t.close(); }
});

test('a local model gets the sized wait for its first byte and the call\'s deadline follows it', async () => {
  const t = await door();
  try {
    const waits = []; const http = t.core.model.http.bind(t.core.model);
    t.core.model.http = (url, init, ms) => { if (String(url).startsWith(LLAMA)) waits.push(ms); return http(url, init, ms); };
    const long = { purpose: 'chat', messages: [{ role: 'system', content: big(24000) }, { role: 'user', content: 'Make me a price list.' }] };
    const r = await t.core.model.chat(long);
    assert.equal(r.provider, 'llama');
    assert.equal(waits.length, 1);
    assert.equal(waits[0], localWaitMs(requestChars(long)), 'not the fixed 150 seconds, and not cut at the 170-second deadline');
    assert.ok(waits[0] > 170000);
  } finally { await t.close(); }
});

test('a call cut because the caller\'s wait ran out is written to the calls table as a failed call', async () => {
  // a model that never answers until the request is aborted
  const hang = async (u, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
  const t = await door({ fetch: hang });
  try {
    const rows = () => t.core.storage.all('SELECT * FROM calls ORDER BY id');
    const ac = new AbortController(); setTimeout(() => ac.abort('no answer in time'), 150);
    const err = await t.core.model.chat({ purpose: 'chat', agentId: null, messages: [{ role: 'user', content: 'hi' }], signal: ac.signal }).catch(e => e);
    assert.equal(err.code, 'aborted');
    const list = rows();
    assert.equal(list.length, 1, JSON.stringify(list));
    assert.equal(list[0].ok, 0); assert.equal(list[0].provider, 'llama');
    assert.match(list[0].error, /^No answer within \d+ seconds: the wait ran out$/);
    assert.ok(list[0].ms >= 100);
    const a = err.attempts.find(x => !x.skipped);
    assert.equal(a.kind, 'timeout'); assert.equal(a.callId, list[0].id, 'the chat can find the row of this call');
    // the owner pressing Stop is not the model's failure: no row
    const stop = new AbortController(); setTimeout(() => stop.abort('stopped'), 100);
    await t.core.model.chat({ purpose: 'chat', messages: [{ role: 'user', content: 'hi' }], signal: stop.signal }).catch(e => e);
    assert.equal(rows().length, 1);
  } finally { await t.close(); }
});

test('too long: the door names the part that was too big; the desk\'s own instructions and tools send the owner to Models', async () => {
  const tooLong = async () => json({ error: { message: 'Prompt too long: about 4,000 tokens, counting messages and tools' } }, 413);
  const t = await door({ fetch: tooLong });
  try {
    const err = await t.core.model.chat({ purpose: 'chat', messages: [{ role: 'system', content: big(9000) }, { role: 'user', content: 'Make me a price list.' }], tools: [tool] }).catch(e => e);
    assert.equal(err.why, 'too_long', err.message);
    assert.equal(err.message, 'No model answered: this model takes less text than the desk sends with its tools. Pick another model in Models.');
    assert.doesNotMatch(err.message, /new chat|shorter/i);
  } finally { await t.close(); }
  // the other parts, as the door words them
  const sys = { role: 'system', content: 'Be short.' };
  assert.match(tooLongLine({ messages: [sys, { role: 'user', content: big(5000) }] }), /this ask holds more text than your models can take/);
  assert.match(tooLongLine({ messages: [sys, { role: 'user', content: big(5000) }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'and?' }] }), /earlier messages in this chat .* Start a new chat/);
  assert.match(tooLongLine({ messages: [sys, { role: 'user', content: 'read it' }, { role: 'assistant', content: '', tool_calls: [{ id: 'c1' }] }, { role: 'tool', content: big(5000) }] }), /what the steps of this ask found/);
  assert.match(tooLongLine({ messages: [{ role: 'system', content: big(5000) }, { role: 'user', content: 'hi' }] }), /less text than the desk's own instructions/);
  for (const l of [tooLongLine({ messages: [sys] }), tooLongLine({ messages: [{ role: 'system', content: big(900) }, { role: 'user', content: 'x' }], tools: [tool] })]) assert.doesNotMatch(l, /undefined|null|\{|HTTP/);
});

test('on the JSON and text-call paths a tool result sent as a user message is not taken for the owner\'s ask', () => {
  const sys = { role: 'system', content: 'You are the desk.' };
  const line = tooLongLine({ messages: [sys, { role: 'user', content: 'Read inbox/note.txt and sum it up.' }, { role: 'assistant', content: '{"tool": "file_read", "args": {"path": "inbox/note.txt"}}' }, { role: 'user', content: 'Result of file_read:\n' + big(8000) + '\nNow answer the owner in plain words, or call another tool.' }] });
  assert.match(line, /what the steps of this ask found/);
  assert.doesNotMatch(line, /shorter part|new chat/);
});
