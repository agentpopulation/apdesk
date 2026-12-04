// Every line of the desk's log is stamped in the owner's zone from his settings, never in the computer's zone when the
// two differ: the desk's own lines from the first one, and the background runner's start and stop lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDesk } from '../app/server.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
async function ownerInIndia() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-zone-'));
  const d = await createDesk({ dataDir, port: 0, quiet: true, modules: [] });
  d.core.settings.set('timeZone', 'Asia/Kolkata'); d.core.settings.set('locale', 'en-IN');
  await d.start(); await d.stop();
  return dataDir;
}

test('the desk\'s start-up lines use the owner\'s zone from settings, on a computer set to UTC', async () => {
  const dataDir = await ownerInIndia(); const port = await freePort();
  try {
    const p = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'app', 'server.js')], { cwd: ROOT, env: { ...process.env, TZ: 'UTC', APD_DATA: dataDir, APD_PORT: String(port), APD_PAIRING: 'off' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('the desk did not start: ' + out)), 30000);
      const on = (d) => { out += d; if (/AP Desk .* on http/.test(out)) { clearTimeout(to); resolve(); } };
      p.stdout.on('data', on); p.stderr.on('data', on);
    });
    await new Promise((r) => { p.on('exit', r); p.kill('SIGTERM'); });
    const stamped = out.split('\n').filter(l => /^\d\d:\d\d:\d\d /.test(l));
    assert.ok(stamped.length > 0, out);
    for (const l of stamped) assert.match(l, /^\d\d:\d\d:\d\d IST /, l);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('the background runner\'s start and stop lines use the owner\'s zone from settings too', async () => {
  const dataDir = await ownerInIndia(); const was = process.env.TZ;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-bgzone-')); const desk = path.join(dir, 'desk.mjs');
  try {
    process.env.TZ = 'UTC';
    const { runDesk } = await import('../setup/background.mjs');
    fs.writeFileSync(desk, 'process.exit(0);\n');
    const log = { text: '', write(d) { this.text += String(d); } };
    await runDesk({ log, mark: () => {}, desk, data: dataDir });
    const lines = log.text.split('\n').filter(l => l.startsWith('---'));
    assert.equal(lines.length, 2, log.text);
    for (const l of lines) assert.match(l, /, \d{4}-\d\d-\d\d \d\d:\d\d IST ---$/, l);
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; fs.rmSync(dataDir, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
});
