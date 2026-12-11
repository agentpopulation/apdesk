// Models and Router (module 2). The screen and the management around the model door; every call goes through ctx.model.
import fs from 'node:fs';
import path from 'node:path';
import * as hw from './hardware.js';
import { UPSTREAM_TERMS, PROVIDER_TERMS, safeFirst } from './catalog.js';
import { loadCategories, joinFit } from './categories.js';
import providersFile from '../../app/core/providers.json' with { type: 'json' };
import { ROUTER_NAME, chatOnly, POOL_REST, ROTATE_MODES, ROTATE_DEFAULT, GATEWAY_PORT, gatewayHello } from '../../app/core/model-door.js';
import { engineFor } from './local-engine.js';
import { planOffered, planLimits } from '../../app/core/provider-plans.js';
import { fastGbOf } from './kit.js';

const BUILTIN_UPSTREAMS = providersFile.freeRouter.upstreams;
const TEST_PROMPT = [{ role: 'user', content: 'Reply with the single word: ready' }];
const LITELLM_URL = 'http://127.0.0.1:4000';
// a local model gateway the person runs on this PC (a program of their own choice that pools their keys and plans)
const GATEWAY_AT = 'http://127.0.0.1:' + GATEWAY_PORT;
const OLLAMA_FIX = 'Ollama is not running on this PC. Fix: install it from ollama.com, then start it (or run "ollama serve").';
// How long a Test waits. A local model's first call loads it into memory, which on a laptop can take far longer than a
// hosted call, so it gets a longer first wait and, when that runs out, one more try (the model is usually loaded by then).
// Per desk: kv 'testLimits' (tests use short ones).
const TEST_LIMITS = { hosted: 90000, localFirst: 150000, localRetry: 60000 };
/** Try it on this PC: the same three plain, harmless questions for every model. */
const TRY_QUESTIONS = Object.freeze(['In one sentence, what is a calendar used for?', 'Name three colours of the rainbow.', 'Write a short, friendly greeting to a new colleague.']);
const TRY_WAIT_MS = 240000;

export async function activate(ctx) {
  const S = (k) => ctx.settings.get(k);
  let lastHardware = ctx.kv.get('hardware', null);
  let lock = Promise.resolve();
  const serial = (fn) => { const p = lock.then(fn, fn); lock = p.catch(() => {}); return p; };
  const tests = () => ctx.kv.get('tests', {});
  const tkey = (provider, model, keyId) => [provider, model || '', keyId || ''].join('|');

  // ---------- the router
  function upstreams() {
    const list = rawUpstreams();
    return list.map(u => ({ id: u.id, name: u.name, baseUrl: u.baseUrl, models: u.models || [], liveModels: !!u.liveModels, noTools: u.noTools || [], enabled: u.enabled !== false, limit: UPSTREAM_TERMS[u.id]?.limit || u.limit || '', terms: UPSTREAM_TERMS[u.id]?.terms || 'No statement on keeping prompts, so treat it as logging.', logsOrTrains: UPSTREAM_TERMS[u.id]?.logsOrTrains ?? u.logsOrTrains ?? 'unknown', signup: UPSTREAM_TERMS[u.id]?.signup || '' }));
  }
  function rawUpstreams() {
    const fr = typeof ctx.model.freeRouter === 'function' ? ctx.model.freeRouter().upstreams : S('router.upstreams');
    return Array.isArray(fr) && fr.length ? fr : BUILTIN_UPSTREAMS;
  }
  async function routerStatus() {
    const enabled = S('router.enabled') !== false;
    const baseUrl = S('router.baseUrl');
    const builtinOn = S('router.builtin') !== false;
    const own = enabled ? await ctx.model.routerModels() : { ok: false, error: 'off', models: [] };
    const ups = upstreams();
    const mode = !enabled ? 'off' : own.ok ? 'owner' : builtinOn ? 'builtin' : 'none';
    const models = mode === 'owner' ? own.models : mode === 'builtin' ? ups.filter(u => u.enabled).flatMap(u => u.models) : [];
    const line = mode === 'off' ? `${ROUTER_NAME.short} is switched off.`
      : mode === 'owner' ? `Your own router answers with ${own.models.length === 1 ? '1 model' : own.models.length + ' models'}.`
      : mode === 'builtin' ? `No router of your own answers, so the built-in free hosts are used: ${ups.filter(u => u.enabled).map(u => u.name).join(', ') || 'none switched on'}.`
      : `No router of your own answers, and the built-in free hosts are off.`;   // the address itself is in the box beside this line
    const t = tests(); const upTests = Object.fromEntries(ups.map(u => [u.id, t[tkey('router', 'up:' + u.id, null)] || null]));
    return { name: ROUTER_NAME.full, shortName: ROUTER_NAME.short, raw: rawUpstreams(), cooling: typeof ctx.model.routerCooling === 'function' ? ctx.model.routerCooling() : {}, tests: upTests, enabled, baseUrl, builtin: builtinOn, ownerAnswers: !!own.ok, ownerError: own.ok ? null : own.error, mode, models, upstreams: ups, line, online: S('online') !== false };
  }

  // ---------- providers and keys (values never leave the door; we only see labels)
  function providers() {
    const defs = ctx.model.providers(); const keys = ctx.model.keys.list();
    return Object.entries(defs).map(([id, p]) => ({
      id, name: p.name, signup: p.signup, tier: id === 'custom' ? 'paid' : (p.tier || 'paid'), freeNote: p.freeNote || null, terms: PROVIDER_TERMS[id] || 'No statement on keeping prompts, so treat it as logging.',
      paidOff: id === 'openrouter' && !openrouterPaid(), paidOn: id === 'openrouter' && openrouterPaid(), paid: paidKind(id, p), listsWithoutKey: !!providersFile.providers[id]?.listsWithoutKey, defaultModel: S(`provider.${id}.model`) || p.defaultModel, builtinModel: p.defaultModel,
      models: knownModels(id),
      pool: (keys[id] || []).length >= 2 ? poolView(id) : null,
      keys: (keys[id] || []).map(k => ({ id: k.id, label: k.label, enabled: k.enabled, created: k.created, fromEnv: !!k.fromEnv, baseUrl: k.meta?.baseUrl || null, model: k.meta?.model || null, tier: k.meta?.tier || null, held: ctx.model.keyHeld?.(id, k.id) === true, test: tests()[tkey(id, null, k.id)] || null,
        ...(k.meta?.via === 'signin' ? { via: 'signin', cap: capView(k.meta.cap) } : {}) })),
      ...(signInOf(providersFile.providers[id]) ? { signIn: true } : {}),
    }));
  }
  function knownModels(pid) {
    const def = providersFile.providers[pid] || {}; const keys = ctx.model.keys.list()[pid] || [];
    const list = [S(`provider.${pid}.model`), def.defaultModel, ...(def.altModels || []), ...keys.map(k => k.meta?.model), ...(ctx.kv.get('fetchedModels', {})[pid] || [])].filter(Boolean);
    const out = [...new Set(list)];
    return pid === 'openrouter' && !openrouterPaid() ? out.filter(m => /:free$/.test(m) || m === 'openrouter/free') : out;
  }
  function openrouterPaid() { return S('spend.paidModels') === true; }   // "Paid model calls", the one switch
  /** 'switch': free models unless the owner switches paid on (OpenRouter). 'always': adding a key means paying.
   *  'account': a free tier on the same key; billing is between the owner and that provider. null: the owner's own server. */
  function paidKind(id, p) { return id === 'openrouter' ? 'switch' : id === 'custom' ? null : (p.tier || 'paid') === 'paid' ? 'always' : 'account'; }
  /** The whole list for the Default model box: live from the provider (OpenRouter needs no key), else the suggested ones. */
  async function catalog(pid) {
    if (!providersFile.providers[pid]) throw new Error('Unknown provider.');
    const c = await ctx.model.modelCatalog(pid);
    const suggested = knownModels(pid).map(id => ({ id, price: pid === 'openrouter' && /:free$/.test(id) ? 'free' : null }));
    const name = providersFile.providers[pid].name;
    const why = !c.error ? null : /fetch failed|ENOTFOUND|ECONN|EAI_AGAIN|No answer within/i.test(c.error) ? `Could not reach ${name} just now.` : /HTTP 401|HTTP 403/.test(c.error) ? `${name} refused the key for its model list.` : c.error;
    if (!c.ok || !c.models.length) return { provider: pid, source: 'suggested', models: suggested, needsKey: !!c.needsKey, error: why, at: null, total: suggested.length, hiddenPaid: 0 };
    const chat = chatOnly(c.models);
    const ids = new Set(chat.map(m => m.id));
    const mine = suggested.filter(m => m.id === S(`provider.${pid}.model`) && !ids.has(m.id));   // the saved default stays visible
    return { provider: pid, source: 'live', models: [...mine, ...chat], needsKey: false, error: null, at: c.at, total: c.total, hiddenPaid: c.hiddenPaid || 0 };
  }

  // ---------- several keys: the owner's way to rotate them, and the provider's terms as a warning
  const poolChoice = (id) => (typeof ctx.model.keys.poolChoice === 'function' ? ctx.model.keys.poolChoice(id) : null);
  /** A saved time in the owner's zone and style (Settings), never a machine date. */
  const ownerTime = (iso) => { try { return new Date(iso).toLocaleString(S('locale') || undefined, { timeZone: S('timeZone') || undefined, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return null; } };
  function poolView(id) {
    const def = providersFile.providers[id]; const c = poolChoice(id);
    const mode = c?.mode || (typeof ctx.model.keys.rotation === 'function' ? ctx.model.keys.rotation(id) : ROTATE_DEFAULT);
    return { mode, name: ROTATE_NAMES[mode], chosen: c?.at ? ownerTime(c.at) : null, ...poolWarn(def) };
  }
  // the owner's choice, from the desk itself; { mode }, or { on } from an older page. The terms only warn: no extra question.
  ctx.route('POST', '/pool', (req, res, { body, owner }) => {
    if (!owner) return ctx.json(res, { error: 'This is chosen only from the desk itself.' }, 403);
    const id = String(body?.provider || ''); const def = providersFile.providers[id];
    if (!def) return ctx.json(res, { error: 'That provider is not known.' }, 400);
    const mode = ROTATE_MODES.includes(body?.mode) ? body.mode : typeof body?.on === 'boolean' ? (body.on ? 'next' : 'one') : null;
    if (!mode) return ctx.json(res, { error: 'Choose one of: ' + ROTATE_MODES.map(m => ROTATE_NAMES[m]).join(', ') + '.' }, 400);
    ctx.model.keys.setPool(id, mode);
    ctx.activity(`Your ${def.name} keys: ${ROTATE_NAMES[mode]}`, 'Your choice');
    ctx.json(res, { ok: true, mode, on: mode !== 'one', line: `Saved: ${ROTATE_NAMES[mode]}.` });
  });

  // ---------- one real test call through the door
  const limits = () => ({ ...TEST_LIMITS, ...(ctx.kv.get('testLimits', {}) || {}) });
  const isLocal = (p) => p === 'ollama' || p === 'llama';   // a model on this PC: the longer first wait and one more try
  /** One call with its own wait. A wait that runs out is told apart from a provider error. */
  async function oneTry(pick, ms) {
    const timer = AbortSignal.timeout(ms + 2000);   // the door's own wait (timeoutMs) normally ends it first
    try { return { r: await ctx.model.chat({ model: pick, messages: TEST_PROMPT, purpose: 'small', signal: timer, timeoutMs: ms, deadlineMs: ms + 1000 }) }; }
    catch (e) {
      const last = e.attempts?.at(-1)?.error || '';
      const late = timer.aborted || e.why === 'timeout' || /No answer within|aborted due to timeout|timeout/i.test(last + ' ' + e.message);
      return { e, late };
    }
  }
  // auto: the page's own test right after a key is saved or a local model appears, so the owner sees at once whether it
  // works. It never runs while the desk is offline or after Panic (it says why instead), and on OpenRouter with Paid
  // models off it asks a free model, whatever default was chosen.
  const freeOpenRouter = () => [S('provider.openrouter.model'), providersFile.providers.openrouter?.defaultModel].find(m => /:free$/.test(String(m || '')) || m === 'openrouter/free') || 'openrouter/free';
  function skipped(provider, model, keyId, upstream, error) {
    const out = { ok: false, skipped: true, provider, model, label: ctx.model.label(provider, model), ms: 0, at: new Date().toISOString(), tries: 0, local: isLocal(provider), error };
    const all = tests(); all[tkey(provider, upstream ? 'up:' + upstream : null, keyId)] = out; ctx.kv.set('tests', all);
    ctx.events.emit('models', { change: 'test', provider, ok: false });
    return out;
  }
  async function testOne({ provider, model = null, keyId = null, upstream = null, auto = false }, pressed = false) {
    return serial(async () => {
      if (!provider) throw new Error('Pick a provider to test.');
      if (upstream) { const u = upstreams().find(x => x.id === upstream); model = model || u?.models?.[0] || null; }
      if (keyId && !(ctx.model.keys.list()[provider] || []).some(k => k.id === keyId)) throw new Error('That key is gone.');
      if (auto && ctx.panic.halted) return skipped(provider, model, keyId, upstream, 'Skipped: everything is stopped. Press Resume, then Test.');
      if (auto && S('online') === false && !isLocal(provider) && !provider.startsWith('lan:')) return skipped(provider, model, keyId, upstream, 'Skipped: the desk is offline. Press Test once it is online.');
      if (auto && provider === 'openrouter' && !openrouterPaid() && !model) model = freeOpenRouter();
      const L = limits(); const local = isLocal(provider);
      // his own press of Test on one key (the page's /test route only) may call it while its provider rests on a limit (one call);
      // the test after saving may not, and neither may another module's call of test()
      const pick = { provider, model, ...(keyId ? { keyId } : {}), ...(keyId && pressed && !auto ? { pressed: true } : {}), ...(upstream ? { via: upstream } : {}) };
      const t0 = Date.now(); let out; let tries = 1;
      let got = await oneTry(pick, local ? L.localFirst : L.hosted);
      if (local && got.late) { tries = 2; got = await oneTry(pick, L.localRetry); }
      const at = new Date().toISOString();
      if (got.r) {
        const r = got.r; const said = String(r.text || '').trim();
        const same = r.provider === provider && (!upstream || r.via === upstream);
        // A hosted service may answer its own error as text ("budget reached"): its reply must be the word we asked for.
        // A model on this PC has no host in between, so any short reply it gives is an answer, shown with what it said.
        const real = local ? said.length > 0 && said.length < 400 : /\bready\b/i.test(said) && said.length < 400;
        const ok = same && real;
        out = { ok, provider, model: r.model, label: r.label, ms: r.ms, reply: said.slice(0, 80), at, tries, local,
          ...(local && ok && !/\bready\b/i.test(said) ? { said: said.slice(0, 80) } : {}),
          error: !same ? `Answered by ${r.label}, not by the provider under test.` : !real ? (said ? `It answered with something else: "${said.slice(0, 120)}"` : 'It answered with nothing.') : null };
      } else {
        const e = got.e; const ms = local ? (tries === 2 ? L.localRetry : L.localFirst) : L.hosted;
        let error = got.late ? `No answer within ${seconds(ms)}.` + (local ? ' The model may still be loading; try again in a minute.' : '') : testReason(e);
        out = { ok: false, provider, model, label: ctx.model.label(provider, model), ms: Date.now() - t0, at, tries, local, error, code: e.code || null, why: (typeof ctx.plainFailure === 'function' ? ctx.plainFailure(e).code : null) || e.why || null };
      }
      const all = tests(); all[tkey(provider, upstream ? 'up:' + upstream : null, keyId)] = out; ctx.kv.set('tests', all);
      ctx.events.emit('models', { change: 'test', provider, ok: out.ok });
      return out;
    });
  }
  /** Is this Ollama model in memory already? (Ollama's /api/ps.) The page shows "Loading the model…" while it is not. */
  async function ollamaLoaded(model) {
    try {
      const r = await ctx.fetch(ollamaBase() + '/api/ps', { signal: AbortSignal.timeout(2000) }); if (!r.ok) return { loaded: false };
      const j = await r.json(); const names = (j.models || []).map(m => m.name || m.model);
      return { loaded: model ? names.includes(model) : names.length > 0 };
    } catch { return { loaded: false }; }
  }
  /** A key the provider refused outright (not over quota, not skipped). Such a key does not make a provider active. */
  const keyRefused = (t) => !!t && !t.ok && !t.skipped && /refused/i.test(t.error || '');
  async function activeList() {
    const act = await ctx.model.active(); const t = tests(); const keys = ctx.model.keys.list();
    return act.map(a => {
      let test = t[tkey(a.provider, null, null)] || null; let extra = {};
      if (a.kind === 'keyed') {
        const on = (keys[a.provider] || []).filter(k => k.enabled);
        const kt = on.map(k => t[tkey(a.provider, null, k.id)] || null);
        // refused: every key that is on was refused and none has passed since. Only the newest result of each key counts.
        if (on.length && kt.every(keyRefused) && !(test?.ok && test.at > kt.reduce((m, x) => x.at > m ? x.at : m, ''))) {
          test = kt.reduce((n, x) => !n || x.at > n.at ? x : n, null);
          extra = { ok: false, refused: true };
        } else if (!test) {
          // a key tested by itself shows on the card too: the newest answer, or the newest failure when none answered
          const done = kt.filter(Boolean).sort((x, y) => (y.at > x.at ? 1 : -1));
          test = done.find(x => x.ok) || done[0] || null;
        }
      }
      return { ...a, ...extra, models: a.provider === 'ollama' ? safeFirst(a.models || []) : a.models, test };
    });
  }
  async function testAll() {
    const act = (await ctx.model.active()).filter(a => a.provider !== 'ollama' || a.ok);
    const out = [];
    for (const a of act) out.push(await testOne({ provider: a.provider }));
    ctx.kv.set('testAll', { at: new Date().toISOString(), total: out.length, ok: out.filter(r => r.ok).length });
    return out;
  }

  // ---------- what the pickers may offer: only reachable or installed models
  /** model -> reason, for models that failed their last real call (door's last call, or our last Test), newest result wins. */
  async function failing() {
    const seen = new Map();
    const note = (provider, model, ok, at, error) => { if (!model) return; const k = provider + '|' + model; const cur = seen.get(k); if (!cur || cur.at < at) seen.set(k, { ok, at, error }); };
    for (const a of await ctx.model.active()) if (a.last) note(a.provider, a.last.model, a.last.ok, a.last.at, a.last.error);
    for (const t of Object.values(tests())) note(t.provider, t.model, t.ok, t.at, t.error);
    for (const c of ctx.model.usage().recent || []) note(c.provider, c.model, !!c.ok, c.at, c.error);    // every real call the door made, fallbacks included
    const out = {};
    for (const [k, v] of seen) if (!v.ok && Date.now() - new Date(v.at).getTime() < 20 * 60000) { const [p, ...m] = k.split('|'); (out[p] ||= {})[m.join('|')] = /429|quota|rate|too many requests/i.test(v.error || '') ? 'out of quota now' : 'not answering now'; }
    return out;
  }
  function chainLabel() {
    const names = { router: ROUTER_NAME.short, ollama: 'Ollama', keyed: 'your other keys' };
    const parts = (S('model.defaultChain') || ['router', 'ollama', 'keyed']).map(x => names[x] || providersFile.providers[x]?.name?.replace(/^Google /, '') || x);
    return 'Desk default (' + [...new Set(parts)].join(', then ') + ')';
  }
  async function keyedModels(pid) {
    let listed = [];
    try { listed = (typeof ctx.model.listModels === 'function' ? await ctx.model.listModels(pid) : []) || []; } catch { listed = []; }   // a 429 on /models must not empty the picker
    const known = knownModels(pid);
    const chat = listed;   // the door lists only models that can chat
    // The catalog's picks first (when the provider lists them, or lists nothing), then what the provider lists.
    const first = chat.length ? known.filter(m => chat.includes(m) || m === S(`provider.${pid}.model`)) : known;
    const out = [...new Set([...first, ...chat])];
    return out.length ? out : known;
  }
  async function available() {
    const groups = []; const bad = await failing();
    const rs = await routerStatus();
    if (S('online') !== false && (rs.mode === 'owner' || rs.mode === 'builtin')) groups.push({ provider: 'router', label: ROUTER_NAME.full, models: ['auto', ...rs.models] });
    const o = await ctx.model.ollamaModels();
    if (o.ok) groups.push({ provider: 'ollama', label: 'Ollama on this PC', models: safeFirst((o.models || []).map(m => m.name).filter(n => !/embed|bge|minilm/i.test(n))) });
    const le = (await ctx.model.active()).find(a => a.provider === 'llama' && a.ok);   // the desk's own llama-server, once installed and on
    if (le) groups.push({ provider: 'llama', label: `Local model on this PC (${le.name})`, models: le.models });
    if (S('online') !== false) for (const p of providers()) if (p.keys.some(k => k.enabled)) {
      // Drop a keyed provider only when every enabled key was refused outright (a bad key). Over quota or not answering: keep it, marked.
      const refused = p.keys.filter(k => k.enabled).every(k => k.test && !k.test.ok && /refused/i.test(k.test.error || ''));
      if (!refused) groups.push({ provider: p.id, label: p.name, models: await keyedModels(p.id) });
    }
    for (const n of S('network.lanNodes') || []) if (n?.enabled !== false && n?.baseUrl) groups.push({ provider: 'lan:' + n.id, label: 'LAN · ' + (n.name || n.baseUrl), models: [n.model || 'auto'] });
    return groups.filter(g => g.models.length).map(g => {
      const failing = bad[g.provider] || {};
      const marked = g.models.filter(m => failing[m]);
      const note = g.provider !== 'router' && marked.length && marked.length === g.models.length
        ? (marked.every(m => /quota/.test(failing[m])) ? `${g.label} is over its free quota right now; it will be tried again automatically.` : `${g.label} is not answering right now; it will be tried again automatically.`)
        : null;
      return { ...g, failing, note };
    });
  }

  // ---------- Ollama: list, pull, delete
  const ollamaBase = () => String(S('ollama.baseUrl') || 'http://127.0.0.1:11434').replace(/\/$/, '');
  async function ollama() {
    const o = await ctx.model.ollamaModels();
    if (!o.ok) return { ok: false, line: OLLAMA_FIX, models: [] };
    return { ok: true, line: `Ollama answers at ${ollamaBase()} with ${o.models.length} model${o.models.length === 1 ? '' : 's'}.`, models: safeFirst(o.models, m => m.name) };
  }
  // where Ollama fetches a model from: the host named in it (hf.co/...), else Ollama's own registry
  const modelHost = (model) => /^([a-z0-9-]+(?:\.[a-z0-9-]+)+)\//i.exec(model)?.[1].toLowerCase() || 'registry.ollama.ai';
  async function pull(model, { agentId = null, chatId = null, inSet = null } = {}) {
    model = String(model || '').trim();
    if (!/^[\w.\-/:]+$/.test(model)) throw new Error('That does not look like an Ollama model name, for example qwen3:14b.');
    return ctx.jobs.start({ kind: 'models.pull', title: `Download ${model}`, agentId, chatId, input: { model }, async run(job) {
      // a pick of the starter set: the owner's one yes on the set's card (checked in pullFromSet) is this download's yes
      if (!inSet) {
        job.waiting('Waiting for you to allow the download');
        const d = await ctx.approval.request({ agentId, chatId, jobId: job.id, action: 'install', title: `Download the local model ${model}`, detail: 'Downloaded by Ollama on this PC.', from: modelHost(model), payload: { model }, signal: job.signal });
        if (!d.ok) throw new Error(d.reason === 'denied' ? 'You said no to the download.' : `Not downloaded (${d.reason}).`);
      }
      job.resumed('Downloading');
      const r = await ctx.fetch(ollamaBase() + '/api/pull', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true }), signal: job.signal });
      if (!r.ok) throw new Error(r.status === 404 ? OLLAMA_FIX : `Ollama said HTTP ${r.status}.`);
      const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = ''; let last = '';
      for (;;) {
        job.throwIfStopped();
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
          let j; try { j = JSON.parse(line); } catch { continue; }
          if (j.error) throw new Error('Ollama: ' + j.error);
          last = j.status || last;
          if (j.total) job.progress(j.completed / j.total * 0.99, `${last} · ${Math.round(j.completed / 1e6)} of ${Math.round(j.total / 1e6)} MB`); else job.progress(0.01, last);
        }
      }
      if (!/success/i.test(last)) throw new Error('The download ended early: ' + (last || 'no reply'));
      ctx.events.emit('models', { change: 'ollama' });
      return { model, done: true };
    } });
  }
  async function removeModel(model) {
    return ctx.jobs.start({ kind: 'models.delete', title: `Remove ${model}`, input: { model }, async run(job) {
      job.waiting('Waiting for you');
      const d = await ctx.approval.request({ jobId: job.id, action: 'custom', title: `Remove the local model ${model} from Ollama`, detail: 'Frees its space on disk. It can be downloaded again.', payload: { model }, signal: job.signal });
      if (!d.ok) throw new Error('Not removed.');
      job.resumed('Removing');
      const r = await ctx.fetch(ollamaBase() + '/api/delete', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model }), signal: job.signal });
      if (!r.ok) throw new Error(`Ollama said HTTP ${r.status}.`);
      ctx.events.emit('models', { change: 'ollama' });
      return { model, removed: true };
    } });
  }

  // ---------- LoRAs and adapters
  async function adaptersInOllama() {
    const o = await ctx.model.ollamaModels(); if (!o.ok) return { ok: false, items: [] };
    const items = [];
    for (const m of o.models.slice(0, 40)) {
      try {
        const r = await ctx.fetch(ollamaBase() + '/api/show', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: m.name }) });
        if (!r.ok) continue; const j = await r.json();
        for (const line of String(j.modelfile || '').split('\n')) { const a = line.match(/^\s*ADAPTER\s+(.+)$/i); if (a) items.push({ model: m.name, adapter: path.basename(a[1].trim()) }); }
      } catch {}
    }
    return { ok: true, items };
  }
  function scanFolder(dir, depth = 3) {
    const found = [];
    const walk = (d, n) => {
      let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      if (ents.some(e => e.name === 'adapter_config.json')) found.push({ name: path.basename(d), path: d, kind: 'PEFT adapter folder', size: ents.filter(e => e.isFile()).reduce((s, e) => { try { return s + fs.statSync(path.join(d, e.name)).size; } catch { return s; } }, 0) });
      for (const e of ents) {
        const p = path.join(d, e.name);
        if (e.isDirectory() && n > 0 && !e.name.startsWith('.')) walk(p, n - 1);
        else if (e.isFile() && /\.(gguf|safetensors)$/i.test(e.name) && /lora|adapter/i.test(e.name)) { let size = 0; try { size = fs.statSync(p).size; } catch {} found.push({ name: e.name, path: p, kind: /\.gguf$/i.test(e.name) ? 'GGUF adapter (Ollama can use it)' : 'safetensors adapter', size }); }
        if (found.length > 200) return;
      }
    };
    walk(dir, depth); return found;
  }
  async function scanLoraFolder(folder) {
    folder = path.resolve(String(folder || ''));
    return ctx.jobs.start({ kind: 'models.lora', title: 'Look for LoRA adapters', input: { folder }, async run(job) {
      const d = await ctx.approval.request({ jobId: job.id, action: 'file.read.outside', title: 'Look for LoRA adapters in a folder', detail: folder, payload: { path: folder }, signal: job.signal });
      if (!d.ok) throw new Error('Not allowed to open that folder.');
      if (!fs.existsSync(folder)) throw new Error('That folder does not exist.');
      const items = scanFolder(folder);
      ctx.kv.set('loraFolder', { folder, items, at: new Date().toISOString() });
      return { folder, count: items.length };
    } });
  }

  // ---------- LAN nodes and LiteLLM
  async function probeModels(baseUrl, ms = 3000) {
    try {
      const r = await ctx.fetch(baseUrl.replace(/\/$/, '') + '/models', { signal: AbortSignal.timeout(ms) });
      if (!r.ok) return { ok: false, error: `HTTP ${r.status}` };
      const j = await r.json(); return { ok: true, models: (j.data || j.models || []).map(m => m.id || m.name || m).filter(x => typeof x === 'string') };
    } catch (e) { return { ok: false, error: e.code === 'offline' ? 'offline' : 'does not answer' }; }
  }
  async function litellm() {
    let p = await probeModels(LITELLM_URL + '/v1', 1500);
    if (!p.ok && /HTTP 40[13]/.test(p.error || '')) p = { ok: true, models: [], needsKey: true };   // answers, but its model list needs the master key
    const added = (ctx.model.keys.list().custom || []).some(k => String(k.meta?.baseUrl || '').startsWith(LITELLM_URL));
    return { url: LITELLM_URL + '/v1', found: p.ok, needsKey: !!p.needsKey, models: p.models || [], added };
  }
  /** A model gateway on this PC: found only when it says who it is at /api/hello ({ name, version }). The desk ships
   *  nothing, downloads nothing and signs in to nothing inside it; the card names it as it names itself. */
  async function gateway() {
    const GATEWAY_URL = String(ctx.kv.get('gatewayUrl', null) || GATEWAY_AT);   // per desk (tests use a stand-in)
    let hello = null;
    try { const r = await ctx.fetch(GATEWAY_URL + '/api/hello', { signal: AbortSignal.timeout(1500) }); if (r.ok) { const j = await r.json(); if (gatewayHello(j)) hello = j; } } catch {}
    if (!hello) return { found: false };
    const p = await probeModels(GATEWAY_URL + '/v1', 2500);
    const added = (ctx.model.keys.list().custom || []).some(k => String(k.meta?.baseUrl || '').startsWith(GATEWAY_URL));
    return { found: true, name: hello.name.trim().slice(0, 40), url: GATEWAY_URL + '/v1', models: p.ok ? p.models : [], added };
  }

  // ---------- usage
  function usage() {
    const u = ctx.model.usage();
    // cost: the known cost; unknown: calls whose cost the desk cannot know (shown as "not known", not 0); atList: those at the providers' list price
    return { currency: S('currency'), today: (u.today || []).map(r => ({ label: ctx.model.label(r.provider, r.model), provider: r.provider, model: r.model, calls: r.calls, failed: r.calls - (r.ok || 0), cost: r.cost || 0, unknown: r.unknown || 0, atList: r.atList || 0, tokens: (r.input || 0) + (r.output || 0) })) };
  }
  async function hardware(force = false) {
    // a scan saved with older fit and speed wording (before the expected wait per answer was said) is taken again
    if (!lastHardware || force || lastHardware.rules !== hw.RULES) { lastHardware = await hw.scan(); ctx.kv.set('hardware', lastHardware); }
    return lastHardware;
  }
  // ---------- Downloads by category: the shipped list, with this PC's fit, what is installed, and prices in the owner's currency
  loadCategories((...a) => ctx.log(...a));
  async function categories() {
    const [h, o] = await Promise.all([hardware(), ctx.model.ollamaModels().catch(() => ({ ok: false, models: [] }))]);
    const rates = providersFile.usdRates || {}; const want = S('currency');
    const currency = rates[want] ? want : 'USD';   // a currency without a known rate: the list price as it was written
    const files = ctx.modules.api('files');
    const names = (o.models || []).map(m => m.name);
    const joined = joinFit(loadCategories(), { budgetGb: h.budgetGb, ocrDoor: typeof files?.ocr === 'function', installed: names, rate: rates[currency] || 1, wait: (gb, moe) => hw.answerWait(gb, h, moe ? { moe } : undefined), platform: process.platform });
    // the provider plans the view draws from (providers.json "plans"), read-only: whether each is offered in the owner's
    // country, and each online pick's stated limits (only where its plan states them for that model). Nothing decides by them.
    const plans = plansFor(S('country'));
    for (const c of joined.categories) c.online = c.online.map(p => ({ ...p, limits: planLimits(plans[p.provider]?.[p.plan || (p.free ? 'free' : 'paid')], p.model) }));
    return { ...joined, currency, online: S('online') !== false, hardware: { line: h.line, budgetGb: h.budgetGb }, roomGb: h.budgetGb, fastGb: fastGbOf(h), plans, ollama: { ok: !!o.ok, models: names }, ocr: { door: typeof files?.ocr === 'function', model: S('ocr.model') || '' } };
  }
  /** Each provider's plans without "from" and "notOfferedFrom" (internal file paths), with "offered" for the country; a free plan carries its
   *  provider's own free-plan words (freeNote), the sentence the plan was read from, for the sheet. */
  function plansFor(country) {
    const out = {};
    for (const [id, p] of Object.entries(providersFile.providers || {})) {
      if (!p.plans) continue;
      out[id] = Object.fromEntries(Object.entries(p.plans).map(([k, pl]) => { const { from, notOfferedFrom, ...rest } = pl;
        return [k, { ...rest, offered: planOffered(pl, country), ...(k === 'free' && p.freeNote ? { freeNote: p.freeNote } : {}) }]; }));
    }
    return out;
  }

  // ---------- routes
  const R = (m, p, fn) => ctx.route(m, p, async (req, res, arg) => { try { ctx.json(res, await fn(arg)); } catch (e) { ctx.json(res, { error: plainError(e) }, e.status || 400); } });
  R('GET', '/overview', async () => ({ online: S('online') !== false, active: await activeList(), router: await routerStatus(), providers: providers(), currency: S('currency'), testAll: ctx.kv.get('testAll', null) }));
  R('GET', '/active', async () => ({ online: S('online') !== false, active: await activeList() }));
  // yes or no, for the breathing dot on Models: is an online model key saved? LM Studio on this PC (a Custom key at its
  // usual address, added by Found on this PC) is a model on this PC, not an online key. Never a key or part of one.
  R('GET', '/online-key', () => ({ yes: Object.entries(ctx.model.keys.list() || {}).some(([pid, ks]) => (ks || []).some(k => k.enabled && !(pid === 'custom' && String(k.meta?.baseUrl || '').replace(/\/$/, '') === 'http://127.0.0.1:1234/v1'))) }));
  R('GET', '/router', () => routerStatus());
  R('GET', '/providers', () => ({ providers: providers() }));
  R('GET', '/catalog/:provider', ({ params }) => catalog(String(params.provider || '')));
  R('GET', '/available', async () => ({ groups: await available(), defaultLabel: chainLabel() }));
  R('POST', '/test', ({ body }) => testOne(body || {}, true));   // the owner's own press on the page
  R('POST', '/test-all', async () => ({ results: await testAll(), summary: ctx.kv.get('testAll', null) }));
  R('POST', '/test-agent', async ({ body }) => {
    const agentId = String(body?.agentId || ''); if (!ctx.agents.get(agentId)) throw new Error('No such agent.');
    try { const r = await ctx.model.chat({ agentId, messages: [{ role: 'system', content: ctx.agents.systemPrompt(agentId) }, ...TEST_PROMPT], purpose: 'small', signal: AbortSignal.timeout(90000) }); return { ok: true, label: r.label, ms: r.ms, reply: String(r.text).trim().slice(0, 80), fallbackUsed: r.fallbackUsed }; }
    catch (e) { return { ok: false, error: plainError(e) }; }
  });
  R('POST', '/keys', async ({ body }) => {
    const { provider, value, label, baseUrl, model } = body || {};
    const meta = {}; if (baseUrl) meta.baseUrl = String(baseUrl).trim().replace(/\/$/, ''); if (model) meta.model = String(model).trim();
    if (provider === 'custom' && body?.gateway === true) meta.gateway = true;   // through a gateway: its cost is not known
    if (provider === 'custom' && !meta.baseUrl) throw new Error('A custom provider needs its base URL, for example http://127.0.0.1:4000/v1.');
    if (provider === 'custom' && !meta.model) {
      // Ask the server which models it has, with the key just typed (used for this one request, never kept by this module).
      try { const r = await ctx.fetch(meta.baseUrl + '/models', { headers: { authorization: 'Bearer ' + String(value || '') }, signal: AbortSignal.timeout(4000) }); if (r.ok) { const j = await r.json(); meta.model = (j.data || [])[0]?.id || ''; } } catch {}
      if (!meta.model) throw new Error('Type the model name for this server; its model list did not answer.');
    }
    const k = ctx.model.keys.add(provider, String(value || ''), String(label || '').slice(0, 60), meta);
    return { id: k.id, provider: k.provider, label: k.label, enabled: true };     // never the value
  });
  R('POST', '/keys/:id/toggle', ({ params, body }) => { ctx.model.keys.toggle(params.id, !!body?.on); return { ok: true }; });
  // the owner's word on a key: free tier (costs nothing), paid (the list price), or not known (null)
  ctx.route('POST', '/keys/:id/tier', (req, res, { params, body, owner }) => {
    if (!owner) return ctx.json(res, { error: 'A key is marked free or paid only from the desk itself.' }, 403);
    const tier = body?.tier === 'free' || body?.tier === 'paid' ? body.tier : null;
    try { ctx.model.keys.tier(params.id, tier); ctx.json(res, { ok: true, tier }); } catch (e) { ctx.json(res, { error: plainError(e) }, e.status || 400); }
  });
  ctx.route('DELETE', '/keys/:id', (req, res, { params, owner }) => {
    if (!owner) return ctx.json(res, { error: 'Keys are removed only from the desk itself.' }, 403);
    ctx.model.keys.remove(params.id); ctx.json(res, { ok: true });
  });
  signinRoutes(ctx);
  // ---------- service keys (search, page reading, voice): several labelled keys each, a Test per key. The store and the
  // test call live in the core (app/core/service-keys.js); this module gets ctx.services.forModule, never a key value.
  const many = () => typeof ctx.services?.keys === 'function' && typeof ctx.services?.test === 'function';
  const ownerRoute = (method, p, fn, why) => ctx.route(method, p, async (req, res, arg) => {
    if (!arg.owner) return ctx.json(res, { error: why }, 403);
    if (!many()) return ctx.json(res, { error: 'Several keys per service need a newer desk. Use Settings, Keys and logins meanwhile.' }, 501);
    try { ctx.json(res, await fn(arg)); } catch (e) { ctx.json(res, { error: plainError(e) }, e.status || 400); }
  });
  R('GET', '/services', () => ({ many: many(), services: ctx.services?.list?.() || [] }));
  ownerRoute('POST', '/services/:id/keys', ({ params, body }) => ctx.services.add(params.id, String(body?.value || ''), String(body?.label || '')), 'Keys are added only from the desk itself.');
  ownerRoute('POST', '/services/:id/keys/:kid/test', ({ params }) => ctx.services.test(params.id, params.kid), 'Keys are tested only from the desk itself.');
  ownerRoute('POST', '/services/keys/:kid/toggle', ({ params, body }) => { ctx.services.toggleKey(params.kid, !!body?.on); return { ok: true }; }, 'Keys are switched only from the desk itself.');
  ownerRoute('DELETE', '/services/keys/:kid', ({ params }) => { ctx.services.removeKey(params.kid); return { ok: true }; }, 'Keys are removed only from the desk itself.');
  R('GET', '/ollama', () => ollama());
  R('GET', '/ollama/loaded', ({ query }) => ollamaLoaded(query.model ? String(query.model) : null));
  R('POST', '/ollama/pull', ({ body }) => pull(body?.model));
  R('POST', '/ollama/delete', ({ body }) => removeModel(String(body?.model || '')));
  R('GET', '/loras', async () => ({ ollama: await adaptersInOllama(), folder: ctx.kv.get('loraFolder', null) }));
  R('POST', '/loras/scan', ({ body }) => scanLoraFolder(body?.folder));
  R('POST', '/lan/probe', async ({ body }) => probeModels(lanUrl(body?.baseUrl)));
  R('GET', '/litellm', () => litellm());
  R('GET', '/gateway', () => gateway());
  R('GET', '/hardware', async ({ query }) => hardware(query.force === '1'));
  R('GET', '/categories', () => categories());
  R('GET', '/usage', () => usage());

  // ---------- the starter set's Ollama pick, under the owner's one yes on the set's card (core: downloads-routes.js)
  const setUsed = new Set();
  function pullFromSet(tag, approvalId) {
    const a = ctx.approval.get?.(approvalId); const key = 'ollama:' + String(tag || '');
    if (!a || a.status !== 'approved' || a.action !== 'install' || a.payload?.set !== true || !Array.isArray(a.payload.keys) || !a.payload.keys.includes(key) || setUsed.has(a.id + '|' + key)) throw Object.assign(new Error('This download needs your approval.'), { status: 403 });
    setUsed.add(a.id + '|' + key);
    return pull(String(tag), { inSet: a.id });
  }

  // ---------- Try it on this PC: three short fixed questions to the desk's own local model, timed; the answers are shown as
  // they are and never graded. Only on the owner's press, one at a time, never while Bench works or a download runs.
  let downloadsActive = 0; let trying = null;
  ctx.events.on((type, data) => { if (type === 'downloads' && Number.isFinite(Number(data?.summary?.active))) downloadsActive = Number(data.summary.active); });
  const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
  async function tryLocal() {
    if (trying) throw Object.assign(new Error('A try is running already. Wait for it or stop it.'), { status: 409 });
    trying = 'starting';   // held before the first wait, so a second press close behind is refused
    let job;
    try {
    const le = (await ctx.model.active()).find(a => a.provider === 'llama');
    if (!le || !le.ok) throw Object.assign(new Error('There is no local model in the built-in engine to try. Download one first.'), { status: 409 });
    if (ctx.modules.api('bench')?.current?.()) throw Object.assign(new Error('While away is running on this PC right now. Try again when it has finished, so the figures are not shared with it.'), { status: 409 });
    // a download through the core Downloads, or an Ollama pull (a models.pull job, as the starter set starts one)
    const pulling = ['running', 'waiting'].some(status => (ctx.jobs.list?.({ status }) || []).some(j => j.kind === 'models.pull'));
    if (downloadsActive > 0 || pulling) throw Object.assign(new Error('A download is running. Try again when it has finished, so the figures are not shared with it.'), { status: 409 });
    const modelId = le.model; const name = le.name || modelId; const wasRunning = le.running === true;
    job = await ctx.jobs.start({ kind: 'models.try', title: `Try ${name} on this PC`, input: { model: modelId }, async run(job) {
      const answers = []; let error = null;
      try {
        for (const [i, q] of TRY_QUESTIONS.entries()) {
          job.throwIfStopped(); job.progress(i / TRY_QUESTIONS.length, `Question ${i + 1} of ${TRY_QUESTIONS.length}`);
          const t0 = Date.now(); let first = null; let last = null;
          const r = await ctx.model.chat({ model: { provider: 'llama' }, messages: [{ role: 'user', content: q }], purpose: 'small', signal: job.signal, timeoutMs: TRY_WAIT_MS, deadlineMs: TRY_WAIT_MS + 1000,
            onDelta: (d) => { if (String(d || '').trim() && first == null) first = Date.now(); last = Date.now(); } });
          if (r.provider !== 'llama') { error = `It was answered by ${r.label}, not by the local model, so nothing was measured.`; break; }
          const text = String(r.text || '').trim(); const end = last || Date.now(); const n = words(text);
          answers.push({ q, a: text.slice(0, 2000), firstWordMs: first != null ? first - t0 : null, words: n, writeMs: first != null ? Math.max(1, end - first) : null });
        }
      } catch (e) { error = job.signal.aborted ? 'Stopped by you.' : (typeof ctx.plainFailure === 'function' ? ctx.plainFailure(e).line : plainError(e)); }
      const timed = answers.filter(a => a.words > 1 && a.writeMs);
      // when the model was not loaded, the first question's wait is mostly loading it: kept as loadMs, apart from the
      // first word of the questions after it (one average of both was neither figure)
      const later = (wasRunning ? answers : answers.slice(1)).filter(a => a.firstWordMs != null);
      const rec = { modelId, name, at: new Date().toISOString(), answered: !error && answers.length === TRY_QUESTIONS.length && answers.every(a => a.words > 0), error,
        loadMs: !wasRunning && answers[0]?.firstWordMs != null ? answers[0].firstWordMs : null,
        firstWordMs: later.length ? Math.round(later.reduce((n, a) => n + a.firstWordMs, 0) / later.length) : null,
        wordsPerSecond: timed.length ? Math.round(timed.reduce((n, a) => n + a.words, 0) / (timed.reduce((n, a) => n + a.writeMs, 0) / 1000) * 10) / 10 : null, answers };
      const all = ctx.kv.get('tries', {}) || {}; all[modelId] = rec; ctx.kv.set('tries', all);
      ctx.events.emit('models', { change: 'try', model: modelId });
      return rec;
    } });
    } finally { if (trying === 'starting') trying = job?.id || null; }
    Promise.resolve(ctx.jobs.wait?.(job.id, TRY_QUESTIONS.length * TRY_WAIT_MS + 60000)).catch(() => {}).finally(() => { if (trying === job.id) trying = null; });
    return job;
  }
  ctx.route('POST', '/try', async (req, res, { owner }) => {
    if (!owner) return ctx.json(res, { error: 'A try is started only from the desk itself.' }, 403);
    try { ctx.json(res, await tryLocal()); } catch (e) { ctx.json(res, { error: plainError(e) }, e.status || 400); }
  });
  R('GET', '/tries', () => ({ tries: ctx.kv.get('tries', {}) || {}, running: trying, questions: TRY_QUESTIONS }));

  // ---------- My own models: the owner's .gguf files in <data>/my-models, run by the desk's own engine where they lie
  // (local-engine.js, my-models.js). The engine is the house's, so starting it or changing its model is for the Admin only,
  // as the core's engine routes are: the Admin's own window, answered in the house's own space (not another person's
  // space, Personal or Incognito). These paths are not in the core's Admin list, so the check is made here.
  const engine = () => { const e = engineFor(ctx.deskDataDir); if (!e) throw Object.assign(new Error('The local engine is starting. Try again in a moment.'), { status: 503 }); return e; };
  const admin = (owner) => owner === true && !ctx.incognito && path.resolve(ctx.deskDataDir) === path.resolve(ctx.dataDir);
  const adminRoute = (p, fn) => ctx.route('POST', p, async (req, res, arg) => {
    if (!admin(arg.owner)) return ctx.json(res, { error: 'Only the Admin of this PC can do that.', code: 'not_keeper' }, 403);
    try { ctx.json(res, await fn(arg)); } catch (e) { ctx.json(res, { error: plainError(e), code: e.code || undefined }, e.status || 400); }
  });
  R('GET', '/my-models', () => engine().myModels());
  adminRoute('/my-models/use', ({ body }) => engine().useOwn(body?.file, true));
  adminRoute('/my-models/back', () => engine().useDownloaded(true));
  adminRoute('/my-models/engine', () => engine().getEngine(true));

  ctx.tool({
    name: 'model_test', description: 'Test whether a model provider answers right now (one short real call). Without a provider, tests every active one.',
    parameters: { type: 'object', properties: { provider: { type: 'string', description: 'router, ollama, gemini, openrouter, groq, ... or lan:<id>. Leave empty for all.' }, model: { type: 'string' } } },
    async run(args) {
      const list = args.provider ? [await testOne({ provider: args.provider, model: args.model || null })] : await testAll();
      return { results: list.map(r => ({ model: r.label, answers: r.ok, seconds: Math.round(r.ms / 100) / 10, problem: r.error || undefined })) };
    },
  });
  ctx.expose({ hardware: () => hardware(), routerStatus: () => routerStatus(), test: (o) => testOne(o), available: () => available(), usage: () => usage(), categories: () => categories(), pullFromSet: (tag, id) => pullFromSet(tag, id),
    // Your kit: per provider, each saved key's on/off and whether its last Test passed (never a key or part of one);
    // held(provider, keyId), given by the caller from the model door: the door would not call that key now
    kitKeys: (held) => providers().map(p => ({ id: p.id, keys: p.keys.map(k => ({ enabled: !!k.enabled, ok: k.test?.ok === true, at: k.test?.at || null, held: typeof held === 'function' && held(p.id, k.id) === true })) })) });
  return { async deactivate() {} };
}

// ---------- provider account sign-in: only where the maker offers it to outside apps, named in providers.json "signIn"
// (OpenRouter's PKCE flow). The flow is signin.js; these routes start and stop it from the desk window only and keep its
// key through the one key door, like a typed key, and only on a key store that seals keys at rest.
const SEALING = new Set(['windows', 'keychain', 'secret-tool', 'file']);
/** The maker's sign-in data, or null: no field, no button. */
export function signInOf(def) {
  const s = def?.signIn;
  return s && s.kind === 'pkce' && /^https:\/\//.test(String(s.authUrl || '')) && /^https:\/\//.test(String(s.exchangeUrl || '')) ? s : null;
}
const capView = (c) => (c && Number(c.minor) > 0 && /^[A-Z]{3}$/.test(String(c.currency || '')) ? { minor: Number(c.minor), currency: c.currency } : null);
const cleanCode = (c) => (/^[a-z][a-z_]{0,39}$/.test(String(c || '')) ? String(c) : 'failed');
const MAX_CAP = 1e6;   // the maker takes a limit below 1,000,000 dollars; anything else would mean no limit there
/** The cap of a signed-in key: limit in US dollars for the maker (never 0), and cap to show in the currency it was set in.
 *  His monthly spend limit (hundredths of his currency) converted with usdRates; none set: no cap; a limit below one cent:
 *  { tooSmall } (a typed cap would be above it); no rate for his currency: the cap he typed in dollars, else { needCap }. */
export function signInCap({ perMonth, currency, rates = providersFile.usdRates || {}, typed } = {}) {
  const month = Number(perMonth);
  if (!(month > 0)) return { limit: undefined, cap: null };
  const rate = Number(rates[currency]);
  if (rate > 0) { const usd = Math.floor(month / rate) / 100; if (usd < 0.01) return { tooSmall: true }; if (usd < MAX_CAP) return { limit: usd, cap: { minor: month, currency } }; }
  const t = Math.floor(Number(typed) * 100) / 100;
  if (Number.isFinite(t) && t >= 0.01 && t < MAX_CAP) return { limit: t, cap: { minor: Math.round(t * 100), currency: 'USD' } };
  return { needCap: true };
}
/** POST /signin { provider, cap? } -> { url }; GET /signin -> { running, provider } | { running: false }; DELETE /signin.
 *  Sign-out is the ordinary key delete. start: the flow's startSignIn; defs: the providers' data. */
export function signinRoutes(ctx, { start = null, defs = providersFile.providers } = {}) {
  let flow = null;   // one at a time: { provider, ac, handle }
  const S = (k) => ctx.settings.get(k);
  const sealed = () => { try { return SEALING.has(ctx.model.keysKept?.()?.where); } catch { return false; } };
  const said = (provider, ok, code) => ctx.events.emit('models', { change: 'signin', provider, ok, ...(code ? { code } : {}) });
  const end = (code) => { const f = flow; if (!f) return; flow = null; f.ac.abort(); try { f.handle?.stop?.(); } catch {} said(f.provider, false, code); };
  ctx.panic.onStop?.(() => end('halted'));
  ctx.events.on?.((type, data) => { if (type === 'settings' && data?.online === false) end('offline'); });
  const deny = (res, error, status, extra = {}) => ctx.json(res, { error, ...extra }, status);
  ctx.route('POST', '/signin', async (req, res, { body, owner }) => {
    if (!owner) return deny(res, 'Sign-in starts only from the desk itself.', 403);
    const provider = String(body?.provider || ''); const def = Object.hasOwn(defs, provider) ? defs[provider] : null; const si = signInOf(def);
    if (!si) return deny(res, 'This provider offers no sign-in. Add a key instead.', 400);
    if (ctx.incognito) return deny(res, 'Incognito keeps no key. Sign in from your own space.', 409, { code: 'incognito' });
    if (!sealed()) return deny(res, 'Sign-in needs a key store that locks saved keys on this PC. Add a key instead.', 409, { code: 'not_sealed' });
    if (ctx.panic.halted) return deny(res, 'Everything is stopped. Press Resume first.', 409, { code: 'halted' });
    if (S('online') === false) return deny(res, 'The desk is offline.', 409, { code: 'offline' });
    if (flow) return deny(res, 'A sign-in is running. Finish it or stop it first.', 409, { code: 'running' });
    const c = signInCap({ perMonth: S('spend.perMonth'), currency: S('currency'), typed: body?.cap });
    if (c.tooSmall) return deny(res, 'Your monthly spend limit is under one US cent, too small for a cap there. Raise it in Settings › Payments, or add a key instead.', 400, { code: 'cap_too_small' });
    if (c.needCap) return deny(res, `Type a cap in US dollars, the currency ${def.name} uses.`, 400, { needCap: true, capCurrency: 'USD' });
    let go = start;
    if (!go) { try { ({ startSignIn: go } = await import('./signin.js')); } catch { go = null; } }
    if (typeof go !== 'function') return deny(res, 'Sign-in could not start. Add a key instead.', 503);
    if (flow) return deny(res, 'A sign-in is running. Finish it or stop it first.', 409, { code: 'running' });
    const ac = new AbortController(); const me = { provider, ac, handle: null }; flow = me;
    const onDone = (r) => {
      if (flow !== me) return;   // stopped, ended by Panic or Offline: whatever comes after is dropped
      flow = null; ac.abort();
      if (!r?.ok || typeof r.key !== 'string' || !r.key) return said(provider, false, cleanCode(r?.code));
      // not kept: said here, and thrown so the flow's tab says sign-in did not finish
      if (!sealed()) { said(provider, false, 'not_sealed'); throw new Error('not_sealed'); }
      try { ctx.model.keys.add(provider, r.key, `${def.name} account`, { via: 'signin', cap: c.cap }); } catch { said(provider, false, 'not_saved'); throw new Error('not_saved'); }
      ctx.activity?.(`Signed in to ${def.name}`, 'Its key is kept on this PC like a typed key.');
      said(provider, true);
    };
    try {
      me.handle = await go({ provider, signIn: si, fetch: (u, o) => ctx.fetch(u, o), limit: c.limit, signal: ctx.panic.child ? ctx.panic.child(ac.signal) : ac.signal, onDone,
        keyStore: (() => { try { return ctx.model.keysKept?.()?.where; } catch { return undefined; } })(), isOffline: () => S('online') === false, isHalted: () => !!ctx.panic.halted });
    } catch (e) {
      if (flow === me) { flow = null; ac.abort(); }
      return deny(res, 'Sign-in could not start. Try again.', 502, { code: cleanCode(e?.code) });
    }
    // the page opens only the maker's own sign-in page
    if (flow !== me || !String(me.handle?.url || '').startsWith(si.authUrl + '?')) {
      if (flow === me) end('failed'); else { try { me.handle?.stop?.(); } catch {} }
      return deny(res, 'Sign-in could not start. Try again.', 502, { code: 'failed' });
    }
    ctx.json(res, { url: String(me.handle.url) });
  });
  ctx.route('GET', '/signin', (req, res) => ctx.json(res, flow ? { running: true, provider: flow.provider } : { running: false }));
  ctx.route('DELETE', '/signin', (req, res, { owner }) => {
    if (!owner) return deny(res, 'Sign-in is stopped only from the desk itself.', 403);
    end('stopped'); ctx.json(res, { ok: true });
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const plainDay = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };
/** The owner's five ways to rotate several keys, in his words. */
export const ROTATE_NAMES = Object.freeze({ one: 'One key only', next: 'Next key at a limit', turns: 'Take turns', least: 'Least used today', free: 'Free keys first' });
/** The warning beside the choice: the provider's own read sentence with its date and the page that was read, for every
 *  provider whose rule (providers.json "pool") is not 'allowed'. A provider with no entry counts as not read. */
export function poolWarn(def) {
  const p = def?.pool || {};
  if (p.rule === 'allowed') return { warn: null, source: null };
  return { warn: poolSaid(def), source: p.source || null };
}
/** The provider's own read sentence with its date. */
export function poolSaid(def) {
  const p = def?.pool || {}; const said = p.rule === 'not-read' ? '' : String(p.said || '').replace(/\.$/, ''); const read = plainDay(p.read);
  return said ? `${said}${read ? ` (read ${read})` : ''}.` : `${def?.name}'s terms on several keys: not checked.`;
}
export function lanUrl(u) {
  let s = String(u || '').trim().replace(/\/$/, '');
  if (!/^https?:\/\//.test(s)) s = 'http://' + s;
  if (/:11434$/.test(s)) s += '/v1';                 // a plain Ollama address: use its OpenAI-compatible path
  return s;
}
const seconds = (ms) => { const s = Math.round(ms / 100) / 10; return `${s} second${s === 1 ? '' : 's'}`; };
/** Why a Test failed, in plain words, from the last thing the door tried. */
export function testReason(e) {
  const last = String(e?.attempts?.at(-1)?.error || '');
  const m = last || String(e?.message || e || '');
  // held because paid model calls are off: not a failed key; the door's own line names the key and where to switch
  if (e?.attempts?.at(-1)?.kind === 'paid_off' && /^No model answered: /.test(String(e?.message || ''))) return 'Skipped: ' + String(e.message).replace(/^No model answered: /, '');
  if (m === POOL_REST) { const name = providersFile.providers[e.attempts.at(-1).provider]?.name || 'This provider'; return `Skipped: ${name} is at its limit on your other key, and its keys are set to One key only. Try again in a few minutes.`; }
  const keyed = providersFile.providers[e?.attempts?.at(-1)?.provider]?.name;   // a provider of the owner's keys, by name
  // a quota answer: the door rests that key 15 minutes (model-door.js), and the line carries the provider's own words
  if (keyed && /HTTP 429/.test(m) && /quota|per day|daily/i.test(m)) { const w = m.replace(/^.*?HTTP 429:?\s*/, '').trim(); return `${keyed} answered that this key has used its quota (it said: "${w.length > 100 ? w.slice(0, 100).trimEnd() + '...' : w}"). The desk waits 15 minutes before using it again.`; }
  if (keyed && /HTTP 429/.test(m)) return `${keyed} answered that this key is at its limit right now (too many requests). Try again in a minute.`;
  if (/^not available$/.test(m)) return 'Not available: no working key, or the key was refused recently and is cooling down.';
  if (/answered with a notice/i.test(m)) return `It answered with something else: "${m.replace(/^.*?not a reply:\s*/i, '').slice(0, 120)}"`;
  if (/model.{0,20}loading|loading model/i.test(m)) return 'The model is still loading. Try again in a minute.';
  if (/^Empty reply/.test(m)) return 'It answered with nothing.';
  if (/HTTP 5\d\d/.test(m)) return `The provider had a problem on its side (${m.match(/HTTP 5\d\d/)[0]}). Try again later.`;
  if (/ECONNREFUSED|fetch failed|ENOTFOUND|EAI_AGAIN/i.test(m + ' ' + (e?.cause?.code || ''))) return 'Nothing answers at this address.';
  return plainError(last ? new Error(last) : e);
}
export function plainError(e) {
  const m = String(e?.message || e || 'Something went wrong');
  if (/HTTP 401|HTTP 403/.test(m)) return 'The key was refused (not valid or not allowed).';
  if (/HTTP 429/.test(m)) return 'Too many requests right now. Try again in a minute.';
  const wait = m.match(/No answer within ([\d.]+) seconds/); if (wait) return `No answer within ${seconds(Number(wait[1]) * 1000)}.`;
  if (/not available/.test(m) && /No model answered/.test(m)) return 'Not available: no working key, or the key was refused recently and is cooling down.';
  if (/timeout|aborted due to timeout/i.test(m)) return 'No answer in time.';
  return m.replace(/\s*\{.*$/, '').slice(0, 220);
}
