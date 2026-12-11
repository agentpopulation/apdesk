// Is the owner at this PC, and is the PC busy? Bench reads the system's own last-input time where the system can say it, and
// the processor load. Nothing is simulated and nothing pretends to be a person: these are reads only. Where the system cannot
// say when a key or the mouse was last used, Bench goes by the desk's own window, as before.

/** Bench takes the PC only while the processor was mostly free: under this average load (percent) over the last minute. */
export const LOAD_LIMIT = 30;
export const LOAD_WINDOW_MS = 60000;
/** A system reading that is newer than the last time the owner was seen by more than this counts as the owner being back. */
export const SEEN_SLACK_MS = 5000;

// ---------------- reading the system's idle time, one platform at a time (pure parsers, so the tests need no such PC)
const num = (s) => { const n = Number(String(s ?? '').trim()); return Number.isFinite(n) && n >= 0 ? n : null; };
/** xprintidle prints the milliseconds since the last key or mouse. */
export const parseXprintidle = (out) => num(String(out || '').trim().split(/\s+/)[0]);
/** GNOME's idle monitor answers "(uint64 12345,)" in milliseconds. */
export const parseMutter = (out) => { const m = /uint64\s+(\d+)/.exec(String(out || '')); return m ? num(m[1]) : null; };
/** loginctl: IdleHint=yes with IdleSinceHint (microseconds since 1970) when the session is idle; IdleHint=no with a time
 *  while in use. IdleHint=no with no time (0 or missing) is what logind answers when nothing sets the hint: unknown. */
export function parseLoginctl(out, nowMs = Date.now()) {
  const kv = Object.fromEntries(String(out || '').split(/\r?\n/).map((l) => l.split('=')).filter((p) => p.length >= 2).map(([k, ...v]) => [k.trim(), v.join('=').trim()]));
  if (kv.IdleHint === 'no') return num(kv.IdleSinceHint) ? 0 : null;
  if (kv.IdleHint !== 'yes') return null;
  const since = num(kv.IdleSinceHint); if (!since) return null;
  return Math.max(0, nowMs - Math.floor(since / 1000));
}
/** macOS: ioreg lists "HIDIdleTime" = nanoseconds since the last key or mouse. */
export const parseIoreg = (out) => { const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(String(out || '')); return m ? Math.floor(Number(m[1]) / 1e6) : null; };

/** The one-shot reads to try on this platform, in order. how: the words the Bench page shows. */
export function idleProbes(platform, env = {}) {
  if (platform === 'darwin') return [{ how: 'the idle time macOS reports', cmd: 'ioreg', args: ['-c', 'IOHIDSystem', '-d', '4'], parse: parseIoreg }];
  if (platform !== 'linux') return [];
  const out = [];
  if (env.DISPLAY) out.push({ how: 'xprintidle', cmd: 'xprintidle', args: [], parse: parseXprintidle });
  if (env.DBUS_SESSION_BUS_ADDRESS) out.push({ how: "GNOME's idle monitor", cmd: 'gdbus', args: ['call', '--session', '--dest', 'org.gnome.Mutter.IdleMonitor', '--object-path', '/org/gnome/Mutter/IdleMonitor/Core', '--method', 'org.gnome.Mutter.IdleMonitor.GetIdletime'], parse: parseMutter });
  // the hint is used only once this desktop has been seen to set it (IdleHint=yes at least once): many desktops never do
  out.push({ how: "the session's idle hint", cmd: 'loginctl', args: ['show-session', env.XDG_SESSION_ID || 'auto', '-p', 'IdleHint', '-p', 'IdleSinceHint'], parse: parseLoginctl, confirm: (o) => /^IdleHint=yes\s*$/m.test(String(o || '')) });
  return out;
}
/** Windows: one small helper with no window prints the milliseconds since the last key or mouse (the system's own
 *  GetLastInputInfo) every five seconds, and ends by itself when the desk's process is gone. Nothing is installed. */
export function windowsHelper(pid) {
  const p = Math.max(1, Math.floor(Number(pid) || 0));
  const cs = '[DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LII p); struct LII { public uint cbSize; public uint dwTime; } public static uint IdleMs() { LII i = new LII(); i.cbSize = 8; if (!GetLastInputInfo(ref i)) return 0xFFFFFFFF; return unchecked((uint)System.Environment.TickCount - i.dwTime); }';
  return { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command',
    `$s='${cs}'; Add-Type -MemberDefinition $s -Name Idle -Namespace Apd; while (Get-Process -Id ${p} -ErrorAction SilentlyContinue) { [Console]::Out.WriteLine([Apd.Idle]::IdleMs()); [Console]::Out.Flush(); Start-Sleep -Seconds 5 }`] };
}
export const WINDOWS_HOW = "the system's last input time";

/**
 * read() -> { source: 'system', idleMs, how } where this PC says when it was last used, else { source: 'window', why }.
 * execFile and spawn are injectable (tests use stand-ins). stop() ends the Windows helper.
 */
export function presenceReader({ platform = process.platform, env = process.env, pid = process.pid, execFile, spawn, log = () => {} } = {}) {
  let probe = null; let failedAt = 0; let cache = null; let why = '';
  const confirmed = new Set(); let unsetHint = null;   // a probe that answers but whose hint this desktop has not set yet
  // Windows: the helper's last line and when it came
  let child = null; let line = null; let helperError = '';
  const RETRY_MS = 10 * 60000;
  function startHelper() {
    if (child || (helperError && Date.now() - failedAt < RETRY_MS)) return;
    failedAt = Date.now();
    const c = windowsHelper(pid);
    try {
      const ch = spawn(c.cmd, c.args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      child = ch; helperError = '';
      let buf = '';
      ch.stdout?.on?.('data', (d) => { buf += String(d); const parts = buf.split(/\r?\n/); buf = parts.pop(); for (const p of parts) { const n = num(p); if (n != null && n < 0xFFFFFFFF) line = { idleMs: n, at: Date.now() }; } });
      ch.on?.('error', (e) => { if (child === ch) child = null; helperError = e?.code === 'ENOENT' ? 'PowerShell was not found on this PC' : String(e?.message || e); log('idle helper', helperError); });
      ch.on?.('exit', (code) => { if (child === ch) { child = null; line = null; if (code) { helperError = `the helper stopped at once (exit code ${code})`; log('idle helper', helperError); } } });
    } catch (e) { helperError = String(e?.message || e); }
  }
  const runOut = (p) => new Promise((resolve) => {
    try { execFile(p.cmd, p.args, { timeout: 3000, windowsHide: true }, (err, stdout) => resolve(err ? null : String(stdout ?? ''))); }
    catch { resolve(null); }
  });
  /** The idle milliseconds one probe gives, or null; a probe that must first be seen set (confirm) gives null until then. */
  const run = async (p) => {
    const out = await runOut(p); if (out == null) return null;
    if (p.confirm && !confirmed.has(p.cmd)) { if (!p.confirm(out)) { unsetHint = p; return null; } confirmed.add(p.cmd); }
    if (unsetHint === p) unsetHint = null;
    return p.parse(out, Date.now());
  };
  async function read() {
    if (platform === 'win32') {
      startHelper();
      if (line && Date.now() - line.at < 30000) return { source: 'system', idleMs: line.idleMs + (Date.now() - line.at), how: WINDOWS_HOW };
      return { source: 'window', why: helperError || 'the system has not said yet when this PC was last used' };
    }
    if (cache && Date.now() - cache.at < 5000) return cache.r;
    const list = idleProbes(platform, env);
    if (!list.length) { why = 'this system has no way the desk knows to say when it was last used'; return { source: 'window', why }; }
    let r = null;
    if (probe) { const v = await run(probe); if (v != null) r = { source: 'system', idleMs: v, how: probe.how }; else { probe = null; failedAt = Date.now(); } }
    if (!r && !probe && (!failedAt || Date.now() - failedAt >= RETRY_MS || !why)) {
      unsetHint = null;
      for (const p of list) { const v = await run(p); if (v != null) { probe = p; r = { source: 'system', idleMs: v, how: p.how }; break; } }
      if (!r) { failedAt = Date.now(); why = unsetHint ? `${unsetHint.how} is not set by this desktop` : list.length === 1 ? `${list[0].how} did not answer here` : `none of ${list.map((p) => p.how).join(', ')} answered here`; }
    } else if (!r && !probe && unsetHint) {
      // the hint is not set yet: asked again at every read, so the first time this desktop sets it is not missed
      const p = unsetHint; const v = await run(p); if (v != null) { probe = p; r = { source: 'system', idleMs: v, how: p.how }; }
    }
    r ||= { source: 'window', why: why || 'this PC did not say when it was last used', ...(unsetHint ? { hintUnset: true } : {}) };
    if (r.source === 'system' || !unsetHint) cache = { at: Date.now(), r };
    return r;
  }
  const stop = () => { const c = child; child = null; line = null; if (c) { try { c.kill(); } catch {} } };
  return { read, stop };
}

/** The line the Bench page shows: which of the two Bench goes by. */
export function presenceLine(p) {
  return p?.source === 'system'
    ? `Away means no key or mouse on this PC. The desk reads it from ${p.how}.`
    : p?.hintUnset ? "Away means no click or key in this window. This desktop does not set the session's idle hint, so the rest of the PC is not seen."
    : 'Away means no click or key in this window. This PC does not tell the desk when it was last used, so the rest of the PC is not seen.';
}

// ---------------- is the PC busy?
/** The average load (percent) of the samples in the last minute that Bench's own work did not overlap, or null. */
export function loadAverage(samples, now = Date.now(), windowMs = LOAD_WINDOW_MS) {
  const xs = (samples || []).filter((s) => !s.ours && now - s.at <= windowMs && Number.isFinite(s.load));
  return xs.length ? xs.reduce((a, s) => a + s.load, 0) / xs.length : null;
}
const KIND_OF_JOB = [[/^tasks\./, 'a task'], [/^playbooks\./, 'a playbook'], [/^flows\.schedule/, 'a schedule'], [/^flows\./, 'a chain of agents'], [/^research\./, 'research'], [/^code\./, 'code']];
const jobWord = (kind) => (KIND_OF_JOB.find(([re]) => re.test(String(kind || ''))) || [null, 'work'])[1];
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
/**
 * Busy or not, and what was seen, in plain words. jobs: the owner's running jobs ({ kind, title }); replies: chat replies
 * being written; downloads: running or queued downloads; load: the average load, null when not read; loadKnown: false when
 * the processor could not be read at all on this PC.
 */
export function busyVerdict({ jobs = [], replies = 0, downloads = 0, load = null, loadKnown = true, limit = LOAD_LIMIT, name = 'While away' } = {}) {
  const saw = [];
  for (const j of jobs.slice(0, 3)) saw.push(`${jobWord(j.kind)[0].toUpperCase() + jobWord(j.kind).slice(1)} is running for you: "${clip(j.title, 80)}".`);
  if (jobs.length > 3) saw.push(`${jobs.length - 3} more ${jobs.length - 3 === 1 ? 'piece' : 'pieces'} of work are running for you.`);
  if (replies) saw.push(replies === 1 ? 'A chat reply is being written.' : `${replies} chat replies are being written.`);
  if (downloads) saw.push(downloads === 1 ? 'A download is running.' : `${downloads} downloads are running.`);
  const hot = load != null && load >= limit;
  if (hot) saw.push(`The processor was ${Math.round(load)}% busy on average over the last minute; the desk waits until it is under ${limit}%.`);
  if (saw.length) return { busy: true, saw, line: 'Waiting: this PC is busy.' };
  if (loadKnown && load == null) return { busy: true, saw: ['The processor has not been read for a full minute yet.'], line: 'Waiting: checking how busy this PC is.' };
  return { busy: false, saw: loadKnown ? [`The processor was ${Math.round(load)}% busy on average over the last minute.`] : [`The processor load could not be read on this PC, so ${name} goes by the desk's own work only.`], line: '' };
}
