// Days in stage and invoices past due, counted by code from the stored history (m_sales_steps) and the billing line. Each
// open deal gets its reasons ({ code, label, icon, at }) for the Radar and the Home feed, and once a day a deal over its
// usual days, or with an invoice past due, gets one follow-up DRAFT to its main person: a fixed short text written by code
// (no model, so nothing is invented and no text of the owner's leaves this PC), one per stay in a stage and one per due day.
// Nothing is sent: the draft waits for Approve and send like any other. Never contact and "asked to stop" are checked here
// and again at the send. Days are counted in the owner's zone, never UTC.
import { todayIn, TRACKS } from './crm.js';

/** Usual days per stage before a nudge; the owner changes any (kv 'stageDays'). A stage not named has no limit. Engagements
 *  only: a sales-track deal in New was never mailed, so a nudge there would claim a talk that did not happen. */
export const STAGE_DAYS = Object.freeze({
  engagement: { first_talk: 14, nda: 10, mou: 10, proposal: 10, negotiation: 14, signed: 14 },
});
/** The reasons in order of urgency (the Radar's order). mail_draft is given by Flows' important-mail score. */
export const REASONS = Object.freeze([
  { code: 'invoice_past_due', icon: 'coins', label: 'Invoice past due' },
  { code: 'step_overdue', icon: 'warning', label: 'Next step overdue' },
  { code: 'mail_draft', icon: 'mail', label: 'Mail waits with a draft' },
  { code: 'over_limit', icon: 'clock', label: 'Over its usual days' },
  { code: 'step_today', icon: 'calendar', label: 'Next step today' },
]);
export const NUDGE_MAX = 10;   // drafts written in one run at most
const RANK = Object.fromEntries(REASONS.map((r, i) => [r.code, i]));
const ICON = Object.fromEntries(REASONS.map((r) => [r.code, r.icon]));
/** Order reasons by urgency, then the oldest first. */
export const byUrgency = (a, b) => (RANK[a.code] ?? 99) - (RANK[b.code] ?? 99) || String(a.at).localeCompare(String(b.at));

/** Whole days from day a to day b (YYYY-MM-DD each). */
export const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** The usual days, the owner's over the defaults. */
export function stageDays(kv) {
  const own = kv?.get?.('stageDays', {}) || {};
  const out = {};
  for (const [track, list] of Object.entries(STAGE_DAYS)) {
    out[track] = { ...list };
    for (const [k, v] of Object.entries(own[track] || {})) if (TRACKS[track].stages.some((s) => s.id === k) && !TRACKS[track].closed.includes(k)) { if (v === null) delete out[track][k]; else if (Number.isInteger(v)) out[track][k] = v; }
  }
  return out;
}
/** { track: { stage: days | null } }: days 1 to 365; null means no limit for that stage. Refused with the reason. */
export function setStageDays(kv, patch = {}) {
  const own = kv.get('stageDays', {}) || {};
  for (const [track, list] of Object.entries(patch || {})) {
    const tr = track in STAGE_DAYS && TRACKS[track]; if (!tr || !list || typeof list !== 'object') throw Object.assign(new Error('A limit is for the engagement stages.'), { status: 400, field: 'track' });
    for (const [k, v] of Object.entries(list)) {
      if (!tr.stages.some((s) => s.id === k) || tr.closed.includes(k)) throw Object.assign(new Error('That stage does not exist or is closed.'), { status: 400, field: k });
      if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 365)) throw Object.assign(new Error('Say a number of days from 1 to 365.'), { status: 400, field: k });
      own[track] = { ...(own[track] || {}), [k]: v };
    }
  }
  kv.set('stageDays', own);
  return stageDays(kv);
}

/**
 * The facts of one deal as code counts them today: { dealId, companyId, title, track, stage, stageLabel, since, days, limit,
 * over, invoice: { pastDue, due, value, currency, stage }, next: { step, date, due }, reasons }. A closed deal has no reasons.
 */
export function dealFacts(crm, deal, { today, limits }) {
  const since = crm.stageSince(deal.id).day;
  const days = Math.max(0, dayDiff(since, today));
  const limit = deal.open ? limits[deal.track]?.[deal.stage] ?? null : null;
  const over = limit != null && days > limit;
  const b = deal.billing || {};
  const pastDue = !!b.pastDue;   // invoiced and its due day before today, in the owner's zone (crm.dealOut)
  const reasons = [];
  const r = (code, label, at) => reasons.push({ code, label, icon: ICON[code], at });
  if (pastDue) r('invoice_past_due', 'Invoice past due', b.due);
  if (deal.open && deal.due === 'overdue') r('step_overdue', 'Next step overdue', deal.nextDate);
  if (over) r('over_limit', `${days} days in ${deal.stageLabel}`, addDays(since, limit + 1));
  if (deal.open && deal.due === 'today') r('step_today', 'Next step today', deal.nextDate);
  return { dealId: deal.id, companyId: deal.companyId, companyName: deal.companyName, title: deal.title, track: deal.track, stage: deal.stage, stageLabel: deal.stageLabel, open: deal.open,
    since, days, limit, over, invoice: { pastDue, due: b.due || '', value: b.value ?? null, currency: b.currency || '', stage: b.stage || '' },
    next: { step: deal.nextStep, date: deal.nextDate, due: deal.due }, reasons: reasons.sort(byUrgency) };
}
/** Every deal's facts (open ones, and closed ones with an invoice past due), most urgent first. */
export function allFacts(crm, { kv, clock = () => new Date() } = {}) {
  const today = todayIn(crm.timeZone(), clock()); const limits = stageDays(kv);
  return crm.deals().map((d) => dealFacts(crm, d, { today, limits })).filter((f) => f.open || f.invoice.pastDue)
    .sort((a, b) => (a.reasons.length ? 0 : 1) - (b.reasons.length ? 0 : 1) || (a.reasons[0] && b.reasons[0] ? byUrgency(a.reasons[0], b.reasons[0]) : 0) || b.days - a.days);
}

/** The deal's main person with a mail address: its main contact, else the first of its people with one. null when none. */
export function mainPerson(crm, deal) {
  const ct = deal.contactId ? crm.getContact(deal.contactId) : null;
  if (ct?.email) return { name: ct.name || '', email: ct.email };
  const p = (deal.people || []).find((x) => x.email); return p ? { name: p.name || '', email: p.email } : null;
}
/** Mail from the company since a day (placed on this deal, or on the company and no engagement): they are talking. */
function mailSince(crm, deal, day) {
  if (!deal.companyId) return false;
  const zone = crm.timeZone();
  return crm.mailLinks(deal.companyId).some((m) => (m.dealId === deal.id || !m.dealId) && m.date && todayIn(zone, new Date(m.date)) >= day);
}
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
function longDay(day, locale) { try { return new Date(day + 'T00:00:00Z').toLocaleDateString(locale || undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); } catch { return day; } }

/** The fixed text of a nudge draft: { subject, body, note }. Written by code; the owner changes it before he sends it. */
export function nudgeText(kind, { deal, person, facts, ownerName = '', locale = '' }) {
  const hello = firstName(person?.name) ? `Hello ${firstName(person.name)},` : 'Hello,';
  const sign = ['Best regards,', ownerName].filter(Boolean).join('\n');
  if (kind === 'invoice') {
    return { subject: `Invoice for ${deal.title}`, note: `Nudge: the invoice was due on ${longDay(facts.invoice.due, locale)}.`,
      body: `${hello}\n\nA short reminder about the invoice for ${deal.title}, which was due on ${longDay(facts.invoice.due, locale)}. Could you let me know when the payment is planned?\n\n${sign}` };
  }
  // no "following up" (nothing may have been sent before) and no deal title (the owner's own name for it stays on the desk)
  const co = String(deal.companyName || '').trim();
  return { subject: co ? `A short note for ${co}` : 'A short note', note: `Nudge: ${facts.days} days in ${deal.stageLabel}; usual ${facts.limit}.`,
    body: `${hello}\n\nA short note about the next step${co ? ` with ${co}` : ''}. Is there anything you need from us?\n\n${sign}` };
}

/**
 * One nudge run: { made: [{ dealId, draftId, kind }], skipped: [{ dealId, why }], stopped }. blocked(list) says why a
 * send to those addresses must not go ('' when it may); halted() is Panic. The draft is a Sales draft of the deal (status
 * waiting): one per deal per stay in a stage ('stage:<stage>:<since>') and one per invoice due day ('invoice:<due>').
 */
export function runNudges({ crm, store, kv, blocked = () => '', halted = () => false, clock = () => new Date(), ownerName = '', locale = '', max = NUDGE_MAX } = {}) {
  const made = []; const skipped = []; let stopped = false;
  const today = todayIn(crm.timeZone(), clock()); const limits = stageDays(kv);
  for (const deal of crm.deals()) {
    const f = dealFacts(crm, deal, { today, limits });
    const want = [];
    if (f.invoice.pastDue) want.push({ kind: 'invoice', key: `invoice:${f.invoice.due}` });
    if (f.over && deal.track === 'engagement' && !mailSince(crm, deal, f.since)) want.push({ kind: 'stage', key: `stage:${deal.stage}:${f.since}` });
    for (const w of want) {
      if (halted()) { stopped = true; break; }
      if (made.length >= max) { skipped.push({ dealId: deal.id, why: 'cap' }); continue; }
      if (store.nudgeDraft(deal.id, w.key)) continue;                         // one per deal per stage stay, one per due day
      const person = mainPerson(crm, deal);
      if (!person) { skipped.push({ dealId: deal.id, why: 'no address' }); continue; }   // on the Radar only
      const no = blocked([person.email]); if (no) { skipped.push({ dealId: deal.id, why: no }); continue; }
      const t = nudgeText(w.kind, { deal, person, facts: f, ownerName, locale });
      let d;
      try { d = store.addDraft({ dealId: deal.id, nudge: w.key, channel: 'email', to: person.email, subject: t.subject, body: t.body, note: t.note, agentId: 'closer' }); }
      catch (e) { if (/UNIQUE/i.test(e.message)) continue; throw e; }
      made.push({ dealId: deal.id, draftId: d.id, kind: w.kind });
    }
    if (stopped) break;
  }
  return { made, skipped, stopped };
}
