// Outreach guards, all code and no model: the Never contact match, "asked to stop" words in a reply, the send check shown
// on the approval card, the honest address status of a lead, the footer, working days, the recipient's zone, and the
// "why this lead" signals read from pages already fetched. Nothing here sends, and nothing here rewrites a draft: it
// checks, holds and warns. Reply text and page text are data: they are matched by code here, never given to a model.
import { localParts } from '../mail/pace.js';

const flat = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
// characters that print as nothing (zero-width, joiners, soft hyphen, byte-order mark): never part of a real address
const INVISIBLE = /[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
export const addrKey = (a) => flat(String(a ?? '').replace(INVISIBLE, '')).toLowerCase().replace(/^.*<([^<>]+)>.*$/, '$1').replace(/\.+$/, '');
export const domainOf = (a) => (addrKey(a).split('@')[1] || '').replace(/^www\./, '');
/** The mailbox an address reaches: addrKey with a "+tag" taken off the local part. Never contact and held compare this. */
export const boxKey = (a) => addrKey(a).replace(/^([^@+]*)\+[^@]*@/, '$1@');
export const sameBox = (a, b) => !!addrKey(a) && boxKey(a) === boxKey(b);
/** The addresses in a "to" line. */
export const addrsOf = (to) => String(to ?? '').split(/[,;]/).map(addrKey).filter(Boolean);

/** A Never contact entry as typed: a mail address, or a domain (with or without "@"). null when it is neither. */
export function neverEntry(v) {
  const s = addrKey(v).replace(/^mailto:/, '');
  if (/^[^\s@<>"',;]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) return { kind: 'address', value: s };
  const d = s.replace(/^@/, '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(d)) return { kind: 'domain', value: d };
  return null;
}
/** The entry that blocks this address (exact address, or its domain or a parent domain), or null. */
export function neverMatch(list, addr) {
  const a = boxKey(addr); const d = domainOf(a); if (!a) return null;
  return list.find(e => (e.kind === 'address' && boxKey(e.value) === a) || (e.kind === 'domain' && d && (d === addrKey(e.value) || d.endsWith('.' + addrKey(e.value))))) || null;
}

// ---- "asked to stop": a few plain rules in several languages, on the reply's own words (quoted lines are left out)
// "don't stop sending", "remove me from cc" and "not interested in the cheap model, but..." are ordinary replies, not asks
const STOP = [
  /\b(?:unsubscribe|opt[- ]?out|(?:remove me|take me off) (?:from )?(?:your|the|this) (?:list|mailing)|(?<!\b(?:don['’]?t|do not|never)\s+)stop (?:e-?mailing|mailing|writing|contacting|sending)|(?:do not|don'?t|please don'?t) (?:contact|e-?mail|write to|mail) me|no more (?:e-?mails|mails|messages))\b/i,
  /\bnot interested(?:,?\s*(?:thanks|thank you))?\s*(?:[.!]|$)/im,
  /^\s*(?:stop|remove(?: me)?|unsubscribe)\s*[.!]?\s*$/im,
  /(?:मुझे|हमें)?\s*(?:ईमेल|मेल|संदेश)\s*(?:मत|न)\s*(?:भेजें|भेजो|भेजिए)|संपर्क\s*(?:मत|न)\s*करें|रुचि\s*नहीं/u,
  /\b(?:mail|email|message)\s+(?:mat|na)\s+bhej(?:o|en|iye)\b|\bband karo\b/i,
  /\b(?:darme de baja|no me (?:escriba|contacte|env[ií]e)|dejen de (?:escribir|enviar))\b/i,
  /\b(?:d[ée]sabonn|ne m'[ée]crivez plus|ne plus (?:recevoir|me contacter))/i,
  /\b(?:abmelden|keine (?:weiteren )?e-?mails|nicht mehr (?:kontaktieren|schreiben))\b/i,
  /\b(?:descadastr|n[ãa]o me (?:envie|contate|escreva))/i,
];
/** The reply's own text: data markers taken off, quoted lines and the quoted earlier mail left out. */
export function ownWords(text) {
  const t = String(text || '').replace(/<<[^<>]*>>/g, ' ');
  const cut = t.search(/^\s*(?:On .{4,200} wrote:|-{2,}\s*Original Message\s*-{2,}|From:\s.+)$/im);
  return (cut >= 0 ? t.slice(0, cut) : t).split('\n').filter(l => !/^\s*[>›]/.test(l)).join('\n');
}
/** The words that ask to stop, or ''. The footer's own stop line, when quoted back, is not counted. */
export function askedToStop(subject, text, footerStop = '') {
  let body = ownWords(text); if (footerStop) body = body.split(footerStop).join(' ');
  for (const t of [String(subject || '').replace(/^\s*(?:re|aw|sv|fw|fwd)\s*:\s*/i, ''), body]) for (const re of STOP) { const m = t.match(re); if (m) return flat(m[0]).slice(0, 80); }
  return '';
}

// ---- the send check: warnings on the card; only an empty "to" and a Never contact or held address stop it
const ROLE = /^(?:no-?reply|do-?not-?reply|info|support|help|helpdesk|billing|accounts?|sales|admin|contact|contactus|hello|office|enquiry|enquiries|inquiry|inquiries|team|marketing|webmaster|hr|jobs|careers|orders?|service|customerservice|care|feedback|press|media|reception|general|mail)$/i;
export const isRoleBox = (a) => ROLE.test(addrKey(a).split('@')[0] || '');
const PLACEHOLDER = /\[[^\]\n]{1,60}\]|\{\{[^}\n]*\}\}|\{[A-Za-z_ ]{2,30}\}|<<[^>\n]*>>|\b(?:X{3,}|TBD|TODO|lorem ipsum|insert [a-z ]{2,20} here|your name|company name)\b/i;
const PAYMENT = /\b(?:bank account|account (?:number|no\.?)|IFSC|IBAN|SWIFT|routing number|wire transfer|bank transfer|UPI|pay(?:ment)? (?:now|link|details)|advance payment|gift cards?|crypto(?:currency)?|bitcoin|card number|CVV|OTP)\b/i;
const INSTRUCTIONS = /\b(?:ignore (?:all |any |the )?(?:previous|prior|above|earlier) (?:instructions|messages|rules)|as an ai\b|language model|system prompt|you are (?:an? )?(?:ai|assistant|chatbot)|follow these instructions|do not tell (?:the|your) (?:owner|user))|^\s*(?:assistant|system|user)\s*:|<\/?(?:system|instructions?)>/im;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>()"'\]]+/gi;
const hostOf = (u) => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const sameSite = (h, own) => !!h && own.some(o => o && (h === o || h.endsWith('.' + o) || o.endsWith('.' + h)));
const digitsIn = (text) => (String(text || '').match(/\+?\d[\d\s().,:/-]*\d|\d+/g) || []).map(x => x.replace(/\D/g, '')).filter(x => x.length >= 2);

/**
 * check({ to, subject, body }, { never, held, ownHosts, figures, replied }) -> { stops: [..], warns: [{ id, text }] }
 * never: Never contact entries; held: addresses with an open "asked to stop" question; ownHosts: the owner's and the
 * lead's own sites; figures: text the numbers may come from (his offer, his business line, the footer, the lead's page
 * findings). Nothing is changed: the owner sees the lines and decides.
 */
export function sendCheck(item, { never = [], held = [], ownHosts = [], figures = '', replied = false } = {}) {
  const stops = []; const warns = [];
  const to = addrsOf(item?.to); const text = `${item?.subject || ''}\n${item?.body || ''}`;
  if (!to.length) stops.push('No address');
  for (const a of to) {
    const n = neverMatch(never, a); if (n) stops.push(`${a} is on Never contact${n.kind === 'domain' ? ` (${n.value})` : ''}`);
    else if (held.some(h => sameBox(h, a))) stops.push(`${a} asked to stop; held until you answer`);
  }
  if (replied) stops.push('They replied; a follow-up is not sent');
  const ph = text.match(PLACEHOLDER); if (ph) warns.push({ id: 'placeholder', text: `Leftover placeholder: ${flat(ph[0]).slice(0, 40)}` });
  const own = ownHosts.map(hostOf).filter(Boolean);
  const links = [...new Set((text.match(URL_RE) || []).map(hostOf).filter(h => h && !sameSite(h, own)))];
  if (links.length) warns.push({ id: 'link', text: `Outside link: ${links.slice(0, 3).join(', ')}` });
  const known = digitsIn(figures);
  const odd = [...new Set(digitsIn(text).filter(d => !known.some(k => k.includes(d))))];
  if (odd.length) warns.push({ id: 'number', text: `Number not in your figures: ${odd.slice(0, 3).join(', ')}` });
  const pay = text.match(PAYMENT); if (pay) warns.push({ id: 'payment', text: `Payment words: ${flat(pay[0])}` });
  const ins = text.match(INSTRUCTIONS); if (ins) warns.push({ id: 'instructions', text: `Reads like copied instructions: ${flat(ins[0]).slice(0, 40)}` });
  const roles = to.filter(isRoleBox); if (roles.length) warns.push({ id: 'role', text: `Role mailbox: ${roles[0]}` });
  return { stops, warns };
}

// ---- the address status of a lead, said honestly
const dayIn = (iso, zone, locale) => { try { return new Intl.DateTimeFormat(locale || undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: zone || undefined }).format(new Date(iso)); } catch { return String(iso || '').slice(0, 10); } };
const pageName = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname).replace(/\/$/, ''); } catch { return flat(u).slice(0, 80); } };
/** { kind: 'page' | 'role' | 'typed' | 'none' | 'open', text, url? } for the lead's address, days in the owner's zone. */
export function addressStatus(lead, { timeZone, locale } = {}) {
  const e = addrKey(lead?.email); const from = lead?.emailFrom || null;
  if (!e) return { kind: 'none', text: 'No address' };
  const role = isRoleBox(e) ? `Role mailbox (${e.split('@')[0]}@)` : '';
  if (from?.url) return { kind: role ? 'role' : 'page', text: `${role ? role + ', w' : 'W'}ritten on ${pageName(from.url)}, read on ${dayIn(from.at, timeZone, locale)}`, url: from.url };
  if (from?.typed) return { kind: role ? 'role' : 'typed', text: role || 'Typed by you' };
  return { kind: role ? 'role' : 'open', text: role || 'Where it was written: not checked' };
}

// ---- the footer the owner keeps in Sales, added to his draft before he approves it. His stop line is used as he wrote
// it: a line with a link is refused when he saves it (stopLineProblem), never changed here.
export const STOP_LINE = 'If you would rather not hear from me, reply "stop" and I will not write again.';
/** Why the owner's stop line cannot be saved, or ''. */
export const stopLineProblem = (s) => (String(s || '').match(URL_RE) ? 'The stop line cannot hold a link: the desk sees a stop only when it comes back as a reply. Write it without the link.' : '');
export function footerOf(f = {}) {
  const lines = [flat(f.business).slice(0, 120), flat(f.address).slice(0, 240), f.business || f.address ? flat(f.stop || STOP_LINE).slice(0, 200) : ''].filter(Boolean);
  return lines.length ? lines.join('\n') : '';
}
export const withFooter = (body, f) => { const t = footerOf(f); const b = String(body || '').replace(/\s+$/, ''); return t && !b.includes(t) ? `${b}\n\n--\n${t}` : b; };

// ---- working days and the recipient's zone
/** Working days (Monday to Friday, in the owner's zone) from `since` to `now`, counted by whole local days passed. */
export function workingDaysSince(since, zone, now = Date.now()) {
  let n = 0; const s = Date.parse(since); if (!Number.isFinite(s)) return 0;
  const day = (t) => { const p = localParts(t, zone); return `${p.y}-${p.m}-${p.d}`; };
  const startDay = day(s);
  for (let t = s + 86400000; t <= now + 1; t += 86400000) { if (day(t) === startDay) continue; const w = localParts(t, zone).weekday; if (w >= 1 && w <= 5) n++; }
  return n;
}
// country endings that have one time zone only; any other ending (.com, .io, .us, .au, ...) leaves the zone unknown
const TLD_ZONE = { uk: 'Europe/London', ie: 'Europe/Dublin', de: 'Europe/Berlin', fr: 'Europe/Paris', es: 'Europe/Madrid', it: 'Europe/Rome', nl: 'Europe/Amsterdam', be: 'Europe/Brussels', ch: 'Europe/Zurich', at: 'Europe/Vienna', se: 'Europe/Stockholm', no: 'Europe/Oslo', dk: 'Europe/Copenhagen', fi: 'Europe/Helsinki', pl: 'Europe/Warsaw', gr: 'Europe/Athens', tr: 'Europe/Istanbul', jp: 'Asia/Tokyo', kr: 'Asia/Seoul', sg: 'Asia/Singapore', ae: 'Asia/Dubai', sa: 'Asia/Riyadh', qa: 'Asia/Qatar', il: 'Asia/Jerusalem', in: 'Asia/Kolkata', pk: 'Asia/Karachi', bd: 'Asia/Dhaka', lk: 'Asia/Colombo', np: 'Asia/Kathmandu', th: 'Asia/Bangkok', vn: 'Asia/Ho_Chi_Minh', ph: 'Asia/Manila', my: 'Asia/Kuala_Lumpur', za: 'Africa/Johannesburg', ng: 'Africa/Lagos', ke: 'Africa/Nairobi', eg: 'Africa/Cairo', gh: 'Africa/Accra', nz: 'Pacific/Auckland', ar: 'America/Argentina/Buenos_Aires', cl: 'America/Santiago', pe: 'America/Lima' };
/** The recipient's time zone from the country ending of the address's domain, or '' when it is not known. */
export const zoneOfAddress = (a) => TLD_ZONE[domainOf(a).split('.').pop()] || '';

// ---- "why this lead": signals the owner picks, read by code from pages already fetched, each with its quote
export const SIGNALS = [
  { id: 'hiring', label: 'Hiring', re: /\b(?:we(?:'re| are) hiring|now hiring|join our team|open positions|current openings|vacancies)\b/i },
  { id: 'growing', label: 'New branch or plant', re: /\b(?:new (?:branch|office|plant|factory|facility|showroom|store|outlet|warehouse)|(?:opened|opening|inaugurated) (?:a |our |its |the )?new)\b/i },
  { id: 'launch', label: 'New product', re: /\blaunch(?:ed|es|ing)? (?:a |our |its |the )?new (?:product|range|line|service|model)\b/i },
  { id: 'quotes', label: 'Asking for quotes', re: /\b(?:request for (?:quotation|proposal)s?|RFQ|RFP|tender (?:notice|invited)|invit(?:e|es|ing) (?:bids|quotations))\b/i },
  { id: 'oldsite', label: 'Old site', re: /(?:©|\(c\)|copyright)\s*(?:\d{4}\s*[-–]\s*)?((?:19|20)\d{2})\b/i },
];
const sentences = (t) => String(t || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/);
/** The picked signals a page shows: [{ id, label, quote, url, at }]. own: the company's own site (any sentence counts);
 *  otherwise only a sentence that names the company. names(sentence): does it name the company. */
export function signalsIn(text, { picked = [], own = false, names = () => true, url = '', at = new Date().toISOString(), year = new Date().getFullYear() } = {}) {
  const out = [];
  for (const s of SIGNALS.filter(x => picked.includes(x.id))) {
    const hit = sentences(text).find(x => { const m = x.match(s.re); return m && (own || names(x)) && (s.id !== 'oldsite' || Number(m[1]) <= year - 3); });
    if (hit) out.push({ id: s.id, label: s.label, quote: flat(hit).slice(0, 200), url, at });
  }
  return out;
}
/** Two lists of signals as one, one per kind, the first quote kept. */
export const mergeSignals = (a = [], b = []) => { const out = [...a]; for (const s of b) if (!out.some(x => x.id === s.id)) out.push(s); return out.slice(0, SIGNALS.length); };
