// The change a file write makes, for the file.write approval card: a unified diff (3 lines of context) of the text on disk
// against the text to be written, made here (Myers line diff, no dependency). The card shows it; the write then puts down
// exactly the bytes the diff was made from. A change too large for the card is named by size, with a hash of the bytes.
import crypto from 'node:crypto';

export const CONTEXT = 3;
export const MAX_TEXT = 1024 * 1024;          // text files up to this size get a diff; larger ones a size line
export const MAX_CARD = 240 * 1024;           // the payload with the diff stays under the door's 256 KB (room for the review)
const MAX_D = 2000;                           // past this many edits the middle is shown as taken out, then added
const NO_EOL = '\u0000';                      // marks a last line with no line break, so "a" and "a\n" differ

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** A size as a person reads it: "812 bytes", "300 KB", "2.1 MB". */
export function sizeWords(n) {
  if (n < 1024) return `${n} byte${n === 1 ? '' : 's'}`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function lines(text) {
  if (text === '') return [];
  const out = text.split('\n');
  if (out[out.length - 1] === '') out.pop(); else out[out.length - 1] += NO_EOL;
  return out;
}

/** Myers' shortest edit script between a and b, or null when it needs more than maxD edits. */
function myers(a, b, maxD) {
  const n = a.length; const m = b.length; const lim = Math.min(n + m, maxD); const off = lim + 1;
  const v = new Int32Array(2 * lim + 3); const trace = [];
  for (let d = 0; d <= lim; d += 1) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x += 1; y += 1; }
      v[off + k] = x;
      if (x >= n && y >= m) return back(trace, a, b);
    }
  }
  return null;
}
function back(trace, a, b) {
  const ops = []; let x = a.length; let y = b.length; const off = (trace[0].length - 3) / 2 + 1;
  for (let d = trace.length - 1; d >= 0; d -= 1) {
    const v = trace[d]; const k = x - y;
    const pk = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? k + 1 : k - 1;
    const px = v[off + pk]; const py = px - pk;
    while (x > px && y > py) { x -= 1; y -= 1; ops.push([' ', a[x]]); }
    if (d > 0) { if (x === px) ops.push(['+', b[py]]); else ops.push(['-', a[px]]); }
    x = px; y = py;
  }
  return ops.reverse();
}

/** The edit script, line by line: [[' '|'-'|'+', line]]. */
export function editScript(a, b, maxD = MAX_D) {
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s += 1;
  let e = 0; while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e += 1;
  const am = a.slice(s, a.length - e); const bm = b.slice(s, b.length - e);
  const mid = myers(am, bm, maxD) || [...am.map((l) => ['-', l]), ...bm.map((l) => ['+', l])];
  return [...a.slice(0, s).map((l) => [' ', l]), ...mid, ...a.slice(a.length - e).map((l) => [' ', l])];
}

/** A unified diff of two texts ('' when they are the same). oldText null: a new file. */
export function unifiedDiff(oldText, newText, path = 'file') {
  const ops = editScript(oldText == null ? [] : lines(oldText), lines(newText));
  const at = []; let ao = 0; let bo = 0;
  for (const [t] of ops) { at.push([ao, bo]); if (t !== '+') ao += 1; if (t !== '-') bo += 1; }
  const changed = ops.map((o, i) => (o[0] === ' ' ? -1 : i)).filter((i) => i >= 0);
  if (!changed.length) return '';
  const groups = [];
  for (const c of changed) {
    const g = groups[groups.length - 1];
    if (g && c - CONTEXT <= g[1]) g[1] = Math.min(ops.length, c + CONTEXT + 1); else groups.push([Math.max(0, c - CONTEXT), Math.min(ops.length, c + CONTEXT + 1)]);
  }
  const range = (start, count) => `${count ? start + 1 : start}${count === 1 ? '' : ',' + count}`;
  const out = [`--- ${oldText == null ? '/dev/null' : 'a/' + path}`, `+++ b/${path}`];
  for (const [s, e] of groups) {
    const part = ops.slice(s, e);
    const oc = part.filter((o) => o[0] !== '+').length; const nc = part.filter((o) => o[0] !== '-').length;
    out.push(`@@ -${range(at[s][0], oc)} +${range(at[s][1], nc)} @@`);
    for (const [t, l] of part) out.push(l.endsWith(NO_EOL) ? `${t}${l.slice(0, -1)}\n\\ No newline at end of file` : t + l);
  }
  return out.join('\n') + '\n';
}

const isText = (buf) => !buf.includes(0);

/**
 * What the card shows about a write, as payload fields: { diff } for text, else { diffTooLarge: { bytes, lines }, sha256 }
 * when the diff would not fit on the card, or { change, sha256 } for a binary or large file. old: the bytes on disk, or null;
 * oldSize: the size of a file on disk that was not read (binary or large).
 */
export function cardChange({ rel, old = null, oldSize = null, next, text = true }) {
  const had = old != null ? old.length : oldSize;
  const textual = text && oldSize == null && next.length <= MAX_TEXT && isText(next) && (old == null || (old.length <= MAX_TEXT && isText(old)));
  if (!textual) return { change: had == null ? `New file, ${sizeWords(next.length)}` : `Replaces a ${sizeWords(had)} file`, sha256: sha256(next) };
  const diff = unifiedDiff(old == null ? null : old.toString('utf8'), next.toString('utf8'), rel);
  if (!diff) return { change: 'The same as the file now' };
  const bytes = Buffer.byteLength(diff);
  if (JSON.stringify(diff).length > MAX_CARD) return { diffTooLarge: { bytes, lines: diff.split('\n').length - 1 }, sha256: sha256(next) };
  return { diff };
}
