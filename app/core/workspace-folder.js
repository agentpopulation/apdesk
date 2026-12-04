// Where a space's files are saved (contracts/STORAGE.md, "Where your files are saved"). By default the workspace folder
// inside the space's data folder; the owner may choose another folder on this PC, per space. The choice lives only in the
// space's own settings (key below). No path is ever written to a log or put in an error text: the owner's screen shows it.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const SETTING = 'workspace.folder';
export const defaultWorkspace = (dataDir) => path.join(dataDir, 'workspace');

const NET_FS = new Set(['nfs', 'nfs4', 'cifs', 'smb', 'smb2', 'smb3', 'smbfs', 'sshfs', 'fuse.sshfs', 'afp', 'afpfs', 'webdav', 'davfs', 'fuse.davfs2', '9p', 'ncpfs', 'fuse.rclone', 'glusterfs', 'ceph']);
const POSIX_SYSTEM = ['/bin', '/boot', '/dev', '/etc', '/lib', '/lib32', '/lib64', '/libx32', '/proc', '/run', '/sbin', '/sys', '/usr', '/var', '/snap', '/System', '/Library', '/Applications', '/private', '/cores'];
const WIN_SYSTEM = ['Windows', 'Program Files', 'Program Files (x86)', 'ProgramData', '$Recycle.Bin', 'System Volume Information', 'Recovery', 'PerfLogs'];

const WORDS = {
  not_absolute: 'Write the whole folder path, starting from the drive (for example D:\\My files or /home/you/My files).',
  drive_root: 'That is the top of a whole drive. Choose or make a folder on it instead.',
  home: 'That is your whole home folder. Choose or make a folder inside it instead.',
  system: 'That is a folder the computer itself uses. Choose a folder of your own.',
  program: 'That is inside the folder the desk is installed in. An update could replace it. Choose another folder.',
  data: 'That is inside the desk\'s own data folder, where the database and other people\'s files live. Choose another folder.',
  backups: 'That is inside a backups folder. Choose another folder.',
  other_person: 'Another person on this PC already saves their files there. Choose another folder.',
  nested: 'One of the two folders would sit inside the other. Choose a folder outside the one in use now.',
  not_folder: 'Something with that name is there already, and it is a file, not a folder.',
  cannot_make: 'The desk cannot make a folder there. Check the path, or make the folder yourself first.',
  not_writable: 'The desk cannot save files in that folder: this PC does not allow it.',
  network: 'That folder is on another computer on the network. Files there are lost to the desk while that computer or the network is off. Tick "I understand" to use it anyway.',
  halted: 'Everything is stopped. Press Resume first; the files stay where they are.',
};
export const refusalWords = (code) => WORDS[code] || 'That folder cannot be used.';

const pathOf = (platform) => (platform === 'win32' ? path.win32 : path.posix);
const fold = (platform, s) => (platform === 'win32' || platform === 'darwin' ? s.toLowerCase() : s);
/** True when b is a or sits inside a. */
function inside(platform, a, b) {
  if (!a || !b) return false;
  const P = pathOf(platform); const A = fold(platform, P.resolve(a)); const B = fold(platform, P.resolve(b));
  return B === A || B.startsWith(A.endsWith(P.sep) ? A : A + P.sep);
}
const same = (platform, a, b) => !!a && !!b && fold(platform, pathOf(platform).resolve(a)) === fold(platform, pathOf(platform).resolve(b));

/** The mount points of this PC with their kind, longest first (Linux; elsewhere an empty list). */
export function readMounts() {
  try {
    return fs.readFileSync('/proc/mounts', 'utf8').split('\n').filter(Boolean).map((l) => { const [, dir, type] = l.split(' '); return { dir: dir.replace(/\\040/g, ' '), type }; })
      .sort((a, b) => b.dir.length - a.dir.length);
  } catch { return []; }
}

/** Why this path cannot be the files folder, from the words alone (no disk read): a code, or null. */
export function refuseByPath(abs, { platform = process.platform, home = os.homedir(), root, dataDir, deskDataDir, backupsDirs = [], current, others = [], mounts = [] } = {}) {
  const P = pathOf(platform);
  if (!abs || !P.isAbsolute(abs) || (platform === 'win32' && !/^([a-zA-Z]:[\\/]|\\\\|\/\/)/.test(abs))) return 'not_absolute';
  abs = P.resolve(abs);
  if (P.parse(abs).root === abs || (platform === 'win32' && /^(\\\\|\/\/)[^\\/]+[\\/][^\\/]+[\\/]?$/.test(abs))) return 'drive_root';
  if (platform !== 'win32' && /^\/(Volumes|media|mnt)\/[^/]+$|^\/(media|run\/media)\/[^/]+\/[^/]+$/.test(abs)) return 'drive_root';
  if (platform !== 'win32' && mounts.some((m) => m.dir !== '/' && same(platform, m.dir, abs) && !inside(platform, home, abs))) return 'drive_root';
  if (home && same(platform, home, abs)) return 'home';
  if (platform === 'win32' ? WIN_SYSTEM.some((d) => inside(platform, P.parse(abs).root + d, abs)) : POSIX_SYSTEM.some((d) => inside(platform, d, abs))) return 'system';
  const own = dataDir ? defaultWorkspace(dataDir) : null;
  const backToOwn = same(platform, own, abs);
  if (!backToOwn && (backupsDirs || []).some((b) => b && (inside(platform, b, abs) || inside(platform, abs, b)))) return 'backups';
  if (!backToOwn && deskDataDir && (inside(platform, deskDataDir, abs) || inside(platform, abs, deskDataDir))) return 'data';
  if (!backToOwn && root && (inside(platform, root, abs) || inside(platform, abs, root))) return 'program';
  if ((others || []).some((o) => o && (inside(platform, o, abs) || inside(platform, abs, o)))) return 'other_person';
  if (current && !same(platform, current, abs) && (inside(platform, current, abs) || inside(platform, abs, current))) return 'nested';
  if (platform === 'win32' ? /^(\\\\|\/\/)/.test(abs) : (mounts.find((m) => inside(platform, m.dir, abs)) && NET_FS.has(mounts.find((m) => inside(platform, m.dir, abs)).type))) return 'network';
  return null;
}

/**
 * Can this folder hold the space's files? { ok, path, code, reason, exists, same } — reason in plain words, without the
 * path. Checks the words, then the disk: the real place behind any link, a file of that name, and a write test.
 * opts: { dataDir, deskDataDir, root, backupsDirs, current, others, mounts, platform, home, confirmNetwork }
 */
export function checkFolder(raw, opts = {}) {
  const platform = opts.platform || process.platform;
  const say = (code, extra = {}) => ({ ok: false, code, reason: refusalWords(code), ...extra });
  const typed = String(raw ?? '').trim().replace(/^["']|["']$/g, '');
  const mounts = opts.mounts || readMounts();
  const o = { ...opts, platform, mounts };
  let code = refuseByPath(typed, o);
  if (code && !(code === 'network' && opts.confirmNetwork)) return say(code, code === 'network' ? { network: true } : {});
  let abs = path.resolve(typed);
  // the real place: follow links on the part that exists, so a link cannot lead into a refused folder
  let base = abs; const rest = [];
  while (!fs.existsSync(base)) { const up = path.dirname(base); if (up === base) break; rest.unshift(path.basename(base)); base = up; }
  let real;
  try { real = path.join(fs.realpathSync(base), ...rest); } catch { return say('cannot_make'); }
  if (real !== abs) {
    code = refuseByPath(real, o);
    if (code && !(code === 'network' && opts.confirmNetwork)) return say(code, code === 'network' ? { network: true } : {});
    abs = real;
  }
  const exists = fs.existsSync(abs);
  if (exists && !fs.statSync(abs).isDirectory()) return say('not_folder');
  if (!exists) {
    let st; try { st = fs.statSync(base); } catch { return say('cannot_make'); }
    if (!st.isDirectory()) return say('cannot_make');
    try { fs.accessSync(base, fs.constants.W_OK); } catch { return say('cannot_make'); }
  } else {
    const probe = path.join(abs, '.apd-write-check-' + crypto.randomBytes(4).toString('hex'));
    try { fs.writeFileSync(probe, 'x', { flag: 'wx' }); fs.rmSync(probe, { force: true }); } catch { return say('not_writable'); }
  }
  const isSame = same(platform, opts.current, abs);
  return { ok: true, path: abs, exists, same: isSame, network: code === 'network', backToDefault: !!opts.dataDir && same(platform, defaultWorkspace(opts.dataDir), abs) };
}

/** Every file under dir: { rel, abs, size }. A link (to a file or a folder, a Windows junction too) is never followed:
 *  it is counted in `links` and left out, so nothing outside the folder is read, and a loop of links cannot hang. */
export function listFiles(dir) {
  const out = []; const dirs = []; let links = 0;
  const go = (d, rel) => {
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    for (const e of entries) {
      const abs = path.join(d, e.name); const r = rel ? rel + '/' + e.name : e.name;
      if (e.isSymbolicLink()) { links++; continue; }
      if (e.isDirectory()) { dirs.push(r); go(abs, r); }
      else if (e.isFile()) { let st; try { st = fs.lstatSync(abs); } catch { continue; } out.push({ rel: r, abs, size: st.size }); }
    }
  };
  go(dir, '');
  return { files: out, dirs, links };
}

/**
 * Copy every file from `from` into `to`, then compare: the same number of files, each the same size. Nothing in `to` is
 * ever replaced: a file of the same name already there stops the copy before it starts. On any failure (a file that does
 * not copy, a size that differs, Panic) every file this copy made is removed again and the error is thrown.
 * Returns { files, bytes, undo }.
 */
export async function copyAndCompare(from, to, { signal = null, copyFile = fs.copyFileSync } = {}) {
  const { files, dirs, links } = listFiles(from);
  // a link already in the folder copied into, where a folder of the copy goes: the copy would be written through it
  const linked = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
  if (dirs.some((d) => linked(path.join(to, ...d.split('/'))))) throw Object.assign(new Error('That folder holds a link where one of your folders would go, so nothing was copied. Choose an empty folder, or switch without copying.'), { status: 409, code: 'clash' });
  const clash = files.filter((f) => fs.existsSync(path.join(to, ...f.rel.split('/'))) || linked(path.join(to, ...f.rel.split('/'))));
  if (clash.length) throw Object.assign(new Error(`${clash.length === 1 ? 'A file' : clash.length + ' files'} with the same name ${clash.length === 1 ? 'is' : 'are'} already in that folder, so nothing was copied. Choose an empty folder, or switch without copying.`), { status: 409, code: 'clash' });
  const madeDirs = []; const madeFiles = [];
  const undo = () => {
    for (const f of madeFiles.reverse()) { try { fs.rmSync(f, { force: true }); } catch {} }
    for (const d of madeDirs.reverse()) { try { fs.rmdirSync(d); } catch {} }
  };
  const mk = (d) => { const parts = []; let x = d; while (!fs.existsSync(x)) { parts.unshift(x); x = path.dirname(x); } for (const p of parts) { fs.mkdirSync(p); madeDirs.push(p); } };
  try {
    mk(to);
    for (const d of dirs) mk(path.join(to, ...d.split('/')));
    let n = 0;
    for (const f of files) {
      if (signal?.aborted) throw Object.assign(new Error('Stopped by Panic. Your files stay in the folder in use.'), { status: 409, code: 'halted' });
      const dst = path.join(to, ...f.rel.split('/'));
      mk(path.dirname(dst));
      copyFile(f.abs, dst, fs.constants.COPYFILE_EXCL);
      madeFiles.push(dst);
      if (++n % 200 === 0) await new Promise((r) => setImmediate(r));   // let Panic and other requests in
    }
    // compare: every file there, the same size, and the same count
    let bytes = 0;
    for (const f of files) {
      let st; try { st = fs.statSync(path.join(to, ...f.rel.split('/'))); } catch { st = null; }
      if (!st || st.size !== f.size) throw Object.assign(new Error('A copied file did not match the original, so nothing was switched. Your files stay in the folder in use.'), { status: 422, code: 'copy_mismatch' });
      bytes += f.size;
    }
    if (signal?.aborted) throw Object.assign(new Error('Stopped by Panic. Your files stay in the folder in use.'), { status: 409, code: 'halted' });
    return { files: files.length, bytes, links, undo };
  } catch (e) {
    undo();
    if (e.status) throw e;
    throw Object.assign(new Error('The copy did not finish, so nothing was switched. Your files stay in the folder in use.' + (e.code === 'ENOSPC' ? ' That drive is full.' : e.code === 'EACCES' || e.code === 'EPERM' ? ' This PC did not allow a file to be written there.' : '')), { status: 422, code: 'copy_failed' });
  }
}

/** The files folders other people's spaces (and this person's other spaces) use: read from each space's own settings. */
export function otherSpaceFolders(deskDataDir, ownDataDir) {
  if (!deskDataDir) return [];
  const dbs = [path.join(deskDataDir, 'apd.sqlite')];
  const people = path.join(deskDataDir, 'people');
  try { for (const p of fs.readdirSync(people)) for (const s of fs.readdirSync(path.join(people, p))) if (!s.startsWith('.')) dbs.push(path.join(people, p, s, 'apd.sqlite')); } catch {}
  const out = [];
  for (const f of dbs) {
    const dir = path.dirname(f);
    if (path.resolve(dir) === path.resolve(ownDataDir || '') || !fs.existsSync(f)) continue;
    out.push(defaultWorkspace(dir));
    let db = null;
    try { db = new DatabaseSync(f, { readOnly: true }); const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(SETTING); const v = r ? JSON.parse(r.value) : null; if (typeof v === 'string' && v) out.push(v); } catch {} finally { try { db?.close(); } catch {} }
  }
  return out;
}

/**
 * At space open: the folder the owner chose, if any and if it can be reached. Sets storage.workspace and returns
 * { chosen, missing }. A chosen folder that cannot be reached (a drive unplugged) leaves the space on its own folder,
 * and the Settings page says so; the choice is kept, so the next start uses it again once it is back.
 */
export function useChosenFolder(storage, settings, log = () => {}) {
  let v = null; try { v = settings.get(SETTING); } catch {}
  if (typeof v !== 'string' || !v) return { chosen: false, missing: false };
  try {
    // never made here: a drive that is not plugged in must not become an empty folder on another disk
    if (!fs.statSync(v).isDirectory()) throw new Error('not a folder');
    storage.workspace = path.resolve(v);
    return { chosen: true, missing: false };
  } catch {
    log('The folder chosen for files cannot be reached; files are saved in the desk\'s own folder until it is back.');
    return { chosen: true, missing: true };
  }
}

/**
 * Switch the space's files folder. The owner's route only (modules/backup). Order: check, stop jobs, copy and compare
 * (when asked), then save the choice and point the space at it. Panic, or a failed copy, leaves the old folder in use.
 * { storage, settings, panic, stopJobs, target, copy, confirmNetwork, check: opts for checkFolder, copyFile }
 */
export async function switchFolder({ storage, settings, panic = null, stopJobs = () => 0, target, copy = true, confirmNetwork = false, check = {}, copyFile } = {}) {
  const halted = () => Object.assign(new Error(refusalWords('halted')), { status: 409, code: 'halted' });
  if (panic?.halted) throw halted();
  const old = storage.workspace;
  const c = checkFolder(target, { ...check, current: old, dataDir: storage.dataDir, confirmNetwork });
  if (!c.ok) throw Object.assign(new Error(c.reason), { status: 400, code: c.code, network: !!c.network });
  if (c.same) return { ok: true, unchanged: true, folder: old, old };
  const stopped = stopJobs();
  let copied = null;
  if (copy) {
    copied = await copyAndCompare(old, c.path, { signal: panic?.signal, copyFile });
    if (panic?.halted) { copied.undo(); throw halted(); }
  } else fs.mkdirSync(c.path, { recursive: true });
  settings.set(SETTING, c.backToDefault ? null : c.path);
  storage.workspace = c.path;
  return { ok: true, folder: c.path, old, copied: copied ? { files: copied.files, bytes: copied.bytes, links: copied.links } : null, jobsStopped: stopped };
}
