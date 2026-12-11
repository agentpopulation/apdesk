// Runs the desk in the background with no window, for the Start menu, Desktop and Startup shortcuts.
//   node setup/background.mjs open [nowindow]   for the shortcuts and the end of an install: hands the start to a
//                                     hidden copy of itself (launch) and returns at once, so the window Windows gives
//                                     a shortcut closes within a moment and no console window stays behind
//   node setup/background.mjs launch [nowindow]  the hidden part: the port, the start page, the runner, the desk's
//                                     own window once it answers (nowindow: no window at all, for signing in)
//   node setup/background.mjs start   starts the background runner and returns at once
//   node setup/background.mjs run     the background runner itself: applies a waiting update, runs the desk,
//                                     starts it again when it asks (exit code 75), and writes its lines to data\desk.log
//   node setup/background.mjs mark starting | mark stopped <exit code>   for setup\start.bat: tells the start page
// Closing a window never stops it; "Stop AP Desk" (setup\stop.bat) does, through the desk's own stop request.
// The log starts a new file when it grows past 5 MB and keeps one old file, data\desk-old.log.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { spawn, spawnSync } from 'node:child_process';
import { startTray, onPath } from './tray.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = process.env.APD_DATA || path.join(ROOT, 'data');
export const LOG_MAX = 5 * 1024 * 1024;

// A log file that never grows past max bytes: when the next write would pass it, the file becomes the old file.
export function rollingLog(file, max = LOG_MAX) {
  const old = file.replace(/\.log$/, '-old.log');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let size = 0; try { size = fs.statSync(file).size; } catch {}
  return {
    write(chunk) {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      if (size > 0 && size + b.length > max) { try { fs.rmSync(old, { force: true }); fs.renameSync(file, old); } catch {} size = 0; }
      fs.appendFileSync(file, b); size += b.length;
    },
  };
}

// The owner's zone and number style from his settings (data\apd.sqlite), read fresh for each line; the computer's own
// zone only when none is set or the file cannot be read (a fresh desk takes its zone from this computer anyway).
export function ownerPlace(data = DATA) {
  try {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    const db = new DatabaseSync(path.join(data, 'apd.sqlite'), { readOnly: true });
    try { const v = (k) => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k); return r ? JSON.parse(r.value) : null; }; return { zone: v('timeZone'), locale: v('locale') }; } finally { db.close(); }
  } catch { return {}; }
}
export function stampNow(place = {}, d = new Date()) {
  for (const z of [place.zone, undefined]) {
    try {
      const f = new Intl.DateTimeFormat('en-GB', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      const p = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]));
      // the zone's short name in the owner's own style ("CET" in de-DE), as the desk's own lines name it (app/server.js logStamp)
      let name = ''; for (const l of [place.locale, 'en-GB']) { try { name = new Intl.DateTimeFormat(l || 'en-GB', { timeZone: z, timeZoneName: 'short' }).formatToParts(d).find(x => x.type === 'timeZoneName')?.value || ''; break; } catch {} }
      return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${name}`.trim();
    } catch { /* a setting that is not a zone: the computer's own */ }
  }
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

// How the start is going, for the start page (setup\assets\starting.html): data\start-state.js. A page opened from a
// file cannot read the desk's answers, but it may load a script file from the same folder tree, so the state is a
// one-line script. Only a word for why goes in it; the page holds the plain words for each, never the desk's own lines.
export const STATE_FILE = path.join(DATA, 'start-state.js');
export function readStart(file = STATE_FILE) { try { return JSON.parse(/=\s*(\{.*\});/.exec(fs.readFileSync(file, 'utf8'))[1]); } catch { return null; } }
export function markStart(state, why = '', { file = STATE_FILE, now = Date.now() } = {}) {
  if (state === 'noanswer' && readStart(file)?.state !== 'starting') return false;   // the desk already said why it stopped
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `window.APD_START = ${JSON.stringify({ state, why, at: now })};\n`); return true; } catch { return false; }
}
// Why the desk stopped, from its exit code and its last lines: port (2: another program has the port), missing
// (a program file is not there: an install or update did not finish), disk (full), asked (0: a clean stop), error.
export function whyStopped(code, tail = '') {
  if (code === 0) return 'asked';
  if (code === 2 || /EADDRINUSE/.test(tail)) return 'port';
  if (/ERR_MODULE_NOT_FOUND|Cannot find (module|package)/.test(tail)) return 'missing';
  if (/ENOSPC/.test(tail)) return 'disk';
  return 'error';
}

// A proxy set for this PC in HTTPS_PROXY or HTTP_PROXY (any case) is used for the desk's own web calls: Node reads it
// when NODE_USE_ENV_PROXY is 1 (an older Node ignores the variable). This PC itself never goes through the proxy, so
// the desk, Ollama and the local engine are added to NO_PROXY, in both spellings (Node reads no_proxy first).
const ME = ['127.0.0.1', 'localhost', '::1'];
export function proxyEnv(env) {
  const set = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'].some(k => env[k]);
  if (!set || (env.NODE_USE_ENV_PROXY != null && env.NODE_USE_ENV_PROXY !== '')) return env;
  const have = [env.no_proxy, env.NO_PROXY].filter(Boolean).join(',').split(',').map(x => x.trim()).filter(Boolean);
  const list = [...new Set([...ME, ...have])].join(',');
  return { ...env, NODE_USE_ENV_PROXY: '1', NO_PROXY: list, no_proxy: list };
}

function runOnce(args, log, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, args, { cwd: ROOT, env: proxyEnv({ ...process.env, ...env }), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    p.stdout.on('data', (d) => log.write(d)); p.stderr.on('data', (d) => log.write(d));
    p.on('error', (e) => { log.write(`Could not start: ${e.message}\n`); resolve(1); });
    p.on('exit', (code) => resolve(code ?? 1));
  });
}

export async function runDesk({ data = DATA, log = rollingLog(path.join(data, 'desk.log')), mark = markStart, desk = path.join(ROOT, 'app', 'server.js') } = {}) {
  const stamp = () => stampNow(ownerPlace(data));
  for (;;) {
    log.write(`\n--- AP Desk starting, ${stamp()} ---\n`);
    const update = path.join(ROOT, 'setup', 'apply-update.mjs');
    if (fs.existsSync(update)) await runOnce(['--no-warnings', update], log);
    let tail = ''; const tee = { write: (d) => { log.write(d); tail = (tail + String(d)).slice(-4000); } };
    const code = await runOnce(['--no-warnings', desk], tee, { APD_BACKGROUND: '1' });   // hidden: the desk keeps the pairing code out of this log
    if (code !== 75) { log.write(`--- AP Desk stopped (code ${code}), ${stamp()} ---\n`); mark('stopped', whyStopped(code, tail)); return code; }   // 75: the desk asked to be started again
  }
}

// cmd.exe runs the .bat file by a short path from the AP Desk folder (its working folder): the folder's own name is
// never in the command line, where cmd would read its signs (and, percent, caret, brackets) as part of the command.
const batLine = (rel, args) => ['/d', '/c', `call ${rel} ${args}`];
const SELF = fileURLToPath(import.meta.url);
const CHECK = path.join(ROOT, 'setup', 'check.mjs');
const has = (t) => onPath(t);
const say = (text) => { if (process.platform === 'linux' && has('notify-send')) spawnSync('notify-send', ['-a', 'AP Desk', 'AP Desk', text], { stdio: 'ignore', timeout: 5000 }); };
export const realShell = {
  check: (what, env) => { const r = spawnSync(process.execPath, [CHECK, what], { cwd: ROOT, env, encoding: 'utf8', windowsHide: true }); return { code: r.status ?? 1, stdout: r.stdout || '' }; },
  mark: (state, why) => markStart(state, why),
  claim: () => claimStart(DATA),
  release: () => releaseStart(DATA),
  tray: (env) => startTray({ env }),
  // Windows: the desk's own window (open.bat). Linux and macOS: the default browser, once the desk answers, with the
  // desk's one-time link when it has one (check.mjs link), so the browser the owner clicked open is the one paired.
  open: (what, env) => {
    if (process.platform === 'win32') { spawnSync('cmd.exe', batLine('setup\\open.bat', what), { cwd: ROOT, env, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }); return; }
    if (what !== 'desk') { say('AP Desk is starting. It opens in your browser in a moment.'); return; }
    const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
    const link = String(realShell.check('link', env).stdout || '').trim();
    const url = link.startsWith(`http://127.0.0.1:${env.APD_PORT}/`) ? link : `http://127.0.0.1:${env.APD_PORT}/`;
    spawn(opener, [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  },
  runner: (env) => { spawn(process.execPath, [SELF, 'run'], { cwd: ROOT, env, detached: true, stdio: 'ignore', windowsHide: true }).unref(); },
  // Windows: setup\start.bat in its own window that says what it does, and why it stopped. Linux and macOS have no window
  // to give from a launcher, so a desktop notice says where to look.
  visible: (args) => {
    if (process.platform === 'win32') { spawn('cmd.exe', batLine('setup\\start.bat', args), { cwd: ROOT, detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref(); return; }
    say('AP Desk could not start from here. Run start.sh in its folder: its window says why.');
  },
};

// One start at a time: a second click while the first start is under way does not start a second desk. The claim is
// a file in data that names when it was made; one older than two minutes is from a start that died, and is taken over,
// and so is one dated later than now (the clock was set back since), so it can never block starts for good.
export const CLAIM_MAX = 120000;
export function claimStart(data = DATA, { now = Date.now() } = {}) {
  const f = path.join(data, 'start.claim');
  try { fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(f, String(now), { flag: 'wx' }); return true; }
  catch (e) {
    if (e.code !== 'EEXIST') return true;                                     // no data folder to hold a claim in: start
    let at = 0; try { at = Number(fs.readFileSync(f, 'utf8')) || 0; } catch {}
    if (at <= now && now - at < CLAIM_MAX) return false;                       // one dated in the future (a clock set back) is stale too
    try { fs.writeFileSync(f, String(now)); } catch {}
    return true;
  }
}
export function releaseStart(data = DATA) { try { fs.rmSync(path.join(data, 'start.claim'), { force: true }); } catch {} }

// The start the shortcuts and launchers use, with no console window: the same steps setup\start.bat takes in
// background mode. When Node.js or the packages are not in place, or no port is free, setup\start.bat runs in a window of its own
// instead. A desk that already runs is just opened; a start already under way is waited for, then opened. The tray
// icon shows while the desk runs (one only: the icon itself refuses a second).
export async function launch({ open = true, sh = realShell, env = { ...process.env } } = {}) {
  const fallback = () => { sh.visible(open ? 'background' : 'background nowindow'); return 0; };
  if (sh.check('all', env).code !== 0) return fallback();
  const port = String(sh.check('port', env).stdout || '').trim().split(/\s+/)[0];
  if (!/^\d+$/.test(port)) return fallback();
  env.APD_PORT = port;
  const answers = () => sh.check('wait', env).code === 0 || sh.check('wait', env).code === 0;
  if (sh.check('running', env).code === 0) { sh.tray?.(env); if (open) sh.open('desk', env); return 0; }
  if (sh.claim && !sh.claim()) {                                                          // another click is starting it
    if (!open) return 0;
    if (!answers()) return 1;
    sh.open('desk', env); return 0;
  }
  sh.mark?.('starting');
  if (open) sh.open('starting', env);
  sh.runner(env);
  sh.tray?.(env);
  if (!open) return 0;                                                        // the claim ends by itself after two minutes
  const up = answers(); sh.release?.();
  if (!up) { sh.mark?.('noanswer'); return 1; }                              // the start page says so, and what to do
  sh.open('desk', env);
  return 0;
}

const cmd = process.argv[2];
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (cmd === 'start') {
    // detached and hidden: no console window, and it keeps running when the window that started it closes
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), 'run'], { cwd: ROOT, env: process.env, detached: true, stdio: 'ignore', windowsHide: true });
    p.unref();
  } else if (cmd === 'open') {
    spawn(process.execPath, [SELF, 'launch', ...process.argv.slice(3)], { cwd: ROOT, env: process.env, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else if (cmd === 'launch') process.exit(await launch({ open: process.argv[3] !== 'nowindow' }));
  else if (cmd === 'run') process.exit(await runDesk());
  else if (cmd === 'mark') markStart(process.argv[3] === 'stopped' ? 'stopped' : 'starting', process.argv[3] === 'stopped' ? whyStopped(Number(process.argv[4])) : '');
  else { console.log('Use: node setup/background.mjs open'); process.exit(1); }
}
