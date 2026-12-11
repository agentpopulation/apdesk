// Your company: the research job's three steps. No research logic of its own: the Research module's company brief and deep
// research, and Bench's profile and competitor look-ups, do the work. This file gives them doors with a small fixed budget
// per step (pages, searches, model answers), reads every page through the Search module's reader on this PC (website rules,
// Offline and Panic hold; no reading service), asks the model on this PC first and free models after it, and turns what
// comes back into findings. A finding is kept only when its quote is on the page it names, checked again here.
import { companyBrief } from '../research/company.js';
import { runDeep } from '../research/deep.js';
import { quoteOnPage, numbersIn, norm, host, verifyQuote, DATA_RULE, asSource } from '../research/util.js';
import { saysNotFound, CHALLENGE_TITLE } from '../search/reader.js';
import { business, competitors } from '../bench/activities.js';
import { modelOrder } from '../bench/engine.js';
import { isLocalAddress } from '../../app/core/offline.js';

/** Each step's budget: pages read, web searches, model answers. The page states these in plain words (BUDGET_WORDS). */
export const BUDGET = Object.freeze({
  find: { pages: 0, searches: 1, calls: 0 },
  site: { pages: 8, searches: 0, calls: 2 },
  competitors: { pages: 9, searches: 3, calls: 3 },
  market: { pages: 6, searches: 3, calls: 8 },
  files: { pages: 0, searches: 0, calls: 2 },   // one model answer per file (learn.js); a second model only when the first gives none
});
export const STEPS = ['site', 'competitors', 'market'];
// the own-site addresses the company brief guesses after the home page (modules/research/company.js, OWN_PATHS)
const GUESSED = new Set(['/about', '/about-us', '/company', '/team', '/our-team', '/leadership', '/contact', '/contact-us', '/news', '/press']);
export const STEP_TITLES = { find: 'Looking for your site', site: 'Your own site', competitors: 'Your competitors', market: 'Your market' };
const n = (k, one, many = one + 's') => `${k} ${k === 1 ? one : many}`;
export const BUDGET_WORDS = {
  find: `one web search for your company name and country; nothing is read`,
  site: `up to ${n(BUDGET.site.pages, 'page')} of your own site (home, about, contact and the like), no web search, up to ${n(BUDGET.site.calls, 'model answer')}`,
  competitors: `up to ${n(BUDGET.competitors.searches, 'web search', 'web searches')}, up to 6 pages that list companies like yours and the home page of up to 3 of them, up to ${n(BUDGET.competitors.calls, 'model answer')}`,
  market: `up to ${n(BUDGET.market.searches, 'web search', 'web searches')}, up to ${n(BUDGET.market.pages, 'page')}, up to ${n(BUDGET.market.calls, 'model answer')}`,
};
export const GROUPS = { site: 'company', competitors: 'competitors', market: 'market' };
const COUNTRY = { US: 'the USA', GB: 'the UK', CA: 'Canada', AU: 'Australia', DE: 'Germany', FR: 'France', SG: 'Singapore', AE: 'the UAE', NZ: 'New Zealand', IE: 'Ireland', ZA: 'South Africa', IN: 'India', NG: 'Nigeria', KE: 'Kenya', BR: 'Brazil', MX: 'Mexico', JP: 'Japan' };
export const countryName = (cc) => { const c = String(cc || '').toUpperCase(); if (COUNTRY[c]) return COUNTRY[c]; try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch { return c; } };
const clip = (v, k) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > k ? s.slice(0, k - 1).replace(/\s+\S*$/, '') + '…' : s; };
const fail = (code, message) => Object.assign(new Error(message), { code });
const isStop = (e, signal) => signal?.aborted || ['aborted', 'halted', 'offline'].includes(e?.code) || e?.name === 'AbortError';

/**
 * doors(ctx, { signal, record }) -> { forStep(step) }: one set of doors per step, each with its own count.
 *   record(event): every page read, search and model answer of the run, for the run's own record (never shown raw).
 * A door past its budget refuses with code 'budget'; the Research and Bench code treats that as "not read" or "no answer".
 */
export function doors(ctx, { signal, record = () => {} } = {}) {
  const pages = new Map();   // url -> { url, finalUrl, title, text, fetchedAt }: every page this run read, for the quote checks
  const keyOf = (u) => String(u || '').replace(/#.*$/, '').replace(/\/+$/, '').replace(/^https?:\/\/(www\.)?/i, '').toLowerCase();
  let orderCache = null;
  const order = async () => (orderCache ||= await modelsInOrder(ctx));
  const offSite = new Set();   // own-site pages that went to another site: refused again without a second read
  const whyNot = new Map();    // url key -> the reader's own words for a page that was not read
  const notFound = new Set();  // url keys of pages that say they were not found though the site answered 200
  const probes = new Map();    // host -> { text, wait }: the one probe of the run for an address that cannot exist, failed ones too
  const ownRead = new Map();   // own-site url key -> url: every own page kept in this run, judged against its host's probe
  const labelsAt = new Map();  // own-site url key -> { host, labels }: the link and button texts of each own page read, withdrawn ones too
  const hostsSeen = new Set(); // hosts a search returned or a page was read from in this run: the only ones a site: search may name
  const browserDoor = { off: false, tried: false };   // the owner's own site through the Browser module's page reader
  const sameHost = (a, b) => a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
  const seen = (h) => [...hostsSeen].some((x) => sameHost(x, h));
  const nfError = () => Object.assign(fail('http', 'The page says it was not found, though the site answered 200; not used.'), { status: 404 });
  /** A page whose title or first heading says it was not found. */
  const isNotFound = (p) => saysNotFound(p.title, p.text, p.heading);
  /** One page shown for an address that cannot exist: the first time a guessed address (the company brief's list) of the
   *  own site is read, the site is asked once per host for /a-page-that-is-not-here-xxxxxxxx through the same reading door
   *  (Offline, the security level and Stop hold; no page budget). Texts are compared without the address asked for, its
   *  path and digits, so a page that names the missing address is the same page. When the probe came back as a read page,
   *  every own page with its text is not used: the home page's text is the home page again, counted once; any other is
   *  withdrawn. A probe that came back as anything else (404, an error, a bot check) withdraws nothing. */
  const SAME_WHY = 'The site shows this same page for an address that does not exist; not used.';
  const PROBE_NOTE = 'Asked the site for an address that does not exist, to see what it shows for one.';
  const flat = (q, at) => norm([at.href, at.host + at.pathname, at.pathname].filter((x) => x.length > 1).reduce((t, x) => t.split(x).join(' '), String(q.text || ''))).replace(/\d+/g, '').replace(/\s+/g, ' ').trim().slice(0, 20000);
  /** Returns the home page for a page that is the home page again, 'same' for one to withdraw, else null. */
  function judge(k, url, p) {
    const u = new URL(url); const pr = probes.get(u.host); const hk = keyOf(`${u.origin}/`);
    if (!pr?.text || k === hk || flat(p, u) !== pr.text) return null;
    const home = pages.get(hk);
    return home && flat(home, new URL(home.finalUrl || home.url || `${u.origin}/`)) === pr.text ? home : 'same';
  }
  function probe(search, u, step, hop) {
    if (probes.has(u.host)) return probes.get(u.host).wait;
    const pr = { text: null }; probes.set(u.host, pr);
    const at = new URL(`${u.origin}/a-page-that-is-not-here-${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')}`);
    pr.wait = (async () => {
      const t0 = Date.now();
      try {
        const q = await search.read(at.href, { signal, noService: true, ...(hop ? { hop } : {}) });
        if (q?.status === 200 && q.text) pr.text = flat(q, at);
        record({ step, kind: 'probe', url: at.href, ok: true, note: PROBE_NOTE, ms: Date.now() - t0 });
      } catch (e) {
        record({ step, kind: 'probe', url: at.href, ok: false, note: PROBE_NOTE, why: clip(e.message, 160), ms: Date.now() - t0 });
        if (isStop(e, signal)) throw e;
      }
      // the own pages read before the probe answered are judged too
      for (const [x, xu] of ownRead) {
        if (notFound.has(x) || !pages.has(x) || new URL(xu).host !== u.host) continue;
        const r = judge(x, xu, pages.get(x));
        if (r === 'same') { const tp = pages.get(x); notFound.add(x); pages.delete(x); if (tp?.finalUrl) pages.delete(keyOf(tp.finalUrl)); record({ step, kind: 'read', url: xu, ok: false, why: SAME_WHY }); }
        else if (r) { pages.set(x, r); labelsAt.delete(x); }
      }
    })();
    return pr.wait;
  }
  // pick: one model the owner chose for this step ({ provider, model }); only it is asked, never another one in its place
  function forStep(step, { onlyHost = null, onlyLocal = false, noLocal = false, pick = null } = {}) {
    const B = BUDGET[step]; const used = { pages: 0, searches: 0, calls: 0 };
    const answered = [];   // the name of each model that answered in this step, as the model door names it
    const mine = new Set();   // pages this step used, read now or taken from the run's cache: each counts once
    const take = (k) => {
      if (signal?.aborted) throw fail('aborted', 'Stopped');
      if (used[k] >= B[k]) throw fail('budget', `the ${k === 'calls' ? 'model answer' : k === 'pages' ? 'page' : 'search'} budget of this step was used up`);
      used[k]++;
    };
    const search = ctx.modules.api('search');
    const api = {
      newCache: () => new Map(),
      async search(q, opts = {}) {
        if (!search?.search) throw fail('no_search', 'Search is off');
        // a site: term names a host only when a search returned it or a page of it was read here: never a host the model made up
        const left = []; const q2 = String(q).replace(/(^|\s)site:(\S+)/gi, (m, sp, h) => { const hh = host('https://' + h.replace(/^https?:\/\//i, '')); if (hh && seen(hh)) return m; left.push(hh || h); return sp; }).replace(/\s+/g, ' ').trim();
        if (left.length) record({ step, kind: 'search', query: clip(q, 160), note: `site: ${left.join(', ')} left out: no search returned it and no page of it was read` });
        if (!q2) return [];
        take('searches');
        const t0 = Date.now(); const r = await search.search(q2, { count: Math.min(8, opts.count || 6), signal });
        for (const x of r || []) { const h = host(x?.url || ''); if (h) hostsSeen.add(h); }
        record({ step, kind: 'search', query: clip(q2, 160), results: (r || []).length, ms: Date.now() - t0 });
        return r || [];
      },
      async read(url, opts = {}) {
        if (!search?.read) throw fail('no_search', 'Search is off');
        if (onlyHost && host(url) !== onlyHost && !host(url).endsWith('.' + onlyHost)) throw fail('blocked', 'not your own site, so not read in this step');
        const k = keyOf(url);
        const notOwn = () => fail('blocked', 'went to another site, so it is not read as your own site');
        if (onlyHost && offSite.has(k)) throw notOwn();
        if (notFound.has(k)) throw nfError();
        if (pages.has(k)) { if (!mine.has(k)) { take('pages'); mine.add(k); } return pages.get(k); }
        take('pages'); mine.add(k);
        const t0 = Date.now();
        try {
          const p = await search.read(url, { signal, noService: true, ...(opts.hop ? { hop: opts.hop } : {}) });   // on this PC only: never a reading service
          if (onlyHost) { const fh = host(p.finalUrl || url); if (fh !== onlyHost && !fh.endsWith('.' + onlyHost)) { offSite.add(k); record({ step, kind: 'read', url, ok: false, why: 'went to another site', ms: Date.now() - t0 }); throw notOwn(); } }
          if (onlyHost && Array.isArray(p.linkLabels)) labelsAt.set(k, { host: onlyHost, labels: new Set(p.linkLabels.map(clean).filter((x) => x.length >= 2)) });
          if (isNotFound(p)) { notFound.add(k); throw nfError(); }
          if (onlyHost && GUESSED.has(new URL(url).pathname.replace(/\/+$/, '').toLowerCase())) await probe(search, new URL(url), step, opts.hop);
          const same = onlyHost ? judge(k, url, p) : null;
          if (same === 'same') { notFound.add(k); throw Object.assign(fail('http', SAME_WHY), { status: 404 }); }
          if (same) { pages.set(k, same); labelsAt.delete(k); record({ step, kind: 'read', url, ok: true, chars: 0, ms: Date.now() - t0, why: 'the home page again, counted once' }); return same; }
          return keep(k, url, p, t0);
        } catch (e) {
          if (e.code === 'empty' && onlyHost && !isStop(e, signal)) { const b = await inBrowser(k, url, e, t0); if (b) return b; }
          whyNot.set(k, { code: e.code || null, message: String(e.message || '') });
          if (e.code !== 'blocked') record({ step, kind: 'read', url, ok: false, why: clip(e.message, 160), ms: Date.now() - t0 }); throw e;
        }
      },
    };
    function keep(k, url, p, t0, via = '') {
      const page = { ...p, fetchedAt: p.fetchedAt || new Date().toISOString() };
      pages.set(k, page); if (p.finalUrl) { pages.set(keyOf(p.finalUrl), page); mine.add(keyOf(p.finalUrl)); }
      if (onlyHost) ownRead.set(k, url);
      for (const u of [url, p.finalUrl]) { const h = host(u || ''); if (h) hostsSeen.add(h); }
      record({ step, kind: 'read', url, ok: true, chars: String(p.text || '').length, ms: Date.now() - t0, ...(via ? { via } : {}) });
      return page;
    }
    /** A page of the owner's own site that came back with no text because it is built in the browser: read through the
     *  Browser module's page reader when that module is on (the door research uses; it asks the owner and never goes past
     *  a bot check). Never for another site. null when there is no such door or it gave no text. */
    async function inBrowser(k, url, e, t0) {
      const browser = ctx.modules.api('browser');
      if (!browser?.readPage) { browserDoor.off = true; return null; }
      browserDoor.tried = true;
      try {
        if (search.checkUrl) await search.checkUrl(url);
        const r = await browser.readPage(url, { signal });
        const fu = String(r?.url || url); const fh = host(fu);
        const text = String(r?.text || '');
        if (r?.blocked === 'human-check') { browserDoor.check = String(r.hint || ''); record({ step, kind: 'read', url, ok: false, why: clip(r.hint || 'A human check is on this page.', 160), ms: Date.now() - t0 }); return null; }
        if (fh !== onlyHost && !fh.endsWith('.' + onlyHost)) return null;
        if (text.length < 80 || CHALLENGE_TITLE.test(r?.title || '')) return null;
        return keep(k, url, { url, finalUrl: fu, status: 200, kind: 'rendered', title: r?.title || fh, text: text.slice(0, 200000), fetchedAt: new Date().toISOString() }, t0, 'the Browser module');
      } catch (e2) { if (isStop(e2, signal)) throw e2; record({ step, kind: 'read', url, ok: false, why: clip(`In the browser too: ${e2.message}`, 160), ms: Date.now() - t0 }); return null; }
    }
    const answers = [];   // every JSON answer a model gave in this step: what was proposed, to count what the checks removed
    async function chat(o) {
      const list = pick ? [pick] : (await order()).filter((m) => (onlyLocal ? m.why === 'local' : noLocal ? m.why !== 'local' : true));
      if (!list.length) throw fail('nomodel', 'No model is ready: there is no model on this PC and no free model is switched on.');
      let last = null;
      for (const m of list) {
        take('calls');
        const t0 = Date.now();
        try {
          const { signal: s, agentId: _a, model: _m, ...rest } = o;
          const r = await ctx.model.chat({ ...rest, model: { provider: m.provider, model: m.model }, signal: s || signal });
          record({ step, kind: 'model', label: r.label || m.provider, ms: Date.now() - t0, ok: true, ...(step === 'files' ? {} : { answer: String(r.text ?? JSON.stringify(r.json ?? '')).slice(0, 6000) }) });
          const who = clip(r.label || m.label || m.provider, 80); if (!answered.includes(who)) answered.push(who);
          if (r.json && typeof r.json === 'object') answers.push(r.json);
          return r;
        } catch (e) {
          record({ step, kind: 'model', label: m.provider, ms: Date.now() - t0, ok: false, why: clip(e.message, 200) });
          if (signal?.aborted || o.signal?.aborted || ['aborted', 'halted', 'budget'].includes(e.code)) throw e;
          last = e;
        }
      }
      throw last || fail('nomodel', 'No model answered.');
    }
    // the ctx the Research module's functions are given: these doors, and no report file, browser or other fetch
    const researchCtx = {
      modules: { api: (id) => (id === 'search' ? api : ['office', 'browser'].includes(id) ? null : ctx.modules.api(id)) },
      // an online model the owner chose gets only what the sentence before his yes names: not the agent's standing instructions
      model: { chat }, settings: ctx.settings, agents: pick ? { ...ctx.agents, systemPrompt: (_id, extra = '') => extra } : ctx.agents, log: (...a) => ctx.log(...a),
      async fetch() { throw fail('budget', 'this step reads pages only through the Search module'); },
      approval: { async request() { return { ok: false, reason: 'the Your company page keeps no report file' }; } },
      workspacePath: (...p) => ctx.workspacePath(...p),
    };
    return { api, chat, used, researchCtx, answered, answers };
  }
  /** Site-wide labels: a link or button text on two or more different own pages read in this run is a menu
   *  label of every page, whatever its tags or class names (a footer or menu repeats on every page; a product list sits on
   *  one). Withdrawn pages' labels are compared too, but only when two or more real own pages were read. */
  const clean = (x) => String(x).replace(/\s+/g, ' ').trim();
  function siteLabels(h) {
    const own = [...labelsAt].filter(([, v]) => v.host === h);
    if (own.filter(([k]) => !notFound.has(k) && pages.has(k)).length < 2) return [];
    const count = new Map(); for (const [, v] of own) for (const l of v.labels) count.set(l, (count.get(l) || 0) + 1);
    return [...count].filter(([, c]) => c >= 2).map(([l]) => l);
  }
  function pageFor(u) {
    const k = keyOf(u); const p = notFound.has(k) ? null : pages.get(k) || null; if (!p) return null;
    const h = [...new Set([...labelsAt.values()].map((v) => v.host))].find((x) => { const ph = host(u); return ph === x || ph.endsWith('.' + x); });
    const wide = h ? siteLabels(h) : []; return wide.length ? { ...p, menuLabels: [...(p.menuLabels || []), ...wide] } : p;
  }
  return { forStep, pages, record, pageFor, whyNot: (u) => whyNot.get(keyOf(u)) || null, notFound, browserDoor };
}

/** The models a step may ask, in order: the model on this PC first, then free ones; a paid one only when the owner's own
 *  paid switch is already on (Settings; never turned on here). [] when none is ready. While "Paid model calls" is off a
 *  free-signup key the owner did not mark Free tier counts as paid (the door would hold it), so it is not listed. */
export async function modelsInOrder(ctx) {
  const providers = typeof ctx.model.providers === 'function' ? ctx.model.providers() : {};
  const paidOn = ctx.settings.get('spend.paidModels') === true;
  const keys = (paidOn ? null : ctx.model.keys?.list?.()) || {};
  const tiers = Object.fromEntries(Object.entries(providers || {}).map(([k, v]) => [k, v?.tier === 'free-signup' && k !== 'openrouter' && !paidOn && !(keys[k] || []).some((x) => x.enabled && x.meta?.tier === 'free') ? 'paid' : v?.tier]));
  // a LAN node at an address outside this PC and the owner's network is an online model: free with no key, paid with one
  // (the door holds it while paid calls are off, so it is not listed then)
  // a LAN node that answers as a model gateway may pass the text on to online and paid keys: paid, and only while paid calls
  // are on (the door holds it otherwise). An Ollama at an address outside this PC and the owner's network is a free online model.
  const nodes = ctx.settings.get('network.lanNodes') || [];
  const ob = ctx.settings.get('ollama.baseUrl');
  const ollamaHere = typeof ctx.model.onThisPcOrNetwork === 'function' ? ctx.model.onThisPcOrNetwork('ollama') : !ob || isLocalAddress(ob);
  return modelOrder(await ctx.model.active(), { mode: paidOn ? 'paid' : 'free', tiers, paidAllowed: (p) => paidOn && (p === 'openrouter' || p.startsWith('lan:')) })
    .map((m) => {
      if (m.why !== 'local') return m;
      if (m.provider === 'ollama') return ollamaHere ? m : { ...m, why: 'free' };
      const n = m.provider.startsWith('lan:') ? nodes.find((x) => x && 'lan:' + x.id === m.provider) : null; return !n || isLocalAddress(n.baseUrl) ? m : !n.apiKey ? { ...m, why: 'free' } : paidOn ? { ...m, why: 'paid' } : null;
    })
    .filter(Boolean);
}

/** The online models the market step may be given, from the same order (free ones first; a paid one only when the paid
 *  switch already allows it), each with the name the Models page gives it and a key to pick it by. [] when none can be used. */
export async function onlineModels(ctx) {
  const active = await ctx.model.active();
  const name = (p) => clip(active.find((a) => a.provider === p)?.label || p, 80);
  return (await modelsInOrder(ctx)).filter((m) => m.why !== 'local')
    .map((m) => ({ key: `${m.provider}|${m.model || ''}|${m.why}`, provider: m.provider, model: m.model, why: m.why, label: name(m.provider),
      // the built-in Free API passes the text on to other hosts: they are named too
      hosts: (active.find((a) => a.provider === m.provider)?.upstreams || []).map((u) => clip(u.name, 60)).filter(Boolean) }));
}

/** The checks every finding passes, whatever proposed it: its quote is on the page it names (read in this run), every
 *  number in its line (a price, a phone number, a figure) is in that quote, and the line without its label says what the
 *  quote says (Research's own claim check: at least half its words in the quote, the same numbers, the same "not"). A
 *  street, opening hours or "best" the quote does not hold drops the line. Returns the finding, or null to drop it. */
export function checked(f, pageFor) { return checkWhy(f, pageFor).f || null; }
/** The same checks, with the reason a line is left out: { f } when it is kept, { why } when it is not. */
export function checkWhy(f, pageFor) {
  const page = pageFor(f.url); if (!page) return { why: 'its page was not read, or says it was not found' };
  const quote = String(f.quote || '').trim(); if (!quote || !quoteOnPage(quote, page.text).ok) return { why: 'its quote is not on its page' };
  if (menuRun(quote, page.text, page.menuLabels)) return { why: 'its quote is a run of menu labels, not a sentence' };
  const inQuote = new Set(numbersIn(quote).map((x) => x.v));
  if (numbersIn(f.line).some((x) => !inQuote.has(x.v))) return { why: 'a number in it is not in its quote' };
  const out = { ...f, quote: clip(quote, 400), title: clip(f.title || page.title || host(f.url), 160), readAt: page.fetchedAt };
  if (!verifyQuote(quote, page.text, claimOf(f)).ok || !saysOnly(claimOf(f), quote)) {
    // the quote is the page's own words but the line says more or other: the quote alone is shown, marked as such. A profile
    // line, a rule, or a line of no named kind stays drop-only, so a raw quote never becomes "What you do" or a standing instruction.
    if (!QUOTE_ONLY.has(f.kind)) return { why: 'its quote does not say it' };
    return { f: { ...out, line: out.quote, quoteOnly: true } };
  }
  return { f: out };
}

const QUOTE_ONLY = new Set(['fact', 'market', 'competitor']);

/** A quote that is a run of menu labels, not a sentence (a check on outside content): (i) it is made only of the page's
 *  own menu labels (the links of its <nav>, <footer> and <header> outside the main text, as the reader gives them; a page
 *  read in the browser has none), one after another; or (ii) it has three or more glued joins, a small letter followed
 *  by a capital, where links ran together ("PolicySuppliersDistributorsOur"). pageText is not used; kept for callers. */
export function menuRun(quote, pageText = '', menuLabels = null) {
  const q = String(quote || '').replace(/\s+/g, ' ').trim().toLowerCase(); if (!q) return true;
  if ((String(quote).match(/\p{Ll}\p{Lu}/gu) || []).length >= 3) return true;
  const labels = [...new Set((Array.isArray(menuLabels) ? menuLabels : []).map((x) => String(x).replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean))];
  if (!labels.length) return false;
  // can the quote be cut into labels, one after another (with or without a space between)? A label under 3 characters
  // ("A" of an A-Z index) counts only as a whole word: the quote's start or a space before it, its end or a space after it.
  const ok = new Array(q.length + 1).fill(false); ok[0] = true;
  const whole = (at, l) => l.length >= 3 || ((at === 0 || q[at - 1] === ' ') && (at + l.length === q.length || q[at + l.length] === ' '));
  for (let i = 0; i < q.length; i++) {
    if (!ok[i]) continue;
    const at = q[i] === ' ' ? i + 1 : i; if (at === q.length) { ok[at] = true; continue; }
    for (const l of labels) if (q.startsWith(l, at) && whole(at, l)) ok[at + l.length] = true;
  }
  return ok[q.length];
}

/** A finding may only say what its quote says: every word of its claim (three letters or more, apart from joining words) is
 *  in the quote, allowing a plain plural or an -s, -es, -ing ending. "open daily", "best" or a street the quote lacks fails. */
const JOIN = new Set('and the for with that from are its our their this which these those was were has have had into who whom whose than then them they there also you your'.split(' '));
const forms = (w) => { const o = new Set([w]); if (w.endsWith('ies')) o.add(w.slice(0, -3) + 'y'); if (w.endsWith('es')) o.add(w.slice(0, -2)); if (w.endsWith('s')) o.add(w.slice(0, -1)); if (w.endsWith('ing')) { o.add(w.slice(0, -3)); o.add(w.slice(0, -3) + 'e'); } return [...o]; };
const tokens = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const claimWords = (s) => tokens(s).filter((w) => w.length >= 3 && /\p{L}/u.test(w) && !JOIN.has(w));
const formSet = (words) => new Set(words.flatMap(forms));
const sameWord = (a, b) => forms(a).some((x) => forms(b).includes(x));
export function saysOnly(claim, quote) { const q = formSet(tokens(quote)); return claimWords(claim).every((w) => forms(w).some((x) => q.has(x))); }

/** A finding's line without the label the desk put in front of it ("Where: ", "<competitor name>: ", "<name> price, as the
 *  page states it: "): what the model claimed, to compare with the quote. */
export function claimOf(f) {
  let s = String(f.line || '').replace(/^(Sells|Buyers|Where|Size|Describes itself as): /, '');
  const nm = String(f.data?.name || '');
  if (nm) for (const pre of [`${nm} price, as the page states it: `, `${nm}: `]) if (s.startsWith(pre)) { s = s.slice(pre.length); break; }
  return s;
}

/** No site given: one search for the name and the country, and the sites found. Nothing is read; the user picks one or none. */
export async function findSite(ctx, d, { name, country, signal }) {
  const s = d.forStep('find');
  const b = await companyBrief(s.researchCtx, { name: `${name} ${countryName(country)}`.trim(), site: '', signal });
  return (b.candidates || []).slice(0, 5);
}

/** A Bench helper (activities.js) on these doors: no Bench budget, no Bench items; items come back in `items`. */
function benchHelper(ctx, s, { signal, about, name, site, country, maxReads = Infinity, readAs = (u) => u }) {
  const items = []; let reads = 0;
  const settings = { get: (k) => (k === 'business.about' ? about : k === 'companyName' ? name : k === 'country' ? country : ctx.settings.get(k)) };
  return { items, b: { signal, settings, site, api: (id) => (id === 'research' ? ctx.modules.api('research') : null), ask: (o) => s.chat(o), search: (q) => s.api.search(q), read: (u) => { if (++reads > maxReads) throw fail('budget', 'the page budget for lists of companies was used up'); return s.api.read(readAs(u, reads)); }, item: (x) => { items.push(x); return 'x' + items.length; }, note() {} } };
}

const PROFILE_WORD = { Sells: 'sells', Buyers: 'buyers', Where: 'where' };
/** The models a look-up step may ask: the one online model the owner chose for it after reading what it sends, else only
 *  the model on this PC (never a free online model in its place). */
const onlyMine = (pick) => (pick ? { pick } : { onlyLocal: true });
/** Step (a): the company's own site. The company brief (Research) and the short profile (Bench), both on the own site only. */
export async function siteStep(ctx, d, { name, site, country, signal, onStep = () => {}, pick = null }) {
  const domain = host(/^https?:\/\//i.test(site) ? site : 'https://' + site);
  const s = d.forStep('site', { onlyHost: domain, ...onlyMine(pick) });
  const out = []; let note = '';
  const brief = await companyBrief(s.researchCtx, { name, site: domain, signal, onStep: (p, detail) => onStep(detail) });
  const nf = [...d.notFound].filter((k) => k.startsWith(domain) || k.includes('.' + domain)).length;
  const nfLine = nf ? ` ${nf === 1 ? '1 address' : `${nf} addresses`} of your site showed a "Page not found" page, so ${nf === 1 ? 'it was' : 'they were'} not used.` : '';
  if (!brief.siteRead) {
    const own = d.whyNot(`https://${domain}/`) || d.whyNot(`https://www.${domain}/`);
    const said = own?.code === 'empty' && /built in the browser/i.test(own.message) ? 'is built in the browser and had no text to read'
      : (brief.lines.find((l) => l.key === 'sources')?.items || []).find((x) => !x.read)?.why?.replace(/; not read$/, '') || 'could not be read';
    const door = own?.code === 'empty' ? (d.browserDoor.off ? ' The Browser module is off, so it was not opened in a browser.' : d.browserDoor.check ? ' ' + clip(d.browserDoor.check, 300) : d.browserDoor.tried ? ' It was opened in the browser too, and had no text there either.' : '') : '';
    return { findings: [], profile: '', used: s.used, note: `Your site, ${domain}, ${said}.${door}${nfLine} Check the address in step 1, or go on: the other two steps still run, with your company name.`, siteRead: false, dropped: 0 };
  }
  for (const l of brief.lines) {
    if (l.key === 'does') for (const it of l.items) out.push({ kind: 'fact', line: `Describes itself as: ${clip(it.quote, 200)}`, quote: it.quote, url: it.url });
    if (l.key === 'places') for (const it of l.items) out.push({ kind: 'fact', line: `Where: ${clip(it.place, 120)}`, quote: it.quote, url: it.url });
    if (l.key === 'size') for (const it of l.items) out.push({ kind: 'fact', line: `Size: ${clip(it.quote, 200)}`, quote: it.quote, url: it.url });
  }
  if (brief.note) note = brief.note;
  onStep('Writing a short profile from your pages');
  // the profile is written from the own pages read in this run that hold real sentences, the longest real text first, in
  // place of the two addresses Bench would guess (home and /about), which may be a not-found page or a page of menus
  const ranked = ownPagesBySentences(d, domain);
  const h = benchHelper(ctx, s, { signal, about: '', name, site: 'https://' + domain, country, readAs: (u, i) => ranked[i - 1]?.url || u });
  try { await business(h.b); } catch (e) { if (isStop(e, signal)) throw e; ctx.log('company: the profile was not made', e.message); }
  let profile = '';
  for (const it of h.items.filter((x) => x.kind === 'profile')) {
    const parts = String(it.data?.text || '').split(/\.\s+(?=(?:Sells|Buyers|Where): )/);
    parts.forEach((p, i) => { const ev = it.evidence?.[i]; const m = /^(Sells|Buyers|Where): (.+)$/s.exec(p.trim()); if (ev && m) out.push({ kind: 'profile', line: `${m[1]}: ${clip(m[2].replace(/\.$/, ''), 200)}`, quote: ev.quote, url: ev.url, data: { field: PROFILE_WORD[m[1]] } }); });
  }
  const kept = out.map((f) => { const c = checkWhy({ ...f, group: 'company' }, d.pageFor); if (!c.f) d.record?.({ step: 'site', kind: 'left out', line: clip(f.line, 200), why: c.why }); return c.f; }).filter(Boolean);
  const findings = dedupe(kept);
  profile = findings.filter((f) => f.kind === 'profile').map((f) => f.line).join('. ');
  // every line a model proposed for this step counts: those the brief's and the profile's own checks removed too
  const proposed = s.answers.reduce((k, a) => k + ['does', 'places', 'size'].reduce((j, key) => j + (Array.isArray(a?.[key]) ? a[key].length : 0), 0) + (Array.isArray(a?.lines) ? a.lines.length : 0), 0);
  return { findings, profile, used: s.used, note: [note, nfLine.trim()].filter(Boolean).join(' '), siteRead: true, dropped: Math.max(out.length, proposed) - findings.length };
}

/** The own-site pages read in this run, the one with the longest text in real sentences first (menus and labels do not
 *  count); pages without a sentence are left out. */
export function ownPagesBySentences(d, domain) {
  const seen = new Set(); const list = [];
  for (const p of d.pages.values()) {
    const u = p.finalUrl || p.url; const h = host(u || '');
    if (!u || seen.has(p) || !(h === domain || h.endsWith('.' + domain))) continue; seen.add(p);
    const n = sentenceChars(p.text); if (n) list.push({ url: u, n });
  }
  return list.sort((a, b) => b.n - a.n);
}
const sentenceChars = (text) => String(text || '').split(/\n+/).map((x) => x.trim()).filter((x) => x.split(/\s+/).length >= 6 && /\p{Ll}/u.test(x) && /[.!?]/.test(x)).reduce((k, x) => k + x.length, 0);

/** Step (b): competitors in the country, with how each differs (Bench), then each one's own home page read. */
/** byName: the plain sentence said when what is sold is not known, so the searches use the company name and country. */
export async function competitorStep(ctx, d, { name, site, about, country, signal, onStep = () => {}, byName = '', pick = null }) {
  const s = d.forStep('competitors', onlyMine(pick));
  const h = benchHelper(ctx, s, { signal, about, name, site, country, maxReads: 6 });
  onStep(`Searching for companies like yours in ${countryName(country) || 'your country'}`);
  try { if (about) await competitors(h.b); else if (name) await peersByName(s, h, { leftOut: (line, why) => d.record?.({ step: 'competitors', kind: 'left out', line: clip(line, 200), why }), name, country, own: site ? host(/^https?:\/\//i.test(site) ? site : 'https://' + site) : '', signal }); }
  catch (e) { if (isStop(e, signal)) throw e; ctx.log('company: competitors stopped', e.message); }
  const out = [];
  const list = h.items.filter((x) => x.kind === 'competitor').slice(0, 6);
  let own = 0;
  for (const c of list) {
    const ev = c.evidence?.[0]; if (!ev?.quote) continue;
    const nm = clip(c.data?.name || c.title, 120);
    const f = { kind: 'competitor', line: `${nm}: ${clip(c.body, 200)}`, quote: ev.quote, url: ev.url, data: { name: nm, site: '' } };
    const cs = String(c.data?.site || '').trim();
    if (cs && host(/^https?:\/\//i.test(cs) ? cs : 'https://' + cs) === host(ev.url)) f.data.ownWhy = 'the site named for it is the page that lists it, not its own site';
    else if (cs && own < 3) {
      own++; onStep(`Reading the home page of ${nm}`);
      const url = /^https?:\/\//i.test(cs) ? cs : 'https://' + cs;
      try {
        const p = await s.api.read(url);
        const said = ownSentence(p.text, nm);
        if (said && norm(p.text + ' ' + (p.title || '')).includes(norm(nm))) f.data = { name: nm, site: host(p.finalUrl || url), own: { url: p.finalUrl || url, quote: said, readAt: p.fetchedAt } };
        else f.data.ownWhy = `its site, ${host(url)}, does not name ${nm}, so it was not used`;
      } catch (e) { if (isStop(e, signal)) throw e; f.data.ownWhy = `its site, ${host(url)}, could not be read`; }
    } else f.data.ownWhy = cs ? 'its own site was not read: the budget is three' : 'no site for it was named on the page';
    out.push(f);
    if (c.data?.price && c.data?.priceQuote && c.data?.priceUrl) out.push({ kind: 'fact', line: `${nm} price, as the page states it: ${clip(c.data.price, 120)}`, quote: c.data.priceQuote, url: c.data.priceUrl, data: { name: nm } });
  }
  const kept = out.map((f) => { const c = checkWhy({ ...f, group: 'competitors' }, d.pageFor); if (!c.f) d.record?.({ step: 'competitors', kind: 'left out', line: clip(f.line, 200), why: c.why }); return c.f; }).filter(Boolean);
  const findings = dedupe(kept);
  // every row a model proposed counts, those the list checks removed (a name not on its page, a quote not found) too
  const proposed = s.answers.reduce((k, a) => k + (Array.isArray(a?.rows) ? a.rows.reduce((j, r) => j + 1 + (r?.price ? 1 : 0), 0) : 0), 0);
  const none = about ? 'No page read named a company that sells the same thing.' : 'No page read named a company like yours.';
  return { findings, used: s.used, dropped: Math.max(out.length, proposed) - findings.length, note: [byName, list.length ? '' : none].filter(Boolean).join(' ') };
}

/** Competitors when what the company sells is not known: searches with its name and country, pages that name it, and the
 *  companies those pages name beside it, each with a quote from its page that names it (the list checks of Bench's step). */
async function peersByName(s, h, { name, country, own, signal, leftOut = () => {} }) {
  const where = countryName(country);
  const queries = [`${name} competitors${where ? ' ' + where : ''}`, `${name} alternatives`, `companies like ${name}${where ? ' in ' + where : ''}`];
  const pages = []; const seenUrl = new Set();
  for (const q of queries) {
    let hits = []; try { hits = await s.api.search(q); } catch (e) { if (isStop(e, signal)) throw e; if (e.code === 'budget') break; continue; }
    for (const x of hits.slice(0, 5)) {
      const u = String(x?.url || ''); const hh = host(u);
      if (!/^https?:\/\//.test(u) || seenUrl.has(u) || (own && (hh === own || hh.endsWith('.' + own))) || pages.length >= 6) continue;
      seenUrl.add(u);
      try { const p = await s.api.read(u); if (String(p.text || '').length > 300 && norm(p.text).includes(norm(name))) pages.push(p); } catch (e) { if (isStop(e, signal)) throw e; if (e.code === 'budget') break; }
    }
  }
  const block = (n, p) => `<page n="${n}" title="${String(p.title || '').replace(/["<>]/g, ' ').slice(0, 120)}" url="${String(p.finalUrl || p.url).replace(/["<>]/g, '')}">\n${String(p.text || '').replace(/<\/?page[^>]*>/gi, ' ').slice(0, 3500)}\n</page>`;
  for (let i = 0; i < pages.length; i += 3) {
    const batch = pages.slice(i, i + 3);
    let r;
    try { r = await s.chat({ purpose: 'research', json: true, maxTokens: 1800, messages: [
      { role: 'system', content: `${DATA_RULE}\nThe owner's company is ${name}${where ? ' in ' + where : ''}; what it sells is not known. List the companies these pages name as its competitors or peers, with what each sells or does in one line, using only what the page says. For every row give a short exact quote copied from that page that names the company (one passage, no dots for gaps). Reply with JSON only: {"rows": [{"page": 1, "name": "company", "site": "", "line": "what it sells, one line", "quote": "short exact quote"}]}` },
      { role: 'user', content: batch.map((p, k) => block(i + k + 1, p)).join('\n\n') }] }); }
    catch (e) { if (isStop(e, signal)) throw e; if (['budget', 'nomodel'].includes(e.code)) break; throw e; }
    for (const row of Array.isArray(r.json?.rows) ? r.json.rows : []) {
      const p = pages[Number(row?.page) - 1]; const nm = clip(row?.name, 120); const quote = String(row?.quote || '').trim();
      const why = !p ? 'it names a page that was not shown' : !nm ? 'it has no company name' : norm(nm) === norm(name) ? 'it is your own company'
        : !quoteOnPage(quote, p.text).ok ? 'its quote is not on its page' : !norm(quote).includes(norm(nm)) ? 'its quote does not name it' : '';
      if (why) { leftOut(`${nm || 'A row'}: ${row?.line || ''}`, why); continue; }
      h.items.push({ kind: 'competitor', title: nm, body: clip(row.line, 220) || 'not checked', evidence: [{ url: p.finalUrl || p.url, title: p.title, quote: clip(quote, 400) }], data: { name: nm, site: clip(row.site, 200) } });
    }
  }
}
/** The first sentence of a page that names the company, as written there (code picks it; it is on the page by construction). */
export function ownSentence(text, name) {
  const want = norm(name);
  for (const s of String(text || '').split(/(?<=[.!?])\s+|\n+/)) { const t = s.trim(); if (t.length >= 20 && t.length <= 300 && norm(t).includes(want)) return t; }
  return '';
}

/** Step (c): the market, through Research's deep research on these doors; its checked claims become findings. */
export async function marketStep(ctx, d, { about, country, signal, onStep = () => {}, rivals = [], pick = null, name = '', byName = '' }) {
  const s = d.forStep('market', onlyMine(pick));
  const sells = clip(String(about || '').split(/[.;\n]/)[0].replace(/^(Sells|Buyers|Where):\s*/i, ''), 120);
  const where = countryName(country);
  // what is sold not known: the question names the company instead; never sent to an online model (its sentence names no company)
  if (!sells && (!name || pick)) return { findings: [], used: s.used, dropped: 0, note: name ? 'What you sell is not known, and your company name is not sent to the online model you chose, so the market was not looked up. Write it in What you do, or keep a line from your own site.' : 'What you sell is not known yet, so the market was not looked up. Write it in What you do, or keep a line from your own site first.' };
  const question = sells ? `Who buys ${sells}${where ? ' in ' + where : ''}, what do these buyers ask for, and what price ranges do the pages state?`
    : `Who buys from ${name} and companies like it${where ? ' in ' + where : ''}, what do these buyers ask for, and what price ranges do the pages state?`;
  const rows = new Map(); const rid = 'company-market';
  const store = { get: (id) => rows.get(id) || null, update: (id, patch) => { const cur = rows.get(id) || {}; rows.set(id, { ...cur, ...patch, data: patch.data ? { ...(cur.data || {}), ...patch.data } : cur.data }); } };
  const job = { id: 'company-market', signal, throwIfStopped() { if (signal?.aborted) throw fail('aborted', 'Stopped'); }, progress: (p, detail) => onStep(detail), card() {} };
  let note = '';
  try { await runDeep(s.researchCtx, job, { rid, question, agentId: 'scout', chatId: null, store }); }
  catch (e) { if (isStop(e, signal)) throw e; note = `The market step ended early: ${clip(ctx.plainFailure ? ctx.plainFailure(e).line : e.message, 200)}`; }
  const out = [];
  for (const src of rows.get(rid)?.data?.sources || []) for (const q of src.quotes || []) if (q.quote && q.claim) out.push({ kind: 'market', line: clip(q.claim, 220), quote: q.quote, url: src.url });
  const all = dedupe(out.map((f) => { const c = checkWhy({ ...f, group: 'market' }, d.pageFor); if (!c.f) d.record?.({ step: 'market', kind: 'left out', line: clip(f.line, 200), why: c.why }); return c.f; }).filter(Boolean));
  // a sentence about a company already among the competitors is not a line about the market: it stays under Competitors
  const rivalIn = (f) => rivals.find((nm) => nm && norm(f.line).includes(norm(nm)));
  const findings = all.filter((f) => !rivalIn(f)); const named = [...new Set(all.filter(rivalIn).map(rivalIn))];
  if (named.length) note = [note, `${all.length - findings.length === 1 ? 'A line' : 'Lines'} about ${named.join(' and ')} ${all.length - findings.length === 1 ? 'is' : 'are'} left out here: ${named.length === 1 ? 'it is' : 'they are'} under Competitors.`].filter(Boolean).join(' ');
  // every claim the report writer proposed counts, those Research's own checks removed too; a line moved to Competitors is not dropped
  const claims = s.answers.reduce((k, a) => k + (Array.isArray(a?.summary) ? a.summary.length : 0) + (Array.isArray(a?.sections) ? a.sections.reduce((j, x) => j + (Array.isArray(x?.claims) ? x.claims.length : 0), 0) : 0), 0);
  const proposed = Math.max(out.length, claims);
  return { findings, used: s.used, dropped: Math.max(0, proposed - all.length), note: [byName, note || (findings.length ? '' : 'No line about your market could be checked on its page.')].filter(Boolean).join(' '), question, answered: s.answered, proposed };
}

/** What the own-site profile says, without its labels, for the searches of the next steps ("payroll software. HR heads. Nairobi"). */
// what is sold first: the competitor check takes its field word from the first sentence
const FIELD_ORDER = ['sells', 'buyers', 'where'];
const fieldRank = (f) => { const i = FIELD_ORDER.indexOf(String(f.line).split(':')[0].trim().toLowerCase()); return i < 0 ? FIELD_ORDER.length : i; };
// the search words come only from a checked Sells line: a Buyers or Where line alone says nothing about what is sold
export const aboutFrom = (findings, name = '') => !findings.some((f) => f.kind === 'profile' && /^Sells:/.test(f.line)) ? '' : findings.filter((f) => f.kind === 'profile').sort((a, b) => fieldRank(a) - fieldRank(b)).map((f) => (/^Sells:/.test(f.line) ? whatIsSold(f, name) : f.line.replace(/^(Sells|Buyers|Where):\s*/, ''))).join('. ').slice(0, 600);
/** The Sells line without the company's own name in front, and without a leading verb: when its first word stands right after the company's name (or "we", "it") in its
 *  quote ("Acme Flour Mill grinds whole wheat flour"), that word is what the company does, not what it sells, and the
 *  competitor check (Bench's field word, the first long word) would look for "grinds" beside a rival's name. */
const SUBJECT = new Set(['we', 'they', 'it', 'who', 'which', 'that']);
export function whatIsSold(f, name = '') {
  let line = claimOf(f).trim(); const nw = tokens(name);
  // a line that starts with the company's own name ("Acme Flour Mill grinds ...") would make every search a search for the company
  const lw = line.split(/\s+/); if (nw.length && lw.length > nw.length && nw.every((w, k) => tokens(lw[k])[0] === w)) line = lw.slice(nw.length).join(' ');
  line = line.replace(/[.\s]+$/, '');
  const [first, ...rest] = line.split(/\s+/); if (!rest.length) return line;
  const q = tokens(f.quote); const last = tokens(name).at(-1); const i = q.findIndex((w) => sameWord(w, tokens(first)[0] || ''));
  return i > 0 && (SUBJECT.has(q[i - 1]) || q[i - 1] === last) ? rest.join(' ') : line;
}

/** One line per fact: a finding is left out when another of the same group and label, from the same page, holds all its claim
 *  words (the longer line stays; of two alike, a profile line, else the first). Exact repeats go the same way. */
function dedupe(list) {
  const page = (u) => String(u || '').replace(/#.*$/, '').replace(/\/+$/, '').replace(/^https?:\/\/(www\.)?/i, '').toLowerCase();
  const label = (f) => f.line.slice(0, f.line.length - claimOf(f).length);
  const ws = list.map((f) => claimWords(claimOf(f))); const fs = list.map((f, i) => formSet(ws[i]));
  const holds = (j, i) => (ws[i].length ? ws[i].every((w) => forms(w).some((x) => fs[j].has(x))) : norm(claimOf(list[i])) === norm(claimOf(list[j])));
  const wins = (g, f, j, i) => g.line.length > f.line.length || (g.line.length === f.line.length && (g.kind === 'profile' && f.kind !== 'profile' ? true : g.kind === f.kind || f.kind !== 'profile' ? j < i : false));
  return list.filter((f, i) => !list.some((g, j) => j !== i && g.group === f.group && page(g.url) === page(f.url) && label(g) === label(f) && holds(j, i) && wins(g, f, j, i)));
}
