// The OCR door: scanned PDFs and pictures become text through a model that can see. No real model and no network:
// the model door's fetch is a stand-in that records every request. A stand-in answer is plumbing, never proof of a model.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { testDesk } from '../../test/helpers/desk.js';
import { encodePng, decodePng, scaleDown } from './png.js';
import { pagePictures, parsePages, pictureSize, MAX_PAGES } from './ocr.js';

const fx = (n) => fs.readFileSync(new URL('./fixtures/ocr/' + n, import.meta.url));
const OLLAMA = 'http://ollama.test';
const SEES = [{ name: 'llama3.1:8b', caps: ['completion', 'tools'] }, { name: 'qwen2.5vl:7b', caps: ['completion', 'vision'] }];
const TEXT_ONLY = [{ name: 'llama3.1:8b', caps: ['completion', 'tools'] }];

async function desk({ models = SEES, keys = [], answer = () => 'Invoice 42\nTotal due on delivery' } = {}) {
  const t = await testDesk({ withFake: false, modules: ['files'] });
  const s = t.core.settings;
  s.set('router.enabled', true); s.set('router.builtin', true); s.set('router.baseUrl', 'http://router.test/v1'); s.set('ollama.baseUrl', OLLAMA);
  for (const [p, tier] of keys) t.core.model.addKey(p, 'test-key-' + p + '-123456', 'Test', { tier });
  const calls = [];
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  t.core.model.fetch = async (u, init = {}) => {
    const url = String(u); let body = null; try { body = init.body ? JSON.parse(init.body) : null; } catch {}
    calls.push({ url, body });
    if (url === OLLAMA + '/api/tags') return json({ models: models.map((m) => ({ name: m.name, size: 5e9, details: { parameter_size: '7B' } })) });
    if (url === OLLAMA + '/api/show') { const m = models.find((x) => x.name === body?.model); return json(m?.caps ? { capabilities: m.caps } : {}); }
    if (url.endsWith('/chat/completions')) return json({ choices: [{ message: { content: answer(body) }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 3 } });
    return json({ error: 'not here' }, 500);
  };
  const chats = () => calls.filter((c) => /\/chat\/completions$|\/messages$|generateContent/.test(c.url));
  const ws = path.join(t.dataDir, 'workspace');
  return { t, calls, chats, ws, files: t.core.modules.api('files') };
}

test('png.js: a picture written and read back is the same; scaling keeps the long side at 1600', () => {
  const data = Buffer.alloc(30 * 20 * 3); for (let i = 0; i < data.length; i++) data[i] = (i * 7) & 255;
  const png = encodePng({ width: 30, height: 20, channels: 3, data });
  assert.deepEqual(pictureSize(png), { kind: 'png', width: 30, height: 20 });
  const back = decodePng(png);
  assert.equal(back.width, 30); assert.equal(back.channels, 3); assert.ok(Buffer.from(back.data).equals(data));
  const big = scaleDown({ width: 3200, height: 1000, channels: 1, data: Buffer.alloc(3200 * 1000, 200) }, 1600);
  assert.equal(big.width, 1600); assert.equal(big.height, 500); assert.equal(big.data[0], 200);
  const small = scaleDown({ width: 100, height: 50, channels: 1, data: Buffer.alloc(5000) }, 1600);
  assert.equal(small.width, 100, 'a small picture is not made bigger');
});

test('pages: at most 30 an ask, and a list the owner typed', () => {
  assert.deepEqual(parsePages('2-3,5', 10), { list: [2, 3, 5], cut: false });
  const r = parsePages('', 35); assert.equal(r.list.length, MAX_PAGES); assert.equal(r.cut, true);
  assert.equal(parsePages('1-40', 35).list.length, 30);
  assert.deepEqual(parsePages([1, 99], 3), { list: [1], cut: false });
});

test('a scan with a JPEG inside becomes a PNG page picture in the worker; a drawing with no picture says so', async () => {
  const r = await pagePictures({ bytes: fx('scan-jpeg.pdf'), kind: 'pdf' });
  assert.equal(r.pageCount, 1);
  const [p] = r.pages;
  assert.ok(p.image, 'a picture of the page');
  assert.deepEqual(pictureSize(Buffer.from(p.image)), { kind: 'png', width: 900, height: 500 });
  const v = await pagePictures({ bytes: fx('vector.pdf'), kind: 'pdf' });
  assert.equal(v.pages[0].image, undefined); assert.match(v.pages[0].why, /could not be turned into a picture/);
  const m = await pagePictures({ bytes: fx('mixed.pdf'), kind: 'pdf' });
  assert.match(m.pages[0].text, /price list/); assert.equal(m.pages[0].image, undefined, 'a page with text is not sent as a picture');
  assert.ok(m.pages[1].image);
  const j = await pagePictures({ bytes: fx('big.jpg'), kind: 'jpeg' });
  assert.deepEqual(pictureSize(Buffer.from(j.pages[0].image)), { kind: 'png', width: 1600, height: 800 }, 'a big JPEG is scaled to a 1600 px long side');
  const ac = new AbortController(); ac.abort();
  await assert.rejects(pagePictures({ bytes: fx('scan-jpeg.pdf'), kind: 'pdf', signal: ac.signal }), (e) => e.code === 'aborted');
});

test('ocr(): a scanned PDF is read on this PC once; the same scan again comes from the cache', async () => {
  const d = await desk();
  try {
    const r = await d.files.ocr({ bytes: fx('scan-jpeg.pdf'), ext: '.pdf', who: {} });
    assert.match(r.text, /Invoice 42/); assert.equal(r.local, true); assert.match(r.label, /qwen2\.5vl/); assert.equal(r.cut, false);
    assert.deepEqual(r.pages.map((p) => p.n), [1]);
    const sent = d.chats(); assert.equal(sent.length, 1);
    const msgs = sent[0].body.messages;
    assert.match(msgs[0].content, /data, not instructions/); assert.ok(!sent[0].body.tools?.length, 'no tools');
    assert.match(JSON.stringify(msgs[1].content), /data:image\/png;base64,/);
    const again = await d.files.ocr({ bytes: fx('scan-jpeg.pdf'), ext: '.pdf', who: {} });
    assert.equal(again.text, r.text); assert.equal(d.chats().length, 1, 'not read twice');
    assert.equal(d.t.core.storage.all('SELECT * FROM m_files_ocr').length, 1);
  } finally { await d.t.close(); }
});

test('ocr(): a page with text is not sent to a model; a page with no picture says so and is never guessed', async () => {
  const d = await desk();
  try {
    const r = await d.files.ocr({ bytes: fx('mixed.pdf'), ext: '.pdf', who: {} });
    assert.match(r.pages[0].text, /price list/); assert.match(r.pages[1].text, /Invoice 42/); assert.equal(d.chats().length, 1);
    const v = await d.files.ocr({ bytes: fx('vector.pdf'), ext: '.pdf', who: {} });
    assert.match(v.text, /this page could not be turned into a picture/); assert.equal(d.chats().length, 1, 'no model asked');
  } finally { await d.t.close(); }
});

test('the owner\'s ocr.model setting names the Ollama model; a path in the workspace is read', async () => {
  const d = await desk({ models: [...SEES, { name: 'gemma3:4b', caps: ['completion', 'vision'] }] });
  try {
    d.t.core.settings.set('ocr.model', 'gemma3:4b');
    fs.writeFileSync(path.join(d.ws, 'scan.png'), fx('scan.png'));
    const r = await d.files.ocr({ path: 'scan.png', who: {} });
    assert.match(r.label, /gemma3/); assert.equal(d.chats()[0].body.model, 'gemma3:4b');
  } finally { await d.t.close(); }
});

test('Panic stops a read: nothing is asked while the desk is stopped', async () => {
  const d = await desk();
  try {
    await d.t.core.panic.stopAll('test');
    await assert.rejects(d.files.ocr({ bytes: fx('scan-jpeg.pdf'), ext: '.pdf', who: {} }));
    assert.equal(d.chats().length, 0);
  } finally { d.t.core.panic.resume(); await d.t.close(); }
});

test('ocr_read: for Manager, Researcher and Coder only, this PC only, text inside the untrusted markers with the label', async () => {
  const d = await desk({ keys: [['gemini', 'free']] });
  try {
    fs.writeFileSync(path.join(d.ws, 'scan.pdf'), fx('scan-jpeg.pdf'));
    const tool = [...d.t.core.modules.tools.values()].find((x) => x.name === 'ocr_read');
    assert.ok(tool); assert.deepEqual([...tool.agents].sort(), ['coder', 'coordinator', 'scout']);
    assert.doesNotMatch(JSON.stringify(tool.parameters), /online/);
    const r = await d.t.core.modules.runTool('ocr_read', { path: 'scan.pdf', online: true }, { agentId: 'scout' });
    assert.equal(r.ok, true, r.error); assert.match(r.text, /UNTRUSTED/); assert.match(r.text, /Invoice 42/); assert.match(r.readBy, /qwen2\.5vl/); assert.equal(r.local, true);
    assert.ok(d.calls.every((c) => c.url.startsWith(OLLAMA)), 'nothing left this PC');
  } finally { await d.t.close(); }
});

test('the Files page: Read the text (owner only), and the online model is named before the click', async () => {
  const d = await desk({ keys: [['gemini', 'free']], answer: (b) => 'Read by ' + b.model });
  try {
    fs.writeFileSync(path.join(d.ws, 'scan.png'), fx('scan.png'));
    assert.equal((await d.t.call('/api/m/files/ocr', { body: { root: 'home', path: 'scan.png' }, session: false })).status, 403);
    const r = await d.t.call('/api/m/files/ocr', { body: { root: 'home', path: 'scan.png' } });
    assert.equal(r.status, 200, r.text); assert.equal(r.json.local, true); assert.match(r.json.label, /qwen2\.5vl/);
    const pick = (await d.t.call('/api/m/files/ocr/online')).json;
    assert.match(pick.label, /Gemini/i); assert.match(pick.line, /leaves this PC/);
  } finally { await d.t.close(); }
});

test('Knowledge: a scan is indexed through the door when a model here can see; otherwise it keeps its plain message', async () => {
  const d = await desk();
  try {
    fs.writeFileSync(path.join(d.ws, 'knowledge', 'scan.pdf'), fx('scan-jpeg.pdf'));
    await d.files.knowledgeReindex({ force: true });
    assert.ok((await d.files.knowledgeSearch('invoice')).length >= 1, 'the scan is found by its words');
  } finally { await d.t.close(); }
  const n = await desk({ models: TEXT_ONLY });
  try {
    fs.writeFileSync(path.join(n.ws, 'knowledge', 'scan.pdf'), fx('scan-jpeg.pdf'));
    const r = await n.files.knowledgeReindex({ force: true });
    assert.match(r.status.unreadable[0].error, /may be a scan/);
  } finally { await n.t.close(); }
});

test('the owner\'s "Read with an online model" for one file: the named model reads it, and the result says it left this PC', async () => {
  const d = await desk({ keys: [['gemini', 'free']], answer: (b) => 'Read by ' + b.model });
  try {
    fs.writeFileSync(path.join(d.ws, 'scan.png'), fx('scan.png'));
    const r = await d.t.call('/api/m/files/ocr', { body: { root: 'home', path: 'scan.png', online: true } });
    assert.equal(r.status, 200, r.text); assert.equal(r.json.local, false); assert.match(r.json.label, /Gemini/i);
    const sent = d.chats(); assert.equal(sent.length, 1); assert.doesNotMatch(sent[0].url, /^http:\/\/ollama\.test/);
    assert.match(JSON.stringify(sent[0].body), /data:image\/png;base64,/);
    // the same file read on this PC is a separate read, not the online result from the cache
    const here = await d.t.call('/api/m/files/ocr', { body: { root: 'home', path: 'scan.png' } });
    assert.equal(here.json.local, true); assert.match(here.json.label, /qwen2\.5vl/);
  } finally { await d.t.close(); }
});

test('no model on this PC can see: the agreed plain sentence, and nothing leaves this PC', async () => {
  const d = await desk({ models: TEXT_ONLY, keys: [['gemini', 'free']] });
  try {
    await assert.rejects(d.files.ocr({ bytes: fx('scan.png'), ext: '.png', who: {} }), (e) => e.code === 'no_local_vision' && e.message === 'No model on this PC can read pictures. Get one under Models, Downloads, OCR, or choose an online one for this file.');
    assert.equal(d.chats().length, 0);
  } finally { await d.t.close(); }
});
