// A picture goes only to a model that can see it. A target that cannot read pictures is skipped and never called with
// picture parts; with none left the door says so in a plain sentence. A caller may ask for models on this PC only.
// No real model or network is used: the door's fetch is a stand-in that records every request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from './helpers/desk.js';
import { NO_LOCAL_VISION } from '../app/core/model-door.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const picture = (extra = {}) => ({ messages: [{ role: 'system', content: 'Copy the text exactly.' }, { role: 'user', content: [{ type: 'text', text: 'Read this page.' }, { type: 'image_url', image_url: { url: PNG } }] }], ...extra });
const OLLAMA = 'http://ollama.test';

/** A desk whose every outside request is answered by a stand-in. models: the Ollama models, each { name, caps }. */
async function visionDesk({ models = [], keys = [] } = {}) {
  const t = await testDesk({ withFake: false });
  const s = t.core.settings;
  s.set('router.enabled', true); s.set('router.builtin', true); s.set('router.baseUrl', 'http://router.test/v1'); s.set('ollama.baseUrl', OLLAMA);
  for (const [p, tier] of keys) t.core.model.addKey(p, 'test-key-' + p + '-123456', 'Test', { tier });
  const calls = [];
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  t.core.model.fetch = async (u, init = {}) => {
    const url = String(u); let body = null; try { body = init.body ? JSON.parse(init.body) : null; } catch {}
    calls.push({ url, body });
    if (url === OLLAMA + '/api/tags') return json({ models: models.map(m => ({ name: m.name, size: 5e9, details: { parameter_size: '7B' } })) });
    if (url === OLLAMA + '/api/show') { const m = models.find(x => x.name === body?.model); return json(m?.caps ? { capabilities: m.caps } : {}); }
    if (url.endsWith('/chat/completions')) return json({ choices: [{ message: { content: 'TEXT FROM ' + body.model }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 3 } });
    if (url.endsWith('/messages')) return json({ content: [{ type: 'text', text: 'TEXT FROM ' + body.model }], stop_reason: 'end_turn', usage: { input_tokens: 3, output_tokens: 3 } });
    return json({ error: 'not here' }, 500);
  };
  const withPicture = () => calls.filter(c => JSON.stringify(c.body || {}).includes('image_url') || JSON.stringify(c.body || {}).includes('"image"'));
  return { t, calls, withPicture };
}

test('a picture goes to the Ollama model that can see, not to the default text model or the free hosts', async () => {
  const { t, withPicture } = await visionDesk({ models: [{ name: 'llama3.1:8b', caps: ['completion', 'tools'] }, { name: 'qwen2.5vl:7b', caps: ['completion', 'vision'] }] });
  try {
    const r = await t.core.model.chat(picture({ purpose: 'vision' }));
    assert.equal(r.provider, 'ollama'); assert.equal(r.model, 'qwen2.5vl:7b'); assert.equal(r.local, true);
    assert.equal(r.text, 'TEXT FROM qwen2.5vl:7b');
    assert.deepEqual(withPicture().map(c => c.url), [OLLAMA + '/v1/chat/completions'], 'only the model that can see got the picture');
    assert.ok(r.attempts.some(a => a.provider === 'router' && a.skipped && a.kind === 'no_vision'), 'the free hosts were skipped, not tried');
  } finally { await t.close(); }
});

test('an image part alone (no purpose) is enough: a keyed provider without picture models is skipped', async () => {
  const { t, withPicture } = await visionDesk({ models: [{ name: 'llama3.1:8b', caps: ['completion'] }], keys: [['groq', 'free'], ['gemini', 'free']] });
  try {
    const r = await t.core.model.chat(picture({ purpose: 'chat' }));
    assert.equal(r.provider, 'gemini'); assert.equal(r.local, false);
    assert.ok(withPicture().every(c => c.url.includes('generativelanguage.googleapis.com')), withPicture().map(c => c.url).join(' '));
  } finally { await t.close(); }
});

test('nothing can see: a plain error, no made-up answer, and no target got the picture', async () => {
  const { t, withPicture } = await visionDesk({ models: [{ name: 'llama3.1:8b', caps: ['completion', 'tools'] }, { name: 'old:7b', caps: null }], keys: [['groq', 'free']] });
  try {
    await assert.rejects(t.core.model.chat(picture({ purpose: 'vision' })), (e) => {
      assert.equal(e.code, 'no_vision'); assert.match(e.message, /read pictures/); assert.doesNotMatch(e.message, /object Object|HTTP|undefined/);
      return true;
    });
    // purpose 'vision' with text only skips text models too
    await assert.rejects(t.core.model.chat({ purpose: 'vision', messages: [{ role: 'user', content: 'what is in the picture?' }] }), { code: 'no_vision' });
    assert.equal(withPicture().length, 0);
  } finally { await t.close(); }
});

test('an explicit pick that cannot see is not called with the picture', async () => {
  const { t, calls } = await visionDesk({ keys: [['groq', 'free']] });
  try {
    await assert.rejects(t.core.model.chat(picture({ model: { provider: 'groq', model: 'openai/gpt-oss-120b' } })), { code: 'no_vision' });
    assert.ok(!calls.some(c => c.url.includes('groq.com')));
  } finally { await t.close(); }
});

test('localOnly: an online model that can see is never asked; with no local one the agreed sentence and code', async () => {
  const { t, calls } = await visionDesk({ models: [{ name: 'llama3.1:8b', caps: ['completion', 'tools'] }], keys: [['gemini', 'free']] });
  try {
    await assert.rejects(t.core.model.chat(picture({ purpose: 'vision', localOnly: true })), (e) => { assert.equal(e.code, 'no_local_vision'); assert.equal(e.message, NO_LOCAL_VISION); return true; });
    assert.equal(NO_LOCAL_VISION, 'No model on this PC can read pictures. Get one under Models, Downloads, OCR, or choose an online one for this file.');
    assert.ok(!calls.some(c => !c.url.startsWith(OLLAMA)), calls.map(c => c.url).join(' '));
    // an explicit online pick is refused too when the caller asked for this PC only
    await assert.rejects(t.core.model.chat(picture({ purpose: 'vision', localOnly: true, model: { provider: 'gemini', model: 'gemini-3.6-flash' } })), { code: 'no_local_vision' });
    assert.ok(!calls.some(c => c.url.includes('googleapis')));
  } finally { await t.close(); }
});

test('localOnly with a local model that can see: it reads, even when the owner\'s chain has no Ollama step', async () => {
  const { t, calls } = await visionDesk({ models: [{ name: 'gemma3:4b', caps: ['completion', 'vision'] }], keys: [['gemini', 'free']] });
  try {
    t.core.settings.set('model.defaultChain', ['gemini', 'router']);
    const r = await t.core.model.chat(picture({ purpose: 'vision', localOnly: true }));
    assert.equal(r.provider, 'ollama'); assert.equal(r.local, true);
    assert.ok(!calls.some(c => c.url.includes('googleapis') || c.url.includes('router.test')));
  } finally { await t.close(); }
});

test('Anthropic: a data URL becomes an image part; parts never turn into [object Object]', async () => {
  const { t, calls } = await visionDesk();
  try {
    const target = { provider: 'anthropic', api: 'anthropic', baseUrl: 'https://api.anthropic.test/v1', model: 'claude-test', key: 'k', headers: {} };
    const msgs = picture().messages.concat([{ role: 'assistant', content: [{ type: 'text', text: 'Done.' }] }, { role: 'user', content: 'Thanks' }]);
    const r = await t.core.model.callAnthropic(target, { messages: msgs }, new AbortController().signal);
    assert.equal(r.text, 'TEXT FROM claude-test');
    const sent = calls.find(c => c.url.endsWith('/messages')).body;
    assert.doesNotMatch(JSON.stringify(sent), /object Object/);
    assert.equal(sent.system, 'Copy the text exactly.');
    assert.deepEqual(sent.messages[0].content[0], { type: 'text', text: 'Read this page.' });
    assert.deepEqual(sent.messages[0].content[1], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG.split(',')[1] } });
    assert.deepEqual(sent.messages[1].content, [{ type: 'text', text: 'Done.' }]);
    assert.equal(sent.messages[2].content, 'Thanks');
    // a picture Anthropic cannot take is a failed hop with a plain reason, never sent as text
    await assert.rejects(t.core.model.callAnthropic(target, { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/tiff;base64,AAAA' } }] }] }, new AbortController().signal), /picture/);
  } finally { await t.close(); }
});
