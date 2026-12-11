// The one page reader: fetch, then Readability (on linkedom) for HTML, unpdf for PDF, turndown for Markdown.
// Pages are untrusted data. The reader only returns text; it never follows instructions found in a page.
import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';
import { UA, plain } from './providers.js';
import { checkUrl, checkUrlDeep } from './guard.js';
import { hidingSelectors, dropHidden } from './hidden.js';

export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_TEXT = 200_000;

/** Kept for callers of the old name: the text-only check. The reader itself uses checkUrlDeep on every hop. */
export const publicUrl = (raw, opts) => checkUrl(raw, opts);

// A challenge's markup: the challenge token or widget of a content network or captcha vendor, the challenge path
// /cdn-cgi/challenge-platform/h/ (not the passive /cdn-cgi/challenge-platform/scripts/jsd/ script the same network adds to
// ordinary pages), or a vendor's "enable JS" wall. A bot check on a page under 60 KB, whatever its language or its text.
const TOKENS = /cf-chl-|_cf_chl_opt|cf-turnstile|\/cdn-cgi\/challenge-platform\/h\/|g-recaptcha|h-captcha|px-captcha/i;
const WALL = /Please enable JS and disable any ad blocker/i;   // a vendor's wall: its words are the token
// The title of a challenge page, the whole title or its first part ("Attention Required! | ..."). Only the phrase (with . ! ?
// or an ellipsis): a bot check at any size; the first part: only on a page under 60 KB (an article may start its title so).
const PHRASE = String.raw`(?:Just a moment|Attention Required|Access denied|Are you a robot|Security check)\s*[.!?\u2026]*\s*`;
const TITLES = String.raw`${PHRASE}(?:$|[|,\-\u2013\u2014:\u00b7])`;
const ONLY_TITLE = new RegExp(String.raw`^\s*${PHRASE}$`, 'i');
/** A bot check in a reading service's answer (the title it reports, its markdown or markup). */
export const CHALLENGE_TITLE = new RegExp(String.raw`^\s*${TITLES}`, 'i');
export const CHALLENGE = new RegExp(String.raw`<title[^>]*>\s*${TITLES}|${TOKENS.source}|${WALL.source}`, 'i');
// Seen only on a page with no readable text: the shell some vendors serve instead of the page (they also add these to real pages).
const BLOCK_SHELL = /_Incapsula_Resource|captcha-delivery\.com|Request unsuccessful\. Incapsula/i;
// Kept only for a reading service's answer (modules/search/server.js), which has no markup to look at; the reader does not use it.
export const CHALLENGE_TEXT = /Verifying you are human|needs to review the security of your connection|Checking your browser before accessing|Enable JavaScript and cookies to continue|Please complete the security check/i;
/** The document's own title: the first <title> with words before <body>, once script, style, comment and svg blocks are taken out (an
 *  SVG's own title is never it), with &#124; &#x7c; &amp; &lt; &gt; &quot; &nbsp; &vert; decoded and other entities as a space. */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', vert: '|' };
const char = (n) => { try { return String.fromCodePoint(n); } catch { return ' '; } };
const docTitle = (html) => {
  const h = html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|svg)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ');
  const head = h.slice(0, (h.search(/<body\b/i) + 1 || h.length + 1) - 1);
  return ([...head.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map((m) => m[1]).find((t) => t.trim()) || '').replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, x, nm) => (d || x ? char(parseInt(d || x, d ? 10 : 16)) : ENT[nm.toLowerCase()] ?? ' '));
};
/** A challenge's markup or a vendor's wall in a page: tokens are looked for in its script blocks (an unclosed one runs to the
 *  end of what was given) and its tags (quoted values may hold ">"), never in the words between its tags (an article that
 *  names a token in its words is not a challenge). */
const MARKUP = /<script\b[\s\S]*?(?:<\/script\s*>|$)|<[a-z!/?][^"'>]*(?:(?:"[^"]*"|'[^']*')[^"'>]*)*>?/gi;
const challengeIn = (html) => WALL.test(html) || TOKENS.test(Array.from(html.matchAll(MARKUP), (m) => m[0]).join(' '));

/** A page that says it was not found, though the site answered 200: its title (a part of it, split at | - : and the like) or
 *  its first heading is only "Page not found", "404", "Error 404" or the same in another language, or the heading says
 *  "the page you are looking for does not exist". Never a table cell or a sentence in the body. heading: the page's first
 *  <h1> as the reader found it ('' for none); when not given (a page from elsewhere), the first line of its text. */
const NF = String.raw`(?:(?:error\s*)?404(?:\s*(?:error|page))?(?:\s*[-:–]?\s*(?:page\s+|file\s+)?not\s+found)?|(?:page\s+|file\s+|content\s+)?not\s+found|page\s+(?:does\s*n[o']t|no\s+longer)\s+exists?|(?:seite\s+)?nicht\s+gefunden|page\s+(?:introuvable|non\s+trouv[ée]e)|p[áa]gina\s+(?:no\s+encontrada|n[ãa]o\s+encontrada|non\s+trovata|niet\s+gevonden)|pagina\s+(?:non\s+trovata|niet\s+gevonden)|(?:पृष्ठ|पेज)\s+नहीं\s+मिला|страница\s+не\s+найдена)`;
const NF_SENTENCE = new RegExp(String.raw`\b(?:page|link)\s+(?:you\s+(?:are|were|'re)\s+looking\s+for|you\s+requested)\s+(?:does\s*n[o']t|did\s*n[o']t|could\s*n[o']t|can\s*n[o']t|cannot|no\s+longer|is\s*n[o']t|was\s*n[o']t)\b|\b(?:the|this|requested)\s+(?:page|url|file)\s+(?:was|is|could)\s*(?:not|n't)\s+(?:be\s+)?found\b|\bthis\s+page\s+(?:does\s*n[o']t|no\s+longer)\s+exists?\b|\b(?:die\s+)?(?:gesuchte\s+)?seite\s+(?:wurde\s+nicht\s+gefunden|gibt\s+es\s+(?:leider\s+)?nicht)|यह\s+(?:पृष्ठ|पेज)\s+नहीं\s+मिला`, 'iu');
const NOT_FOUND_TITLE = new RegExp(String.raw`^\s*(?:(?:oops|sorry|error)[!.,:]?\s*)?${NF}\s*[!.।]?\s*$`, 'iu');
export function saysNotFound(title, text, heading) {
  if (String(title || '').split(/\s+[|\-–—:·•]\s+|\s*[|–—·•]\s*|:\s+/).some((x) => NOT_FOUND_TITLE.test(x))) return true;
  const h = String(heading ?? String(text || '').trim().split('\n')[0]).replace(/\s+/g, ' ').trim();
  return NOT_FOUND_TITLE.test(h) || NF_SENTENCE.test(h);
}

export async function readBody(res, signal) {
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw Object.assign(new Error('The page is too large to read.'), { code: 'too_large' });
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  for (;;) {
    if (signal?.aborted) { try { await reader.cancel(); } catch {} throw Object.assign(new Error('Stopped'), { code: 'aborted' }); }
    const { value, done } = await reader.read(); if (done) break;
    n += value.length; if (n > MAX_BYTES) { try { await reader.cancel(); } catch {} throw Object.assign(new Error('The page is too large to read.'), { code: 'too_large' }); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

let td = null;
function turndown(html) { td ||= new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' }); try { return td.turndown(html); } catch { return ''; } }

// Text as a browser lays it out: a line break around every block, a space around every link and button, so menu items
// and neighbouring blocks never run together ("Consumer FeedbackLink to ...").
const BLOCK = new Set('address article aside blockquote body dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody thead tfoot tr td th ul'.split(' '));
const SPACED = new Set(['a', 'button', 'label', 'option', 'img', 'input', 'select']);
export function blockText(root) {
  const out = [];
  const walk = (n) => {
    for (const c of n?.childNodes || []) {
      if (c.nodeType === 3) { out.push(c.textContent); continue; }
      if (c.nodeType !== 1) continue;
      const t = String(c.tagName || '').toLowerCase();
      if (t === 'br') { out.push('\n'); continue; }
      const sep = BLOCK.has(t) ? '\n' : SPACED.has(t) ? SOFT : '';
      out.push(sep); walk(c); out.push(sep);
    }
  };
  walk(root);
  // the space around a link is soft: none next to a space, before , . ; : ! ? ) ] or after ( [
  return out.join('').replace(/\u0001+/g, SOFT).replace(/\u0001(?=[\s,.;:!?)\]]|$)/g, '').replace(/(^|[\s(\[])\u0001/g, '$1').replace(/\u0001/g, ' ');
}
const SOFT = '\u0001';
const tidy = (t) => String(t || '').replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// The page's own navigation, header and footer: <nav>, <footer>, and a <header> that is not inside <main> or <article>. A
// block is never dropped for its class, id or other name, nor for its share of links, and <main> is never dropped. They
// stay out only when the page still has main text without them (MAIN_TEXT characters, the floor of "readable text").
const MAIN_TEXT = 80;
const CHROME = 'nav,footer,header';
const isChrome = (el) => String(el.tagName).toLowerCase() !== 'header' || !el.parentNode?.closest?.('main,article');
function dropChrome(document) { for (const el of [...document.querySelectorAll(CHROME)]) if (el.parentNode && isChrome(el)) el.remove(); }
const STRIP = 'script,style,noscript,template,iframe,svg';
function prepared(html, hiding, { chrome, more = '' }) {
  const { document } = parseHTML(html);
  for (const el of document.querySelectorAll(STRIP + more)) el.remove();
  dropHidden(document, hiding);                                   // text a browser would not show is not read
  if (chrome) dropChrome(document);
  return document;
}
const bodyOf = (d) => d.body || d.documentElement;

export function htmlToDoc(html, url) {
  const { document: first } = parseHTML(html);
  // no element at all (an empty answer, a bare doctype, words with no tags): a page with no readable text
  if (!first.documentElement) return { title: new URL(url).hostname, text: '', markdown: '', byline: null, published: null, menuLabels: [], linkLabels: [], heading: '' };
  const hiding = hidingSelectors(first);                          // read the <style> rules before they go
  const pageTitle = plain(first.querySelector('title')?.textContent || '');
  // the menus, header and footer stay out when the page has main text without them; a page that is only those keeps them
  const chrome = tidy(blockText(bodyOf(prepared(html, hiding, { chrome: true })))).length >= MAIN_TEXT;
  const document = prepared(html, hiding, { chrome });
  // menu labels: the texts of links and buttons in the page's <nav>, <footer> and <header> outside <main>/<article>; nothing else
  const shown = prepared(html, hiding, { chrome: false });
  const labelsOf = (els) => [...new Set(els.map((a) => tidy(blockText(a)).replace(/\s+/g, ' ')).filter((x) => x && x.length <= 80))].slice(0, 300);
  const menuLabels = labelsOf([...shown.querySelectorAll(CHROME)].filter(isChrome).flatMap((el) => [...el.querySelectorAll('a,button')]));
  // the text of every button and every link to a page of this site, for a caller that compares pages (a link to another site,
  // a phone, a mail address, a map or sms is no menu label: an address that links out and repeats on every page stays text)
  const ownLink = (a) => { if (String(a.tagName).toLowerCase() === 'button') return true; const href = a.getAttribute('href'); if (href == null) return false;
    try { const to = new URL(href, url); return /^https?:$/.test(to.protocol) && to.hostname === new URL(url).hostname; } catch { return false; } };
  const linkLabels = labelsOf([...shown.querySelectorAll('a,button')].filter(ownLink));
  const heading = tidy(blockText(shown.querySelector('h1'))).replace(/\s+/g, ' ');
  let art = null;
  try { art = new Readability(document, { charThreshold: 300 }).parse(); } catch {}
  let text = art?.content ? blockText(bodyOf(parseHTML(`<!doctype html><html><body>${art.content}</body></html>`).document)) : (art?.textContent || '');
  let markdown = art?.content ? turndown(art.content) : '';
  if (text.replace(/\s+/g, ' ').trim().length < 300) {          // Readability gave up: plain body text
    text = blockText(bodyOf(prepared(html, hiding, { chrome, more: ',form' })));
    markdown = '';
  }
  text = tidy(text);
  return { title: plain(art?.title || pageTitle) || new URL(url).hostname, text, markdown: markdown || text, byline: art?.byline || null, published: art?.publishedTime || null, menuLabels, linkLabels, heading };
}

export async function pdfToText(buf) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf), { verbosity: 0 });
  const { totalPages, text } = await extractText(pdf, { mergePages: true });
  let title = null; try { title = (await pdf.getMetadata())?.info?.Title || null; } catch {}
  return { title, text: String(text || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(), pages: totalPages };
}

/**
 * read(fetch, url, { signal, hop }) -> { url, finalUrl, status, title, text, markdown, kind: 'html'|'pdf'|'text', bytes, fetchedAt }
 * Throws with code: bad_url | private | unchecked | http | blocked | empty | too_large | unsupported | aborted | timeout.
 * hop(URL) runs before each request is sent (the first address, the https retry, every redirect); if it throws, nothing
 * is sent and the read rejects with that error as it is.
 */
export async function readPage(fetchFn, rawUrl, { signal, timeoutMs = 20000, deskPort = null, lookup, hop: hopCheck } = {}) {
  const ac = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)].filter(Boolean));
  const headers = { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,text/plain;q=0.8,*/*;q=0.5', 'Accept-Language': 'en' };
  const refused = (e) => e?.code === 'private' || e?.code === 'unchecked';   // the pinned connection refused the address
  const fail = (e) => { if (refused(e)) return e; if (signal?.aborted) return Object.assign(new Error('Stopped'), { code: 'aborted' }); return Object.assign(new Error(e.name === 'TimeoutError' ? 'The page did not answer in time.' : `Could not reach the page (${e.cause?.code || e.message}).`), { code: e.name === 'TimeoutError' ? 'timeout' : 'network' }); };
  // Every hop is checked (address text and DNS) before a request is sent; redirects are followed here, at most 5.
  const first = await checkUrlDeep(rawUrl, { deskPort, lookup });
  let cur = first; let res = null;
  for (let hop = 0; ; hop++) {
    if (hopCheck) await hopCheck(new URL(cur.href));
    try { res = await fetchFn(cur, { headers, redirect: 'manual', signal: ac }); }
    catch (e0) {
      if (hop === 0 && cur.protocol === 'http:' && !signal?.aborted && e0.name !== 'TimeoutError' && !refused(e0)) {
        const s = new URL(cur.href); s.protocol = 'https:';
        if (hopCheck) await hopCheck(new URL(s.href));
        try { res = await fetchFn(s, { headers, redirect: 'manual', signal: ac }); cur = s; } catch (e1) { throw fail(e1); }
      } else throw fail(e0);
    }
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    const loc = res.headers.get('location'); try { await res.body?.cancel(); } catch {}
    if (!loc) throw Object.assign(new Error(`The page answered ${res.status} with nowhere to go.`), { code: 'http', status: res.status });
    if (hop >= 4) throw Object.assign(new Error('The page redirected too many times.'), { code: 'http', status: res.status });
    cur = await checkUrlDeep(new URL(loc, cur).href, { deskPort, lookup });
  }
  const u = first; const finalUrl = cur.href;
  try { return await readFinal(res, u, finalUrl, ac); } catch (e) { e.finalUrl ??= finalUrl; throw e; }   // where the redirects ended, for a second try
}

const botCheck = () => Object.assign(new Error('The site answered with a bot check; not read (we never work around it).'), { code: 'blocked' });
/** Built in the browser: real scripts (JavaScript, not JSON-LD or other data) and an empty mount point of a script framework,
 *  a module script, or kilobytes of inline script. */
function builtInBrowser(html) {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map((m) => ({ type: /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(m[1])?.[1].toLowerCase() || '', body: m[2] }))
    .filter((x) => !x.type || x.type === 'module' || /^(?:text|application)\/(?:x-)?(?:javascript|ecmascript)$/.test(x.type));
  if (!scripts.length) return false;
  if (/<div\b[^>]*\bid=["'](?:root|app|__next|__nuxt|___gatsby|svelte)["']/i.test(html) || scripts.some((x) => x.type === 'module')) return true;
  return scripts.reduce((n, x) => n + x.body.length, 0) >= 2000;
}

/** A JSON-LD block that holds a list of records (two or more objects in one array): data a table can be read from. */
const LD_BLOCK = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
const hasList = (v, d = 0) => d < 8 && !!v && typeof v === 'object' && (Array.isArray(v)
  ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).length >= 2 || v.some((x) => hasList(x, d + 1))
  : Object.values(v).some((x) => hasList(x, d + 1)));
const ldList = (html) => [...html.matchAll(LD_BLOCK)].some((m) => { try { return hasList(JSON.parse(m[1])); } catch { return false; } });

async function readFinal(res, u, finalUrl, ac) {
  if (res.status !== 200) { try { await res.body?.cancel(); } catch {} throw Object.assign(new Error(`The page answered ${res.status}.`), { code: 'http', status: res.status }); }
  const type = String(res.headers.get('content-type') || '').toLowerCase();
  const buf = await readBody(res, ac); let html = null;
  const isPdf = type.includes('application/pdf') || buf.subarray(0, 5).toString('latin1') === '%PDF-';
  let out;
  if (isPdf) {
    const p = await pdfToText(buf).catch((e) => { throw Object.assign(new Error('The PDF could not be read: ' + e.message), { code: 'unsupported' }); });
    out = { title: p.title || decodeURIComponent(u.pathname.split('/').pop() || u.hostname), text: p.text, markdown: p.text, kind: 'pdf', pages: p.pages };
  } else if (type.includes('html') || type.includes('xml') || !type) {
    html = buf.toString('utf8');
    const title = docTitle(html);
    if (ONLY_TITLE.test(title) || (html.length < 60000 && (CHALLENGE_TITLE.test(title) || challengeIn(html.slice(0, 20000))))) throw botCheck();
    out = { ...htmlToDoc(html, finalUrl), kind: 'html' };
  } else if (type.startsWith('text/') || type.includes('json')) {
    const t = buf.toString('utf8'); out = { title: u.hostname + u.pathname, text: t, markdown: t, kind: 'text' };
  } else throw Object.assign(new Error(`This kind of file (${type.split(';')[0]}) is not read.`), { code: 'unsupported' });
  // a page of any size with no readable text and a challenge's markup or a vendor's shell is a bot check
  const short = !out.text || out.text.length < 80;
  if (short && html != null && (challengeIn(html) || BLOCK_SHELL.test(html))) throw botCheck();
  // a page that came back but builds its text with scripts in the browser: said as that, not as a bot check
  // a page whose JSON-LD holds a list is kept for a table reader (Tables), though it has no text
  if (short && !(html != null && ldList(html))) { const built = html != null && builtInBrowser(html); throw Object.assign(new Error(built ? 'The page is built in the browser and had no text to read.' : 'The page had no readable text.'), { code: 'empty', ...(built ? { browserBuilt: true } : {}) }); }
  if (out.text.length > MAX_TEXT) out.text = out.text.slice(0, MAX_TEXT);
  if (out.markdown.length > MAX_TEXT) out.markdown = out.markdown.slice(0, MAX_TEXT);
  return { url: u.href, finalUrl, status: res.status, ...out, bytes: buf.length, fetchedAt: new Date().toISOString() };
}
