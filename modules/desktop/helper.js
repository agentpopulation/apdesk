// Desktop helper: one long-lived system script per session (os/win.ps1 on Windows, os/mac.js on macOS).
// Protocol: one JSON line in, { id, verb, args: base64(UTF-8 JSON) }; one JSON line out, { id, ok, code?, state, ... }
// or { id, b64: base64(UTF-8 JSON of that reply) }. Values only ever travel as data: model text never becomes script source.
// The helper exits on stdin EOF and when APD_HELPER_MS (its time left) runs out; this side also ends it at the deadline.
// Errors come back as codes only and stderr is dropped. stop() sends "release" (let go of held keys), kills the tree,
// then proves it ended.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { killTree } from '../connect/proc.js';
import { proveEnded } from '../code/sandbox.js';

export const VERBS = Object.freeze(['windows', 'tree', 'act', 'key', 'state', 'release', 'front']);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MS = 15 * 60_000;      // the session's default time limit
const CALL_MS = 30_000;              // one call that takes longer leaves the helper in an unknown state: it is ended
const RELEASE_MS = 1000;             // how long stop() waits for "release" before the kill
const MAX_LINE = 8 * 1024 * 1024;
const CODE = /^[a-z][a-z0-9_-]{0,31}$/;

let testProgram = null;
/** A stand-in for the system script ({ cmd, args }, or null to undo). It takes effect only inside Node's own test runner. */
export function useTestProgram(program) {
  testProgram = program && process.env.NODE_TEST_CONTEXT ? { cmd: String(program.cmd), args: (program.args || []).map(String) } : null;
}

/** The fixed command that starts the helper on a system, or null where there is none. Programs by full path, so a
 *  powershell.exe in the desk's own folder or earlier on PATH is never the one started. */
export function commandFor(platform, dir = HERE) {
  if (platform === 'win32') {
    const file = path.win32.join(dir, 'os', 'win.ps1').replace(/'/g, "''");
    const ps = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return { cmd: ps, args: ['-NoProfile', '-NonInteractive', '-Command', `& ([scriptblock]::Create([IO.File]::ReadAllText('${file}')))`] };
  }
  if (platform === 'darwin') return { cmd: '/usr/bin/osascript', args: ['-l', 'JavaScript', path.posix.join(dir, 'os', 'mac.js')] };
  return null;
}

/** One request line: every value base64 inside JSON. */
export function encodeLine(id, verb, args) {
  return JSON.stringify({ id, verb, args: Buffer.from(JSON.stringify(args ?? {}), 'utf8').toString('base64') }) + '\n';
}

const withoutValues = (v) => Array.isArray(v) ? v.map(withoutValues)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'value').map(([k, x]) => [k, withoutValues(x)])) : v;

/** The reply as callers see it: ok, a code when not ok, state, and the verb's own field. Nothing else passes. */
function clean(verb, msg) {
  const ok = msg.ok === true;
  const out = { ok };
  if (!ok) out.code = typeof msg.code === 'string' && CODE.test(msg.code) ? msg.code : 'failed';
  let state = msg.state && typeof msg.state === 'object' ? msg.state : null;
  if (state && (verb === 'act' || verb === 'key')) state = withoutValues(state);   // typed text is never echoed back
  out.state = state;
  if (ok && verb === 'windows') out.windows = Array.isArray(msg.windows) ? msg.windows : [];
  if (ok && verb === 'tree') out.tree = msg.tree ?? null;
  return out;
}

/**
 * startHelper({ platform, deadlineMs, signal }) -> { call(verb, args) -> Promise<{ ok, code?, state, ... }>, stop() -> Promise<'proven'|'unknown'>, pid }
 * deadlineMs: the session's time left in ms, or an end time (ms since 1970). Calls run one at a time, in order.
 * Codes from this side: verb, args, stopped, timeup, timeout, ended, nohelper, unsupported, toolong.
 */
export function startHelper({ platform = process.platform, deadlineMs, signal } = {}) {
  const d = Number(deadlineMs) || DEFAULT_MS;
  const ms = Math.max(1, d > 1e12 ? d - Date.now() : d);
  const fail = (code) => ({ ok: false, code, state: null });
  let child = null, exited = false, closed = null, current = null, nextId = 0, stopP = null, buf = '';
  let chain = Promise.resolve(), timer = null;

  const halt = (code) => {
    if (!closed) closed = code;
    const c = current; current = null; c?.resolve(fail(closed));
    return (stopP ??= shutdown());
  };
  const onAbort = () => { halt('stopped'); };

  async function shutdown() {
    clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort);
    if (!child?.pid) return 'proven';
    if (!exited) {
      await new Promise((resolve) => {
        const done = () => { clearTimeout(t); child.off('exit', done); resolve(); };
        const t = setTimeout(done, RELEASE_MS);
        child.once('exit', done);
        current = { id: ++nextId, verb: 'release', resolve: done };
        try { child.stdin.write(encodeLine(current.id, 'release', {})); } catch { done(); }
      });
      current = null;
    }
    try { child.stdin.end(); } catch {}
    killTree(child.pid);
    return proveEnded({ pid: child.pid });
  }

  const onLine = (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return; }
    if (!msg || typeof msg !== 'object' || !current) return;
    if (msg.id != null && msg.id !== current.id) return;
    if (typeof msg.b64 === 'string') { try { msg = JSON.parse(Buffer.from(msg.b64, 'base64').toString('utf8')); } catch { msg = {}; } }
    const c = current; current = null;
    c.resolve(clean(c.verb, msg || {}));
  };

  const prog = testProgram || commandFor(platform);
  if (signal?.aborted) closed = 'stopped';
  else if (!prog) closed = 'unsupported';
  else {
    try {
      child = spawn(prog.cmd, prog.args, { windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, APD_HELPER_MS: String(ms) } });
    } catch { closed = 'nohelper'; }
    if (child) {
      child.stdin.on('error', () => {});
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        buf += chunk;
        let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); onLine(line); }
        if (buf.length > MAX_LINE) { buf = ''; halt('toolong'); }
      });
      child.on('error', () => { if (!child.pid) exited = true; halt(child.pid ? 'ended' : 'nohelper'); });
      child.on('exit', () => { exited = true; halt('ended'); });
      timer = setTimeout(() => halt('timeup'), ms);
      signal?.addEventListener?.('abort', onAbort, { once: true });
    }
  }

  function call(verb, args = {}) {
    if (!VERBS.includes(verb)) return Promise.resolve(fail('verb'));
    try { encodeLine(0, verb, args); } catch { return Promise.resolve(fail('args')); }
    const run = () => new Promise((resolve) => {
      if (closed) return resolve(fail(closed));
      const id = ++nextId;
      const t = setTimeout(() => halt('timeout'), CALL_MS);
      current = { id, verb, resolve: (r) => { clearTimeout(t); resolve(r); } };
      try { child.stdin.write(encodeLine(id, verb, args)); } catch { halt('ended'); }
    });
    const p = chain.then(run); chain = p.catch(() => {}); return p;
  }

  return { call, stop: () => halt('stopped'), get pid() { return child?.pid ?? null; } };
}
