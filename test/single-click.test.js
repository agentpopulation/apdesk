// One click for every everyday action: start, open, stop, the icons, the tray icon, and an installer that shows
// what it did and never closes by itself. Tested on Linux: the Windows commands are built as text and checked,
// and no command in these tests reaches Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { spawnSync } from 'node:child_process';
import { deskStatus } from '../setup/check.mjs';
import { install, shortcuts, main, BANNER } from '../setup/install.mjs';
import { uninstall } from '../setup/uninstall.mjs';
import { launch, claimStart } from '../setup/background.mjs';
import { cmdTrayWin, TRAY_PS, linuxTray } from '../setup/tray.mjs';
import { intro, panel, endPanel, look, deskFacts, bar, stepLine, endMenu, BLOCK } from '../setup/visual.mjs';
import { desktopEntry, launcherFiles, installUnix, uninstallUnix } from '../setup/install-unix.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'latin1');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'apd-click-'));
const quiet = () => { const lines = []; const say = (l) => lines.push(String(l)); say.lines = lines; return say; };
const ALLOWED = /^[\x20-\x7e\u2500-\u257f\u2580-\u259f]*$/;   // ASCII, box drawing and blocks, nothing else
const ASCII = /^[\x20-\x7e]*$/;
const plain = look({ color: false, utf8: false });

function fakeDownload() {
  const src = tmp(); const w = (rel, text = 'x') => { fs.mkdirSync(path.dirname(path.join(src, rel)), { recursive: true }); fs.writeFileSync(path.join(src, rel), text); };
  w('app/server.js', '// desk'); w('app/version.json', JSON.stringify({ version: '9.8.7' })); w('start.bat'); w('stop.bat'); w('uninstall.bat');
  w('setup/assets/apdesk.ico'); w('package.json', JSON.stringify({ dependencies: { marked: '1' } })); w('node_modules/marked/package.json', '{}');
  return src;
}
function fakeWindows() {
  const home = tmp(); const env = { LOCALAPPDATA: path.join(home, 'AppData', 'Local'), APPDATA: path.join(home, 'AppData', 'Roaming'), USERPROFILE: home };
  const folders = { programs: path.join(env.APPDATA, 'Programs'), desktop: path.join(home, 'Desktop'), startup: path.join(env.APPDATA, 'Startup') };
  const ran = [];
  const run = (c) => {
    ran.push(c);
    if (c.cmd === 'powershell.exe' && c.args.at(-1).includes('GetFolderPath')) return { code: 0, stdout: `${folders.programs}\r\n${folders.desktop}\r\n${folders.startup}\r\n` };
    if (c.env?.APD_LNK) { fs.mkdirSync(path.dirname(c.env.APD_LNK), { recursive: true }); fs.writeFileSync(c.env.APD_LNK, 'lnk'); }
    return { code: 0, stdout: '' };
  };
  return { home, env, folders, ran, run };
}

test('status: one place says whether the desk runs, and its address', async () => {
  assert.deepEqual(await deskStatus({ port: 3471, answers: async () => true }), { running: true, port: 3471, url: 'http://127.0.0.1:3471/', line: 'AP Desk is running at http://127.0.0.1:3471/' });
  assert.equal((await deskStatus({ port: 3471, answers: async () => false })).line, 'AP Desk is not running.');
  // the command itself, on a port nothing answers on: exit 1 and the plain line
  const r = spawnSync(process.execPath, [path.join(ROOT, 'setup', 'check.mjs'), 'status'], { env: { ...process.env, APD_PORT: '3471', APD_DATA: tmp() }, encoding: 'utf8' });
  assert.equal(r.status, 1); assert.equal(r.stdout.trim(), 'AP Desk is not running.');
});

test('Windows icons: AP Desk and Stop AP Desk on the Desktop and in the Start menu; uninstall removes every one', async () => {
  const s = shortcuts('C:\\AP', { programs: '/p', desktop: '/d', startup: '/s', windows: '/w' });
  assert.deepEqual(s.menu.map(x => path.basename(x.lnk)), ['AP Desk.lnk', 'Stop AP Desk.lnk', 'AP Desk log.lnk', 'Uninstall AP Desk.lnk']);
  assert.equal(s.desktopStop.lnk, path.join('/d', 'Stop AP Desk.lnk')); assert.equal(s.desktopStop.target, path.join('C:\\AP', 'stop.bat'));
  assert.equal(s.desktop.args, s.menu[0].args, 'the Desktop icon starts the same way: start, or just open when it runs');

  const src = fakeDownload(); const w = fakeWindows(); const dir = path.join(w.home, 'AP Desk');
  const r = await install({ argv: ['--folder', dir, '--yes'], env: w.env, source: src, run: w.run, say: quiet(), isRunning: async () => false });
  assert.equal(r.ok, true);
  for (const f of ['AP Desk.lnk', 'Stop AP Desk.lnk']) assert.ok(fs.existsSync(path.join(w.folders.desktop, f)), `Desktop: ${f}`);
  assert.equal(fs.existsSync(path.join(w.folders.startup, 'AP Desk.lnk')), false, 'start when I sign in is off unless ticked');
  // No to Desktop icons removes both
  const w2 = fakeWindows(); fs.mkdirSync(w2.folders.desktop, { recursive: true });
  for (const f of ['AP Desk.lnk', 'Stop AP Desk.lnk']) fs.writeFileSync(path.join(w2.folders.desktop, f), 'old');
  await install({ argv: ['--folder', path.join(w2.home, 'AP Desk')], env: w2.env, source: src, run: w2.run, say: quiet(), ask: async () => 'n', isRunning: async () => false });
  assert.deepEqual(fs.readdirSync(w2.folders.desktop), []);
  // uninstall: every icon it made is gone
  fs.mkdirSync(w.folders.startup, { recursive: true }); fs.writeFileSync(path.join(w.folders.startup, 'AP Desk.lnk'), 'lnk');
  await uninstall({ dir, run: w.run, ask: async () => '', say: quiet() });
  assert.deepEqual(fs.readdirSync(w.folders.desktop), []); assert.equal(fs.existsSync(path.join(w.folders.programs, 'AP Desk')), false);
  assert.deepEqual(fs.readdirSync(w.folders.startup), []);
});

test('a second start never opens a second desk: one start at a time, and a start already running just opens it', async () => {
  const data = tmp();
  assert.equal(claimStart(data, { now: 1000 }), true); assert.equal(claimStart(data, { now: 2000 }), false, 'a second click while the first starts');
  assert.equal(claimStart(data, { now: 1000 + 120000 }), true, 'an old claim from a start that died is taken over');
  // a claim dated in the future (the clock was set back, or a program wrote one) never blocks starts
  const data2 = tmp(); fs.writeFileSync(path.join(data2, 'start.claim'), String(1000 + 3600000));
  assert.equal(claimStart(data2, { now: 1000 }), true, 'a claim dated in the future is taken over');
  assert.equal(claimStart(data2, { now: 2000 }), false, 'and the new claim still holds a second click');
  fs.writeFileSync(path.join(data2, 'start.claim'), '99999999999999');
  assert.equal(claimStart(data2, { now: 5000 }), true, 'a claim far in the future too');
  const fake = ({ claim = true, running = 1 } = {}) => {
    const did = [];
    const sh = { check: (what) => (what === 'all' ? { code: 0 } : what === 'port' ? { code: 0, stdout: '3471' } : what === 'running' ? { code: running } : { code: 0 }),
      claim: () => claim, open: (w) => did.push(['open', w]), runner: () => did.push(['runner']), tray: () => did.push(['tray']), mark: () => {}, visible: () => did.push(['visible']), release: () => did.push(['release']) };
    return { sh, did };
  };
  let f = fake(); await launch({ sh: f.sh, env: {} });
  assert.deepEqual(f.did, [['open', 'starting'], ['runner'], ['tray'], ['release'], ['open', 'desk']]);
  f = fake({ claim: false }); await launch({ sh: f.sh, env: {} });
  assert.deepEqual(f.did, [['open', 'desk']], 'another start is under way: no second runner, the desk opens once it answers');
  f = fake({ running: 0 }); await launch({ sh: f.sh, env: {} });
  assert.deepEqual(f.did, [['tray'], ['open', 'desk']], 'running: the tray icon is there (one only) and the desk opens');
  f = fake(); await launch({ open: false, sh: f.sh, env: {} });
  assert.deepEqual(f.did, [['runner'], ['tray']], 'sign-in start: no window, but the tray icon shows it runs');
});

test('Windows tray icon: hidden PowerShell with what Windows has, one at a time, watching check.mjs status', () => {
  const c = cmdTrayWin('C:\\Apps\\AP Desk', 'C:\\Apps\\AP Desk\\runtime\\node\\node.exe');
  assert.equal(c.cmd, 'powershell.exe');
  assert.deepEqual(c.args.slice(0, 6), ['-NoProfile', '-NonInteractive', '-STA', '-WindowStyle', 'Hidden', '-Command']);
  assert.equal(c.args[6], TRAY_PS); assert.equal(c.detached, true);
  assert.equal(c.env.APD_ICON, path.join('C:\\Apps\\AP Desk', 'setup', 'assets', 'apdesk.ico'));
  assert.equal(c.env.APD_CHECK, path.join('C:\\Apps\\AP Desk', 'setup', 'check.mjs'));
  assert.ok(TRAY_PS.includes("'/d /c call setup\\open.bat desk'"), 'Open runs open.bat by a short path: the folder name is never in the command line');
  assert.equal('APD_OPEN' in c.env, false);
  for (const want of ['System.Windows.Forms.NotifyIcon', "'Local\\APDeskTray'", "'AP Desk is running'", "'Open AP Desk'", "'Stop AP Desk'", "' status'", "' stop'", 'CreateNoWindow = $true', 'MouseButtons]::Left', 'Application]::Run()']) assert.ok(TRAY_PS.includes(want), want);
  assert.equal(TRAY_PS.includes('"'), false, 'no double quote: nothing for the command line to split');
  for (const bad of [/ExecutionPolicy/i, /\bbypass\b/i, /iex\b|Invoke-Expression|DownloadString/i, /runas/i, /HKLM/i, /http/i]) assert.equal(bad.test(TRAY_PS), false, String(bad));
  assert.ok(TRAY_PS.length < 6000, 'fits a command line');
});

test('Linux tray icon: only with a tool that is there and a desktop to show it on; the menu opens and stops', () => {
  const root = '/home/user1/AP Desk';
  assert.equal(linuxTray({ root, url: 'http://127.0.0.1:3445/', has: () => false, env: { DISPLAY: ':0' } }), null, 'no tool: no tray icon, the launcher still works');
  assert.equal(linuxTray({ root, url: 'http://127.0.0.1:3445/', has: () => true, env: {} }), null, 'no desktop');
  const c = linuxTray({ root, url: 'http://127.0.0.1:3445/', has: (t) => t === 'yad', env: { WAYLAND_DISPLAY: 'wayland-0' }, node: '/usr/bin/node' });
  assert.equal(c.cmd, 'yad'); assert.ok(c.args.includes('--notification'));
  assert.ok(c.args.includes('--text=AP Desk is running')); assert.ok(c.args.includes(`--image=${path.join(root, 'setup', 'assets', 'apdesk.png')}`));
  const menu = c.args.find(a => a.startsWith('--menu=')); assert.match(menu, /^--menu=Open AP Desk!"\/usr\/bin\/node" "\/home\/user1\/AP Desk\/setup\/tray\.mjs" open\|Stop AP Desk!"\/usr\/bin\/node" "\/home\/user1\/AP Desk\/setup\/tray\.mjs" stop$/);
  assert.ok(c.args.includes('--command="/usr/bin/node" "/home/user1/AP Desk/setup/tray.mjs" open'), 'a click opens it the same way');
  assert.equal(linuxTray({ root: '/x/a|b', url: 'u', has: () => true, env: { DISPLAY: ':0' } }), null, 'a folder the menu cannot hold');
});

test('Linux launcher: applications menu and Desktop, right-button Open and Stop, the icon; removed on uninstall', async () => {
  const root = '/opt/apps/AP Desk'; const e = desktopEntry(root, '/usr/bin/node');
  for (const l of ['[Desktop Entry]', 'Type=Application', 'Name=AP Desk', 'Terminal=false', 'Actions=open;stop;', '[Desktop Action open]', 'Name=Open AP Desk', '[Desktop Action stop]', 'Name=Stop AP Desk',
    `Icon=${root}/setup/assets/apdesk.png`, `Exec="/usr/bin/node" "${root}/setup/background.mjs" open`, `Exec="/usr/bin/node" "${root}/setup/tray.mjs" stop`, `X-APDesk-Root=${root}`]) assert.ok(e.split('\n').includes(l), l);
  assert.throws(() => desktopEntry('/x/a"b', '/usr/bin/node'), /cannot hold/);
  // in a home of its own
  const home = tmp(); fs.mkdirSync(path.join(home, 'Desktop')); const src = fakeDownload();
  const ran = []; const run = (c) => { ran.push(c); return { code: 0, stdout: '' }; };
  const say = quiet();
  const r = await installUnix({ root: src, home, env: {}, platform: 'linux', run, say, has: (t) => t === 'gio', node: '/usr/bin/node', st: plain });
  assert.equal(r.ok, true);
  const files = launcherFiles(home, {}); assert.equal(files.menu, path.join(home, '.local', 'share', 'applications', 'apdesk.desktop')); assert.equal(files.desktop, path.join(home, 'Desktop', 'apdesk.desktop'));
  for (const f of [files.menu, files.desktop]) { assert.ok(fs.existsSync(f), f); assert.ok(fs.statSync(f).mode & 0o100, `${f} can be run`); assert.match(fs.readFileSync(f, 'utf8'), /Actions=open;stop;/); }
  assert.ok(ran.some(c => c.cmd === 'gio' && c.args.join(' ') === `set ${files.desktop} metadata::trusted true`), 'the Desktop trusts its own launcher');
  const out = say.lines.join('\n');
  assert.ok(say.lines.includes(BANNER[0])); assert.match(out, /100%  Done. AP Desk answers at http:\/\/127\.0\.0\.1:3445\//); assert.match(out, /85%  The launchers are made: applications menu and Desktop/);
  assert.match(out, /without your yes/); assert.match(out, /stop\.sh/); assert.match(out, /runs on your own computer/);
  assert.equal(/\.bat\b|Start menu|Windows/.test(out), false, 'no Windows words on Linux');
  // a launcher that is not ours is left alone
  fs.writeFileSync(path.join(home, 'Desktop', 'other.desktop'), 'x');
  const u = await uninstallUnix({ root: src, home, env: {}, say: quiet(), stop: async () => 'not running' });
  assert.equal(u.ok, true); assert.equal(fs.existsSync(files.menu), false); assert.equal(fs.existsSync(files.desktop), false);
  assert.ok(fs.existsSync(path.join(home, 'Desktop', 'other.desktop')));
  fs.writeFileSync(files.desktop, '[Desktop Entry]\nX-APDesk-Root=/somewhere/else\n');
  await uninstallUnix({ root: src, home, env: {}, say: quiet(), stop: async () => 'not running' });
  assert.ok(fs.existsSync(files.desktop), 'another AP Desk folder\'s launcher is not removed');
  // macOS: no launcher files, the .command files are named
  const mac = quiet(); const m = await installUnix({ root: src, home: tmp(), env: {}, platform: 'darwin', run, say: mac, has: () => false, node: '/usr/local/bin/node', st: plain });
  assert.equal(m.ok, true); assert.match(mac.lines.join('\n'), /start\.command/); assert.match(mac.lines.join('\n'), /stop\.command/);
});

test('installer visual: block letters in saffron, white and green, true lines read from the program, a tricolour bar per step', async () => {
  // the name: the owner's block letters, two rows each in saffron, white and green; plain letters without UTF-8
  const tri = look({ color: 'true', utf8: true });
  const top = intro(deskFacts(ROOT), tri);
  assert.ok(top[1].startsWith('  \x1b[38;2;255;153;51m' + BLOCK[0]) && top[2].includes('255;153;51m'));
  assert.ok(top[3].includes('\x1b[38;2;255;255;255m') && top[4].includes('\x1b[38;2;255;255;255m'));
  assert.ok(top[5].includes('\x1b[38;2;19;136;8m') && top[6].includes('\x1b[38;2;19;136;8m'));
  const flat = intro(deskFacts(ROOT, { port: 3471 }), plain);
  for (const l of flat) assert.match(l, ASCII, l);
  assert.ok(flat.includes(BANNER[0]));
  // every statement is read from the program: version, module counts, team, address
  const pkg = JSON.parse(read('package.json')); const ids = JSON.parse(read('modules/shipped.json')).entries.filter(n => n !== 'shipped.json');
  const kinds = ids.map(id => JSON.parse(read(`modules/${id}/module.json`))); const text = flat.join('\n').replace(/\n {4}/g, ' ');
  assert.match(text, new RegExp(`AP Desk ${pkg.version.replace(/\./g, '\\.')} is a local-first office of AI agents`));
  assert.match(text, new RegExp(`${ids.length} modules: ${kinds.filter(k => k.kind !== 'parked' && k.defaultOn).length} on at first start, ${kinds.filter(k => k.kind !== 'parked' && !k.defaultOn).length} to switch on`));
  assert.match(text, /answering only at 127\.0\.0\.1:3471\./); assert.match(text, /Manager hands work to Researcher/);
  assert.match(text, /It can be busy at times\./, 'the free route is said as it is');
  assert.equal(/\b(best|fastest|verified)\b/i.test(text), false, 'no claim we did not test');
  for (const l of flat) assert.ok(l.length <= 80, `fits the console: ${l}`);
  // the bar: 30 blocks, 10 saffron, 10 white, 10 green, filled to the percent
  const full = bar(100, tri);
  assert.equal(full.split('\x1b[38;2;255;153;51m\u2588').length - 1, 10); assert.equal(full.split('\x1b[38;2;255;255;255m\u2588').length - 1, 10); assert.equal(full.split('\x1b[38;2;19;136;8m\u2588').length - 1, 10);
  assert.equal(bar(50, plain), '#'.repeat(15) + '.'.repeat(15));
  assert.equal(stepLine(45, 'The program is copied', plain), '  ' + '#'.repeat(14) + '.'.repeat(16) + '  45%  The program is copied');
  // the panel stays one width and plain
  const p = panel('AP Desk is ready', ['Installed in   C:\\Users\\you\\AppData\\Local\\Programs\\AP Desk\\with a very long folder name that has to wrap', 'Short']);
  const width = p[0].length; for (const l of p) { assert.equal(l.length, width, `same width: ${l}`); assert.match(l, ALLOWED); }
  for (const l of endPanel({ dir: 'C:\\A', open: 'o', stop: 's', st: plain })) assert.match(l, ASCII, 'no box drawing without UTF-8');
  // the console install: a bar as each step finishes, then the panel, from main()
  const src = fakeDownload(); const w = fakeWindows(); const say = quiet();
  const r = await main(['/console'], { page: async () => { throw new Error('not used'); }, env: w.env, source: src, run: w.run, ask: async () => '', say, st: plain, isRunning: async () => false });
  assert.equal(r.ok, true); const out = say.lines.join('\n');
  assert.equal(say.lines.filter(l => l === BANNER[0]).length, 1, 'the banner once');
  assert.ok(say.lines.includes('  INSTALLING AP DESK'));
  const steps = say.lines.filter(l => /^  [#.]{30} +\d+%  /.test(l)).map(l => l.slice(33));
  assert.deepEqual(steps.map(l => l.split('%')[0].trim()), ['10', '20', '45', '70', '85', '95', '100']);
  assert.match(out, /45%  The program is copied/); assert.match(out, /85%  The icons are made: Desktop and Start menu/); assert.match(out, /100%  Done. AP Desk answers at http:\/\/127\.0\.0\.1:3445\//);
  assert.ok(out.indexOf('AP Desk is ready') > out.indexOf('100%  Done. AP Desk answers at'));
  assert.match(out, /Stop AP Desk/); assert.match(out, /by the clock/); assert.match(out, /without your yes/);
});

test('a step that fails stops the bar and says why; the three choices wait until Q', async () => {
  const src = fakeDownload(); fs.rmSync(path.join(src, 'node_modules'), { recursive: true });
  const w = fakeWindows(); const run = (c) => (c.quiet ? { code: 1, errors: [] } : w.run(c));
  const say = quiet();
  const r = await install({ argv: ['--folder', path.join(w.home, 'AP Desk'), '--yes'], env: w.env, source: src, run, say, st: plain, isRunning: async () => false });
  assert.equal(r.ok, false); const out = say.lines.join('\n');
  assert.match(out, /45%  The program is copied/); assert.equal(/70%/.test(out), false, 'the bar does not move past a step that failed');
  assert.match(out, /stopped  Getting the packages did not finish\./); assert.match(out, /Check your internet connection/);
  // the choices: 2 while it is not running, then 1, then something else, then Q
  const answers = ['2', '1', 'x', 'Q']; const said = quiet(); let launched = 0; let up = false;
  await endMenu({ ask: async () => answers.shift(), say: said, st: plain, url: 'http://127.0.0.1:3445/', launch: async () => { launched++; up = true; }, running: async () => up, openUi: async () => true });
  assert.equal(answers.length, 0, 'it waited for Q'); assert.equal(launched, 1);
  const o = said.lines.join('\n');
  assert.match(o, /\[1\] Launch AP Desk   \[2\] Open Web UI   \[Q\] Exit/); assert.match(o, /not running yet/); assert.match(o, /Press 1, 2 or Q/);
});

test('the install window never closes by itself; Start and Stop windows stay long enough to read', () => {
  const ib = read('install.bat').split('\r\n');
  assert.ok(ib.includes('chcp 65001 >nul 2>nul && set "APD_UTF8=1"'), 'UTF-8 for the block letters, and the installer told whether it is set');
  assert.ok(ib.includes('node "%~dp0setup\\install.mjs" %*'), 'the install, which ends waiting at the three choices');
  for (const label of [':failed', ':nonode', ':notapp']) {
    const part = ib.slice(ib.indexOf(label)); const end = part.indexOf('exit /b 1');
    assert.ok(part.slice(0, end).includes('pause >nul') && part.slice(0, end).some(l => /Press any key to close this window/.test(l)), `${label} stays open with the reason`);
  }
  assert.match(ib.slice(ib.indexOf(':failed')).join('\n'), /Run install\.bat again/);
  const stop = read('stop.bat'); assert.match(stop, /timeout \/t 5 >nul/); assert.match(stop, /:stillrunning[\s\S]*pause >nul/);
  const start = read('start.bat'); assert.match(start, /node "%~dp0setup\\tray\.mjs" start/); assert.match(start, /node "%~dp0setup\\check\.mjs" status/);
  for (const rel of ['install.bat', 'start.bat', 'stop.bat', 'uninstall.bat']) assert.equal(read(rel).split('\r\n').every(l => !l.includes('\n')), true, `${rel}: Windows line ends`);
  // Linux and macOS
  for (const rel of ['start.sh', 'stop.sh', 'start.command', 'stop.command', 'setup/install.sh', 'setup/uninstall.sh']) { assert.ok(fs.statSync(path.join(ROOT, rel)).mode & 0o100, `${rel} can be run`); assert.equal(read(rel).includes('\r'), false, `${rel}: no CR`); }
  const sh = read('stop.sh');
  assert.match(sh, /node setup\/check\.mjs stop/); assert.match(sh, /AP Desk has stopped/); assert.match(sh, /AP Desk was not running/); assert.match(sh, /AP Desk did not stop/); assert.match(sh, /read -r _/); assert.match(sh, /sleep 6/);
  assert.equal(/\.bat\b|Start menu|\bPC\b|Windows/.test(sh.split('\n').filter(l => !l.startsWith('#')).join('\n')), false);
  assert.match(read('stop.command'), /exec sh \.\/stop\.sh/);
  const st = read('start.sh'); assert.match(st, /node setup\/install-unix\.mjs --from-start/); assert.match(st, /node setup\/tray\.mjs start/); assert.match(st, /node setup\/background\.mjs open/); assert.match(st, /node setup\/check\.mjs status/); assert.match(st, /background\)/);
  for (const rel of ['start.sh', 'stop.sh', 'setup/install.sh', 'setup/uninstall.sh']) assert.equal(spawnSync('sh', ['-n', path.join(ROOT, rel)]).status, 0, `${rel}: the shell reads it`);
});

test('installer page: Desktop icons ticked, start when I sign in not ticked, and the same closing panel', () => {
  const h = read('setup/installer-page/index.html');
  assert.match(h, /<input type="checkbox" id="desktop" checked><span class="track" aria-hidden="true"><\/span><span>Desktop icons: AP Desk and Stop AP Desk<\/span>/);
  assert.match(h, /<input type="checkbox" id="autostart"><span class="track" aria-hidden="true"><\/span><span>Start when I sign in<\/span>/);
  for (const id of ['ready-dir', 'ready-open', 'ready-stop', 'ready-data']) assert.match(h, new RegExp(`id="${id}"`));
  assert.match(h, /Nothing is sent to anyone, and nothing is installed, without your yes\./);
  const js = read('setup/installer-page/page.js');
  assert.match(js, /\$\('ready-data'\)\.textContent/); assert.match(js, /by the clock/);
});
