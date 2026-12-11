// "My own models": the owner's own .gguf files in <data>/my-models, run by the desk's own engine where they lie.
// This file only reads the folder: the names directly in it, each file's size and date, and its first four bytes (a GGUF
// file starts with the bytes GGUF). It never writes, moves, renames or deletes anything in it, never enters a sub-folder
// and never follows a link out of the folder. No hash is taken: the page says "not checked against a hash".
import fs from 'node:fs';
import path from 'node:path';

export const MY_FOLDER = 'my-models';
const SPLIT = /^(.+)-(\d{5})-of-(\d{5})\.gguf$/i;
const PLAIN = {
  folder: 'This is a folder with a model file\'s name. Only a file directly in your models folder can be used.',
  outside: 'This is a link to a place outside your models folder. The desk does not follow it.',
  broken: 'This is a link that leads to nothing. The desk does not follow it.',
  odd: 'This is not an ordinary file, so it cannot be used.',
  notModel: 'Not a model file: it does not start the way a GGUF model file does.',
  unreadable: 'This PC did not let the desk read this file.',
};

/** Is this a plain file name (no folder part, no link out by its name)? */
export function plainName(name) {
  return typeof name === 'string' && name.length > 0 && name.length < 256 && !/[\\/\0]/.test(name) && name !== '.' && name !== '..' && path.basename(name) === name;
}

/** What one name in the folder is: { ok, size, mtimeMs } or { kind, problem }. Reads four bytes at most. */
function look(dir, real, name) {
  const p = path.join(dir, name);
  let st;
  try { st = fs.lstatSync(p); } catch { return { kind: 'unreadable', problem: PLAIN.unreadable }; }
  let target = p;
  if (st.isSymbolicLink()) {
    let r; try { r = fs.realpathSync(p); } catch { return { kind: 'outside', problem: PLAIN.broken }; }
    if (path.dirname(r) !== real) return { kind: 'outside', problem: PLAIN.outside };
    try { st = fs.statSync(r); } catch { return { kind: 'unreadable', problem: PLAIN.unreadable }; }
    target = r;
  }
  if (st.isDirectory()) return { kind: 'folder', problem: PLAIN.folder };
  if (!st.isFile()) return { kind: 'odd', problem: PLAIN.odd };
  const head = Buffer.alloc(4); let n = 0;
  try { const fd = fs.openSync(target, 'r'); try { n = fs.readSync(fd, head, 0, 4, 0); } finally { fs.closeSync(fd); } }
  catch { return { kind: 'unreadable', problem: PLAIN.unreadable, size: st.size, mtimeMs: st.mtimeMs }; }
  if (n < 4 || head.toString('latin1') !== 'GGUF') return { kind: 'not-model', problem: PLAIN.notModel, size: st.size, mtimeMs: st.mtimeMs };
  return { ok: true, size: st.size, mtimeMs: st.mtimeMs };
}

/**
 * The .gguf files directly in dir (made when missing), one row each; a split model (name-00001-of-00003.gguf) is one row,
 * usable only when every part is there and each is a model file. Row:
 * { name, parts: [file names], size, mtimeMs, usable, kind ('model' or why not), problem (plain words or null) }.
 */
export function listFolder(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const real = fs.realpathSync(dir);
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => /\.gguf$/i.test(n)); } catch { names = []; }
  const rows = []; const sets = new Map();
  for (const name of names.sort()) {
    const one = look(dir, real, name); const m = SPLIT.exec(name);
    const part = m ? Number(m[2]) : 0; const total = m ? Number(m[3]) : 0;
    if (m && total > 1 && part >= 1 && part <= total) {
      const key = m[1] + '|' + total; if (!sets.has(key)) sets.set(key, { base: m[1], total, parts: new Map() });
      sets.get(key).parts.set(part, { name, ...one });
      continue;
    }
    rows.push({ name, parts: [name], size: one.size || 0, mtimeMs: one.mtimeMs || 0, usable: !!one.ok, kind: one.ok ? 'model' : one.kind, problem: one.ok ? null : one.problem });
  }
  for (const s of sets.values()) {
    const first = s.parts.get(1)?.name || `${s.base}-00001-of-${String(s.total).padStart(5, '0')}.gguf`;
    const all = [...s.parts.values()]; const missing = [];
    for (let i = 1; i <= s.total; i++) if (!s.parts.has(i)) missing.push(i);
    const bad = [...s.parts.entries()].sort((a, b) => a[0] - b[0]).find(([, x]) => !x.ok);
    const problem = missing.length ? `This model is in ${s.total} parts and ${missing.length === 1 ? `part ${missing[0]} is` : `parts ${missing.join(', ')} are`} not in the folder. Put all its parts in the folder to use it.`
      : bad ? `Part ${bad[0]} of ${s.total}: ${bad[1].problem}` : null;
    rows.push({ name: first, parts: Array.from({ length: s.total }, (_, i) => s.parts.get(i + 1)?.name).filter(Boolean), size: all.reduce((n, x) => n + (x.size || 0), 0), mtimeMs: Math.max(0, ...all.map(x => x.mtimeMs || 0)),
      usable: !problem, kind: problem ? (missing.length ? 'missing-parts' : bad[1].kind) : 'model', problem });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** One row by its name, read again now (before the engine is started with it). */
export function findRow(dir, name) { return listFolder(dir).find(r => r.name === name) || null; }

/** Why a name from the screen cannot be used, in plain words; null when it can. */
export function refusal(dir, name) {
  if (typeof name !== 'string' || !name) return 'Give the name of a file in your models folder.';
  if (!plainName(name)) return 'Only the name of a file in your models folder can be used, not a path to it.';
  if (!/\.gguf$/i.test(name)) return 'Only a .gguf model file can be used.';
  const row = findRow(dir, name);
  if (!row) return 'There is no such file in your models folder now.';
  return row.usable ? null : row.problem;
}
