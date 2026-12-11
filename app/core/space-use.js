// AI space on this PC: how much room the desk takes, by kind, and how much is free on each drive it writes to.
// The count is an async walk with a time budget, so the desk keeps answering while it runs. A link (to a file or a folder,
// a Windows junction too) is never followed: nothing outside the folders is read. No path goes into a log or an error
// text; the owner's own screen is given the folder in full by the route (space-use-routes.js), never by this file's words.
import fsp from 'node:fs/promises';
import path from 'node:path';

export const GiB = 1024 ** 3;   // the same unit the screen uses for "GB" (ui/kit.js fmt.bytes)
/** The kinds in the order the card lists them; `whole` marks the kinds only the whole desk has (the Admin's view). */
export const KINDS = Object.freeze([
  { id: 'models', label: 'Models on this PC', whole: true },
  { id: 'engine', label: 'The engine that runs them', whole: true },
  { id: 'files', label: 'Your files' },
  { id: 'knowledge', label: 'Knowledge' },
  { id: 'database', label: 'The desk\'s own database' },
  { id: 'backups', label: 'Backups' },
  { id: 'unfinished', label: 'Unfinished downloads' },
  { id: 'other', label: 'Everything else (browser profiles of agents, the bin, other downloads)' },
]);
const DB_FILE = /\.sqlite(-wal|-shm|-journal)?$/i;

const within = (a, b) => { const A = path.resolve(a), B = path.resolve(b); return B === A || B.startsWith(A.endsWith(path.sep) ? A : A + path.sep); };

/**
 * The areas of one count, as plain data: the data folder walked with its places told apart by path, plus each files
 * folder and backups folder (inside it or anywhere else on this PC).
 * { dataDir, workspaces: [dir], backups: [dir] } -> kindOf(abs) and the list of roots to walk (no root inside another).
 */
export function plan({ dataDir, workspaces = [], backups = [] }) {
  const ws = [...new Set(workspaces.filter(Boolean).map(d => path.resolve(d)))];
  const bk = [...new Set(backups.filter(Boolean).map(d => path.resolve(d)))];
  const D = dataDir ? path.resolve(dataDir) : null;
  const llama = D ? path.join(D, 'llama') : null;
  const mine = D ? path.join(D, 'my-models') : null;   // the owner's own model files (modules/models/my-models.js)
  const kindOf = (abs) => {
    if (abs.toLowerCase().endsWith('.part')) return 'unfinished';
    if (bk.some(b => within(b, abs))) return 'backups';
    const w = ws.find(x => within(x, abs));
    if (w) return within(path.join(w, 'knowledge'), abs) ? 'knowledge' : 'files';
    if (llama && within(path.join(llama, 'incoming'), abs)) return 'unfinished';
    if (llama && within(path.join(llama, 'models'), abs)) return 'models';
    if (llama && within(path.join(llama, 'engine'), abs)) return 'engine';
    if (mine && within(mine, abs)) return 'models';
    if (DB_FILE.test(abs)) return 'database';
    return 'other';
  };
  /** The kinds a folder not yet read may still hold (for "at least" when the walk is cut short). */
  const mayHold = (dir) => {
    const out = new Set([kindOf(dir), 'unfinished']);
    if (D && within(D, dir) && out.has('other')) out.add('database');
    for (const w of ws) if (within(dir, w)) { out.add('files'); out.add('knowledge'); }
    for (const b of bk) if (within(dir, b)) out.add('backups');
    if (llama && within(dir, llama)) for (const k of ['models', 'engine']) out.add(k);
    if (mine && within(dir, mine)) out.add('models');
    if (ws.some(w => within(w, dir) && !within(path.join(w, 'knowledge'), dir))) out.add('knowledge');   // a folder above Knowledge
    return out;
  };
  const roots = [];
  for (const r of [D, ...ws, ...bk].filter(Boolean)) if (!roots.some(x => within(x, r))) { for (let i = roots.length - 1; i >= 0; i--) if (within(r, roots[i])) roots.splice(i, 1); roots.push(r); }
  return { kindOf, mayHold, roots };
}

/**
 * Count the space, never for longer than budgetMs. Returns
 * { kinds: { id: { bytes, files, more, unreadable } }, total: { bytes, more }, cut, unreadable, links, ms }.
 * `more` is true where the walk stopped before reading everything that kind may hold: the screen says "at least".
 * `unreadable` counts folders this PC did not let the desk read; they are left out of the figures.
 */
export async function countSpace({ dataDir, workspaces = [], backups = [], budgetMs = 4000, clock = Date.now } = {}) {
  const { kindOf, mayHold, roots } = plan({ dataDir, workspaces, backups });
  const start = clock(); const deadline = start + budgetMs;
  const kinds = Object.fromEntries(KINDS.map(k => [k.id, { bytes: 0, files: 0, more: false, unreadable: 0 }]));
  let links = 0; let unreadable = 0; let cut = false; let n = 0;
  const seen = new Map();   // files with more than one name (hard links): counted once, under the kind first in KINDS
  const order = (id) => KINDS.findIndex(k => k.id === id);
  const stack = [...roots].reverse();
  const stopAt = (left) => { cut = true; for (const d of left) for (const k of mayHold(d)) kinds[k].more = true; };
  while (stack.length) {
    if (clock() > deadline) { stopAt(stack); break; }
    const dir = stack.pop();
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); }
    catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') { unreadable++; kinds[kindOf(dir)].unreadable++; } continue; }
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (++n % 256 === 0 && clock() > deadline) { stopAt([dir, ...stack]); stack.length = 0; break; }
      const abs = path.join(dir, e.name);
      if (e.isSymbolicLink()) { links++; continue; }
      if (e.isDirectory()) { stack.push(abs); continue; }
      if (!e.isFile()) continue;
      let st; try { st = await fsp.lstat(abs); } catch { continue; }   // gone meanwhile (a download that finished)
      if (st.isSymbolicLink()) { links++; continue; }
      const kind = kindOf(abs);
      if (st.nlink > 1) {
        const id = `${st.dev}:${st.ino}`; const was = seen.get(id);
        if (was !== undefined) {
          if (order(kind) < order(was)) { kinds[was].bytes -= st.size; kinds[was].files--; kinds[kind].bytes += st.size; kinds[kind].files++; seen.set(id, kind); }
          continue;
        }
        seen.set(id, kind);
      }
      const k = kinds[kind]; k.bytes += st.size; k.files++;
    }
  }
  const total = { bytes: Object.values(kinds).reduce((s, k) => s + k.bytes, 0), more: cut };
  return { kinds, total, cut, unreadable, links, ms: clock() - start };
}

/** The nearest folder of p that exists (a folder not made yet sits on the drive of its parent). */
async function nearest(p) {
  let d = path.resolve(p);
  for (;;) { try { await fsp.stat(d); return d; } catch { const up = path.dirname(d); if (up === d) return null; d = up; } }
}
/**
 * Free and total space of each drive the desk writes to, one row per drive: [{ label, free, total }] in bytes.
 * places: [{ label, dir }]. Two places on one drive share a row ("The desk's data folder and your files").
 * A place whose drive cannot be read is left out, with ok:false in `missed`.
 */
export async function drives(places, statfs = fsp.statfs) {
  const rows = []; const missed = [];
  for (const p of places) {
    if (!p?.dir) continue;
    let s; try { const d = await nearest(p.dir); if (!d) throw new Error('none'); s = await statfs(d); } catch { missed.push(p.label); continue; }
    const total = Number(s.blocks) * Number(s.bsize); const free = Number(s.bavail) * Number(s.bsize);
    if (!(total > 0)) { missed.push(p.label); continue; }
    const key = `${s.type}:${s.blocks}:${s.bsize}`;
    const row = rows.find(r => r.key === key);
    if (row) { if (!row.labels.includes(p.label)) row.labels.push(p.label); row.free = Math.min(row.free, free); }
    else rows.push({ key, labels: [p.label], free, total, dirs: [p.dir] });
  }
  return { rows: rows.map(r => ({ label: joinWords(r.labels), free: r.free, total: r.total })), missed };
}
const joinWords = (xs) => xs.length < 2 ? (xs[0] || '') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];

/** Bytes as the screen writes them (the same as ui/kit.js fmt.bytes): 1024 to a KB, one decimal above bytes. */
export function bytesText(n) { n = Number(n) || 0; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; } return (i ? n.toFixed(1) : n) + ' ' + u[i]; }
/** "3.2 GB", or "at least 3.2 GB" when the count was cut short. */
export const amountText = (bytes, more) => (more ? 'at least ' : '') + bytesText(bytes);

/** The limit the owner set ("Warn me when AP Desk uses more than __ GB"): a number of GB above 0, or null for none. */
export function checkLimit(v) {
  if (v === null || v === undefined || v === '') return { ok: true, value: null };
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN;
  const gb = Math.round(n * 10) / 10;   // rounded first: a value that rounds to 0 would mean no warning
  if (!Number.isFinite(n) || !(gb > 0) || n > 1_000_000) return { ok: false, reason: 'Write a number of GB of at least 0.1, such as 50, or leave the box empty for no warning. Nothing was saved.' };
  return { ok: true, value: gb };
}
/** The one plain line about the limit, for the card and the set-up list: null when no limit is set. */
export function limitLine(gb, total) {
  if (!gb) return null;
  const used = amountText(total.bytes, total.more);
  return total.bytes > gb * GiB
    ? `AP Desk uses ${used}, above the ${gb} GB you set. Nothing is deleted or cleaned by itself: what to remove is your decision.`
    : total.more ? `AP Desk uses ${used}; the count did not finish, so it cannot say yet whether that is above the ${gb} GB you set.`
    : `AP Desk uses ${used} of the ${gb} GB you set.`;
}
/** The sentence for a download's approval card, or null: only when the last count plus this download crosses the limit. */
export function downloadLine(gb, totalBytes, size) {
  if (!gb || !(Number(size) > 0) || !Number.isFinite(Number(totalBytes))) return null;
  const limit = gb * GiB;
  return Number(totalBytes) <= limit && Number(totalBytes) + Number(size) > limit ? `This download takes AP Desk above the ${gb} GB you set. This is your decision.`
    : Number(totalBytes) > limit ? `AP Desk already uses more than the ${gb} GB you set. This is your decision.` : null;
}
/** The hardware scan's line: the drive that holds the models, free and total, and how much the desk uses. */
export function hardwareLine(drive, total, whole) {
  if (!drive) return null;
  return `The drive that holds the models: ${bytesText(drive.free)} free of ${bytesText(drive.total)}. ${whole ? 'AP Desk uses' : 'Your space in AP Desk uses'} ${amountText(total.bytes, total.more)}.`;
}
