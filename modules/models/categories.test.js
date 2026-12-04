// Downloads by category: the data file, its checks, the fit for this PC, the route and the tab. Plumbing only; no model is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseHTML } from 'linkedom';
import { testDesk } from '../../test/helpers/desk.js';
import { USES, BANNED, check, loadCategories, joinFit } from './categories.js';

const raw = JSON.parse(fs.readFileSync(new URL('./categories.json', import.meta.url), 'utf8'));
const pick = (o = {}) => ({ kind: 'ollama', tag: 'qwen3:8b', gb: 5.2, maker: 'Qwen', said: 'a small model', source: 'https://ollama.com/library/qwen3/tags', checked: '2026-12-04', use: 'works', ...o });

test('the file: 20 categories, each with a local and an online side (or a reason why not), every pick with its source, use and date', () => {
  assert.equal(raw.categories.length, 20);
  assert.equal(new Set(raw.categories.map(c => c.id)).size, 20, 'ids are unique');
  for (const c of raw.categories) {
    assert.ok(c.name && c.say, c.id + ' has a name and a line');
    assert.ok(c.local.length || c.noneLocal, c.id + ': a local pick or the reason there is none');
    assert.ok(c.online.length || c.noneOnline, c.id + ': an online pick or the reason there is none');
    for (const p of [...c.local, ...c.online]) {
      assert.match(p.source, /^https:\/\//, `${c.id}: ${p.tag || p.model || p.repo} has a source address`);
      assert.ok(USES.includes(p.use), `${c.id}: use is one of ${USES}`);
      assert.match(p.checked, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(p.said, 'the maker\'s or the page\'s own words');
    }
  }
  const text = JSON.stringify(raw);
  assert.doesNotMatch(text, BANNED, 'never "best", "fastest" or "verified"');
  assert.doesNotMatch(text, /\$/, 'no dollar amounts in words: prices are numbers, shown in the owner\'s currency');
  // a licence that forbids business use says so
  const nc = raw.categories.flatMap(c => c.local).filter(p => /NC/.test(p.licence || ''));
  assert.ok(nc.length >= 1 && nc.every(p => p.commercial === false), 'non-commercial licences are marked');
  // nothing the research left unconfirmed: no Lyria price, no audio-in Ollama model
  assert.doesNotMatch(text, /lyria|lfm3-audio/i);
  // the checks keep every pick of the shipped file
  const logs = []; const c = check(raw, (...a) => logs.push(a.join(' ')));
  assert.deepEqual(logs, []); assert.equal(c.categories.length, 20);
});

test('the loader drops a pick with a banned word, no source, no use, no date or a bad tag, with a log line each', () => {
  const data = { checked: '2026-12-04', categories: [{ id: 'chat', name: 'Chat', say: 'x', local: [
    pick(), pick({ said: 'the best small model' }), pick({ source: '' }), pick({ use: 'maybe' }), pick({ checked: null }), pick({ tag: 'qwen3; rm -rf' }), pick({ source: 'http://example.com' }),
  ], online: [{ provider: 'openrouter', model: 'a:free', free: true, said: 'Fastest model', source: 'https://openrouter.ai/api/v1/models', checked: '2026-12-04', use: 'works' }] }] };
  const logs = []; const c = check(data, (...a) => logs.push(a.join(' ')));
  assert.equal(c.categories[0].local.length, 1); assert.equal(c.categories[0].online.length, 0);
  assert.equal(logs.length, 7, logs.join('\n'));
  assert.ok(logs.every(l => /dropped/.test(l)));
  assert.equal(loadCategories(() => {}).categories.length, 20);
});

test('the fit for this PC, the OCR door and prices in the owner\'s currency', () => {
  const data = { checked: '2026-12-04', categories: [
    { id: 'ocr', name: 'OCR', say: 'x', local: [pick({ tag: 'glm-ocr', gb: 2.7, needs: 'ocr' }), pick({ tag: 'huge:120b', gb: 120 }), pick({ kind: 'hf', tag: undefined, repo: 'a/b', file: 'c.gguf', gb: 3, use: 'link-only', source: 'https://huggingface.co/a/b' })],
      online: [{ provider: 'openrouter', model: 'q/q', priceUsd: { in: 0.15, out: 0.47 }, said: 'x', source: 'https://openrouter.ai/api/v1/models', checked: '2026-12-04', use: 'works', needs: 'ocr' }] },
  ] };
  const c = check(data, () => {});
  const small = joinFit(c, { budgetGb: 16 * 0.6, ocrDoor: false, installed: ['glm-ocr:latest'], rate: 88 });
  const [ocr, huge, hf] = small.categories[0].local;
  assert.equal(huge.fits, false, '120 GB never fits 16 GB of RAM'); assert.equal(huge.canDownload, false, 'no Download button for what does not fit');
  assert.equal(ocr.use, 'after-build', 'OCR is not "works" without the OCR door'); assert.equal(ocr.installed, true);
  assert.equal(hf.canDownload, false, 'a link-only pick never gets a Download button'); assert.equal(hf.fits, true);
  const on = small.categories[0].online[0];
  assert.equal(on.use, 'after-build'); assert.equal(on.price.inMinor, Math.round(0.15 * 88 * 100)); assert.equal(on.price.outMinor, Math.round(0.47 * 88 * 100));
  const withDoor = joinFit(c, { budgetGb: 30, ocrDoor: true, installed: [], rate: 1 });
  assert.equal(withDoor.categories[0].local[0].use, 'works'); assert.equal(withDoor.categories[0].local[0].canDownload, true);
});

test('GET /categories: 20 categories, fit joined, OCR "after-build" without the Files module, prices in the owner\'s currency', async () => {
  const t = await testDesk({ modules: ['models'] });
  try {
    t.core.settings.set('currency', 'INR');
    const r = (await t.call('/api/m/models/categories')).json;
    assert.equal(r.categories.length, 20); assert.equal(r.currency, 'INR');
    const ocr = r.categories.find(c => c.id === 'ocr');
    assert.ok(ocr.local.every(p => p.use !== 'works'), 'the OCR door is not here, so no OCR pick says it works');
    assert.equal(r.ocr.door, false);
    assert.ok(r.categories.flatMap(c => c.local).every(p => typeof p.canDownload === 'boolean'));
    assert.ok(r.categories.flatMap(c => c.local).filter(p => p.use === 'link-only').every(p => !p.canDownload));
    const paid = r.categories.flatMap(c => c.online).find(p => p.price?.inMinor > 0);
    assert.ok(paid, 'a paid price is given in minor units of the owner\'s currency');
    assert.match(r.hardware.line, /\S/);
  } finally { await t.close(); }
});

// ---- the tab, on a stand-in page (no browser, no desk)
async function page(answers) {
  const { document, window } = parseHTML('<!doctype html><html><head></head><body><div id="root"></div><div id="toasts"></div><div id="modal" hidden></div></body></html>');
  Object.assign(globalThis, { document, Node: window.Node });
  Object.defineProperty(globalThis, 'window', { value: { matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} }, configurable: true, writable: true });
  const kit = await import('../../app/ui/kit.js');
  const posted = [];
  const ui = { ...kit, state: { settings: {}, agents: [], modules: [] }, on() {}, moduleOn: () => false, announce: () => () => {}, toast: (t) => posted.push(['toast', String(t?.message || t)]),
    api: async (p, o) => { if (o?.body) posted.push([p, o.body]); if (p in answers) return structuredClone(answers[p]); if (p === 'm/models/available') return { groups: [] }; if (p === 'settings') return { ok: true }; throw new Error('stand-in: ' + p); } };
  const { pages } = await import('./ui.js');
  const el = document.getElementById('root');
  await pages.models.render(el, ui);
  await new Promise(r => setTimeout(r, 20));
  const click = async (b) => { b.dispatchEvent(new window.Event('click')); await new Promise(r => setTimeout(r, 20)); };
  return { el, click, posted, window };
}

test('the Downloads tab: chips, two columns, the use in plain words, no button on a link-only pick, the OCR choice saved through settings', async () => {
  const lp = (o) => ({ kind: 'ollama', gb: 2.7, maker: 'Z.ai', said: 'reads scans', source: 'https://ollama.com/library/glm-ocr/tags', checked: '2026-12-04', use: 'works', fits: true, canDownload: true, installed: false, ...o });
  const cats = {
    checked: '2026-12-04', currency: 'INR', online: true, hardware: { line: 'A Mac with Apple silicon and 32 GB of memory, shared between the processor and graphics. This is a rule of thumb, not a test on this PC.' }, ollama: { ok: true, models: ['glm-ocr:latest', 'qwen3:8b'] }, ocr: { door: true, model: '' },
    categories: [
      { id: 'chat', name: 'Everyday chat', say: 'Answers questions.', local: [lp({ tag: 'qwen3:8b', gb: 5.2 })], online: [{ provider: 'openrouter', providerName: 'OpenRouter', model: 'g/x:free', free: true, said: 'free model', source: 'https://openrouter.ai/api/v1/models', checked: '2026-12-04', use: 'works' }] },
      { id: 'ocr', name: 'Reading scans (OCR)', say: 'Turns scans into text.', local: [lp({ tag: 'glm-ocr', installed: true, canDownload: false }), lp({ kind: 'hf', tag: undefined, repo: 'datalab-to/chandra-ocr-2', gb: 10.6, use: 'link-only', canDownload: false, source: 'https://huggingface.co/datalab-to/chandra-ocr-2', commercial: false, licence: 'modified OpenRAIL-M' }), lp({ tag: 'huge:120b', gb: 120, fits: false, canDownload: false })],
        online: [{ provider: 'openrouter', providerName: 'OpenRouter', model: 'q/q', priceUsd: { in: 0.15, out: 0.47 }, price: { inMinor: 1320, outMinor: 4136 }, said: 'reads pictures', source: 'https://openrouter.ai/api/v1/models', checked: '2026-12-04', use: 'works' }] },
    ],
  };
  const answers = {
    'm/models/overview': { online: true, active: [], router: { enabled: true, mode: 'builtin', shortName: 'Free API', name: 'Free API', models: [], upstreams: [], line: '' }, providers: [], testAll: null },
    'm/models/services': { services: [], many: false }, 'm/models/categories': cats,
  };
  const { el, click, posted, window } = await page(answers);
  const tab = [...el.querySelectorAll('[role=tab]')].find(b => b.textContent === 'Downloads');
  assert.ok(tab, 'a Downloads tab'); await click(tab);
  const chips = [...el.querySelectorAll('[data-apd=dl-chip]')]; assert.equal(chips.length, 2);
  assert.ok(el.querySelector('[data-apd=dl-local]') && el.querySelector('[data-apd=dl-online]'), 'two columns: On this PC and Online');
  await click(chips[1]);
  const rows = [...el.querySelectorAll('[data-apd=dl-row]')];
  assert.equal(rows.length, 4);
  const chandra = rows.find(r => /chandra/.test(r.textContent));
  assert.ok(!chandra.querySelector('[data-apd=dl-get]'), 'a link-only pick has no Download button');
  assert.match(chandra.textContent, /huggingface\.co\/datalab-to\/chandra-ocr-2/, 'its page address is shown as text');
  assert.match(chandra.textContent, /Licence: modified OpenRAIL-M · personal use only, per its maker/, 'a licence that limits business use says so, in one plain line');
  assert.match(rows[0].textContent, /as listed by its maker on .*2026; not yet tried on this desk/i);
  assert.match(rows[0].textContent, /On this PC/, 'an installed model says so instead of a button');
  const huge = rows.find(r => /huge/.test(r.textContent));
  assert.ok(!huge.querySelector('[data-apd=dl-get]')); assert.match(huge.textContent, /Too large for this PC/);
  assert.match(rows[3].textContent, /₹13\.20/, 'price in the owner\'s currency');
  assert.doesNotMatch(el.textContent, /\$|\b(best|fastest|verified)\b/i);
  assert.match(el.textContent, /rule of thumb/i);
  // OCR: the owner picks which installed model reads scans; it is saved through Settings and answers back
  const sel = el.querySelector('[data-apd=ocr-model]'); assert.ok(sel);
  assert.deepEqual([...sel.querySelectorAll('option')].map(o => o.value), ['', 'glm-ocr:latest', 'qwen3:8b']);
  [...sel.querySelectorAll('option')].forEach(o => o.toggleAttribute('selected', o.value === 'glm-ocr:latest')); assert.equal(sel.value, 'glm-ocr:latest'); sel.dispatchEvent(new window.Event('change')); await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(posted.find(p => p[0] === 'settings'), ['settings', { 'ocr.model': 'glm-ocr:latest' }]);
  assert.ok(posted.some(p => p[0] === 'toast' && /Saved/.test(p[1])));
});

test('a pick that fits in memory but is too slow on this processor says so, with the wait per answer in plain words', async () => {
  const { answerWait } = await import('./hardware.js');
  const cpu4 = { cpu: { cores: 4 } };
  const data = { checked: '2026-12-04', categories: [{ id: 'chat', name: 'Everyday chat', say: 'x', local: [pick({ tag: 'small:3b', gb: 2.2 }), pick({ tag: 'big:27b', gb: 7.7 })], online: [] }] };
  const j = joinFit(data, { budgetGb: 9.2, wait: (gb) => answerWait(gb, cpu4) });
  const [small, big] = j.categories[0].local;
  assert.equal(small.fits, true); assert.equal(small.usable, true); assert.match(small.waitLine, /takes about 3 minutes per answer/);
  assert.equal(big.fits, true, 'it fits in memory'); assert.equal(big.usable, false, 'but it is not usable here');
  assert.match(big.waitLine, /^Fits in memory, but too slow to use on this PC's processor \(4 cores\): an ask with the desk's tools would take about 11 minutes per answer\.$/);
  // the page shows it in plain words, no emoji and no bold beyond the pick's name
  const lp = (o) => ({ kind: 'ollama', maker: 'Test', said: 'a model', source: 'https://ollama.com/library/x/tags', checked: '2026-12-04', use: 'works', fits: true, canDownload: true, installed: false, ...o });
  const cats = { checked: '2026-12-04', currency: 'INR', online: true, hardware: { line: 'No graphics card. This is a rule of thumb, not a test on this PC.' }, ollama: { ok: true, models: [] }, ocr: { door: false, model: '' },
    categories: [{ id: 'chat', name: 'Everyday chat', say: 'Answers questions.', local: [lp({ tag: 'small:3b', gb: 2.2, usable: true, waitLine: small.waitLine }), lp({ tag: 'big:27b', gb: 7.7, usable: false, waitLine: big.waitLine })], online: [] }] };
  const answers = { 'm/models/overview': { online: true, active: [], router: { enabled: true, mode: 'builtin', shortName: 'Free API', name: 'Free API', models: [], upstreams: [], line: '' }, providers: [], testAll: null }, 'm/models/services': { services: [], many: false }, 'm/models/categories': cats };
  const { el, click } = await page(answers);
  await click([...el.querySelectorAll('[role=tab]')].find(b => b.textContent === 'Downloads'));
  const rows = [...el.querySelectorAll('[data-apd=dl-row]')];
  const bigRow = rows.find(r => /big:27b/.test(r.textContent)); const smallRow = rows.find(r => /small:3b/.test(r.textContent));
  assert.match(bigRow.textContent, /fits in memory, too slow on this PC/); assert.doesNotMatch(bigRow.textContent, /fits this PC/);
  assert.match(bigRow.querySelector('[data-apd=dl-wait]').textContent, /about 11 minutes per answer/);
  assert.match(smallRow.textContent, /fits this PC/); assert.match(smallRow.querySelector('[data-apd=dl-wait]').textContent, /about 3 minutes per answer/);
  assert.equal(bigRow.querySelectorAll('b, strong').length, 1, 'only the name is bold');
  assert.doesNotMatch(el.textContent, /\p{Extended_Pictographic}/u);
});
