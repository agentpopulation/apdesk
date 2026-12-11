// One agent's computer: its own browser with its own profile, a live picture, and the owner's hands (take over).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { launchChoice } from './launch.js';
import { checkUrl, checkUrlDeep, leavesThisPc, OFFLINE_LINE } from './guard.js';
import { startHopGuard, browserArgs } from './hop-guard.js';
import { watchScript, loginFieldsScript, snapshotScript } from './page-scripts.js';
import { hostOf, loginTargetOk } from './page-check.js';
import { redactUrl } from './redact.js';

export const PASSKEY_LINE = 'This site asked for a passkey or a system sign-in box, which the live view cannot show. It was not answered; sign in another way.';
/** The line when a take-over was left: the task ends and the agent does not carry on by itself. */
export const idleLine = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return `No one drove the browser for ${m} minute${m === 1 ? '' : 's'}, so the task stopped. The agent does not carry on by itself.`; };
/** A locator for one snapshot row, inside the frames it sits in. */
export function locFor(page, row) { let scope = page; for (const f of row?.frame || []) scope = scope.frameLocator(`[data-apd-frame="${f}"]`); return scope.locator(`[data-apd-ref="${row?.ref}"]`).first(); }

const require = createRequire(import.meta.url);
function playwright() {
  for (const name of ['playwright-core', 'playwright']) { try { return require(name); } catch {} }
  throw Object.assign(new Error('The browser driver (Playwright) is not installed. Run setup again.'), { code: 'no_driver' });
}

export class Computer {
  /** testNet: tests only, set in code (a stand-in DNS and a loopback site that plays a public one); see hop-guard.js. */
  constructor({ agentId, dataDir, log = () => {}, emit = () => {}, guardOpts = () => ({}), platform = process.platform, testNet = null, ownerIdleMs = () => 15 * 60000 }) {
    this.agentId = agentId; this.dataDir = dataDir; this.log = log; this.emit = emit; this.guardOpts = guardOpts; this.platform = platform;
    this.testNet = testNet; this.hops = null; this.hopRefused = new Map();
    this.context = null; this.page = null; this.cdp = null; this.headed = false;
    this.frame = null; this.frameNo = 0; this.frameAt = 0; this.lastShot = 0;
    this.mode = 'idle';            // idle | agent | owner | needs_owner
    this.steps = []; this.goal = null; this.jobId = null; this.result = null; this.browserName = null;
    this.ownerNotes = []; this._handBack = null; this.blocked = [];
    this.driving = 'agent';        // who is driving right now; the navigation guard asks the door only for the agent
    this.approveNav = null;        // async (url) => true | false, set by the loop
    this.ownerIdleMs = ownerIdleMs; this.lastOwnerAt = 0;   // a take-over nobody uses ends the task after this long
    this.secretOnScreen = false;   // a saved login was filled on the page now shown: no picture of it is kept on disk
  }
  get open() { return !!this.context; }
  /** The guard's options for this computer: who is driving decides whether the owner's website rules apply. */
  guard() { return { ...this.guardOpts(), who: { agentId: this.agentId, jobId: this.jobId, owner: this.driving === 'owner' } }; }
  async start() {
    if (this.context) return this;
    const choice = launchChoice({ platform: this.platform, agentId: this.agentId, dataDir: this.dataDir, headed: this.headed });
    if (!choice.ok) throw Object.assign(new Error(choice.error), { code: 'no_browser' });
    fs.mkdirSync(choice.userDataDir, { recursive: true });
    const { chromium } = playwright();
    if (this._starting) return this._starting;
    if (this._closing) await this._closing;
    this._starting = (async () => {
    // every request at every hop (redirects, frames, fetch, WebSockets) leaves only through the hop guard
    const hops = await startHopGuard({ opts: () => this.guard(), onRefuse: (r) => this.onHopRefused(r), ...(this.testNet || {}) });
    let ctx;
    try { ctx = await chromium.launchPersistentContext(choice.userDataDir, { ...choice.options, args: [...(choice.options.args || []), ...browserArgs(hops.port)] }); }
    catch (e) { await hops.close(); throw e; }
    this.hops = hops;
    this.context = ctx;
    this.browserName = choice.browser;
    // only forget this context if it is still the current one (an old one closing must not orphan a new one)
    ctx.on('close', () => { hops.close(); if (this.context === ctx) { this.context = null; this.page = null; this.cdp = null; } });
    // every request: refuse local and private addresses; main-frame navigations by the agent also ask the door
    await ctx.route('**/*', (route) => this.onRoute(route).catch(() => route.abort('blockedbyclient').catch(() => {})));
    // WebSockets do not pass through route(): same rules for them
    if (typeof ctx.routeWebSocket === 'function') await ctx.routeWebSocket(/.*/, (ws) => {
      const opts = this.guard(); const url = ws.url().replace(/^ws/, 'http');
      if (opts.offline && leavesThisPc(url)) { this.noteOffline(url); return ws.close({ code: 1008, reason: 'offline' }); }
      if (checkUrl(url, opts)) return ws.close({ code: 1008, reason: 'refused' });
      ws.connectToServer();
    }).catch(() => {});
    // popups and new tabs: keep one tab, so the live view and the agent see the same page
    ctx.on('page', async (p) => { if (p === this.page) return; const url = p.url(); await p.close().catch(() => {}); if (url && url !== 'about:blank' && this.page) this.page.goto(url).catch(() => {}); });
    // before the page's own scripts: note clipboard writes; refuse passkey prompts the live view cannot show
    await ctx.addInitScript(watchScript).catch(() => {});
    this.page = ctx.pages()[0] || await ctx.newPage();
    for (const extra of ctx.pages()) if (extra !== this.page) await extra.close().catch(() => {});
    this.page.on('dialog', (d) => { this.noteEvent('dialogs', d.message()); d.dismiss().catch(() => {}); });
    this.page.on('requestfailed', (r) => { this.noteEvent('failed', r.url()); this.onRequestFailed(r); });
    this.page.on('response', (r) => { try { if (r.status() >= 400 && ['document', 'xhr', 'fetch'].includes(r.request().resourceType())) this.noteEvent('failed', r.url()); } catch {} });
    const page = this.page;
    page.on('framenavigated', (f) => { if (f === page.mainFrame() && this.secretOnScreen && f.url() !== this.secretUrl) this.secretOnScreen = false; });
    // a system sign-in box (the site asks the browser itself for a name and password): never answered from here
    page.on('response', (r) => { try { if (r.status() === 401 && r.headers()['www-authenticate'] && r.request().isNavigationRequest() && r.frame() === page.mainFrame()) this.step('refused', PASSKEY_LINE); } catch {} });
    await this.startStream();
    return this;
    })();
    try { return await this._starting; } finally { this._starting = null; }
  }
  async onRoute(route) {
    const req = route.request(); const url = req.url();
    if (/^(data|blob):/.test(url)) return route.continue();
    const opts = this.guard();   // read at every request, so switching Offline mid-task takes effect on the next one
    if (opts.offline && leavesThisPc(url)) { this.noteOffline(url); return route.abort('internetdisconnected'); }
    const main = req.isNavigationRequest() && req.frame() === this.page?.mainFrame();
    const why = main ? await checkUrlDeep(url, opts) : checkUrl(url, opts);
    if (why) { if (main) { this.blocked.push({ url, why }); this.visit(opts, url, why); } return route.abort('blockedbyclient'); }
    if (main && this.driving === 'agent' && this.approveNav) { const ok = await this.approveNav(url); if (!ok) { this.blocked.push({ url, why: 'You did not allow this site.' }); this.visit(opts, url, 'You did not allow this site.'); return route.abort('blockedbyclient'); } }
    if (main) this.visit(opts, url, null);
    return route.continue();
  }
  /** The hop guard stopped a request: remember why, so a page that fails because of it gets a plain reason. */
  onHopRefused({ host, port, why }) {
    this.hopRefused.set(host + ':' + port, { why, at: Date.now() });
    if (this.hopRefused.size > 200) this.hopRefused.delete(this.hopRefused.keys().next().value);
  }
  onRequestFailed(req) {
    if (!req.isNavigationRequest() || req.frame() !== this.page?.mainFrame()) return;
    let key = ''; try { const u = new URL(req.url()); key = u.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '') + ':' + (u.port || (u.protocol === 'https:' ? 443 : 80)); } catch { return; }
    const r = this.hopRefused.get(key); if (!r || Date.now() - r.at > 30000) return;
    const opts = this.guard(); this.blocked.push({ url: req.url(), why: r.why }); this.visit(opts, req.url(), r.why);
  }
  /** One line in the Network module's log of where the agents went (agent driving only). */
  visit(opts, url, why) { if (this.driving === 'agent') { try { opts.onVisit?.({ url, via: 'browser', who: opts.who, blocked: why }); } catch {} }
  }
  /** One plain step per burst of blocked requests (a page asks for many files at once). */
  noteOffline(url) {
    this.offlineBlocked = (this.offlineBlocked || 0) + 1;
    if (Date.now() - (this._offlineNoteAt || 0) < 5000) return;
    this._offlineNoteAt = Date.now();
    let host = ''; try { host = new URL(url).hostname; } catch {}
    this.step('refused', `Blocked: the desk is offline${host ? ' (' + host + ')' : ''}`);
  }
  async startStream() {
    try {
      this.cdp = await this.context.newCDPSession(this.page);
      this.cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
        this.frame = Buffer.from(data, 'base64'); this.frameNo++; this.frameAt = Date.now();
        this.cdp?.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      });
      await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 1280, maxHeight: 800, everyNthFrame: 1 });
    } catch (e) { this.log('screencast unavailable, using screenshots', e.message); this.cdp = null; }
  }
  /** A fresh picture now (screencast sends frames only when the page changes). A picture being taken is waited for. */
  async snap() {
    if (this._snapping) return this._snapping;
    if (!this.page || Date.now() - this.lastShot < 200) return;
    this.lastShot = Date.now();
    this._snapping = (async () => { try { this.frame = await this.page.screenshot({ type: 'jpeg', quality: 60, timeout: 5000 }); this.frameNo++; this.frameAt = Date.now(); } catch {} })();
    try { await this._snapping; } finally { this._snapping = null; }
  }
  /** Dialogs and failed requests since the last take, for the line that says what an action changed. Addresses are
   *  kept only as their host, never with their query. */
  noteEvent(kind, v) { const e = (this.events ||= { dialogs: [], failed: [] }); if (e[kind].length < 50) e[kind].push(kind === 'failed' ? hostOf(v) : String(v || '').slice(0, 200)); }
  takeEvents() { const e = this.events || { dialogs: [], failed: [] }; this.events = { dialogs: [], failed: [] }; return e; }
  viewport() { return this.page?.viewportSize() || { width: 1280, height: 800 }; }
  async goto(url) {
    if (this.guardOpts().offline && leavesThisPc(url)) { this.noteOffline(url); throw Object.assign(new Error(OFFLINE_LINE), { code: 'refused', offline: true }); }
    const why = await checkUrlDeep(url, this.guard()); if (why) throw Object.assign(new Error(why), { code: 'refused' });
    const before = this.blocked.length;
    try { await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }); }
    catch (e) { if (this.blocked.length > before) { this._seenBlocked = this.blocked.length; await this.leave(); throw Object.assign(new Error(this.blocked.at(-1).why), { code: 'refused' }); } throw e; }
    await this.afterMove();
  }
  /** Leave a page that was stopped: let the browser's error page settle first, so it cannot cut into the next navigation. */
  async leave() {
    await this.page.waitForURL(/^chrome-error:/, { timeout: 2000 }).catch(() => {});
    await this.page.goto('about:blank').catch(() => {});
  }
  /** After any action: if a redirect landed somewhere private, leave it. */
  async afterMove() {
    await this.page.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => {});
    const fresh = this.blocked.length > (this._seenBlocked || 0); this._seenBlocked = this.blocked.length;
    const u = this.page.url(); const why = u === 'about:blank' ? null : (fresh && u.startsWith('chrome-error:')) ? this.blocked.at(-1).why : checkUrl(u, this.guard());
    if (why) { await this.leave(); throw Object.assign(new Error(why), { code: 'refused' }); }
    this.snap();
  }

  // ---- take over
  /** The host of the page now shown, from the browser's own address (never from a model's words). */
  host() { return hostOf(this.page?.url() || ''); }
  takeOver() { if (!this.open) throw Object.assign(new Error('The computer is not running.'), { code: 'not_running' }); this.mode = 'owner'; this.driving = 'owner'; this.ownerNotes = []; this.lastOwnerAt = Date.now(); const h = this.host(); this.step('owner', `You took over${h ? ' on ' + h : ''}. The agent is paused.`); this.onTakeOver?.(); }
  /** Owner input from the live view. fx, fy are 0..1 of the picture, mapped to the page's viewport. */
  async input(ev) {
    if (this.mode !== 'owner' && this.mode !== 'needs_owner') throw Object.assign(new Error('Press Take over first.'), { code: 'not_owner' });
    this.driving = 'owner'; this.lastOwnerAt = Date.now();
    const { width, height } = this.viewport(); const p = this.page;
    if (ev.type === 'click') {
      const x = Math.round(Math.max(0, Math.min(1, Number(ev.fx))) * width), y = Math.round(Math.max(0, Math.min(1, Number(ev.fy))) * height);
      const what = await p.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); if (!el) return ''; const t = (el.innerText || el.value || el.getAttribute('aria-label') || el.tagName).replace(/\s+/g, ' ').trim(); return t.slice(0, 60); }, [x, y]).catch(() => '');
      await p.mouse.click(x, y);
      this.ownerNotes.push(`clicked ${what ? '"' + what + '"' : 'the page'}`);
    } else if (ev.type === 'type') { const t = String(ev.text || '').slice(0, 2000); await p.keyboard.type(t); this.ownerNotes.push(`typed ${t.length} characters`); }
    else if (ev.type === 'key') { const k = String(ev.key || ''); if (!/^[A-Za-z0-9+]{1,24}$/.test(k)) throw new Error('Unknown key'); await p.keyboard.press(k); this.ownerNotes.push(`pressed ${k}`); }
    else if (ev.type === 'scroll') { await p.mouse.wheel(0, Math.max(-3000, Math.min(3000, Number(ev.dy) || 0))); this.ownerNotes.push('scrolled'); }
    else throw new Error('Unknown input');
    await p.waitForTimeout(250); await this.afterMove().catch((e) => this.step('refused', e.message));
    this.snap();
    return { ok: true, url: p.url() };
  }
  handBack() {
    if (this.mode !== 'owner' && this.mode !== 'needs_owner') throw Object.assign(new Error('You are not driving.'), { code: 'not_owner' });
    const note = this.ownerNotes.length ? `The owner ${dedupe(this.ownerNotes).join(', ')} and handed back on ${this.page?.url()}.` : `The owner looked and handed back on ${this.page?.url()}.`;
    this.mode = this.jobId ? 'agent' : 'idle'; this.driving = 'agent';
    this.step('owner', 'You handed back. ' + note.replace(/^The owner /, 'You '));
    const r = this._handBack; this._handBack = null; r?.(note);
    return note;
  }
  /** The loop waits here while the owner drives. A take-over with no input for the idle time ends the task (code 'idle');
   *  the agent is never resumed on its own. */
  waitForOwner(signal) {
    return new Promise((resolve, reject) => {
      const idleMs = Math.max(50, Number(this.ownerIdleMs?.()) || 15 * 60000);
      this.lastOwnerAt = Math.max(this.lastOwnerAt || 0, Date.now());
      let timer = null; const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); };
      const onAbort = () => { done(); this._handBack = null; reject(Object.assign(new Error('Stopped'), { code: 'aborted' })); };
      const tick = () => {
        const left = this.lastOwnerAt + idleMs - Date.now();
        if (left > 0) { timer = setTimeout(tick, Math.min(left + 5, 30000)); return; }
        done(); this._handBack = null; this.mode = 'idle'; this.driving = 'agent';
        const line = idleLine(idleMs); this.step('stopped', line);
        reject(Object.assign(new Error(line), { code: 'idle' }));
      };
      this._handBack = (note) => { done(); resolve(note); };
      signal?.addEventListener('abort', onAbort, { once: true });
      tick();
    });
  }
  /** Fill a saved login into this page's sign-in form and send it. Only for `site`, matched exactly against the page's
   *  own host, checked again right before each field. The value goes only into the fields: never into a step, an event,
   *  a log or an error. -> 'signed_in' | 'failed'. */
  async fillLogin(value, site) {
    const p = this.page; const same = () => !!site && this.host() === site;
    if (!p || !same()) return 'failed';
    try {
      await p.evaluate(snapshotScript, { start: 90000, cap: 400 }).catch(() => {});
      const f = await p.evaluate(loginFieldsScript);
      if (!f?.found || !f.pass) return 'failed';
      if (!loginTargetOk({ pageUrl: p.url(), action: f.action, site })) return 'failed';   // https only, and the form sends to the same site
      this.secretOnScreen = true; this.secretUrl = p.url();
      if (f.user && value?.username) { if (!same()) return 'failed'; await locFor(p, { ref: f.user, frame: f.framePath }).fill(String(value.username), { timeout: 5000 }); }
      if (!same()) return 'failed';
      const pass = locFor(p, { ref: f.pass, frame: f.framePath });
      await pass.fill(String(value?.password ?? ''), { timeout: 5000 });
      await pass.press('Enter', { timeout: 5000 });
    } catch { return 'failed'; }
    await p.waitForTimeout(800); await this.afterMove().catch(() => {});
    const still = await p.evaluate(loginFieldsScript).catch(() => null);
    return still?.found ? 'failed' : 'signed_in';
  }
  step(kind, text) {
    const n = (this.steps.at(-1)?.n || 0) + 1;
    const s = { n, at: new Date().toISOString(), kind, text: String(text).slice(0, 400), url: this.page?.url() ? redactUrl(this.page.url()) || null : null };
    // each step keeps the picture of the page as it was then (never a page where a saved login was filled)
    if (this.frame && !this.secretOnScreen && ['step', 'owner', 'refused', 'guard'].includes(kind)) {
      (this.shots ||= new Map()).set(n, { jpeg: this.frame, at: new Date(this.frameAt || Date.now()).toISOString() }); s.shot = true;
      if (this.shots.size > 60) this.shots.delete(this.shots.keys().next().value);
    }
    this.steps.push(s); if (this.steps.length > 200) this.steps.splice(0, this.steps.length - 200);
    this.emit(this.status());
    return s;
  }
  status() {
    return { agentId: this.agentId, open: this.open, offline: !!this.guardOpts().offline, mode: this.mode, goal: this.goal, jobId: this.jobId, url: this.page?.url() ? redactUrl(this.page.url()) || null : null, cites: this.cites || [], host: this.host() || null, browser: this.browserName, headed: this.headed, frames: this.frameNo, steps: this.steps.slice(-60), result: this.result, canOpenWindow: this.platform === 'win32', idleMinutes: Math.round(this.ownerIdleMs() / 60000) };
  }
  /** Windows: show the real window (relaunch headed on the same profile and page). */
  async setHeaded(on) {
    const url = this.page?.url();
    this.headed = !!on; await this.close(); await this.start();
    if (url && url !== 'about:blank') await this.goto(url).catch(() => {});
  }
  async close() {
    if (this._starting) await this._starting.catch(() => {});
    this._closing = this._close(); try { await this._closing; } finally { this._closing = null; }
  }
  async _close() {
    const c = this.context; this.context = null; this.page = null;
    // a page whose own script never lets go never answers this, so it gets a short limit and the close goes on
    try { await Promise.race([this.cdp?.send('Page.stopScreencast'), new Promise((r) => setTimeout(r, 2000))]); } catch {}
    this.cdp = null;
    if (c) await Promise.race([c.close().catch(() => {}), new Promise(r => setTimeout(r, 4000))]);
    const h = this.hops; this.hops = null; await h?.close();
    if (this._handBack) { const r = this._handBack; this._handBack = null; r('closed'); }
  }
}
const dedupe = (a) => { const out = []; for (const x of a) if (out.at(-1) !== x) out.push(x); return out.slice(-8); };
