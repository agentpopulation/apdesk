// Qwen4 35B-A3B on Models, Downloads: four picks of two files each, the memory rule, the suggested pick for the owner's two
// PCs (stand-in hardware scans, not real runs), the wait estimate for a mixture-of-experts model and the disk check.
// The download, checking and reuse of a pair are proved with a stand-in file host on loopback and small made-up files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { testDesk } from '../../test/helpers/desk.js';
import { startDownloadHost, sha, tarGz, autoApprove, until } from '../../test/helpers/download-host.js';
import { LocalEngine } from './local-engine.js';
import { recommend, answerWait } from './hardware.js';
import { BANNED } from './categories.js';
import { sizeText } from '../../app/core/downloads.js';
import PINS from './local-engine.json' with { type: 'json' };

const FAM = 'qwen4-35b-a3b';
const IDS = ['qwen4-35b-a3b-ud-iq2-xxs', 'qwen4-35b-a3b-ud-q3-k-xl', 'qwen4-35b-a3b-ud-iq4-xs', 'qwen4-35b-a3b-ud-q4-k-xl'];
const planner = (hw, platform = 'linux', arch = 'x64', extra = {}) => { const e = Object.create(LocalEngine.prototype); Object.assign(e, { pins: PINS, platform, arch, hw: null, dir: path.join(os.tmpdir(), 'apd-no-engine-here'), root: os.tmpdir(), cfg: () => ({ on: true, choice: null, engine: null, model: null, downloads: {} }), ...extra }); e.hardwareFn = async () => hw; return e; };
/** The owner's two PCs as the hardware scan would describe them (stand-ins, not runs). */
const PC_9700X = { ramGb: 32, ramFreeGb: 24, gpu: null, cpu: { name: 'AMD Ryzen 7 9700X', cores: 8, threads: 16 }, line: 'Stand-in: Ryzen 7 9700X, 32 GB, no graphics card.' };
const PC_7950X3D = { ramGb: 32, ramFreeGb: 24, gpu: { name: 'NVIDIA GeForce RTX 5090', vramGb: 32, dedicated: true }, cpu: { name: 'AMD Ryzen 9 7950X3D', cores: 16, threads: 32 }, line: 'Stand-in: Ryzen 9 7950X3D with an RTX 5090.' };

test('qwen4: four picks of two files each, pinned at one commit with size and sha256; the second file is the same in all four', () => {
  const list = PINS.models.list.filter(m => m.family === FAM);
  assert.deepEqual(list.map(m => m.id), IDS);
  assert.deepEqual(list.map(m => m.quant), ['UD-IQ2_XXS', 'UD-Q3_K_XL', 'UD-IQ4_XS', 'UD-Q4_K_XL']);
  for (const m of list) {
    assert.equal(m.files.length, 2, m.id); assert.equal(m.auto, false); assert.equal(m.tools, true); assert.equal(m.licence, 'Apache-2.0');
    assert.equal(m.size, m.files[0].size + m.files[1].size, 'size is the whole download');
    assert.equal(m.file, m.files[0].file); assert.match(m.file, /-00001-of-00002\.gguf$/); assert.match(m.files[1].file, /-00002-of-00002\.gguf$/);
    for (const f of m.files) { assert.match(f.sha256, /^[0-9a-f]{64}$/); assert.ok(f.size > 1e9); assert.ok(f.url.includes('/resolve/' + m.commit + '/' + m.quant + '/' + f.file), f.url); }
    assert.equal(m.files[1].onDisk, true, 'the engram is read from the disk'); assert.ok(!m.files[0].onDisk);
    for (const a of ['--load-mode', 'mmap', '--lazy-mode', 'on', '-ot', 'per_layer_token_embd=CPU', '--spec-type', 'draft-mtp', '--spec-draft-n-max', '--reasoning']) assert.ok(m.serverArgs.includes(a), m.id + ' ' + a);
    assert.ok(m.needsGb < m.size / 1e9, 'memory while running is less than the download: the engram stays on disk');
  }
  assert.equal(new Set(list.map(m => m.files[1].sha256)).size, 1, 'one engram for all four');
  assert.equal(list[0].serverArgs[list[0].serverArgs.indexOf('--min-p') + 1], '0.01', 'the guide: min-p 0.01 for the 2-bit file');
});

test('memory rule: without a graphics build the room is the larger of 60% of RAM and RAM less 8 GB; graphics builds keep their rule', () => {
  const e = Object.create(LocalEngine.prototype); const cpu = { gpu: 'cpu' }; const vk = { gpu: 'vulkan' };
  assert.equal(e.budget({ ramGb: 16 }, cpu), 16 * 0.6, '16 GB stays at 9.6 GB');
  assert.equal(e.budget({ ramGb: 32 }, cpu), 24, '32 GB becomes 24 GB');
  assert.equal(e.budget({ ramGb: 8 }, cpu), 8 * 0.6);
  assert.equal(e.budget({ ramGb: 64 }, cpu), 56);
  assert.equal(e.budget({ ramGb: 32, gpu: { vramGb: 32 } }, vk), 32 * 0.9, 'graphics build: 90% of graphics memory, as before');
  assert.equal(e.budget({ ramGb: 32, unified: true }, { gpu: 'metal' }), 32 * 0.75, 'Apple silicon: as before');
  assert.equal(recommend({ ramGb: 16, gpu: null }).budgetGb, 9.6);
  assert.equal(recommend({ ramGb: 32, gpu: null }).budgetGb, 24);
  assert.equal(recommend({ ramGb: 32, gpu: { name: 'NVIDIA GeForce RTX 5090', vramGb: 32 } }).budgetGb, 28.8);
  assert.equal(recommend({ ramGb: 32, unified: true, gpu: null }).budgetGb, 24);
});

test('qwen4: the owner\'s Ryzen 7 9700X (32 GB, no graphics card) is suggested the middle pick; the largest is shown as too big', async () => {
  for (const [platform, arch] of [['win32', 'x64'], ['linux', 'x64']]) {
    const p = await planner(PC_9700X, platform, arch).plan();
    assert.equal(p.recommended, 'granite-4.2-3b', 'the auto pick without a graphics card stays as it is');
    const f = p.families.find(x => x.id === FAM); assert.ok(f, 'the family is in the plan');
    assert.deepEqual(f.picks.map(x => x.id), IDS, 'lightest first');
    assert.equal(f.suggested, 'qwen4-35b-a3b-ud-iq4-xs', platform);
    assert.deepEqual(f.picks.map(x => x.fits), [true, true, true, false]);
    assert.deepEqual(f.picks.map(x => x.suggested), [false, false, true, false]);
    const big = f.picks[3]; assert.match(big.notFit, /26 GB/); assert.match(big.notFit, /24 GB/);
    for (const x of f.picks.slice(0, 3)) { assert.match(x.wait, /processor/); assert.match(x.wait, /estimate/); }
  }
});

test('qwen4: the owner\'s Ryzen 9 7950X3D with an RTX 5090 on Windows is suggested the largest pick', async () => {
  const p = await planner(PC_7950X3D, 'win32', 'x64').plan();
  assert.equal(p.engine.id, 'win-vulkan-x64');
  const f = p.families.find(x => x.id === FAM);
  assert.equal(f.suggested, 'qwen4-35b-a3b-ud-q4-k-xl');
  assert.deepEqual(f.picks.map(x => x.fits), [true, true, true, true]);
  const q4 = f.picks[3]; assert.match(q4.wait, /graphics card/);
  // one device for all four publisher figures, so the rows can be compared (the guide's B200 tg128 column); none is a depth the desk does not run
  for (const x of f.picks) { assert.match(x.speedSaid, /publisher/i); assert.match(x.speedSaid, /NVIDIA B200/); assert.doesNotMatch(x.speedSaid, /RTX 5090|speed-up head/); }
  assert.match(f.picks[3].speedSaid, /about 167 tokens/);
  // the trade line claims lighter is sooner only for the processor estimate; on this graphics build no wait decreases with size
  assert.doesNotMatch(f.trade, /^A lighter file answers sooner/); assert.match(f.trade, /On the processor the desk estimates/);
  // the context it would start with counts only the part held in memory (the engram stays on disk)
  const m = PINS.models.list.find(x => x.id === q4.id); const e = planner(PC_7950X3D, 'win32', 'x64');
  assert.ok(e.ctxFor(m, PC_7950X3D, e.pickBuild(PC_7950X3D)) > 8192, 'room for more than the smallest context');
});

test('qwen4: each row in plain words, the trade in one line, and the page says none was run here', async () => {
  const f = (await planner(PC_9700X).plan()).families.find(x => x.id === FAM);
  assert.equal(f.trade, 'A lighter file needs less memory and fits more PCs; a larger file is more accurate. On the processor the desk estimates that a lighter file answers sooner; on a graphics card its publisher measured about the same speed for all four.');
  const secs = f.picks.filter(x => x.fits).map(x => x.waitSeconds); assert.ok(secs.every((v, i) => !i || v >= secs[i - 1]), 'on the processor the estimate does grow with size: ' + secs);
  assert.match(f.notRun, /None of these four has been run on this desk/);
  assert.doesNotMatch(f.notRun, /Sizes are the publisher's/, 'the sizes shown are not the publisher\'s figures (a different unit)');
  assert.deepEqual(f.picks.map(x => x.label), ['Lightest', 'Lighter', 'Middle', 'Closest to the full model']);
  assert.deepEqual(f.picks.map(x => x.short), ['UD-IQ2_XXS', 'UD-Q3_K_XL', 'UD-IQ4_XS', 'UD-Q4_K_XL'], 'the file\'s own short name, to match the publisher\'s page');
  for (const x of f.picks) {
    assert.doesNotMatch(x.label, /IQ|Q\d|bit|quant/i, 'no jargon as the main label');
    assert.match(x.downloadText, /GB/); assert.match(x.downloadText, /2 files/);
    assert.ok(x.downloadText.startsWith(sizeText(PINS.models.list.find(m => m.id === x.id).size) + ' to download'), 'the same unit as the approval card');
    assert.match(x.memoryText, /^About \d+ GB of memory while it runs/);
    assert.match(x.diskText, /disk/);
    const words = [x.label, x.downloadText, x.memoryText, x.diskText, x.wait, x.notFit, x.speedSaid, x.said, f.trade, f.notRun, f.about].filter(Boolean).join(' ');
    assert.doesNotMatch(words, BANNED); assert.doesNotMatch(words, /\$|UTC|\*\*/);
  }
});

test('answerWait: a mixture-of-experts pin is timed by its working share, and says it is an estimate; a plain model is unchanged', async () => {
  const hw = { cpu: { cores: 8 } };
  const p = await planner({ ...PC_9700X }).plan();
  const row = p.choices.find(c => c.id === 'qwen4-35b-a3b-ud-q4-k-xl');
  const work = answerWait(24719106144 / 1e9 * 3 / 35, hw, { onGpu: false });
  const whole = answerWait(36239364384 / 1e9, hw, { onGpu: false });
  assert.ok(row.waitSeconds === work.seconds && work.seconds < whole.seconds / 5, `${row.waitSeconds} vs ${whole.seconds}`);
  assert.match(row.wait, /estimate/); assert.match(row.wait, /3B of its 35B/);
  const g = p.choices.find(c => c.id === 'granite-4.2-3b'); assert.equal(g.waitSeconds, answerWait(2244011552 / 1e9, hw, { onGpu: false }).seconds); assert.doesNotMatch(g.wait, /3B of its/);
  const ink = p.choices.find(c => c.id === 'inkling-2-mini'); assert.doesNotMatch(ink.wait, /B of its/, 'its own card states no working size');
  const hy = p.choices.find(c => c.id === 'hy-mt3-30b-a3b'); assert.match(hy.wait, /3B of its 30B/);
});

test('disk check: a download that does not fit the free disk space is refused in plain words before anything is asked', async () => {
  const GB = 1024 ** 3; let free = 10 * GB;
  const statfs = () => ({ bavail: free / 4096, bsize: 4096 });
  const e = planner(PC_7950X3D, 'win32', 'x64', { statfs, panic: { halted: false }, save: () => ({}), }); e.cfg = () => ({ on: true, choice: null, engine: null, model: null, downloads: {} });
  const p = await e.plan('qwen4-35b-a3b-ud-q4-k-xl');
  assert.equal(p.disk.enough, false); assert.match(p.disk.line, /Not enough free disk space/); assert.match(p.disk.line, /about 10\.0 GB is free/);
  await assert.rejects(e.get({ owner: true, modelId: 'qwen4-35b-a3b-ud-q4-k-xl' }), (err) => err.status === 409 && /needs about 3\d\.\d GB/.test(err.message) && /10\.0 GB is free/.test(err.message));
  free = 200 * GB; assert.equal((await e.plan('qwen4-35b-a3b-ud-q4-k-xl')).disk.enough, true);
});

// ---------- the pair through the real downloads service and the engine (stand-in host, stand-in llama-server)
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(HERE, '..', '..', 'test', 'helpers', 'fake-llama-server.mjs');
const wrapper = `#!/bin/sh\necho run >> ran.txt\nexec "${process.execPath}" "${FAKE}" "$@"\n`;
const A1 = crypto.randomBytes(96 * 1024), B1 = crypto.randomBytes(80 * 1024), ENGRAM = crypto.randomBytes(128 * 1024);
function pairPins(host) {
  const archive = tarGz([{ name: 'llama-test/', dir: true }, { name: 'llama-test/llama-server', body: wrapper, mode: 0o755 }]);
  Object.assign(host.files, { '/engine.tar.gz': { body: archive }, '/A/a-00001-of-00002.gguf': { body: A1 }, '/A/a-00002-of-00002.gguf': { body: ENGRAM, slowMs: 5, chunk: 8 * 1024 }, '/B/b-00001-of-00002.gguf': { body: B1 }, '/B/b-00002-of-00002.gguf': { body: ENGRAM } });
  const f = (p, name, body, onDisk) => ({ file: name, size: body.length, sha256: sha(body), url: host.url(`/${p}/${name}`), ...(onDisk ? { onDisk: true } : {}) });
  const pick = (id, p, n, body) => { const files = [f(p, `${n}-00001-of-00002.gguf`, body), f(p, `${n}-00002-of-00002.gguf`, ENGRAM, true)]; return { id, family: 'fam', name: 'Pair ' + p, step: p, quant: 'Q-' + p, publisher: 'Test', repo: 'x/y', licence: 'Apache-2.0', tools: true, needsGb: 1, ctx: 2048, file: files[0].file, size: files[0].size + files[1].size, files, serverArgs: ['--lazy-mode', 'on'], auto: false, url: files[0].url, why: 'test' }; };
  return { engine: { ...PINS.engine, release: 'b-test', allowHosts: ['127.0.0.1'], builds: [{ id: 'test-cpu', platform: process.platform, arch: process.arch, gpu: 'cpu', label: 'This PC (test)', file: 'engine.tar.gz', url: host.url('/engine.tar.gz'), size: archive.length, sha256: sha(archive), server: 'llama-test/llama-server' }] },
    models: { allowHosts: ['127.0.0.1'], families: [{ id: 'fam', name: 'Pair', trade: 't', notRun: 'n', about: 'a' }], list: [pick('pair-a', 'A', 'a', A1), pick('pair-b', 'B', 'b', B1)] } };
}
async function deskWith(host) {
  const t = await testDesk(); const old = t.core.localEngine; await old.close();
  t.core.localEngine = new LocalEngine({ storage: t.core.storage, panic: t.core.panic, events: t.core.events, downloads: t.core.downloads, dataDir: t.dataDir, pins: pairPins(host), hardware: async () => ({ ramGb: 16, ramFreeGb: 10, gpu: null }) });
  t.core.model.localEngine = t.core.localEngine; return t;
}

test('a model of two files (stand-in host): one approval, each file checked, here only when both are; the next pick reuses the same second file', { skip: process.platform === 'win32' && 'the stand-in llama-server is a shell script' }, async () => {
  const host = await startDownloadHost({}); const t = await deskWith(host); const ok = autoApprove(t.core); const E = t.core.localEngine;
  try {
    await E.get({ owner: true, modelId: 'pair-a' });
    assert.equal(E.installedNow(), false, 'not here before both files are');
    await until(() => E.installedNow() && !E.status().downloads.length, 15000);
    assert.equal(E.installedNow(), true, E.status().reason);
    const models = path.join(E.dir, 'models');
    assert.ok(fs.readFileSync(path.join(models, 'a-00001-of-00002.gguf')).equals(A1)); assert.ok(fs.readFileSync(path.join(models, 'a-00002-of-00002.gguf')).equals(ENGRAM));
    const asked = ok.seen.filter(s => /Pair A/.test(s.title)); assert.equal(asked.length, 1, 'one approval for the pair'); assert.match(asked[0].title, /2 files/);
    // the engine starts with the first file and the pin's arguments
    const r = await t.core.model.chat({ model: { provider: 'llama' }, messages: [{ role: 'user', content: 'Reply with one word: ready' }], purpose: 'small' });
    assert.ok(r.text);
    const args = JSON.parse(fs.readFileSync(path.join(E.dir, 'engine', 'test-cpu', 'llama-test', 'args.json'), 'utf8')).argv;
    assert.equal(args[args.indexOf('--model') + 1], path.join(models, 'a-00001-of-00002.gguf')); assert.ok(args.includes('--lazy-mode'));
    await E.stop('owner');
    // a missing second file: not here any more
    fs.renameSync(path.join(models, 'a-00002-of-00002.gguf'), path.join(models, 'x.tmp')); assert.equal(E.installedNow(), false); fs.renameSync(path.join(models, 'x.tmp'), path.join(models, 'a-00002-of-00002.gguf'));
    // the next pick: its second file has the same sha256, so it is not fetched again; one copy on disk
    const before = host.hits.filter(h => h.url === '/B/b-00002-of-00002.gguf').length;
    await E.get({ owner: true, modelId: 'pair-b' });
    await until(() => E.cfg().model?.id === 'pair-b' && !E.status().downloads.length, 15000);
    assert.equal(E.cfg().model.id, 'pair-b'); assert.equal(E.installedNow(), true);
    assert.equal(host.hits.filter(h => h.url === '/B/b-00002-of-00002.gguf').length, before, 'the same second file is not downloaded twice');
    assert.ok(fs.readFileSync(path.join(models, 'b-00002-of-00002.gguf')).equals(ENGRAM));
    assert.ok(!fs.existsSync(path.join(models, 'a-00001-of-00002.gguf')) && !fs.existsSync(path.join(models, 'a-00002-of-00002.gguf')), 'the old pick\'s names are gone');
    assert.equal(fs.statSync(path.join(models, 'b-00002-of-00002.gguf')).nlink, 1, 'one copy of the shared file on disk');
    assert.deepEqual(fs.readdirSync(models).sort(), ['b-00001-of-00002.gguf', 'b-00002-of-00002.gguf']);
    const asked2 = ok.seen.filter(s => /Pair B/.test(s.title)); assert.equal(asked2.length, 1); assert.doesNotMatch(asked2[0].title, /2 files/, 'only the first file is fetched');
  } finally { ok.stop(); await t.close(); await host.close(); }
});

// a one-file model beside the two pairs, to switch to (the reviewers' H1, H2)
const SOLO = crypto.randomBytes(40 * 1024);
function withSolo(host, pins) {
  host.files['/solo.gguf'] = { body: SOLO };
  pins.models.list.push({ id: 'solo', name: 'Solo', publisher: 'Test', repo: 'x/y', licence: 'Apache-2.0', tools: true, needsGb: 1, ctx: 2048, file: 'solo.gguf', size: SOLO.length, sha256: sha(SOLO), url: host.url('/solo.gguf'), serverArgs: [], why: 'test' });
  return pins;
}
async function deskWithSolo(host, statfs = null) {
  const t = await testDesk(); await t.core.localEngine.close();
  t.core.localEngine = new LocalEngine({ storage: t.core.storage, panic: t.core.panic, events: t.core.events, downloads: t.core.downloads, dataDir: t.dataDir, pins: withSolo(host, pairPins(host)), statfs, hardware: async () => ({ ramGb: 16, ramFreeGb: 10, gpu: null }) });
  t.core.model.localEngine = t.core.localEngine; return t;
}
const lsModels = (E) => fs.readdirSync(path.join(E.dir, 'models')).sort();
const settled = (E) => until(() => !E.status().downloads.length, 15000);

test('a declined pick changes nothing on disk, and installing another model leaves only its own files (no orphan engram)', { skip: process.platform === 'win32' && 'the stand-in llama-server is a shell script' }, async () => {
  const host = await startDownloadHost({}); const t = await deskWithSolo(host); let ok = autoApprove(t.core); const E = t.core.localEngine;
  try {
    await E.get({ owner: true, modelId: 'pair-a' }); await until(() => E.installedNow(), 15000); await settled(E); ok.stop();
    ok = autoApprove(t.core, { deny: true });
    await E.get({ owner: true, modelId: 'pair-b' }); await settled(E); ok.stop();
    assert.deepEqual(lsModels(E), ['a-00001-of-00002.gguf', 'a-00002-of-00002.gguf'], 'a declined card leaves no link under the new pick\'s name');
    assert.equal(E.cfg().model.id, 'pair-a');
    ok = autoApprove(t.core);
    await E.get({ owner: true, modelId: 'solo' }); await until(() => E.cfg().model?.id === 'solo', 15000); await settled(E);
    assert.deepEqual(lsModels(E), ['solo.gguf'], 'only the installed model is in the models folder');
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('a pair whose second file fails: Get again needs room only for the missing file; a switch to another model leaves nothing of it', { skip: process.platform === 'win32' && 'the stand-in llama-server is a shell script' }, async () => {
  const MB = 1024 ** 2; let free = 10 * 1024 * MB;
  const host = await startDownloadHost({}); const t = await deskWithSolo(host, () => ({ bavail: free / 4096, bsize: 4096 })); const ok = autoApprove(t.core); const E = t.core.localEngine;
  try {
    host.files['/A/a-00002-of-00002.gguf'] = { body: crypto.randomBytes(ENGRAM.length) };   // not the published file: fails its sha256
    await E.get({ owner: true, modelId: 'pair-a' }); await until(() => E.cfg().failed, 15000); await settled(E);
    assert.ok(fs.existsSync(path.join(E.dir, 'models', 'a-00001-of-00002.gguf')), 'the checked first file is kept, for Get again');
    free = 512 * MB + ENGRAM.length + 4096 * 4;
    const p = await E.plan('pair-a');
    assert.equal(p.model.here, false);
    assert.equal(p.modelBytes, ENGRAM.length, 'only the missing second file is counted');
    assert.equal(p.disk.enough, true, 'room for the missing file and the margin is enough');
    const row = p.families[0].picks.find(x => x.id === 'pair-a'); assert.match(row.downloadText, /1 of 2 files/); assert.match(row.downloadText, /checked again/);
    free = 10 * 1024 * MB;
    await E.get({ owner: true, modelId: 'solo' }); await until(() => E.cfg().model?.id === 'solo', 15000); await settled(E);
    assert.deepEqual(lsModels(E), ['solo.gguf'], 'the failed pair leaves nothing behind');
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('a pair whose second file failed: Get again, and the row and the approval card give the same two figures', { skip: process.platform === 'win32' && 'the stand-in llama-server is a shell script' }, async () => {
  const host = await startDownloadHost({}); const t = await deskWithSolo(host); const ok = autoApprove(t.core); const E = t.core.localEngine;
  try {
    host.files['/A/a-00002-of-00002.gguf'] = { body: crypto.randomBytes(ENGRAM.length) };   // fails its sha256
    await E.get({ owner: true, modelId: 'pair-a' }); await until(() => E.cfg().failed, 15000); await settled(E);
    host.files['/A/a-00002-of-00002.gguf'] = { body: ENGRAM };
    const row = (await E.plan()).families[0].picks.find(x => x.id === 'pair-a');
    const before = ok.seen.length;
    await E.get({ owner: true, modelId: 'pair-a' }); await until(() => E.cfg().model?.id === 'pair-a', 15000); await settled(E);
    const card = ok.seen.slice(before).map(s => s.title).find(x => /Pair A/.test(x));
    const still = sizeText(ENGRAM.length), all = sizeText(A1.length + ENGRAM.length);
    assert.ok(row.downloadText.startsWith(`${still} to download`), row.downloadText);
    assert.ok(card.includes(`${still} to download`), `the card gives the row's figure: ${card} | ${row.downloadText}`);
    assert.ok(card.includes(`(${all})`) && row.downloadText.includes(`${all} in all`), `the row gives the card's figure: ${card} | ${row.downloadText}`);
    assert.equal(E.cfg().failed, null);
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('one model download at a time: a pick whose shared file comes from the model here is stopped, with a plain line, when another model is asked for', { skip: process.platform === 'win32' && 'the stand-in llama-server is a shell script' }, async () => {
  const host = await startDownloadHost({}); const t = await deskWithSolo(host); const ok = autoApprove(t.core); const E = t.core.localEngine;
  try {
    await E.get({ owner: true, modelId: 'pair-a' }); await until(() => E.installedNow(), 15000); await settled(E);
    host.files['/B/b-00001-of-00002.gguf'] = { body: B1, slowMs: 100, chunk: 2048 };
    await E.get({ owner: true, modelId: 'pair-b' });
    const bId = E.cfg().downloads.model.id;
    const r = await E.get({ owner: true, modelId: 'solo' });
    assert.equal(t.core.downloads.get(bId).state, 'cancelled', 'the earlier model download is stopped');
    assert.match(r.stopped, /^The download of Pair B was stopped: the desk keeps one local model, and you asked for Solo\.$/);
    await until(() => E.cfg().model?.id === 'solo', 15000); await settled(E);
    await until(() => !E.watching?.size, 15000);
    assert.equal(E.cfg().model.id, 'solo'); assert.equal(E.cfg().failed, null);
    assert.deepEqual(lsModels(E), ['solo.gguf'], 'nothing of Pair B or Pair A is left');
    assert.equal(E.installedNow(), true);
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('one model download at a time, before the owner answers: the stopped pick\'s card closes, so only the card of the model still wanted is open', { skip: process.platform === 'win32' && 'the stand-in llama-server is a shell script' }, async () => {
  const host = await startDownloadHost({}); const t = await deskWithSolo(host); const E = t.core.localEngine; const door = t.core.approval;
  let ok = autoApprove(t.core);
  try {
    await E.get({ owner: true, modelId: 'pair-a' }); await until(() => E.installedNow(), 15000); await settled(E);
    ok.stop(); ok = null;
    await E.get({ owner: true, modelId: 'pair-b' });
    const bId = E.cfg().downloads.model.id;
    const bCard = await until(() => door.listPending().find(p => /Pair B/.test(p.title)));
    assert.ok(bCard, 'Pair B waits for the owner');
    assert.doesNotMatch(bCard.detail, /\b1 files\b/, 'one listed file: the one-file wording');
    const r = await E.get({ owner: true, modelId: 'solo' });
    assert.match(r.stopped, /^The download of Pair B was stopped/);
    await until(() => door.listPending().some(p => /Solo/.test(p.title)));
    const open = door.listPending().map(p => p.title);
    assert.equal(open.length, 1, 'one card: ' + open.join(' | ')); assert.match(open[0], /^Download the local model Solo/);
    assert.equal(door.decide(bCard.id, 'approve').status, 'aborted', 'the stopped card cannot be approved into nothing');
    assert.equal(t.core.downloads.get(bId).state, 'cancelled');
  } finally { ok?.stop(); for (const p of door.listPending()) door.decide(p.id, 'deny'); await t.close(); await host.close(); }
});

test('the memory figure and the sizes on a family row: the page names the unit of each, and needsGb is in that unit', async () => {
  const f = (await planner(PC_9700X).plan()).families.find(x => x.id === FAM);
  assert.match(f.notRun, /Memory figures are counted the way the publisher counts \(1 GB is 1,000,000,000 bytes\)/);
  for (const x of f.picks) {
    const m = PINS.models.list.find(p => p.id === x.id); const held = m.files.filter(y => !y.onDisk).reduce((n, y) => n + y.size, 0);
    const extra = m.needsGb - held / 1e9; assert.ok(extra >= 1 && extra < 2, `${m.id}: needsGb is the held file in 1000-based GB plus about 1 GB, rounded up (${extra}); in 1024-based GB it would leave more`);
    assert.ok(x.downloadText.includes(sizeText(m.size)), 'the download size in the desk\'s own unit, as on the approval card');
  }
});

test('after one pick is here, another pick\'s row gives the same size as its approval card, and says the shared file is kept once', { skip: process.platform === 'win32' && 'the stand-in llama-server is a shell script' }, async () => {
  const host = await startDownloadHost({}); const t = await deskWithSolo(host); const ok = autoApprove(t.core); const E = t.core.localEngine;
  try {
    await E.get({ owner: true, modelId: 'pair-a' }); await until(() => E.installedNow(), 15000); await settled(E);
    const row = (await E.plan()).families[0].picks.find(x => x.id === 'pair-b');
    assert.equal(row.downloadText, `${sizeText(B1.length)} to download (1 of 2 files; the other file is already here and is kept once)`);
    await E.get({ owner: true, modelId: 'pair-b' }); await until(() => E.cfg().model?.id === 'pair-b', 15000); await settled(E);
    const card = ok.seen.map(s => s.title).find(x => /Pair B/.test(x));
    assert.ok(card.includes(`(${sizeText(B1.length)})`), card);
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('Downloads list: a mixture-of-experts pick from the built-in engine is timed by its working share; the family is listed', async () => {
  const { joinFit, loadCategories } = await import('./categories.js');
  const cpu8 = { cpu: { cores: 8 } };
  const data = { checked: '2026-12-04', categories: [{ id: 'agents', name: 'A', say: 'x', online: [], local: [
    { kind: 'hf', repo: 'tencent/Hy-MT3-30B-A3B-GGUF', gb: 19.5, engine: 'hy-mt3-30b-a3b', said: 's', source: 'https://huggingface.co/x', checked: '2026-12-04', use: 'works' },
    { kind: 'ollama', tag: 'plain:27b', gb: 19.5, said: 's', source: 'https://ollama.com/x', checked: '2026-12-04', use: 'works' }] }] };
  const j = joinFit(data, { budgetGb: 24, wait: (gb, moe) => answerWait(gb, cpu8, { onGpu: false, moe }) });
  const [hy, plain] = j.categories[0].local;
  assert.match(hy.waitLine, /estimate: only about 3B of its 30B/); assert.doesNotMatch(plain.waitLine, /estimate/);
  assert.ok(answerWait(19.5, cpu8, { onGpu: false }).seconds > 5 * answerWait(19502694048 / 1e9 * 3 / 30, cpu8, { onGpu: false }).seconds);
  const fam = loadCategories().categories.flatMap(c => c.local).filter(p => p.family === FAM);
  assert.ok(fam.length >= 1, 'the family is on the Downloads list'); for (const p of fam) assert.equal(p.use, 'works');
});

// ---- the Downloads tab, on a stand-in page (no browser, no desk)
async function page(answers) {
  const { parseHTML } = await import('linkedom');
  const { document, window } = parseHTML('<!doctype html><html><head></head><body><div id="root"></div><div id="toasts"></div><div id="modal" hidden></div></body></html>');
  Object.assign(globalThis, { document, Node: window.Node });
  Object.defineProperty(globalThis, 'window', { value: { matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} }, configurable: true, writable: true });
  const kit = await import('../../app/ui/kit.js');
  const posted = [];
  const ui = { ...kit, state: { settings: {}, agents: [], modules: [] }, on() {}, moduleOn: () => false, announce: () => () => {}, confirm: async () => true, toast: (t) => posted.push(['toast', String(t?.message || t)]),
    api: async (p, o) => { if (o?.body) posted.push([p, o.body]); if (p in answers) return structuredClone(answers[p]); if (p === 'm/models/available') return { groups: [] }; throw new Error('stand-in: ' + p); } };
  const { pages } = await import('./ui.js');
  const el = document.getElementById('root');
  await pages.models.render(el, ui);
  await new Promise(r => setTimeout(r, 20));
  const click = async (b) => { b.dispatchEvent(new window.Event('click')); await new Promise(r => setTimeout(r, 20)); };
  return { el, click, posted };
}

test('the Downloads tab: the four picks under the family, lightest first, one suggested, the too-big one says so, each Download answers back', async () => {
  const plan = await planner(PC_9700X, 'win32', 'x64').plan();
  const famPick = loadFamilyPick();
  const cats = { checked: '2026-12-06', currency: 'INR', online: true, hardware: { line: 'Stand-in PC. This is a rule of thumb, not a test on this PC.' }, ollama: { ok: false, models: [] }, ocr: { door: false, model: '' },
    categories: [{ id: 'agents', name: 'Agents and tools', say: 'Tools.', local: [{ ...famPick, fits: null, canDownload: false, canEngine: false, installed: false }], online: [] }] };
  const answers = { 'm/models/overview': { online: true, active: [], router: { enabled: true, mode: 'builtin', shortName: 'Free API', name: 'Free API', models: [], upstreams: [], line: '' }, providers: [], testAll: null },
    'm/models/services': { services: [], many: false }, 'm/models/categories': cats, 'local-engine': { phase: 'none', on: true, model: null, downloads: [] }, 'local-engine/plan': plan, 'local-engine/get': { phase: 'downloading', downloads: [] } };
  const { el, click, posted } = await page(answers);
  await click([...el.querySelectorAll('[role=tab]')].find(b => b.textContent === 'Downloads'));
  const fam = el.querySelector('[data-apd=dl-family]'); assert.ok(fam, 'the family block');
  const rows = [...fam.querySelectorAll('[data-apd=fam-pick]')];
  assert.deepEqual(rows.map(r => r.querySelector('[data-apd=fam-label]').textContent), ['Lightest', 'Lighter', 'Middle', 'Closest to the full model']);
  assert.deepEqual(rows.map(r => r.querySelector('[data-apd=fam-short]').textContent), ['UD-IQ2_XXS', 'UD-Q3_K_XL', 'UD-IQ4_XS', 'UD-Q4_K_XL']);
  assert.equal(fam.querySelectorAll('[data-apd=fam-suggested]').length, 1); assert.ok(rows[2].querySelector('[data-apd=fam-suggested]'), 'the middle one on this PC');
  assert.match(rows[3].textContent, /Too big for this PC/); assert.ok(!rows[3].querySelector('[data-apd=dl-engine]'), 'no Download on a pick that does not fit');
  for (const r of rows) { assert.match(r.textContent, /to download \(2 files\)/); assert.match(r.textContent, /of memory while it runs/); assert.match(r.textContent, /stays on the disk/); assert.equal(r.querySelectorAll('b, strong').length, 0, 'no bold in a pick row'); }
  assert.match(fam.textContent, /A lighter file needs less memory and fits more PCs; a larger file is more accurate\./);
  assert.match(fam.textContent, /None of these four has been run on this desk/);
  assert.doesNotMatch(el.textContent, /\$|\b(best|fastest|verified)\b/i); assert.doesNotMatch(el.textContent, /\p{Extended_Pictographic}/u);
  await click(rows[2].querySelector('[data-apd=dl-engine]'));
  assert.deepEqual(posted.find(p => p[0] === 'local-engine/get'), ['local-engine/get', { model: 'qwen4-35b-a3b-ud-iq4-xs' }]);
  assert.ok(posted.some(p => p[0] === 'toast' && /waiting for your approval/.test(p[1])), 'the click answers back');
});
function loadFamilyPick() { return JSON.parse(fs.readFileSync(new URL('./categories.json', import.meta.url), 'utf8')).categories.find(c => c.id === 'agents').local.find(p => p.family === FAM); }

test('activeB only where the pin\'s own card states the working size: each such pin is named in activeNote; Inkling 2 Mini has none', () => {
  const ink = PINS.models.list.find(m => m.id === 'inkling-2-mini'); assert.equal(ink.activeB, undefined); assert.equal(ink.totalB, undefined);
  for (const m of PINS.models.list.filter(x => x.activeB)) assert.ok(PINS.models.activeNote.includes(m.family ? PINS.models.families.find(f => f.id === m.family).name : m.name), m.id);
  assert.doesNotMatch(PINS.models.activeNote, /source model/, 'no figure from another model\'s card');
});

test('the first-start box offers only what the desk may pick by itself, marks the suggestion in plain words, and says where the larger models are', async () => {
  const e = Object.create(LocalEngine.prototype);
  Object.assign(e, { pins: PINS, platform: 'linux', arch: 'x64', hw: null, dir: path.join(os.tmpdir(), 'apd-no-engine-here'), cfg: () => ({ on: true, choice: null, engine: null, model: null, downloads: {} }) });
  e.hardwareFn = async () => ({ ramGb: 32, ramFreeGb: 24, gpu: null });
  const p = await e.plan();
  const own = PINS.models.list.filter(m => m.auto !== false).map(m => m.id).sort();
  assert.deepEqual(p.choices.filter(c => c.auto !== false).map(c => c.id).sort(), own, 'each choice says whether the desk may pick it by itself');
  assert.ok(p.choices.filter(c => /^qwen4-/.test(c.id)).every(c => c.auto === false), 'the Qwen4 picks are chosen by the owner only');
  assert.ok(own.includes(p.recommended), 'the suggestion is one the desk may pick');
  const shell = fs.readFileSync(path.join(HERE, '..', '..', 'app', 'ui', 'shell.js'), 'utf8');
  const box = shell.slice(shell.indexOf('function localModelBox('), shell.indexOf('async function firstStep('));
  assert.doesNotMatch(box, /best fit/);
  assert.match(box, /' \(suggested for this PC\)'/);
  assert.match(box, /const choices = \(plan\.choices \|\| \[\]\)\.filter\(c => c\.auto !== false \|\| c\.id === plan\.model\?\.id\);/, 'the box lists the models the desk may pick by itself, and the one already chosen');
  assert.match(box, /are chosen on Models, Downloads\./, 'one plain line says where the others are');
});
