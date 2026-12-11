// One page read for Tables: the page itself through the Search module's exposed readHtml (Offline, the owner's website
// rules and the address guard on every hop, size limits, bot-check refusal, the visit log), with robots.txt checked for
// every address asked for and, for next pages, the same-site rule.
import { robotsAllows } from '../network/watch.js';
import { CHALLENGE } from '../search/reader.js';

const err = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

/** robots.txt of the page's site, read once per run (cache: a Map). Throws { code: 'robots' } when the page is not allowed.
 *  guard(href) checks each address before it is asked for; ua is the name the desk reads pages under. */
export async function robotsCheck(fetchFn, url, { cache, signal, guard, ua } = {}) {
  const u = new URL(url); const key = u.origin;
  let text = cache?.get(key);
  if (text === undefined) {
    text = '';
    let cur = new URL('/robots.txt', u.origin);
    for (let hop = 0; hop < 4; hop++) {
      await guard(cur.href);
      let res;
      try { res = await fetchFn(cur, { headers: { 'User-Agent': ua, Accept: 'text/plain,*/*;q=0.5' }, redirect: 'manual', signal }); }
      catch (e) { if (signal?.aborted) throw err('aborted', 'Stopped'); throw err('robots', `The robots.txt of ${u.hostname} did not answer, so the page was not read this time.`); }
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location')) { try { await res.body?.cancel(); } catch {} cur = new URL(res.headers.get('location'), cur); continue; }
      if (res.status >= 500) { try { await res.body?.cancel(); } catch {} throw err('robots', `The robots.txt of ${u.hostname} answered ${res.status}, so the page was not read this time.`); }
      text = res.status === 200 ? (await res.text()).slice(0, 500_000) : '';     // no robots.txt: every page may be read
      break;
    }
    cache?.set(key, text);
  }
  if (!robotsAllows(text, u.pathname + u.search, ua)) throw err('robots', `The robots.txt of ${u.hostname} does not allow reading this page, so it was not read.`);
}

/**
 * readHtml(fetchFn, url, opts) -> { url, finalUrl, title, html, fetchedAt }. Throws like the Search reader
 * (code: offline | bad_url | private | rule_* | http (with status) | blocked | empty | too_large | unsupported | aborted |
 * timeout | network), or robots, or offsite. robots.txt is checked for every address asked for, the first and each
 * redirect target alike. site: when given, an address on another site (a redirect away from it) is refused before
 * anything is sent to it. search: the Search module's exposed API; the page is read through its readHtml, and each
 * robots.txt address goes through its address guard. fetchFn reads robots.txt.
 */
export async function readHtml(fetchFn, url, { robots, site, signal, search, who } = {}) {
  const cache = robots || new Map(); const bare = (h) => String(h).toLowerCase().replace(/^www\./, '');
  const beforeHop = async (at) => {
    if (site && bare(at.hostname) !== bare(site)) throw err('offsite', `The address leads to another site (${at.hostname}), so it was not read.`, { host: at.hostname });
    await robotsCheck(fetchFn, at.href, { cache, signal, guard: (h) => search.checkUrl(h), ua: search.userAgent });
  };
  if (typeof search?.readHtml !== 'function') throw err('unsupported', 'The Search module is off, so the page was not read.');
  return search.readHtml(url, { signal, who, hop: beforeHop });
}

export const FEED_MAX_BYTES = 4 * 1024 * 1024;
/**
 * readJson(fetchFn, url, opts) -> { url, finalUrl, json, bytes, fetchedAt }: one plain GET of a public data feed. No
 * cookies, no key, no body; the same address guard, website rules and robots.txt check as a page, on every hop (at most
 * 3 redirects), and the connection goes only to the public address that was checked (publicOnly); site: an address on
 * another site is refused before anything is sent. A hold-back (429, 503) or a human check is `blocked`: handed to the
 * person, never got around. Throws like readHtml (http with status, robots, offsite, blocked, too_large, unsupported,
 * timeout, network, aborted, and the guard's codes).
 */
export async function readJson(fetchFn, url, { robots, site, signal, search, timeoutMs = 20000 } = {}) {
  if (typeof search?.checkUrl !== 'function') throw err('unsupported', 'The Search module is off, so the feed was not read.');
  const cache = robots || new Map(); const bare = (h) => String(h).toLowerCase().replace(/^www\./, '');
  const ac = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)].filter(Boolean));
  const why = (e) => { if (e?.code) return e; if (signal?.aborted) return err('aborted', 'Stopped'); return e?.name === 'TimeoutError' ? err('timeout', 'The feed did not answer in time.') : err('network', `Could not reach the feed (${e?.cause?.code || e?.message}).`); };
  let cur = new URL(url); let res;
  for (let hop = 0; ; hop++) {
    if (site && bare(cur.hostname) !== bare(site)) throw err('offsite', `The address leads to another site (${cur.hostname}), so it was not read.`, { host: cur.hostname });
    cur = await search.checkUrl(cur.href);
    await robotsCheck(fetchFn, cur.href, { cache, signal, guard: (h) => search.checkUrl(h), ua: search.userAgent });
    try { res = await fetchFn(cur, { method: 'GET', redirect: 'manual', credentials: 'omit', publicOnly: true, signal: ac, headers: { 'User-Agent': search.userAgent, Accept: 'application/json, application/ld+json;q=0.9, */*;q=0.1' } }); }
    catch (e) { throw why(e); }
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    const loc = res.headers.get('location'); try { await res.body?.cancel(); } catch {}
    if (!loc) throw err('http', `The feed answered ${res.status} with nowhere to go.`, { status: res.status });
    if (hop >= 2) throw err('http', 'The feed sent the read on too many times.', { status: res.status });
    cur = new URL(loc, cur);
  }
  if (res.status === 429 || res.status === 503) { try { await res.body?.cancel(); } catch {} throw err('blocked', `The feed answered ${res.status}: the site is holding automatic reads back. Nothing was tried another way.`, { status: res.status }); }
  if (res.status !== 200) { try { await res.body?.cancel(); } catch {} throw err('http', `The feed answered ${res.status}.`, { status: res.status }); }
  const chunks = []; let n = 0;
  try {
    for await (const c of res.body || []) { n += c.length; if (n > FEED_MAX_BYTES) { try { await res.body.cancel(); } catch {} throw err('too_large', `The feed is larger than ${FEED_MAX_BYTES / 1024 / 1024} MB, so it was not read.`); } chunks.push(Buffer.from(c)); }
  } catch (e) { throw why(e); }
  const body = Buffer.concat(chunks).toString('utf8');
  let json; try { json = JSON.parse(body); } catch {
    if (CHALLENGE.test(body.slice(0, 60_000))) throw err('blocked', 'The feed answered with a human check, so it was not read. Nothing was tried another way.');
    throw err('unsupported', 'This address did not answer with JSON data.');
  }
  return { url, finalUrl: cur.href, title: cur.hostname + cur.pathname, json, bytes: n, fetchedAt: new Date().toISOString() };
}
