// AP Desk installer for one Linux or macOS user, in the folder AP Desk was unpacked into. setup/install.sh runs it,
// and start.sh runs it on a first start (--from-start). It needs no administrator rights: it writes only into this
// folder and this user's own applications menu and Desktop.
//   node setup/install-unix.mjs               the packages, the launchers (Linux), then the closing panel and choices
//   node setup/install-unix.mjs --from-start  the same, without the choices: start.sh goes on to start the desk
//   node setup/install-unix.mjs uninstall     stops the desk and removes the launchers this folder made
// Linux: a launcher in the applications menu and on the Desktop (apdesk.desktop), with the desk's icon, whose
// right-button menu has Open AP Desk and Stop AP Desk. macOS: setup/start.command and setup/stop.command, by double-click.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { spawnSync } from 'node:child_process';
import { look, detect, deskFacts, intro, heading, stepLine, stopLine, endPanel, endMenu } from './visual.mjs';
import { quietRun, consoleAsk } from './install.mjs';
import { stopDesk, deskStatus, deskLink } from './check.mjs';
import { onPath } from './tray.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = 'apdesk.desktop';

// Where the launchers go: the applications menu ($XDG_DATA_HOME/applications) and the Desktop folder this user's
// desktop names (~/.config/user-dirs.dirs), else ~/Desktop.
export function launcherFiles(home = os.homedir(), env = process.env) {
  const data = env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : path.join(home, '.local', 'share');
  let desk = path.join(home, 'Desktop');
  try {
    const m = /^XDG_DESKTOP_DIR="([^"]+)"/m.exec(fs.readFileSync(path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'user-dirs.dirs'), 'utf8'));
    if (m) { const d = m[1].replace(/^\$HOME/, home); if (path.isAbsolute(d) && d !== home) desk = d; }
  } catch {}
  return { menu: path.join(data, 'applications', FILE), desktop: path.join(desk, FILE) };
}

// The launcher. Exec starts the desk, or just opens it when it runs (setup/background.mjs open). Its two actions are
// the right-button menu. X-APDesk-Root names the folder, so an uninstall removes only this folder's launchers.
export function desktopEntry(root, node = process.execPath) {
  if (/["`$\\%\n]/.test(root + node)) throw new Error('A launcher cannot hold this folder name. Move AP Desk to a folder whose name has none of " ` $ \\ %.');
  const run = (file, arg) => `Exec="${node}" "${root}/setup/${file}" ${arg}`;
  return [
    '[Desktop Entry]', 'Type=Application', 'Version=1.0', 'Name=AP Desk', 'Comment=Your desk of AI agents on this computer',
    `Icon=${root}/setup/assets/apdesk.png`, run('background.mjs', 'open'), `Path=${root}`, 'Terminal=false', 'StartupNotify=false', 'Categories=Office;',
    'Actions=open;stop;', `X-APDesk-Root=${root}`, '',
    '[Desktop Action open]', 'Name=Open AP Desk', run('background.mjs', 'open'), '',
    '[Desktop Action stop]', 'Name=Stop AP Desk', run('tray.mjs', 'stop'), '',
  ].join('\n');
}

const packagesOk = (root) => {
  const f = [path.join(root, 'package.json'), path.join(root, 'setup', 'package.json')].find(x => fs.existsSync(x));
  try { return Object.keys(JSON.parse(fs.readFileSync(f, 'utf8')).dependencies || {}).every(n => fs.existsSync(path.join(root, 'node_modules', n, 'package.json'))); } catch { return false; }
};
const realRun = (c) => c.quiet ? quietRun(c) : (() => { const r = spawnSync(c.cmd, c.args, { cwd: c.cwd, stdio: 'ignore' }); return { code: r.error ? -1 : r.status }; })();

// One install. Every outside effect goes through run (commands) and say (lines); has(tool) says whether a program is
// installed (looked up, never installed).
export async function installUnix({ root = ROOT, home = os.homedir(), env = process.env, platform = process.platform, run = realRun, say = console.log, has = (t) => onPath(t, env), node = process.execPath, st = look(detect({ env, platform })), banner = true } = {}) {
  const where = 'computer'; const facts = deskFacts(root, { port: Number(env.APD_PORT) || portFile(root) });
  if (banner) for (const l of intro(facts, st, { where })) say(l);
  for (const l of heading(st)) say(l);
  let at = 0;
  const mark = (pct, label) => { at = pct; say(stepLine(pct, label, st)); };
  const failed = (doing, msg) => { say(stopLine(at, doing, st)); say(''); say('  ' + msg); return { ok: false, message: msg }; };
  mark(15, `Node.js ${process.versions.node} is ready`);
  mark(30, `The program is here: ${root}${facts.modules.all ? ` (${facts.modules.all} modules)` : ''}`);
  // the packages, once
  if (!packagesOk(root)) {
    say('  Getting the packages AP Desk needs. This needs the internet once and takes a minute or two ...');
    const repo = fs.existsSync(path.join(root, 'package.json'));
    const log = path.join(root, 'data', 'install.log');
    const r = await run({ cmd: 'npm', args: [repo ? 'install' : 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], cwd: repo ? root : path.join(root, 'setup'), quiet: true, log });
    for (const e of (r.errors || []).slice(0, 8)) say('  ' + e);
    if (r.code !== 0) return failed('Getting the packages', `The packages could not be installed. Check your internet connection and run setup/install.sh again. What happened is in ${log}.`);
    if (!repo) { fs.rmSync(path.join(root, 'node_modules'), { recursive: true, force: true }); fs.renameSync(path.join(root, 'setup', 'node_modules'), path.join(root, 'node_modules')); }
  }
  mark(60, 'The packages are in place');
  // the launchers (Linux)
  let files = null;
  if (platform === 'linux') {
    let text;
    try { text = desktopEntry(root, node); } catch (e) { return failed('Making the launchers', e.message); }
    files = launcherFiles(home, env); const made = [];
    for (const f of [files.menu, files.desktop]) {
      if (f === files.desktop && !fs.existsSync(path.dirname(f))) continue;   // no Desktop folder: the menu launcher only
      try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text, { mode: 0o755 }); fs.chmodSync(f, 0o755); made.push(f); }
      catch { say(`  Could not write the launcher ${f}.`); }
    }
    // GNOME shows a Desktop launcher only once it is marked as trusted; other desktops need only the run permission
    if (made.includes(files.desktop) && has('gio')) await run({ cmd: 'gio', args: ['set', files.desktop, 'metadata::trusted', 'true'] });
    if (has('update-desktop-database')) await run({ cmd: 'update-desktop-database', args: [path.dirname(files.menu)] });
    if (!made.length) return failed('Making the launchers', 'No launcher could be written. AP Desk still starts with start.sh in its folder.');
    mark(85, `The launchers are made: applications menu${made.includes(files.desktop) ? ' and Desktop' : ''}`);
  }
  if (platform === 'darwin') say('  On a Mac there are no launchers: double-click start.command in the setup folder to start AP Desk, and stop.command there to stop it.');
  mark(100, `Done. AP Desk answers at ${facts.url}`);
  say('');
  for (const l of endPanel({ ...unixWords(platform, has), dir: root, where, st })) say(l);
  return { ok: true, root, files, platform, url: facts.url };
}

// How to open and stop it, for the closing panel.
export function unixWords(platform, has = (t) => onPath(t)) {
  if (platform === 'darwin') return {
    open: 'Double-click start.command in the setup folder of AP Desk. If it runs, it just opens.',
    stop: 'Double-click stop.command in the setup folder of AP Desk.',
    icon: 'the Terminal window of start.command says so.',
  };
  return {
    open: 'Double-click AP Desk on the Desktop, or pick AP Desk in your applications menu. If it runs, it just opens.',
    stop: 'Right-click the AP Desk launcher and pick Stop AP Desk, or run setup/stop.sh in the AP Desk folder.',
    icon: has('yad') ? 'its icon shows in the tray of your desktop. Click it to open AP Desk; right-click to stop it.' : 'there is no tray icon, because the program yad that shows one is not installed. The launcher opens and stops it.',
  };
}

// Removes the launchers this folder made (their X-APDesk-Root names this folder), after the desk has stopped. The
// AP Desk folder itself, with your data, stays; delete it yourself when you no longer want it.
export async function uninstallUnix({ root = ROOT, home = os.homedir(), env = process.env, say = console.log, stop = () => stopDesk() } = {}) {
  const r = await stop();
  if (r === 'still running') { say('  AP Desk did not stop, so nothing was removed. Restart the computer, then run setup/uninstall.sh again.'); return { ok: false }; }
  const files = launcherFiles(home, env); let removed = 0;
  for (const f of [files.menu, files.desktop]) {
    let text = ''; try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
    if (!text.split('\n').includes(`X-APDesk-Root=${root}`)) continue;     // another AP Desk folder's launcher, or not ours
    try { fs.rmSync(f, { force: true }); removed++; } catch { say(`  Could not remove ${f}. Remove it yourself.`); }
  }
  say(`  ${r === 'stopped' ? 'AP Desk has stopped.' : 'AP Desk was not running.'} ${removed} launcher${removed === 1 ? ' was' : 's were'} removed.`);
  say(`  The AP Desk folder ${root} is still there, with your data in ${path.join(root, 'data')}. Delete the folder yourself when you no longer want it.`);
  return { ok: true, removed };
}

const portFile = (root) => { try { return Number(fs.readFileSync(path.join(root, 'data', 'port.txt'), 'utf8').trim()) || 3445; } catch { return 3445; } };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  if (arg === 'uninstall') process.exit((await uninstallUnix()).ok ? 0 : 1);
  const st = look(detect());
  const r = await installUnix({ st });
  if (!r.ok) process.exit(1);
  const url = r.url;
  if (arg !== '--from-start' && process.stdin.isTTY) {
    const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
    await endMenu({ ask: consoleAsk, say: console.log, st, url,
      launch: () => spawnSync(process.execPath, [path.join(ROOT, 'setup', 'background.mjs'), 'open'], { cwd: ROOT, stdio: 'ignore' }),
      running: async () => (await deskStatus()).running,
      openUi: async () => !spawnSync(opener, [await deskLink()], { stdio: 'ignore', timeout: 15000 }).error });   // the one-time link the first time: this browser is paired
  }
  process.exit(0);
}
