// Site helpers: slugifyTitle, the html and css taken out of a model reply, and the preview's joined document.
import fs from 'node:fs';
import path from 'node:path';

export function slugifyTitle(title) {
  const base = String(title || 'site').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return base || 'site';
}
/** Pull the html and css blocks out of a model reply. A static page is made safe and static; a page that does things
 *  ({ app: true }) keeps its inline script and style and is one file (css: null). */
export function parseSite(text, { app = false } = {}) {
  const t = String(text || '');
  const block = (lang) => (t.match(new RegExp('```' + lang + '\\s*\\n([\\s\\S]*?)```', 'i')) || [])[1] || '';
  let html = block('html'); let css = block('css');
  if (!html && /<html[\s>]/i.test(t)) html = t.slice(t.search(/<!doctype|<html/i));
  if (!html) return null;
  if (app) return { html: /^\s*<!doctype/i.test(html) ? html : '<!doctype html>\n' + html, css: null };
  // static only: no scripts, no inline handlers, no frames, no forms that post anywhere
  html = html.replace(/<script[\s\S]*?<\/script\s*>/gi, '').replace(/<script[^>]*>/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/<(iframe|object|embed)[\s\S]*?(<\/\1\s*>|\/?>)/gi, '').replace(/javascript:/gi, '').replace(/<form[^>]*>/gi, '<form>');
  if (!css) { const m = html.match(/<style[^>]*>([\s\S]*?)<\/style>/i); if (m) { css = m[1]; html = html.replace(m[0], ''); } }
  html = html.replace(/<link[^>]+rel=["']?stylesheet["']?[^>]*>/gi, (l) => (/https:\/\/fonts\.googleapis\.com/.test(l) ? l : ''));
  if (!/<link[^>]+style\.css/i.test(html)) html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, '  <link rel="stylesheet" href="style.css">\n</head>') : `<link rel="stylesheet" href="style.css">\n${html}`;
  if (!/^\s*<!doctype/i.test(html)) html = '<!doctype html>\n' + html;
  return { html, css: css.trim() + '\n' };
}

// ---- the preview: one document, nothing loaded from anywhere
export const VIEW_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
// with the owner's "May go online" switch: https only, so the desk (http://127.0.0.1) and plain-http home devices stay out;
// no forms sent anywhere and no <base>, as offline
export const VIEW_CSP_ONLINE = "default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; media-src data: blob: https:; font-src data: https:; connect-src https: wss:; form-action 'none'; base-uri 'none'";
export const VIEW_MAX = 10 * 1024 * 1024;
export const MODULE_LINE = 'This page loads its scripts in a way the preview cannot join. Open the folder instead.';
const TOO_LARGE = 'Too large to show here (limit 10 MB). Open the folder instead.';
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.json': 'application/json' };
const no = (status, message) => Object.assign(new Error(message), { status });
const inside = (root, p) => p === root || p.startsWith(root + path.sep);
const realIn = (p) => { try { return fs.realpathSync(p); } catch { return null; } };

/** Is there a link anywhere between root and abs (root itself not counted)? */
function linkOnPath(root, abs) {
  let at = root;
  for (const part of path.relative(root, abs).split(path.sep).filter(Boolean)) {
    at = path.join(at, part);
    let st; try { st = fs.lstatSync(at); } catch { return false; }
    if (st.isSymbolicLink()) return true;
  }
  return false;
}

/** The real folder behind a workspace path for the preview. protect: the desk's own folders (its data folder, other
 *  people's spaces, backups); one that holds the workspace (the usual layout) does not count. */
export function siteFolder({ workspace, protect = [] }, rel) {
  const parts = String(rel ?? '').split(/[\\/]+/).filter((x) => x && x !== '.');
  if (parts.some((x) => x === '..') || path.isAbsolute(String(rel ?? '')) || /^[a-zA-Z]:/.test(String(rel ?? ''))) throw no(400, 'That path leaves the workspace.');
  const ws = realIn(workspace) || path.resolve(workspace);
  const abs = path.join(ws, ...parts);
  if (linkOnPath(ws, abs)) throw no(403, 'That folder is reached through a link, so it is not shown.');
  const real = realIn(abs);
  if (!real) throw no(404, 'That folder is not there.');
  if (!inside(ws, real)) throw no(403, 'That folder is outside the workspace.');
  for (const d of protect.filter(Boolean).map((d) => realIn(d) || path.resolve(d))) {
    if (inside(d, ws)) continue;
    if (inside(d, real) || inside(real, d)) throw no(403, 'The desk keeps its own records there.');
  }
  return real;
}

// The joiner reads the page once, left to right (indexOf, no regex that can run past an unclosed tag), so a page written
// to stall the desk costs no more than its size: tags, quoted values, comments and the text of script and style.
const PAGE_MAX = 2 * 1024 * 1024;
const PAGE_TOO_LARGE = 'This page is too large to show here (limit 2 MB). Open the folder instead.';
const MEDIA = new Set(['img', 'source', 'audio', 'video', 'track', 'input', 'image']);
// other attributes that load or send to an address: left out when it is from outside (kept only for https with the switch on)
const OUTER = { iframe: ['src'], frame: ['src'], object: ['data'], embed: ['src'], form: ['action'], button: ['formaction'], input: ['formaction'], a: ['ping'], area: ['ping'], image: ['href', 'xlink:href'], use: ['href', 'xlink:href'], feimage: ['href', 'xlink:href'] };
/** One pass over html: fn(kind, text, name) for 'text', 'comment', 'tag' (a whole tag) and 'raw' (the text of a script
 *  or style, given with the opening tag as name). A tag or comment left open at the end is dropped, as a browser does. */
function scan(html, fn) {
  const low = html.toLowerCase(); const n = html.length; let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { fn('text', html.slice(i)); break; }
    if (lt > i) fn('text', html.slice(i, lt));
    if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); if (e < 0) break; fn('comment', html.slice(lt, e + 3)); i = e + 3; continue; }
    const m = /^<\/?([a-zA-Z][^\s/>]*)/.exec(html.slice(lt, lt + 40));
    if (!m) { fn('text', '<'); i = lt + 1; continue; }
    let j = lt + m[0].length;
    for (; j < n; j++) {   // to the '>' that ends the tag; a quote right after '=' runs to its pair
      const c = html[j];
      if (c === '>') break;
      if (c === '=') { let k = j + 1; while (k < n && /\s/.test(html[k])) k++; if (html[k] === '"' || html[k] === "'") { const e = html.indexOf(html[k], k + 1); if (e < 0) { j = n; break; } j = e; } }
    }
    if (j >= n) break;
    const tag = html.slice(lt, j + 1); const name = m[1].toLowerCase(); fn('tag', tag, name); i = j + 1;
    if (tag[1] !== '/' && (name === 'script' || name === 'style')) {
      let e = i; while ((e = low.indexOf('</' + name, e)) >= 0 && !/[\s/>]/.test(low[e + name.length + 2] || '>')) e += 2;
      const close = e < 0 ? -1 : html.indexOf('>', e);
      fn('raw', html.slice(i, e < 0 ? n : e), tag);
      i = close < 0 ? n : close + 1;
    }
  }
}

/** Join a folder's page into one document: its own css and scripts inlined, its own pictures and sounds as data:
 *  addresses, anything from outside left out, and the strict policy first. online: https:// scripts, styles, pictures
 *  and fonts are kept as they are, under VIEW_CSP_ONLINE. Files outside the folder, or reached
 *  through a link, are left out. The page and every file it inlines count toward max. Throws { status, message } when
 *  the page cannot be shown. */
export function joinSite(dir, { file = 'index.html', max = VIEW_MAX, online = false } = {}) {
  const root = realIn(dir);
  const page = root && path.join(root, file);
  if (!page || linkOnPath(root, page) || !fs.existsSync(page) || !fs.statSync(page).isFile()) throw no(404, 'This folder has no index.html to show.');
  const size = fs.statSync(page).size;
  if (size > PAGE_MAX) throw no(413, PAGE_TOO_LARGE);
  let total = size; if (total > max) throw no(413, TOO_LARGE);
  const local = (ref) => !/^([a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(ref.trim()) && ref.trim() !== '';
  const read = (ref, base) => {
    if (!local(ref)) return null;
    let rel; try { rel = decodeURIComponent(ref.trim().replace(/[?#].*$/, '')); } catch { return null; }
    const abs = path.resolve(base, rel);
    if (!inside(root, abs) || linkOnPath(root, abs)) return null;
    let st; try { st = fs.statSync(abs); } catch { return null; }
    if (!st.isFile()) return null;
    total += st.size; if (total > max) throw no(413, TOO_LARGE);
    return { abs, bytes: fs.readFileSync(abs) };
  };
  const web = (ref) => online && /^https:\/\/[^/\s]/i.test(String(ref).trim());   // kept as it is only with the switch on
  const outside = (ref) => /^\s*([a-z][a-z0-9+.-]*:|\/\/)/i.test(String(ref)) && !/^\s*(data|blob):/i.test(String(ref));
  const dataUri = (f) => `data:${TYPES[path.extname(f.abs).toLowerCase()] || 'application/octet-stream'};base64,${f.bytes.toString('base64')}`;
  // css: url(...) and @import found with indexOf; an unclosed url( ends the text, as it does in a browser
  const css = (text, base, depth = 0) => {
    text = String(text); const low = text.toLowerCase(); let out = ''; let i = 0;
    const seen = {};   // the next place of each word, found again only once it is passed: one pass over the text
    const next = (word, from) => { const c = seen[word]; if (c !== undefined && (c === -1 || c >= from)) return c; return (seen[word] = low.indexOf(word, from)); };
    while (i < text.length) {
      const u = next('url(', i); const at = next('@import', i);
      const k = u < 0 ? at : at < 0 ? u : Math.min(u, at);
      if (k < 0) { out += text.slice(i); break; }
      out += text.slice(i, k);
      if (k === at) {
        const e = next(';', k); const stmt = text.slice(k, e < 0 ? text.length : e + 1);
        const ref = (/^@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)/i.exec(stmt) || [])[2];
        if (ref && web(ref)) { out += stmt; i = e < 0 ? text.length : e + 1; continue; }
        const f = ref && depth < 3 ? read(ref, base) : null;
        out += f ? css(f.bytes.toString('utf8'), path.dirname(f.abs), depth + 1) : '';
        i = e < 0 ? text.length : e + 1; continue;
      }
      let j = k + 4; while (j < text.length && /\s/.test(text[j])) j++;
      const q = text[j] === '"' || text[j] === "'" ? text[j] : '';
      const end = q ? text.indexOf(q, j + 1) : text.indexOf(')', j);
      const close = end < 0 ? -1 : q ? text.indexOf(')', end) : end;
      if (close < 0) { out += 'none'; break; }
      const ref = (q ? text.slice(j + 1, end) : text.slice(j, end)).trim();
      if (/^data:/i.test(ref) || web(ref)) out += text.slice(k, close + 1);
      else { const f = read(ref, base); out += f ? `url(${dataUri(f)})` : 'none'; }
      i = close + 1;
    }
    return out;
  };
  const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null; };
  const setAttr = (tag, name, value) => tag.replace(new RegExp(`(\\s${name}\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s>]+)`, 'i'), (m, a) => `${a}"${value}"`);
  const noAttr = (tag, name) => tag.replace(new RegExp(`\\s${name}\\s*=\\s*("[^"]*"|'[^']*'|[^\\s>]+)`, 'gi'), '');
  const IMPORTS = /(^|[^\w$.])import\s*(\(|['"]|[\w$*{][^;]*?\bfrom\s*['"])/m;
  const base = path.dirname(page);
  const out = []; let raw = null;   // raw: what to do with the text of the script just opened (keep, check, or drop)
  scan(fs.readFileSync(page, 'utf8').replace(/\u0000/g, ''), (kind, text, name) => {
    if (kind === 'text' || kind === 'comment') { out.push(text); return; }
    if (kind === 'raw') {
      if (/^<style/i.test(name)) { out.push(css(text, base), '</style>'); return; }
      const r = raw; raw = null;
      if (r === 'drop') return;
      if (r === 'module' && IMPORTS.test(text)) throw no(422, MODULE_LINE);
      out.push(r === 'file' ? '' : text.replace(/<\/script/gi, '<\\/script'), '</script>'); return;
    }
    let tag = text;
    if (name === 'script' && tag[1] !== '/') {
      const src = attr(tag, 'src'); const isModule = /^module$/i.test(String(attr(tag, 'type') || '').trim());
      if (src == null) { out.push(tag); raw = isModule ? 'module' : 'keep'; return; }
      if (web(src)) { out.push(tag); raw = 'file'; return; }
      const f = read(src, base); if (!f) { raw = 'drop'; return; }   // an outside or missing file: the whole script is left out
      const code = f.bytes.toString('utf8'); if (isModule && IMPORTS.test(code)) throw no(422, MODULE_LINE);
      out.push(noAttr(tag, 'src'), code.replace(/<\/script/gi, '<\\/script')); raw = 'file'; return;
    }
    if (name === 'link') {
      const href = attr(tag, 'href'); if (href == null) { out.push(tag); return; }
      if (web(href)) { out.push(tag); return; }
      const f = read(href, base); if (!f) return;
      out.push(/stylesheet/i.test(String(attr(tag, 'rel') || '')) ? `<style>${css(f.bytes.toString('utf8'), path.dirname(f.abs))}</style>` : setAttr(tag, 'href', dataUri(f))); return;
    }
    if (name === 'base' || (name === 'meta' && /^refresh$/i.test(String(attr(tag, 'http-equiv') || '').trim()))) return;
    tag = tag.replace(/(\sstyle\s*=\s*)("([^"]*)"|'([^']*)')/gi, (m, a, v, d, q) => `${a}"${css(d ?? q, base).replace(/"/g, "'")}"`);
    if (MEDIA.has(name)) {
      for (const at of ['src', 'poster']) { const ref = attr(tag, at); if (ref == null || web(ref)) continue; const f = read(ref, base); if (f) tag = setAttr(tag, at, dataUri(f)); else if (outside(ref)) tag = noAttr(tag, at); }
      const set = attr(tag, 'srcset'); if (set != null && /(^|,)\s*([a-z][a-z0-9+.-]*:|\/\/)/i.test(set) && !set.split(',').every((x) => web(x))) tag = noAttr(tag, 'srcset');
    }
    for (const at of [...(OUTER[name] || []), 'background']) { const ref = attr(tag, at); if (ref != null && !web(ref) && outside(ref)) tag = noAttr(tag, at); }
    out.push(tag);
  });
  const html = out.join('');
  const meta = `<meta http-equiv="content-security-policy" content="${online ? VIEW_CSP_ONLINE : VIEW_CSP}">`;
  const dt = /^\s*<!doctype[^>]*>/i.exec(html);
  return { html: dt ? `${dt[0]}\n${meta}${html.slice(dt[0].length)}` : `<!doctype html>\n${meta}${html}` };
}
