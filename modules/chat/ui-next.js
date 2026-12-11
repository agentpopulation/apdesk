// Next up, time taken and kept words: small rules the Chat page uses under a reply and in the box. No model call and no
// DOM here, so the rules are tested in node. Next up reads what a finished reply holds (a plan, a draft, a table, sources,
// a file, a list) and offers a fixed set of asks for that kind; a press only fills the box. The reply is never changed.
import { hasTable } from './ui-text.js';

/** The fixed asks per kind of result, three each. A press puts the words in the box; he sends them himself. */
export const NEXT_ASKS = {
  plan: ['Turn this plan into tasks', 'Put a date on each step', 'What could go wrong with this plan?'],
  draft: ['Make it shorter', 'Make the tone warmer', 'Write a second version'],
  table: ['Sort the table by the first column', 'Save this table as a spreadsheet', 'Add one more column'],
  sources: ['Sum up what each source says', 'Which source is the most recent?', 'Find one more source'],
  file: ['Sum up the file in five lines', 'What should I check in this file?', 'Make a short version of it'],
  list: ['Put these in order of priority', 'Turn this into a checklist', 'Tell me more about the first one'],
};
/** Which kind wins when a reply holds several: the most specific first. */
export const NEXT_ORDER = ['plan', 'draft', 'table', 'sources', 'file', 'list'];
export const NEXT_MAX = 3;

const kindsOfCards = (m) => (Array.isArray(m?.cards) ? m.cards : []).map(c => String(c?.kind || ''));
const listLines = (t) => String(t || '').split('\n').filter(l => /^\s{0,3}(?:[-*+•]|\d+[.)])\s+\S/.test(l)).length;

/** What a reply holds, as kinds from NEXT_ORDER (read from its cards and its text; nothing is rewritten). */
export function kindsOf(m) {
  const text = String(m?.text || ''); const cards = kindsOfCards(m); const out = new Set();
  if (/^\s{0,3}#{1,6}[^\n]*\bplan\b/im.test(text) || /(?:^|\n)\s*(?:[-*+]|\d+[.)])?\s*\**(?:Day|Week|Step) 1\b/i.test(text)) out.add('plan');
  if (cards.some(k => k === 'draft' || /\.(?:draft|post)$/.test(k)) || /^\s*\**subject\s*:/im.test(text)) out.add('draft');
  if (cards.includes('table') || hasTable(text)) out.add('table');
  if (cards.includes('sources') || (m?.cards || []).some(c => c?.kind === 'report' && (c.sources || []).length)) out.add('sources');
  if (cards.includes('file') || (m?.cards || []).some(c => c?.kind === 'report' && c.path)) out.add('file');
  if (listLines(text) >= 3) out.add('list');
  return NEXT_ORDER.filter(k => out.has(k));
}

/** Up to three one-press asks under a finished reply, or [] when none belong there: a reply that failed, stopped, still
 *  runs or waits for an approval; a module's own line or a welcome note; while a turn runs in the chat; or not the newest
 *  reply (the asks stand only under the last one). */
export function nextAsks(m, { running = false, waiting = false, newest = true } = {}) {
  if (!m || m.role !== 'assistant' || m.status !== 'done' || running || waiting || !newest) return [];
  const meta = m.meta || {};
  if (meta.posted || meta.command || meta.passed || meta.late || meta.firstNext || meta.unfinished) return [];
  if ((m.cards || []).some(c => c?.kind === 'draft' && c.approvalId && !c.status)) return [];   // a draft that waits for his yes
  const kinds = kindsOf(m); if (!kinds.length) return [];
  const out = [];
  for (const a of NEXT_ASKS[kinds[0]]) if (out.length < NEXT_MAX) out.push(a);
  return out;
}

/** "Done in 1 min 3 s" from the whole turn's milliseconds (meta.ms); null when there is no time. Never raw milliseconds. */
export function takenLine(ms) {
  const n = Number(ms); if (ms == null || ms === '' || !Number.isFinite(n) || n < 0) return null;
  if (n < 1000) return 'Done in under 1 s';
  const s = Math.round(n / 1000);
  if (s < 60) return `Done in ${s} s`;
  const min = Math.floor(s / 60); const rest = s % 60;
  if (min < 60) return `Done in ${min} min${rest ? ` ${rest} s` : ''}`;
  const hrs = Math.floor(min / 60); const rm = min % 60;
  return `Done in ${hrs} h${rm ? ` ${rm} min` : ''}`;
}
/** The hover text of the time sign: when the first word came (meta.firstMs), in whole seconds. */
export function firstWordLine(firstMs) {
  const n = Number(firstMs); if (firstMs == null || !Number.isFinite(n) || n < 0) return null;
  return n < 1000 ? 'First words in under 1 s' : `First words after ${Math.round(n / 1000)} s`;
}

/** Kept words: the browser key for one chat's unsent text. Nothing is kept in Incognito (the page checks that). */
export const keptKey = (chatId) => 'apd-chat-kept:' + String(chatId || '');
export const KEPT_MAX = 4000;
