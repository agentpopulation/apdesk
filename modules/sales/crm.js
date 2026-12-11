// The CRM inside Sales: companies, contacts, deals and customers. Tables m_sales_companies, m_sales_contacts,
// m_sales_deals, m_sales_crm_links (which lead became which company and contact), m_sales_notes (dated notes with where
// they came from) and m_sales_imports (each file import, so it can be taken back as one set). Nothing here sends anything.
//
// Merge rules:
//   company: the same site host (www. dropped), else the same name (case and spaces ignored) when one of the two has no site.
//            A near-same name ("Pvt Ltd" and "Pvt. Ltd.") is never merged by itself: typed, the owner is asked "the same?";
//            from a file, the row says so and is added as its own company unless the owner says it is the same.
//   contact: the same mail address (case ignored), else the same name in the same company when one of the two has no
//            address, else the same phone number after tidying (spaces, dashes, the country code).
// Typed by the owner, a match whose values differ is never merged quietly: both values are shown and he picks.
// From a file or another module, a merge fills empty fields only and keeps every source the row came from; a watched list
// (sync) also updates the fields it filled itself, unless the owner has changed them by hand since.
import { guessColumns, checkMapping, rowValues, okMail, okPhone } from './columns.js';

const now = () => new Date().toISOString();
const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const j = (x, f) => { try { return x ? JSON.parse(x) : f; } catch { return f; } };
const flat = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const clip = (v, n) => flat(v).slice(0, n);
const bad = (msg, extra = {}) => Object.assign(new Error(msg), { status: 400, ...extra });
const fieldBad = (msg, field) => bad(msg, { field });

export const TYPED = 'typed by you';
/** A record an agent proposed in chat and the owner approved as shown: his own, like typing it. */
export const CHAT = 'from chat, approved by you';
const OWNERS = new Set([TYPED, CHAT]);
export const LAWFUL = 'You are responsible for contacting people lawfully.';
/** The most rows one import takes. */
export const IMPORT_ROWS = 5000;
export const DEAL_STAGES = [
  { id: 'new', label: 'New' }, { id: 'contacted', label: 'Contacted' }, { id: 'replied', label: 'Replied' },
  { id: 'meeting', label: 'Meeting' }, { id: 'won', label: 'Won' }, { id: 'lost', label: 'Lost' },
];
/** The engagement track: a relation with a company from the first talk to a signed paper and after. */
export const ENGAGEMENT_STAGES = [
  { id: 'first_talk', label: 'First talk' }, { id: 'nda', label: 'NDA' }, { id: 'mou', label: 'MoU' }, { id: 'proposal', label: 'Proposal' },
  { id: 'negotiation', label: 'Negotiation' }, { id: 'signed', label: 'Contract signed' }, { id: 'live', label: 'Live' },
  { id: 'closed_lost', label: 'Closed: lost' }, { id: 'closed_ended', label: 'Closed: ended' },
];
/** The billing line beside an engagement's stage. Built-in ids stay; the owner renames any and adds his own (kv). */
export const BILLING_STAGES = [{ id: 'onboarding', label: 'Onboarding' }, { id: 'invoiced', label: 'Invoiced' }, { id: 'paid', label: 'Paid' }, { id: 'renewal', label: 'Renewal' }];
export const TRACKS = { sales: { stages: DEAL_STAGES, first: 'new', closed: ['won', 'lost'], kv: 'dealStages' }, engagement: { stages: ENGAGEMENT_STAGES, first: 'first_talk', closed: ['closed_lost', 'closed_ended'], kv: 'engagementStages' } };
/** What a company is to the owner. A company may be several at once. Kept in this order. */
export const KINDS = ['buyer', 'seller', 'partner', 'investor', 'competitor', 'other'];
export const KIND_WORDS = { buyer: 'Buyer (customer)', seller: 'Seller (supplier)', partner: 'Partner', investor: 'Investor', competitor: 'Competitor', other: 'Other' };
const KIND_SAY = {
  buyer: ['buyer', 'customer', 'client', 'purchaser'], seller: ['seller', 'supplier', 'vendor', 'provider', 'manufacturer', 'maker'],
  partner: ['partner', 'alliance', 'collaborator', 'joint venture', 'jv'], investor: ['investor', 'backer', 'funder', 'shareholder', 'vc', 'venture capital'],
  competitor: ['competitor', 'rival', 'competition'], other: ['other'],
};
/** A kind from words a model or a file may use ("vendor", "client"), or null: a word that fits no kind, or two, is never kept. */
export function kindOf(word) {
  const w = String(word ?? '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/s$/, '');
  if (!w) return null;
  const hit = KINDS.filter(k => KIND_SAY[k].includes(w));
  return hit.length === 1 ? hit[0] : null;
}
/** The source a contact added from the owner's mail carries ("Auto-add contacts too"). */
export const MAIL_SOURCE = 'from mail';
/** The most companies whose news is followed at once (free search allowances are small). */
export const FOLLOW_MAX = 10;
/** Shared and no-reply mail boxes: never a person, never added as a contact from mail. */
const ROLE_BOX = /^(?:no-?reply|do-?not-?reply|donotreply|mailer-?daemon|postmaster|bounces?|info|support|help|helpdesk|billing|accounts?|accounting|invoices?|payments?|sales|admin|administrator|contact|contactus|hello|office|enquiry|enquiries|inquiry|inquiries|team|marketing|newsletters?|news|notifications?|alerts?|updates?|webmaster|hr|jobs|careers|orders?|service|customerservice|care|feedback|press|media|legal|privacy|security|abuse|reception|general|mail)$/;
/** The longest value kept for each field. Typed longer, it is refused with the reason; nothing is cut quietly. */
export const LIMITS = { name: 200, company: 200, email: 200, role: 120, phone: 40, city: 80, country: 80, site: 300, notes: 4000, title: 200, step: 300, file: 500, quote: 1000 };
const WORDS = { name: 'A name', company: 'A company name', email: 'A mail address', role: 'A role', phone: 'A phone number', city: 'A city', country: 'A country', site: 'A site address', notes: 'Notes', title: 'A deal name', step: 'A next step', file: 'A file path', quote: 'A quote' };

export function siteHost(site) {
  const s = String(site || '').trim(); if (!s || /\s/.test(s)) return '';
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return ''; return u.hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}
const nameKey = (s) => flat(s).toLowerCase();
/** A team member as the screen and a card say it: "Amara (Sales head)", or the name alone. */
const teamWords = (t) => (t ? (t.role ? `${t.name} (${t.role})` : t.name) : '');
const mailKey = (s) => flat(s).toLowerCase();
/**
 * A phone number tidied for comparing. Written with a country code (+ or 00): "+" and every digit. Written without one:
 * the digits without the leading 0 that starts a number inside its country. An extension and a "(0)" after the country
 * code are not compared. '' when it has fewer than five digits.
 */
export function phoneKey(s) {
  const raw = String(s || '').replace(/(?:x|ext\.?)\s*\d+\s*$/i, '').replace(/\(\s*0\s*\)/g, '').trim();
  const lead = raw.replace(/[^\d+]/g, '');
  const coded = lead.startsWith('+') || /^00[1-9]/.test(lead);
  let d = raw.replace(/\D/g, ''); if (coded && !lead.startsWith('+')) d = d.slice(2);
  if (coded) return d.length >= 5 ? '+' + d : '';
  d = d.replace(/^0+/, '');
  return d.length >= 5 ? d : '';
}
/** The keys a stored number may have and be this number: with a country code, the same code and number, or the same
 *  number written with no code (a country code is one to three digits); with none, the same number, with or without a
 *  code. Two numbers with different country codes never match. */
function phoneKeys(pk) {
  if (!pk) return [];
  if (!pk.startsWith('+')) return [pk];
  const d = pk.slice(1); const out = new Set([pk]);
  for (let n = 0; n <= 3; n++) { const rest = d.slice(n).replace(/^0+/, ''); if (rest.length >= 5) out.add(rest); }
  return [...out];
}
/** A SQL condition (and its values) for contacts whose phone is this number by the rule above. */
function phoneWhere(pk) {
  if (!pk.startsWith('+')) return { sql: "(phone_key = ? OR (phone_key LIKE ? AND length(phone_key) BETWEEN ? AND ?))", args: [pk, '+%' + pk, pk.length + 1, pk.length + 5] };
  const keys = phoneKeys(pk); return { sql: `phone_key IN (${keys.map(() => '?').join(', ')})`, args: keys };
}
/** Is a the same phone number as b, by the rule above? */
export function samePhone(a, b) {
  const x = phoneKey(a), y = phoneKey(b); if (!x || !y) return false; if (x === y) return true;
  const [c, u] = x.startsWith('+') ? [x, y] : [y, x];
  if (!c.startsWith('+') || u.startsWith('+')) return false;
  return phoneKeys(c).includes(u);
}
/** True when only one of two numbers that match has a country code: then the code was not compared. */
export const codeNotCompared = (a, b) => phoneKey(a).startsWith('+') !== phoneKey(b).startsWith('+');
const SUFFIX = /\b(pvt|private|ltd|limited|llp|llc|inc|incorporated|co|company|corp|corporation|plc|gmbh|the|and)\b/g;
/** A company name for "near the same": lower case, & as and, no dots or commas, no Pvt / Ltd / Inc and the like. */
export function coKey(s) {
  const k = nameKey(s).replace(/&/g, ' and ').replace(/[.,'’"()\-/]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
  return k || nameKey(s);
}
/** A real calendar day as year-month-day (2026-02-30 is refused, not rolled over to March). */
export const okDay = (v) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false; const d = new Date(v + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === v; };
/** YYYY-MM-DD of the given moment in the owner's zone. */
export function todayIn(timeZone, at = new Date()) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at); } catch { return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(at); }
}
/** YYYY-MM for "this month", "next month", "last month", a YYYY-MM or a YYYY-MM-DD, in the owner's zone; '' when it is none of these. */
export function monthOf(v, timeZone, at = new Date()) {
  const s = String(v || '').trim().toLowerCase(); const t = todayIn(timeZone, at); let [y, m] = [Number(t.slice(0, 4)), Number(t.slice(5, 7))];
  const step = s === 'next month' || s === 'next' ? 1 : s === 'last month' || s === 'last' ? -1 : s === 'this month' || s === 'this' ? 0 : null;
  if (step != null) { m += step; if (m > 12) { m = 1; y++; } if (m < 1) { m = 12; y--; } return `${y}-${String(m).padStart(2, '0')}`; }
  const x = s.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/); return x && Number(x[2]) >= 1 && Number(x[2]) <= 12 ? `${x[1]}-${x[2]}` : '';
}

// ---- CSV (RFC 4180: quotes, doubled quotes, commas and new lines inside quotes)
export function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false; const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); f = ''; rows.push(row); row = []; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}
/** A cell a spreadsheet would run as a formula gets a leading quote. */
const cell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCsv = (rows) => rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
/** A file that is not CSV text, in one plain line, or '' when it reads as CSV. */
export function notCsv(text, fileName = '') {
  const s = String(text || ''); const ext = (String(fileName).match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  if (/^(xlsx|xlsm|xls|ods|numbers)$/.test(ext) || s.startsWith('PK\u0003\u0004') || s.startsWith('�PNG')) return 'That file is a spreadsheet, not CSV text. An .xlsx workbook can be picked as it is; for any other kind, save it as CSV in your spreadsheet program (File, Save as, CSV) and import that file.';
  if (ext && !/^(csv|txt|tsv)$/.test(ext)) return `A .${ext} file cannot be imported. Save the list as CSV and import that file.`;
  if (/\u0000/.test(s.slice(0, 4000))) return 'That file is not plain text. Save it as CSV in your spreadsheet program and import that file.';
  return '';
}
const fileLabel = (f) => clip(String(f || '').split(/[\\/]/).pop(), 120) || 'a file you gave';

function addSource(list, from, at, fresh = false) {
  const out = list.map(s => (fresh && s.from === from ? { ...s, from, at, goneAt: undefined } : s));   // fresh: a later read of the same source moves its date forward
  if (!out.some(s => s.from === from)) out.push({ from, at }); return out.slice(-20);
}
// A source other than the owner also keeps what it gave and which empty fields it filled, so taking the source off
// takes back what it filled (or puts back what another source gave), and a later read can update what it filled.
function markSource(list, from, at, fresh, gave, filled) {
  const out = addSource(list, from, at, fresh);
  if (from === TYPED) return out;
  return out.map(s => {
    if (s.from !== from) return s;
    const g = { ...(s.gave || {}) }; for (const [k, v] of Object.entries(gave)) if (v) g[k] = v;
    const f = [...new Set([...(s.filled || []), ...filled])];
    return { ...s, ...(Object.keys(g).length ? { gave: g } : {}), ...(f.length ? { filled: f } : {}) };
  });
}
/** The owner typed these fields: no source filled them any more. */
const ownFields = (list, fields) => list.map(s => (s.filled ? { ...s, filled: s.filled.filter(f => !fields.includes(f)) } : s));
const plainSources = (list) => list.map(({ from, at, goneAt }) => ({ from, at, ...(goneAt ? { goneAt } : {}) }));
const ROLLBACK = Symbol('preview');

const CONTACT_COLS = { name: 'name', email: 'email', role: 'role', phone: 'phone', city: 'city', companyId: 'company_id', notes: 'notes' };
const CONTACT_WORDS = { name: 'Name', email: 'Mail address', role: 'Role', phone: 'Phone', city: 'City', companyId: 'Company', notes: 'Notes' };
const COMPANY_WORDS = { name: 'Name', site: 'Site', phone: 'Phone', city: 'City', notes: 'Notes' };

export class CrmStore {
  constructor(db, { currency = () => '', timeZone = () => '', locale = () => '', kv = null, emit = () => {}, halted = () => false, clock = () => new Date() } = {}) {
    this.db = db; this.currency = currency; this.timeZone = timeZone; this.locale = locale; this.kv = kv; this.quiet = false; this.halted = halted; this.clock = clock;
    this.emit = (d) => { if (!this.quiet) emit(d); };
    db.migrate(4, `
      CREATE TABLE IF NOT EXISTS m_sales_companies (id TEXT PRIMARY KEY, name TEXT NOT NULL, site TEXT, host TEXT, customer INTEGER NOT NULL DEFAULT 0,
        notes TEXT, sources TEXT, unchecked TEXT, created TEXT, updated TEXT);
      CREATE TABLE IF NOT EXISTS m_sales_contacts (id TEXT PRIMARY KEY, name TEXT, email TEXT, role TEXT, phone TEXT, company_id TEXT,
        notes TEXT, sources TEXT, unchecked TEXT, created TEXT, updated TEXT);
      CREATE TABLE IF NOT EXISTS m_sales_deals (id TEXT PRIMARY KEY, title TEXT NOT NULL, company_id TEXT, contact_id TEXT, stage TEXT NOT NULL DEFAULT 'new',
        value_minor INTEGER, currency TEXT, next_step TEXT, next_date TEXT, notes TEXT, created TEXT, updated TEXT);
      CREATE TABLE IF NOT EXISTS m_sales_crm_links (lead_id TEXT PRIMARY KEY, company_id TEXT, contact_id TEXT, at TEXT);
      CREATE INDEX IF NOT EXISTS m_sales_companies_host ON m_sales_companies (host);
      CREATE INDEX IF NOT EXISTS m_sales_contacts_company ON m_sales_contacts (company_id);
    `);
    // 5: close dates, city and phone, the owner's last edit, look-up keys (so a 2,000-row import does not read every row
    // for every row), dated notes, and imports that can be taken back as one set
    db.migrate(5, (d) => {
      d.exec(`
        ALTER TABLE m_sales_deals ADD COLUMN close_date TEXT;
        ALTER TABLE m_sales_companies ADD COLUMN city TEXT;
        ALTER TABLE m_sales_companies ADD COLUMN phone TEXT;
        ALTER TABLE m_sales_companies ADD COLUMN edited TEXT;
        ALTER TABLE m_sales_companies ADD COLUMN name_key TEXT;
        ALTER TABLE m_sales_companies ADD COLUMN co_key TEXT;
        ALTER TABLE m_sales_contacts ADD COLUMN city TEXT;
        ALTER TABLE m_sales_contacts ADD COLUMN edited TEXT;
        ALTER TABLE m_sales_contacts ADD COLUMN name_key TEXT;
        ALTER TABLE m_sales_contacts ADD COLUMN mail_key TEXT;
        ALTER TABLE m_sales_contacts ADD COLUMN phone_key TEXT;
        CREATE TABLE IF NOT EXISTS m_sales_notes (id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref_id TEXT NOT NULL, text TEXT NOT NULL, source TEXT, at TEXT);
        CREATE TABLE IF NOT EXISTS m_sales_imports (id TEXT PRIMARY KEY, file TEXT, at TEXT, counts TEXT, made TEXT, filled TEXT);
        CREATE INDEX IF NOT EXISTS m_sales_companies_name_key ON m_sales_companies (name_key);
        CREATE INDEX IF NOT EXISTS m_sales_companies_co_key ON m_sales_companies (co_key);
        CREATE INDEX IF NOT EXISTS m_sales_contacts_mail_key ON m_sales_contacts (mail_key);
        CREATE INDEX IF NOT EXISTS m_sales_contacts_phone_key ON m_sales_contacts (phone_key);
        CREATE INDEX IF NOT EXISTS m_sales_contacts_name_key ON m_sales_contacts (name_key);
        CREATE INDEX IF NOT EXISTS m_sales_notes_ref ON m_sales_notes (kind, ref_id);
      `);
      for (const r of d.all('SELECT id, name FROM m_sales_companies')) d.run('UPDATE m_sales_companies SET name_key = ?, co_key = ? WHERE id = ?', nameKey(r.name), coKey(r.name), r.id);
      for (const r of d.all('SELECT id, name, email, phone FROM m_sales_contacts')) d.run('UPDATE m_sales_contacts SET name_key = ?, mail_key = ?, phone_key = ? WHERE id = ?', nameKey(r.name) || null, mailKey(r.email) || null, phoneKey(r.phone) || null, r.id);
    });
    // 6: phone numbers compared with their country code (two codes never match); the stored look-up key is made again
    db.migrate(6, (d) => { for (const r of d.all('SELECT id, phone FROM m_sales_contacts WHERE phone IS NOT NULL')) d.run('UPDATE m_sales_contacts SET phone_key = ? WHERE id = ?', phoneKey(r.phone) || null, r.id); });
    // 7: companies for a CEO. Kinds (several per company; an old customer becomes a buyer and the customer column stays
    // true to "has buyer"); the owner's own team list, the owner first as "You"; our person, country, follow and brief on
    // companies; our person and a track on deals; an add-only history of stage changes; suggestions waiting for the
    // owner; news rows; mail shown on a company page.
    db.migrate(7, (d) => {
      d.exec(`
        CREATE TABLE IF NOT EXISTS m_sales_company_kinds (company_id TEXT NOT NULL, kind TEXT NOT NULL, at TEXT, PRIMARY KEY (company_id, kind));
        ALTER TABLE m_sales_companies ADD COLUMN owner_id TEXT;
        ALTER TABLE m_sales_companies ADD COLUMN country TEXT;
        ALTER TABLE m_sales_companies ADD COLUMN follow INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE m_sales_companies ADD COLUMN brief_id TEXT;
        CREATE TABLE IF NOT EXISTS m_sales_team (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT, email TEXT, phone TEXT, you INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created TEXT);
        ALTER TABLE m_sales_deals ADD COLUMN owner_id TEXT;
        ALTER TABLE m_sales_deals ADD COLUMN track TEXT NOT NULL DEFAULT 'sales';
        CREATE TABLE IF NOT EXISTS m_sales_steps (id TEXT PRIMARY KEY, deal_id TEXT NOT NULL, from_stage TEXT, to_stage TEXT NOT NULL, at TEXT NOT NULL,
          by_team_id TEXT, by_words TEXT, approval_id TEXT, file_path TEXT, next_step TEXT, next_date TEXT, note TEXT, created TEXT);
        CREATE TABLE IF NOT EXISTS m_sales_suggestions (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, data TEXT, url TEXT,
          read_at TEXT, quote TEXT, status TEXT NOT NULL DEFAULT 'waiting', created TEXT, decided TEXT);
        CREATE TABLE IF NOT EXISTS m_sales_news (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, host TEXT, published TEXT,
          read_at TEXT, quote TEXT, seen INTEGER NOT NULL DEFAULT 0, created TEXT);
        CREATE TABLE IF NOT EXISTS m_sales_mail_links (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, message_id TEXT NOT NULL, from_address TEXT, subject TEXT,
          date TEXT, kind TEXT NOT NULL, created TEXT);
        CREATE INDEX IF NOT EXISTS m_sales_company_kinds_kind ON m_sales_company_kinds (kind);
        CREATE INDEX IF NOT EXISTS m_sales_steps_deal ON m_sales_steps (deal_id, at);
        CREATE UNIQUE INDEX IF NOT EXISTS m_sales_suggestions_key ON m_sales_suggestions (company_id, kind, key);
        CREATE UNIQUE INDEX IF NOT EXISTS m_sales_news_url ON m_sales_news (company_id, url);
        CREATE UNIQUE INDEX IF NOT EXISTS m_sales_mail_links_msg ON m_sales_mail_links (company_id, message_id, kind);
      `);
      const t = now();
      d.run("INSERT OR IGNORE INTO m_sales_company_kinds (company_id, kind, at) SELECT id, 'buyer', ? FROM m_sales_companies WHERE customer = 1", t);
      d.run('INSERT INTO m_sales_team (id, name, you, active, created) VALUES (?, ?, 1, 1, ?)', rid('tm_'), 'You', t);
    });
    // 9: named engagements. Several people per deal (with a role word), and mail placed on one engagement of its company.
    // The old single contact of each deal becomes its first person; the contact_id column stays as the main contact.
    db.migrate(9, (d) => {
      d.exec(`
        CREATE TABLE IF NOT EXISTS m_sales_deal_people (deal_id TEXT NOT NULL, contact_id TEXT NOT NULL, role TEXT, at TEXT, PRIMARY KEY (deal_id, contact_id));
        CREATE INDEX IF NOT EXISTS m_sales_deal_people_contact ON m_sales_deal_people (contact_id);
        ALTER TABLE m_sales_mail_links ADD COLUMN deal_id TEXT;
      `);
      d.run('INSERT OR IGNORE INTO m_sales_deal_people (deal_id, contact_id, role, at) SELECT id, contact_id, NULL, COALESCE(created, ?) FROM m_sales_deals WHERE contact_id IS NOT NULL', now());
      // mail linked before: placed on its company's engagement when that company has exactly one open (else it waits for the owner)
      const open = "FROM m_sales_deals x WHERE x.company_id = m_sales_mail_links.company_id AND x.track = 'engagement' AND x.stage NOT IN ('closed_lost', 'closed_ended')";
      d.run(`UPDATE m_sales_mail_links SET deal_id = (SELECT x.id ${open}) WHERE (SELECT COUNT(*) ${open}) = 1`);
    });
    // 10: billing stages beside the engagement stage: the stage, the amount in minor units with its currency, the due day;
    // a history row says whether it moved the stage or the billing line
    db.migrate(10, `
      ALTER TABLE m_sales_deals ADD COLUMN billing_stage TEXT;
      ALTER TABLE m_sales_deals ADD COLUMN billing_value_minor INTEGER;
      ALTER TABLE m_sales_deals ADD COLUMN billing_currency TEXT;
      ALTER TABLE m_sales_deals ADD COLUMN billing_due TEXT;
      ALTER TABLE m_sales_steps ADD COLUMN kind TEXT NOT NULL DEFAULT 'stage';
    `);
    // 11: key terms read from a deal's paper (paper-terms.js), each with the quote the desk found in that file and its place;
    // state waiting until the owner keeps or drops it. (12 is not used by Sales; 13 is in store.js.)
    db.migrate(11, `
      CREATE TABLE IF NOT EXISTS m_sales_paper_terms (id TEXT PRIMARY KEY, deal_id TEXT NOT NULL, file_path TEXT NOT NULL, term TEXT NOT NULL, value TEXT,
        quote TEXT NOT NULL, place TEXT, state TEXT NOT NULL DEFAULT 'waiting', created TEXT, decided TEXT);
      CREATE INDEX IF NOT EXISTS m_sales_paper_terms_deal ON m_sales_paper_terms (deal_id, file_path);
    `);
  }
  /** Keep the buyer kind and the customer column the same for every company (one is written, the other follows). */
  syncBuyers(id = null) {
    const one = id ? ' AND id = ?' : ''; const a = id ? [id] : [];
    this.db.run(`INSERT OR IGNORE INTO m_sales_company_kinds (company_id, kind, at) SELECT id, 'buyer', ? FROM m_sales_companies WHERE customer = 1${one}`, now(), ...a);
    this.db.run(`DELETE FROM m_sales_company_kinds WHERE kind = 'buyer' AND company_id IN (SELECT id FROM m_sales_companies WHERE customer = 0${one})`, ...a);
  }
  /** A typed value, checked: longer than the field holds is refused with the reason, never cut. */
  take(v, field, strict) {
    const s = field === 'notes' ? String(v ?? '').trim() : flat(v); const n = LIMITS[field];
    if (s.length > n) { if (strict) throw fieldBad(`${WORDS[field]} can be at most ${n} characters. This one has ${s.length}.`, field); return s.slice(0, n); }
    return s;
  }
  // ---- stages: fixed ids, names the owner may change
  /** The stages of a track ('sales', the default, or 'engagement'), with the names the owner gave them. */
  stages(track = 'sales') { const tr = TRACKS[track] || TRACKS.sales; const names = this.kv?.get(tr.kv, {}) || {}; return tr.stages.map(s => ({ id: s.id, label: clip(names[s.id], 40) || s.label })); }
  renameStages(labels = {}, track = 'sales') {
    const tr = TRACKS[track] || TRACKS.sales; const cur = this.kv?.get(tr.kv, {}) || {};
    for (const s of tr.stages) if (s.id in labels) { const v = clip(labels[s.id], 40); if (v) cur[s.id] = v; }
    this.kv?.set(tr.kv, cur); this.emit({ change: 'crm' });
    return this.stages(track);
  }
  /** Only fields no one gave are "not checked": a row the owner typed alone has nothing to check, its empty fields are "not set". */
  static fromOthers(sources) { return sources.some(s => !OWNERS.has(s.from)); }

  // ---- companies
  /** kinds: the company's kinds when the caller already read them (a list read), else they are read here. The buyer kind
   *  is read from the customer column, so the two never disagree on screen. */
  companyOut(r, kinds = null, team = null) {
    if (!r) return null;
    const unchecked = j(r.unchecked, []); const sources = j(r.sources, []); const others = CrmStore.fromOthers(sources);
    const ks = new Set((kinds || this.db.all('SELECT kind FROM m_sales_company_kinds WHERE company_id = ?', r.id).map(k => k.kind)).filter(k => k !== 'buyer'));
    if (r.customer) ks.add('buyer');
    const owner = r.owner_id ? (team ? team.get(r.owner_id) : this.teamRow(r.owner_id)) : null;
    return { id: r.id, name: r.name, site: r.site || '', host: r.host || '', phone: r.phone || '', city: r.city || '', country: r.country || '', customer: !!r.customer,
      kinds: KINDS.filter(k => ks.has(k)), ownerId: owner ? owner.id : null, ourPerson: owner ? teamWords(owner) : '', follow: !!r.follow, briefId: r.brief_id || null,
      notes: r.notes || '', sources: plainSources(sources),
      notChecked: others ? [...(r.site ? [] : ['Site']), ...unchecked] : unchecked, created: r.created, updated: r.updated, edited: r.edited || null };
  }
  companies() {
    const kinds = new Map(); for (const k of this.db.all('SELECT company_id, kind FROM m_sales_company_kinds')) { if (!kinds.has(k.company_id)) kinds.set(k.company_id, []); kinds.get(k.company_id).push(k.kind); }
    const team = new Map(this.db.all('SELECT * FROM m_sales_team').map(t => [t.id, t]));
    return this.db.all('SELECT * FROM m_sales_companies ORDER BY name COLLATE NOCASE').map(r => this.companyOut(r, kinds.get(r.id) || [], team));
  }
  /** Companies that hold this kind. */
  companiesOfKind(kind) {
    if (!KINDS.includes(kind)) throw bad(`${kind} is not a kind. The kinds are: ${KINDS.map(k => KIND_WORDS[k]).join(', ')}.`);
    const ids = new Set(kind === 'buyer' ? this.db.all('SELECT id FROM m_sales_companies WHERE customer = 1').map(r => r.id) : this.db.all('SELECT company_id FROM m_sales_company_kinds WHERE kind = ?', kind).map(r => r.company_id));
    return this.companies().filter(c => ids.has(c.id));
  }
  /** Set a company's kinds to exactly this list of kind ids (map words with kindOf first). Buyer sets the customer mark. */
  setKinds(id, kinds = []) {
    const row = this.db.get('SELECT id FROM m_sales_companies WHERE id = ?', id); if (!row) throw bad('That company is not in the CRM.', { status: 404 });
    const list = [...new Set((Array.isArray(kinds) ? kinds : [kinds]).map(k => String(k ?? '').trim().toLowerCase()))];
    const wrong = list.find(k => !KINDS.includes(k));
    if (wrong != null) throw fieldBad(`${wrong || 'An empty word'} is not a kind. The kinds are: ${KINDS.map(k => KIND_WORDS[k]).join(', ')}.`, 'kinds');
    const t = now();
    this.db.transaction(() => {
      this.db.run('DELETE FROM m_sales_company_kinds WHERE company_id = ?', id);
      for (const k of list) this.db.run('INSERT INTO m_sales_company_kinds (company_id, kind, at) VALUES (?, ?, ?)', id, k, t);
      this.db.run('UPDATE m_sales_companies SET customer = ?, updated = ?, edited = ? WHERE id = ?', list.includes('buyer') ? 1 : 0, t, t, id);
    });
    this.emit({ change: 'crm' });
    return this.getCompany(id);
  }
  /** Follow a company's news (it needs a site, so a namesake is not mixed in; at most FOLLOW_MAX at once), or stop. */
  setFollow(id, on) {
    const row = this.db.get('SELECT * FROM m_sales_companies WHERE id = ?', id); if (!row) throw bad('That company is not in the CRM.', { status: 404 });
    if (on && !row.follow) {
      if (!row.host) throw fieldBad(`Add its site first, so news about a company with the same name as ${row.name} is not mixed in.`, 'site');
      const n = this.db.get('SELECT COUNT(*) AS n FROM m_sales_companies WHERE follow = 1').n;
      if (n >= FOLLOW_MAX) throw bad(`News is followed for at most ${FOLLOW_MAX} companies at once, to keep free search allowances. Stop following one first.`);
    }
    this.db.run('UPDATE m_sales_companies SET follow = ?, updated = ? WHERE id = ?', on ? 1 : 0, now(), id);
    this.emit({ change: 'crm' });
    return this.getCompany(id);
  }
  followed() { return this.companies().filter(c => c.follow); }
  /** Which research report is this company's brief (the report's own id in Research), or null to clear it. */
  setBrief(id, briefId) {
    if (!this.db.get('SELECT id FROM m_sales_companies WHERE id = ?', id)) throw bad('That company is not in the CRM.', { status: 404 });
    this.db.run('UPDATE m_sales_companies SET brief_id = ?, updated = ? WHERE id = ?', clip(briefId, 100) || null, now(), id);
    this.emit({ change: 'crm' });
    return this.getCompany(id);
  }

  // ---- the owner's own team ("our person"): names only, typed by the owner; the owner is the first row, "You".
  // Only the owner's routes call addTeamMember and removeTeamMember: no agent tool adds or removes a row.
  teamRow(id) { return id ? this.db.get('SELECT * FROM m_sales_team WHERE id = ?', id) || null : null; }
  teamOut(r) { return r ? { id: r.id, name: r.name, role: r.role || '', email: r.email || '', phone: r.phone || '', you: !!r.you, words: teamWords(r), created: r.created } : null; }
  team() { return this.db.all('SELECT * FROM m_sales_team WHERE active = 1 ORDER BY you DESC, name COLLATE NOCASE').map(r => this.teamOut(r)); }
  you() { return this.teamOut(this.db.get('SELECT * FROM m_sales_team WHERE you = 1 LIMIT 1')); }
  /** The team member these words name (a name, any case; "you", "me", "myself" or "I" for the owner; or the id), or null. */
  teamBy(words) {
    const v = nameKey(words); if (!v) return null;
    if (['you', 'me', 'myself', 'i', 'owner', 'the owner'].includes(v)) return this.you();
    return this.teamOut(this.db.get('SELECT * FROM m_sales_team WHERE active = 1 AND (id = ? OR lower(name) = ?) LIMIT 1', flat(words), v));
  }
  addTeamMember(p = {}) {
    const name = this.take(p.name, 'name', true); if (!name) throw fieldBad('A team member needs a name.', 'name');
    if (this.db.get('SELECT 1 AS x FROM m_sales_team WHERE active = 1 AND lower(name) = ?', nameKey(name)) || ['you', 'me'].includes(nameKey(name))) throw fieldBad(`${name} is already on your team list.`, 'name');
    const email = this.take(p.email, 'email', true); if (email && !okMail(email)) throw fieldBad('That mail address does not look right.', 'email');
    const phone = this.take(p.phone, 'phone', true); if (phone && !okPhone(phone)) throw fieldBad('That phone number does not look right. Use digits, spaces, +, - and brackets.', 'phone');
    const id = rid('tm_');
    this.db.run('INSERT INTO m_sales_team (id, name, role, email, phone, you, active, created) VALUES (?, ?, ?, ?, ?, 0, 1, ?)', id, name, this.take(p.role, 'role', true) || null, email || null, phone || null, now());
    this.emit({ change: 'crm' });
    return this.teamOut(this.teamRow(id));
  }
  /** Take a name off the team list: companies and deals it had read "our person: not set"; step history keeps the name. */
  removeTeamMember(id) {
    const r = this.teamRow(id); if (!r) throw bad('That name is not on your team list.', { status: 404 });
    if (r.you) throw bad('You stay on the list: every company needs someone on your side.');
    this.db.transaction(() => {
      this.db.run('UPDATE m_sales_companies SET owner_id = NULL WHERE owner_id = ?', id);
      this.db.run('UPDATE m_sales_deals SET owner_id = NULL WHERE owner_id = ?', id);
      this.db.run('DELETE FROM m_sales_team WHERE id = ?', id);
    });
    this.emit({ change: 'crm' });
    return { removed: true, name: r.name };
  }
  /** A team id that is on the list, or a refusal; '' and null clear it. */
  ownerOk(id) {
    if (id == null || id === '') return null;
    const r = this.teamRow(String(id)); if (!r || !r.active) throw fieldBad('That person is not on your team list. Add the name on the Team box in Sales first.', 'ownerId');
    return r.id;
  }
  getCompany(id) { return this.companyOut(this.db.get('SELECT * FROM m_sales_companies WHERE id = ?', id)); }
  /** The company the merge rule matches, or null; with near, a near-same name too ({ row, kind: 'site' | 'name' | 'near' }). */
  matchCompany({ name, host }, { near = false, not = null } = {}) {
    const ex = (sql, ...a) => this.db.get(`SELECT * FROM m_sales_companies WHERE ${sql}${not ? ' AND id != ?' : ''} LIMIT 1`, ...a, ...(not ? [not] : []));
    if (host) { const r = ex('host = ?', host); if (r) return { row: r, kind: 'site' }; }
    const n = ex(host ? 'name_key = ? AND host IS NULL' : 'name_key = ?', nameKey(name)); if (n) return { row: n, kind: 'name' };
    if (near) { const k = coKey(name); const r = k && ex(host ? 'co_key = ? AND host IS NULL' : 'co_key = ?', k); if (r) return { row: r, kind: 'near' }; }
    return null;
  }
  checkCompany(x, strict) {
    const name = this.take(x?.name, 'company', strict); if (!name) throw fieldBad('A company needs a name.', 'name');
    const site = this.take(x.site, 'site', strict); const host = siteHost(site);
    if (site && !host && strict) throw fieldBad('That site address does not look right. Write it like company.com.', 'site');
    const phone = this.take(x.phone, 'phone', strict); if (phone && strict && !okPhone(phone)) throw fieldBad('That phone number does not look right. Use digits, spaces, +, - and brackets.', 'phone');
    return { name, site: host ? site : '', host, phone, city: this.take(x.city, 'city', strict), notes: this.take(x.notes, 'notes', strict), customer: !!x.customer };
  }
  /**
   * Add or merge one company. from: where it came from; at: when. Typed by the owner (from TYPED), a match whose values differ,
   * or a near-same name, is refused with status 409 and both records ({ same, why, differs, canSeparate }) until he says
   * merge (x.merge = that id, x.pick = { field: 'mine' | 'theirs' }) or separate (x.separate). into: a file row the owner
   * said is the same as this company. Returns the company with merged, isNew, filled (fields this add filled in),
   * synced and left (sync: fields the list changed that were updated, or left because the owner changed them).
   */
  upsertCompany(x, { from = TYPED, at = now(), fresh = false, sync = false, into = null, track = null } = {}) {
    const strict = from === TYPED; const v = this.checkCompany(x || {}, strict);
    const unchecked = (Array.isArray(x.unchecked) ? x.unchecked : []).map(u => clip(u, 60)).filter(Boolean);
    let hit = into ? { row: this.db.get('SELECT * FROM m_sales_companies WHERE id = ?', into), kind: 'chosen' } : null;
    if (hit && !hit.row) hit = null;
    if (strict && x.merge) { const r = this.db.get('SELECT * FROM m_sales_companies WHERE id = ?', String(x.merge)); if (!r) throw bad('That company is gone. Look again.', { status: 404 }); return this.mergeTyped('co', r, v, x.pick || {}); }
    if (!hit && !x.separate) hit = this.matchCompany({ name: v.name, host: v.host }, { near: strict });
    if (x.separate && v.host) { const o = this.db.get('SELECT name FROM m_sales_companies WHERE host = ?', v.host); if (o) throw fieldBad(`${o.name} already has that site. Two companies cannot share one site.`, 'site'); }
    const t = now();
    if (hit && strict) {
      const differs = this.differs('co', hit.row, v);
      if (hit.kind === 'near' || differs.length) {
        const why = hit.kind === 'site' ? 'the same site' : hit.kind === 'near' ? 'a name that is almost the same' : 'the same name';
        throw Object.assign(new Error(`${hit.row.name} has ${why}. Is it the same company?`), { status: 409, code: 'same', same: this.companyOut(hit.row), why, differs, canSeparate: hit.kind !== 'site' });
      }
    }
    if (hit) {
      const row = hit.row;
      const gave = { site: v.site, phone: v.phone, city: v.city, notes: v.notes };
      const filled = Object.keys(gave).filter(k => gave[k] && !row[k]);
      const list = j(row.sources, []); const mine = list.find(s => s.from === from);
      const set = {}; const updated = []; const left = [];
      for (const k of filled) set[k] = gave[k];
      if (sync) for (const k of Object.keys(gave)) {
        if (!gave[k] || !row[k] || gave[k] === row[k]) continue;
        if (mine && (mine.filled || []).includes(k) && mine.gave?.[k] === row[k]) { set[k] = gave[k]; updated.push(k); } else left.push(k);
      }
      if ('site' in set) set.host = siteHost(set.site) || null;
      if (v.customer && !row.customer) { set.customer = 1; filled.push('customer'); }
      const sources = markSource(list, from, at, fresh, gave, filled.filter(k => k !== 'customer'));
      const un = [...new Set([...j(row.unchecked, []), ...unchecked])];
      const cols = Object.keys(set);
      this.db.run(`UPDATE m_sales_companies SET ${cols.map(c => c + ' = ?, ').join('')}sources = ?, unchecked = ?, updated = ?${strict ? ', edited = ?' : ''} WHERE id = ?`,
        ...cols.map(c => set[c]), JSON.stringify(strict ? ownFields(sources, cols) : sources), JSON.stringify(un), t, ...(strict ? [t] : []), row.id);
      if (track && filled.length) track.filled.push({ t: 'co', id: row.id, fields: filled });
      this.syncBuyers(row.id);
      this.emit({ change: 'crm' });
      return { ...this.getCompany(row.id), merged: true, isNew: false, filled, synced: updated, left };
    }
    const id = rid('co_');
    const gave = { site: v.site, phone: v.phone, city: v.city, notes: v.notes };
    this.db.run('INSERT INTO m_sales_companies (id, name, site, host, phone, city, customer, notes, sources, unchecked, created, updated, edited, name_key, co_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, v.name, v.site || null, v.host || null, v.phone || null, v.city || null, v.customer ? 1 : 0, v.notes || null,
      JSON.stringify(markSource([], from, at, false, gave, Object.keys(gave).filter(k => gave[k]))), JSON.stringify(unchecked), t, t, strict ? t : null, nameKey(v.name), coKey(v.name));
    if (track) track.made.push({ t: 'co', id });
    this.syncBuyers(id);
    this.emit({ change: 'crm' });
    return { ...this.getCompany(id), merged: false, isNew: true, filled: [], synced: [], left: [] };
  }
  /** Fields where the record and the typed values both have something and they differ: the owner picks one. */
  differs(kind, row, v) {
    const out = [];
    const same = (f, a, b) => (f === 'email' ? mailKey(a) === mailKey(b) : f === 'phone' ? (samePhone(a, b) || flat(a) === flat(b)) : f === 'site' ? siteHost(a) === siteHost(b) : nameKey(a) === nameKey(b));
    if (kind === 'co') {
      for (const f of ['name', 'site', 'phone', 'city']) { const a = v[f], b = row[f]; if (a && b && !same(f, a, b)) out.push({ field: f, label: COMPANY_WORDS[f], mine: a, theirs: b }); }
    } else {
      for (const f of ['name', 'email', 'role', 'phone', 'city', 'companyId']) {
        const a = v[f]; const b = row[CONTACT_COLS[f]];
        if (!a || !b || (f === 'companyId' ? a === b : same(f, a, b))) continue;
        out.push(f === 'companyId' ? { field: f, label: 'Company', mine: this.getCompany(a)?.name || '', theirs: this.getCompany(b)?.name || '', mineId: a, theirsId: b } : { field: f, label: CONTACT_WORDS[f], mine: a, theirs: b });
      }
    }
    return out;
  }
  /** The owner said "the same": every field takes his pick where both had a value; empty fields are filled; notes are joined. */
  mergeTyped(kind, row, v, pick) {
    const table = kind === 'co' ? 'm_sales_companies' : 'm_sales_contacts';
    const cols = kind === 'co' ? { name: 'name', site: 'site', phone: 'phone', city: 'city' } : { name: 'name', email: 'email', role: 'role', phone: 'phone', city: 'city', companyId: 'company_id' };
    const set = {};
    for (const [f, col] of Object.entries(cols)) {
      const a = v[f]; const b = row[col];
      if (a && (!b || pick[f] === 'mine')) set[col] = a;
    }
    if (v.notes && v.notes !== row.notes) set.notes = row.notes ? `${row.notes}\n${v.notes}` : v.notes;   // both kept
    if (kind === 'co') {
      if (v.customer && !row.customer) set.customer = 1;
      if ('site' in set) { set.host = siteHost(set.site) || null; const o = set.host && this.db.get('SELECT name FROM m_sales_companies WHERE host = ? AND id != ?', set.host, row.id); if (o) throw fieldBad(`${o.name} already has that site. Remove one of the two, or add the details to ${o.name}.`, 'site'); }
      if ('name' in set) { set.name_key = nameKey(set.name); set.co_key = coKey(set.name); }
    } else {
      if ('email' in set) { set.mail_key = mailKey(set.email); const o = this.db.get('SELECT name, email FROM m_sales_contacts WHERE mail_key = ? AND id != ?', set.mail_key, row.id); if (o) throw fieldBad(`${o.name || o.email} already has that mail address. Two contacts cannot share one.`, 'email'); }
      if ('phone' in set) set.phone_key = phoneKey(set.phone) || null;
      if ('name' in set) set.name_key = nameKey(set.name);
      if ('company_id' in set && !this.getCompany(set.company_id)) delete set.company_id;
    }
    const t = now(); const list = ownFields(addSource(j(row.sources, []), TYPED, t), Object.keys(set));
    const keys = Object.keys(set);
    this.db.run(`UPDATE ${table} SET ${keys.map(c => c + ' = ?, ').join('')}sources = ?, updated = ?, edited = ? WHERE id = ?`, ...keys.map(c => set[c]), JSON.stringify(list), t, t, row.id);
    if (kind === 'co') this.syncBuyers(row.id);
    this.emit({ change: 'crm' });
    return { ...(kind === 'co' ? this.getCompany(row.id) : this.getContact(row.id)), merged: true, isNew: false, filled: keys, synced: [], left: [] };
  }
  /** Only the fields whose value this save really changes: a field sent as it already is stays as it was, and stays the
   *  list's or the file's if one filled it. */
  changedOnly(row, p, cols) {
    const out = {};
    for (const [k, v] of Object.entries(p || {})) {
      const col = cols[k]; if (!col) { out[k] = v; continue; }
      const was = row[col]; const now = k === 'notes' ? String(v ?? '').trim() : flat(v);
      const same = k === 'customer' ? !!v === !!was : k === 'companyId' ? (v || null) === (was || null) : k === 'email' ? mailKey(now) === mailKey(was) : now === (k === 'notes' ? String(was ?? '').trim() : flat(was));
      if (!same) out[k] = v;
    }
    return out;
  }
  updateCompany(id, p = {}, { by = TYPED } = {}) {
    const row = this.db.get('SELECT * FROM m_sales_companies WHERE id = ?', id); if (!row) return null;
    p = this.changedOnly(row, p, { name: 'name', site: 'site', phone: 'phone', city: 'city', notes: 'notes', customer: 'customer', country: 'country', ownerId: 'owner_id' });
    const sets = []; const vals = []; let typed = false;
    if ('name' in p) { const v = this.take(p.name, 'company', true); if (!v) throw fieldBad('A company needs a name.', 'name'); sets.push('name = ?', 'name_key = ?', 'co_key = ?'); vals.push(v, nameKey(v), coKey(v)); typed = true; }
    if ('site' in p) {
      const v = this.take(p.site, 'site', true); const host = siteHost(v); if (v && !host) throw fieldBad('That site address does not look right. Write it like company.com.', 'site');
      const other = host && this.db.get('SELECT name FROM m_sales_companies WHERE host = ? AND id != ?', host, id);
      if (other) throw fieldBad(`${other.name} already has that site. Remove one of the two, or add the details to ${other.name}.`, 'site');
      sets.push('site = ?', 'host = ?'); vals.push(host ? v : null, host || null); typed = true; }
    if ('phone' in p) { const v = this.take(p.phone, 'phone', true); if (v && !okPhone(v)) throw fieldBad('That phone number does not look right. Use digits, spaces, +, - and brackets.', 'phone'); sets.push('phone = ?'); vals.push(v || null); typed = true; }
    if ('city' in p) { sets.push('city = ?'); vals.push(this.take(p.city, 'city', true) || null); typed = true; }
    if ('notes' in p) { sets.push('notes = ?'); vals.push(this.take(p.notes, 'notes', true) || null); }
    if ('customer' in p) { sets.push('customer = ?'); vals.push(p.customer ? 1 : 0); }
    if ('country' in p) { sets.push('country = ?'); vals.push(this.take(p.country, 'country', true) || null); typed = true; }
    if ('ownerId' in p) { sets.push('owner_id = ?'); vals.push(this.ownerOk(p.ownerId)); }
    if (!sets.length) return this.getCompany(id);
    const owned = ['site', 'notes', 'phone', 'city'].filter(k => k in p);
    if (typed || owned.length) { sets.push('sources = ?'); vals.push(JSON.stringify(ownFields(typed ? addSource(j(row.sources, []), by, now()) : j(row.sources, []), owned))); }
    const t = now(); sets.push('updated = ?', 'edited = ?'); vals.push(t, t);
    this.db.run(`UPDATE m_sales_companies SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    if ('customer' in p) this.syncBuyers(id);
    this.emit({ change: 'crm' });
    return this.getCompany(id);
  }
  removeCompany(id) {
    this.db.run('UPDATE m_sales_contacts SET company_id = NULL WHERE company_id = ?', id);
    this.db.run('UPDATE m_sales_deals SET company_id = NULL WHERE company_id = ?', id);
    this.db.run('DELETE FROM m_sales_crm_links WHERE company_id = ?', id);
    this.db.run("DELETE FROM m_sales_notes WHERE kind = 'company' AND ref_id = ?", id);
    for (const t of ['m_sales_company_kinds', 'm_sales_suggestions', 'm_sales_news', 'm_sales_mail_links']) this.db.run(`DELETE FROM ${t} WHERE company_id = ?`, id);
    this.db.run('DELETE FROM m_sales_companies WHERE id = ?', id); this.emit({ change: 'crm' });
  }
  customers() { return this.db.all('SELECT name, host FROM m_sales_companies WHERE customer = 1 ORDER BY name COLLATE NOCASE').map(r => ({ name: r.name, host: r.host || '' })); }
  /** Customer companies with their contacts' names and mail addresses, for other modules that write to them. */
  customerContacts() {
    return this.db.all('SELECT id, name, host FROM m_sales_companies WHERE customer = 1 ORDER BY name COLLATE NOCASE').map(c => ({ name: c.name, host: c.host || '',
      contacts: this.db.all('SELECT name, email FROM m_sales_contacts WHERE company_id = ? ORDER BY name COLLATE NOCASE', c.id).map(x => ({ name: x.name || '', email: x.email || '' })) }));
  }

  // ---- contacts
  contactOut(r) {
    if (!r) return null;
    const unchecked = j(r.unchecked, []); const sources = j(r.sources, []); const others = CrmStore.fromOthers(sources);
    return { id: r.id, name: r.name || '', email: r.email || '', role: r.role || '', phone: r.phone || '', city: r.city || '', companyId: r.company_id || null, notes: r.notes || '', sources: plainSources(sources),
      notChecked: others ? [...(r.name ? [] : ['Name']), ...(r.email ? [] : ['Mail address']), ...(r.role ? [] : ['Role']), ...unchecked] : unchecked, created: r.created, updated: r.updated, edited: r.edited || null };
  }
  contacts() { return this.db.all("SELECT * FROM m_sales_contacts ORDER BY CASE WHEN COALESCE(name, '') = '' THEN 1 ELSE 0 END, name COLLATE NOCASE, email").map(r => this.contactOut(r)); }
  getContact(id) { return this.contactOut(this.db.get('SELECT * FROM m_sales_contacts WHERE id = ?', id)); }
  /** The contact the merge rule matches ({ row, kind: 'mail' | 'name' | 'phone' }), or null. typed: also a same name with no company. */
  matchContact({ name, email, phone, companyId }, { typed = false, not = null } = {}) {
    const ex = (sql, ...a) => this.db.get(`SELECT * FROM m_sales_contacts WHERE ${sql}${not ? ' AND id != ?' : ''} LIMIT 1`, ...a, ...(not ? [not] : []));
    const m = mailKey(email); const nk = nameKey(name); const pk = phoneKey(phone);
    if (m) { const r = ex('mail_key = ?', m); if (r) return { row: r, kind: 'mail' }; }
    if (nk && companyId) { const r = ex(`name_key = ? AND company_id = ?${m ? ' AND mail_key IS NULL' : ''}`, nk, companyId); if (r) return { row: r, kind: 'name' }; }
    if (pk) {
      const w = phoneWhere(pk);
      const rows = this.db.all(`SELECT * FROM m_sales_contacts WHERE ${w.sql}${typed ? '' : " AND (name_key IS NULL OR name_key = '' OR name_key = ? OR ? = '')"}${not ? ' AND id != ?' : ''} LIMIT 20`, ...w.args, ...(typed ? [] : [nk, nk]), ...(not ? [not] : []));
      const r = rows.find(x => samePhone(x.phone, phone)); if (r) return { row: r, kind: 'phone', codeNotCompared: codeNotCompared(r.phone, phone) };
    }
    if (typed && nk && !m) { const r = ex(`name_key = ? AND ${companyId ? '(company_id IS NULL OR company_id = ?)' : '1 = 1'}`, nk, ...(companyId ? [companyId] : [])); if (r) return { row: r, kind: 'samename' }; }
    return null;
  }
  checkContact(x, strict) {
    const name = this.take(x?.name, 'name', strict); const email = this.take(x?.email, 'email', strict);
    if (!name && !email) throw fieldBad('A contact needs a name or a mail address.', 'name');
    if (email && !okMail(email)) throw fieldBad('That mail address does not look right.', 'email');
    const phone = this.take(x.phone, 'phone', strict);
    if (phone && strict && !okPhone(phone)) throw fieldBad('That phone number does not look right. Use digits, spaces, +, - and brackets.', 'phone');
    const companyId = x.companyId && this.getCompany(x.companyId) ? x.companyId : null;
    return { name, email, phone, companyId, role: this.take(x.role, 'role', strict), city: this.take(x.city, 'city', strict), notes: this.take(x.notes, 'notes', strict) };
  }
  /** Add or merge one contact; the same rules and answers as upsertCompany. */
  upsertContact(x, { from = TYPED, at = now(), fresh = false, sync = false, track = null } = {}) {
    const strict = from === TYPED; const v = this.checkContact(x || {}, strict);
    if (strict && x.merge) { const r = this.db.get('SELECT * FROM m_sales_contacts WHERE id = ?', String(x.merge)); if (!r) throw bad('That contact is gone. Look again.', { status: 404 }); return this.mergeTyped('ct', r, v, x.pick || {}); }
    let hit = x.separate ? null : this.matchContact(v, { typed: strict });
    if (x.separate && v.email) { const o = this.db.get('SELECT name, email FROM m_sales_contacts WHERE mail_key = ?', mailKey(v.email)); if (o) throw fieldBad(`${o.name || o.email} already has that mail address. Two contacts cannot share one.`, 'email'); }
    const t = now();
    if (hit && strict) {
      const differs = this.differs('ct', hit.row, v);
      if (hit.kind === 'samename' || differs.length) {
        const why = hit.kind === 'mail' ? 'the same mail address' : hit.kind === 'phone' ? `the same phone number${hit.codeNotCompared ? ' (only one of the two has a country code, so the code was not compared)' : ''}` : 'the same name';
        throw Object.assign(new Error(`${hit.row.name || hit.row.email} has ${why}. Is it the same person?`), { status: 409, code: 'same', same: this.contactOut(hit.row), why, differs, canSeparate: hit.kind !== 'mail' });
      }
    }
    const gaveOf = () => ({ name: v.name, email: v.email, role: v.role, phone: v.phone, city: v.city, notes: v.notes, company_id: v.companyId || '' });
    if (hit) {
      const row = hit.row; const gave = gaveOf();
      const filled = Object.keys(gave).filter(k => gave[k] && !row[k]);
      const list = j(row.sources, []); const mine = list.find(s => s.from === from);
      const set = {}; const updated = []; const left = [];
      for (const k of filled) set[k] = gave[k];
      if (sync) for (const k of Object.keys(gave)) {
        if (!gave[k] || !row[k] || gave[k] === row[k] || (k === 'email' && mailKey(gave[k]) === mailKey(row[k]))) continue;
        if (mine && (mine.filled || []).includes(k) && mine.gave?.[k] === row[k]) { set[k] = gave[k]; updated.push(k); } else left.push(k);
      }
      if ('email' in set) { set.mail_key = mailKey(set.email); if (this.db.get('SELECT 1 AS x FROM m_sales_contacts WHERE mail_key = ? AND id != ?', set.mail_key, row.id)) { delete set.email; delete set.mail_key; } }
      if ('phone' in set) set.phone_key = phoneKey(set.phone) || null;
      if ('name' in set) set.name_key = nameKey(set.name);
      const sources = markSource(list, from, at, fresh, gave, filled);
      const cols = Object.keys(set);
      this.db.run(`UPDATE m_sales_contacts SET ${cols.map(c => c + ' = ?, ').join('')}sources = ?, updated = ?${strict ? ', edited = ?' : ''} WHERE id = ?`,
        ...cols.map(c => set[c]), JSON.stringify(strict ? ownFields(sources, cols) : sources), t, ...(strict ? [t] : []), row.id);
      if (track && filled.length) track.filled.push({ t: 'ct', id: row.id, fields: filled });
      this.emit({ change: 'crm' });
      return { ...this.getContact(row.id), merged: true, isNew: false, filled, synced: updated, left, matchedBy: hit.kind };
    }
    const id = rid('ct_'); const gave = gaveOf();
    this.db.run('INSERT INTO m_sales_contacts (id, name, email, role, phone, city, company_id, notes, sources, unchecked, created, updated, edited, name_key, mail_key, phone_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, v.name || null, v.email || null, v.role || null, v.phone || null, v.city || null, v.companyId, v.notes || null,
      JSON.stringify(markSource([], from, at, false, gave, Object.keys(gave).filter(k => gave[k]))), '[]', t, t, strict ? t : null, nameKey(v.name) || null, mailKey(v.email) || null, phoneKey(v.phone) || null);
    if (track) track.made.push({ t: 'ct', id });
    this.emit({ change: 'crm' });
    return { ...this.getContact(id), merged: false, isNew: true, filled: [], synced: [], left: [] };
  }
  /** The owner's edit. The same mail address as another contact is refused; the same phone is saved and named in samePhone. */
  updateContact(id, p = {}, { by = TYPED } = {}) {
    const row = this.db.get('SELECT * FROM m_sales_contacts WHERE id = ?', id); if (!row) return null;
    p = this.changedOnly(row, p, { ...CONTACT_COLS });
    const sets = []; const vals = []; let typed = false;
    for (const [k, col, f] of [['name', 'name', 'name'], ['role', 'role', 'role'], ['city', 'city', 'city']]) if (k in p) { const v = this.take(p[k], f, true); sets.push(`${col} = ?`); vals.push(v || null); if (k === 'name') { sets.push('name_key = ?'); vals.push(nameKey(v) || null); } typed = true; }
    let samePhoneAs = null;
    if ('phone' in p) {
      const v = this.take(p.phone, 'phone', true); if (v && !okPhone(v)) throw fieldBad('That phone number does not look right. Use digits, spaces, +, - and brackets.', 'phone');
      const pk = phoneKey(v); const w = pk && phoneWhere(pk);
      const o = w && this.db.all(`SELECT name, email, phone FROM m_sales_contacts WHERE ${w.sql} AND id != ? LIMIT 20`, ...w.args, id).find(x => samePhone(x.phone, v)); if (o) samePhoneAs = o.name || o.email;
      sets.push('phone = ?', 'phone_key = ?'); vals.push(v || null, pk || null); typed = true;
    }
    if ('email' in p) {
      const v = this.take(p.email, 'email', true); if (v && !okMail(v)) throw fieldBad('That mail address does not look right.', 'email');
      const o = v && this.db.get('SELECT name, email FROM m_sales_contacts WHERE mail_key = ? AND id != ?', mailKey(v), id);
      if (o) throw fieldBad(`${o.name || o.email} already has that mail address. Two contacts cannot share one.`, 'email');
      sets.push('email = ?', 'mail_key = ?'); vals.push(v || null, mailKey(v) || null); typed = true;
    }
    if ('companyId' in p) { sets.push('company_id = ?'); vals.push(p.companyId && this.getCompany(p.companyId) ? p.companyId : null); }
    if ('notes' in p) { sets.push('notes = ?'); vals.push(this.take(p.notes, 'notes', true) || null); }
    if (!sets.length) return this.getContact(id);
    const name = 'name' in p ? flat(p.name) : row.name; const email = 'email' in p ? flat(p.email) : row.email;
    if (!name && !email) throw fieldBad('A contact needs a name or a mail address.', 'name');
    const owned = [['name', 'name'], ['email', 'email'], ['role', 'role'], ['phone', 'phone'], ['city', 'city'], ['notes', 'notes'], ['companyId', 'company_id']].filter(([k]) => k in p).map(([, f]) => f);
    if (typed || owned.length) { sets.push('sources = ?'); vals.push(JSON.stringify(ownFields(typed ? addSource(j(row.sources, []), by, now()) : j(row.sources, []), owned))); }
    const t = now(); sets.push('updated = ?', 'edited = ?'); vals.push(t, t);
    this.db.run(`UPDATE m_sales_contacts SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    this.emit({ change: 'crm' });
    return { ...this.getContact(id), ...(samePhoneAs ? { samePhone: samePhoneAs } : {}) };
  }
  removeContact(id) {
    this.db.run('UPDATE m_sales_deals SET contact_id = NULL WHERE contact_id = ?', id);
    this.db.run('DELETE FROM m_sales_deal_people WHERE contact_id = ?', id);
    this.db.run('UPDATE m_sales_crm_links SET contact_id = NULL WHERE contact_id = ?', id);
    this.db.run("DELETE FROM m_sales_notes WHERE kind = 'contact' AND ref_id = ?", id);
    this.db.run('DELETE FROM m_sales_contacts WHERE id = ?', id); this.emit({ change: 'crm' });
  }

  // ---- a watched list: a row no longer on it is marked with the date, never deleted
  /** Mark the contact (or, for a row with no person, the company) a source gave as no longer on it. True when one was marked. */
  markGone({ name, email, company } = {}, { from, at = now() } = {}) {
    const co = company ? this.matchCompany({ name: company, host: '' })?.row : null;
    let row = null; let table = 'm_sales_contacts';
    if (email) row = this.db.get('SELECT * FROM m_sales_contacts WHERE mail_key = ?', mailKey(email));
    if (!row && name) row = co ? this.db.get('SELECT * FROM m_sales_contacts WHERE name_key = ? AND company_id = ?', nameKey(name), co.id) : this.db.get('SELECT * FROM m_sales_contacts WHERE name_key = ? AND company_id IS NULL', nameKey(name));
    if (!row && !name && !email && co) { row = co; table = 'm_sales_companies'; }
    if (!row) return false;
    const list = j(row.sources, []); if (!list.some(s => s.from === from)) return false;
    this.db.run(`UPDATE ${table} SET sources = ?, updated = ? WHERE id = ?`, JSON.stringify(list.map(s => (s.from === from && !s.goneAt ? { ...s, goneAt: at } : s))), now(), row.id);
    this.emit({ change: 'crm' });
    return true;
  }

  // ---- one source taken off: its mark leaves every company and contact, and the fields it filled are taken back (or
  // given the value another remaining source gave). A row left with no source is removed, except a company or a contact
  // on a deal (the owner's own work): it stays without the mark and without the source's data, a contact keeping its name.
  removeSource(from) {
    let companies = 0, contacts = 0, kept = 0;
    const strip = (table, remove, onDeal) => {
      for (const r of this.db.all(`SELECT * FROM ${table}`)) {
        const list = j(r.sources, []); const mine = list.find(s => s.from === from); if (!mine) continue;
        const rest = list.filter(s => s.from !== from);
        if (!rest.length && !onDeal(r.id)) { remove(r.id); continue; }
        const set = this.takeBack(table, r, mine, rest, mine.filled || []);
        const cols = Object.keys(set);
        this.db.run(`UPDATE ${table} SET ${cols.map(c => c + ' = ?, ').join('')}sources = ?, updated = ? WHERE id = ?`, ...cols.map(c => set[c]), JSON.stringify(rest), now(), r.id);
        kept++;
      }
    };
    this.db.transaction(() => {
      strip('m_sales_contacts', (id) => { this.removeContact(id); contacts++; }, (id) => !!this.db.get('SELECT id FROM m_sales_deals WHERE contact_id = ?', id) || !!this.db.get('SELECT deal_id FROM m_sales_deal_people WHERE contact_id = ?', id));
      strip('m_sales_companies', (id) => { this.removeCompany(id); companies++; }, (id) => !!this.db.get('SELECT id FROM m_sales_deals WHERE company_id = ?', id));
      this.syncBuyers();
    });
    this.emit({ change: 'crm' });
    return { companies, contacts, kept };
  }
  /** The fields a source filled, given back to another source's value or emptied, as a column set (keys kept in step). */
  takeBack(table, r, mine, rest, fields) {
    const set = {};
    for (const f of fields) {
      if (f === 'customer') { set.customer = 0; continue; }
      if (!(f in r)) continue;
      const other = rest.find(s => s.gave?.[f]);
      set[f] = other ? other.gave[f] : null;
      if (other) other.filled = [...new Set([...(other.filled || []), f])];
    }
    if (table === 'm_sales_contacts' && !('name' in set ? set.name : r.name) && !('email' in set ? set.email : r.email)) { if (r.name) delete set.name; else delete set.email; }
    if ('site' in set) set.host = set.site ? siteHost(set.site) || null : null;
    if ('company_id' in set && set.company_id && !this.getCompany(set.company_id)) set.company_id = null;
    if ('email' in set) set.mail_key = mailKey(set.email) || null;
    if ('phone' in set) set.phone_key = phoneKey(set.phone) || null;
    if ('name' in set) set.name_key = nameKey(set.name) || null;
    return set;
  }

  // ---- a lead becomes a company and a contact
  leadIds() { return this.db.all('SELECT lead_id FROM m_sales_crm_links').map(r => r.lead_id); }
  fromLead(lead) {
    const link = this.db.get('SELECT * FROM m_sales_crm_links WHERE lead_id = ?', lead.id);
    if (link && this.getCompany(link.company_id)) return { already: true, company: this.getCompany(link.company_id), contact: this.getContact(link.contact_id) };
    const urls = (lead.sources || []).map(s => s.url).filter(u => /^https?:\/\//i.test(u || ''));
    const at = lead.created || now();
    const froms = urls.length ? urls : ['the lead in your pipeline'];
    let company = this.upsertCompany({ name: lead.company, site: lead.website, unchecked: lead.unchecked }, { from: froms[0], at });
    for (const f of froms.slice(1)) company = this.upsertCompany({ name: company.name, site: company.site }, { from: f, at });
    let contact = null;
    if (lead.contactName || lead.email) {
      contact = this.upsertContact({ name: lead.contactName, email: lead.email && okMail(lead.email) ? lead.email : '', role: lead.contactRole, companyId: company.id }, { from: froms[0], at });
    }
    this.db.run('INSERT OR REPLACE INTO m_sales_crm_links (lead_id, company_id, contact_id, at) VALUES (?, ?, ?, ?)', lead.id, company.id, contact?.id || null, now());
    this.emit({ change: 'crm' });
    return { already: false, company: this.getCompany(company.id), contact: contact && this.getContact(contact.id) };
  }

  // ---- dated notes, with where each came from
  addNote(kind, id, text, source = TYPED) {
    const k = kind === 'company' ? 'company' : kind === 'contact' ? 'contact' : null; if (!k) throw bad('A note goes on a contact or a company.');
    const exists = k === 'company' ? this.getCompany(id) : this.getContact(id); if (!exists) throw bad(`That ${k} is not in the CRM.`, { status: 404 });
    const v = this.take(text, 'notes', true); if (!v) throw fieldBad('Write the note first.', 'text');
    const from = clip(source, 120) || TYPED; const t = now(); const nid = rid('nt_');
    this.db.run('INSERT INTO m_sales_notes (id, kind, ref_id, text, source, at) VALUES (?, ?, ?, ?, ?, ?)', nid, k, id, v, from, t);
    if (OWNERS.has(from)) this.db.run(`UPDATE ${k === 'company' ? 'm_sales_companies' : 'm_sales_contacts'} SET edited = ? WHERE id = ?`, t, id);
    this.emit({ change: 'crm' });
    return { id: nid, kind: k, refId: id, text: v, source: from, at: t };
  }
  notes(kind, id) { return this.db.all('SELECT * FROM m_sales_notes WHERE kind = ? AND ref_id = ? ORDER BY at DESC', kind, id).map(n => ({ id: n.id, text: n.text, source: n.source || TYPED, at: n.at })); }
  removeNote(id) { this.db.run('DELETE FROM m_sales_notes WHERE id = ?', id); this.emit({ change: 'crm' }); }
  /** A contact's or a company's own page: the record, its deals, its notes and where it came from, newest first. */
  page(kind, id) {
    const rec = kind === 'company' ? this.getCompany(id) : this.getContact(id); if (!rec) return null;
    const deals = this.deals().filter(d => (kind === 'company' ? d.companyId === id : d.contactId === id));
    const history = [...rec.sources.map(s => ({ at: s.at, what: s.from === TYPED ? 'Typed by you' : s.from === CHAT ? 'From chat, approved by you' : s.from === MAIL_SOURCE ? 'Added from your mail' : `From ${s.from}`, from: s.from })),
      ...rec.sources.filter(s => s.goneAt).map(s => ({ at: s.goneAt, what: `No longer on the list at ${s.from}`, from: s.from }))].sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return { [kind]: rec, deals, notes: this.notes(kind, id), history, ...(kind === 'company' ? { contacts: this.db.all('SELECT * FROM m_sales_contacts WHERE company_id = ? ORDER BY name COLLATE NOCASE', id).map(r => this.contactOut(r)) } : {}) };
  }

  // ---- suggestions: what a people search or a brief found on a page, waiting for the owner's Keep or Drop. A person is
  // one suggestion per company (by name, or mail when there is no name); kept or dropped, it is not suggested again.
  suggestionOut(r) {
    return r ? { id: r.id, companyId: r.company_id, kind: r.kind, data: j(r.data, {}), url: r.url || '', readAt: r.read_at || '', quote: r.quote || '', status: r.status, created: r.created, decided: r.decided || null } : null;
  }
  getSuggestion(id) { return this.suggestionOut(this.db.get('SELECT * FROM m_sales_suggestions WHERE id = ?', id)); }
  /** { companyId, kind: 'contact' | 'fact' | 'news', data, url, readAt, quote }. Returns the new suggestion, or
   *  { skipped: 'waiting' | 'kept' | 'dropped', suggestion } when the same one was suggested before. */
  addSuggestion(x = {}) {
    if (!this.db.get('SELECT id FROM m_sales_companies WHERE id = ?', x.companyId)) throw bad('That company is not in the CRM.', { status: 404 });
    const kind = ['contact', 'fact', 'news'].includes(x.kind) ? x.kind : null; if (!kind) throw bad('A suggestion is a contact, a fact or a news item.');
    const url = String(x.url || '').trim(); if (!/^https?:\/\/\S+$/i.test(url)) throw fieldBad('A suggestion needs the page address it was read on.', 'url');
    const quote = this.take(x.quote, 'quote', true); if (!quote) throw fieldBad('A suggestion needs the quote from the page that says it.', 'quote');
    const readAt = String(x.readAt || ''); if (isNaN(Date.parse(readAt))) throw fieldBad('A suggestion needs the moment its page was read.', 'readAt');
    const data = x.data && typeof x.data === 'object' && !Array.isArray(x.data) ? x.data : {};
    const key = kind === 'contact' ? nameKey(data.name) || mailKey(data.email) : nameKey(data.title || data.text || '') || url.toLowerCase();
    if (!key) throw fieldBad('A suggested person needs a name or a mail address.', 'name');
    const old = this.db.get('SELECT * FROM m_sales_suggestions WHERE company_id = ? AND kind = ? AND key = ?', x.companyId, kind, key);
    if (old) return { skipped: old.status, suggestion: this.suggestionOut(old) };
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([k, v]) => [clip(k, 40), clip(v, 500)]));
    const id = rid('sg_');
    this.db.run('INSERT INTO m_sales_suggestions (id, company_id, kind, key, data, url, read_at, quote, status, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, x.companyId, kind, key, JSON.stringify(clean), url, readAt, quote, 'waiting', now());
    this.emit({ change: 'crm' });
    return this.getSuggestion(id);
  }
  suggestions(companyId, { status } = {}) {
    return this.db.all(`SELECT * FROM m_sales_suggestions WHERE company_id = ?${status ? ' AND status = ?' : ''} ORDER BY created DESC`, companyId, ...(status ? [status] : [])).map(r => this.suggestionOut(r));
  }
  /** Every suggestion still waiting, for "this week" and the company list. */
  waitingSuggestions() { return this.db.all("SELECT * FROM m_sales_suggestions WHERE status = 'waiting' ORDER BY created DESC").map(r => this.suggestionOut(r)); }
  decide(id, status) {
    const s = this.getSuggestion(id); if (!s) throw bad('That suggestion is gone.', { status: 404 });
    if (s.status !== 'waiting') throw bad(`That suggestion was already ${s.status}.`, { status: 409 });
    this.db.run('UPDATE m_sales_suggestions SET status = ?, decided = ? WHERE id = ?', status, now(), id);
    return this.getSuggestion(id);
  }
  /** The owner's Drop: remembered, so the same one is not suggested again. */
  dropSuggestion(id) { const s = this.decide(id, 'dropped'); this.emit({ change: 'crm' }); return s; }
  /** The owner's Keep. A person becomes a contact of the company, with the page as its source and the day it was read;
   *  a mail address only when the page had one. Returns { suggestion, contact }. */
  keepSuggestion(id) {
    const s = this.getSuggestion(id); if (!s) throw bad('That suggestion is gone.', { status: 404 });
    if (s.status !== 'waiting') throw bad(`That suggestion was already ${s.status}.`, { status: 409 });
    let contact = null;
    this.db.transaction(() => {
      if (s.kind === 'contact') {
        const d = s.data; const email = d.email && okMail(d.email) ? d.email : ''; const phone = d.phone && okPhone(d.phone) ? d.phone : '';
        contact = this.upsertContact({ name: d.name, email, phone, role: d.role, city: d.city, companyId: s.companyId }, { from: s.url, at: s.readAt });
      }
      this.decide(id, 'kept');
    });
    this.emit({ change: 'crm' });
    return { suggestion: this.getSuggestion(id), ...(contact ? { contact: this.getContact(contact.id) } : {}) };
  }

  // ---- news on a company page: one row per page address, kept by sales/news.js only when the page names the company
  newsOut(r) {
    return r ? { id: r.id, companyId: r.company_id, title: r.title, url: r.url, host: r.host || '', published: r.published || '', readAt: r.read_at || '', quote: r.quote || '', seen: !!r.seen, created: r.created } : null;
  }
  /** { companyId, title, url, published (YYYY-MM-DD the page gives, or none), readAt, quote }. The same address again: { already: true }. */
  addNews(x = {}) {
    if (!this.db.get('SELECT id FROM m_sales_companies WHERE id = ?', x.companyId)) throw bad('That company is not in the CRM.', { status: 404 });
    const title = this.take(x.title, 'title', true); if (!title) throw fieldBad('A news item needs its title.', 'title');
    const url = String(x.url || '').trim(); const host = /^https?:\/\/\S+$/i.test(url) ? siteHost(url) : ''; if (!host) throw fieldBad('A news item needs its page address.', 'url');
    const published = String(x.published || ''); if (published && !okDay(published)) throw fieldBad('The day a page gives is written year-month-day.', 'published');
    const readAt = String(x.readAt || ''); if (isNaN(Date.parse(readAt))) throw fieldBad('A news item needs the moment its page was read.', 'readAt');
    const old = this.db.get('SELECT * FROM m_sales_news WHERE company_id = ? AND url = ?', x.companyId, url);
    if (old) return { ...this.newsOut(old), already: true };
    const id = rid('nw_');
    this.db.run('INSERT INTO m_sales_news (id, company_id, title, url, host, published, read_at, quote, seen, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)', id, x.companyId, title, url, host, published || null, readAt, this.take(x.quote, 'quote', true) || null, now());
    this.emit({ change: 'crm' });
    return this.newsOut(this.db.get('SELECT * FROM m_sales_news WHERE id = ?', id));
  }
  /** A company's news, the latest read first; without companyId, every followed company's. */
  news(companyId = null, { since = '' } = {}) {
    const w = [companyId ? 'company_id = ?' : '1 = 1', since ? 'read_at >= ?' : '1 = 1'].join(' AND ');
    return this.db.all(`SELECT * FROM m_sales_news WHERE ${w} ORDER BY read_at DESC, created DESC`, ...(companyId ? [companyId] : []), ...(since ? [since] : [])).map(r => this.newsOut(r));
  }
  markNewsSeen(id) { this.db.run('UPDATE m_sales_news SET seen = 1 WHERE id = ?', id); this.emit({ change: 'crm' }); return this.newsOut(this.db.get('SELECT * FROM m_sales_news WHERE id = ?', id)); }

  // ---- mail shown on a company page (the message stays in Mail; this keeps which message, from whom, its subject and day)
  mailLinkOut(r) { return r ? { id: r.id, companyId: r.company_id, dealId: r.deal_id || null, messageId: r.message_id, from: r.from_address || '', subject: r.subject || '', date: r.date || '', kind: r.kind, created: r.created } : null; }
  /** { companyId, messageId, from, subject, date, kind: 'mail' | 'attachment', dealId }. The same message and kind again: { already: true }.
   *  With no dealId the mail is placed on the company's engagement only when it has exactly one open; with two or more it
   *  stays on the company and the owner picks (setMailDeal). */
  linkMail(x = {}) {
    if (!this.db.get('SELECT id FROM m_sales_companies WHERE id = ?', x.companyId)) throw bad('That company is not in the CRM.', { status: 404 });
    if (!['mail', 'attachment'].includes(x.kind)) throw bad('A link is to a mail or an attachment.');
    const messageId = clip(x.messageId, 500); if (!messageId) throw bad('Say which mail: its message id is missing.');
    const old = this.db.get('SELECT * FROM m_sales_mail_links WHERE company_id = ? AND message_id = ? AND kind = ?', x.companyId, messageId, x.kind);
    if (old) return { ...this.mailLinkOut(old), already: true };
    const open = this.engagementChoices(x.companyId);
    const dealId = x.dealId ? this.engagementOf(x.companyId, x.dealId).id : open.length === 1 ? open[0].id : null;
    const id = rid('ml_'); const date = String(x.date || '');
    this.db.run('INSERT INTO m_sales_mail_links (id, company_id, message_id, from_address, subject, date, kind, created, deal_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, x.companyId, messageId, clip(x.from, 200) || null, clip(x.subject, 300) || null, isNaN(Date.parse(date)) ? null : date, x.kind, now(), dealId);
    this.emit({ change: 'crm' });
    return this.mailLinkOut(this.db.get('SELECT * FROM m_sales_mail_links WHERE id = ?', id));
  }
  /** pick: the mail is on no engagement while the company has two or more open, so the owner says which. */
  mailLinks(companyId) { const many = this.engagementChoices(companyId).length > 1; return this.db.all('SELECT * FROM m_sales_mail_links WHERE company_id = ? ORDER BY date DESC, created DESC', companyId).map(r => ({ ...this.mailLinkOut(r), pick: many && !r.deal_id })); }
  /** The company's open engagements, for "which one?": [{ id, title, stage, stageLabel }]. */
  engagementChoices(companyId) {
    const st = this.stages('engagement'); const closed = TRACKS.engagement.closed;
    return this.db.all(`SELECT id, title, stage FROM m_sales_deals WHERE company_id = ? AND track = 'engagement' AND stage NOT IN (${closed.map(() => '?').join(', ')}) ORDER BY created`, companyId, ...closed)
      .map(r => ({ id: r.id, title: r.title, stage: r.stage, stageLabel: st.find(s => s.id === r.stage)?.label || r.stage }));
  }
  /** An engagement (open or closed) of this company, or a refusal. */
  engagementOf(companyId, dealId) {
    const d = this.db.get("SELECT id FROM m_sales_deals WHERE id = ? AND company_id = ? AND track = 'engagement'", String(dealId || ''), companyId);
    if (!d) throw fieldBad('That is not an engagement of this company.', 'dealId');
    return d;
  }
  /** The owner places a linked mail (both its rows, the mail and its paper) on one engagement of its company, or on none. */
  setMailDeal(linkId, dealId) {
    const r = this.db.get('SELECT * FROM m_sales_mail_links WHERE id = ?', linkId); if (!r) throw bad('That mail is not linked any more.', { status: 404 });
    const to = dealId ? this.engagementOf(r.company_id, dealId).id : null;
    this.db.run('UPDATE m_sales_mail_links SET deal_id = ? WHERE company_id = ? AND message_id = ?', to, r.company_id, r.message_id);
    this.emit({ change: 'crm' });
    return this.mailLinkOut(this.db.get('SELECT * FROM m_sales_mail_links WHERE id = ?', linkId));
  }
  /** The company whose own site has the domain of this mail address, or null. */
  companyForMail(address) {
    const parts = String(address || '').trim().toLowerCase().split('@');   // an address with more than one '@' matches no company
    const dom = parts.length === 2 ? parts[1] : ''; const host = dom.replace(/^www\./, '');
    const row = host ? this.db.get('SELECT id FROM m_sales_companies WHERE host = ? LIMIT 1', host) : null;
    return row ? this.getCompany(row.id) : null;
  }

  /**
   * The one path that adds a contact without asking, for the owner's choice "Auto-add contacts too". Called by code only
   * (Mail, after it read a message); no agent tool reaches it. Added only when: nothing is stopped, the message is named,
   * the company is in the CRM and has a site, the sender is confirmed, the address's domain is the company's site host,
   * the address is a person's (not noreply, info, support, billing and the like), and no contact has it already.
   * Returns { added: true, contact, undo } or { added: false, why }.
   */
  addContactFromMail({ companyId, name, email, messageId, senderConfirmed = false } = {}) {
    const no = (why) => ({ added: false, why });
    if (this.halted()) return no('Everything is stopped. Nothing was added.');
    if (!flat(messageId)) return no('Say which mail the contact came from. Nothing was added.');
    const co = companyId ? this.db.get('SELECT * FROM m_sales_companies WHERE id = ?', companyId) : null;
    if (!co) return no('That company is not in the CRM. Nothing was added.');
    if (!senderConfirmed) return no('The sender is not confirmed (the mail did not pass its sender check). Nothing was added.');
    const mail = flat(email); if (!okMail(mail)) return no('That mail address does not look right. Nothing was added.');
    if (!co.host) return no(`${co.name} has no site in the CRM, so its people cannot be told apart. Nothing was added.`);
    const [local, domain] = mail.toLowerCase().split('@');
    if (domain.replace(/^www\./, '') !== co.host) return no(`${mail} is not on the company's own site (${co.host}). Nothing was added.`);
    if (ROLE_BOX.test(local.split('+')[0].replace(/[._]/g, '-').replace(/-+$/, '')) || ROLE_BOX.test(local.split('+')[0].replace(/[._-]/g, ''))) return no(`${mail} is a shared or no-reply address, not a person. Nothing was added.`);
    const nm = this.take(name, 'name', false);
    if (this.matchContact({ name: nm, email: mail, companyId: co.id })) return no(`${nm || mail} is already in the CRM. Nothing was added.`);
    const undo = 'un_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
    const at = now(); let c;
    this.db.transaction(() => {
      c = this.upsertContact({ name: nm, email: mail, companyId: co.id }, { from: MAIL_SOURCE, at });
      const list = j(this.db.get('SELECT sources FROM m_sales_contacts WHERE id = ?', c.id).sources, []).map(s => (s.from === MAIL_SOURCE ? { ...s, undo, messageId: clip(messageId, 300) } : s));
      this.db.run('UPDATE m_sales_contacts SET sources = ? WHERE id = ?', JSON.stringify(list), c.id);
    });
    return { added: true, contact: this.getContact(c.id), undo };
  }
  /** Take back exactly the contact one addContactFromMail added, unless it was changed, noted or put on a deal since. */
  undoContactFromMail(token) {
    const t = String(token || ''); if (!/^un_[a-z0-9]+$/.test(t)) return { removed: false, why: 'That undo is not known.' };
    const r = this.db.all('SELECT * FROM m_sales_contacts WHERE sources LIKE ?', `%"undo":"${t}"%`).find(x => j(x.sources, []).some(s => s.undo === t));
    if (!r) return { removed: false, why: 'That contact is no longer in the CRM.' };
    const touched = r.edited || r.updated !== r.created || j(r.sources, []).length > 1 || this.db.get('SELECT 1 AS x FROM m_sales_deals WHERE contact_id = ?', r.id) || this.db.get('SELECT 1 AS x FROM m_sales_deal_people WHERE contact_id = ?', r.id) || this.db.get("SELECT 1 AS x FROM m_sales_notes WHERE kind = 'contact' AND ref_id = ?", r.id);
    if (touched) return { removed: false, why: `You changed it since it was added, so ${r.name || r.email} stays.` };
    this.removeContact(r.id);
    return { removed: true, name: r.name || r.email };
  }

  // ---- deals
  stageOk(s, track = 'sales') { return (TRACKS[track] || TRACKS.sales).stages.some(x => x.id === s); }
  /** stages: the sales track's stages as already read (a list read), or { sales, engagement }. */
  dealOut(r, stages = null, today = todayIn(this.timeZone(), this.clock()), billing = null) {
    if (!r) return null;
    const track = TRACKS[r.track] ? r.track : 'sales';
    const list = (Array.isArray(stages) ? (track === 'sales' ? stages : null) : stages?.[track]) || this.stages(track);
    const co = r.company_id ? this.db.get('SELECT name FROM m_sales_companies WHERE id = ?', r.company_id) : null;
    const ct = r.contact_id ? this.db.get('SELECT name, email FROM m_sales_contacts WHERE id = ?', r.contact_id) : null;
    const owner = r.owner_id ? this.teamRow(r.owner_id) : null;
    const open = !TRACKS[track].closed.includes(r.stage);
    return { id: r.id, title: r.title, track, companyId: r.company_id || null, companyName: co?.name || '', contactId: r.contact_id || null, contactName: ct?.name || ct?.email || '',
      ownerId: owner ? owner.id : null, ourPerson: owner ? teamWords(owner) : '', open,
      stage: r.stage, stageLabel: list.find(s => s.id === r.stage)?.label || r.stage, value: r.value_minor == null ? null : Number(r.value_minor), currency: r.currency || this.currency(),
      closeDate: r.close_date || '', closeLate: open && !!r.close_date && r.close_date < today,
      nextStep: r.next_step || '', nextDate: r.next_date || '', due: open && r.next_date ? (r.next_date < today ? 'overdue' : r.next_date === today ? 'today' : '') : '', notes: r.notes || '', created: r.created, updated: r.updated,
      people: this.dealPeople(r.id), mail: this.db.all('SELECT * FROM m_sales_mail_links WHERE deal_id = ? ORDER BY date DESC, created DESC LIMIT 20', r.id).map(m => this.mailLinkOut(m)),
      billing: { stage: r.billing_stage || '', label: r.billing_stage ? (billing || this.billingStages()).find(s => s.id === r.billing_stage)?.label || '' : '',
        value: r.billing_value_minor == null ? null : Number(r.billing_value_minor), currency: r.billing_currency || '', due: r.billing_due || '',
        pastDue: r.billing_stage === 'invoiced' && !!r.billing_due && r.billing_due < today } };
  }
  deals() { const s = { sales: this.stages('sales'), engagement: this.stages('engagement') }; const t = todayIn(this.timeZone(), this.clock()); const b = this.billingStages(); return this.db.all('SELECT * FROM m_sales_deals ORDER BY created').map(r => this.dealOut(r, s, t, b)); }
  /** Deals by stage (id or name, of either track, or "open"), close month (YYYY-MM, "this month", "next month"), contact, company, or words in the title. */
  dealsWhere({ stage, closing, query, contactId, companyId } = {}) {
    const st = [...this.stages('sales'), ...this.stages('engagement')]; const want = String(stage || '').trim().toLowerCase();
    const sid = want ? (st.find(s => s.id === want || s.label.toLowerCase() === want)?.id || (want === 'open' ? 'open' : '?')) : '';
    const month = closing ? monthOf(closing, this.timeZone()) : '';
    if (closing && !month) throw bad('Say the month as this month, next month or year-month (2026-11).');
    const q = nameKey(query);
    return this.deals().filter(d => (!sid || (sid === 'open' ? d.open : d.stage === sid)) && (!month || d.closeDate.startsWith(month)) && (!contactId || d.contactId === contactId) && (!companyId || d.companyId === companyId)
      && (!q || [d.title, d.companyName, d.contactName].some(x => nameKey(x).includes(q))));
  }
  getDeal(id) { return this.dealOut(this.db.get('SELECT * FROM m_sales_deals WHERE id = ?', id)); }
  dealFields(p, sets, vals, track = 'sales') {
    if ('stage' in p) { if (!this.stageOk(p.stage, track)) throw fieldBad('That stage does not exist.', 'stage'); sets.push('stage = ?'); vals.push(p.stage); }
    if ('valueMinor' in p) { const v = p.valueMinor == null || p.valueMinor === '' ? null : Math.round(Number(p.valueMinor)); if (v != null && (!Number.isFinite(v) || v < 0)) throw fieldBad('A value is a number of zero or more.', 'value'); sets.push('value_minor = ?'); vals.push(v); }
    if ('nextDate' in p) { const v = String(p.nextDate || ''); if (v && !okDay(v)) throw fieldBad('That date does not exist. A date is year-month-day.', 'nextDate'); sets.push('next_date = ?'); vals.push(v || null); }
    if ('closeDate' in p) { const v = String(p.closeDate || ''); if (v && !okDay(v)) throw fieldBad('That close date does not exist. A date is year-month-day.', 'closeDate'); sets.push('close_date = ?'); vals.push(v || null); }
    if ('nextStep' in p) { sets.push('next_step = ?'); vals.push(this.take(p.nextStep, 'step', true) || null); }
    if ('notes' in p) { sets.push('notes = ?'); vals.push(this.take(p.notes, 'notes', true) || null); }
    if ('companyId' in p) { sets.push('company_id = ?'); vals.push(p.companyId && this.getCompany(p.companyId) ? p.companyId : null); }
    if ('contactId' in p) { sets.push('contact_id = ?'); vals.push(p.contactId && this.getContact(p.contactId) ? p.contactId : null); }
    if ('ownerId' in p) { sets.push('owner_id = ?'); vals.push(this.ownerOk(p.ownerId)); }
    if ('title' in p) { const v = this.take(p.title, 'title', true); if (!v) throw fieldBad('A deal needs a name.', 'title'); sets.push('title = ?'); vals.push(v); }
    // the billing line's amount, currency and due day may be put right without a move; its stage moves only by moveBilling
    if ('billingValueMinor' in p) { sets.push('billing_value_minor = ?'); vals.push(this.minorOk(p.billingValueMinor, 'billingValue')); }
    if ('billingCurrency' in p) { sets.push('billing_currency = ?'); vals.push(this.currencyOk(p.billingCurrency)); }
    if ('billingDue' in p) { const v = String(p.billingDue || ''); if (v && !okDay(v)) throw fieldBad('That due day does not exist. A day is written year-month-day.', 'billingDue'); sets.push('billing_due = ?'); vals.push(v || null); }
  }
  minorOk(v, field) { const n = v == null || v === '' ? null : Math.round(Number(v)); if (n != null && (!Number.isFinite(n) || n < 0)) throw fieldBad('An amount is a number of zero or more.', field); return n; }
  currencyOk(v) { const c = String(v || '').trim().toUpperCase(); if (c && !/^[A-Z]{3}$/.test(c)) throw fieldBad('A currency is its three-letter code, such as EUR, BRL or JPY.', 'billingCurrency'); return c || null; }
  /** A new deal. track: 'sales' (the default; starts at New) or 'engagement' (starts at First talk). The track stays. */
  addDeal(p = {}) {
    const track = p.track == null || p.track === '' ? 'sales' : String(p.track);
    if (!TRACKS[track]) throw fieldBad('A deal is on the sales or engagement track.', 'track');
    const co = p.companyId ? this.getCompany(p.companyId) : null;
    const title = this.take(p.title, 'title', true) || co?.name || '';
    if (!title) throw fieldBad('A deal needs a name or a company.', 'title');
    const id = rid('dl_'); const t = now(); const first = TRACKS[track].first;
    this.db.transaction(() => {
      this.db.run('INSERT INTO m_sales_deals (id, title, stage, track, currency, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)', id, title, first, track, clip(p.currency, 3).toUpperCase() || this.currency() || null, t, t);
      const sets = []; const vals = []; const { title: _t, track: _k, ...rest } = p; this.dealFields({ ...rest, stage: p.stage || first }, sets, vals, track);
      if (sets.length) this.db.run(`UPDATE m_sales_deals SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
      this.personIn(id);
    });
    this.emit({ change: 'crm' });
    return this.getDeal(id);
  }
  /** A change to a deal. A new stage also writes a history row (by you, today), as moveStage does. */
  updateDeal(id, p = {}) {
    const row = this.db.get('SELECT * FROM m_sales_deals WHERE id = ?', id); if (!row) return null;
    const { track: _k, ...q } = p;
    if ('stage' in q && q.stage !== row.stage) {
      const { stage, nextStep, nextDate, ...rest } = q;
      this.dealFields(rest, [], [], row.track || 'sales');   // the other fields are checked first, so a refusal moves nothing
      const out = this.moveStage(id, { to: stage, nextStep, nextDate }, { quiet: true });
      const d = Object.keys(rest).length ? this.updateDeal(id, rest) : out.deal;
      this.emit({ change: 'crm' });
      return d;
    }
    const sets = []; const vals = []; this.dealFields(q, sets, vals, row.track || 'sales');
    if (!sets.length) return this.getDeal(id);
    sets.push('updated = ?'); vals.push(now());
    this.db.run(`UPDATE m_sales_deals SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    // a deal moved to another company leaves the old company's mail on that company, unplaced
    this.db.run('UPDATE m_sales_mail_links SET deal_id = NULL WHERE deal_id = ? AND company_id IS NOT (SELECT company_id FROM m_sales_deals WHERE id = ?)', id, id);
    this.personIn(id);
    this.emit({ change: 'crm' });
    return this.getDeal(id);
  }
  removeDeal(id) {
    this.db.run('DELETE FROM m_sales_steps WHERE deal_id = ?', id); this.db.run('DELETE FROM m_sales_deal_people WHERE deal_id = ?', id); this.db.run('DELETE FROM m_sales_paper_terms WHERE deal_id = ?', id);
    this.db.run('UPDATE m_sales_mail_links SET deal_id = NULL WHERE deal_id = ?', id);   // the mail stays on the company
    this.db.run('DELETE FROM m_sales_deals WHERE id = ?', id); this.emit({ change: 'crm' });
  }

  // ---- the people of a deal or engagement: contacts in the CRM, each with a role word. The main contact is one of them.
  dealPeople(dealId) {
    return this.db.all('SELECT p.contact_id, p.role, p.at, c.name, c.email FROM m_sales_deal_people p JOIN m_sales_contacts c ON c.id = p.contact_id WHERE p.deal_id = ? ORDER BY p.at, c.name COLLATE NOCASE', dealId)
      .map(r => ({ contactId: r.contact_id, name: r.name || r.email || '', email: r.email || '', role: r.role || '', at: r.at || '' }));
  }
  /** The main contact of a deal is always one of its people. */
  personIn(dealId) { const r = this.db.get('SELECT contact_id FROM m_sales_deals WHERE id = ?', dealId); if (r?.contact_id) this.db.run('INSERT OR IGNORE INTO m_sales_deal_people (deal_id, contact_id, role, at) VALUES (?, ?, NULL, ?)', dealId, r.contact_id, now()); }
  /** Add a contact to a deal's people, or change the role word of one already there. */
  addDealPerson(dealId, contactId, role = '') {
    const d = this.db.get('SELECT id, contact_id FROM m_sales_deals WHERE id = ?', dealId); if (!d) throw bad('That deal is not in the CRM.', { status: 404 });
    const ct = this.db.get('SELECT id, company_id FROM m_sales_contacts WHERE id = ?', String(contactId || '')); if (!ct) throw fieldBad('That contact is not in the CRM.', 'contactId');
    const dealCo = this.db.get('SELECT company_id FROM m_sales_deals WHERE id = ?', dealId)?.company_id;
    if (dealCo && ct.company_id && ct.company_id !== dealCo) throw fieldBad('That person is at another company.', 'contactId');
    const word = this.take(role, 'role', true) || null;
    this.db.run('INSERT INTO m_sales_deal_people (deal_id, contact_id, role, at) VALUES (?, ?, ?, ?) ON CONFLICT(deal_id, contact_id) DO UPDATE SET role = excluded.role', dealId, contactId, word, now());
    if (!d.contact_id) this.db.run('UPDATE m_sales_deals SET contact_id = ?, updated = ? WHERE id = ?', contactId, now(), dealId);
    this.emit({ change: 'crm' });
    return this.getDeal(dealId);
  }
  /** Take a person off a deal (the contact stays in the CRM). When it was the main contact, the next person becomes it. */
  removeDealPerson(dealId, contactId) {
    const d = this.db.get('SELECT id, contact_id FROM m_sales_deals WHERE id = ?', dealId); if (!d) throw bad('That deal is not in the CRM.', { status: 404 });
    this.db.run('DELETE FROM m_sales_deal_people WHERE deal_id = ? AND contact_id = ?', dealId, contactId);
    if (d.contact_id === contactId) this.db.run('UPDATE m_sales_deals SET contact_id = ?, updated = ? WHERE id = ?', this.dealPeople(dealId)[0]?.contactId || null, now(), dealId);
    this.emit({ change: 'crm' });
    return this.getDeal(dealId);
  }

  // ---- billing stages: built-in ids with names the owner may change, and stages he adds (kv billingStagesExtra:
  // [{ id, label, after }]). The desk only records: it never bills, sends an invoice or collects.
  billingStages() {
    const names = this.kv?.get('billingStages', {}) || {}; const list = BILLING_STAGES.map(s => ({ ...s, own: false }));
    for (const x of this.kv?.get('billingStagesExtra', []) || []) { const i = list.findIndex(s => s.id === x.after); list.splice(i < 0 ? list.length : i + 1, 0, { id: x.id, label: x.label, own: true }); }
    return list.map(s => ({ id: s.id, label: clip(names[s.id], 40) || s.label, own: s.own }));
  }
  /** { label, after }: a stage of his own, after the stage `after` (at the end when left out). */
  addBillingStage({ label, after = '' } = {}) {
    const v = clip(label, 40); if (!v) throw fieldBad('A stage needs a name.', 'label');
    const cur = this.billingStages();
    if (cur.some(s => s.label.toLowerCase() === v.toLowerCase())) throw fieldBad(`There is already a stage called ${v}.`, 'label');
    if (after && !cur.some(s => s.id === after)) throw fieldBad('That stage does not exist.', 'after');
    const extra = this.kv?.get('billingStagesExtra', []) || []; const x = { id: rid('bs_'), label: v, after: after || (cur.at(-1)?.id || '') };
    this.kv?.set('billingStagesExtra', [...extra, x]); this.emit({ change: 'crm' });
    return this.billingStages().find(s => s.id === x.id);
  }
  renameBillingStages(labels = {}) {
    const cur = this.kv?.get('billingStages', {}) || {};
    const next = this.billingStages().map(s => { const v = s.id in labels ? clip(labels[s.id], 40) : ''; return v ? { ...s, label: v, renamed: true } : s; });
    for (const s of next) if (s.renamed && next.some(o => o.id !== s.id && o.label.toLowerCase() === s.label.toLowerCase())) throw fieldBad(`There is already a stage called ${s.label}.`, 'labels');
    for (const s of next) if (s.renamed) cur[s.id] = s.label;
    this.kv?.set('billingStages', cur); this.emit({ change: 'crm' });
    return this.billingStages();
  }
  /** Only his own stages go, and only when no deal sits in it and no billing history row names it. */
  removeBillingStage(id) {
    if (BILLING_STAGES.some(s => s.id === id)) throw fieldBad('A built in stage stays. You can rename it.', 'id');
    const extra = this.kv?.get('billingStagesExtra', []) || []; const x = extra.find(s => s.id === id); if (!x) throw bad('That stage is gone.', { status: 404 });
    if (this.db.get('SELECT 1 AS x FROM m_sales_deals WHERE billing_stage = ?', id) || this.db.get("SELECT 1 AS x FROM m_sales_steps WHERE kind = 'billing' AND (to_stage = ? OR from_stage = ?)", id, id))
      throw bad(`${this.billingStages().find(s => s.id === id).label} is in use on a deal or in its history, so it stays.`, { status: 409, field: 'id' });
    // a stage placed after this one takes its place in the order
    this.kv?.set('billingStagesExtra', extra.filter(s => s.id !== id).map(s => (s.after === id ? { ...s, after: x.after } : s)));
    const names = this.kv?.get('billingStages', {}) || {}; delete names[id]; this.kv?.set('billingStages', names);
    this.emit({ change: 'crm' });
    return this.billingStages();
  }
  /**
   * Move a deal's billing line and write one history row of kind 'billing'. to: a billing stage id; at, byId, note, file,
   * approvalId as in moveStage; valueMinor, currency, due: the amount (minor units), its currency and the due day
   * (YYYY-MM-DD), kept as they were when left out. Returns { deal, step }.
   */
  moveBilling(dealId, { to, at = '', byId = null, file = '', note = '', valueMinor, currency, due, approvalId = null } = {}) {
    const row = this.db.get('SELECT * FROM m_sales_deals WHERE id = ?', dealId); if (!row) throw bad('That deal is not in the CRM.', { status: 404 });
    const st = this.billingStages(); const target = st.find(s => s.id === to);
    if (!target) throw fieldBad('That billing stage does not exist.', 'to');
    if (to === row.billing_stage) throw fieldBad(`It is already at ${target.label}.`, 'to');
    const day = String(at || '') || todayIn(this.timeZone(), this.clock()); if (!okDay(day)) throw fieldBad('That day does not exist. A day is written year-month-day.', 'at');
    const sets = ['billing_stage = ?', 'updated = ?']; const vals = [to, now()];
    if (valueMinor !== undefined) { sets.push('billing_value_minor = ?'); vals.push(this.minorOk(valueMinor, 'billingValue')); }
    const cur = currency !== undefined ? this.currencyOk(currency) : null;
    if (cur || (valueMinor != null && !row.billing_currency)) { sets.push('billing_currency = ?'); vals.push(cur || row.currency || this.currency() || null); }
    if (due !== undefined) { const v = String(due || ''); if (v && !okDay(v)) throw fieldBad('That due day does not exist. A day is written year-month-day.', 'due'); sets.push('billing_due = ?'); vals.push(v || null); }
    const who = byId ? this.teamRow(this.ownerOk(byId)) : this.teamRow(this.you()?.id);
    const path = this.stepFile(file); const words = this.take(note, 'notes', true) || null;
    const id = rid('st_');
    this.db.transaction(() => {
      this.db.run(`UPDATE m_sales_deals SET ${sets.join(', ')} WHERE id = ?`, ...vals, dealId);
      this.db.run("INSERT INTO m_sales_steps (id, deal_id, from_stage, to_stage, at, by_team_id, by_words, approval_id, file_path, note, created, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'billing')",
        id, dealId, row.billing_stage || null, to, day, who?.id || null, teamWords(who) || 'You', approvalId ? clip(approvalId, 100) : null, path || null, words, now());
    });
    this.emit({ change: 'crm' });
    return { deal: this.getDeal(dealId), step: this.stepOut(this.db.get('SELECT * FROM m_sales_steps WHERE id = ?', id)) };
  }

  // ---- stage history: one row per stage change, only ever added. A wrong move is put right by a new move.
  stepOut(r, labels = null) {
    if (!r) return null;
    const kind = r.kind === 'billing' ? 'billing' : 'stage';
    const deal = kind === 'stage' && !labels ? this.db.get('SELECT track FROM m_sales_deals WHERE id = ?', r.deal_id) : null;
    const st = kind === 'billing' ? this.billingStages() : labels || this.stages(deal?.track || 'sales');
    const label = (id) => (id ? st.find(s => s.id === id)?.label || id : '');
    return { id: r.id, dealId: r.deal_id, kind, from: r.from_stage || '', fromLabel: label(r.from_stage), to: r.to_stage, toLabel: label(r.to_stage), at: r.at, by: r.by_words || '',
      file: r.file_path || '', nextStep: r.next_step || '', nextDate: r.next_date || '', note: r.note || '' };
  }
  /**
   * Move a deal to another stage of its track and write one history row. to: a stage id of the deal's track; at: the day
   * (YYYY-MM-DD, today in the owner's zone when left out); byId: a team member (you when left out); file: the path of the
   * paper in Files, kept as a path only; nextStep, nextDate: what is due next (left as they were when not given); note;
   * approvalId: the owner's yes when an agent asked. Returns { deal, step }.
   */
  moveStage(dealId, { to, at = '', byId = null, file = '', nextStep, nextDate, note = '', approvalId = null } = {}, { quiet = false } = {}) {
    const row = this.db.get('SELECT * FROM m_sales_deals WHERE id = ?', dealId); if (!row) throw bad('That deal is not in the CRM.', { status: 404 });
    const track = row.track || 'sales'; const st = this.stages(track);
    if (!this.stageOk(to, track)) throw fieldBad('That stage does not exist.', 'stage');
    if (to === row.stage) throw fieldBad(`It is already at ${st.find(s => s.id === to).label}.`, 'stage');
    const day = String(at || '') || todayIn(this.timeZone()); if (!okDay(day)) throw fieldBad('That day does not exist. A day is written year-month-day.', 'at');
    const who = byId ? this.teamRow(this.ownerOk(byId)) : this.teamRow(this.you()?.id);
    const path = this.stepFile(file);
    const sets = ['stage = ?', 'updated = ?']; const vals = [to, now()]; const p = {};
    if (nextStep !== undefined) p.nextStep = nextStep; if (nextDate !== undefined) p.nextDate = nextDate;
    this.dealFields(p, sets, vals, track);
    const id = rid('st_');
    this.db.transaction(() => {
      this.db.run(`UPDATE m_sales_deals SET ${sets.join(', ')} WHERE id = ?`, ...vals, dealId);
      this.db.run('INSERT INTO m_sales_steps (id, deal_id, from_stage, to_stage, at, by_team_id, by_words, approval_id, file_path, next_step, next_date, note, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, dealId, row.stage || null, to, day, who?.id || null, teamWords(who) || 'You', approvalId ? clip(approvalId, 100) : null, path || null,
        'nextStep' in p ? this.take(p.nextStep, 'step', true) || null : row.next_step || null, 'nextDate' in p ? String(p.nextDate || '') || null : row.next_date || null, this.take(note, 'notes', true) || null, now());
    });
    if (!quiet) this.emit({ change: 'crm' });
    return { deal: this.getDeal(dealId), step: this.stepOut(this.db.get('SELECT * FROM m_sales_steps WHERE id = ?', id), st) };
  }
  /** A step's file path as kept (a path in Files, never one that climbs out of it), or a refusal. */
  stepFile(file) {
    const path = this.take(file, 'file', true);
    if (path && (/(^|[\\/])\.\.([\\/]|$)/.test(path) || /[\u0000-\u001f]/.test(path) || /^([a-z]:|[\\/])/i.test(path))) throw fieldBad('That file path is not one in your Files.', 'file');
    return path;
  }
  /** Since when the deal is in its stage: the day of its last stage move (YYYY-MM-DD, as written), else the day it was
   *  added in the owner's zone. { day, stepId } (stepId null when it never moved). */
  stageSince(dealId) {
    const s = this.db.get("SELECT id, at FROM m_sales_steps WHERE deal_id = ? AND kind = 'stage' ORDER BY at DESC, created DESC LIMIT 1", dealId);
    if (s) return { day: s.at, stepId: s.id };
    const d = this.db.get('SELECT created FROM m_sales_deals WHERE id = ?', dealId); const t = Date.parse(d?.created || '');
    return { day: isNaN(t) ? todayIn(this.timeZone(), this.clock()) : todayIn(this.timeZone(), new Date(t)), stepId: null };
  }

  // ---- key terms of a paper (migration 11): only ones whose quote the desk found in the file; kept by the owner's press
  termOut(r) { return r ? { id: r.id, dealId: r.deal_id, file: r.file_path, term: r.term, value: r.value || '', quote: r.quote, place: r.place || '', quoteOnly: !r.value, state: r.state, created: r.created, decided: r.decided || null } : null; }
  /** Terms of a deal (one file, or all), in the order read. */
  terms(dealId, file = '') {
    const rows = file ? this.db.all('SELECT * FROM m_sales_paper_terms WHERE deal_id = ? AND file_path = ? ORDER BY created, rowid', dealId, file) : this.db.all('SELECT * FROM m_sales_paper_terms WHERE deal_id = ? ORDER BY created, rowid', dealId);
    return rows.map(r => this.termOut(r));
  }
  /** A new read of one paper: its waiting terms are replaced; kept and dropped ones stay, and one with the same term and quote is not added again. */
  putTerms(dealId, file, list = []) {
    if (!this.db.get('SELECT id FROM m_sales_deals WHERE id = ?', dealId)) throw bad('That deal is not in the CRM.', { status: 404 });
    const path = this.stepFile(file); if (!path) throw fieldBad('Say which paper.', 'file');
    const t = now();
    this.db.transaction(() => {
      this.db.run("DELETE FROM m_sales_paper_terms WHERE deal_id = ? AND file_path = ? AND state = 'waiting'", dealId, path);
      const had = new Set(this.terms(dealId, path).map(x => `${x.term.toLowerCase()}|${x.quote}`));
      for (const x of list) {
        const term = clip(x.term, 80); const quote = String(x.quote || '').trim().slice(0, LIMITS.quote);
        if (!term || !quote || had.has(`${term.toLowerCase()}|${quote}`)) continue; had.add(`${term.toLowerCase()}|${quote}`);
        this.db.run('INSERT INTO m_sales_paper_terms (id, deal_id, file_path, term, value, quote, place, state, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', rid('pt_'), dealId, path, term, clip(x.value, 300) || null, quote, clip(x.place, 60) || null, 'waiting', t);
      }
    });
    this.emit({ change: 'crm' });
    return this.terms(dealId, path);
  }
  /** The owner's Keep or Drop of one waiting term. */
  decideTerm(id, state) {
    const r = this.db.get('SELECT * FROM m_sales_paper_terms WHERE id = ?', id); if (!r) throw bad('That term is gone.', { status: 404 });
    if (r.state !== 'waiting') throw bad(`You already answered it (${r.state}).`, { status: 409 });
    this.db.run('UPDATE m_sales_paper_terms SET state = ?, decided = ? WHERE id = ?', state, now(), id);
    this.emit({ change: 'crm' });
    return this.termOut(this.db.get('SELECT * FROM m_sales_paper_terms WHERE id = ?', id));
  }
  /** A deal's history, newest first. */
  steps(dealId) { return this.db.all('SELECT * FROM m_sales_steps WHERE deal_id = ? ORDER BY at DESC, created DESC', dealId).map(r => this.stepOut(r)); }
  /** Every stage move on or after a day (YYYY-MM-DD in the owner's zone), newest first, with the deal and company names. */
  stepsSince(day) {
    return this.db.all('SELECT s.*, d.title AS deal_title, c.name AS company_name FROM m_sales_steps s LEFT JOIN m_sales_deals d ON d.id = s.deal_id LEFT JOIN m_sales_companies c ON c.id = d.company_id WHERE s.at >= ? ORDER BY s.at DESC, s.created DESC', String(day || ''))
      .map(r => ({ ...this.stepOut(r), dealTitle: r.deal_title || '', companyName: r.company_name || '' }));
  }

  // ---- CSV in: the columns guessed and shown, a preview that saves nothing (the same work, rolled back), then saved in parts
  /**
   * { header, headings, columns, rows } of a file: CSV text, or the rows of cells a spreadsheet gave. A file with more
   * than IMPORT_ROWS rows is refused with both numbers: nothing is cut quietly.
   */
  readFile(file, columns = null) {
    const rows = Array.isArray(file) ? file.map(r => (Array.isArray(r) ? r : []).map(c => (c == null ? '' : String(c)))).filter(r => r.some(x => x.trim() !== '')) : parseCsv(file);
    if (!rows.length) throw bad('The file is empty.');
    const g = guessColumns(rows);
    const cols = columns ? checkMapping(columns, g.headings.length) : g.columns;
    const body = rows.slice(g.header ? 1 : 0);
    if (body.length > IMPORT_ROWS) { const n = (x) => { try { return x.toLocaleString(this.locale() || undefined); } catch { return x.toLocaleString(); } }; throw bad(`This file has ${n(body.length)} rows. One import takes at most ${n(IMPORT_ROWS)} rows. Split it into files of ${n(IMPORT_ROWS)} rows or fewer and import each one.`, { status: 413 }); }
    return { header: g.header, headings: g.headings, columns: cols, guessed: g.columns, body };
  }
  /** One file row through the merge rules. Returns what happens to it in words the page shows. */
  importRow(v, { from, at, track, into }) {
    const warn = []; const notes = v.notes ? [v.notes] : [];
    const keep = (field, word) => { notes.push(`${word} as given: ${v[field]}`); v[field] = ''; };
    if (v.email && !okMail(v.email)) { warn.push(`The mail address "${v.email}" does not look right: it is kept in the notes.`); keep('email', 'Mail address'); }
    if (v.phone && !okPhone(v.phone)) { warn.push(`"${v.phone}" does not look like a phone number: it is kept in the notes.`); keep('phone', 'Phone'); }
    if (v.site && !siteHost(v.site)) { warn.push(`"${v.site}" does not look like a site address: it is kept in the notes.`); keep('site', 'Site'); }
    for (const [f, w] of [['role', 'Role'], ['city', 'City'], ['phone', 'Phone']]) if (v[f].length > LIMITS[f]) { warn.push(`The ${w.toLowerCase()} is longer than ${LIMITS[f]} characters: it is kept in the notes.`); keep(f, w); }
    if (v.company.length > LIMITS.company) return { action: 'skip', why: `the company name is longer than ${LIMITS.company} characters` };
    if (v.name.length > LIMITS.name) return { action: 'skip', why: `the contact name is longer than ${LIMITS.name} characters` };
    const note = notes.join('\n').slice(0, LIMITS.notes);
    const person = !!(v.name || v.email);
    if (!v.company && !person) return { action: 'skip', why: v.phone || note ? 'no company, name or mail address to put it under' : 'nothing in this row' };
    if (!v.company && !v.email && !v.phone && !note && !v.city && !v.role) return { action: 'skip', why: 'only a name, nothing else to save' };
    let co = null; let near = null;
    if (v.company) {
      const bare = !person && !v.site && !v.phone && !note && !v.city;
      if (bare && !into && !this.matchCompany({ name: v.company, host: '' })) return { action: 'skip', why: 'only a company name, nothing else to save' };
      if (!into) { const m = this.matchCompany({ name: v.company, host: siteHost(v.site) }, { near: true }); if (m?.kind === 'near') near = { id: m.row.id, name: m.row.name }; }
      co = this.upsertCompany({ name: v.company, site: v.site, city: v.city, phone: person ? '' : v.phone, notes: person ? '' : note, customer: true }, { from, at, track, into });
    }
    let ct = null;
    if (person) ct = this.upsertContact({ name: v.name, email: v.email, phone: v.phone, role: v.role, city: co ? '' : v.city, notes: note, companyId: co?.id || null }, { from, at, track });
    const parts = [co, ct].filter(Boolean);
    const action = parts.some(p => p.isNew) ? 'new' : parts.some(p => p.filled.length) ? 'merge' : 'same';
    const kept = [];   // a merge keeps what the CRM has; a different value in the file is said, not dropped quietly
    if (co?.merged && v.company && nameKey(co.name) !== nameKey(v.company)) kept.push(`name ${co.name} (the file says ${v.company})`);
    if (ct?.merged) for (const [f, w] of [['name', 'name'], ['phone', 'phone'], ['role', 'role']]) if (v[f] && ct[f] && (f === 'phone' ? !samePhone(v[f], ct[f]) : nameKey(v[f]) !== nameKey(ct[f]))) kept.push(`${w} ${ct[f]} (the file says ${v[f]})`);
    if (kept.length) warn.push(`Kept what you have: ${kept.join('; ')}.`);
    return { action, with: (co?.merged ? co.name : '') || (action === 'new' ? '' : ct?.name || ct?.email || ''), warn, ...(near && co?.isNew ? { near } : {}), companyId: co?.id || null };
  }
  /**
   * Run the file's rows from start to end through the merge rules. save false: everything is done inside a transaction that
   * is rolled back, so the preview says exactly what Save will do. same: { line: companyId } rows the owner said are the
   * same company as a near-same name. Returns the columns and one line per row.
   */
  importRun(csv, { fileName, columns = null, save = false, start = 0, end = Infinity, importId = null, same = {} } = {}) {
    const f = this.readFile(csv, columns); const from = fileLabel(fileName); const at = now();
    const track = { made: [], filled: [] }; const rows = [];
    const first = f.header ? 2 : 1;   // the line number in the file, as a spreadsheet shows it
    const work = () => {
      for (let i = Math.max(0, start); i < Math.min(f.body.length, end); i++) {
        const v = rowValues(f.body[i], f.columns, f.headings); const line = i + first;
        const into = same[line] && this.getCompany(same[line]) ? same[line] : null;
        rows.push({ line, ...v, ...this.importRow({ ...v }, { from, at, track, into }) });
      }
    };
    if (save) this.db.transaction(work);
    else { this.quiet = true; try { this.db.transaction(() => { work(); throw ROLLBACK; }); } catch (e) { if (e !== ROLLBACK) throw e; } finally { this.quiet = false; } }
    let id = importId;
    if (save) {
      const cnt = (a) => rows.filter(r => r.action === a).length;
      const old = id && this.db.get('SELECT * FROM m_sales_imports WHERE id = ?', id);
      if (old) {
        const c = j(old.counts, {}); const add = { added: cnt('new'), merged: cnt('merge'), already: cnt('same'), skipped: cnt('skip') };
        this.db.run('UPDATE m_sales_imports SET counts = ?, made = ?, filled = ? WHERE id = ?', JSON.stringify(Object.fromEntries(Object.keys(add).map(k => [k, (c[k] || 0) + add[k]]))), JSON.stringify([...j(old.made, []), ...track.made]), JSON.stringify([...j(old.filled, []), ...track.filled]), id);
      } else {
        id = rid('im_');
        this.db.run('INSERT INTO m_sales_imports (id, file, at, counts, made, filled) VALUES (?, ?, ?, ?, ?, ?)', id, from, at, JSON.stringify({ added: cnt('new'), merged: cnt('merge'), already: cnt('same'), skipped: cnt('skip') }), JSON.stringify(track.made), JSON.stringify(track.filled));
      }
      this.emit({ change: 'crm' });
    }
    return { header: f.header, columns: f.headings.map((heading, i) => ({ heading, field: f.columns[i], guess: f.guessed[i], example: (f.body.find(r => String(r[i] ?? '').trim()) || [])[i] || '' })), total: f.body.length, rows, from, importId: save ? id : null };
  }
  imports() {
    return this.db.all('SELECT * FROM m_sales_imports ORDER BY at DESC').map(r => { const c = j(r.counts, {}); return { id: r.id, file: r.file, at: r.at, added: c.added || 0, merged: c.merged || 0, already: c.already || 0, skipped: c.skipped || 0, rows: j(r.made, []).length }; });
  }
  /**
   * Take one import back as a set. A row it added goes, unless something else also supports it: the owner changed it since
   * (edited, a note, a deal, or a contact of his under that company), or another import, a watched list, chat or the owner
   * has it too. Those stay and are counted; on one another source has, the fields only this file gave are taken back.
   * Fields it filled in on rows that were already there are taken back (or given another source's value).
   * While another import of a file with the same name is still there, that file still supports its rows: nothing it
   * marked is taken back until the last import of that name goes.
   */
  removeImport(id) {
    const imp = this.db.get('SELECT * FROM m_sales_imports WHERE id = ?', id); if (!imp) return null;
    const removed = { companies: 0, contacts: 0 }; const kept = { companies: 0, contacts: 0 }; const shared = { companies: 0, contacts: 0 }; const later = { companies: 0, contacts: 0 }; let undone = 0;
    const twin = this.db.get('SELECT * FROM m_sales_imports WHERE id != ? AND file = ? ORDER BY at DESC', id, imp.file);
    const sameFile = !!twin;
    const changed = (r) => r && r.edited && r.edited > imp.at;
    const others = (r) => j(r.sources, []).filter(s => s.from !== imp.file);
    const key = (table) => (table === 'm_sales_companies' ? 'companies' : 'contacts');
    /** This file's mark taken off one row, and the fields only it gave taken back (or given another source's value). */
    const files = new Set(this.db.all('SELECT file FROM m_sales_imports WHERE id != ?', id).map(x => x.file));
    const unmark = (table, r, extra = []) => {
      const list = j(r.sources, []); const mine = list.find(s => s.from === imp.file); if (!mine) return 0;
      const rest = list.filter(s => s.from !== imp.file);
      // an import marks a company as a customer: that mark goes too, unless another import also gave it or the owner changed the row
      const customer = table === 'm_sales_companies' && r.customer && !changed(r) && !rest.some(s => files.has(s.from)) ? ['customer'] : [];
      const fields = [...(mine.filled || []).filter(f => f !== 'customer' && mine.gave?.[f] === r[f]), ...customer.filter(() => extra.includes('customer') || made.some(m => m.id === r.id))];
      const set = this.takeBack(table, r, mine, rest, fields); const cols = Object.keys(set);
      this.db.run(`UPDATE ${table} SET ${cols.map(c => c + ' = ?, ').join('')}sources = ?, updated = ? WHERE id = ?`, ...cols.map(c => set[c]), JSON.stringify(rest), now(), r.id);
      return fields.length;
    };
    const made = j(imp.made, []);
    this.db.transaction(() => {
      // the same file imported again still supports its rows: the import that stays takes over holding them
      if (twin) this.db.run('UPDATE m_sales_imports SET made = ?, filled = ? WHERE id = ?',
        JSON.stringify([...j(twin.made, []), ...made.filter(m => !j(twin.made, []).some(t => t.t === m.t && t.id === m.id))]),
        JSON.stringify([...j(twin.filled, []), ...j(imp.filled, []).filter(m => !j(twin.filled, []).some(t => t.t === m.t && t.id === m.id))]), twin.id);
      const one = (x) => { const table = x.t === 'co' ? 'm_sales_companies' : 'm_sales_contacts'; return { table, r: this.db.get(`SELECT * FROM ${table} WHERE id = ?`, x.id) }; };
      const owners = (table, r) => changed(r) || !!this.db.get(`SELECT 1 AS x FROM m_sales_deals WHERE ${table === 'm_sales_contacts' ? 'contact_id' : 'company_id'} = ?`, r.id)
        || (table === 'm_sales_contacts' && !!this.db.get('SELECT 1 AS x FROM m_sales_deal_people WHERE contact_id = ?', r.id));
      for (const x of [...made.filter(m => m.t === 'ct'), ...made.filter(m => m.t === 'co')]) {   // contacts first: a company left empty can go
        const { table, r } = one(x); if (!r) continue;
        if (sameFile) { later[key(table)]++; continue; }
        if (owners(table, r)) { kept[key(table)]++; continue; }
        if (others(r).length) {
          shared[key(table)]++; undone += unmark(table, r);
          // an import that also had this row now holds it: taking that one back later removes it, if nothing else has it
          for (const o of this.db.all('SELECT id, made FROM m_sales_imports WHERE id != ?', id)) {
            const om = j(o.made, []); const f = this.db.get('SELECT file FROM m_sales_imports WHERE id = ?', o.id).file;
            if (others(r).some(s => s.from === f) && !om.some(m => m.t === x.t && m.id === x.id)) this.db.run('UPDATE m_sales_imports SET made = ? WHERE id = ?', JSON.stringify([...om, { t: x.t, id: x.id }]), o.id);
          }
          continue;
        }
        if (table === 'm_sales_companies' && this.db.get('SELECT 1 AS x FROM m_sales_contacts WHERE company_id = ?', r.id)) { kept[key(table)]++; continue; }   // a contact that stays keeps its company
        if (table === 'm_sales_contacts') this.removeContact(r.id); else this.removeCompany(r.id);
        removed[key(table)]++;
      }
      if (!sameFile) for (const x of j(imp.filled, [])) { const { table, r } = one(x); if (r) undone += unmark(table, r, x.fields || []); }
      this.db.run('DELETE FROM m_sales_imports WHERE id = ?', id);
      this.syncBuyers();
    });
    this.emit({ change: 'crm' });
    return { file: imp.file, removed, kept, shared, later, undone };
  }

  // ---- CSV out: a byte-order mark first, so spreadsheet programs read every script right; every column
  exportCsv(what) {
    const day = (iso) => (iso ? todayIn(this.timeZone(), new Date(iso)) : '');
    const srcs = (l) => l.map(s => `${s.from} (${day(s.at)})${s.goneAt ? `, no longer on it since ${day(s.goneAt)}` : ''}`).join('; ');
    const cos = Object.fromEntries(this.companies().map(c => [c.id, c.name]));
    const BOM = '﻿';
    if (what === 'companies') return BOM + toCsv([['Name', 'Site', 'Phone', 'City', 'Customer', 'Notes', 'Sources', 'Not checked', 'Added'], ...this.companies().map(c => [c.name, c.site, c.phone, c.city, c.customer ? 'yes' : 'no', c.notes, srcs(c.sources), c.notChecked.join('; '), day(c.created)])]);
    if (what === 'contacts') return BOM + toCsv([['Name', 'Mail address', 'Phone', 'Role', 'Company', 'City', 'Notes', 'Sources', 'Not checked', 'Added'], ...this.contacts().map(c => [c.name, c.email, c.phone, c.role, cos[c.companyId] || '', c.city, c.notes, srcs(c.sources), c.notChecked.join('; '), day(c.created)])]);
    if (what === 'deals') return BOM + toCsv([['Title', 'Company', 'Contact', 'Stage', 'Value', 'Currency', 'Close date', 'Next step', 'Next date', 'Notes', 'Added'], ...this.deals().map(d => [d.title, d.companyName, d.contactName, d.stageLabel, d.value == null ? '' : d.value / 100, d.currency, d.closeDate, d.nextStep, d.nextDate, d.notes, day(d.created)])]);
    throw bad('Export contacts, companies or deals.');
  }
}
