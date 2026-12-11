// "Make it regular": how often a finished ask repeats, read by rules only (never a model), in the owner's zone.
// readRegular gives the card its repeating time and the next three runs; tooOften keeps it at most once an hour.
import { Cron } from 'croner';
import { parseWhen, describeCron } from './when.js';

const HOUR = 3600000;
const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Would this cron come due more than once an hour anywhere in its next 400 runs? */
export function tooOften(cron, timeZone) {
  try { const c = new Cron(cron, { timezone: timeZone, paused: true }); const runs = c.nextRuns(400); c.stop(); return runs.some((d, i) => i && d - runs[i - 1] < HOUR - 1000); } catch { return false; }
}

/** The next n runs of a cron in a zone, as ISO times. */
export function nextRuns(cron, timeZone, n = 3, now = Date.now()) {
  const c = new Cron(cron, { timezone: timeZone, paused: true }); const runs = c.nextRuns(n, new Date(now)); c.stop();
  return runs.map(d => d.toISOString());
}

/** Today's weekday and day of the month in a zone. */
function today(timeZone, now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', day: 'numeric' }).formatToParts(new Date(now)).map(x => [x.type, x.value]));
  return { wd: WEEKDAY[p.weekday], d: Number(p.day) };
}

/**
 * readRegular({ choice: 'day' | 'weekday' | 'week' | 'month' | 'words', time: 'HH:MM', words }, { timeZone, now })
 *   -> { ok: true, cron, text, next: [iso, iso, iso] } or { ok: false, error } (one plain line).
 * 'week' repeats on today's weekday and 'month' on today's date (held at 28), both in his zone.
 */
export function readRegular({ choice, time, words } = {}, { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone, now = Date.now() } = {}) {
  let cron;
  if (choice === 'words') {
    const p = parseWhen(words, { timeZone, now });
    if (!p) return { ok: false, error: 'Say how often in words like "every Monday at 9", or pick one above.' };
    if (!p.cron) return { ok: false, error: 'That runs once. Say how often it repeats, for example "every Friday at 5 pm".' };
    cron = p.cron;
  } else {
    const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(time ?? '09:00').trim());
    if (!m) return { ok: false, error: 'Pick a time of day.' };
    const hh = Number(m[1]); const mm = Number(m[2]); const t = today(timeZone, now);
    const dow = { day: '*', weekday: '1-5', week: String(t.wd), month: '*' }[choice];
    if (dow == null) return { ok: false, error: 'Pick how often it runs.' };
    cron = `${mm} ${hh} ${choice === 'month' ? Math.min(t.d, 28) : '*'} * ${dow}`;
  }
  if (tooOften(cron, timeZone)) return { ok: false, error: 'That is more often than once an hour. Pick an hour or longer.' };
  return { ok: true, cron, text: describeCron(cron), next: nextRuns(cron, timeZone, 3, now) };
}

/** The save route's check for a schedule made from the card: a repeating time given as cron, at most hourly. Throws a plain line. */
export function checkRegular(body, timeZone, bad) {
  const cron = String(body?.cron || '').trim();
  if (!cron || body?.at) throw bad('Say how often it repeats: pick one of the choices or write "every Monday at 9".');
  if (tooOften(cron, timeZone)) throw bad('That is more often than once an hour. Pick an hour or longer.');
}
