// Pace for sales mail: a daily cap per mailbox, a send window in the recipient's hours, and a bounce watch.
// All of it is code over dates and stored rows. Mail text is matched by code here and never given to a model.

export const PACE_DEFAULTS = Object.freeze({ cap: 20, start: 9, end: 18, bounceRate: 5 });
/** The owner's numbers, each kept inside a sane range; anything else falls back to the start value. */
export function paceOf(v = {}) {
  const n = (x, lo, hi, d) => { const k = Math.round(Number(x)); return Number.isFinite(k) && k >= lo && k <= hi ? k : d; };
  const start = n(v.start, 0, 23, PACE_DEFAULTS.start); let end = n(v.end, 1, 24, PACE_DEFAULTS.end);
  if (end <= start) end = PACE_DEFAULTS.end > start ? PACE_DEFAULTS.end : 24;
  return { cap: n(v.cap, 1, 500, PACE_DEFAULTS.cap), start, end, bounceRate: n(v.bounceRate, 1, 50, PACE_DEFAULTS.bounceRate) };
}

const okZone = (z) => { if (!z) return undefined; try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return z; } catch { return undefined; } };
/** { y, m, d, hour, minute, weekday (0 Sunday) } of a moment in a zone (the computer's own when none is given). */
export function localParts(at, zone) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: okZone(zone), hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(new Date(at)).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hour: +p.hour % 24, minute: +p.minute, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
/** The first moment of the local day that holds `at`, in that zone. */
export function dayStartIn(zone, at = Date.now()) {
  const p = localParts(at, zone);
  let guess = Date.UTC(p.y, p.m - 1, p.d);
  for (let i = 0; i < 3; i++) { const q = localParts(guess, zone); const diff = Date.UTC(q.y, q.m - 1, q.d, q.hour, q.minute) - Date.UTC(p.y, p.m - 1, p.d); if (!diff) break; guess -= diff; }
  return new Date(guess);
}
/** null while the local hour in `zone` is inside [start, end); else the next moment it is (on a quarter hour). */
export function nextWindow(at, zone, { start, end }) {
  const inside = (t) => { const h = localParts(t, zone).hour; return h >= start && h < end; };
  if (inside(at)) return null;
  const q = 15 * 60000; let t = Math.ceil(new Date(at).getTime() / q) * q;
  for (let i = 0; i < 4 * 50; i++, t += q) if (inside(t)) return new Date(t);
  return null;
}

// ---- bounces: a delivery report sent back to the mailbox, matched by code on its sender and subject
const BOUNCE_FROM = /^(?:mailer-?daemon|postmaster|mail-?daemon)@/i;
const BOUNCE_SUBJECT = /undeliver|delivery (?:status notification|has failed|failure|incomplete)|returned mail|mail delivery (?:failed|failure|subsystem)|failure notice|could not be delivered|non-?delivery|address not found/i;
/** True for a message that reads as a failed-delivery report. */
export const isBounce = (m) => BOUNCE_FROM.test(String(m?.from || '')) || BOUNCE_SUBJECT.test(String(m?.subject || ''));
/**
 * The bounce rate over sales sends: sent [{ to, at }], reports [{ from, subject, text, date }], both from the last days.
 * A send counts as bounced when a report dated after it names its address. paused when at least 2 bounced and the
 * share is above the owner's rate (in %).
 */
export function bounceRate(sent, reports, rate) {
  const bounced = new Set();
  for (const r of reports) {
    if (!isBounce(r)) continue;
    const text = `${r.subject || ''}\n${r.text || ''}`.toLowerCase(); const when = Date.parse(r.date || '') || 0;
    for (const s of sent) if (s.to && when >= (Date.parse(s.at) || 0) && text.includes(s.to.toLowerCase())) bounced.add(s.to.toLowerCase());
  }
  const sends = new Set(sent.map(s => String(s.to || '').toLowerCase()).filter(Boolean)).size;
  const n = bounced.size;
  return { sends, bounced: n, paused: n >= 2 && sends > 0 && (n / sends) * 100 > rate };
}
