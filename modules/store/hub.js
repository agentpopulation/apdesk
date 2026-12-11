// Browse skills: lists of skills in the SKILL.md format (agentskills.io) from public sources, read as outside content.
// Pure helpers and the reading of the lists; the routes are in hub-routes.js. Nothing here adds, runs or saves a skill:
// a list is only listed, and a skill's text is only read when the owner presses "Read and check".
// Names, descriptions, file names and texts that come from a source are data: cleaned for the screen, never followed,
// and never used as a path unless they pass safeRel (no "..", no absolute path, no drive, no backslash).
import crypto from 'node:crypto';
import { stripHidden } from '../../app/core/module-check/files.mjs';
import { parseSkill } from '../../app/core/module-check/skill.mjs';

/** The makers' own public repositories, on from the start (the same ones Hermes Agent's Skills Hub treats as trusted). */
export const TRUSTED = [
  { id: 'gh-openai-skills', kind: 'github', repo: 'openai/skills' },
  { id: 'gh-anthropics-skills', kind: 'github', repo: 'anthropics/skills' },
  { id: 'gh-huggingface-skills', kind: 'github', repo: 'huggingface/skills' },
  { id: 'gh-nvidia-skills', kind: 'github', repo: 'NVIDIA/skills' },
].map((s) => ({ ...s, trusted: true }));

/** The sentence on the community switch, with its source and the day it was read (corrected against the page itself). */
export const COMMUNITY_WARNING = {
  text: 'Security firms reported harmful skills on a public skills hub in 2026; one of them, Bitdefender, found that about 17% of the skills it analysed there in the hub\'s first weeks carried harmful code (Unit 42, Palo Alto Networks, 23 June 2026, citing Bitdefender).',
  source: 'https://unit42.paloaltonetworks.com/openclaw-ai-supply-chain-risk/',
  read: '2026-12-08',
  decision: 'This is your decision.',
};
export const NOT_TRIED = 'You choose which agents use it';
export const DAY = 24 * 3600 * 1000;
export const API = 'https://api.github.com';
export const RAW = 'https://raw.githubusercontent.com';
const MAX_PER_SOURCE = 200;
/** File names kept per skill (names only: they cost little). Past this the skill is refused, never checked on part of its names. */
export const MAX_NAMES = 5000;
const TEXT_FILE = /\.(md|txt|json|ya?ml|csv)$/i;

/** Text from outside, fit for the screen: hidden and control characters out, one line (or kept lines), cut to max. */
export function cleanText(s, max = 300, { lines = false } = {}) {
  let t = stripHidden(String(s ?? '')).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, '');
  t = lines ? t.replace(/\n{3,}/g, '\n\n').trim() : t.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

/** A relative path from a list, or null: forward slashes only, no "..", ".", empty part, drive, colon or leading slash. */
export function safeRel(rel) {
  const s = String(rel ?? '');
  if (!s || s.length > 300 || /[\\:\u0000-\u001F]/.test(s) || s.startsWith('/')) return null;
  const parts = s.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return null;
  return s;
}
const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** The name of a skill as a folder name (the agentskills.io rule: lowercase letters, digits, single hyphens, 1 to 64). */
export const okName = (n) => typeof n === 'string' && n.length <= 64 && SKILL_NAME.test(n);
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
export const okRepo = (r) => REPO.test(String(r || '')) && !String(r).split('/')[1].startsWith('.');

/** The git blob id of a text: the same id GitHub's list gives for a file, so a changed file is seen without the API. */
export const blobSha = (text) => { const b = Buffer.isBuffer(text) ? text : Buffer.from(String(text), 'utf8'); return crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); };

/** What the owner typed as a community source -> { kind, label, ... } or { error } in plain words. */
export function parseAddress(input) {
  const s = String(input ?? '').trim();
  if (!s) return { error: 'Type a GitHub repository (owner/name) or an address that starts with https://.' };
  if (okRepo(s)) return { kind: 'github', repo: s, label: s };
  let u; try { u = new URL(s); } catch { return { error: 'That is not a GitHub repository (owner/name) or a web address.' }; }
  if (u.protocol !== 'https:') return { error: 'Only addresses that start with https:// are read.' };
  if (u.username || u.password) return { error: 'An address with a name or password in it is not read.' };
  if (u.port) return { error: 'Only addresses on the usual web port are read.' };
  if (u.hostname === 'github.com') {
    const p = u.pathname.split('/').filter(Boolean);
    if (p.length === 2 && okRepo(p.join('/'))) return { kind: 'github', repo: p.join('/'), label: p.join('/') };
    return { error: 'For GitHub, type the repository itself: github.com/owner/name.' };
  }
  if (/\/SKILL\.md$/.test(u.pathname)) return { kind: 'url', url: u.origin + u.pathname, label: u.hostname + u.pathname };
  const base = (u.origin + u.pathname).replace(/\/+$/, '').replace(/\/\.well-known\/skills(\/index\.json)?$/, '');
  return { kind: 'well-known', base, label: base.replace(/^https:\/\//, '') };
}

/** GitHub's tree (GET /repos/{o}/{r}/git/trees/{branch}?recursive=1) -> the skills in it, each with its files. */
export function skillsFromTree(tree) {
  const blobs = (Array.isArray(tree?.tree) ? tree.tree : []).filter((x) => x && x.type === 'blob' && safeRel(x.path));
  const dirs = blobs.filter((x) => x.path === 'SKILL.md' || x.path.endsWith('/SKILL.md')).map((x) => ({ dir: x.path.slice(0, -'SKILL.md'.length).replace(/\/$/, ''), sha: String(x.sha || ''), size: Number(x.size) || 0 }));
  const owner = (p) => dirs.filter((d) => !d.dir || p.startsWith(d.dir + '/')).sort((a, b) => b.dir.length - a.dir.length)[0];
  return dirs.slice(0, MAX_PER_SOURCE).map((d) => {
    const all = blobs.filter((x) => x.path !== (d.dir ? d.dir + '/SKILL.md' : 'SKILL.md') && owner(x.path) === d).map((x) => ({ rel: d.dir ? x.path.slice(d.dir.length + 1) : x.path, size: Number(x.size) || 0 }));
    return { key: d.dir || '.', dir: d.dir, name: cleanText(d.dir.split('/').pop() || 'skill', 64), sha: d.sha, size: d.size, files: all.slice(0, MAX_NAMES), ...(all.length > MAX_NAMES ? { fileCount: all.length } : {}) };
  });
}

/** A site's /.well-known/skills/index.json ({ skills: [{ name, description, files }] }) -> skills whose name and files are safe. */
export function wellKnownSkills(json) {
  const out = [];
  for (const s of (Array.isArray(json?.skills) ? json.skills : []).slice(0, MAX_PER_SOURCE)) {
    if (!okName(s?.name)) continue;
    const files = (Array.isArray(s.files) ? s.files : ['SKILL.md']).map(safeRel).filter(Boolean);
    if (!files.includes('SKILL.md')) continue;
    const others = files.filter((f) => f !== 'SKILL.md');
    out.push({ key: s.name, dir: s.name, name: s.name, description: cleanText(s.description, 300), files: others.slice(0, MAX_NAMES).map((rel) => ({ rel, size: null })), ...(others.length > MAX_NAMES ? { fileCount: others.length } : {}) });
  }
  return out;
}

/** GitHub's answer when the allowance of calls is used up -> { limited, resetAt } (resetAt an ISO time, shown in the owner's zone). */
export function rateLimit(res) {
  const left = res?.headers?.get?.('x-ratelimit-remaining');
  const reset = Number(res?.headers?.get?.('x-ratelimit-reset'));
  const limited = (res?.status === 403 || res?.status === 429) && (left === '0' || res.status === 429);
  return { limited, resetAt: limited && reset ? new Date(reset * 1000).toISOString() : null };
}

/** A line by line comparison of two texts, in plain words. */
export function plainDiff(a, b) {
  const x = String(a ?? '').split('\n'); const y = String(b ?? '').split('\n');
  const n = x.length; const m = y.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const added = []; const removed = [];
  let i = 0; let j = 0;
  while (i < n && j < m) { if (x[i] === y[j]) { i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) removed.push(x[i++]); else added.push(y[j++]); }
  while (i < n) removed.push(x[i++]); while (j < m) added.push(y[j++]);
  const keep = (l) => l.filter((t) => t.trim()).map((t) => cleanText(t, 200));
  const A = keep(added); const R = keep(removed);
  const words = !A.length && !R.length ? 'The text is the same.' : [A.length ? `${A.length} line${A.length === 1 ? '' : 's'} added` : null, R.length ? `${R.length} line${R.length === 1 ? '' : 's'} taken out` : null].filter(Boolean).join(' and ') + '.';
  return { added: A.slice(0, 60), removed: R.slice(0, 60), words };
}

/** A source as the page shows it: its name, kind, licence, the maker's own words and when its list was read. */
export function sourceLabel(src) {
  if (src.kind === 'github') return { name: src.repo, where: 'GitHub', url: 'https://github.com/' + src.repo };
  if (src.kind === 'url') return { name: src.label, where: 'one SKILL.md on the web', url: src.url };
  return { name: src.label, where: 'a site that lists its skills', url: src.base + '/.well-known/skills/index.json' };
}

/** An answer the desk will not read: its body is cancelled so the connection closes now, not at the timeout. */
const drop = async (r) => { try { await r.body?.cancel(); } catch {} };

/** A typed failure with a plain line for the page (no address, no key, no folder). */
const fail = (line, code = 'source') => Object.assign(new Error(line), { code, line });

/**
 * At most cap bytes of a response body, counted after unpacking; the stream is closed as soon as the cap is reached.
 * refuse: past the cap is a 'big' failure; otherwise the first cap bytes are kept (a header read from a source that
 * sends the whole file for a part).
 */
export async function capped(r, cap, refuse = true) {
  if (!r.body) return Buffer.alloc(0);
  const rd = r.body.getReader();
  const parts = []; let n = 0;
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      parts.push(value); n += value.byteLength;
      if (n > cap) {
        try { await rd.cancel(); } catch {}
        if (refuse) throw fail('The file is larger than a skill holds, so it was not read.', 'big');
        return Buffer.concat(parts).subarray(0, cap);
      }
    }
  } finally { try { rd.releaseLock(); } catch {} }
  return Buffer.concat(parts);
}

/** get, following up to three moves (301 to 308) to https addresses; each hop goes through get again, so its checks hold. */
export function followMoves(get) {
  return async (url, init = {}) => {
    let at = String(url);
    for (let hop = 0; hop < 4; hop++) {
      const r = await get(at, init);
      if (![301, 302, 303, 307, 308].includes(r.status)) return r;
      const to = r.headers?.get?.('location');
      if (!to || hop === 3) return r;
      let next; try { next = new URL(to, at); } catch { return r; }
      if (next.protocol !== 'https:' || next.username || next.password) throw fail('The source moved to an address that is not https, so the desk did not follow it.');
      try { await r.body?.cancel?.(); } catch {}
      at = next.href;
    }
  };
}

/**
 * The reader of the lists. get(url, init) is the desk's fetch for this source (GitHub's hosts, or a public-only fetch for
 * an address the owner typed). token() gives the optional GitHub token or null; it goes into a header only.
 */
export function makeReader({ get, token = () => null }) {
  const gh = async (p) => {
    const t = token();
    const r = await get(API + p, { headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(t ? { authorization: `Bearer ${t}` } : {}) }, signal: AbortSignal.timeout(20000) });
    const lim = rateLimit(r);
    if (lim.limited || !r.ok) await drop(r);
    if (lim.limited) throw Object.assign(fail('limit', 'limit'), { resetAt: lim.resetAt });
    if (r.status === 404) throw fail('GitHub says there is no such repository, or it is private.', 'missing');
    if (!r.ok) throw fail(`GitHub did not answer the list (it said ${r.status}).`);
    return r.json();
  };
  /** A file's bytes and its text. A part (range) keeps only its first bytes, however much the source sends; a whole file
   *  is refused past max bytes. The body is read piece by piece after unpacking, and the stream is closed at the cap. */
  const raw = async (url, { range = null, max = 512 * 1024 } = {}) => {
    const r = await get(url, { headers: range ? { range: `bytes=0-${range - 1}` } : {}, signal: AbortSignal.timeout(20000) });
    if (r.status === 404) { await drop(r); throw fail('The file is not at the source any more.', 'missing'); }
    if (!r.ok && r.status !== 206) { await drop(r); throw fail(`The source did not send the file (it said ${r.status}).`); }
    const len = Number(r.headers?.get?.('content-length'));
    if (len > (range ? 1024 * 1024 : max)) await drop(r);
    if (len > (range ? 1024 * 1024 : max)) throw fail('The file is larger than a skill holds, so it was not read.', 'big');   // a source that sends the whole file for a part
    const bytes = await capped(r, range || max, !range);
    return { bytes, text: new TextDecoder('utf-8').decode(bytes) };
  };
  const text = async (url, opts) => (await raw(url, opts)).text;
  const rawUrl = (src, branch, rel) => `${RAW}/${src.repo}/${encodeURIComponent(branch)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
  const fileUrl = (src, list, sk, rel) => {
    const full = sk.dir ? sk.dir + '/' + rel : rel;
    if (!safeRel(full)) throw fail('A file name in that skill is not safe to use, so it was not read.', 'path');
    if (src.kind === 'github') return rawUrl(src, list.branch, full);
    if (src.kind === 'url') return src.url;
    return `${src.base}/.well-known/skills/${full.split('/').map(encodeURIComponent).join('/')}`;
  };
  /** Each skill's header (first 4 KB), a few at a time: its own name and its own words about when to use it. */
  async function headers(src, list) {
    let i = 0;
    const one = async () => { while (i < list.skills.length) { const sk = list.skills[i++]; try { const p = parseSkill(await text(fileUrl(src, list, sk, 'SKILL.md'), { range: 4096 })); sk.title = cleanText(p.head.name || sk.name, 80); sk.description = cleanText(p.head.description || '', 300); sk.licence = p.head.license ? cleanText(p.head.license, 120) : null; } catch { sk.description = sk.description || ''; } } };
    await Promise.all(Array.from({ length: 6 }, one));
  }
  return {
    fileUrl,
    text,
    raw,
    /** Read one source's list now. -> { readAt, licence, words, branch, truncated, skills } */
    async list(src) {
      const readAt = new Date().toISOString();
      if (src.kind === 'github') {
        const repo = await gh(`/repos/${src.repo}`);
        const branch = String(repo?.default_branch || 'main');
        if (!safeRel(branch)) throw fail('GitHub named a branch the desk cannot use.');
        const tree = await gh(`/repos/${src.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
        const lic = repo?.license;
        const skills = skillsFromTree(tree);
        const list = { readAt, branch, truncated: !!tree?.truncated, capped: (Array.isArray(tree?.tree) ? tree.tree : []).filter((x) => x?.type === 'blob' && /(^|\/)SKILL\.md$/.test(String(x.path))).length > skills.length, words: repo?.description ? cleanText(repo.description, 300) : null, archived: !!repo?.archived,
          licence: lic?.spdx_id && lic.spdx_id !== 'NOASSERTION' ? cleanText(lic.spdx_id, 60) : lic?.name ? cleanText(lic.name, 80) : null, skills };
        await headers(src, list);
        return list;
      }
      if (src.kind === 'url') {
        const p = parseSkill(await text(src.url, { range: 4096 }));
        const name = cleanText(p.head.name || src.url.split('/').slice(-2, -1)[0] || 'skill', 64);
        return { readAt, licence: null, words: null, skills: [{ key: '.', dir: '', name, title: cleanText(p.head.name || name, 80), description: cleanText(p.head.description || '', 300), licence: p.head.license ? cleanText(p.head.license, 120) : null, files: [] }] };
      }
      const r = await get(src.base + '/.well-known/skills/index.json', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) await drop(r);
      if (!r.ok) throw fail(r.status === 404 ? 'That site does not publish a list of skills (/.well-known/skills/index.json).' : `The site did not send its list (it said ${r.status}).`, r.status === 404 ? 'missing' : 'source');
      let body; try { body = await capped(r, 2 * 1024 * 1024); } catch (e) { if (e.code === 'big') throw fail('The site\'s list of skills is larger than the desk reads, so it was not read.', 'big'); throw e; }
      let json; try { json = JSON.parse(new TextDecoder('utf-8').decode(body)); } catch { throw fail('The site\'s list of skills could not be read.'); }
      const skills = wellKnownSkills(json).map((s) => ({ ...s, title: s.name }));
      return { readAt, licence: null, words: null, skills };
    },
    /** The files of one skill as the checker needs them: SKILL.md and small text files read; other files named only. */
    async files(src, list, sk) {
      const md = await raw(fileUrl(src, list, sk, 'SKILL.md'));
      const sha = blobSha(md.bytes);   // over the bytes, as GitHub's list gives it (a byte-order mark included)
      const out = [{ rel: 'SKILL.md', text: md.text }];
      let budget = 512 * 1024 - md.text.length;
      for (const f of sk.files || []) {
        if (!safeRel(f.rel)) continue;
        const read = TEXT_FILE.test(f.rel) && (f.size == null || f.size <= 256 * 1024) && budget > 0 && out.filter((x) => x.text).length < 20;
        let t = '';
        if (read) { try { t = await text(fileUrl(src, list, sk, f.rel), { max: 256 * 1024 }); budget -= t.length; } catch { t = ''; } }
        out.push({ rel: f.rel, text: t, read: !!t });
      }
      return { raw: md.text, sha, files: out };
    },
  };
}
