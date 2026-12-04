// Text a browser would not show is not read from a page: [hidden], aria-hidden, display:none or visibility:hidden (inline
// or by a <style> rule), pushed off screen, zero size, see-through, or the same colour as its background. The same cases
// as modules/mail/read.js uses for mail (kept as a copy here: modules do not import each other's internals).
// aria-hidden: a whole page marked aria-hidden (a pop-up open over it) is still shown by a browser, so an aria-hidden
// element that holds most of the page's text is kept; smaller ones (icons, repeated menus) are dropped.

const cssUnescape = (v) => String(v || '').replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => { const n = parseInt(h, 16); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; }).replace(/\\(.)/g, '$1');
const norm = (v) => cssUnescape(v).toLowerCase().replace(/\s+/g, '');
const COLOR_NAMES = { white: '#ffffff', '#fff': '#ffffff', black: '#000000', '#000': '#000000', whitesmoke: '#f5f5f5', snow: '#fffafa', ivory: '#fffff0', ghostwhite: '#f8f8ff' };
const color = (v) => { const c = norm(v).replace(/!important/g, ''); return COLOR_NAMES[c] || c.replace(/^rgb\((\d+),(\d+),(\d+)\)$/, (_, r, g, b) => '#' + [r, g, b].map((n) => Number(n).toString(16).padStart(2, '0')).join('')); };
const parseStyle = (text) => { const out = {}; for (const part of cssUnescape(text).split(';')) { const i = part.indexOf(':'); if (i > 0) out[norm(part.slice(0, i))] = norm(part.slice(i + 1)).replace(/!important/g, ''); } return out; };
const styleOf = (el) => parseStyle(el.getAttribute?.('style') || '');
const FAR = /^-(?:[5-9]\d|\d{3,})/;   // a negative offset of 50 or more pushes text out of view
const num = (v, units) => { const m = String(v || '').match(new RegExp(`^(\\d*\\.?\\d+)(${units})$`)); return m ? Number(m[1]) : null; };
const tiny = (v) => { const px = num(v, 'px|pt'); const em = num(v, 'em|rem'); const pc = num(v, '%'); return (px != null && px < 2) || (em != null && em < 0.15) || (pc != null && pc < 15) || /^0(\.0+)?$/.test(v || ''); };
const small = (v) => { const px = num(v, 'px|pt'); return (px != null && px <= 2) || /^0(\.0+)?$/.test(v || ''); };
function hides(s) {
  if (s.display === 'none' || s.visibility === 'hidden' || /^0(\.0+)?$/.test(s.opacity || '')) return true;
  if (/^(transparent|rgba\(.*,0(\.0+)?\)|hsla\(.*,0(\.0+)?\))$/.test(s.color || '')) return true;
  if (/^(absolute|fixed)$/.test(s.position || '') && ['left', 'top', 'right', 'margin-left', 'margin-top'].some((k) => FAR.test(s[k] || ''))) return true;
  if (FAR.test(s['text-indent'] || '')) return true;
  if (tiny(s['font-size'])) return true;
  if (['max-height', 'height', 'max-width', 'width'].some((k) => small(s[k])) && /hidden|clip/.test(s.overflow || '')) return true;
  if (s.clip && s.clip !== 'auto') return true;
  if (s['clip-path'] && s['clip-path'] !== 'none') return true;
  for (const [, a] of String(s.transform || '').matchAll(/scale[xyz3d]*\(([^)]*)\)/g)) if (a.split(',').some((x) => Math.abs(Number(x)) < 0.1)) return true;
  const fg = s.color && color(s.color); const bg = (s['background-color'] || s.background) && color(s['background-color'] || s.background);
  return !!(fg && bg && fg === bg);
}
/** Selectors whose rule in a <style> block hides text. Read before the style blocks are dropped. */
export function hidingSelectors(document) {
  const out = [];
  for (const st of [...document.querySelectorAll('style')]) for (const [, sel, body] of String(st.textContent || '').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    if (hides(parseStyle(body))) for (const one of sel.split(',')) { const x = one.trim(); if (x) out.push(x); }
  }
  return out;
}
const rgbOf = (v) => {
  const c = color(v);
  let m = c.match(/^#([0-9a-f]{6})$/); if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = c.match(/^#([0-9a-f]{3})$/); if (m) return [...m[1]].map((x) => parseInt(x + x, 16));
  return null;
};
function ownBackground(el, s) {
  const attr = el.getAttribute?.('bgcolor');
  const raw = s['background-color'] || s.background || '';
  if (raw) {
    if (/^(transparent|none|inherit|initial)$/.test(raw)) return attr ? rgbOf(attr) || 'unknown' : null;
    const first = raw.match(/#[0-9a-f]{6}(?![0-9a-f])|#[0-9a-f]{3}(?![0-9a-f])|rgb\(\d+,\d+,\d+\)|^(white|black|whitesmoke|snow|ivory|ghostwhite)(?![a-z])/)?.[0];
    return first ? rgbOf(first) || 'unknown' : 'unknown';
  }
  return attr ? rgbOf(attr) || 'unknown' : null;
}
const near = (a, b) => Array.isArray(a) && Array.isArray(b) && a.every((x, i) => Math.abs(x - b[i]) <= 10);
// text the same colour as what is behind it (inline colours only; white page and black text by default)
function dropSameColour(root) {
  const walk = (el, fg, bg) => {
    const s = styleOf(el);
    const ownFg = s.color ? rgbOf(s.color) || 'unknown' : el.getAttribute?.('color') ? rgbOf(el.getAttribute('color')) || 'unknown' : null;
    const f = ownFg || fg; const b = ownBackground(el, s) || bg;
    if (f !== 'unknown' && b !== 'unknown' && near(f, b)) for (const c of [...el.childNodes]) if (c.nodeType === 3 && c.textContent.trim()) c.remove();
    for (const c of [...el.children || []]) walk(c, f, b);
  };
  if (root) walk(root, [0, 0, 0], [255, 255, 255]);
}

/** Remove from a parsed page (linkedom document) every element a browser would not show. selectors: from hidingSelectors. */
export function dropHidden(document, selectors = hidingSelectors(document)) {
  const body = document.body || document.documentElement;
  const total = (body?.textContent || '').replace(/\s+/g, '').length;
  for (const el of [...document.querySelectorAll('*')]) {
    if (!el.parentNode || el === body || el === document.documentElement) continue;
    let gone = el.hasAttribute?.('hidden') || hides(styleOf(el));
    if (!gone) for (const sel of selectors) { try { if (el.matches?.(sel)) { gone = true; break; } } catch {} }
    if (!gone && norm(el.getAttribute?.('aria-hidden')) === 'true') gone = (el.textContent || '').replace(/\s+/g, '').length * 2 < total;
    if (gone) el.remove();
  }
  dropSameColour(body);
}
