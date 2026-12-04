// A normal stop of the desk (the stop signal, stop.bat's note, a restart) is recorded as a plain stop, never as a Panic
// the owner pressed; Panic pressed is still recorded as Panic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { testDesk } from './helpers/desk.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const activity = (dataDir) => { const db = new DatabaseSync(path.join(dataDir, 'apd.sqlite'), { readOnly: true }); try { return db.prepare('SELECT action, title, how FROM activity ORDER BY id').all().map(r => ({ ...r })); } finally { db.close(); } };
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

test('the stop signal: Activity says the desk stopped, not "Panic: everything stopped" by the owner', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-stop-')); const port = await freePort();
  try {
    const p = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'app', 'server.js')], { cwd: ROOT, env: { ...process.env, APD_DATA: dataDir, APD_PORT: String(port), APD_PAIRING: 'off', APD_BACKGROUND: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('the desk did not start: ' + out)), 30000);
      const on = (d) => { out += d; if (/AP Desk .* on http/.test(out)) { clearTimeout(to); resolve(); } };
      p.stdout.on('data', on); p.stderr.on('data', on); p.on('exit', () => { clearTimeout(to); reject(new Error('stopped early: ' + out)); });
    });
    const code = await new Promise((r) => { p.removeAllListeners('exit'); p.on('exit', (c) => r(c)); p.kill('SIGTERM'); });
    assert.equal(code, 0);
    const rows = activity(dataDir);
    assert.ok(!rows.some(r => r.action === 'panic'), 'no Panic row: ' + JSON.stringify(rows));
    assert.ok(rows.some(r => r.action === 'desk.stop' && r.title === 'AP Desk stopped' && r.how !== 'owner'), JSON.stringify(rows));
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('Panic pressed is still recorded as Panic by the owner', async () => {
  const t = await testDesk();
  try {
    await t.call('/api/panic', { body: {} });
    await t.call('/api/panic/resume', { method: 'POST' });
    await t.desk.stop();
    const rows = activity(t.dataDir);
    assert.deepEqual(rows.filter(r => r.action === 'panic').map(r => [r.title, r.how]), [['Panic: everything stopped', 'owner'], ['Resumed', 'owner']]);
    assert.equal(rows.at(-1).action, 'desk.stop');
  } finally { await t.fake?.close(); fs.rmSync(t.dataDir, { recursive: true, force: true }); }
});

test('a request still waiting for the owner when the desk stops is cancelled by the stop, not "stopped by Panic"', async () => {
  const t = await testDesk();
  try {
    const p = t.core.approval.request({ agentId: 'coordinator', chatId: 'c1', title: 'Install a module', action: 'install', payload: { id: 'x' } });
    for (let i = 0; i < 40 && !t.core.approval.listPending().length; i++) await new Promise(r => setTimeout(r, 15));
    assert.equal(t.core.approval.listPending().length, 1);
    await t.desk.stop();
    await Promise.race([p.catch(() => {}), new Promise((_, no) => setTimeout(() => no(new Error('the waiting request was left hanging')), 2000))]);
    const rows = activity(t.dataDir);
    assert.ok(!rows.some(r => r.how === 'halted' || r.action === 'panic'), JSON.stringify(rows));
    assert.ok(rows.some(r => r.title === 'Install a module' && r.how === 'aborted'), JSON.stringify(rows));
  } finally { await t.fake?.close(); fs.rmSync(t.dataDir, { recursive: true, force: true }); }
});
