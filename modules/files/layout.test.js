import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { LAYOUT, README, ensureLayout } from './layout.js';

test('layout: the fixed folders and README.txt are made once; what is there is never changed', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-layout-'));
  try {
    const names = LAYOUT.map(([f]) => f);
    for (const f of ['reports', 'tables', 'drafts', 'documents', 'mail', 'deals', 'templates', 'meetings', 'inbox', 'knowledge']) assert.ok(names.includes(f), f);
    fs.mkdirSync(path.join(ws, 'reports')); fs.writeFileSync(path.join(ws, 'reports', 'keep.md'), 'mine');
    const r = await ensureLayout(ws);
    assert.equal(r.readme, true); assert.ok(!r.made.includes('reports'));
    for (const f of names) assert.ok(fs.statSync(path.join(ws, f)).isDirectory(), f);
    assert.equal(fs.readFileSync(path.join(ws, 'reports', 'keep.md'), 'utf8'), 'mine');
    const text = fs.readFileSync(path.join(ws, 'README.txt'), 'utf8');
    assert.equal(text, README);
    assert.ok(text.split('\n').length < 30, 'short');
    assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(text) && !/apd|sqlite|ctx\./i.test(text), 'plain words');
    fs.writeFileSync(path.join(ws, 'README.txt'), 'my own notes');
    const again = await ensureLayout(ws);
    assert.equal(again.readme, false); assert.deepEqual(again.made, []);
    assert.equal(fs.readFileSync(path.join(ws, 'README.txt'), 'utf8'), 'my own notes');
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});
