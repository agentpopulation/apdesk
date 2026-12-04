// First open on a fresh desk: only the launcher the owner clicked pairs a browser. The desk keeps a one-time value in
// its data folder (first-open.txt, readable by this account only); the launchers open the desk with it once, the desk
// pairs that browser and sends it on to "/" so the value leaves the address bar. Any other first ask gets the pairing
// page, which says in plain words which icon to click or where the code is. On Linux: the .bat files are only read.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { testDesk } from './helpers/desk.js';
import { createDesk } from '../app/server.js';
import { deskLink } from '../setup/check.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const FIRST = 'first-open.txt';
const token = (dir) => fs.readFileSync(path.join(dir, FIRST), 'utf8').trim();

test('first open: a program that asks for / first gets the pairing page, never the session; only the launcher\'s one-time value pairs', async () => {
  const t = await testDesk({ pairing: true });
  try {
    const get = (p, headers = {}) => fetch(t.base + p, { headers, redirect: 'manual' });
    // another program on this PC asks first: no cookie, no session, the page says what to do
    const first = await get('/'); const body = await first.text();
    assert.equal(first.headers.get('set-cookie'), null, 'no cookie for whoever asks first');
    assert.ok(!body.includes(t.desk.session), 'no session in the page');
    assert.match(body, /Open the desk in this browser/);
    assert.match(body, /AP Desk/); assert.match(body, /six-digit code/);
    // the value is in the data folder, for this account only
    const tok = token(t.dataDir); assert.match(tok, /^[0-9a-f]{48}$/);
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(t.dataDir, FIRST)).mode & 0o077, 0, 'readable by this account only');
    // a wrong value: still no cookie, and the page says the link is not this desk's current one
    const wrong = await get('/?first=' + '0'.repeat(48)); const wb = await wrong.text();
    assert.equal(wrong.headers.get('set-cookie'), null); assert.ok(!wb.includes(t.desk.session)); assert.match(wb, /link/);
    assert.equal(token(t.dataDir), tok, 'a wrong value does not use up the right one');
    // the launcher's link: paired, and sent on to "/" so the value leaves the address bar
    const ok = await get('/?first=' + tok);
    assert.equal(ok.status, 303); assert.equal(ok.headers.get('location'), '/');
    const cookie = (ok.headers.get('set-cookie') || '').split(';')[0]; assert.match(cookie, /^apd_owner=/);
    assert.ok((await (await get('/', { cookie })).text()).includes(t.desk.session), 'the paired browser gets the desk');
    // used once: the same value pairs nothing again, and a new one waits for the next click of the icon
    const again = await get('/?first=' + tok); assert.equal(again.headers.get('set-cookie'), null);
    const next = token(t.dataDir); assert.notEqual(next, tok);
    // a browser already paired, opened from the icon again: no second cookie, and the value is used up all the same
    const re = await get('/?first=' + next, { cookie }); assert.equal(re.status, 303); assert.equal(re.headers.get('set-cookie'), null);
    assert.notEqual(token(t.dataDir), next);
    // a cookie lost (cleared site data): the icon pairs this browser again, so the owner is never locked out
    const lost = await get('/?first=' + token(t.dataDir)); assert.match((lost.headers.get('set-cookie') || ''), /^apd_owner=/);
  } finally { await t.close(); }
  assert.equal(fs.existsSync(path.join(t.dataDir, FIRST)), false, 'the value goes when the desk stops');
});

test('first open: the pairing page names the way in for this system and how the desk was started', async () => {
  const real = process.platform;
  const win = await testDesk({ pairing: true });
  const hidden = await testDesk({ pairing: true, env: { APD_BACKGROUND: '1' } });
  try {
    for (const [plat, want] of [['win32', /AP Desk on your Desktop or in the Start menu/], ['linux', /AP Desk in your applications menu, or run start\.sh/], ['darwin', /start\.command/]]) {
      Object.defineProperty(process, 'platform', { value: plat });
      for (const t of [win, hidden]) assert.match(await (await fetch(t.base + '/')).text(), want, plat);
    }
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const h = await (await fetch(hidden.base + '/')).text();
    assert.match(h, /Show code in Settings › Security/); assert.doesNotMatch(h, /own window/, 'a desk started hidden has no window to point at');
    assert.match(await (await fetch(win.base + '/')).text(), /the one start\.bat opened/);
  } finally { Object.defineProperty(process, 'platform', { value: real }); await win.close(); await hidden.close(); }
});

test('first open: a desk run in a window shows its link there; a hidden one writes it nowhere but the data folder; pairing off writes none', async () => {
  const lines = []; const was = console.log; console.log = (...a) => lines.push(a.join(' '));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-first-'));
  const hdir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-first-'));
  let d, h;
  try {
    d = await createDesk({ dataDir: dir, port: 0, quiet: true, env: {}, pairing: true }); await d.start();
    h = await createDesk({ dataDir: hdir, port: 0, quiet: true, env: { APD_BACKGROUND: '1' }, pairing: true }); await h.start();
  } finally { console.log = was; }
  try {
    const out = lines.join('\n');
    assert.ok(out.includes(`${d.url()}/?first=${token(dir)}`), 'the desk\'s own window shows the link that opens it');
    assert.ok(out.includes(`${d.pairCode.slice(0, 3)} ${d.pairCode.slice(3)}`), 'and the code');
    assert.ok(!out.includes(token(hdir)), 'the hidden desk\'s log never holds its value');
  } finally { await d.stop(); await h.stop(); }
  const off = await testDesk({ pairing: false });
  try { assert.equal(fs.existsSync(path.join(off.dataDir, FIRST)), false); } finally { await off.close(); }
});

test('first open: the launchers hand the value only to this desk, proven, never to another program on the port', async () => {
  const t = await testDesk({ pairing: true });
  const fake = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end('{"halted":false}'); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  try {
    const port = t.desk.core.port;
    assert.equal(await deskLink({ port, data: t.dataDir }), `http://127.0.0.1:${port}/?first=${token(t.dataDir)}`);
    const other = fake.address().port;
    assert.equal(await deskLink({ port: other, data: t.dataDir }), `http://127.0.0.1:${other}/`, 'a program on the port gets the plain address');
    fs.rmSync(path.join(t.dataDir, FIRST));
    assert.equal(await deskLink({ port, data: t.dataDir }), `http://127.0.0.1:${port}/`, 'no value: the plain address');
  } finally { fake.close(); await t.close(); }
});

test('first open: every start path opens the desk through the launcher link (read here, not run on Windows)', () => {
  const open = read('setup/open.bat');
  assert.match(open, /for \/f "delims=" %%u in \('node setup\\check\.mjs link'\) do set "URL=%%u"/, 'open.bat desk: the link, from check.mjs');
  assert.match(open, /if \/i "%~2"=="wait" node setup\\check\.mjs wait \|\| exit \/b 1/, 'open.bat waits for the desk when asked');
  const sh = read('start.sh');
  assert.match(sh, /LINK="\$\(node setup\/check\.mjs link\)"/, 'start.sh and start.command open the link');
  const bg = read('setup/background.mjs');
  assert.match(bg, /check\('link', env\)/, 'the Linux and Mac launchers and the end menu\'s Launch open the link');
  const tray = read('setup/tray.mjs');
  assert.match(tray, /run\('open'\)/, 'the Linux tray icon opens the link'); assert.match(tray, /cmd === 'open'.*deskLink\(\)/, 'through deskLink');
  assert.match(tray, /call setup\\\\open\.bat desk/, 'the Windows tray icon opens through open.bat');
  assert.match(read('setup/install-unix.mjs'), /deskLink\(/, 'the Linux and Mac end menu\'s Open Web UI opens the link');
});

test('first open, last way in: with no link and no paired browser, the page says how to see the code, and that way is true in the scripts', async () => {
  const real = process.platform;
  const hidden = await testDesk({ pairing: true, env: { APD_BACKGROUND: '1' } });
  try {
    fs.rmSync(path.join(hidden.dataDir, FIRST));                                     // the link cannot be read
    assert.equal(await deskLink({ port: hidden.desk.core.port, data: hidden.dataDir }), `http://127.0.0.1:${hidden.desk.core.port}/`, 'the launcher still opens the plain address');
    for (const [plat, want] of [['win32', /stop AP Desk \(Stop AP Desk in the Start menu, or stop\.bat\), then double-click start\.bat in the AP Desk folder\. Its window shows the code and a link/],
      ['darwin', /double-click stop\.command, then start\.command, in the AP Desk folder\. Its Terminal window shows the code and a link/],
      ['linux', /run \.\/stop\.sh, then \.\/start\.sh, in the AP Desk folder in a terminal\. It shows the code and a link/]]) {
      Object.defineProperty(process, 'platform', { value: plat });
      assert.match(await (await fetch(hidden.base + '/')).text(), want, plat);
    }
  } finally { Object.defineProperty(process, 'platform', { value: real }); await hidden.close(); }
  // true in the scripts: start.bat with no argument runs the desk in its own window, after the "already running" check,
  // and never as a hidden desk, so the desk prints its code and its link there (the test above checks the printing)
  const bat = read('start.bat').split('\r\n');
  assert.ok(bat.includes('set "MODE=window"') && bat.includes('if "%MODE%"=="background" goto :background'));
  assert.ok(bat.indexOf('node --no-warnings "%~dp0app\\server.js"') > bat.indexOf('if "%MODE%"=="background" goto :background'));
  assert.equal(/APD_BACKGROUND|APD_PAIRING/.test(read('start.bat')), false, 'start.bat neither hides the code nor turns pairing off');
  const sh = read('start.sh'); assert.match(sh, /^  node --no-warnings app\/server\.js$/m); assert.equal(/APD_BACKGROUND|APD_PAIRING/.test(sh), false);
  assert.match(read('start.command'), /exec sh \.\/start\.sh/);
  assert.match(read('app/server.js'), /type this code there: \$\{pairCode\.slice\(0, 3\)\} \$\{pairCode\.slice\(3\)\}.*Or open this link once/);
  assert.match(read('app/server.js'), /createDesk\(\{ pairing: process\.env\.APD_PAIRING !== 'off' \}\)/, 'pairing is on when the desk runs');
});
