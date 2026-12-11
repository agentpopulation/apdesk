// Finding lists in a page: HTML tables first, then repeated blocks with the same shape. Pure functions over HTML text
// (linkedom); nothing is fetched here. Page text is data: it is only ever copied into cells, never acted on.
import { parseHTML } from 'linkedom';

export const MEANINGS = [
  { id: 'name', label: 'Name' }, { id: 'company', label: 'Company' }, { id: 'title', label: 'Title' },
  { id: 'email', label: 'Mail address' }, { id: 'country', label: 'Country' }, { id: 'operator', label: 'Network operator' },
  { id: 'site', label: 'Site' }, { id: 'other', label: 'Other' },
];
export const MEANING_IDS = MEANINGS.map(m => m.id);

// Heading words -> meaning, in this order ("company name" is a company, "job title" a title, "mail address" a mail address).
const GUESS = [
  ['email', /\be-?mail\b|\bmail\b|\bmail address\b|\bemail address\b/],
  ['operator', /\boperator\b|\bcarrier\b|\bmno\b|\btelco\b|\bnetwork\b/],
  ['company', /\bcompany\b|\borgani[sz]ation\b|\bemployer\b|\bfirm\b|\bbusiness\b|\bexhibitor\b|\bsponsor\b|\baffiliation\b|\binstitution\b|\borg\b/],
  ['title', /\btitle\b|\brole\b|\bposition\b|\bjob\b|\bdesignation\b/],
  ['country', /\bcountry\b|\bnation\b|\bterritory\b/],
  ['site', /\bweb ?site\b|\bsite\b|\burl\b|\bhomepage\b|\bdomain\b|\bweb\b/],
  ['name', /\bname\b|\battendee\b|\bparticipant\b|\bdelegate\b|\bspeaker\b|\bperson\b|\bcontact\b|\bmember\b/],
];
export function guessMeaning(heading) {
  const w = String(heading || '').toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!w) return 'other';
  for (const [id, re] of GUESS) if (re.test(w)) return id;
  return 'other';
}

// a fragment without <html> is parsed oddly by linkedom (its first element becomes the root): wrap it
const parse = (html) => { const h = String(html || ''); return parseHTML(/<html[\s>]|<body[\s>]/i.test(h) ? h : `<!doctype html><html><head></head><body>${h}</body></html>`); };
const text = (el) => String(el?.textContent || '').replace(/\s+/g, ' ').trim();
const clip = (s, n = 300) => String(s || '').slice(0, n);
export const normHead = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9À-￿]+/g, ' ').trim();

/** The value of one cell: its text; a mail link gives its address, a link with no text its address. */
function cellValue(el) {
  let v = text(el);
  const a = el.querySelector?.('a[href]');
  const href = a?.getAttribute('href') || '';
  if (/^mailto:/i.test(href) && !/@/.test(v)) v = decodeURIComponent(href.slice(7).split('?')[0]);
  else if (!v && /^https?:\/\//i.test(href)) v = href;
  return clip(v);
}

// Page furniture: edit links, menus, footers, contents boxes, paging, share bars. Known class names first, then shape:
// a list where no column holds anything but link text, or where every row says the same short thing, is not data.
const FURNITURE = /(^|[-_])(editsection|navbox|navbar|catlinks|breadcrumbs?|toc|sidebar|menu|footer|pagination|pager|cookie|share|social|skip-?links?|printfooter|portlet|references|reflist|cite-backlink)([-_]|$)/i;
const isFurniture = (el) => { for (let e = el; e && e.classList && !/^(BODY|HTML)$/.test(e.tagName); e = e.parentElement) if ([...e.classList].some(c => FURNITURE.test(c))) return true; return false; };
const linkOnly = (el) => { const t = text(el); if (!t) return false; if (el.closest?.('a[href]')) return true; return [...(el.querySelectorAll?.('a[href]') || [])].map(text).join(' ').replace(/\s+/g, '') === t.replace(/\s+/g, ''); };
/** links[r][i]: whether that cell is only link text. True when the rows are page furniture, not a list. */
function furnitureShape(rows, links) {
  const width = Math.max(0, ...rows.map(r => r.length));
  const data = Array.from({ length: width }, (_, i) => rows.filter((r, n) => r[i] && !links[n]?.[i]).length >= rows.length * 0.5);
  if (!data.some(Boolean)) return true;                                        // only links: a menu or a link list
  return Array.from({ length: width }, (_, i) => new Set(rows.map(r => r[i] || ''))).every(v => v.size < 2);   // nothing varies
}

function tableCandidates(document) {
  const out = [];
  [...document.querySelectorAll('table')].forEach((tb, position) => {
    if (tb.querySelector('table') || isFurniture(tb)) return;                 // a table holding tables is page layout
    const trs = [...tb.querySelectorAll('tr')];
    let headings = null; let body = trs;
    const thead = tb.querySelector('thead tr');
    if (thead) { headings = [...thead.children].map(text); body = trs.filter(r => r !== thead && !r.closest('thead')); }
    else if (trs[0] && [...trs[0].children].length && [...trs[0].children].every(c => c.tagName === 'TH')) { headings = [...trs[0].children].map(text); body = trs.slice(1); }
    const cells = body.map(r => [...r.children].filter(c => c.tagName === 'TD' || c.tagName === 'TH')).filter(r => r.map(cellValue).some(Boolean));
    const rows = cells.map(r => r.map(cellValue));
    const width = Math.max(headings?.length || 0, ...rows.map(r => r.length), 0);
    if (width < 2 || rows.length < (headings ? 1 : 2)) return;                 // with a header row one row is a list
    if (rows.length > 1 && furnitureShape(rows, cells.map(r => r.map(linkOnly)))) return;
    headings = Array.from({ length: width }, (_, i) => clip(headings?.[i] || '', 120) || `Column ${i + 1}`);
    out.push({ kind: 'table', position, headings, rows: rows.map(r => Array.from({ length: width }, (_, i) => r[i] || '')) });
  });
  return out;
}

const shape = (el) => el.tagName + '.' + [...(el.classList || [])].sort().join('.');
const nth = (e) => { const s = shape(e); let n = 0; for (let x = e.previousElementSibling; x; x = x.previousElementSibling) if (shape(x) === s) n++; return n ? `${s}:${n}` : s; };
const keyOf = (el, root) => { const parts = []; for (let e = el; e && e !== root; e = e.parentElement) parts.unshift(nth(e)); return parts.join('>'); };
const LABEL = /^([A-Za-z][A-Za-z &/.-]{0,30}):\s+(.+)$/;
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'NAV', 'HEADER', 'FOOTER', 'FORM', 'SELECT', 'TABLE', 'TBODY', 'THEAD', 'TR']);

/** The fields of one block: each leaf with text, keyed by its tag and class path inside the block. */
function blockFields(member) {
  const f = new Map(); f.links = new Set();
  for (const el of member.querySelectorAll('*')) {
    if ([...el.children].some(c => text(c))) continue;                       // not a leaf: its children carry the text
    const v = cellValue(el); if (!v) continue;
    const k = keyOf(el, member); if (f.has(k)) continue;
    f.set(k, v); if (linkOnly(el)) f.links.add(k);
  }
  if (!f.size && text(member)) { f.set('', cellValue(member)); if (linkOnly(member)) f.links.add(''); }
  return f;
}
function headingFor(key, values) {
  const labels = values.map(v => LABEL.exec(v)?.[1]).filter(Boolean);
  if (labels.length >= Math.max(2, values.length * 0.6) && labels.every(l => l === labels[0])) return { heading: labels[0], strip: true };
  const last = key.split('>').pop() || '';
  const cls = last.replace(/:\d+$/, '').split('.').slice(1).join(' ').replace(/[_-]+/g, ' ').trim();
  return { heading: cls || '', strip: false };
}

function blockCandidates(document) {
  const out = []; let position = 0;
  const root = document.body || document.documentElement;
  for (const parent of root.querySelectorAll('*')) {
    if (SKIP.has(parent.tagName) || parent.closest('table,nav,header,footer,form')) continue;
    const kids = [...parent.children]; if (kids.length < 3) continue;
    const groups = new Map(); for (const k of kids) { const s = shape(k); groups.set(s, [...(groups.get(s) || []), k]); }
    const members = [...groups.values()].sort((a, b) => b.length - a.length)[0];
    if (members.length < 3 || members.length < kids.length * 0.6 || isFurniture(members[0])) continue;
    const fields = members.map(blockFields);
    const counts = new Map(); const order = [];
    for (const f of fields) for (const k of f.keys()) { if (!counts.has(k)) order.push(k); counts.set(k, (counts.get(k) || 0) + 1); }
    const cols = order.filter(k => counts.get(k) >= members.length * 0.5 && !k.split('>').some(part => part.replace(/:\d+$/, '').split('.').slice(1).some(c => FURNITURE.test(c))));
    if (cols.length < 2) continue;
    const heads = cols.map(k => headingFor(k, fields.map(f => f.get(k)).filter(Boolean)));
    const headings = heads.map((h, i) => clip(h.heading, 120) || `Column ${i + 1}`);
    const rows = fields.map(f => cols.map((k, i) => { const v = f.get(k) || ''; return heads[i].strip ? (LABEL.exec(v)?.[2] || v) : v; })).filter(r => r.some(Boolean));
    if (rows.length < 3 || furnitureShape(rows, fields.map(f => cols.map(k => f.links.has(k))))) continue;
    out.push({ kind: 'blocks', position: position++, headings, rows, path: keyOf(parent, root) });
  }
  // a block list nested inside another found list is the same list seen twice: keep the outer one
  return out.filter(c => !out.some(o => o !== c && c.path.startsWith(o.path + '>') && o.rows.length >= c.rows.length * 0.8)).map(({ path, ...c }) => c);
}

// ---- lists inside data: the JSON-LD and page-data blocks a page carries in itself, and a data feed's answer.
// Pure: a JSON value in, lists out. Values are only copied into cells as text, never acted on.
const DATA_TYPE = /^application\/(ld\+json|json)$/i;
const MAX_BLOCK = 2_000_000; const MAX_ROWS = 5000; const MAX_COLS = 24;
const scalar = (v) => v == null ? '' : typeof v === 'object' ? (Array.isArray(v) && v.every(x => x == null || typeof x !== 'object') ? v.filter(x => x != null).join(', ') : null) : String(v);
/** One item's fields: its plain values, and those one level down ("location.name"). Lists of plain values are joined. */
function itemFields(o) {
  const f = new Map();
  for (const [k, v] of Object.entries(o)) {
    if (k === '@context') continue;
    const s = scalar(v);
    if (s != null) { f.set(k, clip(s)); continue; }
    if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k2, v2] of Object.entries(v)) { const s2 = scalar(v2); if (s2 != null && k2 !== '@context') f.set(`${k}.${k2}`, clip(s2)); }
  }
  return f;
}
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
/** Every list of records in a JSON value: { path, headings (field names), rows }. path names where it sits ("$.data.events"). */
export function jsonLists(value, { root = '$' } = {}) {
  const out = []; let seen = 0;
  const walk = (v, path, depth) => {
    if (depth > 8 || ++seen > 20000) return;
    if (Array.isArray(v)) {
      const items = v.filter(isObj);
      if (items.length >= 2 && items.length >= v.length * 0.8) {
        const fields = items.slice(0, MAX_ROWS).map(itemFields);
        const counts = new Map(); const order = [];
        for (const f of fields) for (const k of f.keys()) { if (!counts.has(k)) order.push(k); counts.set(k, (counts.get(k) || 0) + 1); }
        const cols = order.filter(k => counts.get(k) >= fields.length * 0.5).slice(0, MAX_COLS);
        const rows = fields.map(f => cols.map(k => f.get(k) || '')).filter(r => r.some(Boolean));
        if (cols.length >= 2 && rows.length >= 2) { out.push({ path, headings: cols, rows }); return; }   // a list's own items are not walked again
      }
      v.slice(0, 200).forEach((x, i) => walk(x, `${path}[${i}]`, depth + 1));
      return;
    }
    if (isObj(v)) for (const [k, x] of Object.entries(v)) if (x && typeof x === 'object') walk(x, `${path}.${k}`, depth + 1);
  };
  walk(value, root, 0);
  return out;
}
/** The lists a page carries inside its data blocks (JSON-LD, page data). Read from the page as it came, before scripts go. */
function dataCandidates(document) {
  const out = []; let n = 0;
  for (const s of [...document.querySelectorAll('script')].slice(0, 60)) {
    if (!DATA_TYPE.test(String(s.getAttribute('type') || '').trim())) continue;
    const body = String(s.textContent || ''); if (!body.trim() || body.length > MAX_BLOCK) { n++; continue; }
    let json; try { json = JSON.parse(body); } catch { n++; continue; }
    for (const l of jsonLists(json, { root: `block${n}` })) out.push({ kind: 'data', position: out.length, ...l });
    n++;
  }
  return out.slice(0, 12);
}
/** The lists in a data feed's answer (a JSON value). */
export const feedCandidates = (json) => jsonLists(json).slice(0, 12).map((l, position) => ({ kind: 'feed', position, ...l }));

/** Every candidate list in a page: tables, then the page's own data, then repeated blocks. */
export function candidates(html) {
  const { document } = parse(html);
  const data = dataCandidates(document);                                    // before the script blocks are taken out
  for (const el of document.querySelectorAll('script,style,noscript,template,iframe,svg')) el.remove();
  return [...tableCandidates(document), ...data, ...blockCandidates(document)];
}

/** How alike two heading lists are: shared words over all words (0..1). */
export function similarity(a, b) {
  const A = new Set(a.map(normHead).filter(Boolean)), B = new Set(b.map(normHead).filter(Boolean));
  if (!A.size && !B.size) return 1;
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n);
}

/**
 * The candidate a stored signature names: { cand, exact, score, added, gone } or null.
 * exact: the same headings in the same order. Otherwise the most alike list of the same kind, if at least half alike.
 */
export function findBySignature(cands, sig, { min = 0.5 } = {}) {
  let same = cands.filter(c => c.kind === sig.kind);
  if (sig.path) {
    // data and feeds: the signature is the list's place and its field names. The same names in another order are the
    // same list; its cells are put back in the stored order, so each column keeps the meaning the owner gave it.
    const at = same.filter(c => c.path === sig.path); if (at.length) same = at;
    const want = [...sig.headings].sort().join('|');
    const hit = same.find(c => [...c.headings].sort().join('|') === want);
    if (hit) {
      const idx = sig.headings.map(h => hit.headings.indexOf(h));
      return { cand: { ...hit, headings: [...sig.headings], rows: hit.rows.map(r => idx.map(i => r[i] ?? '')) }, exact: true, score: 1, added: [], gone: [] };
    }
  }
  const key = (h) => h.map(normHead).join('|');
  const exact = same.filter(c => key(c.headings) === key(sig.headings));
  if (exact.length) { const cand = exact.find(c => c.position === sig.position) || exact[0]; return { cand, exact: true, score: 1, added: [], gone: [] }; }
  let best = null;
  for (const c of same) { const s = similarity(c.headings, sig.headings) + (c.position === sig.position ? 0.01 : 0); if (!best || s > best.score) best = { cand: c, score: s }; }
  if (!best || best.score < min) return null;
  const old = new Set(sig.headings.map(normHead)), now = new Set(best.cand.headings.map(normHead));
  return { cand: best.cand, exact: false, score: Math.min(1, best.score), added: best.cand.headings.filter(h => !old.has(normHead(h))), gone: sig.headings.filter(h => !now.has(normHead(h))) };
}

const sameSite = (a, b) => a.hostname.replace(/^www\./, '') === b.hostname.replace(/^www\./, '');
const NEXT_KEYS = [['next'], ['next_page_url'], ['nextPage'], ['next_page'], ['links', 'next'], ['paging', 'next'], ['_links', 'next', 'href'], ['meta', 'next']];
const PAGE_KEYS = ['page', 'p', 'pageNumber', 'page_number'];
const OFFSET_KEYS = ['offset', 'start', 'skip', 'from'];
const num = (x) => (typeof x === 'number' || /^\d+$/.test(String(x ?? '')) ? Number(x) : null);
/**
 * The next page of a data feed, by the feed's own numbers, or null: a "next" address the answer gives (same site only),
 * else the page or offset number in the feed's address moved on by one page. count: how many rows this page had.
 * A stated last page ("total_pages", "last_page") or a stated total ("total") stops it. Nothing is guessed past those.
 */
export function feedNext(json, baseUrl, count) {
  const base = new URL(baseUrl);
  if (!count) return null;
  for (const keys of NEXT_KEYS) {
    let v = json; for (const k of keys) v = isObj(v) ? v[k] : undefined;
    if (typeof v !== 'string' || !v.trim()) continue;
    let u; try { u = new URL(v, base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u, base)) return null;
    u.hash = ''; return u.href === base.href ? null : u.href;
  }
  const meta = isObj(json) ? { ...json, ...(isObj(json.meta) ? json.meta : {}), ...(isObj(json.pagination) ? json.pagination : {}) } : {};
  const u = new URL(base.href);
  const pk = PAGE_KEYS.find(k => num(u.searchParams.get(k)) != null);
  if (pk) {
    const cur = num(u.searchParams.get(pk)); const last = num(meta.total_pages ?? meta.totalPages ?? meta.last_page ?? meta.lastPage ?? meta.pages);
    if (last != null && cur >= last) return null;
    u.searchParams.set(pk, String(cur + 1)); return u.href;
  }
  const ok = OFFSET_KEYS.find(k => num(u.searchParams.get(k)) != null);
  if (ok) {
    const at = num(u.searchParams.get(ok)) + count; const total = num(meta.total ?? meta.totalCount ?? meta.total_count);
    if (total != null && at >= total) return null;
    u.searchParams.set(ok, String(at)); return u.href;
  }
  return null;
}
const NEXT = /^(next|next page|next ?[›»>]+|[›»]|more results|older)$/i;
/** A plain "next" link on the same site, or null. rel="next" first, then a link whose words say next. */
export function nextPage(html, baseUrl) {
  const { document } = parse(html);
  const base = new URL(baseUrl);
  const tries = [...document.querySelectorAll('link[rel~="next"][href], a[rel~="next"][href]'), ...[...document.querySelectorAll('a[href]')].filter(a => NEXT.test(text(a)) || NEXT.test(String(a.getAttribute('aria-label') || '').trim()))];
  for (const a of tries) {
    let u; try { u = new URL(a.getAttribute('href'), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u, base)) continue;
    u.hash = ''; if (u.href === base.href) continue;
    return u.href;
  }
  return null;
}
