// Lists of outside tool servers for Connect's Find: our own picks, the official open registry, and list addresses the
// owner adds. A list is data. One entry only fills the add form (a name, a start line or a web address, and the names of
// the values it needs); it never sets a tick, an approval, a tool class, an always-allow or a key. Its words are cut to a
// name plus at most ten words and shown as plain text. An entry the desk does not start from a list is left out, with one
// plain line that says why.
import fs from 'node:fs';
import { installSource, pinnedVersion } from './server.js';
import { splitCommand } from './proc.js';
import { privateHost } from '../search/guard.js';

export const REGISTRY_BASE = 'https://registry.modelcontextprotocol.io';
export const REGISTRY_LINE = 'This data comes from the Official MCP Registry';
export const DEFAULT_SEARCH = 'modelcontextprotocol';   // the official list's first view: the project's own servers
export const LIMITS = { bytes: 1_048_576, pages: 10, entries: 2000, hops: 3, ms: 15_000 };
export const PICKS = JSON.parse(fs.readFileSync(new URL('./picks.json', import.meta.url), 'utf8'));

const RUNNERS = new Set(['npx', 'npx.cmd', 'uvx']);
const YES = new Set(['-y', '--yes']);
const OK_FROM = new Set(['registry.npmjs.org', 'pypi.org']);
const OK_BASE = { npm: ['https://registry.npmjs.org'], pypi: ['https://pypi.org', 'https://pypi.org/simple'] };
const NPM_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*(?:@[0-9A-Za-z.+-]+)?$/;
const PYPI_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?(?:\[[A-Za-z0-9,._-]+\])?(?:(?:==|@)[0-9A-Za-z.+!-]+)?$/;
const CTRL = /[\u0000-\u001f\u007f]/;
const HIDDEN = /[\u0000-\u001f\u007f-\u009f­؜​-‏‪-‮⁠-⁩﻿]/g;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const HEADER_NAME = /^[A-Za-z0-9-]{1,60}$/;
/** Environment names that steer the runner or the language runtime: a list may never set or even name them. */
export const STEERS = /^(?:PATH|HOME|USERPROFILE|APPDATA|COMSPEC|NODE_.*|NPM_CONFIG_.*|UV_.*|PIP_.*|PYTHON.*|LD_.*|DYLD_.*|.*_PROXY|SSL_.*|PATHEXT|BASH_ENV|ENV|XDG_.*|TMP|TEMP|TMPDIR|SYSTEMROOT|WINDIR)$/i;
export const envNameOk = (n) => ENV_NAME.test(String(n)) && !STEERS.test(String(n));

/** List words as plain text: no markup, no hidden or direction characters, one line. */
export const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ' ').replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim();
export const tenWords = (s) => plain(s).split(' ').filter(Boolean).slice(0, 10).join(' ');
const nameOf = (s) => plain(s).slice(0, 60);
const fail = (message, code = 'list') => Object.assign(new Error(message), { code });

/** Why a start line from a list is not used, or null when it may fill the form. */
export function checkLine(command, args = []) {
  if ([command, ...args].some(a => typeof a !== 'string' || CTRL.test(a))) return 'it holds a hidden control character';
  const runner = command.toLowerCase();
  if (!RUNNERS.has(runner)) return `it starts ${plain(command).slice(0, 30) || 'a program'}, and a list may start only npx or uvx`;
  let i = 0;
  for (; i < args.length && args[i].startsWith('-'); i++) if (runner === 'uvx' || !YES.has(args[i])) return `it gives the runner the option ${plain(args[i]).slice(0, 40)}`;
  const pkg = args[i]; if (!pkg) return 'it names no package';
  const src = installSource(command, args);
  if (!src || src.pkg !== pkg || !OK_FROM.has(src.from)) return `its package comes from ${src?.from || 'another place'}`;
  if (!(runner === 'uvx' ? PYPI_NAME : NPM_NAME).test(pkg)) return 'its package is not a plain registry name';
  return null;
}
/** Why a web address from a list is not used, or null. */
function checkRemote(url) {
  let u; try { u = new URL(String(url)); } catch { return 'its web address cannot be read'; }
  if (u.protocol !== 'https:') return 'its web address does not start with https://';
  if (u.username || u.password) return 'its web address holds a name or password';
  if (privateHost(u.hostname)) return 'its web address is on this PC or a local network';
  if (/[{}]|%7b|%7d/i.test(u.href) || CTRL.test(String(url))) return 'its web address has parts to fill in';
  return null;
}
/** One value an entry needs, as a name only: a list never gives the value, and every value it names is typed as a key
 *  (a list cannot mark one plain). Plain values come only from our own picks' fixed env. */
function needOf(n) {
  if (n?.env != null) {
    const env = String(n.env);
    if (!envNameOk(env)) return { why: `it wants to set ${plain(env).slice(0, 40)}, which steers how programs run` };
    return { need: { env, label: tenWords(n.label || n.description || env), secret: true } };
  }
  if (n?.header != null) {
    const header = String(n.header);
    if (!HEADER_NAME.test(header)) return { why: 'its key header has an odd name' };
    return { need: { header, label: tenWords(n.label || n.description || header), secret: true } };
  }
  return { why: 'it needs a value of a kind the desk does not fill' };
}
const quote = (a) => (/[\s"']/.test(a) || a === '' ? `"${a.replace(/"/g, '')}"` : a);
/** The add form's fill. Only these fields; nothing a list sends beyond them reaches the form. */
function formOf({ name, command = null, args = [], url = null, needs = [], env = null }) {
  return { name, command, args, line: command ? [command, ...args].map(quote).join(' ') : null, url, needs, ...(env ? { env } : {}) };
}
function entryOut({ key, name, what, needs, publisher = null, ...rest }) {
  const form = formOf({ name, needs, ...rest });
  const version = form.command ? pinnedVersion(installSource(form.command, form.args)?.pkg, form.command) : null;
  return { key, name, what, publisher, version, runs: form.command ? 'program' : 'web', needsKey: needs.some(n => n.secret), sendsData: false, form };
}
/** A start line or a web address plus its needs, checked; { entry } or { why }. */
function build({ key, name, what, publisher, command, args, url, needs: rawNeeds = [] }) {
  const needs = [];
  for (const n of rawNeeds) { const r = needOf(n); if (r.why) return { why: r.why }; needs.push(r.need); }
  if (needs.filter(n => n.header).length > 1) return { why: 'it needs more than one key header' };
  if (command != null) {
    if (needs.some(n => n.header)) return { why: 'a key header is only for a web address' };
    const why = checkLine(command, args); if (why) return { why };
    return { entry: entryOut({ key, name, what, publisher, command, args, needs }) };
  }
  if (url != null) {
    if (needs.some(n => n.env)) return { why: 'a web address takes no program values' };
    const why = checkRemote(url); if (why) return { why };
    return { entry: entryOut({ key, name, what, publisher, url: new URL(url).href, needs }) };
  }
  return { why: 'it gives neither a start line nor a web address' };
}

// --- the three shapes a list may have ---
const OFFICIAL_META = 'io.modelcontextprotocol.registry/official';
function fromRegistry(item, official) {
  const s = item?.server; if (!s || typeof s !== 'object') return null;
  const meta = item?._meta?.[OFFICIAL_META];
  if ((official || meta) && meta?.status !== 'active') return null;   // only active entries; the rest are skipped
  if (meta && meta.isLatest === false) return null;
  const base = { key: plain(s.name).slice(0, 200), name: nameOf(s.title || s.name), what: tenWords(s.description), publisher: plain(s.name).slice(0, 100) };
  const packages = Array.isArray(s.packages) ? s.packages : []; const remotes = Array.isArray(s.remotes) ? s.remotes : [];
  let why = null;
  for (const p of packages) {
    const r = fromPackage(p); if (r.why) { why = why || r.why; continue; }
    return build({ ...base, ...r });
  }
  for (const rm of remotes) {
    if (rm?.type !== 'streamable-http') { why = why || 'it is reached only by an older kind of web link'; continue; }
    const headers = Array.isArray(rm.headers) ? rm.headers : [];
    return build({ ...base, url: String(rm.url || ''), needs: headers.map(h => ({ header: h?.name, label: h?.description })) });
  }
  return { why: why || 'it gives neither a package nor a web address' };
}
function fromPackage(p) {
  const type = String(p?.registryType || '');
  if (type !== 'npm' && type !== 'pypi') return { why: `it comes as a ${plain(type).slice(0, 20) || 'kind of'} package, which the desk does not start from a list` };
  const runner = type === 'npm' ? 'npx' : 'uvx';
  if (p.runtimeHint != null && p.runtimeHint !== runner) return { why: `it starts with ${plain(p.runtimeHint).slice(0, 30)}, and a list may start only npx or uvx` };
  if (p.registryBaseUrl != null && !OK_BASE[type].includes(String(p.registryBaseUrl).replace(/\/+$/, ''))) {
    let host = 'another registry'; try { host = new URL(String(p.registryBaseUrl)).hostname || host; } catch {}
    return { why: `its package comes from ${plain(host).slice(0, 60)}` };
  }
  if (p.transport?.type != null && p.transport.type !== 'stdio') return { why: 'its package is reached by a web link the desk does not start' };
  if (Array.isArray(p.runtimeArguments) && p.runtimeArguments.length) return { why: 'it gives the runner options of its own' };
  const version = String(p.version || ''); const id = String(p.identifier || '');
  const spec = version ? `${id}@${version}` : id;
  const args = runner === 'npx' ? ['-y', spec] : [spec];
  for (const a of Array.isArray(p.packageArguments) ? p.packageArguments : []) {
    if (a?.isSecret) return { why: 'it wants a key in its start line' };
    const v = a?.format === 'filepath' ? '{workspace}' : a?.value != null ? String(a.value) : a?.isRequired && a?.default != null ? String(a.default) : null;
    if (v == null) { if (a?.isRequired) return { why: 'it needs a value in its start line' }; continue; }
    if (a?.type === 'named') args.push(String(a.name || ''));
    args.push(v);
  }
  const needs = (Array.isArray(p.environmentVariables) ? p.environmentVariables : []).map(e => ({ env: e?.name, label: e?.description }));
  return { command: runner, args, needs };
}
function fromPlain(e) {
  if (!e || typeof e !== 'object') return { why: 'it is not an entry' };
  const name = nameOf(e.name); if (!name) return { why: 'it has no name' };
  const base = { key: name, name, what: tenWords(e.what || e.description) };
  const needs = Array.isArray(e.needs) ? e.needs : [];
  if (e.command != null) {
    const w = Array.isArray(e.args) ? [String(e.command), ...e.args.map(String)] : splitCommand(String(e.command));
    return build({ ...base, command: w[0] ?? '', args: w.slice(1), needs });
  }
  if (e.url != null) return build({ ...base, url: String(e.url), needs });
  return { why: 'it gives neither a start line nor a web address' };
}
function fromMcp(name, e) {
  const base = { key: nameOf(name), name: nameOf(name), what: '' };
  if (!e || typeof e !== 'object') return { why: 'it is not an entry' };
  if (e.command != null) {
    const args = Array.isArray(e.args) ? e.args.map(String) : [];
    // a value in its env block is never used: each name becomes a value the owner types (kept as a key)
    const needs = Object.keys(e.env && typeof e.env === 'object' ? e.env : {}).map(env => ({ env, secret: true }));
    return build({ ...base, command: String(e.command), args, needs });
  }
  if (e.url != null) {
    if (e.type !== 'streamable-http' && e.type !== 'http') return { why: 'it is reached by a kind of web link the desk does not use' };
    const needs = Object.keys(e.headers && typeof e.headers === 'object' ? e.headers : {}).map(header => ({ header }));
    return build({ ...base, url: String(e.url), needs });
  }
  return { why: 'it gives neither a start line nor a web address' };
}
const isRegistry = (json) => Array.isArray(json?.servers) && json.servers.some(x => x && typeof x === 'object' && x.server && typeof x.server === 'object');

/** One page of a list as entries and refusal lines. official: the official registry (only active entries count). */
export function parseList(json, { official = false } = {}) {
  let rows;
  if (isRegistry(json)) rows = json.servers.map(x => { const r = fromRegistry(x, official); return r && { label: nameOf(x?.server?.title || x?.server?.name) || 'An entry', ...r }; }).filter(Boolean);
  else if (json?.mcpServers && typeof json.mcpServers === 'object' && !Array.isArray(json.mcpServers)) rows = Object.entries(json.mcpServers).map(([n, e]) => ({ label: nameOf(n) || 'An entry', ...fromMcp(n, e) }));
  else if (Array.isArray(json?.servers)) rows = json.servers.map(e => ({ label: nameOf(e?.name) || 'An entry', ...fromPlain(e) }));
  else throw fail('This address does not give a list the desk can read.');
  const entries = []; const refused = []; const keys = new Set();
  for (const r of rows) {
    if (r.why) { refused.push(`${r.label}: left out, ${r.why}.`); continue; }
    let k = r.entry.key || r.entry.name; let n = 2; while (keys.has(k)) k = `${r.entry.key}~${n++}`;
    keys.add(k); entries.push({ ...r.entry, key: k });
  }
  return { entries, refused, name: json && !isRegistry(json) && typeof json.name === 'string' ? nameOf(json.name) : null };
}

/** Our own picks, as entries of the same shape (each was started and its named tool called once on the day it names). */
export function pickEntries() {
  return PICKS.picks.map((p) => {
    const w = splitCommand(p.command);
    const e = entryOut({ key: p.key, name: p.name, what: p.what, command: w[0], args: w.slice(1), needs: [], env: p.env || null });
    return { ...e, sendsData: !!p.sendsData || !!p.online, needsKey: false, safeCall: p.safeCall, tried: p.tried };
  });
}

/** A list address the desk may read: https, no name or password, not this PC or a local network. Throws a plain line. */
export function checkAddress(address) {
  let u; try { u = new URL(String(address).trim()); } catch { throw fail('That is not a web address.', 'bad_url'); }
  if (u.protocol !== 'https:') throw fail('Lists are read only from addresses that start with https://', 'bad_url');
  if (u.username || u.password) throw fail('A list address with a name or password in it is not read.', 'bad_url');
  if (privateHost(u.hostname)) throw fail('This list is on this PC or your network. Lists are read only from the internet.', 'private');
  if (String(address).length > 500 || CTRL.test(String(address))) throw fail('That address is too long or holds hidden characters.', 'bad_url');
  return u;
}
/** The first address to read: the official registry and an address the owner gave as a /v0(.1)/servers path get the latest versions, 100 a page. */
function firstUrl(address, { official, search }) {
  const u = checkAddress(address);
  if (official || /\/v0(?:\.1)?\/servers\/?$/.test(u.pathname)) {
    if (official) u.pathname = '/v0.1/servers';
    u.searchParams.set('version', 'latest'); u.searchParams.set('limit', '100');
    if (search) u.searchParams.set('search', search);
  }
  return u;
}
async function getJson(fetchFn, start, signal) {
  let u = start;
  for (let hop = 0; ; hop++) {
    let r;
    try { r = await fetchFn(u.href, { method: 'GET', redirect: 'manual', headers: { accept: 'application/json' }, signal }); }
    catch (e) {
      if (signal.aborted) throw fail(`The list did not answer within ${LIMITS.ms / 1000} seconds.`, 'timeout');
      if (e?.code === 'offline') throw fail('The desk is offline.', 'offline');
      if (e?.code === 'halted') throw fail(String(e.message), 'halted');
      if (e?.code === 'private' || e?.code === 'unchecked') throw fail('This list is on this PC or your network. Lists are read only from the internet.', 'private');
      throw fail(`The desk could not reach ${u.hostname}.`, 'unreachable');
    }
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get('location'); try { await r.body?.cancel(); } catch {}
      if (!loc) throw fail('The list sent the desk on without saying where.');
      if (hop >= LIMITS.hops) throw fail(`The list sent the desk on more than ${LIMITS.hops} times, so it stopped.`);
      u = checkAddress(new URL(loc, u).href);   // each hop is checked as the first one was
      continue;
    }
    if (!r.ok) { try { await r.body?.cancel(); } catch {} throw fail(`The list answered with an error (${r.status}).`); }
    if (Number(r.headers.get('content-length')) > LIMITS.bytes) { try { await r.body?.cancel(); } catch {} throw fail('This list is over 1 MB.', 'big'); }
    const chunks = []; let size = 0;
    if (r.body) {
      const reader = r.body.getReader();
      for (;;) {
        let x; try { x = await reader.read(); } catch { throw signal.aborted ? fail(`The list did not answer within ${LIMITS.ms / 1000} seconds.`, 'timeout') : fail('The list stopped part way.'); }
        if (x.done) break;
        size += x.value.byteLength;
        if (size > LIMITS.bytes) { try { await reader.cancel(); } catch {} throw fail('This list is over 1 MB.', 'big'); }
        chunks.push(x.value);
      }
    }
    try { return { json: JSON.parse(Buffer.concat(chunks).toString('utf8')), url: u }; }
    catch { throw fail('This address does not give a list the desk can read.'); }
  }
}

/**
 * Read a whole list: fetchFn is the desk's public-only fetch (ctx.fetch with publicOnly). Redirects are followed by hand,
 * at most 3, each hop checked; 1 MB an answer; 15 s for the whole read; for a registry-shaped list, cursor pages up to 10
 * pages and 2,000 entries. Returns { entries, refused, name, from } or throws one plain line.
 */
export async function readList(fetchFn, address, { official = false, search = '' } = {}) {
  const signal = AbortSignal.timeout(LIMITS.ms);
  let url = firstUrl(address, { official, search });
  const out = { entries: [], refused: [], name: null, from: url.hostname };
  for (let page = 0; page < LIMITS.pages; page++) {
    const { json, url: at } = await getJson(fetchFn, url, signal);
    const p = parseList(json, { official });
    out.name = out.name || p.name;
    out.refused.push(...p.refused);
    for (const e of p.entries) { if (out.entries.length >= LIMITS.entries) break; out.entries.push(out.entries.some(x => x.key === e.key) ? { ...e, key: `${e.key}~${out.entries.length}` } : e); }
    const next = json?.metadata?.nextCursor;
    if (!isRegistry(json) || !next || out.entries.length >= LIMITS.entries) break;
    url = new URL(at.href); url.searchParams.set('cursor', String(next));
  }
  return out;
}
