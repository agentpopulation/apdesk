// Facts for the founder briefs and the important-mail score (both built in Flows: important.js, founder.js). Code reads the CRM
// only: no model, no words read from mail text, nothing invented. Days are the owner's zone; a fact nobody stored is left out.
import { todayIn } from './crm.js';
import { allFacts, byUrgency } from './nudges.js';
import { boxKey } from './outreach.js';

/** A day (YYYY-MM-DD) of a day or an instant, in the owner's zone; '' when it is neither. */
export function dayOf(v, zone) {
  const s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = Date.parse(s); return isNaN(t) ? '' : todayIn(zone, new Date(t));
}

/**
 * founderFacts({ since, until }): days or instants, read as days in the owner's zone (both default to today; until is
 * included). -> { zone, today, since, until,
 *   moved:   stage and billing moves on those days [{ dealId, title, companyName, kind, from, to, at }],
 *   due:     what falls due on those days [{ dealId, title, companyName, what: 'next_step' | 'invoice' | 'over_limit', day, text }],
 *   pastDue: invoices past due [{ dealId, title, companyName, due, value, currency }],
 *   urgent:  open deals with a reason, most urgent first [{ dealId, title, companyName, stageLabel, reasons }],
 *   quietRisk: the open engagement furthest past its usual days with no mail from them in that time, or null,
 *   draftsWaiting: unsent drafts [{ id, title, dealId, leadId, at }] }
 */
export function founderFacts({ crm, store, kv, clock = () => new Date() }, { since, until } = {}) {
  const zone = crm.timeZone(); const today = todayIn(zone, clock());
  const from = dayOf(since, zone) || today; const to = dayOf(until, zone) || (from > today ? from : today);
  const inRange = (d) => !!d && d >= from && d <= to;
  const facts = allFacts(crm, { kv, clock });
  const name = (f) => ({ dealId: f.dealId, title: f.title, companyName: f.companyName || '' });
  // a step's time is kept as an instant: ask from the day before and keep the steps whose day in the owner's zone is in range
  const before = new Date(Date.parse(from + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  const moved = crm.stepsSince(before).filter((s) => inRange(dayOf(s.at, zone))).map((s) => ({ dealId: s.dealId, title: s.dealTitle, companyName: s.companyName, kind: s.kind, from: s.fromLabel, to: s.toLabel, at: s.at }));
  const due = [];
  for (const f of facts) {
    if (f.open && inRange(f.next.date)) due.push({ ...name(f), what: 'next_step', day: f.next.date, text: f.next.step || '' });
    if (f.invoice.stage === 'invoiced' && inRange(f.invoice.due)) due.push({ ...name(f), what: 'invoice', day: f.invoice.due, text: '' });
    if (f.limit != null) { const at = new Date(Date.parse(f.since + 'T00:00:00Z') + (f.limit + 1) * 864e5).toISOString().slice(0, 10); if (inRange(at)) due.push({ ...name(f), what: 'over_limit', day: at, text: `${f.limit} days in ${f.stageLabel}` }); }
  }
  due.sort((a, b) => a.day.localeCompare(b.day));
  const pastDue = facts.filter((f) => f.invoice.pastDue).map((f) => ({ ...name(f), due: f.invoice.due, value: f.invoice.value, currency: f.invoice.currency }));
  const urgent = facts.filter((f) => f.open && f.reasons.length).map((f) => ({ ...name(f), stageLabel: f.stageLabel, reasons: f.reasons })).sort((a, b) => byUrgency(a.reasons[0], b.reasons[0]));
  // one quiet risk: the open engagement furthest past its usual days, with no mail from its company since it entered the stage
  const quiet = facts.filter((f) => f.open && f.track === 'engagement' && f.over && !(f.companyId && crm.mailLinks(f.companyId).some((m) => (m.dealId === f.dealId || !m.dealId) && dayOf(m.date, zone) >= f.since)))
    .sort((a, b) => (b.days - b.limit) - (a.days - a.limit))[0];
  const quietRisk = quiet ? { ...name(quiet), stageLabel: quiet.stageLabel, days: quiet.days, limit: quiet.limit, since: quiet.since } : null;
  const draftsWaiting = store.drafts().filter((d) => d.status === 'waiting').map((d) => ({ id: d.id, title: d.subject || '', dealId: d.dealId, leadId: d.leadId || null, at: d.updated || d.created }));
  return { zone, today, since: from, until: to, moved, due, pastDue, urgent, quietRisk, draftsWaiting };
}

/**
 * scoreInputs(messages): for each mail [{ id, from, date? }], what the CRM knows about its sender, by code. A sender whose
 * domain is no company's site is left out (not scored). -> [{ messageId, companyId, companyName, kinds, dealId, dealTitle,
 * track, stage, stageLabel, pastDue, overLimit, replyToSent }]. replyToSent: a Sales mail was sent to this address before.
 * The deal is the mail's placed engagement, else the company's one open deal (engagement first); null with none or several.
 */
export function scoreInputs({ crm, store, kv, clock = () => new Date() }, messages = []) {
  const facts = new Map(allFacts(crm, { kv, clock }).map((f) => [f.dealId, f]));
  const sent = new Set(store.drafts({ status: 'sent' }).filter((d) => d.to).map((d) => boxKey(d.to)));
  const out = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    const addr = String(m?.from || '').match(/[^\s<>"]+@[^\s<>"]+/)?.[0] || '';
    const co = addr ? crm.companyForMail(addr) : null; if (!co) continue;
    const placed = m?.id ? crm.mailLinks(co.id).find((l) => l.messageId === m.id && l.dealId) : null;
    const open = crm.deals().filter((d) => d.companyId === co.id && d.open);
    const eng = open.filter((d) => d.track === 'engagement');
    const deal = placed ? crm.getDeal(placed.dealId) : eng.length === 1 ? eng[0] : !eng.length && open.length === 1 ? open[0] : null;
    const f = deal ? facts.get(deal.id) : null;
    out.push({ messageId: m?.id || null, companyId: co.id, companyName: co.name, kinds: co.kinds || [], dealId: deal?.id || null, dealTitle: deal?.title || '', track: deal?.track || '', stage: deal?.stage || '', stageLabel: deal?.stageLabel || '',
      pastDue: f ? f.invoice.pastDue : open.some((d) => facts.get(d.id)?.invoice.pastDue), overLimit: !!f?.over, replyToSent: sent.has(boxKey(addr)) });
  }
  return out;
}
