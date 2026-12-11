// Desktop control: the one session per PC (every person at the desk shares one desktop, and every space runs in this one
// process, so the lock is this file's own variable), its window binding, its time limit and its stops. No ctx here.
import crypto from 'node:crypto';

export const KINDS = ['desktop.session', 'desktop.hold'];
export const LIMIT_MS = 15 * 60000;         // the session's time limit unless the caller names one
export const ASK_MS = 5 * 60000;            // the session card ends after this
export const TICK_MS = 5000;                // the sleep check: a tick that comes this much late means the PC slept
export const SLEEP_GAP_MS = 30000;
export const NO_MODEL_LINE = 'No model on this PC can read programs.';
export const INCOGNITO_LINE = 'Not in Incognito';
export const MAC_LINE = 'On a Mac, Terminal also gets this control permission.';
const ENDED = { done: 'Done', stop: 'Stopped', panic: 'Stopped by Panic', time: 'Time limit reached', sleep: 'The PC slept', locked: 'The screen locked',
  closed: 'The window closed', moved: 'The window changed', unreadable: 'The window cannot be read', no: 'You said no', offline: 'Offline',
  nomodel: NO_MODEL_LINE.replace(/\.$/, ''), refused: 'Refused', steps: 'Step limit reached', restart: 'The desk restarted',
  human: 'A human check was on screen', key: 'A key stayed with you', clipboard: 'The clipboard stayed with you' };
/** How a session ended, in plain words, for the activity line. */
export const endWords = (reason) => ENDED[reason] || 'Stopped';
/** Reasons the person answers in the same session: a sign-in (then Continue), or the allowed window is not in front
 *  (he clicks in it, or presses Continue to bring it forward). Every other stop ends it. */
export const TURN = new Set(['password', 'front']);

/** The approval kinds the module needs from the door's ACTIONS (approval-door.js); the module does not load without both. */
export function missingKinds(actions) { const have = new Set(Array.isArray(actions) ? actions : []); return KINDS.filter((k) => !have.has(k)); }
export function assertKinds(actions) {
  const m = missingKinds(actions);
  if (m.length) throw Object.assign(new Error(`Desktop needs the approval kinds ${m.join(' and ')}.`), { code: 'no_kinds' });
}
/** Is this saved address this PC itself (loopback)? An address on his network, or one that cannot be read, is not. */
export function loopback(u) {
  let h; try { h = new URL(String(u)).hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, ''); } catch { return false; }
  // 0.0.0.0 and :: as an address to call reach this PC itself
  return h === '0.0.0.0' || h === '::' || h === 'localhost' || h.endsWith('.localhost') || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) || h === '::1' || /^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(h);
}
/** Where window text is read without the online yes: 'pc' (this PC itself) or 'network' (another machine on his network). */
export const NEAR_LINE = { pc: 'Window text read on this PC', network: 'Window text read on your network' };
export const NEAR_READS = { pc: 'this PC', network: 'your network' };
/** Offered on Windows and macOS only. */
export const offered = (platform = process.platform) => platform === 'win32' || platform === 'darwin';

/** The binding: handle + pid + exe path + process start time, never the title. Null when a part is missing. */
export function bindingOf(w) {
  if (!w || w.handle == null || w.pid == null || !w.exe || w.started == null) return null;
  return { handle: w.handle, pid: Number(w.pid), exe: String(w.exe), started: String(w.started) };
}
export function sameBinding(a, b) {
  const x = bindingOf(a), y = bindingOf(b);
  return !!x && !!y && String(x.handle) === String(y.handle) && x.pid === y.pid && x.exe === y.exe && x.started === y.started;
}
/** The program's file name from its path: "EXCEL.EXE", "Numbers". */
export const exeName = (exe) => String(exe || '').split(/[\\/]/).filter(Boolean).pop() || '';
/** The window the person named: its file name first ("excel" for EXCEL.EXE, "numbers" for Numbers.app), then part of
 *  the file name, then part of the title. Among equals the foreground one wins. */
export function matchWindow(windows, program) {
  const p = String(program || '').trim().toLowerCase().replace(/\.(exe|app)$/, '');
  if (!p || !Array.isArray(windows)) return null;
  const base = (w) => exeName(w.exe).toLowerCase().replace(/\.exe$/, '');
  const app = (w) => (String(w.exe || '').match(/([^\\/]+)\.app[\\/]/i)?.[1] || '').toLowerCase();
  for (const test of [(w) => base(w) === p || app(w) === p, (w) => base(w).includes(p) || app(w).includes(p), (w) => String(w.title || '').toLowerCase().includes(p)]) {
    const hit = windows.filter((w) => bindingOf(w) && test(w));
    if (hit.length) return hit.find((w) => w.foreground) || hit[0];
  }
  return null;
}
/** A helper reply that ends the session by itself: the screen locked, the window closed or cannot be read. */
export function replyStop(r) {
  if (r?.state?.locked) return 'locked';
  if (r?.code === 'closed' || r?.code === 'gone') return 'closed';
  if (r?.state?.unreadable || ['unreadable', 'constrained', 'noaccess'].includes(r?.code)) return 'unreadable';
  return null;
}

let current = null;
/** The session that holds the desktop now, in any space, or null. */
export function currentSession() { return current?.alive ? current : null; }
/** Take the desktop for this session; false when another one holds it. */
export function claim(s) { if (currentSession()) return false; current = s; return true; }

const STEP_RESULTS = new Set(['done', 'held', 'yes', 'no', 'stopped', 'failed', 'sent']);
const clip = (v, n) => String(v ?? '').slice(0, n);

export class Session {
  /** readStrict: () => true at the Strict level or in a strict job. readOffline: () => true while the desk is Offline. */
  constructor({ agentId = 'operator', agentName = '', chatId = null, goal = '', program = '', limitMs = LIMIT_MS, local = false, near = 'pc', service = null, space = null, readStrict = () => false, readOffline = () => false, onChange = () => {}, onEnd = () => {}, now = Date.now, tickMs = TICK_MS } = {}) {
    this.id = 'dsk_' + crypto.randomBytes(8).toString('hex');
    Object.assign(this, { agentId, agentName, chatId, goal: clip(goal, 500), limitMs, local: !!local, near: near === 'network' ? 'network' : 'pc', service, space, readStrict, readOffline, onChange, onEnd, now, tickMs });
    this.jobId = null; this.approvalId = null; this.binding = null; this.program = clip(program, 120); this.window = '';
    this.state = 'asking'; this.reason = null; this.alive = true; this.preview = null; this._online = null;
    this.steps = []; this.sent = 0; this.startedAt = null; this.endsAt = null; this.endedAt = null;
    this.ac = new AbortController(); this.signal = this.ac.signal;
    this.timers = [];
  }
  get strict() { try { return this.readStrict() === true; } catch { return true; } }   // unsure: every step asks
  /** The once-per-session yes to read this window with an online model: { provider, model, label } or null. Offline ends it. */
  get online() {
    if (this._online && this.readOffline()) { this._online = null; this.changed(); }
    return this._online;
  }
  allowOnline() { if (!this.alive || !this.service || this.readOffline()) return false; this._online = { ...this.service }; this.changed(); return true; }
  /** The window this session is bound to (from the helper's window list). */
  bind(w) { this.binding = bindingOf(w); this.window = clip(w?.title, 200); this.program = exeName(w?.exe) || this.program; }
  /** The owner allowed it: the time limit starts now; a tick that comes late means the PC slept. */
  start() {
    if (!this.alive) return;
    const t = this.now(); this.state = 'running'; this.startedAt = t; this.endsAt = t + this.limitMs;
    const time = setTimeout(() => this.end('time'), this.limitMs);
    let last = this.now();
    const tick = setInterval(() => { const n = this.now(); if (n - last > SLEEP_GAP_MS) this.end('sleep'); last = n; }, this.tickMs);
    this.timers.push(time, tick); this.changed();
  }
  /** Before each step: the session is alive in this process and its approval still reads approved (Panic makes it 'halted'). */
  gate(getApproval) {
    if (!this.alive) throw Object.assign(new Error('Stopped'), { code: 'stopped' });
    if (this.endsAt && this.now() >= this.endsAt) { this.end('time'); throw Object.assign(new Error('Stopped'), { code: 'time' }); }
    let st = null; try { st = getApproval(this.approvalId)?.status; } catch {}
    if (st !== 'approved') { this.end(st === 'halted' ? 'panic' : 'stop'); throw Object.assign(new Error('Stopped'), { code: 'not_granted' }); }
    if (!this.local && this.online == null && this.readOffline()) { this.end('offline'); throw Object.assign(new Error('Stopped'), { code: 'offline' }); }
  }
  /** One step as kept: time, verb, control name, character count, result, reason. Anything else (typed text) is dropped. */
  step(rec = {}) {
    const read = rec.result === 'sent';
    const s = { at: new Date(Number.isFinite(rec.at) ? rec.at : this.now()).toISOString(), verb: read ? 'look' : clip(rec.verb, 20), control: clip(rec.control, 120), chars: Math.max(0, Math.round(Number(rec.chars) || 0)), result: STEP_RESULTS.has(rec.result) ? rec.result : 'done' };
    if (rec.reason) s.reason = clip(rec.reason, 40);
    if (read) { s.sent = clip(rec.service || this._online?.label, 80); this.sent++; }
    this.steps.push(s); this.changed();
    return s;
  }
  set(state, reason = null) { if (!this.alive) return; this.state = state; this.reason = reason; this.changed(); }
  /** Ends for good; never resumes. Safe to call twice: the first reason stays. */
  end(reason = 'stop') {
    if (!this.alive) return false;
    this.alive = false; this.state = 'ended'; this.reason = reason; this.endedAt = this.now();
    for (const t of this.timers) { clearTimeout(t); clearInterval(t); }
    this._online = null; this.preview = null;
    if (current === this) current = null;
    this.ac.abort(reason);
    try { this.onEnd(this); } catch {}
    this.changed();
    return true;
  }
  changed() { try { this.onChange(this); } catch {} }
  /** What a page sees. mine: the person who started it (detail); anyone else gets the band only. */
  view(mine) {
    const iso = (t) => (t ? new Date(t).toISOString() : null);
    const band = { id: this.id, mine: !!mine, agentName: this.agentName, program: this.program, state: this.state };
    if (!mine) return band;
    return { ...band, agentId: this.agentId, window: this.window, goal: this.goal, reason: this.reason, startedAt: iso(this.startedAt), endsAt: iso(this.endsAt), endedAt: iso(this.endedAt),
      limitMinutes: Math.round(this.limitMs / 60000), strict: this.strict, sent: this.sent, near: this.local ? this.near : null,
      online: this.alive && !this.local && this.service ? { service: this.service.label, text: this._online ? null : this.preview, yes: !!this._online } : null };
  }
}
