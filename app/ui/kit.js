// The shell kit. Every module page gets this object as `ui`. Plain DOM, no framework.
// The window's token. In the open desk (one person, no PIN) the page is served with it in the meta tag; otherwise a
// window gets its token by entering (People chooser), and we keep it for this window alone in sessionStorage so a reload
// stays with the same person. It is read at call time, so entering, switching or locking takes effect at once.
let SESSION = document.querySelector('meta[name="apd-session"]')?.content || '';
try { if (!SESSION) SESSION = sessionStorage.getItem('apd-session') || ''; } catch {}
export const session = () => SESSION;
export const setSession = (t) => { SESSION = t || ''; try { if (SESSION) sessionStorage.setItem('apd-session', SESSION); else sessionStorage.removeItem('apd-session'); } catch {} };
import { icon } from './icons.js';
export { icon };
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** h('div', { class: 'card', onclick }, child, 'text', [more]) */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;                 // caller is responsible: only pass trusted or escaped markup
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  const add = (c) => { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c instanceof Node ? c : document.createTextNode(String(c))); };
  children.forEach(add);
  return el;
}

// A fetch that never reached the desk (no answer at all, not even an error page) is marked, so the plain line can say the
// desk is not answering. A stop the page asked for (AbortError) stays as it is.
async function reach(url, opts) {
  try { return await fetch(url, opts); }
  catch (e) { if (e?.name === 'AbortError') throw e; throw Object.assign(new Error(String(e?.message || 'fetch failed')), { deskDown: true, cause: e }); }
}
export async function api(path, { method, body, signal, raw } = {}) {
  const url = path.startsWith('/') ? path : '/api/' + path;
  const opts = { method: method || (body !== undefined ? 'POST' : 'GET'), headers: { 'x-apd-session': SESSION }, signal };
  if (body !== undefined) {
    if (body instanceof FormData || body instanceof Blob || body instanceof ArrayBuffer) opts.body = body;
    else { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  }
  const r = await reach(url, opts);
  if (raw) return r;
  let data = null; const text = await r.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = { text }; }
  if (!r.ok) throw Object.assign(new Error(data?.error || `Request failed (${r.status})`), { status: r.status, data });
  return data;
}
/** POST and read an NDJSON stream line by line (model replies). Returns the last line. */
export async function apiStream(path, body, onLine, { signal } = {}) {
  const r = await reach(path.startsWith('/') ? path : '/api/' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-apd-session': SESSION }, body: JSON.stringify(body), signal });
  if (!r.ok) { let e = null; try { e = await r.json(); } catch {} throw Object.assign(new Error(e?.error || `Request failed (${r.status})`), { status: r.status, data: e }); }
  const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = ''; let last = null;
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue; try { last = JSON.parse(line); onLine?.(last); } catch {} }
  }
  return last;
}

// ---- small pieces, same look as the preview
export const pill = (text, kind = '') => h('span', { class: 'pill ' + kind }, text);                 // kind: run | ok | wait | stop
export const btn = (text, { kind = '', onClick, title, disabled, type = 'button', ...rest } = {}) => h('button', { class: 'btn ' + kind, type, title, disabled, onclick: onClick, ...rest }, text);   // kind: '' | ghost | sm | 'ghost sm' | stop | ok
export const card = (attrs, ...children) => { if (attrs instanceof Node || typeof attrs === 'string' || Array.isArray(attrs)) return h('div', { class: 'card' }, attrs, ...children); const { class: c = '', ...rest } = attrs || {}; return h('div', { class: 'card ' + c, ...rest }, ...children); };
export function meter(p, { live = false, style } = {}) { const b = h('b', { class: live ? 'live' : '', style: { width: Math.round(Math.max(0, Math.min(1, p)) * 100) + '%' } }); const m = h('div', { class: 'meter', style }, b); m.set = (v) => { b.style.width = Math.round(Math.max(0, Math.min(1, v)) * 100) + '%'; }; return m; }
export function sw(on, label, onChange, attrs = {}) { const b = h('button', { class: 'sw', type: 'button', 'aria-pressed': String(!!on), 'aria-label': label, ...attrs, onclick: async () => { const next = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(next)); try { const r = await onChange?.(next); if (r === false) b.setAttribute('aria-pressed', String(!next)); } catch (e) { b.setAttribute('aria-pressed', String(!next)); toast(e.message, 'err'); } } }); return b; }
export function seg(options, index = 0, onChange) { const el = h('div', { class: 'seg' }, options.map((o, i) => h('button', { type: 'button', 'aria-pressed': String(i === index), onclick: () => { [...el.children].forEach((x, k) => x.setAttribute('aria-pressed', String(k === i))); onChange?.(o, i); } }, o))); el.set = (i) => [...el.children].forEach((x, k) => x.setAttribute('aria-pressed', String(k === i))); return el; }
export const line = (title, desc, ...right) => h('div', { class: 'line' }, h('div', null, h('b', null, title), desc ? h('span', { class: 'd' }, desc) : null), ...right);
export const av = (name, cls = '') => h('span', { class: 'av ' + cls }, String(name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase());
/** An empty state: one icon and one short line. */
export const empty = (text, name = 'inbox') => h('div', { class: 'empty' }, icon(name), h('p', null, text));
/** Ready asks for an empty page: readyAsks([{ icon, label, text, needs? }], { ui }) -> a row of at most three chips (a sign
 *  and at most six words). A press puts the full text in Chat's box the way Jump does and opens Chat: nothing is sent.
 *  An ask whose module (needs) is off is left out; with Chat off, or no model that can answer, the row stays hidden. */
let modelAt = 0, modelP = null;
const modelCanAnswer = () => {
  if (!modelP || Date.now() - modelAt > 60000) { modelAt = Date.now(); modelP = api('model/active').then(r => (r?.active || []).some(p => p.ok && ((p.models || []).length || p.keys || p.kind === 'router'))).catch(() => null); }
  return modelP;
};
const READY_CSS = '.ready-asks{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:4px auto 0;padding:0 12px;max-width:100%}.ready-asks .chip{min-width:0;max-width:100%}.ready-asks .chip>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
export function readyAsks(asks, { ui } = {}) {
  const on = (id) => !id || typeof ui?.moduleOn !== 'function' || ui.moduleOn(id);
  const list = (asks || []).filter(a => a && a.label && a.text && on(a.needs)).slice(0, 3);
  const el = h('div', { class: 'ready-asks', role: 'group', 'aria-label': 'Ready asks', 'data-apd': 'ready-asks' });
  if (!list.length || !on('chat')) { el.hidden = true; return el; }
  if (typeof document !== 'undefined' && document.head && !document.getElementById('apd-ready-asks-css')) document.head.append(h('style', { id: 'apd-ready-asks-css' }, READY_CSS));
  const sign = (name) => { try { return icon(name || 'spark'); } catch { return icon('spark'); } };
  el.append(...list.map(a => {
    capWords('A ready ask', a.label, 6);
    return h('button', { class: 'chip', type: 'button', title: a.text, onclick: () => { try { sessionStorage.setItem('apd-prefill', a.text); if (a.needsBusiness) sessionStorage.setItem('apd-prefill-chip', JSON.stringify({ text: a.text, needsBusiness: true })); else sessionStorage.removeItem('apd-prefill-chip'); } catch {} ui?.go?.('chat'); } }, sign(a.icon), h('span', null, a.label));
  }));
  modelCanAnswer().then(ok => { if (ok === false) el.hidden = true; });
  return el;
}
/** A small "i" control: the explaining sentence sits behind it, in a small pop-over opened by a press (or Enter or Space
 *  on the focused button); Escape, a second press or a press anywhere else closes it. Only one is open at a time. */
let openHint = null;
export function hint(text, { title } = {}) {
  const name = title ? `More about ${title}` : 'More about this';   // with a title the name says what it explains
  const b = h('button', { class: 'hint ico', type: 'button', 'aria-label': name, title: name, 'aria-expanded': 'false' }, icon('hint'));
  let pop = null;
  const onKey = (e) => { if (e.key === 'Escape' && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); close(true); } };
  const onDown = (e) => { if (!b.contains(e.target) && !pop?.contains(e.target)) close(); };
  const close = (focus) => {
    if (!pop) return;
    if (focus === true) b.focus?.({ preventScroll: true });
    pop.remove(); pop = null; b.setAttribute('aria-expanded', 'false'); b.removeAttribute('aria-controls');
    document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onDown, true);
    if (openHint === close) openHint = null;
  };
  const open = () => {
    openHint?.(); openHint = close;
    // a title line (the label it explains) when given, the sentence, and a pointer aimed at the "i"
    const ptr = h('span', { class: 'ptr', 'aria-hidden': 'true' });
    pop = h('div', { class: 'hint-pop', role: 'note', id: 'hint-' + Math.random().toString(36).slice(2, 9) }, ptr, title ? h('div', { class: 'ph' }, icon('info'), title) : null, title ? h('div', null, text) : text);
    // in the page body, under the button, so a box that cuts its overflow never cuts the pop-over
    document.body.append(pop);
    try {
      const r = b.getBoundingClientRect(); const vw = window.innerWidth || 360, vh = window.innerHeight || 640; const w = Math.min(270, vw - 24);
      const left = Math.round(Math.max(12, Math.min(r.left - 12, vw - w - 12)));
      Object.assign(pop.style, { position: 'fixed', top: Math.round(r.bottom + 10) + 'px', left: left + 'px', width: w + 'px', maxWidth: w + 'px', zIndex: '60' });
      const ph = pop.getBoundingClientRect().height || 0;
      if (ph && r.bottom + 10 + ph > vh - 8 && r.top - 10 - ph > 8) { pop.classList.add('up'); pop.style.top = Math.round(r.top - 10 - ph) + 'px'; }
      ptr.style.left = Math.round(Math.max(10, Math.min(w - 24, r.left + r.width / 2 - left - 7))) + 'px';
    } catch {}
    b.setAttribute('aria-expanded', 'true'); b.setAttribute('aria-controls', pop.id);
    document.addEventListener('keydown', onKey, true); document.addEventListener('pointerdown', onDown, true);
  };
  b.addEventListener('click', (e) => { e.stopPropagation(); if (pop) close(); else open(); });
  b.close = close;
  return b;
}
// a hint left open closes when the page changes or scrolls under it
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') { window.addEventListener('hashchange', () => openHint?.()); window.addEventListener('scroll', (e) => { if (!e.target?.closest?.('.hint-pop')) openHint?.(); }, true); }
export const spinner = () => h('span', { class: 'spin', 'aria-label': 'Working' });
/** table([{ key, label, render?(row) }], rows, { onRow }) */
export function table(cols, rows, { onRow, empty: emptyText = 'Nothing here yet.' } = {}) {
  if (!rows?.length) return empty(emptyText);
  return h('div', { class: 'scroll' }, h('table', null,
    h('thead', null, h('tr', null, cols.map(c => h('th', null, c.label ?? c.key)))),
    h('tbody', null, rows.map(r => h('tr', { class: onRow ? 'pick' : '', onclick: onRow ? () => onRow(r) : null }, cols.map(c => h('td', null, c.render ? c.render(r) : (r[c.key] ?? ''))))))));
}

/** An empty field answers on the spot, beside the field, and nothing is sent: `if (!value) return needs(input, 'Type a token first.')`. */
export function needs(field, words) {
  let n = field._need;
  if (!n || !n.parentNode) { n = h('span', { class: 'saved err', role: 'alert' }); field._need = n; field.after(n); }
  n.textContent = words;
  const clear = () => { n.remove(); field._need = null; };
  field.addEventListener('input', clear, { once: true });
  try { field.focus({ preventScroll: true }); } catch {}
  return false;
}

/** A status chip: kind live (answers, on, saved) | slow | run (running) | fail | off. */
export const statusChip = (text, kind = 'off') => h('span', { class: 'schip ' + kind }, text);

// ---- the template parts (the shell's look for pages; PARTS.md lists them). Each returns one element and does nothing
// on its own: what a press does is the page's callback. A part with no value from the desk is not drawn (null).
const TONES = new Set(['brand', 'info', 'live', 'slow', 'sig']);
/** An icon-only round button. Its name is the aria-label and the hover text. kind: '' | sm | quiet | send. */
export const iconBtn = (name, label, { onClick, kind = '', dot = false, ...rest } = {}) =>
  h('button', { class: ('ib ' + kind).trim(), type: 'button', 'aria-label': label, title: label, onclick: onClick, ...rest }, icon(name), dot ? h('span', { class: 'pdot', 'aria-hidden': 'true' }) : null);
/** A status chip: kind live | slow | info | brand | sig | stop | plain | idle, with an icon or a leading dot. */
export const chip = (text, { kind = 'plain', icon: name, dot = false } = {}) => h('span', { class: 'chip ' + kind }, dot ? h('span', { class: 'pip', 'aria-hidden': 'true' }) : null, name ? icon(name) : null, text);
/** A small pink count (new, finished, waiting). Nothing for 0 or no number. */
export const count = (n, label) => Number(n) > 0 ? h('span', { class: 'count', 'aria-label': label || null, title: label || null }, String(Math.floor(Number(n)))) : null;
/** A section label (12.5px, quiet), with an optional "i" hint beside it. */
export const section = (label, more) => h('div', { class: 'lbl' }, h('span', null, label), more ? hint(more, { title: label }) : null);
/** A tile: one icon top left; one value and one label (at most 3 words) bottom left. tone: brand | info | live | slow | sig.
 *  warm: the orange "waiting" tile. art: one quiet picture of a real series (top right). action: one capsule (top right).
 *  A value the desk did not give (null or undefined) means no tile: null is returned. */
export function tile({ icon: name, value, label, tone = 'brand', warm = false, art, action, onClick } = {}) {
  if (value == null || value === '') return null;
  const t = TONES.has(tone) ? tone : 'brand';
  // a tile that is a button is spoken as one phrase ("Unread mail: 4"), never the two parts run together
  return h(onClick ? 'button' : 'div', { class: 'vtile' + (warm ? ' warm' : ''), type: onClick ? 'button' : null, onclick: onClick || null, 'aria-label': onClick ? `${label}: ${value}` : null },
    h('span', { class: 'ti ' + (warm ? 'slow' : t) }, icon(name || 'spark')),
    art ? h('span', { class: 'art', 'aria-hidden': 'true' }, art) : null,
    action || null,
    h('span', { class: 'val' }, String(value)), h('span', { class: 'lab' }, label));
}
/** A row: a name and one status. lead: an avatar or an icon name. With onClick it is a button; current marks the open one. */
export function row({ name, status, lead, onClick, current = false, ...rest } = {}) {
  const head = typeof lead === 'string' ? h('span', { class: 'ti' }, icon(lead)) : lead || null;
  return h(onClick ? 'button' : 'div', { class: 'nrow', type: onClick ? 'button' : null, onclick: onClick || null, 'aria-current': current ? 'true' : null, ...rest },
    head, h('span', { class: 'nm' }, name), status == null || status === '' ? null : typeof status === 'object' ? status : h('span', { class: 'st' }, String(status)));
}
const SAFE_ICON = { slow: 'eye', stop: 'panic', live: 'shield' };
/** A line that must stay in sight, short and with its icon: slow (orange) for what leaves the PC, is sent or costs money;
 *  stop (red) only for what cannot be undone; live (green) for a reassurance. */
export const safety = (text, kind = 'slow', name) => h('span', { class: 'safe' + (kind === 'slow' ? '' : ' ' + kind) }, icon(name || SAFE_ICON[kind] || 'eye'), text);
/** The approval card: warm glass, the step (icon + words), its safety line, Change (quiet) and the orange Approve. */
export function approval({ title, icon: name = 'check', safety: line, onChange, onApprove, approveLabel = 'Approve', changeLabel = 'Change' } = {}) {
  return h('div', { class: 'appr' },
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'nowrap' } }, h('span', { class: 'appr-t', style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, icon(name), title)),
    line ? safety(line, 'slow') : null,
    h('div', { class: 'row', style: { gap: '6px' } },
      onChange ? btn([icon('edit'), changeLabel], { kind: 'quiet sm', onClick: onChange }) : null,
      onApprove ? btn([icon('check'), approveLabel], { kind: 'go sm', onClick: onApprove }) : null));
}
const ROLE_ICON = { mgr: 'route', res: 'research', sal: 'sales', ops: 'window', cod: 'code', grp: 'users', hum: 'user' };
/** An agent avatar (a rounded square in its identity colour, with its role icon). role: mgr | res | sal | ops | cod | grp | hum.
 *  size: '' | sm | lg. status: live | slow | off (a small dot). label names it for screen readers. */
export function agentAv(role, { size = '', status, label } = {}) {
  const r = ROLE_ICON[role] ? role : 'grp';
  return h('span', { class: ['av', r, size].filter(Boolean).join(' '), role: label ? 'img' : null, 'aria-label': label || null, title: label || null },
    icon(ROLE_ICON[r]), status ? h('span', { class: 'st ' + status, 'aria-hidden': 'true' }) : null);
}
/** A person avatar: a circle with initials on a soft family colour. tone: '' (brand) | lv | sg | sk. */
export const personAv = (name, { tone = '', size = '' } = {}) => av(name, ['p', tone, size].filter(Boolean).join(' '));
/** Capsule tabs: [{ label, icon }] or labels; the chosen one is lifted. onChange(option, index). */
export function tabs(options, index = 0, onChange) {
  const el = h('div', { class: 'tabbar', role: 'tablist' }, options.map((o, i) => {
    const opt = typeof o === 'string' ? { label: o } : o;
    return h('button', { type: 'button', role: 'tab', 'aria-selected': String(i === index), onclick: () => { [...el.children].forEach((x, k) => x.setAttribute('aria-selected', String(k === i))); onChange?.(o, i); } }, opt.icon ? icon(opt.icon) : null, opt.label);
  }));
  return el;
}
/** Six dots in two columns: the handle of a row that can be dragged. Hidden from screen readers. */
export const gripIcon = () => icon('grip');
/** An arrow up or down: move a row one place. The button around it carries the name. */
export const arrowIcon = (dir = 'up') => icon(dir === 'down' ? 'arrow-down' : 'arrow-up');

/** A page title (at most 3 words, display 34px) with at most one short sub-line. */
export const pageTitle = (title, sub) => h('div', { class: 'phead' }, h('div', { class: 't' }, h('h2', { class: 'ptitle' }, title), sub ? h('p', { class: 'psub' }, sub) : null));

// ---- the parts of a Settings form (template t5) for the sections modules draw: the same head, row and kept line as the
// core sections, so every section reads as one page. Their look is in settings.css and settings-sections.css.
/** A form card's head: its icon in a small tile, a title of at most 3 words, an "i" only when the title alone does not
 *  say what the card does, and an optional part at the end (a switch, a saved mark, one button). */
export const formHead = (name, title, { tone = 'brand', more, end } = {}) => h('div', { class: 'stg-ch' },
  h('span', { class: 'ti ' + tone }, icon(name)), h('h3', null, title), more ? hint(more, { title }) : null, end ? h('span', { class: 'grow' }) : null, end || null);
/** A form row: the label on the left (an "i" only where the label does not explain the effect), the controls on the right. */
export const formRow = (label, more, ...right) => h('div', { class: 'line' }, h('div', { class: 'lk' }, h('b', null, label), more ? hint(more, { title: label }) : null), ...right);
/** Lines that stay in sight under a row: what leaves the PC, what costs money, what cannot be undone (ui.safety lines). */
export const keep = (...lines) => lines.some(Boolean) ? h('div', { class: 'stg-keep' }, ...lines) : null;
/** One item of a list in a form: an icon, the name, ONE fact or status, a short time, and the actions (named icon buttons). */
export function formItem({ icon: name, name: title, fact, status, time, actions = [], ...rest } = {}) {
  return h('div', { class: 'line fitem', ...rest },
    name ? h('span', { class: 'ti' }, icon(name)) : null,
    h('div', { class: 'fi-t' }, h('span', { class: 'fi-n' }, title), fact == null || fact === '' ? null : typeof fact === 'object' ? fact : h('span', { class: 'fi-f' }, String(fact))),
    status || null, time ? h('span', { class: 'fi-w' }, time) : null,
    actions.filter(Boolean).length ? h('span', { class: 'fi-a' }, ...actions.filter(Boolean)) : null);
}
/** A page's own stylesheet, linked once into the head. */
export const linkCss = (id, href) => { if (typeof document !== 'undefined' && document.head && !document.getElementById(id)) document.head.append(h('link', { id, rel: 'stylesheet', href })); };

// ---- the mark beside a field that saves by itself. Every automatic save answers back at once, in plain sight:
// "Saving…" while it saves, then a small drawn tick whose hover text and name say "Saved", or a cross with the reason when
// it did not save (the field gets its old value back). One helper, so every page shows a save the same way.
const TICK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 10.5 8.3 14 15.5 6"/></svg>';
const CROSS = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>';
export function savedMark() {
  const m = h('span', { class: 'saved', role: 'status', 'aria-live': 'polite' });
  const show = (state, html, words, title) => {
    clearTimeout(m._t); m.className = 'saved' + (state ? ' ' + state : ''); m.dataset.saved = state || '';
    m.innerHTML = html; if (words) m.append(h('span', { class: state === 'ok' ? 'vh' : '' }, words));
    if (title) { m.title = title; m.setAttribute('aria-label', title); } else { m.removeAttribute('title'); m.removeAttribute('aria-label'); }
  };
  m.saving = () => show('busy', '<span class="spin" aria-hidden="true"></span>', 'Saving…', 'Saving…');
  m.ok = (word = 'Saved') => { show('ok', TICK, word, word); m._t = setTimeout(() => show('', '', '', ''), 4000); };
  m.fail = (reason) => { const why = reason ? plainError(reason) : 'it did not save'; show('err', CROSS, 'Not saved: ' + why, 'Not saved: ' + why); };
  m.clear = () => show('', '', '', '');
  /** Run one save: Saving…, then the tick or the cross. With field, a failed save puts the field's old value back. */
  m.run = async (save, { field, old, word } = {}) => {
    m.saving();
    try { const r = await save(); if (r === false) throw new Error('it did not save'); m.ok(word); return true; }
    catch (e) { if (field && old !== undefined) { if (field.type === 'checkbox') field.checked = !!old; else field.value = old ?? ''; } m.fail(e); return false; }
  };
  return m;
}

// ---- what the desk is doing now, for the footer line: a page announces an activity when it starts and ends it when done.
//   const end = ui.announce('Scanning this PC…'); try { … } finally { end(); }
const acts = new Map(); const actFns = new Set(); let actSeq = 0;
const tellActs = () => { for (const fn of actFns) { try { fn(activities()); } catch {} } };
export function announce(text) {
  const id = ++actSeq; acts.set(id, { id, text: String(text || ''), at: Date.now() }); tellActs();
  let ended = false; return () => { if (ended) return; ended = true; acts.delete(id); tellActs(); };
}
export const activities = () => [...acts.values()];
export const onActivity = (fn) => { actFns.add(fn); return () => actFns.delete(fn); };

// ---- feedback
// One plain line for any failure; a toast, a mark's cross and its hover text, and a test line all use it. Raw program
// text (a failed fetch, a Node, file-system or SQLite message, provider JSON, an error page, "[object Object]") never
// reaches the screen: the raw text goes to the console for whoever needs it. The facts decide, in this order: the desk was
// not reached at all; the desk sent its own code and plain line; the desk answered and a provider or program it uses could
// not be reached; anything else raw gets one honest general line.
export const PLAIN = Object.freeze({
  deskDown: 'The desk is not answering. It may be restarting; try again in a moment.',
  notOnline: 'This PC is not online. Local models still work.',
  unreached: 'A provider or program the desk uses could not be reached. Check that it is running, then try again.',
  general: 'Something went wrong. Please try again.',
});
const BROWSER_NET = /^(failed to fetch|load failed|networkerror when attempting|network request failed)/i;
const RAW_NET = /^fetch failed|\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENETDOWN|socket hang up|getaddrinfo)\b/i;
const RAW_CODE = /^request failed \(\d+\)|cannot read propert|is not (a function|defined|iterable)|\bundefined\b|\bnull\b|\bNaN\b|\[object |unexpected (token|end of)|in JSON at|is not valid JSON|SQLITE_|\bat \S+ \(|^(Type|Range|Syntax|Reference)Error\b|(^|[\s'"(])[\\/][\w.-]+[\\/]|\b[A-Za-z]:\\|^\s*[{[]|<\/?[a-z!][^>]*>|\n\s*at /i;
const RAW_SYS = /\bE[A-Z]{3,}\b|\bERR_[A-Z_]+/;   // a system code (ENOENT, EACCES, ERR_INVALID_URL): case counts
export function plainError(e) {
  const raw = typeof e === 'string' ? e : e?.message;
  const text = String(raw ?? '').trim();
  const code = typeof e === 'object' && e ? String(e.data?.code || e.code || '') : '';
  const said = (line) => { if (text && text !== line) console.warn('[desk]', text); return line; };
  if (typeof e === 'object' && e && (e.deskDown || (e.status == null && e.name === 'TypeError' && BROWSER_NET.test(text)))) return said(PLAIN.deskDown);
  if (!text && !code) return PLAIN.general;
  if (code === 'not_online') return said(PLAIN.notOnline);
  if (RAW_NET.test(text)) return said(PLAIN.unreached);
  if (BROWSER_NET.test(text)) return said(PLAIN.deskDown);   // the same words as a plain string: only the browser writes them
  if (!text || RAW_CODE.test(text) || RAW_SYS.test(text)) return said(PLAIN.general);
  return text;
}
export function toast(text, kind = '', ms = 0) { const t = h('div', { class: 'toast ' + kind }, kind === 'ok' ? icon('check') : kind === 'err' ? icon('warning') : null, text && typeof text === 'object' && !(text instanceof Error) ? text : plainError(text)); $('#toasts').append(t); setTimeout(() => t.remove(), ms || (kind === 'err' ? 7000 : 3500)); return t; }
export function modal({ title, body, actions = [], wide = false, onClose } = {}) {
  const host = $('#modal');
  const opener = document.activeElement;
  // closing hands the focus back to what opened the dialog
  const close = (v) => { host.hidden = true; host.replaceChildren(); host._close = null; onClose?.(v); if (opener && opener !== document.body && opener.isConnected) opener.focus?.({ preventScroll: true }); };
  host._close = close; host._hash = location.hash;   // the shell closes a pop-up left open when the owner moves to another page
  const box = h('div', { class: 'card', style: wide ? { maxWidth: '860px' } : null },
    title ? h('h3', null, title) : null,
    typeof body === 'string' ? h('p', { class: 'sub' }, body) : body,
    h('div', { class: 'row' }, h('span', { class: 'grow' }), actions.map(a => btn(a.label, { kind: a.kind ?? 'ghost', onClick: async () => { const r = await a.onClick?.(); if (r !== false) close(a.value); } }))));
  host.replaceChildren(box); host.hidden = false;
  host.onclick = (e) => { if (e.target === host) close(undefined); };
  // the first button is the safe one (Cancel, Close), so Enter never lands on a destructive choice by itself
  setTimeout(() => { if (host._close === close && !box.contains(document.activeElement)) box.querySelector('.row button')?.focus({ preventScroll: true }); }, 0);
  return { close, box };
}
// Esc closes the dialog on top and nothing under it; the shell's pop-up list waits for the next press.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.shiftKey && openHint) { e.preventDefault(); e.stopImmediatePropagation(); openHint(true); return; }   // an open note closes first
  const host = document.getElementById('modal');
  if (e.key !== 'Escape' || e.shiftKey || !host || host.hidden || !host._close) return;
  e.preventDefault(); e.stopImmediatePropagation(); host._close(undefined);
}, true);
export const confirm = (text, { ok = 'Yes', cancel = 'Cancel', title = 'Are you sure?', kind = '' } = {}) => new Promise((resolve) => modal({ title, body: text, actions: [{ label: cancel, onClick: () => resolve(false) }, { label: ok, kind, onClick: () => resolve(true) }], onClose: () => resolve(false) }));
export const ask = (title, { value = '', placeholder = '', ok = 'Save', multiline = false } = {}) => new Promise((resolve) => {
  const input = multiline ? h('textarea', { placeholder }, value) : h('input', { type: 'text', value, placeholder, style: { width: '100%' } });
  modal({ title, body: input, actions: [{ label: 'Cancel', onClick: () => resolve(null) }, { label: ok, kind: '', onClick: () => resolve(input.value) }], onClose: () => resolve(null) });
  setTimeout(() => input.focus(), 30);
});

// ---- formatting in the owner's zone and currency (never UTC or $ unless the owner chose them)
const device = Intl.DateTimeFormat().resolvedOptions();
let prefs = { timeZone: device.timeZone, locale: device.locale, currency: '' };   // the computer's own until settings load; no guessed currency
export const setPrefs = (p) => { prefs = { ...prefs, ...p }; };
// A stored zone, locale or currency can be mistyped. Each is checked the first time it is used and, when the browser does
// not accept it, the computer's own zone and style are used, so no screen ever fails because of what was typed in Settings.
const okCache = new Map();
const accepted = (kind, value, test) => { const k = kind + '|' + value; if (!okCache.has(k)) { let r = null; try { r = test(value); } catch {} okCache.set(k, r); } return okCache.get(k); };
const zone = () => accepted('z', prefs.timeZone, (z) => { new Intl.DateTimeFormat('en', { timeZone: z }); return z; }) || device.timeZone;
const loc = () => accepted('l', prefs.locale, (l) => Intl.getCanonicalLocales(String(l).trim().replace(/_/g, '-'))[0]) || device.locale;
const cur = (c) => accepted('c', c, (x) => (x && Intl.supportedValuesOf('currency').includes(String(x).toUpperCase()) ? String(x).toUpperCase() : null));
const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d; };
const dayKey = (d) => d.toLocaleDateString('en-CA', { timeZone: zone() });
/** "3 sources", "1 source": the number, then the word (many defaults to one + "s"). */
export const plural = (n, one, many) => `${Number(n || 0).toLocaleString(loc())} ${Number(n) === 1 ? one : (many || one + 's')}`;
const timeIn = (d) => d.toLocaleTimeString(loc(), { hour: 'numeric', minute: '2-digit', timeZone: zone() });
export const fmt = {
  time: (iso) => { const d = iso && when(iso); return d ? timeIn(d) : ''; },
  date: (iso) => { const d = iso && when(iso); return d ? d.toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: zone() }) : ''; },
  when: (iso) => { const d = iso && when(iso); if (!d) return ''; return dayKey(d) === dayKey(new Date()) ? timeIn(d) : d.toLocaleDateString(loc(), { day: 'numeric', month: 'short', timeZone: zone() }) + ', ' + timeIn(d); },
  ago: (iso) => { const d = iso && when(iso); if (!d) return ''; const s = Math.max(0, (Date.now() - d.getTime()) / 1000); if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago'; return Math.floor(s / 86400) + ' d ago'; },
  // Money is kept in minor units (cents). Whole amounts of 100 or more show as whole units; a smaller amount, or one with cents, keeps its
  // cents so it is true ("$0.42"), and less than one cent reads "less than $0.01", never "$0" for money that was spent.
  money: (minor, currency = prefs.currency) => {
    const n = (Number(minor) || 0) / 100; const c = cur(currency); const abs = Math.abs(n);
    const digits = () => { try { return c ? new Intl.NumberFormat('en', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits : 2; } catch { return 2; } };
    // an amount in a currency that is not the owner's own is named by its code ("USD 4,000"), never by a bare sign
    const mine = cur(prefs.currency); const other = c && mine && c !== mine;
    const one = (v, small) => { const o = c ? { style: 'currency', currency: c, ...(other ? { currencyDisplay: 'code' } : {}) } : {}; try { return new Intl.NumberFormat(loc(), small ? { ...o, minimumFractionDigits: v === Math.round(v) ? 0 : Math.min(2, digits()), maximumFractionDigits: Math.min(2, digits()) } : { ...o, maximumFractionDigits: 0 }).format(v); } catch { return String(v); } };
    if (abs > 0 && abs < 0.005) return 'less than ' + one(0.01, true) + (n < 0 ? ' below zero' : '');
    return one(n, abs < 100 || Math.round(n * 100) % 100 !== 0);   // an amount with cents keeps them
  },
  bytes: (n) => { n = Number(n) || 0; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; } return (i ? n.toFixed(1) : n) + ' ' + u[i]; },
  pct: (p) => Math.round((Number(p) || 0) * 100) + '%',
};

/** A small, safe Markdown renderer: escapes first, then formats. Returns an element with class "md". */
export function md(text) {
  const src = String(text ?? '');
  const blocks = []; let s = src.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => { blocks.push(`<pre><code>${esc(code.replace(/\n$/, ''))}</code></pre>`); return `\u0000${blocks.length - 1}\u0000`; });
  s = esc(s);
  const inline = (t) => t.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  const out = []; const lines = s.split('\n'); let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\u0000\d+\u0000$/.test(l.trim())) { out.push(blocks[Number(l.trim().replace(/\u0000/g, ''))]); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
      const row = (x) => x.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = row(l); i += 2; const body = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { body.push(row(lines[i])); i++; }
      out.push(`<div class="scroll"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`); continue;
    }
    const hm = l.match(/^(#{1,4})\s+(.*)$/); if (hm) { out.push(`<h${Math.min(3, hm[1].length)}>${inline(hm[2])}</h${Math.min(3, hm[1].length)}>`); i++; continue; }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d+[.)]\s+/.test(l); const items = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) { items.push(inline(lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, ''))); i++; }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(x => `<li>${x}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`); continue;
    }
    if (/^&gt;\s?/.test(l)) { const q = []; while (i < lines.length && /^&gt;\s?/.test(lines[i])) { q.push(inline(lines[i].replace(/^&gt;\s?/, ''))); i++; } out.push(`<blockquote>${q.join('<br>')}</blockquote>`); continue; }
    if (!l.trim()) { i++; continue; }
    const para = []; while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s|^\s*([-*•]|\d+[.)])\s+|^\u0000\d+\u0000$|^&gt;/.test(lines[i]) && !(/^\s*\|.*\|\s*$/.test(lines[i]) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || ''))) { para.push(inline(lines[i])); i++; }
    out.push(`<p>${para.join('<br>')}</p>`);
  }
  return h('div', { class: 'md', html: out.join('') });
}

// ---- the signs (SIGNALS.md section 3): one element each, null when given no value, nothing fetched or stored inside a
// part; what a press does is the caller's callback. A word limit over its cap is said in the console and fails a test
// (tests set globalThis.__apdStrictSigns); the text itself is never cut.
const wordsIn = (s) => String(s ?? '').split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
/** Over a cap or outside a closed list: a console line in use, an error in tests. */
export function signWarn(msg) { if (globalThis.__apdStrictSigns) throw new Error(msg); console.warn('[desk] ' + msg); }
const capWords = (what, text, max) => { const n = wordsIn(text); if (n > max) signWarn(`${what} has ${n} words, at most ${max}: "${text}"`); };
const named = (el, label) => { if (label) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', label); el.setAttribute('title', label); } return el; };
// A day from the desk: a plain ISO day ("2026-12-04") is a calendar day and is never moved by a zone; a full time is read
// as the day it was in the owner's zone. Both come back as a plain day, drawn at noon UTC so no zone moves it.
const plainDay = (iso) => { if (!iso) return null; const s = String(iso); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const d = when(s); return d ? dayKey(d) : null; };
const dayDate = (day) => new Date(day + 'T12:00:00Z');
const dayFmt = (opts) => { try { return new Intl.DateTimeFormat(loc(), { ...opts, timeZone: 'UTC' }); } catch { return new Intl.DateTimeFormat('en', { ...opts, timeZone: 'UTC' }); } };
/** A day in the owner's zone and locale: short ("4 Dec"), with its year ("4 Dec 2026"), or spoken in full ("4 December 2026"). */
fmt.day = (iso, { year = false, long = false } = {}) => { const d = plainDay(iso); return d ? dayFmt({ day: 'numeric', month: long ? 'long' : 'short', ...(year || long ? { year: 'numeric' } : {}) }).format(dayDate(d)) : ''; };
/** A range of days: one day "4 Dec 2026"; two "4 to 6 Dec 2026" (the order the owner's locale uses). */
fmt.days = (a, b) => {
  const x = plainDay(a), y = plainDay(b || a); if (!x && !y) return '';
  if (!x || !y || x === y) return fmt.day(x || y, { year: true });
  const [p, q] = x < y ? [x, y] : [y, x]; const f = dayFmt({ day: 'numeric', month: 'short', year: 'numeric' });
  try { return f.formatRange(dayDate(p), dayDate(q)).replace(/\s*[–—]\s*/, ' to '); } catch { return f.format(dayDate(p)) + ' to ' + f.format(dayDate(q)); }
};

// 1. State: one word list everywhere. Red is only for Failed; grey for off; sky for running; the warm colour for what waits
// for a yes (Waiting), as the owner's sheet draws it.
export const STATES = Object.freeze({
  'Ready': ['live', 'check'], 'Off': ['idle', 'minus'],
  'Not offered here': ['idle', 'minus'], 'Waiting': ['slow', 'wait'], 'Running': ['info', 'refresh'], 'Failed': ['stop', 'warning'],
});
/** Readiness words some callers still pass in: known, so nothing warns, and drawn as nothing (the owner's rule: what ships
 *  never says a part of the desk is unfinished; the true state stays in the caller's data). */
const QUIET_STATES = new Set(['Partly works', 'Not yet']);
/** stateSign('Ready', { title: 'Ready: last answer 9 Dec' }) -> span.chip.live. (ui.state is the desk's own state, so the part has this name.) */
export function stateSign(word, { title } = {}) {
  if (word == null || word === '' || QUIET_STATES.has(word)) return null;
  const s = STATES[word]; if (!s) signWarn(`"${word}" is not a state word`);
  const [kind, name] = s || ['idle', null];
  const c = chip(word, { kind, icon: name || undefined }); c.dataset.state = word;
  if (title && title !== word) { c.setAttribute('title', title); c.setAttribute('role', 'img'); c.setAttribute('aria-label', title); }
  return c;
}

// 2. Fit: the bar is this PC's room, the tick is the largest size that is still quick enough. Minutes are the desk's estimate.
export function fitMinutes(state, seconds) {
  const s = Number(seconds); if (!Number.isFinite(s) || s <= 0) return null;
  if (state === 'fits') return Math.min(5, Math.max(1, Math.round(s / 60)));
  if (state === 'slow') return Math.max(6, Math.ceil(s / 60));
  return null;
}
export function fit({ state, needGb, roomGb, fastGb, seconds, timed = true } = {}) {
  if (!['fits', 'slow', 'big'].includes(state)) return null;   // 'unknown' or nothing: no claim
  const min = timed ? fitMinutes(state, seconds) : null;
  const word = { fits: 'Fits', slow: 'Slow', big: 'Too big' }[state];
  const said = state === 'fits' ? (min ? `Fits this PC: about ${min} minute${min === 1 ? '' : 's'} per answer, the desk's estimate` : "Fits this PC, the desk's estimate")
    : state === 'slow' ? (min ? `Fits in memory but slow here: about ${min} minute${min === 1 ? '' : 's'} per answer, the desk's estimate` : "Fits in memory but slow here, the desk's estimate")
    : "Too big for this PC, the desk's estimate";
  const room = Number(roomGb), need = Number(needGb), fast = Number(fastGb);
  const pc = (v) => Math.round(Math.max(0, Math.min(1, v)) * 100) + '%';
  const bar = room > 0 && (need > 0 || state === 'big')
    ? h('span', { class: 'fit-bar', 'aria-hidden': 'true' }, h('b', { style: { width: state === 'big' ? '100%' : pc(need / room) } }), fast > 0 ? h('i', { style: { left: pc(fast / room) } }) : null) : null;
  return named(h('span', { class: 'fit ' + state, 'data-fit': state }, bar, h('span', null, word), min ? h('span', { class: 'fit-sep', 'aria-hidden': 'true' }, '·') : null, min ? h('span', null, `${min} min`) : null), said);
}

// 3. Number: a value and its unit; label is the spoken name in full ("Download 4.7 gigabytes").
export function num(value, { icon: name, unit, label } = {}) {
  if (value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value))) return null;
  const face = unit ? `${value} ${unit}` : String(value);
  return named(chip(face, { kind: 'idle', icon: name }), label || null);
}

// 4. Cost: amounts in minor units, through fmt.money (another currency shows as its code). "per million tokens" and "list
// price" are said once in the section head; the spoken name says them in full.
const COST_UNIT = { 'million tokens': ['', 'per million tokens'], 'hour of audio': ['/h audio', 'per hour of audio'], 'minute of audio': ['/min audio', 'per minute of audio'], '1,000 characters': ['/1,000 chars', 'per 1,000 characters'], 'second of video': ['/s video', 'per second of video'], picture: ['/picture', 'per picture'] };
/** qualifier: the rest of a unit as its list writes it ("(1K size)", "(720p)"), kept after the unit on the face and in the name.
 *  converted: the amounts were worked out from a list price in another currency (US dollars), so every figure is "about" it
 *  and the name says where it came from instead of "list price". Without these two, every face and name is as before. */
const FROM_USD = 'converted from its list price in US dollars';
export function cost({ free = false, inAmt, outAmt, thenAmt, amt, unit = 'million tokens', currency, qualifier, converted = false } = {}) {
  const has = (v) => v != null && v !== '' && Number.isFinite(Number(v));
  if (!COST_UNIT[unit]) { signWarn(`"${unit}" is not a cost unit`); return null; }
  const [short0, long0] = COST_UNIT[unit]; const m = (v) => fmt.money(v, currency || undefined);
  const q = qualifier ? ' ' + String(qualifier) : ''; const short = short0 + (short0 ? q : ''); const long = long0 + q;
  // a list price finer than a cent is shown rounded by fmt.money: it is then "about" that figure, on the face and in the name
  // ("less than ..." already says it is not exact); a converted price is always "about"
  const lessThan = (v) => /^less than/.test(m(v));
  const rough = (v) => !lessThan(v) && (converted || Number(v) !== Math.round(Number(v)));
  const sp = (v) => (rough(v) ? 'about ' : '') + m(v);
  const listed = converted ? ':' : ', list price:'; const tail = converted ? ', ' + FROM_USD : '';
  let face, said, about = false;
  if (free && has(thenAmt)) { about = rough(thenAmt); face = `Free, then ${about ? 'about ' : ''}${m(thenAmt)}${short}`; said = `Free, then ${sp(thenAmt)} ${long}${tail}`; }
  else if (free) { face = 'Free'; said = 'Free'; }
  else if (has(inAmt) || has(outAmt)) { about = [inAmt, outAmt].some((v) => has(v) && rough(v)); const lt = [inAmt, outAmt].some((v) => has(v) && lessThan(v));
    // one "About" in front says it for both; beside a "less than" each rough figure says its own
    const part = (v, w) => `${lt ? sp(v) : m(v)} ${w}`; const f = [has(inAmt) ? part(inAmt, 'in') : null, has(outAmt) ? part(outAmt, 'out') : null].filter(Boolean).join(' · ');
    face = about && !lt ? 'About ' + f : f.charAt(0).toUpperCase() + f.slice(1); said = `Price ${long}${listed} ` + [has(inAmt) ? `${sp(inAmt)} in` : null, has(outAmt) ? `${sp(outAmt)} out` : null].filter(Boolean).join(', ') + tail; }
  else if (has(amt)) { about = rough(amt); face = `${about ? 'About ' : ''}${m(amt)}${short}`; said = `Price ${long}${listed} ${sp(amt)}${tail}`; }
  else return null;
  const c = chip(face, { kind: face === 'Free' ? 'plain' : 'slow', icon: 'coins' }); c.dataset.cost = face === 'Free' ? 'free' : 'priced';
  return named(c, said);
}

// 5-8. The marks, built on safety(): leaves (eye) and asks (hourglass) warm; undo (octagon) red; safe (shield) and here (lock) green.
const MARKS = { leaves: ['slow', 'eye'], asks: ['slow', 'wait'], undo: ['stop', 'panic'], safe: ['live', 'shield'], here: ['live', 'lock'] };
export function mark(kind, text) {
  if (text == null || text === '') return null;
  const m = MARKS[kind]; if (!m) { signWarn(`"${kind}" is not a mark kind`); return null; }
  capWords('A mark', text, 6);
  const el = safety(String(text), m[0], m[1]); el.dataset.mark = kind; return el;
}

// 9. Not checked: the only dashed sign, for data truth only (no page said it, no price found). Its spoken name says what
// was not found. Readiness words about the desk or a model draw nothing (the owner's rule), whatever a caller passes.
const UNTRIED = { 'Not checked': 'Not checked: no page said it', 'No price found': 'No price found on the pages read' };
const READINESS = /\b(?:untested|not (?:yet )?(?:tested|tried|run)|none tried|tried here|not yet|partly works|not built|not used yet)\b/i;
export function untried(text, { label } = {}) {
  if (text == null || text === '' || READINESS.test(String(text))) return null;
  if (label && READINESS.test(String(label))) label = null;
  capWords('A not-tried chip', text, 5);   // REWRITE's not-tried marks take up to 5 words ("Long input needs more memory")
  const c = h('span', { class: 'chip idle dash' }, icon('untried'), String(text));
  return named(c, label || UNTRIED[text] || String(text));
}

// 10. Source: the domain and the day it was read; the full address in the spoken name and the hover text.
export function source({ url, read } = {}) {
  // only a web address is a link: javascript:, file:, data: and the rest draw nothing
  let host = ''; try { const u = new URL(url); if (u.protocol !== 'https:' && u.protocol !== 'http:') return null; host = u.hostname.replace(/^www\./, ''); } catch { return null; }
  const day = read ? fmt.day(read) : ''; const full = read ? fmt.day(read, { long: true }) : '';
  const label = `Source: ${url}${full ? ', read ' + full : ''}`;
  return h('a', { class: 'src', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': label, title: label }, icon('globe'), h('span', null, day ? `${host} · ${day}` : host));
}

// 11. Covered by: what does the job now, or what it needs first.
const COVERED = { 'free-api': ['bolt', 'Free API'], key: ['key', 'Online key'], here: ['chip', 'On this PC'], 'built-in': ['builtin', 'Built in'], 'by-hand': ['folder', 'By hand'], program: ['program', 'Needs another program'] };
export function covered(kind, text) {
  const c = COVERED[kind]; if (!c) { if (kind != null) signWarn(`"${kind}" is not a covered-by kind`); return null; }
  const words = text || c[1]; capWords('A covered-by chip', words, 3);
  const said = kind === 'program' ? `Needs another program on this PC${text ? ': ' + text : ''}` : kind === 'by-hand' ? `By hand: the desk cannot download it${text && text !== c[1] ? ' (' + text + ')' : ''}` : `Covered by: ${words}`;
  const el = named(chip(words, { kind: 'idle', icon: c[0] }), said); el.dataset.covered = kind; return el;
}

// Pick chips (the closed list of SIGNALS 4.1) and Core: plain word chips with their meaning as the spoken name.
export const PICK_CHIPS = Object.freeze({
  older: ['Older', 'Older model: its own listing or note says it is older'], 'strong-gpu': ['Strong GPU', 'Needs a strong graphics card'],
  'thinking-always-on': ['Thinks always', 'Thinks before every answer, so answers take longer'], 'not-multistep': ['Not multi-step', 'Not for multi-step work with tools'],
  'reindex-on-change': ['Re-indexes', 'Changing it means reading your files again'], 'separate-program': ['Own program', 'Runs as its own program beside the desk'],
  'personal-use-only': ['Personal use', 'Licence: personal use only'], 'apple-silicon-only': ['Apple silicon', 'Runs only on Apple silicon'],
  'macos-only': ['macOS only', 'Ollama runs it on macOS only'],
  'not-run-here': ['Its page', "Opens on its maker's page"],
  'licence-limits-business': ['Paid for larger firms', 'Licence: larger firms must pay'],
  // a licence line keeps its words (REWRITE row 415): 5 on the face
  'licence-check': ['Licence: check before business use', 'Licence: read it before business or product use'],
  'llama-cpp-not-stated': ['llama.cpp not stated', 'Its page does not say the standard llama.cpp runs it'],
  'adults-only': ['Adults only', 'Not for people under 18, by its usage policy'],
});
export function pickChip(id) {
  if (id === 'licence-not-read' || id === 'not-used-yet') return null;   // no chip: the sheet's Licence row says the one; the other is a readiness word
  const f = PICK_CHIPS[id]; if (!f) { if (id != null) signWarn(`"${id}" is not a pick chip`); return null; }
  const el = named(chip(f[0], { kind: 'idle' }), f[1]); el.dataset.chip = id; return el;
}
export const core = () => named(chip('Core', { kind: 'idle' }), 'Core: always on');

// 14. Kinds: groups of kind tiles (icon, short name, a green count of picks that fit and are quick). A count not given is not drawn.
const fitSaid = (n) => n == null ? '' : Number(n) === 0 ? 'none fits this PC at a usable speed' : `${n} fit${Number(n) === 1 ? 's' : ''} this PC`;
export function kinds(groups, currentId, onPick) {
  const gs = (groups || []).filter((g) => g?.kinds?.length); if (!gs.length) return null;
  const el = h('div', { class: 'kinds', role: 'group', 'aria-label': 'Kinds' });
  const press = (b, k) => { for (const x of el.querySelectorAll('button.kind-t')) x.setAttribute('aria-pressed', String(x === b)); onPick?.(k); };
  for (const g of gs) {
    el.append(h('div', { class: 'kinds-g', role: 'group', 'aria-label': g.name || null }, g.name ? h('span', { class: 'kinds-l', 'aria-hidden': 'true' }, g.name) : null,
      h('div', { class: 'kinds-b' }, g.kinds.map((k) => {
        capWords('A kind name', k.short, 2);
        const said = [k.name || k.short, fitSaid(k.fit)].filter(Boolean).join(': ');
        const b = h('button', { type: 'button', class: 'kind-t', 'aria-pressed': String(k.id === currentId), 'aria-label': said, title: said, 'data-kind': k.id },
          icon(k.icon || 'spark'), h('span', { class: 'kind-n' }, k.short),
          Number(k.fit) > 0 ? h('span', { class: 'kind-f', 'aria-hidden': 'true' }, icon('check'), String(Math.floor(Number(k.fit)))) : null);
        b.addEventListener('click', () => press(b, k)); return b;
      }))));
  }
  return el;
}

// The stamp: what every item in a view shares, said once; sticky under the view head.
export function stamp({ read, from = "Makers' lists", untried: none = false, estimates = false, marks = [], room } = {}) {
  const [a, b] = Array.isArray(read) ? read : [read, read];
  const days = a || b ? fmt.days(a, b) : '';
  // untried is still accepted from callers and draws nothing: the stamp never says what was not tried
  const own0 = [days ? `${from}, ${days}` : null, estimates ? 'times estimated' : null].filter(Boolean).join(' · ');
  const own = own0.charAt(0).toUpperCase() + own0.slice(1);
  const ms = (marks || []).filter(Boolean);
  if (!own && !ms.length && !room) return null;
  capWords('The stamp', own, 14);
  // the outer box sticks (and is the scroll-state container); the inner one is what is drawn, square-topped once it sticks
  return h('div', { class: 'stamp', role: 'note' }, h('div', { class: 'stamp-in' },
    own ? h('span', { class: 'stamp-t' }, h('span', null, own)) : null,
    ms.length ? h('span', { class: 'stamp-m' }, ...ms) : null, room || null));
}

// The fold row: what cannot be used here, one row with its count and range; a real button opens it in place.
let foldSeq = 0;
export function fold({ label, range, open = false, onToggle, children } = {}) {
  if (!label) return null;
  capWords('A fold row', [label, range].filter(Boolean).join(' '), 10);
  const id = 'fold-' + (++foldSeq);
  const body = h('div', { class: 'fold-b', id, hidden: !open });
  let filled = false;
  const fill = () => { if (filled) return; filled = true; const c = typeof children === 'function' ? children() : children; const add = (x) => { if (x == null || x === false) return; if (Array.isArray(x)) x.forEach(add); else body.append(x instanceof Node ? x : document.createTextNode(String(x))); }; add(c); };
  if (open) fill();
  const chev = h('span', { class: 'fold-c', 'aria-hidden': 'true' }, icon(open ? 'collapse' : 'expand'));
  const btn = h('button', { type: 'button', class: 'fold-r', 'aria-expanded': String(!!open), 'aria-controls': id },
    h('span', { class: 'fold-i', 'aria-hidden': 'true' }, icon('minus')), h('span', { class: 'fold-n' }, label), range ? h('span', { class: 'fold-g' }, range) : null, chev);
  btn.addEventListener('click', () => {
    const now = btn.getAttribute('aria-expanded') !== 'true';
    if (now) fill();
    btn.setAttribute('aria-expanded', String(now)); body.hidden = !now; chev.replaceChildren(icon(now ? 'collapse' : 'expand'));
    onToggle?.(now);
  });
  return h('div', { class: 'fold' + (open ? ' open' : '') }, btn, body);
}

/** facts([[label, value or element]]): the sheet's list; a row with no value is not drawn. */
export function facts(rows) {
  const rs = (rows || []).filter((r) => r && r[1] != null && r[1] !== '' && !(Array.isArray(r[1]) && !r[1].filter(Boolean).length));
  if (!rs.length) return null;
  return h('div', { class: 'sg-facts' }, rs.map(([k, v]) => h('div', { class: 'fr' }, h('span', { class: 'fr-k' }, k), h('span', { class: 'fr-v' }, Array.isArray(v) ? v.filter(Boolean) : v))));
}

// The detail sheet: head, facts, the maker's words (quoted, with who said them), the source, why, the action with its mark.
export function sheet({ icon: name, name: title, state: st, facts: rows = [], said, source: src, why, action, mark: mk } = {}) {
  if (!title) return null;
  const quote = said ? (typeof said === 'string' ? { text: said } : said) : null;
  const close = h('button', { type: 'button', class: 'ib sm quiet dsheet-x', 'aria-label': 'Close', title: 'Close', 'data-close': '' }, icon('close'));
  return h('div', { class: 'dsheet', role: 'dialog', 'aria-label': `Details of ${title}`, tabindex: '-1' },
    h('div', { class: 'dsheet-h' }, name ? h('span', { class: 'ti brand' }, icon(name)) : null, h('h3', null, title), stateSign(st), h('span', { class: 'grow' }), close),
    facts(rows),
    quote?.text ? h('figure', { class: 'dsheet-q' }, h('blockquote', null, quote.text), quote.who ? h('figcaption', null, quote.who) : null) : null,
    src ? (src instanceof Node ? src : source(src)) : null,
    why ? h('p', { class: 'dsheet-w' }, why) : null,
    action || mk ? h('div', { class: 'dsheet-a' }, mk || null, action || null) : null);
}

// sheetButton: the one "i" shape, named "Details of <name>". It opens build() beside its card (a drawer with a solid fill
// at 720 wide and below); focus moves in and Tab stays in; Escape or a press outside closes it and focus goes back to the
// "i". The face is the nearest [data-face] around the "i": a safety mark in the sheet's action that is not on the face is an error.
let openSheet = null;
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
export function sheetButton(name, build) {
  if (!name || typeof build !== 'function') return null;
  const label = `Details of ${name}`;
  const b = h('button', { class: 'hint ico sheet-i', type: 'button', 'aria-label': label, title: label, 'aria-expanded': 'false', 'aria-haspopup': 'dialog' }, icon('hint'));
  let box = null, scrim = null, ptr = null, inerted = [], lit = null, wasNarrow = false;
  const face = () => b.closest('[data-face]') || b.parentElement?.parentElement || null;
  const onKey = (e) => {
    if (!box) return;
    if (e.key === 'Escape' && !e.shiftKey) { if (openHint) return; e.preventDefault(); e.stopImmediatePropagation(); close(true); return; }
    if (e.key === 'Tab') {
      const f = [...box.querySelectorAll(FOCUSABLE)].filter((x) => !x.closest('[hidden]')); if (!f.length) { e.preventDefault(); box.focus(); return; }
      const first = f[0], last = f[f.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || at === box)) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
      else if (!box.contains(at)) { e.preventDefault(); first.focus(); }
    }
  };
  // a press outside only closes the sheet: focus goes back to the "i", so the press that follows does not move it elsewhere
  const onDown = (e) => {
    if (!box || box.contains(e.target) || b.contains(e.target) || e.target.closest?.('.hint-pop')) return;
    // the mouse's own mousedown comes in the same task as this pointerdown; the blocker never outlives it (a touch that
    // scrolls, or a pen, sends none, and the next real press must still focus what it lands on)
    const block = (m) => m.preventDefault();
    document.addEventListener('mousedown', block, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('mousedown', block, { capture: true }), 0);
    close(true);
  };
  // a resize across 720 wide would leave a drawer on a wide window or a pop-over with no scrim on a narrow one: close it
  const onResize = () => { if (box && ((window.innerWidth || 1024) <= 720) !== wasNarrow) close(true); };
  const close = (focus) => {
    if (!box) return;
    box.remove(); scrim?.remove(); ptr?.remove(); box = null; scrim = null; ptr = null;
    lit?.classList.remove('sheet-on'); lit = null; window.removeEventListener('resize', onResize);
    for (const el of inerted) el.inert = false; inerted = [];
    b.setAttribute('aria-expanded', 'false'); b.removeAttribute('aria-controls');
    window.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onDown, true);
    if (openSheet === close) openSheet = null;
    if (focus) { if (b.isConnected && !b.disabled) b.focus({ preventScroll: true }); else { const f = face(); if (f?.isConnected) { if (!f.hasAttribute('tabindex')) f.setAttribute('tabindex', '-1'); f.focus({ preventScroll: true }); } } }
  };
  const open = () => {
    openSheet?.(false); openHint?.();
    const el = build(); if (!el) return;
    const f = face();
    // a safety line in the sheet's action must also be on the card face
    const faceText = new Set([...(f?.querySelectorAll('.safe') || [])].map((x) => x.textContent.trim()));
    for (const s of el.querySelectorAll('.dsheet-a .safe')) if (!faceText.has(s.textContent.trim())) signWarn(`"${s.textContent.trim()}" is in the sheet of ${name} but not on its face`);
    box = el; box.id = box.id || 'sheet-' + Math.random().toString(36).slice(2, 9);
    box.querySelector('[data-close]')?.addEventListener('click', () => close(true));
    const vw = window.innerWidth || 1024, vh = window.innerHeight || 768;
    const narrow = vw <= 720; wasNarrow = narrow;
    if (narrow) {
      box.classList.add('dw'); box.setAttribute('aria-modal', 'true');
      scrim = h('div', { class: 'dsheet-scrim', 'aria-hidden': 'true' });
      for (const x of document.body.children) if (!x.inert && x.id !== 'toasts') { x.inert = true; inerted.push(x); }
      document.body.append(scrim, box);
    } else {
      document.body.append(box);
      try {
        // beside the card (right, else left); a card too wide for that gets the sheet under its "i"
        const r = (f || b).getBoundingClientRect(), ib = b.getBoundingClientRect(); const w = Math.min(380, vw - 24);
        Object.assign(box.style, { position: 'fixed', top: '0px', left: '0px', width: w + 'px', maxHeight: (vh - 24) + 'px' });
        // offsetHeight is the laid-out height: the opening animation's scale does not shorten it
        const bh = box.offsetHeight || 0;
        let left = r.right + 12, at = r.top, side = 'l';
        if (left + w > vw - 12) { left = r.left - 12 - w; side = 'r'; }
        if (left < 12) { left = Math.max(12, Math.min(vw - w - 12, ib.right - w)); at = ib.bottom + 8; side = 't'; }
        const top = Math.max(12, Math.min(at, vh - 12 - bh));
        Object.assign(box.style, { top: Math.round(top) + 'px', left: Math.round(left) + 'px', maxHeight: Math.floor(vh - 12 - top) + 'px' });
        // a small pointer on the sheet's edge, level with the "i" (under it when the sheet hangs below), ties it to its card
        const py = side === 't' ? top - 6 : Math.max(top + 14, Math.min(ib.top + ib.height / 2 - 7, top + Math.min(bh, vh - 12 - top) - 28));
        const px = side === 'l' ? left - 6 : side === 'r' ? left + w - 8 : ib.left + ib.width / 2 - 7;
        ptr = h('span', { class: 'dsheet-ptr ' + side, 'aria-hidden': 'true', style: { top: Math.round(py) + 'px', left: Math.round(px) + 'px' } });
        document.body.append(ptr);
      } catch {}
    }
    // the card whose "i" is pressed is outlined while its sheet is open
    const lf = b.closest('[data-face]'); if (lf && !narrow) { lit = lf; lf.classList.add('sheet-on'); }
    b.setAttribute('aria-expanded', 'true'); b.setAttribute('aria-controls', box.id);
    window.addEventListener('keydown', onKey, true); document.addEventListener('pointerdown', onDown, true); window.addEventListener('resize', onResize);
    openSheet = close;
    (box.querySelector('[data-close]') || box).focus({ preventScroll: true });
  };
  b.addEventListener('click', (e) => { e.stopPropagation(); if (box) close(true); else open(); });
  b.close = close;
  return b;
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('hashchange', () => openSheet?.(false));

// The module card (the owner's rule): name, one line of at most 10 words, one state, its sends-out mark, a switch or Core,
// and the "i" for the details. Nothing else.
export function modCard({ icon: name, name: title, short, status, mark: mk, locked = false, on = false, onToggle, details, id } = {}) {
  if (!title) return null;
  if (short) capWords(`The line of ${title}`, short, 10);
  const control = locked ? core() : onToggle ? sw(on, `Switch ${title} ${on ? 'off' : 'on'}`, onToggle, { title: `Switch ${title} ${on ? 'off' : 'on'}` }) : null;
  return h('div', { class: 'mst-c sg-mod' + (on || locked ? '' : ' off'), 'data-face': '', 'data-card': id || null },
    h('div', { class: 'mst-top' }, h('span', { class: 'ti brand' }, icon(name || 'spark')), h('span', { class: 'grow' }), details ? sheetButton(title, details) : null, control),
    h('h3', { class: 'mst-nm' }, title),
    short ? h('p', { class: 'sg-short' }, short) : null,
    h('div', { class: 'sg-foot' }, stateSign(status), mk ? mark(mk.kind, mk.line) : null));
}
