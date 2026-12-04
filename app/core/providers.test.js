// The provider list: every free-with-sign-up note says when it was read, OpenCode is paid and its app-only free
// models are never listed or called, and the picture flags are patterns the door can use.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { testDesk } from '../../test/helpers/desk.js';

const CAT = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'providers.json'), 'utf8'));
const P = CAT.providers;
const DATE = /\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* 20\d\d\b/;

test('every free-with-sign-up note that the research corrected says when it was read', () => {
  for (const id of ['openrouter', 'groq', 'gemini', 'mistral', 'cerebras']) assert.match(P[id].freeNote || '', DATE, id);
  assert.match(P.mistral.freeNote, /cannot call the API|no free API/i);
  assert.match(P.cerebras.freeNote, /trial/i); assert.doesNotMatch(P.cerebras.freeNote, /daily token limits/);
  assert.match(P.gemini.freeNote, /improve/i);
  assert.match(P.openrouter.freeNote, /50 a day/); assert.match(P.groq.freeNote, /1,000 a day/);
  for (const p of Object.values(P)) assert.doesNotMatch(p.freeNote || '', /\$|best|fastest|verified/i, p.name);
});

test('the order of default and other models is unchanged', () => {
  assert.equal(P.openrouter.defaultModel, 'google/gemma-4-31b-it:free');
  assert.deepEqual(P.openrouter.altModels, ['nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-26b-a4b-it:free']);
  assert.equal(P.gemini.defaultModel, 'gemini-3.6-flash');
  assert.deepEqual(P.gemini.altModels, ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
  assert.equal(P.groq.defaultModel, 'llama-3.3-70b-versatile');
});

test('OpenCode is paid, OpenAI-compatible, and says its free models work only inside its own app', () => {
  const o = P.opencode;
  assert.ok(o); assert.equal(o.tier, 'paid'); assert.equal(o.api, 'openai');
  assert.equal(o.baseUrl, 'https://opencode.ai/inference/openai/v1');
  assert.match(o.freeNote, /Seaglass Alpha/); assert.match(o.freeNote, /only inside the OpenCode app/); assert.match(o.freeNote, DATE);
  assert.ok(new RegExp(o.appOnlyModels).test('seaglass-alpha-free') && new RegExp(o.appOnlyModels).test('big-pickle'));
  assert.ok(!new RegExp(o.appOnlyModels).test(o.defaultModel), 'the default is a paid model');
});

test('picture flags: patterns compile, the free hosts are marked only where true, the OCR picks can see', () => {
  for (const [id, p] of Object.entries(P)) if (p.visionModels) assert.doesNotThrow(() => new RegExp(p.visionModels, 'i'), id);
  const sees = (id, m) => new RegExp(P[id].visionModels, 'i').test(m);
  assert.ok(sees('gemini', P.gemini.defaultModel)); assert.ok(sees('openrouter', P.openrouter.defaultModel));
  assert.ok(sees('openrouter', 'nvidia/nemotron-3.5-super-vl:free')); assert.ok(!sees('openrouter', 'nvidia/nemotron-3-ultra-550b-a55b:free'));
  assert.equal(P.groq.visionModels, undefined, 'not marked without a source');
  for (const u of CAT.freeRouter.upstreams) assert.notEqual(u.vision, true, u.id + ' has no picture model in its list');
});

test('OpenCode through the door: its public list is read without a key, app-only free ids are dropped and never called', async () => {
  const t = await testDesk({ withFake: false });
  const urls = [];
  t.core.model.fetch = async (u, init = {}) => {
    urls.push(String(u));
    if (String(u) === P.opencode.modelsUrl) return new Response(JSON.stringify({ data: [{ id: 'seaglass-alpha-free' }, { id: 'big-pickle' }, { id: 'glm-5.3-flash' }, { id: 'qwen3.8-flash' }] }), { headers: { 'content-type': 'application/json' } });
    return new Response('{}', { status: 500 });
  };
  try {
    const c = await t.core.model.modelCatalog('opencode');
    assert.equal(c.needsKey, false); assert.deepEqual(c.models.map(m => m.id), ['glm-5.3-flash', 'qwen3.8-flash']);
    assert.equal(urls[0], 'https://opencode.ai/inference/v1/models');
    t.core.model.addKey('opencode', 'test-key-opencode-1234', 'Test');
    const steps = await t.core.model.targets({ provider: 'opencode', model: 'seaglass-alpha-free' }, {});
    assert.deepEqual(steps, [], 'an app-only free model is never called');
    assert.deepEqual((await t.core.model.listModels('opencode')), ['glm-5.3-flash', 'qwen3.8-flash']);
  } finally { await t.close(); }
});
