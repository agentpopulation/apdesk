// Module: Desktop. An agent uses one program window on this PC for one session the owner allowed at the desk: one goal,
// one window (bound by handle, pid, exe path and process start time), one time limit. Every stop ends it for good:
// lock, sleep, the window closing, the time limit, Stop, Panic, a desk restart. Window text is read on this PC unless the
// owner said yes, once for this session, to the online service named (POST /sessions/:id/online, owner only).
import { ACTIONS } from '../../app/core/approval-door.js';
import { Session, assertKinds, offered, claim, currentSession, matchWindow, sameBinding, replyStop,
  LIMIT_MS, ASK_MS, TURN, endWords, NO_MODEL_LINE, INCOGNITO_LINE, MAC_LINE, loopback, NEAR_LINE, NEAR_READS } from './session.js';

const BUS = new Set();   // every space's { space, emit }: the band shows in every person's desk window
const shout = () => { for (const b of BUS) { try { b.emit(); } catch {} } };

/** deps, each with its real default: platform, actions, startHelper, guard, runLoop, numbered, limitMs, askMs, frontMs, pollMs. */
export async function activate(ctx, deps = {}) {
  const platform = deps.platform ?? process.platform;
  if (!offered(platform)) throw Object.assign(new Error('Desktop runs on Windows and macOS.'), { code: 'platform' });
  assertKinds(deps.actions ?? ACTIONS);
  const startHelper = deps.startHelper ?? (await import('./helper.js')).startHelper;
  const guard = deps.guard ?? (await import('./guard.js'));
  const runLoop = deps.runLoop ?? (await import('./loop.js')).runLoop;
  const numbered = deps.numbered ?? (await import('./tree.js')).numbered;
  const askMs = deps.askMs ?? ASK_MS;
  const frontMs = deps.frontMs ?? 4000;   // how long the allowed window has to come to the front before it is his turn
  const pollMs = deps.pollMs ?? 250;

  const space = {};                  // this space's mark on the sessions it starts
  const past = [];                   // this space's ended sessions, newest first (memory only)
  const waits = new Map();           // session id -> resolve() of its Continue or online-yes wait
  const offline = () => ctx.settings.get('online') === false;
  const levelStrict = () => ctx.settings.get('security.level') === 'strict';
  const agentLine = (id) => ctx.modules.api('agents')?.displayName?.(id) || ctx.agents.get(id)?.name || 'An agent';
  const bus = { space, emit: () => ctx.events.emit('desktop', { at: Date.now() }) };
  BUS.add(bus);
  const stopHelper = (s) => Promise.resolve().then(() => s.helper?.stop?.()).catch(() => {});
  const fail = (message, code) => Object.assign(new Error(message), { code });
  const wake = (s) => { const w = waits.get(s.id); waits.delete(s.id); w?.('wake'); };

  // where window text is read without the online yes, from the saved address alone: the chain tries an Ollama on his network
  // first at every step, whether or not it answered when the session was asked (one outside his network is never used)
  const nearNow = () => ctx.model.onThisPcOrNetwork?.('ollama') !== false && !loopback(ctx.settings.get('ollama.baseUrl') || 'http://127.0.0.1:11434') ? 'network' : 'pc';
  async function models() {
    let list = []; try { list = await ctx.model.active(); } catch {}
    // this PC: the desk's own engine, or an Ollama on this PC or his network (one saved elsewhere is left out by the door)
    const near = list.filter((x) => x.kind === 'local' && x.ok && x.here !== false && (x.models?.length ?? 1) > 0);
    const local = near.length > 0;
    const where = nearNow();
    // free first: the desk's own free router with at least one named upstream service, the names shown (an outside router
    // passes text on to services no one named, so it is not offered); then a keyed service the door will call (a paid key while Paid
    // model calls is off is never named)
    let keys = {}; try { keys = ctx.model.keys?.list?.() || {}; } catch {}
    const paidOn = ctx.settings.get('spend.paidModels') === true;
    const callable = (x) => (x.provider === 'openrouter' ? paidOn || /:free$/.test(String(x.model || ''))
      : (keys[x.provider] || []).some((k) => k?.enabled && ctx.model.keyHeld?.(x.provider, k.id) === false));
    const on = offline() ? null : list.find((x) => x.ok && x.kind === 'router' && x.builtin !== false && (x.upstreams || []).some((u) => u?.name)) || list.find((x) => x.ok && x.kind === 'keyed' && callable(x));
    const ups = on?.kind === 'router' ? (on.upstreams || []).map((u) => u?.name).filter(Boolean) : [];
    return { local, where, service: on ? { provider: on.provider, model: on.model, label: ups.length ? ups.join(', ') : on.label } : null };
  }

  /** Propose a session. Refuses at once in Incognito, while another session runs anywhere, or with no model to read with. */
  async function startSession({ agentId = 'operator', goal, program, chatId = null, strict = false, limitMs = deps.limitMs ?? LIMIT_MS } = {}) {
    if (!goal || !program) throw fail('Say which program and what to do in it.', 'bad_request');
    if (ctx.incognito) throw fail(INCOGNITO_LINE, 'incognito');
    if (ctx.panic.halted) throw fail('Everything is stopped. Press Resume first.', 'halted');
    const busy = currentSession();
    if (busy) throw fail(`${busy.agentName} is using ${busy.program}. Stop that session first.`, 'busy');
    const { local, where, service } = await models();
    if (!local && !service) throw fail(NO_MODEL_LINE, 'nomodel');
    const s = new Session({ agentId, agentName: agentLine(agentId), chatId, goal, program, limitMs, local, near: where, service, space,
      readStrict: () => strict === true || levelStrict(), readOffline: offline, onChange: shout,
      onEnd: (x) => { wake(x); stopHelper(x); } });
    if (!claim(s)) throw fail('Another session is using this PC. Stop that session first.', 'busy');
    try {
      const job = await ctx.jobs.start({ kind: 'desktop.session', title: `${String(program).slice(0, 60)}: ${String(goal).slice(0, 70)}`, agentId, chatId,
        input: { goal: s.goal, program: s.program }, ...(strict === true ? { strictApprovals: true } : {}), run: (j) => run(s, j) });
      s.jobId = job.id;
      return { ...job, sessionId: s.id };
    } catch (e) { s.end('stop'); throw e; }
  }

  async function run(s, job) {
    s.jobId = job.id;
    const offJob = () => s.end(ctx.panic.halted ? 'panic' : 'stop');
    job.signal.addEventListener('abort', offJob, { once: true });
    try {
      s.helper = await startHelper({ platform, deadlineMs: askMs + s.limitMs + 30000, signal: s.signal });
      const list = await s.helper.call('windows', {});
      // a helper that ends or cannot start at its first reply could not run here (e.g. ConstrainedLanguage stops the
      // bootstrap itself); 'constrained' and 'noaccess' (no Accessibility grant) say so
      const first = !list?.ok && ['ended', 'nohelper'].includes(list?.code) ? 'unreadable' : !list?.ok ? replyStop(list) : null;
      if (first) { s.end(first); return out(s); }
      const w = list?.ok ? matchWindow(list.windows, s.program) : null;
      if (!w) throw fail(`Open ${s.program} first, then ask again.`, 'no_window');
      s.bind(w);
      // a refused program, a locked screen or a window that cannot be read never reaches the card (the guard's code, not its line)
      // (the named window's own facts plus the lock; the foreground's focused field belongs to another window)
      const pre = guard.check({ verb: 'look' }, { ...w, locked: !!list.state?.locked }, s) || {};
      if (pre.stop) { s.end(typeof pre.stop === 'string' ? pre.stop : 'refused'); return out(s); }
      if (!s.local) { const t = await s.helper.call('tree', { win: s.binding }); s.preview = t?.ok ? numbered(t.tree).text : ''; }
      // the session card: asked at every level, decided at the desk, gone after 5 minutes
      const card = new AbortController(); const cut = () => card.abort();
      const timer = setTimeout(cut, askMs); s.signal.addEventListener('abort', cut, { once: true });
      const payload = { program: s.program, window: s.window, goal: s.goal, minutes: Math.round(s.limitMs / 60000), reads: s.local ? NEAR_READS[s.near] : s.service.label, binding: s.binding };
      const detail = [`${payload.minutes} min`, s.local ? NEAR_LINE[s.near] : `Window text read by ${s.service.label}, after your yes`, 'Panic stops it', platform === 'darwin' ? MAC_LINE : null].filter(Boolean).join(' · ');
      let d;
      try { d = await ctx.approval.request({ action: 'desktop.session', agentId: s.agentId, chatId: s.chatId, jobId: job.id, title: 'Use a program on this PC', detail, payload, signal: ctx.panic.child(card.signal) }); }
      finally { clearTimeout(timer); s.signal.removeEventListener('abort', cut); }
      if (!d?.ok) { s.end(d?.reason === 'denied' ? 'no' : d?.reason === 'halted' ? 'panic' : card.signal.aborted && s.alive ? 'time' : 'stop'); return out(s); }
      // the window is still the one on the card, then the grant is used, once
      const again = await s.helper.call('windows', {});
      const same = (again?.windows || []).find((x) => String(x.handle) === String(s.binding.handle));
      if (!same) { s.end('closed'); return out(s); }
      if (!sameBinding(same, payload.binding)) { s.end('moved'); return out(s); }
      ctx.approval.assertGranted(d.id, 'desktop.session', payload);
      s.approvalId = d.id;
      const get = (id) => ctx.approval.get(id);
      // online reading waits for his yes on the Desktop tab; the time limit starts after it (the wait has the card's 5 minutes)
      if (!s.local && !s.online) {
        const cut = setTimeout(() => s.end('time'), askMs);
        try { while (s.alive && !s.online) await waitFor(s); } finally { clearTimeout(cut); }
        if (!s.alive) return out(s);
      }
      s.start();
      if (!(await toFront(s, job, get))) return out(s);
      const helper = { call: async (verb, args) => { s.gate(get); const r = await s.helper.call(verb, args); const why = replyStop(r); if (why) s.end(why); return r; }, stop: () => s.helper.stop() };
      const model = { chat: async (o = {}) => {
        s.gate(get);
        const { model: _m, localOnly: _l, ...rest } = o;
        const on = s.online;
        if (on) return ctx.model.chat({ ...rest, agentId: s.agentId, model: { provider: on.provider, model: on.model } });
        if (!s.local) throw fail(NO_MODEL_LINE, 'nomodel');
        return ctx.model.chat({ ...rest, agentId: s.agentId, localOnly: true });
      } };
      // a hold card's payload carries the window, the control's name, the verb and the character count, never the typed text;
      // a typing step's exact text goes to the door as `shown`, which keeps it in memory for the desk's own card only
      const approval = { request: async (o = {}) => {
        s.gate(get); s.set('held');
        const p = o.payload || {}; const verb = String(p.verb || ''); const control = String(p.control || '').slice(0, 120);
        const shown = (verb === 'type' || verb === 'set') && typeof o.shown === 'string' ? o.shown : null;
        const payload = { window: s.window, control, verb, chars: shown != null ? [...shown].length : Math.max(0, Math.round(Number(p.chars) || 0)) };
        // the title is logged and shown in the job line: the program's file name only, never a control's name (window text)
        const prog = s.program || 'the program';
        const title = verb === 'set' ? `Replace the text in ${prog} (${payload.chars} characters)` : verb === 'type' ? `Type ${payload.chars} characters in ${prog}` : verb === 'key' ? `Press ${String(o.key || 'a key').slice(0, 40)} in ${prog}` : `${verb === 'scroll' ? 'Scroll' : 'Click'} in ${prog}`;
        try { return await ctx.approval.request({ action: 'desktop.hold', agentId: s.agentId, chatId: s.chatId, jobId: job.id, title, payload, ...(shown != null ? { shown } : {}), signal: s.signal }); }
        finally { if (s.alive) s.set('running'); }
      } };
      for (;;) {
        const r = await runLoop({ session: s, helper, guard, model, approval, steps: (rec) => s.step(rec), signal: s.signal });
        if (!s.alive) break;
        if (r?.ended === 'done') { s.summary = r.summary || null; s.end('done'); break; }
        if (!TURN.has(r?.reason)) { s.end(r?.reason || 'stop'); break; }
        s.set('yours', r.reason); job.waiting('Your turn');
        await waitFor(s);
        if (!s.alive) break;
        s.set('running'); job.resumed('Running again');
        if (!(await toFront(s, job, get))) break;
      }
      return out(s);
    } catch (e) {
      if (s.alive) s.end(e.code === 'no_window' ? 'closed' : 'stop');
      if (e.code === 'no_window') throw e;
      if (job.signal.aborted || ['stopped', 'time', 'not_granted', 'offline'].includes(e.code)) return out(s);
      throw e;
    } finally {
      job.signal.removeEventListener('abort', offJob);
      s.end(s.reason || 'stop');
      await stopHelper(s);
      past.unshift(summary(s)); past.length = Math.min(past.length, 10);
      try { ctx.activity(`${s.agentName} used ${s.program}`, `${acted(s)} steps · ${endWords(s.reason)}${s.sent ? ` · ${s.sent} reads sent online` : ''}`); } catch {}
    }
  }
  /** Wait for the owner's Continue or online yes; any stop ends the wait. Resolves 'wake' for those, undefined at ms. */
  const waitFor = (s, ms) => new Promise((resolve) => {
    if (!s.alive) return resolve();
    const t = ms ? setTimeout(() => { if (waits.get(s.id) === done) waits.delete(s.id); resolve(); }, ms) : null;
    const done = (v) => { clearTimeout(t); resolve(v); };
    waits.set(s.id, done);
  });
  /** The owner pressed Allow (or Continue) in the desk's own window, so the desk is in front. Bring the allowed window
   *  forward, then read until it is the foreground window. If it does not come, it is his turn ('front': click in the
   *  program); reading goes on, and Continue brings it forward again. The time limit and every stop still apply.
   *  True when it is in front; false when the session ended. */
  async function toFront(s, job, get) {
    const hard = (r) => (r?.state?.locked ? 'locked' : r?.ok ? null : ['closed', 'gone'].includes(r?.code) ? 'closed' : r?.code === 'moved' ? 'moved' : 'unreadable');
    let raise = true; let since = Date.now();
    while (s.alive) {
      s.gate(get);
      if (raise) {
        raise = false; since = Date.now();
        const why = hard(await s.helper.call('front', { win: s.binding }));
        if (why) { s.end(why); return false; }
      }
      s.gate(get);
      const st = await s.helper.call('state', {});
      if (!s.alive) return false;
      if (st?.state?.locked) { s.end('locked'); return false; }
      if (sameBinding(st?.state, s.binding)) { if (s.state === 'yours') { s.set('running'); job.resumed('Running again'); } return true; }
      if (s.state !== 'yours' && Date.now() - since >= frontMs) { s.set('yours', 'front'); job.waiting('Your turn'); }
      if ((await waitFor(s, pollMs)) === 'wake') raise = true;   // Continue: bring it forward again
    }
    return false;
  }
  // the job's output is kept on disk and Chat posts its text, so it is a line the desk builds; the steps (control names)
  // and what the model said it did (written from window text) stay in memory, on the Desktop tab ('steps', 'said')
  const acted = (s) => s.steps.filter((x) => x.verb !== 'look' && x.verb !== 'end').length;
  const out = (s) => ({ ended: s.reason, sent: s.sent, text: `${s.agentName} used ${s.program}: ${acted(s)} step${acted(s) === 1 ? '' : 's'} · ${endWords(s.reason)}` });
  const summary = (s) => ({ id: s.id, agentId: s.agentId, program: s.program, reason: s.reason, said: s.summary || null, steps: s.steps, startedAt: s.startedAt ? new Date(s.startedAt).toISOString() : null, endedAt: new Date(s.endedAt || Date.now()).toISOString() });

  // Panic anywhere stops the desktop; a space that closes stops only its own session
  const offPanic = ctx.panic.onStop(async () => {
    const s = currentSession();
    if (s && (ctx.panic.halted || s.space === space)) { s.end('panic'); await stopHelper(s); return { desktop: 'stopped' }; }
    return null;
  });

  // ---- routes (owner only for every change; the detail only for the space that started it)
  const mineOr404 = (res, id) => { const s = currentSession(); if (!s || s.id !== id || s.space !== space) { ctx.json(res, { error: 'No such session.' }, 404); return null; } return s; };
  const ownerOnly = (res, owner) => { if (!owner) { ctx.json(res, { error: 'Only the owner at this desk can do that.' }, 403); return false; } return true; };
  ctx.route('GET', '/sessions', (req, res) => { const s = currentSession(); ctx.json(res, { running: s ? s.view(s.space === space) : null, last: past.slice(0, 5), near: nearNow() }); });
  ctx.route('GET', '/sessions/:id', (req, res, { params }) => {
    const s = mineOr404(res, params.id); if (!s) return;
    ctx.json(res, { session: s.view(true), steps: s.steps });
  });
  ctx.route('POST', '/sessions/:id/stop', (req, res, { params, owner }) => {
    if (!ownerOnly(res, owner)) return; const s = mineOr404(res, params.id); if (!s) return;
    s.end(!s.local && !s.online ? 'nomodel' : 'stop'); if (s.jobId) ctx.jobs.stop(s.jobId, 'Stopped by owner');
    ctx.json(res, { stopped: true });
  });
  ctx.route('POST', '/sessions/:id/continue', (req, res, { params, owner }) => {
    if (!ownerOnly(res, owner)) return; const s = mineOr404(res, params.id); if (!s) return;
    if (s.state !== 'yours') return ctx.json(res, { error: 'Nothing waits for you here.' }, 409);
    wake(s); ctx.json(res, { continued: true });
  });
  // the once-per-session yes to read this window with the online service named; kept in memory only
  ctx.route('POST', '/sessions/:id/online', (req, res, { params, owner }) => {
    if (!ownerOnly(res, owner)) return; const s = mineOr404(res, params.id); if (!s) return;
    if (offline()) return ctx.json(res, { error: 'The desk is offline.' }, 409);
    if (s.local || !s.allowOnline()) return ctx.json(res, { error: 'This session reads on this PC.' }, 409);
    if (s.state === 'asking') wake(s);   // the session waits for this yes before its time limit starts
    ctx.json(res, { online: true, service: s.online.label });
  });

  ctx.tool({
    name: 'desktop_task',
    agents: ['coordinator', 'operator'],
    description: 'Let an agent use one program window on this PC (for example a spreadsheet) for one goal. The owner allows each session at the desk. Returns at once with a job.',
    parameters: { type: 'object', properties: { goal: { type: 'string', description: 'What to do in the program' }, program: { type: 'string', description: 'The program, by name, already open on this PC' }, agentId: { type: 'string', description: 'Which agent; default operator' } }, required: ['goal', 'program'] },
    async run(args, call = {}) {
      const agentId = args.agentId || 'operator';
      const job = await startSession({ agentId, goal: args.goal, program: args.program, chatId: call.chatId || null, strict: call.outside === true });
      return { started: true, jobId: job.id, note: `${agentLine(agentId)} asks to use ${args.program}. Decide at the desk.`, cards: [{ kind: 'actions', actions: [{ label: 'Watch', go: `#/agents/${agentId}/desktop` }] }] };
    },
  });
  ctx.expose({ startSession, status: () => { const s = currentSession(); return s ? s.view(s.space === space) : null; } });

  return { async deactivate() {
    offPanic?.(); BUS.delete(bus);
    const s = currentSession(); if (s && s.space === space) { s.end('stop'); await stopHelper(s); }
  } };
}
