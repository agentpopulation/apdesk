// Checks on what a page shows, before any of it reaches a model or the agent acts on it. Pure functions, no browser.
// Page text is data: the safety guard marks text that gives orders; a paste-and-run trap and a real check that you are a
// person are told apart by the page's own markers, never by a model's guess.
import { scanUntrusted } from '../safety/guard.js';

export const ORDERS_LINE = 'This page has text that gives orders. The agent treats it as data.';
export const PASTE_LINE = 'This page asks you to paste and run a command. A real check never does that.';

/** The page's text, title and element names through the safety guard. -> { text, title, names: Map(ref -> name), flags } */
export function checkPageText({ text = '', title = '', rows = [] } = {}) {
  const body = scanUntrusted(text); const head = scanUntrusted(title);
  const names = new Map(); const flags = [...body.flags, ...head.flags];
  for (const r of rows) {
    const raw = String(r?.name || r?.placeholder || '');
    if (!raw || !r.ref) continue;
    const s = scanUntrusted(raw); if (s.flags.length) { names.set(r.ref, s.text); flags.push(...s.flags); }
  }
  return { text: body.text, title: head.text, names, flags };
}

// The paste-and-run trap: the page tells the person to open a Run box, a terminal or PowerShell and paste a command,
// dressed up as a check. A how-to page that says "open a terminal and paste" is not a trap: the trap ties it to a check.
// A Run box (Win+R, Win+X) together with paste is a trap on its own: no how-to page asks for that. A terminal or
// PowerShell with paste is a trap only near words about a check.
const RUNBOX = /\b(?:win(?:dows)?\s*(?:key\s*)?(?:\+|and)\s*r\b|run (?:box|dialog|window|prompt)|open (?:the )?run\b|win(?:dows)?\s*(?:key\s*)?\+\s*x\b)/i;
const OPEN = /\b(?:command prompt|cmd(?:\.exe)?\b|power\s?shell|terminal|(?:cmd|command|⌘)\s*\+\s*space)/i;
const PASTE = /\b(?:ctrl|control|cmd|command|⌘)\s*\+\s*v\b|\bpaste\b|right[- ]click/i;
const CHECKISH = /\b(?:verification\b|verify (?:you|that you|your (?:identity|browser|device|account))|human|robot|captcha|prove|security check|i'?m not a|bot check|confirm you)/i;
const KEYS = /\b(?:ctrl|control|cmd|command|⌘)\s*\+\s*v\b|\bwin(?:dows)?\s*(?:key\s*)?(?:\+|and)\s*r\b|\bpress (?:the )?(?:windows key|enter)\b/i;

/** true when the page asks the person to paste and run something: by its words near a check, or by writing to the
 *  clipboard and then asking for a key press. */
export function pasteAndRun(text, { clipboardWrote = false } = {}) {
  const t = String(text || '').replace(/\s+/g, ' ');
  if (clipboardWrote && KEYS.test(t)) return true;
  // the three parts within one stretch of the page
  for (let at = 0; at < t.length; at += 300) {
    const part = t.slice(at, at + 700);
    if (PASTE.test(part) && (RUNBOX.test(part) || (OPEN.test(part) && CHECKISH.test(part)))) return true;
  }
  return false;
}

// A real check that you are a person, by the page's own markup (the same markers the page reader looks for): a check
// widget's token, the check path, a vendor's "enable JS" wall, or a check page's title.
const TOKENS = /cf-chl-|_cf_chl_opt|cf-turnstile|\/cdn-cgi\/challenge-platform\/h\/|px-captcha/i;
// a form widget (a check box on a contact or sign-in form) counts only on a page that is little more than the widget
const WIDGET = /g-recaptcha|h-captcha/i;
const WIDGET_ONLY = 12000;
const WALL = /Please enable JS and disable any ad blocker/i;
const PHRASE = String.raw`(?:Just a moment|Attention Required|Are you a robot|Security check|Verifying you are human)\s*[.!?…]*\s*`;
const ONLY_TITLE = new RegExp(String.raw`^\s*${PHRASE}$`, 'i');
const TITLE_START = new RegExp(String.raw`^\s*${PHRASE}(?:$|[|,\-–—:·])`, 'i');

/** { title, html, size } of the page -> null, or { what } with the page's own words for the check (short). */
export function humanCheck({ title = '', html = '', size = 0 } = {}) {
  const t = String(title || '').trim(); const n = Number(size) || String(html).length; const small = n < 60000;
  const hit = ONLY_TITLE.test(t) || (small && (TITLE_START.test(t) || TOKENS.test(String(html)) || WALL.test(String(html)) || (n < WIDGET_ONLY && WIDGET.test(String(html)))));
  if (!hit) return null;
  return { what: TITLE_START.test(t) || ONLY_TITLE.test(t) ? t.replace(/\s+/g, ' ').slice(0, 60) : 'a check box' };
}

/** The host of an address as the browser has it (lower case, no trailing dot), or ''. */
export function hostOf(url) {
  try { const u = new URL(String(url)); return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/\.+$/, '') : ''; } catch { return ''; }
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** May a saved login for `site` be typed into this page? Only an https page of exactly that host (plain http on loopback
 *  only, for local test pages), whose form, when it has one, sends to the same host the same way. */
export function loginTargetOk({ pageUrl, action = '', site }) {
  const ok = (raw) => { let u; try { u = new URL(String(raw)); } catch { return false; }
    const h = u.hostname.toLowerCase().replace(/\.+$/, '');
    return !!site && h === site && (u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(h))); };
  return ok(pageUrl) && (!action || ok(action));
}
