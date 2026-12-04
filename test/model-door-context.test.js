// A local Ollama model gets a known context window: the door sends num_ctx through Ollama's own /api/chat (its
// OpenAI-style path cannot take one), never above the model's own window, and asks Ollama not to cut the start of a long
// ask silently. A "context too long" answer from any target becomes a plain sentence, not a silent hop.
// No real model or network: the door's fetch is a stand-in. Proves the plumbing only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from './helpers/desk.js';
import { localContextTokens, FAILURE_LINES, failureKind, tooLongAnswer } from '../app/core/model-door.js';

const OLLAMA = 'http://ollama.test';
const GB = 1024 ** 3;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const ndjson = (lines) => new Response(lines.map(l => JSON.stringify(l)).join('\n') + '\n', { status: 200, headers: { 'content-type': 'application/x-ndjson' } });

/** window: the model's own context length in /api/show (null: this Ollama does not say). chat: (body, url) => Response. */
async function ctxDesk({ window = 8192, chat, keys = [], caps = ['completion', 'tools'] } = {}) {
  const t = await testDesk({ withFake: false });
  const s = t.core.settings;
  s.set('router.enabled', false); s.set('ollama.baseUrl', OLLAMA); s.set('model.defaultChain', ['ollama', 'keyed']);
  for (const p of keys) t.core.model.addKey(p, 'test-key-' + p + '-123456', 'Test', { tier: 'free' });
  const calls = [];
  t.core.model.fetch = async (u, init = {}) => {
    const url = String(u); let body = null; try { body = init.body ? JSON.parse(init.body) : null; } catch {}
    calls.push({ url, body });
    if (url === OLLAMA + '/api/tags') return json({ models: [{ name: 'qwen3:8b', size: 5e9, details: { parameter_size: '8B' } }] });
    if (url === OLLAMA + '/api/show') return json({ capabilities: caps, ...(window ? { model_info: { 'general.architecture': 'qwen3', 'qwen3.context_length': window } } : {}) });
    if (chat) { const r = await chat(body, url); if (r) return r; }
    if (url === OLLAMA + '/api/chat') return json({ model: body.model, message: { role: 'assistant', content: 'native answer' }, done: true, done_reason: 'stop', prompt_eval_count: 12, eval_count: 3 });
    if (url.endsWith('/chat/completions')) return json({ choices: [{ message: { content: 'openai answer' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 3 } });
    return json({ error: 'not here' }, 500);
  };
  return { t, calls };
}
const ask = (extra = {}) => ({ purpose: 'chat', messages: [{ role: 'system', content: 'Be short.' }, { role: 'user', content: 'hi' }], ...extra });

test('the safe default follows this PC\'s memory', () => {
  assert.equal(localContextTokens(4 * GB), 4096);
  assert.equal(localContextTokens(8 * GB), 8192);
  assert.equal(localContextTokens(16 * GB), 16384);
  assert.equal(localContextTokens(64 * GB), 32768);
  assert.equal(localContextTokens(0), 4096, 'memory not known: the smallest');
});

test('Ollama gets num_ctx on its own chat path, capped at the model\'s window, with no silent cut', async () => {
  const { t, calls } = await ctxDesk({ window: 8192 });
  try {
    t.core.settings.set('ollama.contextTokens', 16384);
    const r = await t.core.model.chat(ask({ temperature: 0.2, maxTokens: 50 }));
    assert.equal(r.text, 'native answer'); assert.equal(r.provider, 'ollama'); assert.deepEqual(r.usage, { input: 12, output: 3 });
    const c = calls.find(x => x.url === OLLAMA + '/api/chat');
    assert.ok(c, calls.map(x => x.url).join(' '));
    assert.equal(c.body.options.num_ctx, 8192, 'never above the model\'s own window');
    assert.equal(c.body.options.temperature, 0.2); assert.equal(c.body.options.num_predict, 50);
    assert.equal(c.body.truncate, false, 'too long is an answer, not a silent cut');
    assert.equal(c.body.stream, false);
    assert.ok(!calls.some(x => x.url.endsWith('/chat/completions')));
    t.core.settings.set('ollama.contextTokens', 4096); t.core.model.cache.clear();
    await t.core.model.chat(ask());
    assert.equal(calls.filter(x => x.url === OLLAMA + '/api/chat').at(-1).body.options.num_ctx, 4096, 'the owner\'s smaller size is kept');
  } finally { await t.close(); }
});

test('with no setting the size comes from this PC\'s memory', async () => {
  const { t, calls } = await ctxDesk({ window: 1048576 });
  try {
    await t.core.model.chat(ask());
    const c = calls.find(x => x.url === OLLAMA + '/api/chat');
    const os = await import('node:os');
    assert.equal(c.body.options.num_ctx, localContextTokens(os.totalmem()));
  } finally { await t.close(); }
});

test('tools, tool results, pictures and a streamed reply work on Ollama\'s own path', async () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  const { t, calls } = await ctxDesk({ caps: ['completion', 'tools', 'vision'], chat: (body, url) => {
    if (url !== OLLAMA + '/api/chat') return null;
    if (body.stream) return ndjson([{ message: { role: 'assistant', content: 'Hel' }, done: false }, { message: { role: 'assistant', content: 'lo' }, done: false }, { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 5, eval_count: 2 }]);
    return json({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'web_search', arguments: { q: 'tea' } } }] }, done: true, done_reason: 'stop' });
  } });
  try {
    const tools = [{ name: 'web_search', description: 'Search', parameters: { type: 'object', properties: { q: { type: 'string' } } } }];
    const r = await t.core.model.chat({ purpose: 'chat', tools, messages: [
      { role: 'user', content: [{ type: 'text', text: 'What is on this page?' }, { type: 'image_url', image_url: { url: PNG } }] },
      { role: 'assistant', content: '', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'web_search', arguments: '{"q":"x"}' } }] },
      { role: 'tool', tool_call_id: 'call_1', content: 'result text' },
    ] });
    assert.equal(r.toolCalls[0].name, 'web_search'); assert.deepEqual(r.toolCalls[0].args, { q: 'tea' }); assert.ok(r.toolCalls[0].id);
    const b = calls.find(x => x.url === OLLAMA + '/api/chat').body;
    assert.equal(b.tools[0].function.name, 'web_search');
    assert.equal(b.messages[0].content, 'What is on this page?'); assert.deepEqual(b.messages[0].images, ['iVBORw0KGgo=']);
    assert.deepEqual(b.messages[1].tool_calls, [{ function: { name: 'web_search', arguments: { q: 'x' } } }]);
    assert.equal(b.messages[2].role, 'tool'); assert.equal(b.messages[2].tool_name, 'web_search'); assert.equal(b.messages[2].content, 'result text');
    assert.doesNotMatch(JSON.stringify(b), /object Object/);
    let seen = '';
    const s = await t.core.model.chat(ask({ onDelta: (d) => { seen += d; } }));
    assert.equal(s.text, 'Hello'); assert.equal(seen, 'Hello'); assert.deepEqual(s.usage, { input: 5, output: 2 });
  } finally { await t.close(); }
});

test('an Ollama that does not report the model\'s window is called as before', async () => {
  const { t, calls } = await ctxDesk({ window: null });
  try {
    const r = await t.core.model.chat(ask());
    assert.equal(r.text, 'openai answer');
    assert.ok(calls.some(x => x.url === OLLAMA + '/v1/chat/completions'));
    assert.ok(!calls.some(x => x.url === OLLAMA + '/api/chat'));
  } finally { await t.close(); }
});

test('too long: a plain sentence, kept as its own kind, and a later model that answers says so', async () => {
  const tooLong = (url) => url === OLLAMA + '/api/chat' ? json({ error: 'the input length exceeds the context length' }, 400) : null;
  const { t } = await ctxDesk({ chat: (b, url) => tooLong(url) });
  try {
    // the ask is the larger part here (the door's line names the part that was too big: see model-door-wait.test.js)
    await assert.rejects(t.core.model.chat(ask({ messages: [{ role: 'system', content: 'Be short.' }, { role: 'user', content: 'Read this. '.repeat(40) }] })), (e) => {
      assert.equal(e.why, 'too_long'); assert.equal(e.attempts[0].kind, 'too_long');
      assert.match(e.message, /more text than/); assert.doesNotMatch(e.message, /HTTP|context length|undefined/);
      return true;
    });
  } finally { await t.close(); }
  const two = await ctxDesk({ keys: ['groq'], chat: (b, url) => tooLong(url) || (url.includes('groq') ? json({ choices: [{ message: { content: 'groq answer' }, finish_reason: 'stop' }] }) : null) });
  try {
    const r = await two.t.core.model.chat(ask());
    assert.equal(r.provider, 'groq');
    assert.match(r.notice, /could not take this much text at once/); assert.match(r.notice, /Ollama/);
  } finally { await two.t.close(); }
});

test('the usual "too long" answers of online providers are the same kind', () => {
  for (const [status, m] of [[400, 'This model\'s maximum context length is 8192 tokens.'], [400, 'prompt is too long: 210000 tokens > 200000 maximum'], [413, 'Request too large'], [400, 'The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).'], [400, 'the input length exceeds the context length']]) {
    assert.equal(tooLongAnswer(status, m), true, m);
  }
  assert.equal(tooLongAnswer(400, 'Invalid model name'), false);
  assert.equal(tooLongAnswer(429, 'Too many requests, tokens per minute exceeded'), false, 'a rate limit is not "too long"');
  assert.equal(failureKind(Object.assign(new Error('x'), { status: 400, tooLong: true })), 'too_long');
  assert.equal(failureKind(Object.assign(new Error('x'), { status: 400 })), 'failed');
  assert.match(FAILURE_LINES.too_long, /more text than/);
});

test('the settings route takes a context size in range and refuses one out of range', async () => {
  const { t } = await ctxDesk();
  try {
    assert.equal(t.core.settings.get('ollama.contextTokens'), 0, 'the default: worked out from this PC\'s memory');
    const ok = await t.call('/api/settings', { body: { 'ollama.contextTokens': 16384 } });
    assert.equal(ok.status, 200, ok.text); assert.equal(ok.json.settings['ollama.contextTokens'], 16384);
    for (const v of [50, 'big', -1, 99999999]) { const r = await t.call('/api/settings', { body: { 'ollama.contextTokens': v } }); assert.equal(r.status, 400, String(v)); assert.match(r.json.error, /Nothing was saved/); }
  } finally { await t.close(); }
});
