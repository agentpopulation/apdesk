// Hugging Face, read from inside the desk: a search for model files the desk's own engine (llama.cpp) can run (GGUF), a
// repository's file list, and the newest GGUF models of the makers already on the desk's own list. Everything that comes
// back is outside content: it is cleaned for the screen, shown as data, never followed, and never used for a path.
// Facts read on 8 Dec 2026: the Hub API is open; calls without a token are limited (500 per 5 minutes per address) and
// over that it answers HTTP 429 with RateLimit headers (https://huggingface.co/docs/hub/rate-limits). The file list
// (/api/models/<repo>/tree/<rev>) gives each large file's size and its LFS object id, which is the file's SHA-256: checked
// on 8 Dec 2026 against the pinned Granite 4.0 1B file, whose download answered x-linked-etag equal to that id.
import ARCHES from './engine-arches.json' with { type: 'json' };

export const HF = 'https://huggingface.co';
const KNOWN = new Set(ARCHES.names);
/** A repository name as Hugging Face writes it: owner/name, letters, digits and . _ - only, no "..". */
export const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
export const okRepo = (r) => typeof r === 'string' && REPO.test(r) && !r.includes('..');
/** A file's path inside a repository: up to four folders, plain names only, ending .gguf. Never a path on this PC. */
export function okPath(p) {
  if (typeof p !== 'string' || p.length > 300 || !/\.gguf$/i.test(p)) return false;
  const parts = p.split('/');
  return parts.length <= 4 && parts.every(x => /^[A-Za-z0-9._+-]+$/.test(x) && x !== '.' && x !== '..');
}
/** Outside text for the screen: no control characters, no markup, one line, cut. */
export function clean(s, max = 120) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\ufff9-\ufffb<>]|[\u{E0000}-\u{E007F}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
/** Kinds of work the engine runs, by the desk's own categories (categories.json ids), each as a Hugging Face search. */
export const KINDS = Object.freeze({
  chat: { pipeline: 'text-generation', words: '', how: 'GGUF models that Hugging Face tags as text generation' },
  coding: { pipeline: 'text-generation', words: 'code', how: 'GGUF models tagged as text generation with "code" in the name' },
  translation: { pipeline: 'translation', words: '', how: 'GGUF models that Hugging Face tags as translation' },
});
/** Files that go with a model but are not one: a picture reader (mmproj) or a drafting helper. Not offered. */
const HELPER = /(^|\/)(mmproj|dflash|draft)[^/]*$|mmproj/i;
const PART = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/i;

function licenceOf(j) {
  const c = j?.cardData || {};
  let l = Array.isArray(c.license) ? c.license.join(', ') : c.license;
  if (!l) l = (j?.tags || []).find(t => /^license:/.test(t))?.slice(8);
  if (l === 'other' && c.license_name) l = `other (${c.license_name})`;
  return l ? clean(l, 80) : null;
}
/** An outside date, kept only when it is a whole UTC date and time as Hugging Face writes them, and a real day. */
const dateOf = (v) => { const s = String(v || ''); return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?Z$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0, 10) === s.slice(0, 10) ? s : null; };
const gatedOf = (g) => g === 'auto' || g === 'manual' ? g : null;

/** One call to the Hub. Errors carry a code the screen turns into one plain line: offline, halted, rate (with wait
 *  seconds from the RateLimit header), refused, unreachable, http. A token is sent only to huggingface.co. */
export async function hubGet(path, { fetch = globalThis.fetch, token = null, signal = null, halted = () => false } = {}) {
  if (halted()) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { code: 'halted' });
  let r;
  try { r = await fetch(HF + path, { headers: { accept: 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, signal: signal || AbortSignal.timeout(15000) }); }
  catch (e) {
    if (e?.code === 'offline') throw Object.assign(new Error('The desk is offline.'), { code: 'offline' });
    if (e?.code === 'halted' || halted()) throw Object.assign(new Error('Everything is stopped.'), { code: 'halted' });
    throw Object.assign(new Error('Hugging Face could not be reached.'), { code: 'unreachable' });
  }
  if (r.status === 429) {
    const t = /;\s*t=(\d+)/.exec(r.headers.get('ratelimit') || '')?.[1] ?? r.headers.get('retry-after');
    try { await r.body?.cancel(); } catch {}
    throw Object.assign(new Error('Hugging Face asked the desk to wait.'), { code: 'rate', wait: Number(t) > 0 ? Number(t) : null });
  }
  if (r.status === 401 || r.status === 403) { try { await r.body?.cancel(); } catch {} throw Object.assign(new Error('Hugging Face refused this.'), { code: 'refused', status: r.status }); }
  if (!r.ok) { try { await r.body?.cancel(); } catch {} throw Object.assign(new Error(`Hugging Face answered HTTP ${r.status}.`), { code: 'http', status: r.status }); }
  try { return await r.json(); }
  catch { throw Object.assign(new Error('Hugging Face sent an answer the desk could not read.'), { code: 'unreadable' }); }   // a page in place of data: never its bytes or the parser's words
}
/** The plain line for a failed look-up. */
export function hubLine(e) {
  const c = e?.code;
  if (c === 'offline') return 'The desk is offline, so Hugging Face was not asked.';
  if (c === 'halted') return 'Everything is stopped. Press Resume, then try again.';
  if (c === 'rate') return `Hugging Face asked the desk to wait (too many look-ups from this address)${e.wait ? `. Try again in about ${Math.max(1, Math.ceil(e.wait / 60))} minute${Math.ceil(e.wait / 60) > 1 ? 's' : ''}` : '. Try again in a few minutes'}. A Hugging Face token (Providers and keys) gives more look-ups.`;
  if (c === 'refused') return 'Hugging Face refused this. A model whose maker asks you to accept its conditions needs your Hugging Face token, and your yes on its page.';
  if (c === 'unreachable') return 'Hugging Face could not be reached. Check the internet connection and try again.';
  if (c === 'http' && e.status === 404) return 'Hugging Face has no such model.';
  return clean(e?.message || 'The look-up did not work.', 160);
}

const listUrl = (params) => '/api/models?' + params.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const EXPAND = ['author', 'downloads', 'lastModified', 'gated', 'cardData', 'pipeline_tag', 'tags'].map(x => ['expand[]', x]);
function resultOf(j) {
  const id = String(j?.id || ''); if (!okRepo(id)) return null;
  return { repo: id, maker: clean(j.author || id.split('/')[0], 60), name: clean(id.split('/')[1], 100), licence: licenceOf(j), downloads: Number.isFinite(Number(j.downloads)) ? Number(j.downloads) : null,
    lastModified: dateOf(j.lastModified), created: dateOf(j.createdAt),
    gated: gatedOf(j.gated), pipeline: j.pipeline_tag ? clean(j.pipeline_tag, 40) : null };
}
/** Search by name or maker (q), or by one of the desk's kinds: GGUF only, most downloaded first, at most `limit`. */
export async function search({ q = '', kind = null, limit = 20, ...opts } = {}) {
  const k = kind ? KINDS[kind] : null; if (kind && !k) throw Object.assign(new Error('That kind is not one the engine runs.'), { code: 'bad', status: 400 });
  const words = [clean(q, 80), k?.words].filter(Boolean).join(' ').trim();
  const url = listUrl([['search', words], ['filter', 'gguf'], ['pipeline_tag', k?.pipeline || ''], ['sort', 'downloads'], ['direction', '-1'], ['limit', String(Math.min(50, Math.max(1, limit)))], ...EXPAND]);
  const list = await hubGet(url, opts);
  return { results: (Array.isArray(list) ? list : []).map(resultOf).filter(Boolean), how: k ? k.how : 'GGUF models whose name or maker matches what you typed', words };
}
/** The newest GGUF models of each maker (author on Hugging Face), newest first: a list only. */
export async function newFrom(authors, { per = 3, ...opts } = {}) {
  const out = [];
  for (const a of authors) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(a)) continue;
    const list = await hubGet(listUrl([['author', a], ['filter', 'gguf'], ['sort', 'createdAt'], ['direction', '-1'], ['limit', String(per)], ['expand[]', 'createdAt'], ...EXPAND]), opts);
    for (const j of Array.isArray(list) ? list : []) { const r = resultOf(j); if (r) out.push(r); }
  }
  return out.sort((x, y) => String(y.created || y.lastModified).localeCompare(String(x.created || x.lastModified)));
}
/** One repository: its facts and its GGUF model files at the commit read now. A model in several parts is one entry
 *  (its parts in order); picture readers and drafting helpers are counted, not offered. */
export async function repoFiles(repo, opts = {}) {
  if (!okRepo(repo)) throw Object.assign(new Error('That is not a Hugging Face model name.'), { code: 'bad', status: 400 });
  const info = await hubGet(`/api/models/${repo}?` + ['cardData', 'gated', 'sha', 'gguf', 'author', 'downloads', 'lastModified', 'tags'].map(x => 'expand[]=' + x).join('&'), opts);
  const sha = String(info?.sha || ''); if (!/^[0-9a-f]{40}$/.test(sha)) throw Object.assign(new Error('Hugging Face gave no commit for this model.'), { code: 'http' });
  const tree = await hubGet(`/api/models/${repo}/tree/${sha}?recursive=true`, opts);
  const files = (Array.isArray(tree) ? tree : []).filter(f => f?.type === 'file' && okPath(f.path) && Number.isSafeInteger(Number(f.size)) && Number(f.size) > 0)
    .map(f => ({ path: f.path, size: Number(f.size), sha256: /^[0-9a-f]{64}$/.test(String(f.lfs?.oid || '')) ? f.lfs.oid : null }));
  const helpers = files.filter(f => HELPER.test(f.path)).length;
  const groups = new Map();
  for (const f of files.filter(f => !HELPER.test(f.path))) {
    const m = PART.exec(f.path); const key = m ? m[1] + '|' + m[3] : f.path;
    if (!groups.has(key)) groups.set(key, { path: m ? f.path.replace(PART, (_, a, __, n) => `${a}-00001-of-${n}.gguf`) : f.path, parts: [], count: m ? Number(m[3]) : 1 });
    groups.get(key).parts.push({ ...f, n: m ? Number(m[2]) : 1 });
  }
  const models = [...groups.values()].filter(g => g.parts.length === g.count && g.count <= 16).map(g => {
    const parts = g.parts.sort((a, b) => a.n - b.n);
    return { path: g.path, name: clean(g.path.split('/').pop(), 120), size: parts.reduce((n, p) => n + p.size, 0), parts: parts.map(({ n, ...p }) => p), hashed: parts.every(p => p.sha256) };
  }).sort((a, b) => a.size - b.size);
  const g = info.gguf || {}; const arch = g.architecture ? clean(g.architecture, 40) : null;
  return { repo, sha, maker: clean(info.author || repo.split('/')[0], 60), name: clean(repo.split('/')[1], 100), licence: licenceOf(info), gated: gatedOf(info.gated),
    downloads: Number.isFinite(Number(info.downloads)) ? Number(info.downloads) : null, lastModified: dateOf(info.lastModified),
    arch, archKnown: arch ? KNOWN.has(arch) : null, ctxMax: Number.isSafeInteger(Number(g.context_length)) && Number(g.context_length) > 0 ? Number(g.context_length) : null,
    tools: typeof g.chat_template === 'string' ? /\btools?\b/.test(g.chat_template) : null, helpers, models };
}
export const engineRelease = ARCHES.release;
