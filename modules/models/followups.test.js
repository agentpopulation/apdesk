// Models follow-ups (4 Dec 2026): licences inform and never block, the checked new models, the built-in engine taking
// category files, a context size from the PC's memory, the fit wording, the provider note, the small helper model choice.
// Plumbing only: no model is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseHTML } from 'linkedom';
import { check, joinFit } from './categories.js';
import { LocalEngine } from './local-engine.js';
import { recommend } from './hardware.js';
import { PROVIDER_TERMS } from './catalog.js';
import PINS from './local-engine.json' with { type: 'json' };

const raw = JSON.parse(fs.readFileSync(new URL('./categories.json', import.meta.url), 'utf8'));
const locals = raw.categories.flatMap(c => c.local.map(p => ({ ...p, cat: c.id })));
const named = (re) => locals.filter(p => re.test(p.tag || p.repo || ''));

test('licences inform, never block: a pick with a personal-use licence is listed and keeps its Download button', () => {
  const nc = { kind: 'ollama', tag: 'phonon:multilingual', gb: 0.1, maker: 'x', said: 'x', source: 'https://ollama.com/library/phonon/tags', checked: '2026-12-04', use: 'works', licence: 'CC BY-NC 4.0', commercial: false };
  const data = check({ checked: '2026-12-04', categories: [{ id: 'a', name: 'A', say: 'x', local: [nc], online: [] }] }, () => {});
  assert.equal(data.categories[0].local.length, 1, 'never dropped for its licence');
  const j = joinFit(data, { budgetGb: 20, installed: [] });
  assert.equal(j.categories[0].local[0].canDownload, true, 'the Download button stays');
});

test('the checked new models: in their categories with size, licence, release date and source; link-only ones say why; no unconfirmed one', () => {
  for (const [re, cats] of [[/^inkling-2-mini/, ['agents']], [/^nemotron-3\.5-bolt:e4b$/, ['small']], [/DaisyRose-27B-GGUF/, ['coding']], [/Ternary-Bonsai-2\.5-27B-GGUF/, ['agents']], [/Hy-MT3-30B-A3B-GGUF/, ['translation']]]) {
    const ps = named(re); assert.ok(ps.length, re + ' is listed');
    for (const c of cats) assert.ok(ps.some(p => p.cat === c), `${re} is under ${c}`);
    for (const p of ps) { assert.ok(p.gb > 0 && p.licence && /^\d{4}-\d{2}-\d{2}$/.test(p.released) && /^https:\/\//.test(p.source), re + ' has size, licence, date, source'); assert.notEqual(p.use, 'link-only'); }
  }
  assert.ok(named(/^nemotron-3\.5-bolt/).every(p => p.tag === 'nemotron-3.5-bolt:e4b'), 'the 4B pull, never :latest (the 25 GB one)');
  for (const re of [/Raon-1-mini/, /SenseNova-Loop-9B/, /Nemotron-3\.5-Rerank-8B/, /GigaChat4-37B-A4B/, /Aion-1\.0-Instruct-2\.3B/]) {
    const ps = named(re); assert.ok(ps.length, re + ' is listed');
    for (const p of ps) { assert.equal(p.use, 'link-only'); assert.ok(p.note && p.licence && p.released, re + ' says why it is link-only'); }
  }
  assert.ok(named(/GigaChat4/).every(p => p.commercial === false), 'a personal-use licence is marked, and still listed');
  const text = JSON.stringify(raw);
  assert.doesNotMatch(text, /olmicro|Nemotron 4\b|Nemotron-4|Nemotron[- ]3\.5[- ]Decision/i, 'nothing the check did not confirm, nothing it left out');
  for (const p of locals.filter(p => p.released)) assert.ok((String(p.said).match(/its maker says/g) || []).length <= 1, 'at most one maker score');
});

test('the built-in engine takes the plain llama.cpp files of the list: pinned with address, size and sha256; picks point at them', () => {
  const pinned = new Map(PINS.models.list.map(m => [m.id, m]));
  for (const id of ['daisyrose-27b', 'ternary-bonsai-2.5-27b', 'hy-mt3-30b-a3b', 'inkling-2-mini']) {
    const m = pinned.get(id); assert.ok(m, id + ' is pinned');
    assert.match(m.sha256, /^[0-9a-f]{64}$/); assert.ok(m.size > 1e9); assert.ok(m.url.startsWith('https://huggingface.co/') && m.url.includes(m.commit) && m.url.endsWith('/' + m.file));
    assert.equal(m.auto, false, id + ' is never picked for the owner by itself');
  }
  const withEngine = locals.filter(p => p.engine);
  assert.ok(withEngine.length >= 4); for (const p of withEngine) assert.ok(pinned.has(p.engine), p.engine + ' is pinned');
  const j = joinFit(check(raw), { budgetGb: 28.8, installed: [] });
  const ink = j.categories.find(c => c.id === 'agents').local.find(p => /^inkling-2-mini/.test(p.tag));
  assert.equal(ink.canDownload, true); assert.equal(ink.canEngine, true); assert.equal(ink.engineId, 'inkling-2-mini');
  const hy = j.categories.find(c => c.id === 'translation').local.find(p => /Hy-MT3/.test(p.repo));
  assert.equal(hy.canEngine, true); assert.equal(hy.canDownload, false, 'not on Ollama');
  // a file whose pin is missing stays link-only
  const lost = joinFit(check({ checked: '2026-12-04', categories: [{ id: 'a', name: 'A', say: 'x', online: [], local: [{ kind: 'hf', repo: 'a/b', file: 'c.gguf', gb: 3, maker: 'x', said: 'x', source: 'https://huggingface.co/a/b', checked: '2026-12-04', use: 'works', engine: 'not-pinned' }] }] }), { budgetGb: 30 });
  assert.equal(lost.categories[0].local[0].use, 'link-only'); assert.equal(lost.categories[0].local[0].canEngine, false);
  // the engine never picks one of these by itself
  const e = Object.create(LocalEngine.prototype); e.pins = PINS; e.platform = 'win32'; e.arch = 'x64';
  const big = { ramGb: 64, ramFreeGb: 40, gpu: { dedicated: true, vramGb: 32 } };
  assert.equal(e.pickModel(big, e.pickBuild(big)).id, 'granite-4.2-8b');
});

test('the context size is worked out from the PC\'s memory, within the model\'s own limit', () => {
  const e = Object.create(LocalEngine.prototype); e.pins = PINS; e.platform = 'linux'; e.arch = 'x64';
  const cpu = e.pickBuild({});
  const g3 = PINS.models.list.find(m => m.id === 'granite-4.2-3b');
  assert.equal(e.ctxFor(g3, { ramGb: 4 }, cpu), 8192, 'a small PC keeps 8192');
  assert.ok(e.ctxFor(g3, { ramGb: 32 }, cpu) > 8192, 'a 32 GB PC gets a longer context');
  assert.ok(e.ctxFor(g3, { ramGb: 512 }, cpu) <= 65536, 'never above the desk\'s ceiling');
  const hy = PINS.models.list.find(m => m.id === 'hy-mt3-30b-a3b');
  assert.equal(e.ctxFor(hy, { ramGb: 512 }, cpu), 8192, 'never above what the model\'s page gives');
  e.platform = 'win32'; const gpu = { ramGb: 32, gpu: { dedicated: true, vramGb: 32 } };
  const daisy = PINS.models.list.find(m => m.id === 'daisyrose-27b');
  const n = e.ctxFor(daisy, gpu, e.pickBuild(gpu)); assert.ok(n >= 8192 && n <= 65536 && [8192, 16384, 32768, 65536].includes(n));
});

test('the engine\'s budget on a Mac with Apple silicon, and pictures: no projector is loaded, so it cannot see', () => {
  const e = Object.create(LocalEngine.prototype);
  assert.equal(e.budget({ ramGb: 32, unified: true }, { gpu: 'metal' }), 24);
  assert.equal(e.budget({ ramGb: 32 }, { gpu: 'cpu' }), 24, 'the lead\'s ruling of 6 Dec 2026: 32 GB keeps 8 GB for the system, not 40%');
  assert.equal(e.budget({ ramGb: 16 }, { gpu: 'cpu' }), 16 * 0.6);
  assert.equal(typeof e.visionOk, 'function'); assert.equal(e.visionOk(), false);
});

test('fit wording for a PC with a strong graphics card and one with none, said as a rule of thumb', () => {
  const card = recommend({ ramGb: 32, gpu: { name: 'NVIDIA GeForce RTX 5090', vramGb: 31.8 } }).line;
  assert.match(card, /long task/i); assert.match(card, /room/i); assert.match(card, /rule of thumb/i);
  const none = recommend({ ramGb: 32, gpu: null, cpu: { cores: 4 } }).line;
  // fitting in memory is not being quick: the wait per answer is said, never "reading speed" (a 3B model on 4 cores: minutes)
  assert.doesNotMatch(none, /reading speed/i); assert.match(none, /Fitting in memory is not the same as being quick/);
  assert.match(none, /a 3B model takes about 3 minutes per answer here and an 8B model about 7 minutes/); assert.match(none, /mixture-of-experts/i); assert.match(none, /long tasks are slow/i); assert.match(none, /rule of thumb/i);
  assert.doesNotMatch(card + none, /\b(best|fastest|verified)\b/i);
});

test('OpenCode has its data-use line', () => { assert.match(PROVIDER_TERMS.opencode || '', /30 days/); });

// ---- the page, on a stand-in (no browser, no desk)
async function page(answers) {
  const { document, window } = parseHTML('<!doctype html><html><head></head><body><div id="root"></div><div id="toasts"></div><div id="modal" hidden></div></body></html>');
  Object.assign(globalThis, { document, Node: window.Node });
  Object.defineProperty(globalThis, 'window', { value: { matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} }, configurable: true, writable: true });
  const kit = await import('../../app/ui/kit.js');
  const posted = [];
  const ui = { ...kit, state: { settings: { 'model.small': '' }, agents: [], modules: [] }, on() {}, moduleOn: () => false, announce: () => () => {}, confirm: async () => true, toast: (t) => posted.push(['toast', String(t?.message || t)]),
    api: async (p, o) => { if (o?.body) posted.push([p, o.body]); if (p in answers) return structuredClone(answers[p]); if (p === 'settings') return { ok: true }; throw new Error('stand-in: ' + p); } };
  const { pages } = await import('./ui.js?followups');
  const el = document.getElementById('root');
  await pages.models.render(el, ui);
  await new Promise(r => setTimeout(r, 20));
  const click = async (b) => { b.dispatchEvent(new window.Event('click')); await new Promise(r => setTimeout(r, 30)); };
  const tab = (name) => click([...el.querySelectorAll('[role=tab]')].find(b => b.textContent === name));
  return { el, click, tab, posted, window };
}
const overview = (providers = []) => ({ online: true, active: [], router: { enabled: true, mode: 'builtin', shortName: 'Free API', name: 'Free API', models: [], upstreams: [], line: '' }, providers, testAll: null });

test('the Downloads tab: both buttons where both exist, the built-in engine download asks through its own route, Ollama said to be optional, one licence line', async () => {
  const p = { kind: 'ollama', tag: 'inkling-2-mini:latest', gb: 20, maker: 'Thinking Machines', said: 'x', source: 'https://ollama.com/library/inkling-2-mini', checked: '2026-12-04', released: '2026-11-20', use: 'works', licence: 'Apache 2.0', fits: true, canDownload: true, installed: false, engine: 'inkling-2-mini', engineId: 'inkling-2-mini', canEngine: true };
  const nc = { kind: 'hf', repo: 'ai-sage/GigaChat4-37B-A4B-GGUF', gb: 23.25, maker: 'ai-sage', said: 'x', source: 'https://huggingface.co/ai-sage/GigaChat4-37B-A4B-GGUF', checked: '2026-12-04', use: 'link-only', licence: 'Noncommercial License 1.0', commercial: false, fits: true, canDownload: false, canEngine: false };
  const cats = { checked: '2026-12-04', currency: 'INR', online: true, hardware: { line: 'x' }, ollama: { ok: true, models: [] }, ocr: { door: true, model: '' },
    categories: [{ id: 'agents', name: 'Agents and tools', say: 'x', local: [p, nc], online: [] }] };
  const answers = { 'm/models/overview': overview(), 'm/models/available': { groups: [] }, 'm/models/services': { services: [], many: false }, 'm/models/categories': cats, 'local-engine': { phase: 'none', on: true, model: null }, 'local-engine/get': { phase: 'downloading' } };
  const { el, click, tab, posted } = await page(answers);
  await tab('Downloads');
  assert.match(el.querySelector('[data-apd=dl-no-ollama]')?.textContent || '', /Ollama is not needed/);
  const rows = [...el.querySelectorAll('[data-apd=dl-row]')];
  assert.match(rows[0].querySelector('[data-apd=dl-get]').textContent, /Download with Ollama/);
  const eng = rows[0].querySelector('[data-apd=dl-engine]'); assert.ok(eng); assert.match(eng.textContent, /Download for the built-in engine/);
  await click(eng);
  assert.deepEqual(posted.find(x => x[0] === 'local-engine/get'), ['local-engine/get', { model: 'inkling-2-mini' }]);
  assert.ok(posted.some(x => x[0] === 'toast' && /approval/i.test(x[1])), 'it answers back');
  assert.match(rows[0].textContent, /Licence: Apache 2\.0/);
  assert.match(rows[1].textContent, /Licence: Noncommercial License 1\.0 · personal use only, per its maker/);
  assert.equal(rows[1].querySelectorAll('[data-apd=dl-licence]').length, 1, 'one licence line');
  assert.match(rows[0].textContent, /released .*2026/i);
});

test('the provider card shows its note under the name; the small helper model choice saves model.small', async () => {
  const prov = { id: 'opencode', name: 'OpenCode', tier: 'free-signup', freeNote: 'Some models are free for a while.', terms: 'x', keys: [], paid: 'account' };
  const answers = { 'm/models/overview': overview([prov]), 'm/models/services': { services: [], many: false },
    'm/models/available': { groups: [{ provider: 'ollama', label: 'Ollama on this PC', models: ['qwen3:1.7b'] }], defaultLabel: 'Desk default' }, agents: { agents: [] } };
  const { el, click, tab, posted, window } = await page(answers);
  await click(el.querySelector('[data-apd=provider-row]'));
  assert.match(el.querySelector('[data-apd=provider-note]')?.textContent || '', /free for a while/);
  await tab('Per agent');
  const sel = el.querySelector('[data-apd=model-small]'); assert.ok(sel, 'a Small helper model choice: ' + el.querySelector('.mdl-tabbody')?.textContent);
  const opt = [...sel.querySelectorAll('option')].find(o => o.textContent === 'qwen3:1.7b');
  [...sel.querySelectorAll('option')].forEach(o => o.toggleAttribute('selected', o === opt));
  sel.dispatchEvent(new window.Event('change')); await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(posted.find(x => x[0] === 'settings'), ['settings', { 'model.small': { provider: 'ollama', model: 'qwen3:1.7b' } }]);
});
