// Repo tools for the Code module: the PC's own git (never installed by the desk), run so that nothing in a repo can start a
// program: no hooks, no fsmonitor, no pager or editor, no external diff or textconv, only the https and ssh transports, and a
// repo whose own config holds any key outside a short list is refused before git reads its files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { findOnPath } from './apps.js';
import { runChild } from './sandbox.js';

export const NO_GIT = 'Git is not on this PC.';
export const DIFF_CUT = 200_000;
// Local config keys a repo may hold. Everything else (filter, textconv, sshCommand, pager, editor, credential, include,
// alias, submodule, uploadpack, receivepack, hooksPath, fsmonitor, gpg, ...) makes the desk refuse the repo.
const ALLOWED = [/^core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|safecrlf|eol)$/,
  /^remote\.[^.]+(\..+)?\.(url|pushurl|fetch)$/, /^branch\.[^.]+(\..+)?\.(remote|merge|rebase)$/, /^user\.(name|email)$/, /^init\.defaultbranch$/,
  /^pull\.(rebase|ff)$/, /^extensions\.objectformat$/];
export const configAllowed = (key) => ALLOWED.some((re) => re.test(String(key).toLowerCase()));

// Tests only, set in code: extra transports (a bare repo on disk is the stand-in remote).
export const repoHooks = { protocols: [] };

let emptyHooks = null;
/** An empty folder of the desk's own for core.hooksPath. */
function hooksDir() {
  if (emptyHooks && fs.existsSync(emptyHooks) && !fs.readdirSync(emptyHooks).length) return emptyHooks;
  emptyHooks = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-nohooks-'));
  return emptyHooks;
}
export const gitPath = () => findOnPath('git');

/** The words every git call starts with, and its environment (no GIT_* from the desk, no prompts). */
export function hardened(dir) {
  const pre = ['--no-pager', '--no-optional-locks', '-c', `core.hooksPath=${hooksDir()}`, '-c', 'core.fsmonitor=false', '-c', 'core.pager=cat', '-c', 'core.editor=:',
    '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always', '-c', 'protocol.ssh.allow=always', ...repoHooks.protocols.flatMap((p) => ['-c', `protocol.${p}.allow=always`]),
    '-c', 'credential.interactive=false'];
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k)) env[k] = v;
  Object.assign(env, { GIT_DIR: path.join(dir, '.git'), GIT_WORK_TREE: dir, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', PAGER: 'cat', GIT_EDITOR: ':', GIT_ASKPASS: '', SSH_ASKPASS: '', GIT_OPTIONAL_LOCKS: '0', LANG: 'C.UTF-8' });
  return { pre, env };
}

/** One git call in a checked repo folder. Resolves { code, out, err }; never throws for git's own failure. */
export async function git(dir, args, { input = null, timeoutMs = 30_000, signal, track, maxOutputBytes = 2_000_000 } = {}) {
  const cmd = gitPath(); if (!cmd) throw Object.assign(new Error(NO_GIT), { status: 409 });
  const { pre, env } = hardened(dir);
  const r = await runChild({ cmd, args: [...pre, ...args], cwd: dir, env, timeoutMs, signal, track, input, maxOutputBytes });
  return { code: r.exitCode, out: r.stdout, err: r.stderr, timedOut: r.timedOut, truncated: r.truncated, stopped: r.stopped, error: r.error };
}
const must = async (dir, args, o) => { const r = await git(dir, args, o); if (r.code !== 0) throw Object.assign(new Error(plainGitError(r)), { status: 409 }); return r.out; };
const plainGitError = (r) => r.error || r.timedOut && 'Git took too long.' || String(r.err || '').trim().split('\n').filter(Boolean).pop() || 'Git failed.';

/**
 * The repo check, before any git call reads the work tree: the folder holds its own .git folder (git never walks up to
 * another repo), and its config has only keys from the short list. Read with --no-includes, so nothing else is opened.
 */
export async function checkRepo(dir) {
  let st; try { st = fs.lstatSync(path.join(dir, '.git')); } catch { throw Object.assign(new Error('This folder is not a Git repo. Choose the folder that holds .git.'), { status: 400 }); }
  const elsewhere = () => Object.assign(new Error('This repo keeps its Git data elsewhere, so the desk does not open it.'), { status: 409 });
  if (!st.isDirectory()) throw elsewhere();
  // commondir makes git load another folder's config (and its filters); such a repo is refused like a .git file
  try { fs.lstatSync(path.join(dir, '.git', 'commondir')); throw elsewhere(); } catch (e) { if (e.status) throw e; }
  const cfg = path.join(dir, '.git', 'config');
  if (!fs.existsSync(cfg)) return { keys: [] };
  const r = await git(dir, ['config', '--file', cfg, '--no-includes', '--list', '--name-only']);
  if (r.code !== 0) throw Object.assign(new Error('This repo’s config could not be read, so the desk does not open it.'), { status: 409 });
  const keys = r.out.split('\n').map((x) => x.trim()).filter(Boolean);
  const bad = [...new Set(keys.filter((k) => !configAllowed(k)))];
  if (bad.length) throw Object.assign(new Error(`This repo’s own settings can start programs (${bad.slice(0, 4).join(', ')}), so the desk does not open it.`), { status: 409, code: 'repo_config', keys: bad });
  return { keys };
}

/** git status --porcelain=v2 -z, parsed. */
export function parseStatus(text) {
  const out = { branch: null, upstream: null, ahead: 0, behind: 0, files: [] };
  const parts = String(text).split('\0');
  for (let i = 0; i < parts.length; i++) {
    const l = parts[i]; if (!l) continue;
    if (l.startsWith('# branch.head ')) out.branch = l.slice(14) === '(detached)' ? null : l.slice(14);
    else if (l.startsWith('# branch.upstream ')) out.upstream = l.slice(18);
    else if (l.startsWith('# branch.ab ')) { const m = l.match(/\+(\d+) -(\d+)/); if (m) { out.ahead = Number(m[1]); out.behind = Number(m[2]); } }
    else if (l[0] === '1') { const f = l.split(' '); out.files.push({ path: f.slice(8).join(' '), staged: f[1][0] !== '.', changed: f[1][1] !== '.', kind: kindOf(f[1]) }); }
    else if (l[0] === '2') { const f = l.split(' '); out.files.push({ path: f.slice(9).join(' '), from: parts[++i], staged: f[1][0] !== '.', changed: f[1][1] !== '.', kind: 'renamed' }); }
    else if (l[0] === 'u') { const f = l.split(' '); out.files.push({ path: f.slice(10).join(' '), staged: false, changed: true, kind: 'conflict' }); }
    else if (l[0] === '?') out.files.push({ path: l.slice(2), staged: false, changed: true, kind: 'new' });
  }
  return out;
}
const kindOf = (xy) => (xy.includes('D') ? 'deleted' : xy.includes('A') ? 'added' : 'changed');

export async function status(dir) {
  await checkRepo(dir);
  return parseStatus(await must(dir, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']));
}

/** The diff, per file, cut at DIFF_CUT with a plain line. staged: the index against HEAD. */
export async function diff(dir, { staged = false, files = [] } = {}) {
  await checkRepo(dir);
  const text = await must(dir, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', ...(staged ? ['--cached'] : []), '--', ...files.map(safePath)], { maxOutputBytes: DIFF_CUT * 4 });
  return splitDiff(text);
}
export function splitDiff(text) {
  const bytes = Buffer.byteLength(text); const cut = bytes > DIFF_CUT;
  const kept = cut ? Buffer.from(text).subarray(0, DIFF_CUT).toString('utf8') : text;
  const files = kept.split(/^(?=diff --git )/m).filter((x) => x.startsWith('diff --git ')).map((d) => ({ path: (d.match(/^diff --git a\/(.*?) b\//) || [])[1] || '', diff: d }));
  return { files, bytes, cut, ...(cut ? { note: `The diff is ${Math.round(bytes / 1000)} KB; the first ${DIFF_CUT / 1000} KB show here.` } : {}) };
}
/** A path inside the repo as git takes it: relative, no '..', not read as an option. */
export function safePath(p) {
  p = String(p || '').replace(/\\/g, '/');
  if (!p || p.startsWith('-') || p.startsWith('/') || /^[a-z]:/i.test(p) || p.split('/').includes('..') || p.startsWith(':')) throw Object.assign(new Error('A file name is not a plain path in this repo.'), { status: 400 });
  return p;
}
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

/** What a commit would hold: the staged diff and its files. Large diffs are left out and named by size and hash. */
export async function stagedPayload(dir, rel, message) {
  const text = await must(dir, ['diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-color'], { maxOutputBytes: 50_000_000 });
  const names = (await must(dir, ['diff', '--cached', '--name-only', '-z'])).split('\0').filter(Boolean);
  const bytes = Buffer.byteLength(text);
  const big = bytes > DIFF_CUT;
  return { folder: rel, files: names, message, ...(big ? { diffTooLarge: { bytes, lines: text.split('\n').length }, diffHash: hash(text) } : { diff: text }) };
}
export async function stage(dir, files) { await checkRepo(dir); await must(dir, ['add', '--', ...files.map(safePath)]); }
export async function commit(dir, message, o = {}) { return must(dir, ['commit', '--no-verify', '--no-gpg-sign', '--cleanup=strip', '-F', '-'], { ...o, input: message }); }

/** Where a push goes: the branch, its remote and that remote's push address, and the commits not on it yet. */
export async function pushPlan(dir, rel) {
  await checkRepo(dir);
  const branch = (await git(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).out.trim();
  if (!branch) throw Object.assign(new Error('No branch is checked out, so there is nothing to push.'), { status: 409 });
  const remote = (await git(dir, ['config', '--get', `branch.${branch}.remote`])).out.trim() || 'origin';
  const url = (await git(dir, ['remote', 'get-url', '--push', remote])).out.trim();
  if (!url) throw Object.assign(new Error(`This repo has no remote named ${remote}.`), { status: 409 });
  const to = (await must(dir, ['rev-parse', '--verify', 'HEAD'])).trim();
  const theirs = await git(dir, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`]);
  const from = theirs.code === 0 ? theirs.out.trim() : null;
  const log = (await must(dir, ['log', '--format=%h %s', '-n', '50', from ? `${from}..${to}` : to])).trim();
  return { doing: 'Push to a remote', folder: rel, remote, url, branch, from, to, commits: log ? log.split('\n') : [] };
}
/** The push itself: to the address and commit the owner was shown, never forced. */
export async function push(dir, plan, o = {}) {
  return must(dir, ['push', '--no-verify', '--porcelain', '--', plan.url, `${plan.to}:refs/heads/${plan.branch}`], { timeoutMs: 120_000, ...o });
}
