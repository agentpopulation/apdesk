// The small helper model: purpose 'small' starts with the owner's own pick (model.small) when he set one. Every other
// purpose keeps its chain, and with no pick 'small' keeps it too. The settings route takes model.small and ocr.model.
// No real model or network: the door's fetch is a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from './helpers/desk.js';

async function smallDesk() {
  const t = await testDesk({ withFake: false });
  const s = t.core.settings;
  s.set('router.enabled', true); s.set('router.builtin', true); s.set('ollama.baseUrl', 'http://ollama.test');
  s.set('model.defaultChain', ['router', 'ollama', 'keyed']);
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  const calls = [];
  t.core.model.fetch = async (u, init = {}) => {
    const url = String(u); let body = null; try { body = init.body ? JSON.parse(init.body) : null; } catch {}
    calls.push({ url, body });
    if (url.endsWith('/api/tags')) return json({ models: [{ name: 'llama3.2:1b', size: 1e9, details: { parameter_size: '1.2B' } }, { name: 'qwen3:8b', size: 5e9, details: { parameter_size: '8B' } }] });
    if (url.endsWith('/api/show')) return json({ capabilities: ['completion', 'tools'] });
    if (url.endsWith('/chat/completions')) return json({ choices: [{ message: { content: 'FROM ' + body.model }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 3 } });
    return json({ error: 'not here' }, 500);
  };
  return { t, calls };
}
const steps = (chain) => chain.map(c => c.provider + '/' + (c.model || '-'));

test('with no pick, purpose small walks the same chain as a chat', async () => {
  const { t } = await smallDesk();
  try {
    const m = t.core.model;
    assert.deepEqual(steps(await m.chainFor(null, { purpose: 'small' })), steps(await m.chainFor(null, { purpose: 'chat' })));
    assert.equal(t.core.settings.get('model.small'), '', 'the default is no pick');
    assert.equal(t.core.settings.get('ocr.model'), '', 'the default is no OCR model');
  } finally { await t.close(); }
});

test('the owner\'s small pick goes first for purpose small, and only there', async () => {
  const { t, calls } = await smallDesk();
  try {
    const m = t.core.model;
    const before = { chat: steps(await m.chainFor(null, { purpose: 'chat' })), research: steps(await m.chainFor(null, { purpose: 'research', tools: [{ name: 'x' }] })) };
    t.core.settings.set('model.small', { provider: 'ollama', model: 'llama3.2:1b' });
    const small = await m.chainFor(null, { purpose: 'small' });
    assert.equal(small[0].provider, 'ollama'); assert.equal(small[0].model, 'llama3.2:1b');
    assert.equal(steps(small).filter(s => s === 'ollama/llama3.2:1b').length, 1, 'tried once');
    // a small local model is not sent to the back on a call with tools when it is the owner's own small pick
    const withTools = await m.chainFor(null, { purpose: 'small', tools: [{ name: 'x', description: 'x' }] });
    assert.equal(withTools[0].model, 'llama3.2:1b');
    assert.deepEqual(steps(await m.chainFor(null, { purpose: 'chat' })), before.chat, 'a chat is unchanged');
    assert.deepEqual(steps(await m.chainFor(null, { purpose: 'research', tools: [{ name: 'x' }] })), before.research, 'research is unchanged');
    const r = await m.chat({ purpose: 'small', messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(r.provider, 'ollama'); assert.equal(r.model, 'llama3.2:1b');
    assert.ok(calls.some(c => c.body?.model === 'llama3.2:1b'));
  } finally { await t.close(); }
});

test('no paid model is put first unless the owner picked it; an explicit model still wins', async () => {
  const { t } = await smallDesk();
  try {
    const m = t.core.model;
    const chain = await m.chainFor(null, { purpose: 'small' });
    assert.ok(chain.every(c => c.why !== 'small pick'), 'no pick, nothing added');
    t.core.settings.set('model.small', { provider: 'ollama', model: 'llama3.2:1b' });
    const r = await m.chat({ purpose: 'small', model: { provider: 'ollama', model: 'qwen3:8b' }, messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(r.model, 'qwen3:8b');
  } finally { await t.close(); }
});

test('the settings route takes model.small and ocr.model, and refuses a wrong shape with a plain reason', async () => {
  const { t } = await smallDesk();
  try {
    const ok = await t.call('/api/settings', { body: { 'model.small': { provider: 'ollama', model: 'llama3.2:1b' }, 'ocr.model': 'glm-ocr:latest' } });
    assert.equal(ok.status, 200, ok.text);
    assert.deepEqual(ok.json.settings['model.small'], { provider: 'ollama', model: 'llama3.2:1b' });
    assert.equal(ok.json.settings['ocr.model'], 'glm-ocr:latest');
    const off = await t.call('/api/settings', { body: { 'model.small': '', 'ocr.model': '' } });
    assert.equal(off.status, 200); assert.equal(off.json.settings['model.small'], ''); assert.equal(off.json.settings['ocr.model'], '');
    for (const bad of [{ 'model.small': 'qwen3' }, { 'model.small': { provider: 'nobody', model: 'x' } }, { 'model.small': { provider: 'ollama' } }, { 'ocr.model': { a: 1 } }, { 'ocr.model': 'a b; rm' }]) {
      const r = await t.call('/api/settings', { body: bad });
      assert.equal(r.status, 400, JSON.stringify(bad)); assert.match(r.json.error, /Nothing was saved/);
      assert.doesNotMatch(r.json.error, /undefined|object Object/);
    }
  } finally { await t.close(); }
});
