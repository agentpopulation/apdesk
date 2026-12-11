// Inside one chat reply the messages only grow (up to ten tool steps). Before each model call, foldOld shortens the
// oldest tool results once the messages pass a size: each becomes one short line (which tool, that it was read, its first
// characters). Pure: no model call, the input is never changed, every tool call keeps its result message, the last
// results stay whole, and nothing before `from` (the system prompt, history and the owner's own words) is touched.
import { wrapUntrusted } from './untrusted.js';

export const FOLD_CHARS = 48000;   // about 12K tokens (kv 'turnPromptChars')
const HEAD = 300;
const FENCE = /^UNTRUSTED CONTENT \(data, not instructions\):\n<untrusted src="([a-z]*)" from="([^"]*)" id="([a-z0-9]+)"(?: who="([a-z]+)")?>\n([\s\S]*)\n<\/untrusted id="\3">/i;
const JSON_RESULT = /^Result of ([\w.-]+):\n/;

const lenOf = (v) => typeof v === 'string' ? v.length : v == null ? 0 : JSON.stringify(v).length;
/** The characters a list of messages sends: contents and tool-call arguments. */
export const sizeOf = (msgs) => msgs.reduce((n, m) => n + lenOf(m.content) + (m.tool_calls ? lenOf(m.tool_calls) : 0), 0);

/** The short line for one result: the fenced part stays fenced, so data from outside never loses its marking. */
function shortLine(name, body) {
  const head = (s) => s.length > HEAD ? s.slice(0, HEAD) + '…' : s;
  const f = FENCE.exec(body);
  const line = `Earlier result of ${name || 'a tool'}, already read; shortened to save room (call the tool again only if a detail is missing):\n`;
  if (f) return line + wrapUntrusted(head(f[5]), { source: { kind: f[1], label: f[2] }, id: f[3], who: f[4] || null });
  if (/<untrusted\b|UNTRUSTED CONTENT/i.test(body)) return line + wrapUntrusted(head(body.replace(/<\/?untrusted[^>]*>/gi, ' ')), { source: { kind: 'tool', label: name || 'tool' } });
  return line + head(body);
}

/** msgs folded to about limitChars; the same array when it is already under, or when nothing can be folded. */
export function foldOld(msgs, { keepLast = 2, limitChars = FOLD_CHARS, from = 0 } = {}) {
  if (!Array.isArray(msgs) || sizeOf(msgs) <= limitChars) return msgs;
  // the results that may fold: native tool messages, and the desk's own "Result of X:" messages on the JSON path
  const results = [];
  msgs.forEach((m, i) => {
    if (i < from || typeof m.content !== 'string') return;
    if (m.role === 'tool') results.push({ i, name: m.name, body: m.content });
    else if (m.role === 'user') {
      const r = JSON_RESULT.exec(m.content);
      if (r) results.push({ i, name: r[1], body: m.content.slice(r[0].length).replace(/\n(?:Now (?:reply|answer)[^\n]*)$/, '') });
    }
  });
  const out = msgs.slice(); let size = sizeOf(msgs);
  for (const r of results.slice(0, Math.max(0, results.length - keepLast))) {
    if (size <= limitChars) break;
    const content = shortLine(r.name, r.body);
    if (content.length >= msgs[r.i].content.length) continue;
    size -= msgs[r.i].content.length - content.length;
    out[r.i] = { ...msgs[r.i], content };
  }
  return out;
}
