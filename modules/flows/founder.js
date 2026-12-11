// The founder brief, morning and evening: built by code from Sales' founderFacts and Mail's important mail. No model call,
// so nothing is invented and nothing leaves the desk to write it. A section whose module is off is left out; an empty one
// says so. Days are the owner's days, in his zone from settings.
//
// Sales gives founderFacts({ since, until }) (days, read in the owner's zone) -> {
//   moved: [{ title, companyName, from, to, at }],  due: [{ title, companyName, what: 'next_step' | 'invoice' | 'over_limit', day, text }],
//   quietRisk: { title, companyName, stageLabel, days, limit } | null, ... }
// A key Sales did not give leaves its section out: it is never read as "nothing".
import { ownerZone } from './brief.js';

const MAX = 6;
const one = (s, n = 90) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The calendar day of a moment in a zone: 'YYYY-MM-DD'. */
export function dayIn(tz, at = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** The day after a calendar day. */
export const nextDay = (day, n = 1) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
/** The day before a calendar day. */
export const prevDay = (day) => nextDay(day, -1);
/** A fact's day as the owner's calendar day: a plain date stays as it is, a time is read in his zone. */
export const factDay = (v, tz) => { const s = String(v ?? ''); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const t = Date.parse(s); return Number.isFinite(t) ? dayIn(tz, t) : ''; };

/** The moment a clock hour falls on a calendar day in a zone (ms): 18 on '2026-12-10' in Europe/Berlin is 17:00 UTC. */
export function atIn(tz, day, hour = 0) {
  const [y, m, d] = day.split('-').map(Number); const want = Date.UTC(y, m - 1, d, hour);
  const offset = (t) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000; };
  const t = want - offset(want); return want - offset(t);   // twice, so a change of clocks between the two reads is met
}
/** The hour the evening brief is written when no evening founder schedule says otherwise: moves after it go into the next
 *  morning's brief. */
export const EVENING_HOUR = 18;

/** Morning or evening, from the hour a schedule runs: 5 to 11 morning, 16 to 22 evening, else null. */
export const partOfDay = (hour) => (hour >= 5 && hour <= 11 ? 'morning' : hour >= 16 && hour <= 22 ? 'evening' : null);

const who = (e) => [one(e.companyName, 60), one(e.title, 60)].filter(Boolean).join(', ');
/** One due row of Sales in plain words. */
const dueWhat = (d) => (d.what === 'invoice' ? 'Invoice due' : d.what === 'over_limit' ? `Past ${one(d.text, 60)}` : one(d.text, 80) || 'Next step');
const cut = (rows, items, where) => (items.length > MAX ? [...rows.slice(0, MAX), `and ${items.length - MAX} more, in ${where}`] : rows);

/** The sections, from facts already gathered (facts: Sales' founderFacts or null when Sales is off; important: the
 *  records Mail keeps or null when Mail is off; waiting: drafts waiting or null). */
export function founderSections({ kind = 'morning', facts = null, important = null, waiting = null, tz = 'UTC', now = Date.now(), eveningHour = EVENING_HOUR, from = null }) {
  const today = dayIn(tz, now); const tomorrow = nextDay(today);
  const sections = [];
  const mailRow = (r) => `${one(r.name || r.from, 60)}${r.company ? ` · ${one(r.company, 50)}` : ''}${r.stage ? ` · ${one(r.stage, 30)}` : ''}: ${one(r.line || r.subject, 120)}`;
  const due = Array.isArray(facts?.due) ? facts.due : null;
  const dueOn = (day) => due.filter((d) => factDay(d.day, tz) === day).map((d) => `${who(d)}: ${dueWhat(d)}`);
  if (kind === 'evening') {
    if (Array.isArray(facts?.moved)) {
      const moved = facts.moved.filter((m) => factDay(m.at, tz) === today);
      sections.push({ title: `Moved today (${moved.length})`, rows: moved.length ? cut(moved.map((m) => `${who(m)}: ${one(m.from, 30)} to ${one(m.to, 30)}`), moved, 'Sales') : ['Nothing moved today.'] });
    }
    if (waiting) sections.push({ title: `Drafts waiting (${waiting.length})`, rows: waiting.length ? cut(waiting.map((w) => one(w.title, 120)), waiting, 'Home') : ['No draft waits for you.'] });
    if (important) {
      const open = important.filter((r) => r.important && factDay(r.at, tz) === today && r.draftStatus !== 'sent');
      sections.push({ title: `Mail without a reply (${open.length})`, rows: open.length ? cut(open.map(mailRow), open, 'Mail') : ['Every important mail today has a reply.'] });
    }
    if (due) {
      const rows = dueOn(tomorrow);
      sections.push({ title: `Due tomorrow (${rows.length})`, rows: rows.length ? cut(rows, rows, 'Sales') : ['Nothing is due tomorrow.'] });
    }
  } else {
    if (important) {
      const urgent = important.filter((r) => r.important && r.draftId && r.draftStatus && r.draftStatus !== 'sent');
      sections.push({ title: `Urgent mail with drafts (${urgent.length})`, rows: urgent.length ? cut(urgent.map(mailRow), urgent, 'Mail') : ['No urgent mail waits.'] });
    }
    if (due) {
      const moving = dueOn(today);
      sections.push({ title: `Moving today (${moving.length})`, rows: moving.length ? cut(moving, moving, 'Sales') : ['Nothing is due today.'] });
    }
    if (facts && 'quietRisk' in facts) {
      const q = facts.quietRisk;
      sections.push({ title: 'One quiet risk', rows: [q ? `${who(q)}: ${q.days} days in ${one(q.stageLabel, 30)} (usual ${q.limit}), no mail since` : 'None.'] });
    }
    // moves since the evening brief last ran (from: ms; else its hour yesterday in his zone), so a move between that brief and
    // this one is never missed; a move kept as a day only counts from the cut's day to today (its hour is not known)
    if (Array.isArray(facts?.moved)) {
      const cutAt = Number.isFinite(from) ? from : atIn(tz, prevDay(today), eveningHour); const cutDay = dayIn(tz, cutAt);
      const since = (m) => { const s = String(m.at ?? ''); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s >= cutDay && s <= today; const t = Date.parse(s); return Number.isFinite(t) && t >= cutAt; };
      const moved = facts.moved.filter(since);
      sections.push({ title: `Moved since last evening (${moved.length})`, rows: moved.length ? cut(moved.map((m) => `${who(m)}: ${one(m.from, 30)} to ${one(m.to, 30)}`), moved, 'Sales') : ['Nothing moved since last evening.'] });
    }
  }
  return sections;
}

/** Gather from the modules that are on. Returns { sections, tz, kind } (sections empty when Sales and Mail are both off). */
export async function gatherFounder(ctx, { kind = 'morning', now = Date.now() } = {}) {
  const tz = ownerZone(ctx);
  // yesterday to tomorrow, as days in his zone: moves late last night (by the clock Sales keeps), today and tomorrow are all in it
  const today = dayIn(tz, now); const from = eveningCutOf(ctx, now) ?? atIn(tz, prevDay(today), 0); const until = nextDay(today);
  const since = [prevDay(today), dayIn(tz, from)].sort()[0];
  const sales = ctx.modules.api('sales'); const mail = ctx.modules.api('mail');
  let facts = null; let important = null; let waiting = null;
  if (typeof sales?.founderFacts === 'function') { try { facts = (await sales.founderFacts({ since, until })) || null; } catch (e) { ctx.log('founder brief: sales', e.message); } }
  if (typeof mail?.important === 'function') { try { important = mail.important()?.list || []; } catch (e) { ctx.log('founder brief: mail', e.message); } }
  if (kind === 'evening') {
    const lists = [];
    for (const id of ['mail', 'sales']) { const w = ctx.modules.api(id)?.waiting; if (typeof w === 'function') { try { lists.push(...((await w()) || [])); } catch {} } }
    waiting = mail || sales ? lists : null;
  }
  return { sections: founderSections({ kind, facts, important, waiting, tz, now, from }), tz, kind };
}

/** When the evening founder brief last ran (ms): the earliest last run of the evening founder schedules that are on (cron
 *  hour 16 to 22) and ran in the last four days, so a move is shown twice rather than missed. Null when there is none: the
 *  morning then starts at the beginning of yesterday. */
export function eveningCutOf(ctx, now = Date.now()) {
  let rows = []; try { rows = ctx.db?.all("SELECT cron, last_run, last_status FROM m_flows_schedules WHERE kind = 'founder' AND enabled = 1 AND cron IS NOT NULL") || []; } catch { return null; }
  const runs = rows.filter((r) => { const h = String(r?.cron || '').trim().split(/\s+/)[1]; return /^\d+$/.test(h || '') && partOfDay(Number(h)) === 'evening' && !['failed', 'skipped'].includes(r?.last_status); })
    .map((r) => Date.parse(r?.last_run || '')).filter((t) => Number.isFinite(t) && t <= now && now - t <= 4 * 86400000);
  return runs.length ? Math.min(...runs) : null;
}

/** The whole brief text. */
export function composeFounder({ sections, tz, kind }) {
  const head = kind === 'evening' ? 'Your evening founder brief.' : 'Your morning founder brief.';
  if (!sections.length) return `${head} Sales and Mail are off, so there is nothing to report.`;
  const body = sections.flatMap((s) => ['', `**${s.title}**`, ...s.rows.map((r) => `- ${r}`)]);
  return [head, ...body].join('\n').trim();   // days and counts only: no time is printed, so no zone line
}

export const FOUNDER_MORNING = { title: 'Morning founder brief', when: 'Every morning at 8', cron: '0 8 * * *', prompt: 'Founder brief: urgent mail with drafts, engagements moving today, one quiet risk, what moved since last evening.', kind: 'founder', part: 'morning', topics: [] };
export const FOUNDER_EVENING = { title: 'Evening founder brief', when: 'Every evening at 6', cron: '0 18 * * *', prompt: 'Founder brief: what moved today, drafts waiting, mail without a reply, what is due tomorrow.', kind: 'founder', part: 'evening', topics: [] };
