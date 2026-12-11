// Contract 3: the single approval door. See contracts/APPROVAL-DOOR.md.
// The security level and the auto-approve window are written only through setLevel/setAutoApprove, which require the
// SETTINGS_TOKEN symbol that core/settings-routes.js holds. No module context, chat message or request flag reaches them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { id as makeId, now } from './storage.js';
import { dayStart } from './model-door.js';

export const SETTINGS_TOKEN = Symbol('apd.settings.token');
/** The last millisecond of the day that holds `ms`, in the owner's zone (a day the clocks change included). */
export function endOfDay(ms, timeZone) { const start = dayStart(ms, timeZone).getTime(); return dayStart(start + 26 * 3600000, timeZone).getTime() - 1; }
export const LEVELS = ['open', 'careful', 'strict'];
export const ACTIONS = ['file.write', 'file.delete', 'file.read.outside', 'shell.run', 'browser.open', 'browser.act', 'net.post', 'send.person', 'spend', 'module.toggle', 'install', 'login', 'calendar.write', 'record.change', 'schedule.repeat', 'memory.lesson', 'custom', 'code.run', 'desktop.session', 'desktop.hold'];
// These ask the owner each time, at every level and inside an auto-approve window, and are never covered by "ask once":
//   install          a desk update, a module added or removed, a module's packages, a local engine or model, any program
//                    (installing a desk update is done by core/update.js, never by the grant)
//   code.run         a program run through the Code module (its card says what the sandbox does not stop)
//   record.change    an agent's tool adds or changes the owner's customer records (contacts, companies, deals, notes)
//   schedule.repeat  an agent's turn makes a schedule that repeats (a one-time reminder does not ask)
//   memory.lesson    an agent's turn saves a standing lesson or instruction (an ordinary remembered fact does not ask)
//   custom           anything a module has no named action for (until each caller has its own name); among them
//                    connecting to a tool server at a new web address (Connect) and a playbook an agent starts (Playbooks)
//   desktop.session  an agent uses one program window on this PC for one goal and one time limit (the Desktop module)
//   desktop.hold     one step in that window that sends, pays, deletes or presses a key that is not on the plain list
export const ALWAYS_ASK = new Set(['send.person', 'install', 'code.run', 'record.change', 'schedule.repeat', 'memory.lesson', 'custom', 'desktop.session', 'desktop.hold']);
/** What an auto-approve window never covers, in one plain line (the auto-approve dialog and Settings say it). */
export const WINDOW_NEVER = 'It never covers sending to a person, running a program in Code, adding or removing a module, connecting to a tool server at a new web address, an agent starting a playbook, changes to your customer records, repeating schedules, standing instructions for your agents, an agent using a program on this PC, or spending over your limits.';
const alwaysAsks = (action) => ALWAYS_ASK.has(action);
const ASK_ONCE = { careful: new Set(['file.write', 'browser.act']), strict: new Set() };
// allow | ask | once  per level
const POLICY = {
  'file.write':        { open: 'allow', careful: 'once', strict: 'ask' },
  'file.delete':       { open: 'allow', careful: 'ask', strict: 'ask' },
  'file.read.outside': { open: 'folder', careful: 'folder', strict: 'ask' },
  'shell.run':         { open: 'ask', careful: 'ask', strict: 'ask' },
  'browser.open':      { open: 'allow', careful: 'visited', strict: 'ask' },
  'browser.act':       { open: 'allow', careful: 'once', strict: 'ask' },
  'net.post':          { open: 'allow', careful: 'ask', strict: 'ask' },
  'calendar.write':    { open: 'ask', careful: 'ask', strict: 'ask' },
  'module.toggle':     { open: 'ask', careful: 'ask', strict: 'ask' },
  'install':           { open: 'ask', careful: 'ask', strict: 'ask' },
  'login':             { open: 'ask', careful: 'ask', strict: 'ask' },
  'record.change':     { open: 'ask', careful: 'ask', strict: 'ask' },
  'schedule.repeat':   { open: 'ask', careful: 'ask', strict: 'ask' },
  'memory.lesson':     { open: 'ask', careful: 'ask', strict: 'ask' },
  'custom':            { open: 'ask', careful: 'ask', strict: 'ask' },
  'code.run':          { open: 'ask', careful: 'ask', strict: 'ask' },
  'send.person':       { open: 'ask', careful: 'ask', strict: 'ask' },
  'desktop.session':   { open: 'ask', careful: 'ask', strict: 'ask' },
  'desktop.hold':      { open: 'ask', careful: 'ask', strict: 'ask' },
  'spend':             { open: 'limit', careful: 'ask', strict: 'ask' },
};
const TIMEOUT_MS = 24 * 3600 * 1000;
// Exact field names only (a field called shipping_note must never be hidden because it contains "pin").
const SECRET_KEY = /^(password|passwd|passphrase|otp|cvv|cvc|card_?number|pin|pin_?code|secret|token|access_?token|api_?key|authorization)$/i;
// For these actions the owner approves content, so nothing in the payload is ever hidden from the card.
const SHOW_ALL = new Set(['send.person', 'shell.run', 'net.post', 'spend', 'file.write', 'file.delete', 'browser.act', 'calendar.write', 'install', 'record.change', 'schedule.repeat', 'memory.lesson', 'custom', 'code.run', 'desktop.session', 'desktop.hold']);
const MAX_PAYLOAD = 256 * 1024;

const ONCE_TTL_MS = 15 * 60 * 1000;   // an "ask once" grant never outlives this, even if nobody ended its scope
// The actions whose senders check the grant again right before they act (assertGranted), so a grant of one can still be
// waiting to be used. Other grants are acted on when they are given; Panic ends them all but counts only these.
const USED_LATER = new Set(['send.person', 'install', 'login', 'record.change', 'schedule.repeat', 'memory.lesson', 'custom']);

export class ApprovalDoor {
  constructor({ storage, settings, panic, events, log = () => {} }) {
    this.s = storage; this.settings = settings; this.panic = panic; this.events = events; this.log = log;
    this.pending = new Map();     // id -> { resolve, timer }
    this.once = new Map();        // "action|agent|scope" -> when it was granted; ends with the job or chat turn, or after ONCE_TTL_MS
    this.visited = new Set();     // hostnames the browser already opened (Careful)
    this.granted = new Map();     // id -> { action, usedAt }
    this.askedBy = new Map();     // waiting id -> the module whose own door asked (forModule(id)); never from a request body
    // waiting desktop.hold id -> the exact text a held typing step would type. Memory only: never in a row, an event, the
    // activity or the log; merged into the desk's own listing (listPending({ shown: true })), never a module's; gone at decide or restart.
    this.shown = new Map();
    // Ids of grants Panic dropped before they were used: they must be approved again. has() also reads the stored rows and
    // the last Panic moment, so a restart, a second process or a restored copy of the data file cannot bring one back.
    this.dropped = { ids: new Set(), add: (id) => this.dropped.ids.add(id), has: (id) => this.droppedById(id) };
    this.spendModuleOn = () => false;
    // A job started with strictApprovals (core/jobs.js): every action with a side effect in it asks, whatever the level and
    // any auto-approve window. The space wires this to its Jobs; a module can only raise strictness this way, never lower it.
    this.isStrictJob = () => false;
    // Incognito (contracts/PEOPLE.md): the person's real door. Spend is the one carry-over, so Incognito cannot get
    // around the limits: this door's day and month totals and its limits are the person's own, and on leaving the
    // Incognito space writes ONE amount-only row back to the real door (noteIncognitoSpend).
    this.spendCarry = null;
    this.stoppedByPanic = 0;      // waiting approvals Panic cancelled since the last Resume
    panic.onChange((st) => {
      if (st.halted) { this.cancelAll('halted'); this.dropGrants(); return; }
      const n = this.stoppedByPanic; this.stoppedByPanic = 0;
      if (n) this.events.emit('toast', { text: `Panic cancelled ${n === 1 ? '1 request that was' : n + ' requests that were'} waiting for you. They are listed under Stopped by Panic in Settings › Security.`, kind: '' });
    });
    // expire stale rows from a previous run
    this.s.run("UPDATE approvals SET status = 'timeout', decided = ? WHERE status = 'pending'", now());
    this.panicAt = this.readPanicMark();   // the last Panic, read back at start: every yes given before it stays ended
  }
  get level() { const l = this.settings.get('security.level'); return LEVELS.includes(l) ? l : 'careful'; }   // a stored value that is no level reads as Careful, never Open
  get autoApproveUntil() { const u = this.settings.get('security.autoApproveUntil'); return u && new Date(u).getTime() > Date.now() ? u : null; }
  state() { return { level: this.level, autoApproveUntil: this.autoApproveUntil, windowNever: WINDOW_NEVER, pending: this.listPending().length, limits: this.limits(), spentToday: this.spent('day'), spentMonth: this.spent('month') }; }

  // ---- only settings-routes.js holds the token
  setLevel(level, token) {
    if (token !== SETTINGS_TOKEN) throw Object.assign(new Error('The security level changes only in Settings.'), { code: 'forbidden' });
    if (!LEVELS.includes(level)) throw Object.assign(new Error('Unknown level'), { code: 'bad_level' });
    this.settings.set('security.level', level);
    this.once.clear();
    this.activity({ action: 'security.level', title: `Security level: ${level}`, how: 'owner' });
    this.events.emit('security', this.state());
    return this.state();
  }
  setAutoApprove(minutesOrToday, token) {
    if (token !== SETTINGS_TOKEN) throw Object.assign(new Error('Auto-approve changes only from the desk controls.'), { code: 'forbidden' });
    let until = null;
    if (minutesOrToday === 'today') until = new Date(endOfDay(Date.now(), this.settings.get('timeZone'))).toISOString();   // midnight where the owner is
    else if (Number(minutesOrToday) > 0) until = new Date(Date.now() + Number(minutesOrToday) * 60000).toISOString();
    this.settings.set('security.autoApproveUntil', until);
    this.activity({ action: 'security.autoApprove', title: until ? `Auto-approve until ${ownerTime(until, this.settings)}` : 'Auto-approve off', how: 'owner' });
    this.events.emit('security', this.state());
    return this.state();
  }

  // Incognito reads the person's real limits, so the same ceiling holds inside it.
  limits() { const s = this.spendCarry ? this.spendCarry.settings : this.settings; return { perItem: s.get('spend.perItem'), perDay: s.get('spend.perDay'), perMonth: s.get('spend.perMonth'), currency: s.get('currency') }; }
  spent(period) {
    // "today" and "this month" are the owner's, in his zone from Settings: the same clock as the model door (dayStart)
    const since = dayStart(Date.now(), (this.spendCarry ? this.spendCarry.settings : this.settings).get('timeZone'), period !== 'day');
    const a = this.s.get("SELECT COALESCE(SUM(amount), 0) AS t FROM approvals WHERE action = 'spend' AND status = 'approved' AND decided >= ?", since.toISOString())?.t || 0;
    const c = this.s.get('SELECT COALESCE(SUM(cost_minor), 0) AS t FROM calls WHERE at >= ?', since.toISOString())?.t || 0;
    // Incognito spend counts toward the person's own day and month totals.
    return a + c + (this.spendCarry ? this.spendCarry.spent(period) : 0);
  }
  /** Incognito only: everything spent in this space (dropped on leaving), as one figure to carry back as a single amount-only row. */
  incognitoSpendTotal() {
    const a = this.s.get("SELECT COALESCE(SUM(amount), 0) AS t FROM approvals WHERE action = 'spend' AND status = 'approved'")?.t || 0;
    const c = this.s.get('SELECT COALESCE(SUM(cost_minor), 0) AS t FROM calls')?.t || 0;
    return a + c;
  }
  /** The one row Incognito leaves on the person's real desk: only the amount, no title content, no payload, no detail. */
  noteIncognitoSpend(amount) {
    const amt = Math.round(Number(amount) || 0); if (!(amt > 0)) return null;
    const row = { id: makeId('ap_'), agentId: null, chatId: null, jobId: null, action: 'spend', title: 'spend', detail: null, payload: null, amount: amt, currency: this.settings.get('currency') };
    this.insert(row, 'approved', 'incognito');
    return row.id;
  }
  overLimit(amount) {
    const l = this.limits(); const a = Number(amount) || 0;
    if (a > l.perItem) return 'per item limit';
    if (this.spent('day') + a > l.perDay) return 'daily limit';
    if (this.spent('month') + a > l.perMonth) return 'monthly limit';
    return null;
  }

  /** Decide without asking when the policy allows; otherwise create a pending approval and wait for the owner. */
  async request(req, module = null) {
    const action = ACTIONS.includes(req?.action) ? req.action : 'custom';
    if (this.panic.halted) return { ok: false, reason: 'halted', id: null };
    if (req?.signal?.aborted) return { ok: false, reason: 'aborted', id: null };
    const level = this.level;
    const rule = POLICY[action][level];
    const scope = req.jobId || req.chatId || 'none';
    const onceKey = `${action}|${req.agentId || ''}|${scope}`;
    let decide = null;
    if (alwaysAsks(action)) decide = 'ask';
    else if (action === 'spend') {
      const amt = Number(req.amount);
      const cur = req.currency || this.settings.get('currency');
      const over = this.overLimit(req.amount);
      // an amount that is missing, not a number, zero or negative, or in another currency, cannot be checked against the limits: ask
      if (!Number.isFinite(amt) || amt <= 0) decide = 'ask:the amount is not stated';
      else if (cur !== this.settings.get('currency')) decide = 'ask:another currency';
      else if (over) decide = 'ask:' + over;
      else if (!this.spendModuleOn() && Number(req.amount) > 0) decide = 'ask:payments module is off';
      else decide = rule === 'limit' ? 'allow' : 'ask';
    } else if (rule === 'allow') decide = 'allow';
    else if (rule === 'once') { const at = this.once.get(onceKey); decide = at && Date.now() - at < ONCE_TTL_MS ? 'allow' : 'ask'; }
    else if (rule === 'visited') { const host = hostOf(req.payload?.url); decide = host && this.visited.has(host) ? 'allow' : 'ask'; }
    else if (rule === 'folder') { const f = String(req.payload?.folder || req.payload?.path || ''); decide = f && (this.settings.get('files.allowedFolders') || []).some(x => insideFolder(f, x)) ? 'allow' : 'ask'; }
    else decide = 'ask';

    // auto-approve window never covers the always-ask actions (ALWAYS_ASK) or spend over the limit
    if (decide === 'ask' && this.autoApproveUntil && !alwaysAsks(action) && action !== 'spend') decide = 'auto';
    if (decide === 'ask' && this.autoApproveUntil && action === 'spend' && Number.isFinite(Number(req.amount)) && Number(req.amount) > 0 && !this.overLimit(req.amount)) decide = 'auto';
    // a strict job asks for everything, after the level and the window had their say: neither can let it through
    const strict = !!req.jobId && this.strictJob(req.jobId);
    if (strict && (decide === 'allow' || decide === 'auto')) decide = 'ask:this job asks before every action';

    // The card must be able to show everything the grant covers. A payload too large to show is refused, never cut.
    let payloadSize = 0; try { payloadSize = JSON.stringify(req.payload ?? null).length; } catch { return { ok: false, reason: 'bad_payload', id: null }; }
    // the text a held typing step would type: only the Desktop module's own door puts it on its card, whole or not at all
    const shown = action === 'desktop.hold' && module === 'desktop' && typeof req.shown === 'string' ? req.shown : null;
    if (payloadSize > MAX_PAYLOAD || (shown != null && shown.length > MAX_PAYLOAD)) return { ok: false, reason: 'too_large', id: null };
    const detail = action === 'install' ? installDetail(req) : req.detail ? String(req.detail).slice(0, 1000) : null;
    const row = { id: makeId('ap_'), agentId: req.agentId || null, chatId: req.chatId || null, jobId: req.jobId || null, action, title: String(req.title || action).slice(0, 300), detail, payload: SHOW_ALL.has(action) ? (req.payload ?? null) : redact(req.payload), amount: req.amount != null ? Math.round(Number(req.amount)) : null, currency: req.currency || this.settings.get('currency') };
    if (decide === 'allow' || decide === 'auto') {
      const how = decide === 'allow' ? 'level' : 'auto';
      this.insert(row, 'approved', how);
      this.remember(action, onceKey, req, strict);
      this.activity({ agentId: row.agentId, action, title: row.title, how, detail: row.detail });
      this.granted.set(row.id, { action, bind: bindHash(req.payload, req.amount) });
      return { ok: true, how, id: row.id };
    }
    // ask the owner
    if (typeof module === 'string' && module) this.askedBy.set(row.id, module);
    this.insert(row, 'pending', null);
    if (shown != null) this.shown.set(row.id, shown);
    const why = decide.startsWith('ask:') ? decide.slice(4) : null;
    this.events.emit('approval', { ...this.rowOut(row), status: 'pending', why });
    this.log('approval', 'asking', action, row.title);
    if (row.jobId) { try { this.onJobWait?.(row.jobId, row.title, true); } catch {} }   // the job shows that it waits on the owner
    const result = await new Promise((resolve) => {
      const timer = setTimeout(() => this.decide(row.id, 'timeout', 'timeout'), TIMEOUT_MS);
      this.pending.set(row.id, { resolve, timer, row, req });
      // a signal that aborts because of Panic (a job's signal is a child of it) is recorded as stopped by Panic
      if (req.signal) req.signal.addEventListener('abort', () => { const why = this.panic.halted ? 'halted' : 'aborted'; this.decide(row.id, why, why); }, { once: true });
    });
    if (row.jobId) { try { this.onJobWait?.(row.jobId, row.title, false); } catch {} }
    return result;
  }
  /** The job or chat turn is over: its "ask once" grants end with it. Safe for modules to call: it can only make the door ask again. */
  endScope(scope) {
    const tail = '|' + String(scope || ''); if (tail === '|') return 0;
    let n = 0; for (const k of [...this.once.keys()]) if (k.endsWith(tail)) { this.once.delete(k); n++; }
    return n;
  }
  strictJob(jobId) { try { return this.isStrictJob(jobId) === true; } catch { return true; } }   // unsure: ask
  remember(action, onceKey, req, strict = false) {
    if (!strict && !alwaysAsks(action) && ASK_ONCE[this.level]?.has(action)) this.once.set(onceKey, Date.now());   // a strict job keeps no ask-once grant
    if (action === 'browser.open') { const h = hostOf(req.payload?.url); if (h) this.visited.add(h); }
    if (action === 'file.read.outside' && req.payload?.folder) { const list = this.settings.get('files.allowedFolders') || []; if (!list.includes(req.payload.folder)) this.settings.set('files.allowedFolders', [...list, req.payload.folder]); }
  }
  insert(row, status, how) {
    this.s.run('INSERT INTO approvals (id, agent_id, chat_id, job_id, action, title, detail, payload, amount, currency, status, how, created, decided) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      row.id, row.agentId, row.chatId, row.jobId, row.action, row.title, row.detail, JSON.stringify(row.payload ?? null), row.amount, row.currency, status, how, now(), status === 'pending' ? null : now());
  }
  /** The owner's decision, from any screen. Once: a row that is no longer waiting is returned as it is, marked `already`,
   *  and nothing is logged or changed. `from`: where the owner decided when it was not the desk (a linked phone's name). */
  decide(id, decision, how = 'owner', from = null) {
    const p = this.pending.get(id);
    const status = decision === 'approve' ? 'approved' : decision === 'deny' ? 'denied' : decision;   // timeout | aborted | halted
    const changed = Number(this.s.run('UPDATE approvals SET status = ?, how = ?, decided = ? WHERE id = ? AND status = ?', status, how, now(), id, 'pending')?.changes || 0);
    const row = this.rowOut(this.s.get('SELECT * FROM approvals WHERE id = ?', id));
    if (!row) return null;
    if (!changed) return { ...row, already: true };
    const shown = this.shown.get(id); this.shown.delete(id);
    const where = from ? `Decided on the phone "${String(from).slice(0, 60)}"` : null;
    this.activity({ agentId: row.agentId, action: row.action, title: row.title, how: status === 'approved' ? 'owner approve' : status === 'denied' ? 'owner deny' : status, detail: [row.detail, where].filter(Boolean).join(' · ') || null });
    this.events.emit('approval', row);
    this.askedBy.delete(id);
    if (p) {
      clearTimeout(p.timer); this.pending.delete(id);
      if (status === 'halted') this.stoppedByPanic++;
      if (status === 'approved') { this.remember(row.action, `${row.action}|${row.agentId || ''}|${row.jobId || row.chatId || 'none'}`, p.req, !!row.jobId && this.strictJob(row.jobId)); this.granted.set(id, { action: row.action, bind: bindHash(p.req.payload, p.req.amount) }); }
      // a yes to a held typing step names the text that was on the card: the module types that text and no other
      p.resolve(status === 'approved' ? { ok: true, how: 'owner', id, ...(shown != null ? { shown } : {}) } : { ok: false, reason: status === 'denied' ? 'denied' : status, id });
    }
    return row;
  }
  cancelAll(reason) { for (const id of [...this.pending.keys()]) this.decide(id, reason, reason); }
  /** Panic: every grant not yet used, every "ask once" scope and every site opened at Careful ends, so nothing approved
   *  before runs by itself after Resume. The owner's auto-approve window is his setting and stays. One activity line says
   *  what ended, with counts: of the grants, only those a sender can still use (USED_LATER). */
  dropGrants() {
    const at = now(); this.writePanicMark(at);
    let n = 0; const ended = [];
    for (const [id, g] of [...this.granted]) if (!g.usedAt) { this.granted.delete(id); this.dropped.add(id); ended.push(id); if (USED_LATER.has(g.action)) n++; }
    // Ended in the stored rows themselves (a spend stays approved: it was spent when granted and counts in the totals).
    for (const id of ended) this.s.run("UPDATE approvals SET status = 'halted', how = 'panic', decided = ? WHERE id = ? AND status = 'approved' AND action != 'spend'", at, id);
    const m = this.once.size; this.once.clear(); this.visited.clear();
    const parts = [n && `${n} approval${n === 1 ? '' : 's'} not yet used`, m && `${m} "ask once" permission${m === 1 ? '' : 's'}`].filter(Boolean);
    if (parts.length) this.activity({ action: 'panic', title: `Panic ended ${parts.join(' and ')}. They need your approval again.`, how: 'halted' });
    return n + m;
  }
  /** The moment of the last Panic: kept in the data file and in a small file beside it, the later of the two wins. */
  readPanicMark() {
    let a = null; try { a = this.s.kvGet?.('core:panic', 'at', null) || null; } catch {}
    let b = null; try { b = fs.readFileSync(this.markFile(), 'utf8').trim() || null; } catch {}
    const ok = (x) => typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : null;
    return [ok(a), ok(b)].filter(Boolean).sort().pop() || null;
  }
  writePanicMark(at) {
    this.panicAt = at;
    try { this.s.kvSet?.('core:panic', 'at', at); } catch {}
    try { if (this.s.dataDir) fs.writeFileSync(this.markFile(), at); } catch {}
  }
  markFile() { return path.join(this.s.dataDir || '.', 'panic-at.txt'); }
  /** Panic ended this yes: dropped in this run, ended in its row (any process), or given before the last Panic. A spend
   *  is never counted here: it was acted on when granted. */
  droppedById(id) {
    if (this.dropped.ids.has(id)) return true;
    const r = this.s.get('SELECT action, status, how, decided, created FROM approvals WHERE id = ?', String(id || ''));
    if (!r || r.action === 'spend') return false;
    if (r.status === 'halted' && r.how === 'panic') return true;
    if (r.status === 'approved') this.panicAt = this.readPanicMark();   // a Panic pressed in another process since this one started
    return r.status === 'approved' && !!this.panicAt && String(r.decided || r.created || '') <= this.panicAt;
  }
  /**
   * Senders call this right before the send, with the id they were granted AND the exact payload they are about to
   * send. The grant is for that one item: a different recipient, subject, body, amount or any other field fails.
   * Single use.
   */
  assertGranted(id, action, payload) {
    const fail = (m) => { throw Object.assign(new Error(m), { code: 'not_granted' }); };
    const g = this.granted.get(id);
    if (this.dropped.has(id)) fail('This approval ended when Panic was pressed. Approve it again to go ahead.');
    if (!g || g.action !== action || g.usedAt) fail('No approval was granted for this send.');
    const row = this.s.get('SELECT status, amount FROM approvals WHERE id = ?', id);
    if (!row || row.status !== 'approved') fail('No approval was granted for this send.');
    if (payload === undefined) fail('The sender must show what it is sending: assertGranted(id, action, payload).');
    if (bindHash(payload, row.amount) !== g.bind) fail('This is not the item the owner approved.');
    g.usedAt = now();
    return true;
  }
  rowOut(r) {
    if (!r) return null;
    let payload = null; try { payload = r.payload ? JSON.parse(r.payload) : null; } catch {}
    return { id: r.id, agentId: r.agent_id ?? r.agentId ?? null, chatId: r.chat_id ?? r.chatId ?? null, jobId: r.job_id ?? r.jobId ?? null, action: r.action, title: r.title, detail: r.detail, payload: r.payload === undefined ? r.payload : payload, amount: r.amount, currency: r.currency, status: r.status, how: r.how, created: r.created, decided: r.decided, module: this.askedBy.get(r.id) || null };
  }
  /** What waits for the owner. listPending({ shown: true }), for the desk's own window only: a held typing step carries its text (`shown`, memory only). */
  listPending({ shown = false } = {}) { return this.s.all("SELECT * FROM approvals WHERE status = 'pending' ORDER BY created").map(r => { const o = this.rowOut(r); return shown && this.shown.has(o.id) ? { ...o, shown: this.shown.get(o.id) } : o; }); }
  /** Approvals that were waiting when Panic was pressed and that the owner has not dismissed yet. Never decidable again. */
  listStopped(limit = 100) { return this.s.all("SELECT * FROM approvals WHERE status = 'halted' AND how = 'halted' ORDER BY decided DESC LIMIT ?", limit).map(r => this.rowOut(r)); }
  /** Take stopped-by-Panic items off that list (one id, or all). The row stays, status 'halted'; only the reminder goes. */
  dismissStopped(id) {
    const r = id === 'all' ? this.s.run("UPDATE approvals SET how = 'dismissed' WHERE status = 'halted' AND how = 'halted'")
      : this.s.run("UPDATE approvals SET how = 'dismissed' WHERE status = 'halted' AND how = 'halted' AND id = ?", String(id || ''));
    const n = Number(r?.changes || 0);
    if (n) { this.activity({ action: 'approval.dismiss', title: `Dismissed ${n} stopped by Panic`, how: 'dismissed' }); this.events.emit('approval', { id: id === 'all' ? null : String(id), status: 'halted', how: 'dismissed' }); }
    return n;
  }
  /** For the Scorecard: per agent, how many times the owner was asked between two times (fromIso included, toIso not)
   *  and how many of those he refused. What the level, auto-approve or Incognito granted without asking is not counted. */
  countsBetween(fromIso, toIso) {
    return this.s.all("SELECT agent_id AS agentId, COUNT(*) AS asked, SUM(CASE WHEN status = 'denied' THEN 1 ELSE 0 END) AS denied FROM approvals WHERE agent_id IS NOT NULL AND created >= ? AND created < ? AND COALESCE(how, '') NOT IN ('level', 'auto', 'incognito') GROUP BY agent_id ORDER BY agent_id", String(fromIso || ''), String(toIso || ''))
      .map(r => ({ agentId: r.agentId, asked: Number(r.asked) || 0, denied: Number(r.denied) || 0 }));
  }
  listRecent(limit = 50) { return this.s.all('SELECT * FROM approvals ORDER BY created DESC LIMIT ?', limit).map(r => this.rowOut(r)); }
  activity(a) { this.s.run('INSERT INTO activity (at, agent_id, action, title, how, detail) VALUES (?, ?, ?, ?, ?, ?)', now(), a.agentId || null, a.action, a.title || null, a.how || null, a.detail || null); }
  activityList(limit = 200) { return this.s.all('SELECT * FROM activity ORDER BY id DESC LIMIT ?', limit); }
  /** The object a module sees: request, assertGranted, read-only state. No setters. moduleId: the module this door is
   *  given to (core/modules.js); its waiting approvals carry it as `module`, so the shell can mark that module's place. */
  forModule(moduleId = null) {
    const from = typeof moduleId === 'string' && moduleId ? moduleId : null;
    return Object.freeze({
      request: (r) => this.request(r, from), assertGranted: (id, a, payload) => this.assertGranted(id, a, payload),
      get level() { return undefined; }, // modules read the level through ctx.settings.get('security.level')
      // read-only: only the owner's routes can decide; a held typing step's text stays with the desk's own listing
      state: () => this.state(), listPending: () => this.listPending(),
      endScope: (scope) => this.endScope(scope),   // a module ends its own turn's "ask once" grants; this never grants anything
      listStopped: () => this.listStopped(),        // read-only: what Panic cancelled
      // Takes a stopped-by-Panic reminder off the list; it cannot approve, resume or change anything else.
      // The Safety module calls it only from a route where owner is true.
      dismissStopped: (id) => this.dismissStopped(id),
      /** One approval by id (status pending | approved | denied | timeout | aborted | halted), or null. Read-only. */
      //  A grant Panic ended before it was used reads as 'halted' (the stored row keeps 'approved'), so a module that checks
      //  the status itself cannot act on it after Resume.
      get: (id) => { const r = this.rowOut(this.s.get('SELECT * FROM approvals WHERE id = ?', String(id || ''))); return r && r.status === 'approved' && this.dropped.has(r.id) ? { ...r, status: 'halted' } : r; },
      /** Read-only counts per agent between two times: [{ agentId, asked, denied }] (see countsBetween). */
      countsBetween: (fromIso, toIso) => this.countsBetween(fromIso, toIso),
      /** This door honours ctx.jobs.start({ strictApprovals: true }): every action in such a job asks. */
      strictJobs: true,
    });
  }
}

export function redact(payload) {
  if (!payload || typeof payload !== 'object') return payload ?? null;
  const out = Array.isArray(payload) ? [] : {};
  for (const [k, v] of Object.entries(payload)) {
    if (SECRET_KEY.test(k)) out[k] = '••••';
    else if (v && typeof v === 'object') out[k] = redact(v);
    else out[k] = v;
  }
  return out;
}
/** A moment as the owner reads it: his zone and his date style from Settings, with the zone named. A zone or style this
 *  computer does not know falls back to the computer's own, never to a raw UTC stamp. */
export function ownerTime(iso, settings) {
  const d = new Date(iso); const zone = settings?.get?.('timeZone') || undefined; const locale = settings?.get?.('locale') || undefined;
  for (const [z, l] of [[zone, locale], [zone, undefined], [undefined, undefined]]) {
    try { return new Intl.DateTimeFormat(l, { timeZone: z, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(d); } catch { /* next */ }
  }
  return d.toString();
}
/** One stable fingerprint of what the owner was shown: every field of the payload, keys sorted, plus the amount. */
export function bindHash(payload, amount) {
  const norm = (v) => v && typeof v === 'object' ? (Array.isArray(v) ? v.map(norm) : Object.fromEntries(Object.keys(v).sort().map(k => [k, norm(v[k])]))) : (v ?? null);
  return crypto.createHash('sha256').update(JSON.stringify([norm(payload ?? null), amount != null && Number.isFinite(Number(amount)) ? Math.round(Number(amount)) : null])).digest('hex');
}
/** Is path f inside the allowed folder a? Resolved first, so '..' cannot climb out; Windows paths compare without case. */
export function insideFolder(f, a) {
  const win = /^[a-zA-Z]:[\\/]|\\/.test(String(a)) || /^[a-zA-Z]:[\\/]/.test(String(f));
  const P = win ? path.win32 : path.posix;
  let x = P.resolve(String(f)), y = P.resolve(String(a));
  if (win) { x = x.toLowerCase(); y = y.toLowerCase(); }
  return x === y || x.startsWith(y.endsWith(P.sep) ? y : y + P.sep);
}
/** An install card says where it comes from: the asker's `from`, else the host of payload.url; if neither, it says so. */
function installDetail(req) {
  const d = req.detail ? String(req.detail).slice(0, 1000) : '';
  const from = typeof req.from === 'string' && req.from.trim() ? req.from.trim().slice(0, 200) : hostOf(req.payload?.url);
  if (!from) return (d ? d.replace(/\s*$/, ' ') : '') + 'Where it comes from was not stated.';
  return d.toLowerCase().includes(from.toLowerCase()) ? d : `From ${from}.${d ? ' ' + d : ''}`;
}
function hostOf(url) { try { return new URL(String(url)).hostname.toLowerCase(); } catch { return null; } }
