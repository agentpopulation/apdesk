// Sandbox helpers for the Code module.
// Run limits, and the container flags (no network, read-only root, all powers dropped).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export const LIMITS = Object.freeze({ maxCodeBytes: 32_000, defaultTimeoutMs: 15_000, maxTimeoutMs: 60_000, minTimeoutMs: 250, maxOutputBytes: 200_000, memoryMb: 512 });
// Written in full, so Docker and Podman both find the same image without a search list.
export const IMAGES = Object.freeze({ javascript: 'docker.io/library/node:22-alpine', python: 'docker.io/library/python:3.13-alpine' });
export const ENGINES = Object.freeze(['docker', 'podman']);
export const FILES = Object.freeze({ javascript: 'main.js', python: 'main.py' });
export const SANDBOX_LABEL = Object.freeze({ process: 'process sandbox (limits, not isolation)', public: 'process sandbox, public internet only (a guard against accidents)', container: 'container (no network, read-only, own folder only)' });

export function normalizeLanguage(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'js' || raw === 'javascript' || raw === 'node') return 'javascript';
  if (raw === 'py' || raw === 'python' || raw === 'python3') return 'python';
  return null;
}
export function normalizeTimeout(value) {
  if (value == null || value === '') return LIMITS.defaultTimeoutMs;
  const ms = Math.floor(Number(value));
  if (!Number.isFinite(ms)) return LIMITS.defaultTimeoutMs;
  return Math.max(LIMITS.minTimeoutMs, Math.min(LIMITS.maxTimeoutMs, ms));
}

/** An environment with nothing inherited but what a program needs to start. No keys, no tokens, no proxy settings. */
export function cleanEnv(dir) {
  const keep = process.platform === 'win32' ? ['SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'PATHEXT', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'] : [];
  const env = {};
  for (const k of keep) if (process.env[k]) env[k] = process.env[k];
  env.PATH = process.env.PATH || process.env.Path || '';
  env.HOME = dir; env.USERPROFILE = dir; env.TEMP = dir; env.TMP = dir; env.TMPDIR = dir;
  env.PYTHONIOENCODING = 'utf-8'; env.PYTHONDONTWRITEBYTECODE = '1'; env.PYTHONNOUSERSITE = '1';
  env.NODE_OPTIONS = ''; env.LANG = 'C.UTF-8';
  return env;
}

let pyCache = null;
/** The Python on this PC, if any: python on Windows (or the py launcher), python3 elsewhere. */
export function findPython() {
  if (pyCache !== null) return pyCache;
  const tries = process.platform === 'win32' ? [['python', []], ['py', ['-3']], ['python3', []]] : [['python3', []], ['python', []]];
  for (const [cmd, pre] of tries) {
    try {
      const r = spawnSync(cmd, [...pre, '--version'], { encoding: 'utf8', timeout: 4000, windowsHide: true });
      const v = String(r.stdout || r.stderr || '').trim();
      if (r.status === 0 && /^Python 3\./.test(v)) return (pyCache = { cmd, pre, version: v.replace(/^Python\s+/, '') });
    } catch {}
  }
  return (pyCache = false);
}

/** Docker Desktop is the app on Windows and macOS; on Linux it is a service. */
export const dockerNotRunning = (platform = process.platform) => `Docker is installed but not running. Start ${platform === 'linux' ? 'the Docker service' : 'Docker Desktop'} to use the container sandbox.`;
export const podmanNotRunning = (platform = process.platform) => `Podman is installed but not running. ${platform === 'linux' ? 'Check that Podman works for your user' : 'Start it with "podman machine start"'} to use the container sandbox.`;
const ENGINE_CHECK = { docker: ['version', '--format', '{{.Server.Version}}'], podman: ['info', '--format', '{{.Version.Version}}'] };
let engineCache = { at: 0, value: null };
/** The container engine on this PC: Docker first, then Podman. Neither is ever installed by the desk. */
export function engineStatus({ force = false } = {}) {
  if (!force && engineCache.value && Date.now() - engineCache.at < 30_000) return engineCache.value;
  let value = null; const found = {};
  for (const engine of ENGINES) {
    try {
      const r = spawnSync(engine, ENGINE_CHECK[engine], { encoding: 'utf8', timeout: 6000, windowsHide: true });
      if (r.error?.code === 'ENOENT') { found[engine] = 'missing'; continue; }
      if (r.status === 0 && String(r.stdout).trim()) { value = { available: true, engine, version: String(r.stdout).trim() }; break; }
      found[engine] = 'stopped';
    } catch { found[engine] = 'stopped'; }
  }
  if (!value) value = { available: false, engine: null, reason: found.docker === 'stopped' ? dockerNotRunning() : found.podman === 'stopped' ? podmanNotRunning() : 'Docker or Podman is not installed on this PC.' };
  if (value.available) {
    value.images = {};
    for (const [lang, image] of Object.entries(IMAGES)) {
      const r = spawnSync(value.engine, ['image', 'inspect', '--format', '{{.Id}}', image], { encoding: 'utf8', timeout: 6000, windowsHide: true });
      value.images[lang] = r.status === 0;
    }
  }
  engineCache = { at: Date.now(), value };
  return value;
}
/** The older name, kept for callers that still use it. */
export const dockerStatus = engineStatus;

/**
 * Public internet only: the program's environment points its web requests at the desk's guard on this PC (the browser's
 * hop guard), which stops this PC, the home network and the desk itself. A program can ignore these settings, so this
 * guards against accidents; the container (no network) is the wall.
 */
export function proxyEnv(env, port) {
  const at = `http://127.0.0.1:${port}`;
  return { ...env, HTTP_PROXY: at, HTTPS_PROXY: at, http_proxy: at, https_proxy: at, ALL_PROXY: at, NO_PROXY: '', no_proxy: '', NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' };
}
/**
 * Whether a JavaScript program started here sends its fetch through the proxy settings (Node 22.21 and newer do): a tiny
 * child fetches a name that does not exist, and only a request that reaches a local listener counts. extraEnv: tests only.
 */
export function checkNodeProxy({ extraEnv = {}, timeoutMs = 8000 } = {}) {
  return new Promise((resolve) => {
    let hit = false, child = null, timer = null;
    const end = (v) => { clearTimeout(timer); try { child?.kill('SIGKILL'); } catch {} server.close(); resolve(v); };
    const server = http.createServer((q, r) => { hit = true; r.end('ok'); });
    server.on('connect', (q, sock) => { hit = true; sock.destroy(); });
    server.listen(0, '127.0.0.1', () => {
      const dir = os.tmpdir();
      try { child = spawn(process.execPath, ['-e', 'fetch("http://proxy-check.invalid/").then(r => r.text(), () => {})'], { cwd: dir, env: { ...proxyEnv(cleanEnv(dir), server.address().port), ...extraEnv }, stdio: 'ignore', windowsHide: true }); }
      catch { return end(false); }
      child.on('error', () => end(false)); child.on('close', () => end(hit));
      timer = setTimeout(() => end(hit), timeoutMs);
    });
  });
}
let nodeProxy = null;
/** checkNodeProxy, once per desk process. */
export const nodeUsesProxy = () => (nodeProxy ??= checkNodeProxy());

/** The program and words for one run. `dir` is the run's own folder; nothing else is mounted or allowed. */
export function commandFor({ language, sandbox, dir, name, engine = 'docker' }) {
  const file = FILES[language];
  if (sandbox === 'container') {
    const inner = language === 'javascript' ? ['node', file] : ['python', '-I', '-B', file];
    const args = ['run', '--rm', '--name', name, '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      '--memory', LIMITS.memoryMb + 'm', '--pids-limit', '128', '--cpus', '1', '--tmpfs', '/tmp:rw,size=64m', '-e', 'HOME=/work',
      '-v', `${dir}:/work`, '-w', '/work', IMAGES[language], ...inner];
    // the same flags for both engines: one an engine refuses fails the run, it is never left out
    if (!ENGINES.includes(engine)) return null;
    return { cmd: engine, args, shown: `${engine} run --network none --read-only ${IMAGES[language]} ${inner.join(' ')}` };
  }
  if (language === 'javascript') {
    // Node's permission model: the program may read and write only its own folder and may not start other programs.
    const args = ['--permission', `--allow-fs-read=${dir}`, `--allow-fs-write=${dir}`, file];
    return { cmd: process.execPath, args, shown: `node --permission ${file}` };
  }
  const py = findPython();
  if (!py) return null;
  return { cmd: py.cmd, args: [...py.pre, '-I', '-B', file], shown: `${py.cmd} -I ${file}` };
}

export function killTree(child) {
  if (!child || child.exitCode != null || child.killed && child.signalCode) return;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL');
  } catch { try { child.kill('SIGKILL'); } catch {} }
}
export function dockerKill(name, engine = 'docker') {
  try { spawnSync(ENGINES.includes(engine) ? engine : 'docker', ['kill', name], { timeout: 8000, windowsHide: true, stdio: 'ignore' }); } catch {}
}

/** When the process with this number started, as the system tells it (Linux /proc field 22, else ps or Windows), or null. */
export function procStart(pid) {
  pid = Number(pid); if (!pid) return null;
  try {
    if (process.platform === 'linux') { const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); return st.slice(st.lastIndexOf(')') + 2).split(' ')[19] || null; }
    const r = process.platform === 'win32'
      ? spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CreationDate.Ticks`], { encoding: 'utf8', timeout: 10000, windowsHide: true })
      : spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 });
    return r.status === 0 && String(r.stdout).trim() ? String(r.stdout).trim() : null;
  } catch { return null; }
}
/**
 * Whether anything of a run is still running: true (something is), false (proven gone) or null (could not be checked).
 * Linux and macOS: the run's process group (each run starts its own). Windows: a process whose parent was the run's
 * first process. A container: a container with the run's name. started: the first process's start time saved with its
 * number; a process with that number that started at another time is not the run (the number was used again), so it is gone.
 */
export function leftover({ pid, container = null, started = null, engine = 'docker' }) {
  if (container) {
    try { const r = spawnSync(ENGINES.includes(engine) ? engine : 'docker', ['ps', '-q', '--filter', `name=^${container}$`], { encoding: 'utf8', timeout: 8000, windowsHide: true }); if (r.status === 0) return !!String(r.stdout).trim(); } catch {}
    if (!pid) return null;
  }
  if (!pid) return false;                    // no process was ever started for it (the pid is saved the moment one starts)
  if (started) { const now = procStart(pid); if (now && now !== String(started)) return false; }
  if (process.platform === 'win32') {
    try {
      const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `@(Get-CimInstance Win32_Process -Filter "ParentProcessId=${Number(pid)} OR ProcessId=${Number(pid)}").Count`], { encoding: 'utf8', timeout: 10000, windowsHide: true });
      if (r.status === 0 && /^\d+$/.test(String(r.stdout).trim())) return Number(String(r.stdout).trim()) > 0;
    } catch {}
    return null;
  }
  let alive; try { process.kill(-pid, 0); alive = true; } catch (e) { alive = e.code === 'ESRCH' ? false : e.code === 'EPERM' ? true : null; }
  if (alive !== true || process.platform !== 'linux') return alive;
  // Linux: an ended process waits as a zombie until its parent collects it; only a member that still runs counts
  try {
    for (const d of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(d)) continue;
      let st; try { st = fs.readFileSync(`/proc/${d}/stat`, 'utf8'); } catch { continue; }
      const f = st.slice(st.lastIndexOf(')') + 2).split(' ');   // state, ppid, pgrp, ...
      if (Number(f[2]) === Number(pid) && f[0] !== 'Z' && f[0] !== 'X') return true;
    }
    return false;
  } catch { return true; }
}
/** End what is left of a run, then look again: 'proven' (nothing left) or 'unknown' (something may still run). */
export async function proveEnded({ pid, container = null, engine = 'docker', waitMs = 1500, check = leftover }) {
  let left = check({ pid, container, engine });
  if (left === false) return 'proven';
  if (left === true) {
    if (container) dockerKill(container, engine);
    if (pid) { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 8000 }); else process.kill(-pid, 'SIGKILL'); } catch {} }
    for (let t = 0; t < waitMs; t += 100) { await new Promise((r) => setTimeout(r, 100)); left = check({ pid, container, engine }); if (left === false) return 'proven'; }
  }
  return 'unknown';
}

/**
 * Run one program with a time limit and an output limit. Resolves when it ends or is killed.
 * `track(stop)` registers a stop function (Panic, switch-off) and returns an untrack function.
 */
export function runChild({ cmd, args, cwd, env, timeoutMs, maxOutputBytes = LIMITS.maxOutputBytes, signal, container = null, engine = 'docker', track = () => () => {}, input = null, onSpawn = null, prove = false }) {
  return new Promise((resolve) => {
    const started = Date.now();
    let out = Buffer.alloc(0), err = Buffer.alloc(0), size = 0, truncated = false, timedOut = false, stopped = false, done = false;
    let child;
    try { child = spawn(cmd, args, { cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] }); }
    catch (e) { return resolve({ exitCode: null, stdout: '', stderr: String(e.message), ms: 0, error: e.message }); }
    if (input != null) { child.stdin.on('error', () => {}); child.stdin.end(String(input)); }   // the task as data on its input
    if (child.pid) { try { onSpawn?.(child.pid); } catch {} }
    const stop = (why) => {
      if (done) return;
      if (why === 'timeout') timedOut = true; else if (why === 'output') truncated = true; else stopped = true;
      if (container) dockerKill(container, engine);
      killTree(child);
    };
    const untrack = track(() => stop('stopped'));
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    const onAbort = () => stop('stopped');
    if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true }); }
    const take = (which) => (chunk) => {
      size += chunk.length;
      if (size > maxOutputBytes) { const room = Math.max(0, chunk.length - (size - maxOutputBytes)); chunk = chunk.subarray(0, room); stop('output'); }
      if (which === 'out') out = Buffer.concat([out, chunk]); else err = Buffer.concat([err, chunk]);
    };
    child.stdout.on('data', take('out')); child.stderr.on('data', take('err'));
    const finish = async (exitCode, sig, error) => {
      if (done) return; done = true;
      clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort);
      // prove: the run's end is proven only when nothing it started is left: its process group is ended and looked at
      // again for up to 1.5 s. A process that left the group is not reached here; the run is then outcome unknown.
      const ended = prove && child.pid ? await proveEnded({ pid: child.pid, container, engine }) : null;
      untrack();
      resolve({ exitCode, signal: sig || null, stdout: out.toString('utf8'), stderr: err.toString('utf8'), ms: Date.now() - started, timedOut, truncated, stopped, error: error || null, pid: child.pid || null, ...(ended ? { ended } : {}) });
    };
    child.on('error', (e) => finish(null, null, e.code === 'ENOENT' ? `${cmd} is not installed on this PC.` : e.message));
    child.on('close', (code, sig) => finish(code, sig));
  });
}

/** Files the program left in its folder (names and sizes only). */
export function listFolder(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isFile()).map(d => ({ name: d.name, size: fs.statSync(path.join(dir, d.name)).size })); }
  catch { return []; }
}
