// News for the companies the owner follows: one run for all of them (the flows door calls runScheduled once a day at
// most). Per company one search and at most 3 page reads; 2 seconds between reads of one site; 40 reads a run. An item
// is kept only when the page names the company by its site host, or by its exact name together with a link to its site
// or the company's city (so a namesake elsewhere is not kept). News text never goes to a model here: code matches the
// name and keeps the title and one quote. Offline and Panic stop the run before the next read. A redirect to a
// sign-in network or people-finder site is refused before the request; a story that ends on another site is not kept.
import { FOLLOW_MAX } from './crm.js';
import { textHas, hostOf, skipSource } from './rules.js';
import { refusedHost, readOpts, sameSiteAs } from './people-find.js';

export const NEWS_LIMITS = { companies: FOLLOW_MAX, readsPerCompany: 3, readsPerRun: 40, siteGapMs: 2000 };

const flat = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
/**
 * The page is about this company: it writes its site host; or it names the company's whole name as written and also
 * ties it to that company, by a link to its site in the page (markdown) or by naming the company's city. A name alone
 * may be a company with the same name elsewhere, so it is not enough. No model decides this.
 */
export function pageNames(text, company, markdown = '') {
  const t = String(text || ''); const host = String(company?.host || '').toLowerCase();
  if (!host) return false;
  if (t.toLowerCase().includes(host)) return true;
  if (!(flat(company?.name).length >= 4 && textHas(t, company.name))) return false;
  const linked = [...String(markdown || '').matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].some(m => { const h = hostOf(m[1]); return h === host || h.endsWith('.' + host); });
  return linked || (flat(company?.city).length >= 3 && textHas(t, company.city));
}
/** The sentence that names the company, as the quote kept with the item. */
function quoteOf(text, company) {
  const s = flat(text).split(/(?<=[.!?])\s+/);
  const one = s.find(x => x.toLowerCase().includes(String(company.host || '').toLowerCase()) && company.host) || s.find(x => textHas(x, company.name));
  return flat(one || '').slice(0, 400);
}
/** The day a page gives for itself (year-month-day), from what the reader found or its address; '' when it gives none. */
export function pageDay(page) {
  const ok = (y, m, d) => { const v = `${y}-${m}-${d}`; const x = new Date(v + 'T00:00:00Z'); return !isNaN(x) && x.toISOString().slice(0, 10) === v ? v : ''; };
  const p = String(page?.published || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (p) { const v = ok(p[1], p[2], p[3]); if (v) return v; }
  const u = String(page?.url || '').match(/\/(20\d{2})[/-](\d{2})[/-](\d{2})(?:\/|-|$)/); if (u) return ok(u[1], u[2], u[3]);
  return '';
}

/**
 * runNews({ crm, search, signal, stopped, sleep, onProgress }) -> { companies, reads, kept, already, notKept, stoppedWhy, text }
 * stopped(): a plain reason when Offline or Panic holds (checked before every read), else ''.
 */
export async function runNews({ crm, search, signal, stopped = () => '', sleep = (ms) => new Promise(r => setTimeout(r, ms)), onProgress = () => {}, limits = NEWS_LIMITS } = {}) {
  const out = { companies: 0, reads: 0, kept: 0, already: 0, notKept: 0, stoppedWhy: '', text: '' };
  const list = crm.followed().filter(c => c.host).slice(0, limits.companies);
  if (!list.length) { out.text = 'No company is followed. Press Follow news on a company that has its site.'; return out; }
  if (!search?.search || !search?.read) { out.text = 'Search is switched off, so no news was checked.'; return out; }
  const lastRead = new Map();   // site host -> when it was last read in this run
  const halt = () => { if (signal?.aborted) return 'Stopped.'; return stopped() || ''; };
  outer: for (const [i, c] of list.entries()) {
    if ((out.stoppedWhy = halt())) break;
    out.companies++;
    onProgress({ p: i / list.length, detail: `News for ${c.name}` });
    let hits = [];
    try { hits = await search.search(`"${c.name}" ${c.host} news`, { count: 8, signal }) || []; } catch { if ((out.stoppedWhy = halt())) break; continue; }
    let read = 0;
    for (const h of hits) {
      if (read >= limits.readsPerCompany) break;
      if (out.reads >= limits.readsPerRun) { out.stoppedWhy = `The run stopped at ${limits.readsPerRun} page reads.`; break outer; }
      const url = String(h?.url || ''); const host = hostOf(url);
      if (!host || refusedHost(url) || skipSource(url)) continue;
      if ((out.stoppedWhy = halt())) break outer;
      const gap = lastRead.has(host) ? limits.siteGapMs - (Date.now() - lastRead.get(host)) : 0;
      if (gap > 0) await sleep(gap);
      if ((out.stoppedWhy = halt())) break outer;
      read++; out.reads++; lastRead.set(host, Date.now());
      let page; try { page = await search.read(url, readOpts(signal)); } catch { continue; }
      // where the read ended: a refused site, a skipped source or another site gives no item
      const final = String(page?.finalUrl || page?.url || url);
      if (refusedHost(final) || skipSource(final) || !sameSiteAs(final, url)) { out.notKept++; continue; }
      const text = String(page?.text || ''); const title = flat(page?.title || h.title);
      if (!title || !pageNames(text, c, page?.markdown)) { out.notKept++; continue; }
      const quote = quoteOf(text, c);
      try {
        const r = crm.addNews({ companyId: c.id, title, url: final, published: pageDay({ ...page, url: final }), readAt: page.fetchedAt || new Date().toISOString(), quote });
        if (r.already) out.already++; else out.kept++;
      } catch { out.notKept++; }
    }
  }
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  out.text = `${n(out.kept, 'news item', 'news items')} kept for ${n(out.companies, 'company', 'companies')} from ${n(out.reads, 'page', 'pages')} read`
    + (out.already ? `; ${out.already} already there` : '') + (out.notKept ? `; ${out.notKept} not kept (they did not name the company by its site, or by its exact name with its site or city)` : '') + '.'
    + (out.stoppedWhy ? ` ${out.stoppedWhy}` : '');
  return out;
}
