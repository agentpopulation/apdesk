// Write by hand: the handwriting model (PenGPT, run in a sandboxed frame) gives each word as numbers only, pen points
// (x, y, pen down 1 or up 0). The desk checks those numbers and lays the words out itself, so no text from the frame ever
// becomes part of the picture. The layout follows the PenGPT page's (Apache-2.0, Sam Greydanus): words left to right on
// lines 0.55 apart, wrapped at the page width.
export const HAND_MAX = 200;          // characters in one note
export { HAND_LETTERS, handCannot, handCannotLine } from './ui-hand-letters.js';
const MAX_WORDS = 80, MAX_POINTS = 4000, LIMIT = 50;
const PAD = 0.25, TOP = 0.42, LINE = 0.55, SPACE = 0.16, WIDTH = 6;
const bad = (m) => Object.assign(new Error(m), { status: 400, code: 'bad_hand' });

/** Checked words: arrays of finite numbers in threes, small, with pen marks 0 or 1. Anything else is refused. */
export function cleanWords(words) {
  if (!Array.isArray(words) || !words.length || words.length > MAX_WORDS) throw bad('The handwriting came back in a shape the desk does not take.');
  return words.map((w) => {
    if (!Array.isArray(w) || w.length % 3 || w.length > MAX_POINTS * 3) throw bad('The handwriting came back in a shape the desk does not take.');
    for (let i = 0; i < w.length; i++) {
      const v = w[i];
      if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > LIMIT || (i % 3 === 2 && v !== 0 && v !== 1)) throw bad('The handwriting came back in a shape the desk does not take.');
    }
    return w;
  });
}
const xml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
const pt = (v) => (Math.round(v * 1000) / 1000).toString();

/** Pen-down runs of one word, as [[x, y], ...] each. */
function strokes(p, dx, dy) {
  const out = []; let cur = null;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 2] === 1) { (cur ||= []).push([p[i] + dx, p[i + 1] + dy]); }
    else if (cur) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}
/** The picture: an SVG on white, the typed note as its title, the lines ruled faintly. Built from numbers only. */
export function handSvg(words, { title = '', ink = '#1a237e' } = {}) {
  words = cleanWords(words);
  const paths = []; let x = 0, ln = 0;
  for (const p of words) {
    if (!p.length) continue;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
    if (x > 0 && x + hi - lo > WIDTH) { x = 0; ln++; }
    for (const s of strokes(p, x - lo, ln * LINE)) paths.push('M' + s.map(([u, v]) => `${pt(u)} ${pt(v)}`).join(' L') + (s.length === 1 ? ' l0.001 0' : ''));
    x += hi - lo + SPACE;
  }
  const lines = Math.max(ln + 1, 2), w = WIDTH + 2 * PAD, h = TOP + lines * LINE + 0.1;
  const rules = Array.from({ length: lines }, (_, k) => `<line x1="${-PAD}" x2="${pt(WIDTH + PAD)}" y1="${pt(k * LINE)}" y2="${pt(k * LINE)}"/>`).join('');
  const colour = /^#[0-9a-f]{6}$/i.test(ink) ? ink : '#1a237e';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-PAD} ${-TOP} ${pt(w)} ${pt(h)}" width="${Math.round(w * 160)}" height="${Math.round(h * 160)}" role="img">`
    + `<title>${xml(String(title).slice(0, HAND_MAX))}</title><rect x="${-PAD}" y="${-TOP}" width="${pt(w)}" height="${pt(h)}" fill="#ffffff"/>`
    + `<g stroke="#d7dfea" stroke-width="0.006">${rules}</g>`
    + `<g fill="none" stroke="${colour}" stroke-width="0.0135" stroke-linecap="round" stroke-linejoin="round">${paths.map(d => `<path d="${d}"/>`).join('')}</g></svg>\n`;
}
/** A file name from the note: lower case words, a-z and 0-9 only. */
export function handName(text) {
  const base = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '');
  return base || 'note';
}
