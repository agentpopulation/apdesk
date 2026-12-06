// The downloads service (app/core/downloads.js) against a stand-in download host on loopback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import crypto from 'node:crypto';
import { testDesk } from './helpers/desk.js';
import { createDesk } from '../app/server.js';
import { startDownloadHost, sha, autoApprove, until } from './helpers/download-host.js';

const ALLOW = ['127.0.0.1'];
const spec = (t, host, p, body, extra = {}) => ({ title: 'Test file', url: host.url(p), allowHosts: ALLOW, size: body.length, sha256: sha(body), to: path.join(t.dataDir, 'dl', p.replace(/\W/g, '') + '.bin'), kind: 'test', ...extra });

test('downloads: a good file is asked for, fetched, verified and saved; the list has a summary for the top bar', async () => {
  const body = crypto.randomBytes(300 * 1024); const host = await startDownloadHost({ '/good': { body } });
  const t = await testDesk(); const ok = autoApprove(t.core);
  try {
    const d = await t.core.downloads.start(spec(t, host, '/good', body));
    assert.equal(d.state, 'waiting', 'the owner is asked first');
    const r = await t.core.downloads.whenDone(d.id);
    assert.equal(r.state, 'done', r.reason);
    assert.equal(ok.seen.length, 1); assert.equal(ok.seen[0].action, 'install'); assert.match(ok.seen[0].title, /Test file \(300\.0 KB\)/);
    assert.ok(fs.readFileSync(path.join(t.dataDir, 'dl', 'good.bin')).equals(body));
    assert.ok(!fs.existsSync(path.join(t.dataDir, 'dl', 'good.bin.part')));
    const list = (await t.call('/api/downloads')).json;
    assert.equal(list.downloads[0].state, 'done'); assert.equal(list.downloads[0].done, body.length);
    assert.deepEqual({ active: list.summary.active, total: list.summary.total }, { active: 0, total: 0 });
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('downloads: a wrong checksum deletes the file; a file larger than stated is stopped and deleted', async () => {
  const body = crypto.randomBytes(200 * 1024);
  const host = await startDownloadHost({ '/bad': { body }, '/big': { body, extra: Buffer.alloc(5000) }, '/grows': { body, extra: Buffer.alloc(5000), noLength: true } });
  const t = await testDesk(); const ok = autoApprove(t.core);
  try {
    const bad = await t.core.downloads.whenDone((await t.core.downloads.start(spec(t, host, '/bad', body, { sha256: sha(Buffer.from('other')) }))).id);
    assert.equal(bad.state, 'failed'); assert.match(bad.reason, /did not match its SHA-256/);
    assert.ok(!fs.existsSync(path.join(t.dataDir, 'dl', 'bad.bin')) && !fs.existsSync(path.join(t.dataDir, 'dl', 'bad.bin.part')), 'nothing of it is kept');
    for (const p of ['/big', '/grows']) {
      const r = await t.core.downloads.whenDone((await t.core.downloads.start(spec(t, host, p, body))).id);
      assert.equal(r.state, 'failed', p); assert.match(r.reason, /larger than stated|grew past its stated size/, p);
      assert.ok(!fs.existsSync(path.join(t.dataDir, 'dl', p.slice(1) + '.bin.part')), p + ': half file deleted');
    }
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('downloads: pause, resume with a range request, cancel; a redirect to a host that is not allowed is refused', async () => {
  const body = crypto.randomBytes(1024 * 1024);
  const host = await startDownloadHost({ '/slow': { body, slowMs: 15, chunk: 16 * 1024 }, '/slow2': { body, slowMs: 15, chunk: 16 * 1024 } });
  host.files['/away'] = { redirect: host.other('/slow') };   // same server, other host name: not on the list
  const t = await testDesk(); const ok = autoApprove(t.core); const D = t.core.downloads;
  try {
    const d = await D.start(spec(t, host, '/slow', body));
    await until(() => D.get(d.id).state === 'running' && fs.existsSync(D.get(d.id).to + '.part') && fs.statSync(D.get(d.id).to + '.part').size > 100 * 1024);
    assert.equal((await t.call(`/api/downloads/${d.id}/pause`, { body: {}, session: false })).status, 403, 'pause needs the owner');
    assert.equal((await t.call(`/api/downloads/${d.id}/pause`, { body: {} })).json.state, 'paused');
    await new Promise(r => setTimeout(r, 150));
    const had = fs.statSync(D.get(d.id).to + '.part').size; assert.ok(had > 0 && had < body.length);
    assert.equal((await t.call(`/api/downloads/${d.id}/resume`, { body: {} })).json.state, 'queued');
    const r = await D.whenDone(d.id);
    assert.equal(r.state, 'done', r.reason);
    assert.ok(host.hits.some(h => h.url === '/slow' && h.range === `bytes=${had}-`), 'resumed with a range request');
    assert.ok(fs.readFileSync(D.get(d.id).to).equals(body));
    const c = await D.start(spec(t, host, '/slow2', body));
    await until(() => D.get(c.id).state === 'running');
    assert.equal((await t.call(`/api/downloads/${c.id}/cancel`, { body: {} })).json.state, 'cancelled');
    await new Promise(r => setTimeout(r, 100));
    assert.ok(!fs.existsSync(D.get(c.id).to + '.part') && !fs.existsSync(D.get(c.id).to), 'cancel leaves nothing');
    const away = await D.whenDone((await D.start(spec(t, host, '/away', body))).id);
    assert.equal(away.state, 'failed'); assert.match(away.reason, /sent on to localhost, which is not allowed/);
    await assert.rejects(D.start({ ...spec(t, host, '/slow', body), url: 'http://localhost:1/x' }), /not on the list of hosts/);
    await assert.rejects(D.start({ ...spec(t, host, '/slow', body), to: path.join(os.tmpdir(), 'outside.bin') }), /only inside the desk's own folder/);
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('downloads: Panic pauses and they stay paused after Resume; Offline pauses with a plain reason and goes on when online', async () => {
  const body = crypto.randomBytes(1024 * 1024);
  const host = await startDownloadHost({ '/a': { body, slowMs: 15, chunk: 16 * 1024 }, '/b': { body, slowMs: 15, chunk: 16 * 1024 } });
  const t = await testDesk(); const ok = autoApprove(t.core); const D = t.core.downloads;
  try {
    const a = await D.start(spec(t, host, '/a', body));
    await until(() => D.get(a.id).state === 'running');
    await t.call('/api/panic', { body: {} });
    assert.equal(D.get(a.id).state, 'paused'); assert.match(D.get(a.id).reason, /Panic/);
    await t.call('/api/panic/resume', { body: {} });
    await new Promise(r => setTimeout(r, 400));
    assert.equal(D.get(a.id).state, 'paused', 'not resumed by itself after Panic');
    D.resume(a.id);
    assert.equal((await D.whenDone(a.id)).state, 'done');

    const b = await D.start(spec(t, host, '/b', body));
    await until(() => D.get(b.id).state === 'running');
    t.core.settings.set('online', false);
    assert.equal(D.get(b.id).state, 'paused'); assert.match(D.get(b.id).reason, /the desk is offline/);
    assert.equal((await t.call(`/api/downloads/${b.id}/resume`, { body: {} })).status, 409, 'cannot resume while offline');
    t.core.settings.set('online', true);
    assert.equal((await D.whenDone(b.id)).state, 'done');
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('downloads: at most two run at once, and a download survives a desk restart (its half file is resumed)', async () => {
  const body = crypto.randomBytes(1024 * 1024);
  const host = await startDownloadHost({ '/1': { body, slowMs: 10, chunk: 16 * 1024 }, '/2': { body, slowMs: 10, chunk: 16 * 1024 }, '/3': { body, slowMs: 10, chunk: 16 * 1024 } });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-dl-'));
  let desk = await createDesk({ dataDir, port: 0, quiet: true, env: {}, modules: [] }); await desk.start();
  let ok = autoApprove(desk.core);
  try {
    const t = { dataDir };
    const ids = [];
    for (const p of ['/1', '/2', '/3']) ids.push((await desk.core.downloads.start(spec(t, host, p, body))).id);
    await until(() => desk.core.downloads.summary().running === 2);
    assert.equal(desk.core.downloads.summary().running, 2); assert.equal(desk.core.downloads.summary().total, 3);
    await until(() => fs.existsSync(path.join(dataDir, 'dl', '1.bin.part')) && fs.statSync(path.join(dataDir, 'dl', '1.bin.part')).size > 64 * 1024);
    ok.stop(); await desk.stop();
    const half = fs.statSync(path.join(dataDir, 'dl', '1.bin.part')).size;
    desk = await createDesk({ dataDir, port: 0, quiet: true, env: {}, modules: [] }); await desk.start(); ok = autoApprove(desk.core);
    for (const id of ids) assert.equal((await desk.core.downloads.whenDone(id)).state, 'done');
    assert.ok(host.hits.some(h => h.url === '/1' && h.range && Number(h.range.match(/\d+/)[0]) >= half - 1), 'resumed after the restart');
    assert.ok(fs.readFileSync(path.join(dataDir, 'dl', '3.bin')).equals(body));
  } finally { ok.stop(); await desk.stop(); await host.close(); fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('downloads: one download of several files asks once, checks each file against its own size and SHA-256, resumes and cancels as one', async () => {
  const a = crypto.randomBytes(200 * 1024), b = crypto.randomBytes(512 * 1024);
  const host = await startDownloadHost({ '/a': { body: a }, '/b': { body: b, slowMs: 15, chunk: 16 * 1024 }, '/c': { body: a }, '/d': { body: b, slowMs: 15, chunk: 16 * 1024 } });
  const t = await testDesk(); const ok = autoApprove(t.core); const D = t.core.downloads;
  const file = (p, body, extra = {}) => ({ url: host.url(p), size: body.length, sha256: sha(body), to: path.join(t.dataDir, 'dl', p.slice(1) + '.gguf'), ...extra });
  try {
    const d = await D.start({ title: 'Pair', allowHosts: ALLOW, kind: 'test', files: [file('/a', a), file('/b', b)] });
    assert.equal(d.state, 'waiting'); assert.equal(d.total, a.length + b.length, 'the size of both files');
    await until(() => D.get(d.id).state === 'running' && fs.existsSync(file('/b', b).to + '.part') && fs.statSync(file('/b', b).to + '.part').size > 64 * 1024);
    assert.ok(fs.readFileSync(file('/a', a).to).equals(a), 'the first file is checked and in place');
    D.pause(d.id); await new Promise(r => setTimeout(r, 150));
    const had = fs.statSync(file('/b', b).to + '.part').size;
    D.resume(d.id);
    const r = await D.whenDone(d.id);
    assert.equal(r.state, 'done', r.reason); assert.equal(r.done, a.length + b.length);
    assert.ok(fs.readFileSync(file('/b', b).to).equals(b));
    assert.ok(host.hits.some(h => h.url === '/b' && h.range === `bytes=${had}-`), 'the second file resumed with a range request');
    assert.equal(host.hits.filter(h => h.url === '/a').length, 1, 'the first file is not fetched again on resume');
    assert.equal(ok.seen.filter(s => /^Pair/.test(s.title)).length, 1, 'one approval for both'); assert.match(ok.seen.find(s => /^Pair/.test(s.title)).title, /Pair \(712\.0 KB\)/);
    // a second file that does not match its own SHA-256 fails the download and is deleted; the first stays checked
    const bad = await D.whenDone((await D.start({ title: 'Bad pair', allowHosts: ALLOW, kind: 'test', files: [file('/c', a), file('/d', b, { sha256: sha(Buffer.from('x')) })] })).id);
    assert.equal(bad.state, 'failed'); assert.match(bad.reason, /did not match its SHA-256/);
    assert.ok(!fs.existsSync(file('/d', b).to) && !fs.existsSync(file('/d', b).to + '.part'));
    await assert.rejects(D.start({ title: 'Outside', allowHosts: ALLOW, kind: 'test', files: [file('/a', a), { ...file('/b', b), to: path.join(os.tmpdir(), 'x.gguf') }] }), /only inside the desk's own folder/);
    await assert.rejects(D.start({ title: 'No sha', allowHosts: ALLOW, kind: 'test', files: [file('/a', a), { ...file('/b', b), sha256: '' }] }), /SHA-256/);
    // cancel part way leaves nothing of the pair
    fs.rmSync(path.join(t.dataDir, 'dl'), { recursive: true, force: true });
    const c = await D.start({ title: 'Cancelled pair', allowHosts: ALLOW, kind: 'test', files: [file('/c', a), file('/d', b)] });
    await until(() => D.get(c.id).state === 'running' && fs.existsSync(file('/d', b).to + '.part'));
    D.cancel(c.id); await new Promise(r => setTimeout(r, 150));
    assert.ok(!fs.existsSync(file('/c', a).to) && !fs.existsSync(file('/d', b).to + '.part'), 'cancel leaves nothing');
  } finally { ok.stop(); await t.close(); await host.close(); }
});

test('downloads: a download cancelled while it waits for the owner takes its approval card with it; one listed file is "From host." not "1 files"', async () => {
  const body = crypto.randomBytes(40 * 1024), two = crypto.randomBytes(30 * 1024);
  const host = await startDownloadHost({ '/w': { body }, '/k': { body: two } });
  const t = await testDesk(); const D = t.core.downloads; const door = t.core.approval;
  const one = (p, b) => ({ url: host.url(p), size: b.length, sha256: sha(b), to: path.join(t.dataDir, 'dl', p.slice(1) + '.gguf') });
  try {
    const w = await D.start({ title: 'Waiting one', allowHosts: ALLOW, kind: 'test', files: [one('/w', body)] });
    const card = await until(() => door.listPending().find(p => /^Waiting one/.test(p.title)));
    assert.ok(card, 'the owner is asked');
    assert.equal(card.detail, 'From 127.0.0.1. The desk checks the file is the one published before it is used.', 'one file: the one-file wording');
    assert.doesNotMatch(card.detail, /\b1 files\b/);
    const k = await D.start({ title: 'Kept', allowHosts: ALLOW, kind: 'test', url: host.url('/k'), size: two.length, sha256: sha(two), to: path.join(t.dataDir, 'dl', 'k.bin') });
    await until(() => door.listPending().some(p => /^Kept/.test(p.title)));
    D.cancel(w.id);
    await until(() => !door.listPending().some(p => /^Waiting one/.test(p.title)), 2000);
    assert.deepEqual(door.listPending().map(p => p.title), ['Kept (30.0 KB)'], 'only the card of the download still wanted is open');
    const after = door.decide(card.id, 'approve');
    assert.equal(after.status, 'aborted', 'the stopped card is recorded as stopped'); assert.equal(after.already, true, 'a late yes changes nothing');
    assert.equal(D.get(w.id).state, 'cancelled'); assert.equal(D.get(w.id).reason, 'Cancelled.');
    assert.ok(!host.hits.some(h => h.url === '/w'), 'nothing of the stopped download is fetched');
    // paused while it waits: its card closes, and Resume asks once with a new one
    const p = await D.start({ title: 'Paused one', allowHosts: ALLOW, kind: 'test', files: [one('/w', body)] });
    const first = await until(() => door.listPending().find(x => /^Paused one/.test(x.title)));
    D.pause(p.id);
    await until(() => !door.listPending().some(x => /^Paused one/.test(x.title)), 2000);
    assert.equal(D.get(p.id).state, 'paused', 'paused, not cancelled');
    D.resume(p.id);
    await until(() => door.listPending().some(x => /^Paused one/.test(x.title)));
    const open = door.listPending().filter(x => /^Paused one/.test(x.title));
    assert.equal(open.length, 1, 'one card after Resume, not two'); assert.notEqual(open[0].id, first.id);
    D.cancel(p.id);
    D.cancel(k.id);
  } finally { await t.close(); await host.close(); }
});
