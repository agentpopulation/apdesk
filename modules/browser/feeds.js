// Find the feed: open a page once in an agent's own browser and note which same-site answers were JSON lists.
// A request that carried a cookie or a sign-in header, or that answered 401 or 403, is skipped and never kept. Every
// address and every sample row passes the redaction helper before it leaves this file. Nothing here clicks or types.
import { redactUrl, redactRecord, secretName } from './redact.js';
import { humanCheck, hostOf } from './page-check.js';
import { pageFactsScript } from './page-scripts.js';

const MAX_BYTES = 2_000_000;
const bare = (h) => String(h || '').toLowerCase().replace(/^www\./, '');
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const PAGE_KEYS = ['page', 'p', 'pageNumber', 'page_number', 'offset', 'start', 'skip', 'from', 'cursor', 'after'];
const NEXT_KEYS = ['next', 'next_page', 'nextPage', 'next_page_url', 'nextCursor', 'next_cursor'];

/** The biggest list of records in a JSON answer: { listPath ('$' or '$.a.b'), rows } or null. A list is at least two
 *  objects that share a field. Looked for at most four levels down. */
export function biggestList(json) {
  let best = null;
  const walk = (v, path, depth) => {
    if (Array.isArray(v)) {
      const objs = v.filter(isObj);
      if (objs.length >= 2 && objs.length >= v.length * 0.8) {
        const first = new Set(Object.keys(objs[0]));
        if (Object.keys(objs[1]).some(k => first.has(k)) && (!best || objs.length > best.rows.length)) best = { listPath: path, rows: objs };
      }
      return;
    }
    if (!isObj(v) || depth >= 4) return;
    for (const [k, x] of Object.entries(v)) if (/^[A-Za-z_$][\w$]*$/.test(k) && !secretName(k)) walk(x, `${path}.${k}`, depth + 1);
  };
  walk(json, '$', 0);
  return best;
}

/** The fields of a list (from its first rows, without secret-named ones) and up to 5 sample rows, redacted and short. */
export function describeList(rows) {
  const fields = [];
  for (const r of rows.slice(0, 20)) for (const k of Object.keys(r)) if (!fields.includes(k) && !secretName(k) && fields.length < 24) fields.push(k);
  const short = (v) => (v == null || typeof v !== 'object' ? (typeof v === 'string' ? v.slice(0, 200) : v) : JSON.stringify(redactRecord(v)).slice(0, 200));
  const sample = rows.slice(0, 5).map(r => { const o = {}; for (const f of fields) if (f in r) o[f] = short(r[f]); return o; });
  return { fields, sample };
}

/** A hint for how the feed pages: a page or offset number in its address, or a next address in the answer. */
export function pagesHint(json, address) {
  let u; try { u = new URL(address); } catch { return null; }
  for (const k of NEXT_KEYS) {
    const v = isObj(json) ? (json[k] ?? json.meta?.[k] ?? json.links?.[k] ?? json.pagination?.[k]) : undefined;
    if (typeof v === 'string' && v.trim()) { let n; try { n = new URL(v, u); } catch { continue; } if (bare(n.hostname) === bare(u.hostname)) return { next: redactUrl(n.href) }; }
  }
  const k = PAGE_KEYS.find(x => u.searchParams.has(x) && !secretName(x));
  return k ? { param: k, value: u.searchParams.get(k) } : null;
}

/** robots.txt read in the same browser (same guards, no cookies): null when the page may be read, or a plain reason. */
export async function robotsInBrowser(computer, url, allows) {
  const u = new URL(url); const at = new URL('/robots.txt', u.origin).href;
  let res = null;
  const was = computer.approveNav; computer.approveNav = null;
  try { res = await computer.page.goto(at, { waitUntil: 'domcontentloaded', timeout: 20000 }); }
  catch { return `The robots.txt of ${u.hostname} did not answer, so the page was not opened.`; }
  finally { computer.approveNav = was; }
  const status = res ? res.status() : 0;
  if (status >= 500 || !status) return `The robots.txt of ${u.hostname} did not answer, so the page was not opened.`;
  const text = status === 200 ? String(await res.text().catch(() => '')).slice(0, 500_000) : '';
  return allows(text, u.pathname + u.search) ? null : `The robots.txt of ${u.hostname} does not allow reading this page, so it was not opened.`;
}
/**
 * Open `url` once in `computer` (an agent's own browser) and return the same-site JSON lists it loaded.
 * robots(url) -> null when allowed, or a plain reason. -> { ok, feeds, refused }
 */
export async function captureFeeds(computer, url, { robots = async () => null, settleMs = 2500 } = {}) {
  const site = bare(hostOf(url));
  if (!site) return { ok: false, feeds: [], refused: 'Only http and https pages can be read.' };
  await computer.start();
  await computer.context.clearCookies().catch(() => {});   // the agent's own profile starts this look with no cookies
  const no = await robots(url).catch(() => 'The robots.txt of this site could not be read, so the page was not opened.');
  if (no) return { ok: false, feeds: [], refused: no };
  await computer.context.clearCookies().catch(() => {});   // and again: robots.txt may have set one
  const page = computer.page; const seen = []; const jobs = [];
  const onResponse = (res) => jobs.push((async () => {
    const req = res.request(); const status = res.status();
    if (req.method() !== 'GET' || !['xhr', 'fetch'].includes(req.resourceType())) return;
    if (bare(hostOf(req.url())) !== site) return;
    if (status === 401 || status === 403 || status >= 300) return;
    const sent = await req.allHeaders().catch(() => null);
    if (!sent || Object.keys(sent).some(k => /^(cookie|authorization|proxy-authorization)$/i.test(k))) return;   // skipped and never kept
    const type = String(res.headers()['content-type'] || '');
    if (!/json/i.test(type)) return;
    const body = await res.body().catch(() => null);
    if (!body || body.length > MAX_BYTES) return;
    let json; try { json = JSON.parse(body.toString('utf8')); } catch { return; }
    const list = biggestList(json); if (!list) return;
    const address = redactUrl(req.url()); if (!address) return;
    seen.push({ address, bytes: body.length, listPath: list.listPath, ...describeList(list.rows), pages: pagesHint(json, req.url()) });
  })().catch(() => {}));
  page.on('response', onResponse);
  let main = null;
  const onMain = (res) => { if (res.request().isNavigationRequest() && res.frame() === page.mainFrame()) main = res.status(); };
  page.on('response', onMain);
  try {
    // no approval card here: the caller is the owner's own press; the page is never clicked or typed into
    const was = computer.approveNav; computer.approveNav = null;
    try { await computer.goto(url); } finally { computer.approveNav = was; }
    await page.waitForLoadState('networkidle', { timeout: settleMs }).catch(() => {});
    if (main === 401 || main === 403) return { ok: false, feeds: [], refused: `${site} answered that this page needs a sign-in, so it was not read.` };
    const facts = await page.evaluate(pageFactsScript).catch(() => ({}));
    const hc = humanCheck(facts || {});
    if (hc) return { ok: false, feeds: [], refused: `${site} shows a check that you are a person. Open the page yourself; the desk does not answer it.` };
    const signIn = await page.evaluate(() => !!document.querySelector('input[type="password"]')).catch(() => false);
    await Promise.all(jobs);
    if (signIn && !seen.length) return { ok: false, feeds: [], refused: `${site} asks to sign in on this page. The desk does not read behind a sign-in.` };
    const one = new Map(); for (const f of seen) if (!one.has(f.address)) one.set(f.address, f);
    return { ok: true, feeds: [...one.values()].slice(0, 10), refused: null };
  } catch (e) {
    return { ok: false, feeds: [], refused: e.code === 'refused' ? e.message : 'The page did not open.' };
  } finally {
    page.off('response', onResponse); page.off('response', onMain);
    await page.goto('about:blank').catch(() => {});
  }
}
