// Past chats: a search over this person's own chats in this space (one SQLite file per space), and the scrub that takes
// keys, tokens, cookies, home-folder paths and this PC's addresses out of the "details" a failed reply offers to copy.
import os from 'node:os';
import { previewText } from './ui-text.js';

export const MAX_HITS = 20;
const SNIPPET = 160;

/** The words of a query: letters and digits of any script, at most eight, each at most 40 characters. */
export const wordsOf = (q) => [...new Set(String(q || '').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’_-]*/gu) || [])].slice(0, 8).map(w => w.slice(0, 40));

/** A piece of the text around the first word found, cut at whole words, with … where it was cut. */
export function snippetOf(text, words, max = SNIPPET) {
  const t = previewText(text);
  if (t.length <= max) return t;
  const low = t.toLowerCase();
  const at = Math.max(0, Math.min(...words.map(w => low.indexOf(w)).filter(i => i >= 0), t.length));
  let a = at >= t.length ? 0 : Math.max(0, at - Math.round(max * 0.35));
  let b = Math.min(t.length, a + max);
  if (b === t.length) a = Math.max(0, b - max);
  if (a > 0) { const s = t.indexOf(' ', a); a = s >= 0 && s < at ? s + 1 : a; }
  if (b < t.length) { const e = t.lastIndexOf(' ', b); b = e > a + max * 0.5 ? e : b; }
  return (a > 0 ? '…' : '') + t.slice(a, b).replace(/[\s,;:.·-]+$/, '') + (b < t.length ? '…' : '');
}

/** A stored user row is the owner's own words unless its turn said otherwise (meta.who: a forwarded or other person's message). */
const ownWords = (meta) => { let w; try { w = JSON.parse(meta || '{}')?.who; } catch { w = null; } return !w || w === 'owner'; };

/** An FTS5 query from plain words: each word quoted (so no word is read as an operator), the last one as a prefix. */
export const ftsQuery = (words) => words.map((w, i) => `"${w.replace(/"/g, '""')}"${i === words.length - 1 ? '*' : ''}`).join(' ');

/**
 * search(db, q, { fts, limit, chatTitle, whoOf }) -> [{ chatId, title, at, who, snippet }]
 * The owner's messages and the replies that finished, newest first; system lines and replies still being written are left
 * out. fts: the word index is there (store.fts); without it, or when it finds nothing, each word is looked for with LIKE.
 */
export function search(db, q, { fts = false, limit = MAX_HITS, chatTitle = (id) => id, whoOf = () => '' } = {}) {
  const words = wordsOf(q); if (!words.length) return [];
  const n = Math.max(1, Math.min(MAX_HITS, Number(limit) || MAX_HITS));
  const keep = "m.role IN ('user', 'assistant') AND COALESCE(m.status, 'done') = 'done' AND m.text IS NOT NULL AND m.text != ''";
  let rows = [];
  if (fts) {
    try { rows = db.all(`SELECT m.* FROM m_chat_fts f JOIN m_chat_messages m ON m.id = f.rowid AND m.chat_id = f.chat_id WHERE m_chat_fts MATCH ? AND ${keep} ORDER BY m.id DESC LIMIT ?`, ftsQuery(words), n); } catch { rows = []; }
  }
  if (!rows.length) {
    const like = (w) => '%' + w.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    rows = db.all(`SELECT m.* FROM m_chat_messages m WHERE ${keep} AND ${words.map(() => "LOWER(m.text) LIKE ? ESCAPE '\\'").join(' AND ')} ORDER BY m.id DESC LIMIT ?`, ...words.map(like), n);
  }
  return rows.map(r => ({ chatId: r.chat_id, messageId: r.id, title: chatTitle(r.chat_id), at: r.at, who: r.role === 'user' ? (ownWords(r.meta) ? 'You' : 'Someone else') : whoOf(r.agent_id), snippet: snippetOf(r.text, words) }));
}

// ---------- the scrub for "Copy details"
const SECRET_WORDS = '(?:api[_-]?key|apikey|key|token|access[_-]?token|refresh[_-]?token|secret|password|passwd|pwd|auth|authorization|session|sessionid|sid|cookie|sig|signature)';
const RULES = [
  [/\b(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key)\s*[:=]\s*[^\n]+/gi, (m) => m.split(/[:=]/)[0] + ': [removed]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, 'Bearer [removed]'],
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/g, '[key removed]'],
  [/\b(?:gsk|ghp|gho|ghu|github_pat|xox[abpr]|hf|AIza)[A-Za-z0-9_-]{10,}/g, '[key removed]'],
  [/\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]*/g, '[token removed]'],
  [/\bbot\d+:[A-Za-z0-9_-]+|\d{6,}:[A-Za-z0-9_-]{20,}/g, '[token removed]'],   // a chat bot's token
  [new RegExp(`([?&;]${SECRET_WORDS}=)[^&#\\s]*`, 'gi'), '$1[removed]'],
  [new RegExp(`\\b(${SECRET_WORDS})(["']?\\s*[:=]\\s*["']?)[^\\s"',;&]{4,}`, 'gi'), '$1$2[removed]'],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+(?::[^\s/@]*)?@/gi, '$1'],   // a user name and password in an address
  [/[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s"']+/gi, '[home]'],
  [/\/(?:home|Users)\/[^/\s"']+/g, '[home]'],
  [/\/root(?=\/|\b)/g, '[home]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[e-mail removed]'],
  [/\b(?:10|127)\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\b192\.168\.\d{1,3}\.\d{1,3}\b|\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b|\b169\.254\.\d{1,3}\.\d{1,3}\b/g, '[address removed]'],
  [/\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi, '[address removed]'],
  [/(?<![\w:])(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?(?:%[\w.]+)?(?![\w:])/gi, '[address removed]'],   // short forms: ::1, fe80::1%eth0
  [/\blocalhost(?::\d+)?\b/gi, '[this PC]'],
  [/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{24,}(?![A-Za-z0-9_-])/g, (m) => (/[A-Za-z]/.test(m) && /\d/.test(m) ? '[removed]' : m)],   // a bare key with no prefix
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Text safe to copy out: keys, tokens, cookies, sign-in headers, e-mail addresses, home-folder paths, this PC's name,
 *  user name and network addresses are replaced by plain marks. extra: more words to take out (a key's own value). */
export function scrubDetails(text, { home = os.homedir(), host = os.hostname(), user = (() => { try { return os.userInfo().username; } catch { return ''; } })(), extra = [] } = {}) {
  let s = String(text ?? '');
  for (const v of [...extra].filter(x => typeof x === 'string' && x.length >= 4)) s = s.split(v).join('[removed]');
  if (home && home.length > 3) s = s.replace(new RegExp(esc(home), 'gi'), '[home]');
  for (const [re, to] of RULES) s = s.replace(re, to);
  if (host && host.length > 2) s = s.replace(new RegExp(`\\b${esc(host)}\\b`, 'gi'), '[this PC]');
  if (user && user.length > 2) s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc(user)}(?![\\p{L}\\p{N}])`, 'giu'), '[user]');
  return s;
}
