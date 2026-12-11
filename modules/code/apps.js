// Coding apps on this PC: found by their file (never by running them), kept as one absolute path with its size and hash,
// started with the owner's saved words only. The task is data: on stdin, or one word after the saved words.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Names only. runArgs stays null until it is read from each app's own help on a real install.
export const KNOWN = Object.freeze([
  { id: 'aider', name: 'Aider', command: 'aider', runArgs: null },
  { id: 'opencode', name: 'OpenCode', command: 'opencode', runArgs: null },
  { id: 'gemini', name: 'Gemini CLI', command: 'gemini', runArgs: null },
  { id: 'qwen', name: 'Qwen Code', command: 'qwen', runArgs: null },
  { id: 'codex', name: 'Codex CLI', command: 'codex', runArgs: null },
  { id: 'goose', name: 'Goose', command: 'goose', runArgs: null },
]);
export const NOT_A_PROGRAM = 'A coding app is a program on this PC. Add online models in Models.';
export const SHIM_NO = 'This app takes the task on its command line. The desk does not pass it that way. Add its .exe instead.';
const no = (message) => Object.assign(new Error(message), { status: 400 });

const runnable = (f, platform) => {
  try { if (!fs.statSync(f).isFile()) return false; if (platform !== 'win32') fs.accessSync(f, fs.constants.X_OK); return true; } catch { return false; }
};
/** The first file named `name` in an absolute PATH folder ("." and relative entries are passed over). Nothing is run. */
export function findOnPath(name, { env = process.env, platform = process.platform } = {}) {
  const dirs = String(env.PATH ?? env.Path ?? '').split(platform === 'win32' ? ';' : ':');
  const exts = platform === 'win32' ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  for (const d of dirs) {
    if (!d || d === '.' || !path.isAbsolute(d)) continue;
    for (const e of exts) for (const f of new Set([name + e, name + e.toLowerCase()])) {
      const p = path.join(d, f);
      if (runnable(p, platform)) { try { return fs.realpathSync(p); } catch {} }
    }
  }
  return null;
}

/** An npm .cmd shim: the absolute path of the node script it calls with nothing but the task words after it, or null. */
export function readShim(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  if (!/%~?dp0%?\\node\.exe"/i.test(text)) return null;   // npm's node shims look for node.exe next to them first
  const m = text.match(/(?:"%_prog%"|"%~dp0\\node\.exe")\s+"%~?dp0%?\\([^"%]+)"\s+%\*/i);
  return m ? path.join(path.dirname(file), ...m[1].split('\\')) : null;
}

export function hashFile(file) {
  const h = crypto.createHash('sha256'); const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(1 << 20);
  try { let n; while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n)); } finally { fs.closeSync(fd); }
  return h.digest('hex');
}
const inside = (f, dir) => { const r = path.relative(dir, f); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

/** One program name or full path to the file the desk will start, refused when it is a web address, a relative path,
 *  or inside one of the `refuse` folders (the workspace, the desk's data folder). */
export function resolveProgram(input, { env = process.env, platform = process.platform, refuse = [] } = {}) {
  const raw = String(input ?? '').trim();
  if (!raw) throw no('Type a program name or its full path.');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) throw no(NOT_A_PROGRAM);
  let file;
  if (path.isAbsolute(raw)) { if (!runnable(raw, platform) && !/\.(cmd|bat)$/i.test(raw)) throw no('That file is not a program on this PC.'); try { file = fs.realpathSync(raw); } catch { throw no('That file is not a program on this PC.'); } }
  else if (/[\\/]/.test(raw)) throw no('Give the full path, or only the program name.');
  else { file = findOnPath(raw, { env, platform }); if (!file) throw no(`${raw} was not found on this PC.`); }
  let script = null;
  if (/\.(cmd|bat)$/i.test(file)) {
    script = readShim(file);
    try { script = script && fs.realpathSync(script); } catch { script = null; }
    if (!script || !fs.statSync(script).isFile()) throw no(SHIM_NO);
  }
  const real = refuse.filter(Boolean).map((d) => { try { return fs.realpathSync(d); } catch { return path.resolve(d); } });
  if ([file, script].filter(Boolean).some((f) => real.some((d) => inside(f, d)))) throw no('That file is inside the desk’s own folders (the workspace or its data). Add a program installed on this PC.');
  const runs = script || file;
  return { path: file, script, size: fs.statSync(runs).size, sha256: hashFile(runs) };
}

export { splitWords } from './ui-words.js';

/** The program, its words and its input for one run: the saved words, then the task as data. */
export function taskArgv(entry, task) {
  const pre = entry.script ? [entry.script] : [];
  const cmd = entry.script ? process.execPath : entry.path;
  const words = [...pre, ...(entry.args || [])];
  if (entry.taskMode === 'last') return { cmd, args: [...words, task.startsWith('-') ? ' ' + task : task], input: null };
  return { cmd, args: words, input: task };
}

const KEEP = new Set(['PATH', 'Path', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'USER', 'LANG', 'SystemRoot', 'TEMP', 'PATHEXT',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'all_proxy']);
/** What a coding app may see of the desk's environment: no APD_* and no keys. Its own sign-in lives in its own files under HOME. */
export function appEnv(src = process.env, { platform = process.platform } = {}) {
  const env = {};
  for (const [k, v] of Object.entries(src)) if (v != null && (KEEP.has(k) || k.startsWith('XDG_'))) env[k] = v;
  // only absolute PATH folders: an empty, "." or relative entry would find a helper (git, node) planted in the run folder
  const win = platform === 'win32'; const p = win ? path.win32 : path.posix;
  const dirs = String(src.PATH ?? src.Path ?? '').split(p.delimiter).filter((d) => d && d !== '.' && p.isAbsolute(d)).join(p.delimiter);
  delete env.PATH; delete env.Path;
  env[win && 'Path' in src ? 'Path' : 'PATH'] = dirs;
  if (win) env.NoDefaultCurrentDirectoryInExePath = '1';   // cmd.exe and the system lookup skip the current folder
  env.NO_COLOR = '1';
  return env;
}

/** Size and time of every file in the folder (links and .git are not followed), to count what a run changed. */
export function snapshot(dir, max = 20000) {
  const out = new Map(); const todo = [dir];
  while (todo.length && out.size < max) {
    const d = todo.pop(); let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of list) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== '.git') todo.push(p); }
      else if (e.isFile()) { try { const s = fs.statSync(p); out.set(p, s.size + ':' + s.mtimeMs); } catch {} }
    }
  }
  return out;
}
export function changedCount(before, after) {
  let n = 0;
  for (const [p, v] of after) if (before.get(p) !== v) n++;
  for (const p of before.keys()) if (!after.has(p)) n++;
  return n;
}

/** The known app this path is, only when the known lookup finds this very file. */
export function knownFor(file, opts) {
  return KNOWN.find((k) => findOnPath(k.command, opts) === file) || null;
}
