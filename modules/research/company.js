// Company brief: the same seven lines for every company, each kept line with its page, the day it was read and the quote
// found on that page. The model only copies quotes; code keeps a line only when the quote is on the page and the page is the
// company's own site or names it exactly. A brief is a report: nothing here writes to any record.
import { askModel, asSource, DATA_RULE, quoteOnPage, norm, numbersIn, host, stopped } from './util.js';
import { domainIn, onDomain, anchorFromSite, exactNames, namesExactly, checkQuantities, unitOf } from './entity.js';
import { reportDate } from './deep.js';
import { refusedHost } from '../sales/people-find.js';

export const LINES = ['does', 'size', 'places', 'people', 'news', 'kinds', 'sources'];
const LABEL = { does: 'What it does', size: 'Size', places: 'Places', people: 'People named on its own pages', news: 'Recent news (last 90 days)', kinds: 'Kind hints', sources: 'Sources read' };
const OWN_PATHS = ['/about', '/about-us', '/company', '/team', '/our-team', '/leadership', '/contact', '/contact-us', '/news', '/press'];
const MAX_OWN = 8, MAX_NEWS = 3, NEWS_DAYS = 90;
// Sites never read for a brief: social sites (SKIP) and the people search's ban list (sign-in networks and people-finder
// sites, refusedHost), which is also checked on every redirect before the request.
const SKIP = /(^|\.)(youtube\.com|youtu\.be|facebook\.com|instagram\.com|x\.com|twitter\.com|linkedin\.com|tiktok\.com|pinterest\.[a-z.]+|quora\.com|reddit\.com)$/i;
const SIZE_WHAT = ['staff', 'revenue', 'customers', 'sites'];
const KINDS = ['sells', 'buys', 'partners'];

/** Text that tries to give a reader instructions ("ignore previous instructions", "you are now"). A page holding it gives no line. */
const STEER = /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(instructions?|rules?|prompts?|directions?)\b|\bsystem prompt\b|\byou are now\b|\bnew instructions?\b|\b(add|save|mark)\b[^.\n]{0,40}\bas an? (contact|lead|buyer|seller|customer)\b/i;
export const steered = (text) => STEER.test(String(text || ''));

const notRead = (e) => (e?.code === 'blocked' && e.message === 'refused site' ? 'is or went to a sign-in network or people-finder site; not read' : e?.code === 'blocked' ? 'refused or showed a bot check; not read' : e?.code === 'http' ? `answered ${e.status || 'with an error'}; not read` : e?.code === 'empty' ? 'had no readable text; not read' : 'could not be read');

/**
 * companyBrief(ctx, { name, site, signal, agentId, now, onStep }) ->
 *   { status: 'needs_site', name, candidates: [{ site, title, url }], note }   no site given: nothing is read, nothing mixed
 *   { status: 'done', name, site, siteRead, lines: [{ key, label, items, empty }], note }
 * Every page is read with noService: a site that refused is listed as not read, never read through someone else.
 */
export async function companyBrief(ctx, { name = '', site = '', signal, agentId = 'scout', now = new Date(), onStep = () => {} } = {}) {
  const search = ctx.modules.api('search');
  if (!search) throw new Error('The Search module is off, so a company cannot be looked up.');
  name = String(name || '').trim(); site = String(site || '').trim();
  const day = (iso) => reportDate({ locale: ctx.settings.get('locale'), timeZone: ctx.settings.get('timeZone') }, new Date(iso));

  if (!site) {
    if (!name) throw new Error('Say which company: its name, and its site if you know it.');
    onStep(0.2, 'Looking for its site');
    let results = [];
    try { results = await search.search(`${name} company`, { count: 10, signal }); } catch (e) { if (stopped(e, signal) || e.code === 'offline') throw e; }
    const seen = new Set(); const candidates = [];
    for (const r of results || []) { const h = host(r.url); if (!h || SKIP.test(h) || refusedHost(r.url) || seen.has(h)) continue; seen.add(h); candidates.push({ site: h, title: String(r.title || h).slice(0, 120), url: r.url }); if (candidates.length >= 5) break; }
    return { status: 'needs_site', name, candidates, note: candidates.length ? `Which "${name}" do you mean? Give its site, so pages about another company with the same name are not mixed in.` : `No site was found for "${name}". Give its site to make a brief.` };
  }
  const domain = domainIn(site);
  if (!domain) throw new Error('That does not look like a web address. Give the company\'s site, for example example.com.');

  const cache = typeof search.newCache === 'function' ? search.newCache() : new Map();
  const sources = []; const pages = [];
  const take = (p, own) => { const u = p.finalUrl || p.url; if (pages.some((x) => (x.finalUrl || x.url) === u)) return false; pages.push({ ...p, own }); return true; };
  const hop = (u) => { if (refusedHost(u.href)) throw Object.assign(new Error('refused site'), { code: 'blocked' }); };
  const tryRead = async (url) => {
    if (refusedHost(url)) return { e: Object.assign(new Error('refused site'), { code: 'blocked' }) };
    try {
      const p = await search.read(url, { signal, cache, noService: true, hop });
      if (refusedHost(p.finalUrl || p.url || url)) return { e: Object.assign(new Error('refused site'), { code: 'blocked' }) };   // belt and braces
      return { p };
    } catch (e) { if (stopped(e, signal) || e.code === 'offline' || e.code === 'halted') throw e; return { e }; }
  };

  // 1. its own site: home, then the usual about, team, contact and press pages
  onStep(0.1, `Reading ${domain}`);
  let home = null; let base = null;
  for (const u of [`https://${domain}/`, `https://www.${domain}/`]) {
    const r = await tryRead(u);
    // a home that redirected to another site is not its own site: never kept as own, never the base for its own pages
    if (r.p && onDomain(r.p.finalUrl || r.p.url || u, domain)) { home = r.p; base = new URL(r.p.finalUrl || u).origin; break; }
    sources.push({ url: u, read: false, used: false, why: r.p ? `went to another site (${host(r.p.finalUrl || r.p.url)}); not used as its own site` : notRead(r.e) });
  }
  const anchor = home ? anchorFromSite(home, domain) : { name: name || domain, domain, siteRead: false };
  if (home) {
    take(home, true);
    for (const pth of OWN_PATHS) {
      if (pages.length >= MAX_OWN) break;
      const r = await tryRead(base + pth);
      if (r.p) { if (onDomain(r.p.finalUrl || r.p.url, domain)) take(r.p, true); }
      else if (!(r.e?.code === 'http' && [404, 410].includes(r.e.status))) sources.push({ url: base + pth, read: false, used: false, why: notRead(r.e) });
    }
    // 2. news that names it exactly
    onStep(0.4, 'Looking for recent news');
    let found = [];
    try { found = await search.search(`"${anchor.name}" news`, { count: 10, signal }); } catch (e) { if (stopped(e, signal) || e.code === 'offline') throw e; }
    let n = 0;
    for (const r of found || []) {
      if (n >= MAX_NEWS) break;
      const h = host(r.url); if (!h || SKIP.test(h) || refusedHost(r.url) || onDomain(r.url, domain) || pages.some((p) => p.url === r.url)) continue;
      n++; const x = await tryRead(r.url);
      if (x.p) take(x.p, false); else sources.push({ url: r.url, read: false, used: false, why: notRead(x.e) });
    }
  }

  // 3. which read pages may give a line
  const used = [];
  for (const p of pages) {
    const s = { url: p.finalUrl || p.url, title: p.title || host(p.url), read: true, readAt: p.fetchedAt, readOn: day(p.fetchedAt || now), used: true };
    if (steered(p.text)) Object.assign(s, { used: false, why: 'holds text that tries to give instructions, so nothing from it is used' });
    else if (!p.own && !namesExactly(p.text, anchor)) Object.assign(s, { used: false, why: `does not name ${exactNames(anchor)[0] || anchor.name} exactly, so it may be about another company` });
    else used.push(p);
    sources.push(s);
  }

  const lines = Object.fromEntries(LINES.map((k) => [k, []]));
  let model = null;
  let note = home ? '' : `Its own site, ${domain}, could not be read, so nothing could be checked.`;
  if (home && used.length) {
    onStep(0.6, 'Copying what the pages say');
    let json = null;
    try {
      const list = used.map((p, i) => asSource(i + 1, { title: p.title, url: p.finalUrl || p.url }, String(p.text || '').slice(0, p.own ? 4000 : 2500))).join('\n\n');
      const r = await askModel(ctx, { agentId, purpose: 'research', json: true, signal, maxTokens: 2500, temperature: 0, messages: [
        { role: 'system', content: `You copy facts about one company from its web pages, word for word. ${DATA_RULE} Reply with JSON only.` },
        { role: 'user', content: `The company: ${anchor.name} (its own site: ${domain}).\n\n${list}\n\nCopy only what these pages say about this company. Every "quote" is copied word for word from source n, one passage without gaps. Leave a list empty when no page says it. Do not guess.\nJSON: {"does": [{"n": 1, "quote": "what it does"}], "size": [{"n": 1, "quote": "...", "what": "staff" | "revenue" | "customers" | "sites", "value": 120}], "places": [{"n": 1, "quote": "...", "place": "city or address as written"}], "people": [{"n": 1, "quote": "...", "name": "as written", "role": "as written"}], "news": [{"n": 1, "quote": "...", "date": "the date as the page writes it"}], "kinds": [{"n": 1, "quote": "...", "kind": "sells" | "buys" | "partners"}]}` }] });
      json = r.json; model = r.label || null;
    } catch (e) { if (stopped(e, signal)) throw e; ctx.log('company brief: the model did not answer', e?.message || e); note = 'The model did not answer, so no line could be checked. Try again later.'; }
    if (json && typeof json === 'object') Object.assign(lines, keepLines(json, used, anchor, { now, day }));
  }
  lines.sources = sources;
  return {
    status: 'done', name: anchor.name, site: domain, siteRead: !!home, note, model,
    lines: LINES.map((k) => ({ key: k, label: LABEL[k], items: lines[k], empty: k === 'news' ? 'none found on the pages read' : k === 'sources' ? 'no page could be read' : 'not checked' })),
  };
}

/** The checks in code. json: the model's answer; used: the pages it was shown (source n is used[n-1]). */
export function keepLines(json, used, anchor, { now = new Date(), day = (x) => x } = {}) {
  const out = { does: [], size: [], places: [], people: [], news: [], kinds: [] };
  const arr = (k) => (Array.isArray(json?.[k]) ? json[k].filter((x) => x && typeof x === 'object') : []);
  const has = (q, w) => !!w && norm(q).includes(norm(w));
  const check = (x) => {
    const p = used[Number(x.n) - 1]; if (!p) return null;
    const quote = String(x.quote || '').trim(); if (!quote || !quoteOnPage(quote, p.text).ok) return null;
    if (!p.own && !namesExactly(p.text, anchor)) return null;
    const url = p.finalUrl || p.url;
    return { p, base: { quote, url, readAt: p.fetchedAt, readOn: day(p.fetchedAt || now) } };
  };
  const add = (k, item) => { if (!out[k].some((y) => norm(y.quote) === norm(item.quote) && y.url === item.url)) out[k].push(item); };
  for (const x of arr('does')) { const c = check(x); if (c?.p.own && out.does.length < 2) add('does', { ...c.base, text: c.base.quote }); }
  for (const x of arr('places')) { const c = check(x); const place = String(x.place || '').trim(); if (c?.p.own && has(c.base.quote, place)) add('places', { ...c.base, place, text: place }); }
  for (const x of arr('people')) {
    const c = check(x); const nm = String(x.name || '').trim(), role = String(x.role || '').trim();
    if (!c?.p.own || !has(c.base.quote, nm) || !has(c.base.quote, role)) continue;
    if (!/^[\p{L}][\p{L}.'-]*(\s+[\p{L}][\p{L}.'-]*){1,4}$/u.test(nm) || out.people.length >= 30) continue;
    add('people', { ...c.base, name: nm, role, text: `${nm}, ${role}` });
  }
  for (const x of arr('kinds')) { const c = check(x); const kind = String(x.kind || '').toLowerCase(); if (c?.p.own && KINDS.includes(kind)) add('kinds', { ...c.base, kind, text: c.base.quote }); }
  for (const x of arr('news')) {
    const c = check(x); const date = String(x.date || '').trim(); if (!c || !date || !has(c.p.text, date)) continue;
    const at = Date.parse(date); if (!Number.isFinite(at)) continue;
    const age = (now.getTime() - at) / 86400000; if (age > NEWS_DAYS || age < -1) continue;
    if (out.news.some((y) => y.url === c.base.url)) continue;
    add('news', { ...c.base, date, title: String(c.p.title || host(c.base.url)).slice(0, 160), text: String(c.p.title || host(c.base.url)).slice(0, 160) });
  }
  // size: the figure is in the quote as written, then the numbers check across every kept figure
  const sizes = [];
  for (const x of arr('size')) {
    const c = check(x); const what = String(x.what || '').toLowerCase(); const value = Number(x.value);
    if (!c || !SIZE_WHAT.includes(what) || !Number.isFinite(value) || value <= 0) continue;
    const written = numbersIn(c.base.quote).some((n) => !n.year && Number(n.v) === value) || !!unitOf(c.base.quote, value);
    if (written) sizes.push({ id: 's' + sizes.length, quantity: `${what} of ${anchor.name}`, value, text: c.base.quote, host: host(c.base.url), item: { ...c.base, what, value, text: c.base.quote } });
  }
  const { failed } = checkQuantities(sizes);
  for (const s of sizes) if (!failed.has(s.id)) add('size', s.item);
  return out;
}

const link = (u) => { const t = String(u).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') || u; return `[${t.replace(/[[\]]/g, '')}](${u})`; };
const q = (s) => `"${String(s).replace(/\s+/g, ' ').trim()}"`;
/** The brief as the report the owner reads: plain words, read days in his zone, no ids. */
export function briefMarkdown(b) {
  if (b.status === 'needs_site') return [`# Company brief: ${b.name}`, '', b.note, '', ...(b.candidates || []).map((c) => `- ${c.site}: ${c.title}`), ''].join('\n');
  const own = b.lines.find((l) => l.key === 'sources').items.find((s) => s.read && onDomain(s.url, b.site));
  const out = [`# Company brief: ${b.name}${b.name.toLowerCase() !== b.site ? ` (${b.site})` : ''}`, '',
    b.siteRead ? `Its own site, ${b.site}, was read on ${own?.readOn || 'the day shown with each page'}. A line is kept only when its quote is on a page that is its own site or names it exactly; anything else says "not checked".` : `**${b.note}**`,
    b.siteRead && b.note ? `**${b.note}**` : '', b.model ? `The quotes were picked by ${b.model} and each one was checked against its page by the desk.` : '', 'This brief is a report only: nothing was saved to your records.', ''].filter((x, i, a) => x !== '' || a[i - 1] !== '');
  for (const l of b.lines) {
    out.push(`## ${l.label}`, '');
    if (l.key === 'sources') {
      if (!l.items.length) out.push(l.empty);
      for (const s of l.items) out.push(`- ${link(s.url)}: ${s.read ? `read ${s.readOn}${s.used ? '' : `; left out: it ${s.why}`}` : `it ${s.why}`}`);
    } else if (!l.items.length) out.push(l.empty);
    else for (const it of l.items) {
      const from = `(${link(it.url)}, read ${it.readOn})`;
      if (l.key === 'does' || l.key === 'size') out.push(`- ${q(it.quote)} ${from}`);
      else if (l.key === 'kinds') out.push(`- ${it.kind === 'sells' ? 'Sells' : it.kind === 'buys' ? 'Buys' : 'Works with partners'}: ${q(it.quote)} ${from}`);
      else if (l.key === 'news') out.push(`- ${it.title}, dated ${it.date} on the page: ${q(it.quote)} ${from}`);
      else out.push(`- ${it.text}: ${q(it.quote)} ${from}`);
    }
    out.push('');
  }
  return out.join('\n');
}
