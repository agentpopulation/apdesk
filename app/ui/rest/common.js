// The rest screen's shared parts: the pace (a few pictures a second), the anti-burn drift, the time in the owner's own
// zone and style, and the status words. No document is touched at load, so Node tests can import this file.
export const REST_STILL_T = 35000;   // the moment of the loops shown as the still frame (and where every loop starts)

export const stillAsked = (win = globalThis) => { try { return !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

/** 8 pictures a second normally; 3 when the browser draws with the processor (no graphics card), or cannot say. */
export function restFps(doc = globalThis.document) {
  try {
    const gl = doc.createElement('canvas').getContext('webgl');
    if (!gl) return 3;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|basic render|microsoft basic|software/i.test(String(name)) ? 3 : 8;
  } catch { return 3; }
}

/** The CSS animations under root are held paused and moved on fps times a second, so the browser draws the screen only
 *  that often; onTick(t) runs on the same beat. With reduced motion asked for: onTick once at the still moment, no timer.
 *  Returns the stopper. */
export function restPace(root, fps, onTick, { win = globalThis } = {}) {
  if (stillAsked(win) || typeof root?.getAnimations !== 'function') { onTick?.(REST_STILL_T); return () => {}; }
  const doc = win.document;
  const now = () => (doc?.timeline ? doc.timeline.currentTime : performance.now());
  const t0 = now();
  const anims = () => root.getAnimations({ subtree: true }).filter((a) => typeof CSSAnimation === 'undefined' || a instanceof CSSAnimation);
  const step = () => {
    const t = now() - t0;
    for (const a of anims()) { if (a.playState !== 'paused') a.pause(); a.currentTime = t + REST_STILL_T; }
    onTick?.(t + REST_STILL_T);
  };
  step();
  const timer = setInterval(() => { if (!doc?.hidden) step(); }, Math.round(1000 / fps));
  return () => { clearInterval(timer); };
}

// The anti-burn drift: the group wanders about 12 px over 120 s in whole pixels, so it is moved (and a group with glass
// filters redrawn) only when the pixel changes, about once every 3 s.
const DRIFT = [[0, 0, 0], [0.25, 10, -8], [0.5, -6, -14], [0.75, -12, 4], [1, 0, 0]];
export function restDrift(el) {
  let last = '';
  return (t) => {
    const u = ((t / 1000) % 120) / 120;
    let i = 0; while (u > DRIFT[i + 1][0]) i++;
    const [a0, x0, y0] = DRIFT[i], [a1, x1, y1] = DRIFT[i + 1], k = (1 - Math.cos(Math.PI * (u - a0) / (a1 - a0))) / 2;
    const v = `translate(${Math.round(x0 + (x1 - x0) * k)}px,${Math.round(y0 + (y1 - y0) * k)}px)`;
    if (v !== last) { el.style.transform = v; last = v; }
  };
}

/** The time in the owner's zone and style (Settings), split into the digits and am/pm (none for a 24-hour style), the
 *  short date, and the city only when Settings carry one. A zone or style the browser refuses falls back to the PC's own. */
export function restTime(settings = {}, now = new Date()) {
  const fmt = (o) => { try { return new Intl.DateTimeFormat(settings.locale || undefined, { ...o, timeZone: settings.timeZone || undefined }); } catch { return new Intl.DateTimeFormat(undefined, o); } };
  const parts = fmt({ hour: 'numeric', minute: '2-digit' }).formatToParts(now);
  const main = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
  const period = (parts.find((p) => p.type === 'dayPeriod') || {}).value || '';
  const date = fmt({ weekday: 'short', day: 'numeric', month: 'short' }).format(now);
  return { main, period, date, city: String(settings.city || '').trim() };
}

/** The status words, from the numbers Home shows. A count of zero is left out; with nothing to count the list is empty. */
export const STATUS_KINDS = Object.freeze([
  { k: 'working', icon: 'tasks', tone: 'live', words: (n) => `${n} working` },
  { k: 'waiting', icon: 'wait', tone: 'slow', words: (n) => `${n} waiting for you` },
  { k: 'done', icon: 'check', tone: 'done', words: (n) => `${n} done` },
]);
export function restStatus(counts = {}, kinds = ['working', 'waiting', 'done']) {
  return STATUS_KINDS.filter((s) => kinds.includes(s.k)).map((s) => ({ ...s, n: Math.floor(Number(counts[s.k]) || 0) })).filter((s) => s.n > 0).map((s) => ({ ...s, text: s.words(s.n) }));
}

/** The numbers, read from the route Home reads (GET /api/home): tasks running, approvals and tasks waiting for the owner,
 *  tasks done; and, for Team at rest, each starting agent's state. Nothing else of it is kept or shown. */
const AGENT_ROLES = Object.freeze({ coordinator: 'Manager', scout: 'Researcher', closer: 'Sales expert', operator: 'Operations expert', coder: 'Coder' });
export function restCounts(home, agentIds = []) {
  if (!home) return { counts: {}, team: [] };
  const own = (list) => (Array.isArray(list) ? list : []).filter((j) => !j.quiet);
  const approvals = Array.isArray(home.approvals) ? home.approvals : [];
  const forApproval = (j) => approvals.some((a) => a.jobId && a.jobId === j?.id) || /^Waiting for your approval/.test(String(j?.detail || ''));
  const waitingJobs = own(home.jobs?.waiting).filter((j) => !forApproval(j));
  const counts = { working: Number(home.jobs?.summary?.running) || 0, waiting: approvals.length + waitingJobs.length, done: Number(home.jobs?.summary?.done) || 0 };
  const team = agentIds.filter((id) => AGENT_ROLES[id]).map((id) => {
    const waiting = approvals.some((a) => a.agentId === id) || waitingJobs.some((j) => j.agentId === id);
    const working = own(home.jobs?.running).some((j) => j.agentId === id);
    return { id, role: AGENT_ROLES[id], state: waiting ? 'waiting' : working ? 'working' : 'idle' };
  });
  return { counts, team };
}

/** A token's colour as [r, g, b], read through a 1x1 canvas (the drawing code takes its colours from the tokens). */
export function tokenReader(doc = globalThis.document) {
  const probe = doc.createElement('canvas').getContext('2d', { willReadFrequently: true });
  return (css) => { probe.clearRect(0, 0, 1, 1); probe.fillStyle = css || 'transparent'; probe.fillRect(0, 0, 1, 1); return [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3); };
}
export const tone = ([r, g, b], a) => `rgba(${r},${g},${b},${a})`;
