// Your company (module 42): set-up, a look-up of the company, its competitors and its market, and the company file.
// One job per look-up, seen and stopped in Tasks. Every finding waits for Keep or Drop; nothing is saved before Keep.
import { SQL, GROUP_TITLES, DOC_PATH, findingsStore } from './findings.js';
import { learnPart } from './learn.js';
import { doors, findSite, siteStep, competitorStep, marketStep, aboutFrom, modelsInOrder, onlineModels, STEP_TITLES, BUDGET_WORDS, GROUPS, STEPS, countryName } from './research.js';

const now = () => new Date().toISOString();
const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const J = (x, f) => { try { return x ? JSON.parse(x) : f; } catch { return f; } };
const fail = (code, message, status = 409) => Object.assign(new Error(message), { code, status });
const isStop = (e, signal) => signal?.aborted || ['aborted', 'halted'].includes(e?.code) || e?.name === 'AbortError';
const count = (k, one, many = one + 's') => `${k} ${k === 1 ? one : many}`;

export const LINES = {
  offline: 'The desk is offline, so it cannot read web pages. Switch Online on in the top bar, then press Research my company again.',
  halted: 'Everything is stopped. Press Resume in the top bar first, then press Research my company again.',
  nomodel: 'No model is ready: there is no model on this PC and no free model is switched on. Get one on the Models page, then come back.',
  noname: 'Write your company name in step 1 first, and save it.',
  running: 'A look-up is running already. Watch it below, or stop it first.',
  marketGone: 'The online model you chose for this step cannot be used now, so it went back to the usual order.',
  marketHosts: 'The hosts behind the online model you chose have changed since you chose it, so it was not used: the usual order wrote the market lines. Choose it again in step 2 to use it.',
  marketNone: 'No online model can be used now: no free model is switched on, and paid models are off. The market step stays on this PC.',
  marketOffline: 'The desk is offline, so no online model can be used. Your choice is kept and comes back when you switch Online on.',
  marketPick: 'Pick one of the online models shown, or the model on this PC.',
  stepHosts: 'The hosts behind the online model you chose have changed since you chose it, so it was not used. Choose it again in step 2 to use it.',
  held: 'Held: there is no model on this PC, and no online model has your yes for this step. Choose one in step 2 after reading what it sends.',
  owner: 'Only the owner can say yes to this, at this desk.',
  badStep: 'Pick one of the three look-up steps.',
};
// What each step really puts in its requests. The market step: the question (what you sell, your country) and the pages read
// (address, title, text); not the company name, not its site, not the Researcher's standing instructions (left out for an
// online model). The site step sends the company name, the site address and its pages (the company brief and the profile ask with them).
// The competitor step sends what is sold with the pages read; when that is not known, the name and country in its place.
const SENDS = {
  site: ['own-site', 'your company name, your website address, and the addresses and text of your own pages read'],
  competitors: ['competitors', 'what you sell (when it is not known, your company name and country), and the addresses and text of the pages read'],
  market: ['market', 'what you sell, your country, and the addresses and text of the pages read'],
};
/** What the owner reads before an online model works in one look-up step: exactly what that step puts in its requests. */
export const stepSent = (step, label, hosts = []) => `For the ${SENDS[step][0]} step, ${SENDS[step][1]} are sent to ${label}${hosts.length ? ` (the hosts behind it: ${hosts.join(', ')})` : ''}. This is your decision.`;
export const marketSent = (label, hosts = []) => stepSent('market', label, hosts);

export async function activate(ctx) {
  ctx.db.migrate(1, SQL);
  ctx.db.run("UPDATE m_company_runs SET status = 'interrupted' WHERE status = 'running'");   // a look-up is not resumed after a restart
  const store = findingsStore(ctx);
  const emit = (change) => ctx.events.emit('company', { change });
  const runOut = (r) => r && { id: r.id, jobId: r.job_id, status: r.status, name: r.name, site: r.site, country: r.country, steps: J(r.steps, []), candidates: J(r.candidates, null), note: r.note || '', created: r.created, updated: r.updated };
  const lastRun = () => runOut(ctx.db.get('SELECT * FROM m_company_runs ORDER BY created DESC, rowid DESC LIMIT 1'));
  const saveRun = (id, patch) => { const sets = Object.keys(patch); ctx.db.run(`UPDATE m_company_runs SET ${sets.map((k) => k + ' = ?').join(', ')}, updated = ? WHERE id = ?`, ...sets.map((k) => (['steps', 'candidates', 'log'].includes(k) ? JSON.stringify(patch[k]) : patch[k])), now(), id); emit('run'); };
  const settingsNow = () => ({ name: String(ctx.settings.get('companyName') || ''), site: String(ctx.settings.get('business.site') || ''), country: String(ctx.settings.get('country') || ''), about: String(ctx.settings.get('business.about') || '') });

  // ---- who works in each look-up step: the model on this PC (the default) or one online model the owner chose after reading
  // what that step sends. kv 'stepModel' { site, competitors, market }; an older 'marketModel' is read once as the market step.
  // With no model on this PC a step without his yes is held: no online model gets his text in its place.
  const savedAll = () => {
    const all = ctx.kv.get('stepModel', null); if (all && typeof all === 'object') return all;
    const old = ctx.kv.get('marketModel', null); if (!old || typeof old !== 'object') return {};
    const moved = { market: old }; ctx.kv.set('stepModel', moved); return moved;
  };
  const stepSaved = (step) => { const c = savedAll()[step]; return c && typeof c === 'object' ? c : { where: 'pc', at: null }; };
  /** -> { pick, gone, why }: the chosen online model while it can still be used; gone when it was chosen but cannot be used now
   *  (why 'offline', 'hosts' when a host behind it was switched on after the owner's yes, 'changed' when the words the step
   *  sends are not the ones he read, else 'gone'). */
  async function stepPick(step, list = null) {
    const c = stepSaved(step); if (c.where !== 'online') return { pick: null, gone: false, why: null };
    if (ctx.settings.get('online') === false) return { pick: null, gone: true, why: 'offline' };
    const m = (list || (await onlineModels(ctx))).find((x) => x.key === c.key);
    if (!m) return { pick: null, gone: true, why: 'gone' };
    const yes = new Set(Array.isArray(c.hosts) ? c.hosts : []);
    if (m.hosts.some((h) => !yes.has(h))) return { pick: null, gone: true, why: 'hosts' };
    // the yes was for the words he read: when what the step sends has changed since, it needs a new yes (an older entry
    // without the words, from 'marketModel', stays honoured)
    if (c.sent != null && c.sent !== stepSent(step, m.label, m.hosts)) return { pick: null, gone: true, why: 'changed' };
    return { pick: { provider: m.provider, model: m.model, label: m.label }, gone: false, why: null };
  }
  async function stepView(step, list, order) {
    const c = stepSaved(step); const { gone, why } = await stepPick(step, list);
    const local = order.some((m) => m.why === 'local');
    // a model on this PC (here), or only a node on the owner's network: the files step says which
    const here = order.some((m) => m.why === 'local' && !String(m.provider).startsWith('lan:'));
    const offline = ctx.settings.get('online') === false; const online = c.where === 'online' && !gone;
    return { step, where: online ? 'online' : 'pc', chosen: c.where === 'online' ? { key: c.key, label: c.label } : null, at: c.at || null, gone, goneWhy: why,
      local, here, held: !local && !online,
      choices: list.map((m) => ({ key: m.key, label: m.label, paid: m.why === 'paid', sent: stepSent(step, m.label, m.hosts) })), none: offline ? LINES.marketOffline : list.length ? '' : LINES.marketNone };
  }
  async function stepsView() {
    const list = await onlineModels(ctx); const order = await modelsInOrder(ctx);
    return Object.fromEntries(await Promise.all(STEPS.map(async (st) => [st, await stepView(st, list, order)])));
  }
  /** The owner's choice for one step. An online model is stored only with the exact sentence he was shown (body.sent): a
   *  bare confirmed:true is answered 409 with that sentence, and the stored yes records it. Owner-only (the route). */
  async function setStep(body) {
    const step = body?.step == null ? 'market' : String(body.step);
    if (!STEPS.includes(step)) throw fail('step', LINES.badStep, 400);
    const all = savedAll(); const name = STEP_TITLES[step].replace(/^Your /, 'your ');
    if (body?.where === 'pc') {
      ctx.kv.set('stepModel', { ...all, [step]: { where: 'pc', at: now() } }); ctx.activity(`Your company: ${name} uses the model on this PC again`); emit('market');
      const steps = await stepsView();
      return { steps, market: steps.market, said: steps[step].local ? `${STEP_TITLES[step]} uses the model on this PC again.` : `${STEP_TITLES[step]} is held until there is a model on this PC or you choose an online one.` };
    }
    const m = (await onlineModels(ctx)).find((x) => x.key === body?.key);
    if (!m) throw fail('market_pick', LINES.marketPick, 400);
    const sent = stepSent(step, m.label, m.hosts);
    if (body?.sent !== sent) throw Object.assign(fail('confirm', sent), { sent, step });
    ctx.kv.set('stepModel', { ...all, [step]: { where: 'online', key: m.key, label: m.label, hosts: m.hosts, sent, at: now() } });   // the yes covers these hosts only
    ctx.activity(`Your company: ${name} now uses ${m.label}`, `Chosen by the owner after reading: ${sent}`);
    emit('market');
    const steps = await stepsView();
    return { steps, market: steps.market, said: `${STEP_TITLES[step]} now uses ${m.label}. Every line is still checked against its page.` };
  }

  /** Start one look-up. site '' and noSite false: the desk looks for the site and asks (it never guesses one). */
  async function start({ noSite = false } = {}) {
    if (ctx.settings.get('online') === false) throw fail('offline', LINES.offline);
    if (ctx.panic.halted) throw fail('halted', LINES.halted);
    const s = settingsNow();
    if (!s.name && !s.site) throw fail('noname', LINES.noname, 400);
    if (!(await modelsInOrder(ctx)).length) throw fail('nomodel', LINES.nomodel);
    // checked after the last await before the INSERT, so two presses at once start one look-up; a run saved a moment ago has no job yet
    const r0 = lastRun(); if (r0?.status === 'running' && (!r0.jobId || ctx.jobs.get(r0.jobId)?.status === 'running')) throw fail('running', LINES.running);
    // the owner's choice for each step, as it stands when the look-up starts; with no model on this PC a step without his yes is held
    const order0 = await modelsInOrder(ctx); const local = order0.some((m) => m.why === 'local'); const list0 = await onlineModels(ctx);
    const picks = Object.fromEntries(await Promise.all(STEPS.map(async (st) => [st, await stepPick(st, list0)])));
    const ids = s.site ? ['site', 'competitors', 'market'] : noSite ? ['competitors', 'market'] : ['find'];
    const steps = ids.map((id) => ({ id, title: STEP_TITLES[id], budget: BUDGET_WORDS[id], status: 'waiting', line: 'Waiting', ms: null, used: null, found: null, dropped: null }));
    const id = rid('cr_'); const log = [];
    ctx.db.run('INSERT INTO m_company_runs (id, status, name, site, country, steps, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, 'running', s.name, s.site, s.country, JSON.stringify(steps), now(), now());
    let job;
    try { job = await ctx.jobs.start({ kind: 'company.research', title: 'Looking up your company', agentId: ctx.agents.get('scout') ? 'scout' : undefined, input: { runId: id },
      async run(j) {
        const set = (i, patch) => { Object.assign(steps[i], patch); saveRun(id, { steps }); };
        const d = doors(ctx, { signal: j.signal, record: (x) => { if (log.length < 600) log.push({ at: now(), ...x }); } });
        let about = s.about; let ended = 'done'; let note = ''; let rivals = []; let siteRead = null;
        // what is sold not known: the next steps search with the company name and country, and their lines say why
        const byName = () => (about ? '' : siteRead === false ? 'Your own site could not be read, so the search used your company name and country.'
          : siteRead ? 'What you sell was not found on your own site, so the search used your company name and country.' : 'No site of yours was read, so the search used your company name and country.');
        try {
          for (let i = 0; i < steps.length; i++) {
            const st = steps[i]; const t0 = Date.now();
            const onStep = (detail) => { j.throwIfStopped(); j.progress((i + 0.5) / steps.length, `${st.title}: ${detail}`); set(i, { line: detail }); };
            set(i, { status: 'running', line: 'Starting' }); j.progress(i / steps.length, `${st.title}: starting`);
            try {
              if (st.id === 'find') {
                const candidates = await findSite(ctx, d, { name: s.name, country: s.country, signal: j.signal });
                set(i, { status: 'done', line: candidates.length ? `${count(candidates.length, 'site')} found. Pick yours below, or none.` : 'No site was found for your name.', ms: Date.now() - t0 });
                saveRun(id, { candidates }); ended = 'needs_site'; break;
              }
              let r;
              if (picks[st.id] && !picks[st.id].pick && !local) { set(i, { status: 'held', line: [LINES.held, picks[st.id].gone ? goneLine(st.id, picks[st.id].why) : ''].filter(Boolean).join(' '), ms: 0 }); continue; }
              const pick = picks[st.id]?.pick || null;
              if (st.id === 'site') { r = await siteStep(ctx, d, { name: s.name, site: s.site, country: s.country, signal: j.signal, onStep, pick }); siteRead = r.siteRead; if (!about) about = aboutFrom(r.findings, s.name); }
              else if (!about && !s.name) { set(i, { status: 'skipped', line: 'Skipped: what you sell is not known yet. Write it in What you do, or keep a line from your own site.', ms: 0 }); continue; }
              else if (st.id === 'competitors') { r = await competitorStep(ctx, d, { name: s.name, site: s.site, about, country: s.country, signal: j.signal, onStep, byName: byName(), pick }); rivals = r.findings.filter((f) => f.kind === 'competitor').map((f) => f.data?.name); }
              else r = await marketStep(ctx, d, { about, country: s.country, signal: j.signal, onStep, rivals, pick, name: s.name, byName: byName() });
              j.throwIfStopped();   // a step that returned because it was stopped is "Stopped", never "nothing found"
              store.propose(r.findings, { runId: id, replace: true });
              const used = d.forStep ? r.used : null;
              const found = r.findings.length;
              set(i, { status: 'done', ms: Date.now() - t0, used, found, dropped: r.dropped ?? 0,
                line: [found ? `${count(found, 'finding')} ${found === 1 ? 'waits' : 'wait'} for you below.` : 'Nothing could be checked on its page, so nothing is shown.', r.note,
                  picks[st.id]?.gone ? goneLine(st.id, picks[st.id].why) : '', r.answered?.length ? `Lines written by ${r.answered.join(' and ')}.` : ''].filter(Boolean).join(' ') });
            } catch (e) {
              if (isStop(e, j.signal)) throw e;
              if (e.code === 'offline') { note = LINES.offline; set(i, { status: 'failed', line: LINES.offline, ms: Date.now() - t0 }); ended = 'failed'; break; }
              ctx.log('company step failed', st.id, e?.message || e);
              set(i, { status: 'failed', ms: Date.now() - t0, line: e.code === 'nomodel' ? LINES.nomodel : `It did not finish: ${ctx.plainFailure(e).line}` });
            }
          }
          saveRun(id, { status: ended, note, log });
          return { runId: id, status: ended };
        } catch (e) {
          for (const st of steps) if (['waiting', 'running'].includes(st.status)) Object.assign(st, { status: 'stopped', line: 'Stopped' });
          saveRun(id, { status: 'stopped', steps, log });
          throw e;
        }
      } });
    } catch (e) { saveRun(id, { status: 'failed', note: 'The look-up did not start.' }); throw e; }
    saveRun(id, { job_id: job.id });
    return { runId: id, jobId: job.id };
  }

  const goneLine = (step, why) => (why === 'hosts' ? (step === 'market' ? LINES.marketHosts : LINES.stepHosts) : LINES.marketGone);
  const owner = (res, ok) => { if (!ok) { ctx.json(res, { error: 'Only the owner at this desk can do this.' }, 403); return false; } return true; };
  const answer = async (res, fn) => { try { ctx.json(res, await fn()); } catch (e) { ctx.json(res, { error: e.message, code: e.code || null, ...(e.ask ? { ask: e.ask } : {}) }, e.status || 400); } };
  const learn = learnPart(ctx, store, { owner, answer });
  const view = async () => {
    const waiting = store.list({ state: 'new' });
    const groups = [...new Set([...Object.keys(GROUP_TITLES), ...waiting.map((f) => f.group)])].map((g) => ({ id: g, title: GROUP_TITLES[g] || g, findings: waiting.filter((f) => f.group === g) }));
    return { settings: settingsNow(), countryName: countryName(ctx.settings.get('country')), run: lastRun(), groups, kept: store.list({ state: 'kept' }), doc: { path: DOC_PATH, ...store.docState() },
      budgets: BUDGET_WORDS, online: ctx.settings.get('online') !== false, halted: !!ctx.panic.halted, modelReady: (await modelsInOrder(ctx)).length > 0, ...(await (async () => { const steps = await stepsView(); return { steps, market: steps.market }; })()),
      watch: { count: watchList().length, playbook: !!ctx.modules.api('playbooks') }, ...learn.view() };
  };
  /** The competitors kept now, for the weekly competitor watch: each name, its own site as kept (or none), and the page that
   *  named it with the day it was read. Read again each time, so a competitor removed here leaves the watch list. */
  function watchList() {
    const list = store.list({ state: 'kept' }).filter((f) => f.kind === 'competitor' && f.data?.name)
      .map((f) => ({ name: String(f.data.name).normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 120), site: String(f.data.site || '').replace(/[^\w.-]/g, '').slice(0, 120), source: /^https?:\/\//i.test(String(f.url || '')) ? String(f.url).slice(0, 300) : '', readOn: f.readOn || '' }));
    // one line per competitor, kept from more than one look-up or not: the first kept, or the first with its own site
    const byName = new Map();
    for (const c of list) { const k = c.name.toLowerCase(); const cur = byName.get(k); if (!cur || (!cur.site && c.site)) byName.set(k, c); }
    return [...byName.values()];
  }
  /** The watch list as the playbook's Competitors box takes it: one per line, a name, its site, and where it was found. */
  const watchText = () => watchList().map((c) => [c.name, c.site].filter(Boolean).join(', ') + (c.source ? ` (found on ${c.source}${c.readOn ? ', read ' + c.readOn : ''})` : '')).join('\n');
  /** What waits for the owner (contracts/MODULES.md, waiting()): each finding not yet kept or dropped, newest first, at most
   *  20, with Keep and Drop through this module's own routes. A profile line has no Keep here: it needs the "What you do"
   *  text the owner sees and edits on this page, so the item opens the page. A rule (kept as a standing instruction for every
   *  agent), a line with a label (a warning or "not checked") and a line the desk could not check are Drop-only here too:
   *  their label is read on the page before Keep. Nothing in it sends to a person. */
  function waiting() {
    const at = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : 0; };
    const path = (id, what) => `/api/m/company/findings/${encodeURIComponent(id)}/${what}`;
    return store.list({ state: 'new' }).reverse().slice(0, 20).map((f) => ({
      id: f.id, kind: 'finding', title: String(f.line).replace(/\s+/g, ' ').trim().slice(0, 160), place: '#/company', at: at(f.created),
      actions: [f.kind === 'profile' || f.kind === 'rule' || f.label || !f.checked ? null : { label: 'Keep', icon: 'check', call: { method: 'POST', path: path(f.id, 'keep') }, needsShow: false },
        { label: 'Drop', icon: 'close', call: { method: 'POST', path: path(f.id, 'drop') }, needsShow: false }].filter(Boolean),
    }));
  }
  ctx.route('GET', '/state', (req, res) => answer(res, view));
  ctx.route('POST', '/research', (req, res, { body, owner: o }) => owner(res, o) && answer(res, () => start({ noSite: body?.noSite === true })));
  // the one door for a step's online model (its older name kept): a call that is not the owner's own window is refused as
  // a missing yes, 409, whatever its body says; nothing is stored
  ctx.route('POST', '/market-model', (req, res, { body, owner: o }) => (!o ? ctx.json(res, { error: LINES.owner, code: 'owner' }, 409)
    : setStep(body).then((x) => ctx.json(res, x), (e) => ctx.json(res, { error: e.message, code: e.code || null, ...(e.sent ? { sent: e.sent, step: e.step } : {}) }, e.status || 400))));
  ctx.route('POST', '/stop',(req, res, { owner: o }) => owner(res, o) && answer(res, async () => { const r = lastRun(); if (!r?.jobId) return { stopped: false }; return ctx.jobs.stop(r.jobId); }));
  // a site the owner picked from the ones found: saved as his website, then the look-up runs on it
  ctx.route('POST', '/pick', (req, res, { body, owner: o }) => owner(res, o) && answer(res, async () => {
    const r = lastRun(); const c = (r?.candidates || []).find((x) => x.site === body?.site);
    if (body?.none === true) return start({ noSite: true });
    if (!c) throw fail('bad', 'Pick one of the sites shown, or None of these.', 400);
    ctx.settings.setOwnerText('business.site', c.site); return start();
  }));
  ctx.route('POST', '/findings/:id/keep', (req, res, { params, body, owner: o }) => owner(res, o) && answer(res, () => store.keep(params.id, { about: body?.about })));
  ctx.route('POST', '/findings/:id/drop', (req, res, { params, owner: o }) => owner(res, o) && answer(res, () => ({ finding: store.drop(params.id) })));
  ctx.route('POST', '/groups/:group/keep', (req, res, { params, body, owner: o }) => owner(res, o) && answer(res, async () => {
    // a rule from a file or a pasted answer becomes a standing instruction for every agent: kept one by one, never in bulk
    const all = store.list({ state: 'new', group: params.group });
    const held = all.filter((f) => f.kind === 'rule' && ['files', 'chat'].includes(f.group));
    const list = all.filter((f) => !held.includes(f)); const said = []; let n = 0;
    // the profile lines of the group become one "What you do", the text the owner saw and saved
    const profile = list.filter((f) => f.kind === 'profile');
    if (profile.length && (typeof body?.about !== 'string' || !body.about.trim())) throw fail('about', 'Say what "What you do" should say, then Save.', 400);
    for (const f of list) { const r = await store.keep(f.id, f.kind === 'profile' ? { about: body.about } : {}); n++; for (const l of r.said) if (!said.includes(l)) said.push(l); }
    if (held.length) said.push(`${held.length === 1 ? '1 rule was' : `${held.length} rules were`} not kept: keep each rule on its own.`);
    return { kept: n, said, held: held.length };
  }));
  ctx.route('POST', '/kept/:id/remove', (req, res, { params, owner: o }) => owner(res, o) && answer(res, () => store.remove(params.id)));

  ctx.expose({
    /** The seams for every source of findings (see findings.js): propose() shows them with Keep and Drop; keep() saves one. */
    propose: (items, opts) => store.propose(items, opts), keep: (id, opts) => store.keep(id, opts), findings: (o) => store.list(o),
    start, lastRun, groups: GROUPS,
    /** The kept competitors for the weekly competitor watch (Playbooks): the list, and the same as lines for its box. */
    watchList: () => watchList(), watchText: () => watchText(),
    waiting: () => waiting(),
  });
  return { async deactivate() {} };
}
