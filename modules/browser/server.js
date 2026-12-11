// Module 5: Browser and Computer. Each agent has its own browser with its own profile; the owner watches and can take over.
import { Computer } from './computer.js';
import { IDLE_CHOICES } from './ui.js';
import { runLoop, shortUrl } from './agent-loop.js';
import { launchChoice } from './launch.js';
import { leavesThisPc, OFFLINE_LINE, allowedHostOf } from './guard.js';
import { captureFeeds, robotsInBrowser } from './feeds.js';
import { humanCheck, hostOf } from './page-check.js';
import { pageFactsScript } from './page-scripts.js';
import { robotsAllows } from '../network/watch.js';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';

// The cause of "no last screenshot": a computer keeps its picture in memory only, so it is gone after a restart.
// The last one is kept per agent in that agent's own profile folder (the folder launchChoice names) and read back from there.
const shotFile = (dataDir, agentId) => path.join(launchChoice({ agentId, dataDir }).userDataDir, 'last-shot.jpg');
/** Keep a computer's last picture on disk with the time it was taken. Returns true when one was kept. */
export function keepLastShot(dataDir, agentId, { frame, frameAt } = {}) {
  if (!frame?.length || !frameAt) return false;
  try { const f = shotFile(dataDir, agentId); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, frame); fs.writeFileSync(f + '.json', JSON.stringify({ at: new Date(frameAt).toISOString() })); return true; } catch { return false; }
}
/** The last kept picture { jpeg, at } or null. */
export function lastShot(dataDir, agentId) {
  try { const f = shotFile(dataDir, agentId); return { jpeg: fs.readFileSync(f), at: JSON.parse(fs.readFileSync(f + '.json', 'utf8')).at }; } catch { return null; }
}

export async function activate(ctx) {
  const computers = new Map();     // agentId -> Computer
  let deskPort = Number(process.env.APD_PORT) || 3445;
  const allowHosts = () => ctx.kv.get('allowHosts', []);
  // a take-over nobody uses ends the task after this many minutes (one of IDLE_CHOICES, kept in this module's own store)
  const idleMinutes = () => { const m = Number(ctx.kv.get('takeoverIdleMinutes', 15)); return IDLE_CHOICES.includes(m) ? m : 15; };
  const offline = () => ctx.settings.get('online') === false;   // read at every check, never cached
  const guardOpts = () => ({ allowHosts: allowHosts(), deskPort, offline: offline(), onVisit: (v) => ctx.modules.api('network')?.logVisit?.(v) });
  const refuseOffline = (url) => { if (offline() && (!url || leavesThisPc(/^[a-z]+:/i.test(url) ? url : 'https://' + url))) throw Object.assign(new Error(OFFLINE_LINE), { code: 'offline' }); };
  const emit = (st) => ctx.events.emit('browser', { agentId: st.agentId, mode: st.mode, url: st.url, steps: st.steps.slice(-1), frames: st.frames, goal: st.goal, jobId: st.jobId, open: st.open, offline: st.offline });
  const computer = (agentId) => {
    if (!computers.has(agentId)) computers.set(agentId, new Computer({ agentId, dataDir: ctx.dataDir, log: ctx.log, emit, guardOpts, ownerIdleMs: () => idleMinutes() * 60000 }));
    return computers.get(agentId);
  };
  // a picture of a page where a saved login was filled is never kept on disk
  const keep = (c) => { if (c?.frame && c.frameAt !== c._keptAt && !c.secretOnScreen) { c._keptAt = c.frameAt; keepLastShot(ctx.dataDir, c.agentId, c); } };
  const closeAll = async () => { for (const c of computers.values()) keep(c); await Promise.all([...computers.values()].map(c => c.close().catch(() => {}))); for (const c of computers.values()) { c.mode = 'idle'; c.jobId = null; } };
  const offPanic = ctx.panic.onStop(async () => { await closeAll(); return { browser: 'closed' }; });

  const ask = (r) => ctx.approval.request({ signal: ctx.panic.signal, ...r });
  const modelFor = (agentId) => (messages, signal) => ctx.model.chat({ agentId, messages, json: true, purpose: 'small', temperature: 0.1, maxTokens: 900, signal });

  /** The Agents module's one rule for naming an agent on screen. */
  const agentLine = (id) => ctx.modules.api('agents')?.displayName?.(id) || ctx.agents.get(id)?.name || 'An agent';
  /** strict: the task was asked for after the chat turn read outside content (a page, a mail, a file): the job then asks
   *  before every action, whatever the security level (the approval door's strict-job rule). */
  async function runTask({ agentId = 'operator', goal, startUrl = null, chatId = null, maxSteps = 25, model = null, strict = false }) {
    if (!goal) throw new Error('Say what the agent should do in the browser.');
    refuseOffline(startUrl);   // Offline: only a task that starts on this PC may run, and no browser is started otherwise
    const c = computer(agentId);
    if (c.jobId && ctx.jobs.get(c.jobId)?.status === 'running') throw Object.assign(new Error(`${agentLine(agentId)} is already busy in the browser. Stop that task first.`), { code: 'busy' });
    const name = agentLine(agentId);
    const cardId = 'browser-' + Date.now().toString(36);
    return ctx.jobs.start({
      kind: 'browser.task', title: `${name} in the browser: ${String(goal).slice(0, 70)}`, agentId, chatId, input: { goal, startUrl }, ...(strict === true ? { strictApprovals: true } : {}),
      async run(job) {
        const card = (status, detail, progress) => job.card({ kind: 'progress', id: cardId, title: `${name} is using the browser`, detail, progress, status, actions: [{ label: 'Watch', go: `#/agents/${agentId}/computer` }] });
        c.goal = goal; c.jobId = job.id; c.result = null; c.steps = []; c.shots = new Map(); c.cites = []; c.mode = 'agent'; c.driving = 'agent';
        c.approveNav = async (url) => (await ask({ agentId, jobId: job.id, chatId, action: 'browser.open', title: `Open ${shortUrl(url)}`, payload: { url } })).ok;
        const onStop = () => c.close();
        job.signal.addEventListener('abort', onStop, { once: true });
        card('running', 'Starting the browser', 0.02);
        c.onModeChange = null;
        const prevTake = c.takeOver.bind(c), prevBack = c.handBack.bind(c);
        c.takeOver = () => { prevTake(); job.waiting('You are driving the browser'); card('waiting', 'You are driving', null); };
        c.handBack = () => { const n = prevBack(); job.resumed('Running again'); card('running', 'Running again', null); return n; };
        try {
          await c.start();
          c.step('step', `Started ${c.browserName} with ${name}'s own profile`);
          const out = await runLoop(c, {
            goal, startUrl, maxSteps, signal: job.signal,
            model: model || modelFor(agentId),
            approveAct: async () => (await ask({ agentId, jobId: job.id, chatId, action: 'browser.act', title: `${name} acts in the browser`, detail: String(goal).slice(0, 160), payload: { goal: String(goal).slice(0, 300) } })).ok,
            onStep: (kind, text) => { const s = c.step(kind, text); if (kind === 'owner' && c.mode === 'needs_owner') { job.waiting(text); card('waiting', text, null); } return s; },
            onProgress: (line, p) => { job.progress(p ?? null, line); card('running', line, p ?? null); },
            savedLogin: (host) => fillSaved(c, { host, agentId, jobId: job.id, chatId, strict }),
          });
          c.result = out.result; c.cites = (out.cites || []).filter(x => c.shots?.has(x.n)).map(x => x.n); c.mode = 'idle';
          const notChecked = out.missing?.length || 0;
          c.step('done', out.limit ? 'Stopped at the step limit.' : notChecked ? `Finished, but ${notChecked} part${notChecked === 1 ? '' : 's'} of the task could not be found: ${out.missing.join('; ').slice(0, 200)}.` : 'Finished.');
          const sources = out.visited.filter(u => /^https?:/.test(u));
          job.card({ kind: 'progress', id: cardId, title: notChecked ? `${name} finished part of the task in the browser` : `${name} finished in the browser`, detail: `${out.steps} step${out.steps === 1 ? '' : 's'}, ${sources.length} page${sources.length === 1 ? '' : 's'}${notChecked ? `, ${notChecked} part${notChecked === 1 ? '' : 's'} not checked` : ''}`, progress: 1, status: 'done', actions: [{ label: 'Watch', go: `#/agents/${agentId}/computer` }] });
          job.card({ kind: 'text', text: `**What ${name} found in the browser** (${out.labels.join(', ') || 'model'})\n\n${out.result}` });
          if (sources.length) job.card({ kind: 'sources', items: sources.slice(0, 20).map((u, i) => ({ n: i + 1, title: shortUrl(u), url: u })) });
          return { result: out.result, steps: out.steps, pages: sources, cites: out.cites || [], labels: out.labels, modelCalls: out.modelCalls, frames: c.frameNo, limit: !!out.limit, complete: !!out.complete, checked: !!out.checked, missing: out.missing || [], parts: out.parts || null };
        } catch (e) {
          c.mode = 'idle';
          if (e.code === 'idle') { card('stopped', e.message, null); throw e; }
          if (job.signal.aborted || e.code === 'aborted') { c.step('stopped', 'Stopped.'); card('stopped', 'Stopped', null); throw Object.assign(new Error('Stopped'), { code: 'aborted' }); }
          c.step('failed', e.message); card('failed', e.message, null); throw e;
        } finally {
          c.takeOver = prevTake; c.handBack = prevBack; c.approveNav = null; keep(c);
          job.signal.removeEventListener('abort', onStop);
          if (c.jobId === job.id) c.jobId = null;
        }
      },
    });
  }

  /** A saved login for exactly this host: ask once for the site (action login), then the desk fills it itself. A strict
   *  job, or any job at the Strict level, asks every time. -> 'signed_in' | 'failed' | null (no saved login, locked, or no yes: hand over as before).
   *  On a remembered site the Vault types through fillWith with a one-time token, so no other module gets the value. */
  async function fillSaved(c, { host, agentId, jobId, chatId, strict }) {
    const vault = ctx.modules.api('vault');
    const m = vault?.matchLogin?.(host); if (!m) return null;
    if (m.locked) { c.step('owner', `Your saved login for ${host} is locked in the Vault. Unlock it, or take over to sign in.`); return null; }
    const strictLevel = ctx.settings.get('security.level') === 'strict';
    const askEach = strict || strictLevel;   // Strict never carries a yes forward
    if (!askEach && vault.fillAllowed(m.site) && vault.fillRemembered) {
      if (c.host() !== m.site) return 'failed';
      const token = crypto.randomBytes(16).toString('hex'); fills.set(token, { c, site: m.site });
      try { return await vault.fillRemembered(m.id, token); } finally { fills.delete(token); }
    }
    const d = await ask({ agentId, jobId, chatId, action: 'login', title: `Fill your saved login for ${m.site}?`, detail: strictLevel ? 'The desk fills it on this site this once. At the Strict level it asks every time.' : strict ? 'After a yes the desk fills it on this site by itself in later tasks; a strict task asks every time. Take it back in the Vault.' : 'After a yes the desk fills it on this site by itself. Take it back in the Vault.', payload: { site: m.site, loginId: m.id } });
    if (!d.ok) return null;
    if (c.host() !== m.site) return 'failed';   // the page moved while the owner was asked
    let value = null;
    try { value = vault.fillLogin(m.id, d.id); } catch { return null; }
    try { return await c.fillLogin(value, m.site); } finally { value = null; }
  }
  const fills = new Map();   // one-time token -> { c, site } for a fill fillSaved started
  /** Only for the Vault, inside a fill fillSaved started: type the saved value on that computer. */
  async function fillWith(token, value, site) {
    const f = fills.get(String(token || '')); fills.delete(String(token || ''));
    if (!f || f.site !== site) return 'failed';
    return f.c.fillLogin(value, site);
  }

  let readChain = Promise.resolve();   // one page read at a time (readPage)
  const READ_LIMIT_MS = 45000;          // longer than the 30 s page load; a read that takes longer lets go of its tab
  /** A page that needs a real browser (plain fetch got nothing). Opens, reads, closes the tab. */
  async function readPage(url, { agentId = 'reader', signal } = {}) {
    refuseOffline(url);
    const d = await ask({ agentId, action: 'browser.open', title: `Read ${shortUrl(url)}`, payload: { url } });
    if (!d.ok) throw Object.assign(new Error('You did not allow opening this page.'), { code: 'denied' });
    // every read shares the one '_reader' tab: reads run one after the other, so a read never gets another page's words
    const run = readChain.then(() => readLimited(url, signal));
    readChain = run.catch(() => {});
    return run;
  }
  readPage.humanCheck = true;   // this door answers { url, blocked: 'human-check', hint } for a real check (contracts/MODULES.md)
  /** One read with one time limit; the caller's stop also ends it. A read that fails, stops or runs out of time closes
   *  the reader tab (one with no readable text has already left it), so a page that keeps its tab busy cannot hold
   *  every later read in the queue. */
  async function readLimited(url, signal) {
    let timer = null; let onAbort = null;
    const end = new Promise((_, no) => {
      timer = setTimeout(() => no(Object.assign(new Error('The page took too long to read.'), { code: 'timeout' })), READ_LIMIT_MS);
      onAbort = () => no(Object.assign(new Error('Stopped'), { code: 'aborted' }));
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    try { return await Promise.race([readOne(url, signal), end]); }
    catch (e) {
      // the browser closes the tab even when its page never lets go; Computer.close() first asks that page to stop its
      // live view, which a busy page never answers, so the tab is closed straight away and then the computer
      const c = computers.get('_reader'); const wait = (p) => Promise.race([p, new Promise((r) => setTimeout(r, 5000))]);
      if (c && e.code !== 'empty') { await wait(c.context?.close().catch(() => {})); await wait(c.close().catch(() => {})); }
      throw e;
    }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
  async function readOne(url, signal) {
    if (signal?.aborted) throw Object.assign(new Error('Stopped'), { code: 'aborted' });
    const c = computer('_reader');
    await c.start();
    if (signal?.aborted) throw Object.assign(new Error('Stopped'), { code: 'aborted' });
    await c.goto(url);
    await c.page.waitForTimeout(800);
    // the check facts and the words in one read of one document, so a page that moves on to a check page between two
    // reads cannot hand over the check page's words; a read that fails is not a page that passed (fails closed)
    const got = await c.page.evaluate(`(() => { const facts = (${pageFactsScript})(); const root = document.querySelector('main, article, #content, [role="main"]') || document.body;
      return { facts, url: location.href, title: document.title, text: String(root?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').slice(0, 60000) }; })()`).catch(() => null);
    if (!got?.facts) {
      await c.page.goto('about:blank').catch(() => {});
      throw Object.assign(new Error('The page had no readable text.'), { code: 'empty' });
    }
    // a real check that you are a person, by the page's own markers: handed to the person; nothing of the page is given back
    if (humanCheck(got.facts)) {
      const finalUrl = got.url; const hint = `${hostOf(finalUrl) || 'This site'} shows a check that you are a person. Open the page yourself; the desk does not answer it.`;
      c.step('owner', hint);
      await c.page.goto('about:blank').catch(() => {});
      return { url: finalUrl, blocked: 'human-check', hint };
    }
    await c.page.goto('about:blank').catch(() => {});
    return { url: got.url, title: got.title, text: got.text };
  }

  /** Find the feed (for Tables): open the page once in the feed finder's own browser profile, never the owner's, and
   *  return the same-site JSON lists it loaded. Requests with a cookie or a sign-in header, or that answered 401 or 403,
   *  are skipped and never kept; addresses and samples are redacted. owner: true when the owner pressed for it;
   *  otherwise the owner is asked first. -> { ok, feeds: [{ address, bytes, listPath, fields, sample, pages }], refused } */
  let feedBusy = null;
  async function findFeeds({ url, owner = false } = {}) {
    let u; try { u = new URL(String(url || '')); } catch { return { ok: false, feeds: [], refused: 'That is not a web address.' }; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return { ok: false, feeds: [], refused: 'Only plain http and https addresses can be read.' };
    if (offline()) return { ok: false, feeds: [], refused: OFFLINE_LINE };
    if (owner !== true) {
      const d = await ask({ agentId: '_feeds', action: 'browser.open', title: `Look for data feeds on ${shortUrl(u.href)}`, payload: { url: u.href } });
      if (!d.ok) return { ok: false, feeds: [], refused: 'You did not allow opening this page.' };
    }
    while (feedBusy) await feedBusy.catch(() => {});   // one look at a time
    const c = computer('_feeds');
    feedBusy = (async () => {
      try { return await captureFeeds(c, u.href, { robots: (x) => robotsInBrowser(c, x, robotsAllows) }); }
      finally { await c.close().catch(() => {}); }
    })();
    try { return await feedBusy; } finally { feedBusy = null; }
  }

  const status = (agentId) => computers.get(agentId)?.status() || { agentId, open: false, offline: offline(), mode: 'idle', steps: [], frames: 0, canOpenWindow: process.platform === 'win32', idleMinutes: idleMinutes() };

  // ---- routes (the live view)
  const port = (req) => { const p = req?.socket?.localPort; if (p) deskPort = p; };
  const ownerOnly = (res, owner) => { if (!owner) { ctx.json(res, { error: 'Only the owner at this desk can do that.' }, 403); return false; } return true; };
  ctx.route('GET', '/info', (req, res) => { port(req); const c = launchChoice({ agentId: 'x', dataDir: ctx.dataDir }); ctx.json(res, { browser: c.ok ? c.browser : null, error: c.ok ? null : c.error, allowHosts: allowHosts(), takeoverIdleMinutes: idleMinutes(), takeoverIdleChoices: IDLE_CHOICES }); });
  ctx.route('GET', '/:agentId/status', (req, res, { params }) => { port(req); ctx.json(res, status(params.agentId)); });
  ctx.route('GET', '/:agentId/frame', (req, res, { params, query, owner }) => {
    if (!ownerOnly(res, owner)) return;
    const c = computers.get(params.agentId);
    if (!c?.frame || Number(query.after || -1) >= c.frameNo) { res.writeHead(204, { 'cache-control': 'no-store', 'x-frame': String(c?.frameNo || 0) }); return res.end(); }
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-frame': String(c.frameNo) }); res.end(c.frame);
  });
  ctx.route('GET', '/:agentId/last-shot', (req, res, { params, owner }) => {
    if (!ownerOnly(res, owner)) return;
    const c = computers.get(params.agentId);
    const s = c?.frame && c.frameAt ? { jpeg: c.frame, at: new Date(c.frameAt).toISOString() } : lastShot(ctx.dataDir, params.agentId);
    if (!s) { res.writeHead(204, { 'cache-control': 'no-store' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-taken': s.at }); res.end(s.jpeg);
  });
  // the picture kept with one numbered step of the current or last task
  ctx.route('GET', '/:agentId/shot/:n', (req, res, { params, owner }) => {
    if (!ownerOnly(res, owner)) return;
    const s = computers.get(params.agentId)?.shots?.get(Number(params.n));
    if (!s) { res.writeHead(204, { 'cache-control': 'no-store' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-taken': s.at }); res.end(s.jpeg);
  });
  ctx.route('POST', '/:agentId/takeover', async (req, res, { params, owner }) => { if (!ownerOnly(res, owner)) return; const c = computer(params.agentId); if (!c.open) await c.start(); c.takeOver(); await c.snap(); ctx.json(res, c.status()); });
  ctx.route('POST', '/:agentId/handback', (req, res, { params, owner }) => { if (!ownerOnly(res, owner)) return; const c = computer(params.agentId); const note = c.handBack(); keep(c); ctx.json(res, { ...c.status(), note }); });
  ctx.route('POST', '/:agentId/input', async (req, res, { params, body, owner }) => { if (!ownerOnly(res, owner)) return; try { ctx.json(res, await computer(params.agentId).input(body || {})); } catch (e) { ctx.json(res, { error: e.message }, e.code === 'not_owner' ? 409 : 400); } });
  ctx.route('POST', '/:agentId/stop', async (req, res, { params, owner }) => { if (!ownerOnly(res, owner)) return; const c = computers.get(params.agentId); if (c?.jobId) ctx.jobs.stop(c.jobId, 'Stopped by owner'); keep(c); await c?.close(); if (c) c.mode = 'idle'; ctx.json(res, status(params.agentId)); });
  ctx.route('POST', '/:agentId/window', async (req, res, { params, body, owner }) => { if (!ownerOnly(res, owner)) return; if (process.platform !== 'win32') return ctx.json(res, { error: 'The real window is offered on the Windows PC only.' }, 409); const c = computer(params.agentId); await c.setHeaded(!!body?.on); ctx.json(res, c.status()); });
  ctx.route('POST', '/:agentId/task', async (req, res, { params, body, owner }) => { if (!ownerOnly(res, owner)) return; port(req); try { const j = await runTask({ agentId: params.agentId, goal: body?.goal, startUrl: body?.startUrl || null, chatId: body?.chatId || null }); ctx.json(res, j); } catch (e) { ctx.json(res, { error: e.message }, 409); } });
  ctx.route('POST', '/takeover-idle', (req, res, { body, owner }) => {
    if (!ownerOnly(res, owner)) return;
    const m = typeof body?.minutes === 'number' || typeof body?.minutes === 'string' ? Number(body.minutes) : NaN;
    if (!IDLE_CHOICES.includes(m)) return ctx.json(res, { error: 'Choose 5, 15, 30 or 60 minutes.' }, 400);
    ctx.kv.set('takeoverIdleMinutes', m); ctx.json(res, { minutes: m });
  });
  ctx.route('POST', '/allow-host', (req, res, { body, owner }) => {
    if (!ownerOnly(res, owner)) return;
    // The address is read the way the browser guard reads it, so what is listed is what the guard lets through. An entry
    // already in the list is removed as it is written, so an old broken entry can still be taken out.
    const raw = String(body?.host || '').trim(); const now = allowHosts();
    if (body?.allow === false) {
      const h = now.includes(raw) ? raw : allowedHostOf(raw).host;
      if (!h || !now.includes(h)) return ctx.json(res, { error: 'That address is not in the list.' }, 404);
      const list = now.filter(x => x !== h); ctx.kv.set('allowHosts', list); return ctx.json(res, { allowHosts: list });
    }
    const { host: h, error } = allowedHostOf(raw);
    if (!h) return ctx.json(res, { error }, 400);
    const list = [...now.filter(x => x !== h), h]; ctx.kv.set('allowHosts', list); ctx.json(res, { allowHosts: list, host: h });
  });

  ctx.tool({
    name: 'browser_task',
    description: 'Give an agent a task to do in its own web browser (several steps on real websites: open pages, click, search, read). Read-only research works best. Returns at once with a job; the owner can watch it on the agent\'s Computer tab.',
    parameters: { type: 'object', properties: { goal: { type: 'string', description: 'What to do and what to report back' }, startUrl: { type: 'string', description: 'Optional first page' }, agentId: { type: 'string', description: 'Which agent; default operator' } }, required: ['goal'] },
    async run(args, call) {
      const agentId = args.agentId || 'operator';
      const job = await runTask({ agentId, goal: args.goal, startUrl: args.startUrl, chatId: call.chatId, strict: call.outside === true });
      return { started: true, jobId: job.id, note: `${agentLine(agentId)} is working in the browser. Watch it on the agent's Computer tab.`, cards: [{ kind: 'actions', actions: [{ label: 'Watch', go: `#/agents/${agentId}/computer` }] }] };
    },
  });
  ctx.expose({ runTask, readPage, findFeeds, status, fillWith, humanCheck: true, computers: () => [...computers.keys()] });
  return { async deactivate() { offPanic?.(); await closeAll(); } };
}
