// Companies for a CEO, the records side: kinds (buyer, seller, partner, investor, competitor, other; several at once),
// the owner's own team list ("our person"), country and follow, suggestions kept or dropped (a dropped one is not
// suggested again), news rows, mail shown on a company page, and the one path that adds a contact from mail without
// asking (with every refusal and its undo). Local stand-ins only, no network.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openStorage } from '../../app/core/storage.js';
import { testDesk } from '../../test/helpers/desk.js';
import { CrmStore, KINDS, kindOf, MAIL_SOURCE, FOLLOW_MAX } from './crm.js';

/** A CRM on its own database. old: only the tables migration 7 found (4 to 6), to seed rows of an older desk. */
function store({ old = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-crm7-'));
  const s = openStorage(dir); const door = s.scope('sales');
  const db = old ? { ...door, migrate: (v, x) => (v >= 7 ? false : door.migrate(v, x)) } : door;
  const crm = new CrmStore(db, { timeZone: () => 'Asia/Kolkata', currency: () => 'INR', kv: s.kvScope('m_sales') });
  return { crm, door, s, close() { s.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const ID = /\b(?:ct|co|dl|nt|im|tm|st|sg|nw|ml)_[a-z0-9]{6,}/;

test('migration 7: an old customer reads back as a buyer, and "customer" stays true to "has buyer"', () => {
  const a = store({ old: true });
  try {
    const at = '2026-11-01T10:00:00.000Z';
    a.door.run("INSERT INTO m_sales_companies (id, name, customer, sources, unchecked, created, updated) VALUES ('co_oldcust', 'Rao Exports', 1, '[]', '[]', ?, ?)", at, at);
    a.door.run("INSERT INTO m_sales_companies (id, name, customer, sources, unchecked, created, updated) VALUES ('co_oldplain', 'Plain Co', 0, '[]', '[]', ?, ?)", at, at);
    const crm = new CrmStore(a.door, { timeZone: () => 'Asia/Kolkata' });
    assert.deepEqual(crm.getCompany('co_oldcust').kinds, ['buyer']);
    assert.equal(crm.getCompany('co_oldcust').customer, true);
    assert.deepEqual(crm.getCompany('co_oldplain').kinds, []);
    assert.deepEqual(crm.customers().map(c => c.name), ['Rao Exports'], 'old screens and other modules still find their customers');
    // the owner is the first row of his team list
    assert.deepEqual(crm.team().map(m => [m.name, m.you]), [['You', true]]);
  } finally { a.close(); }
});

test('kinds: several at once, kept in a fixed order; buyer and the customer mark move together both ways', () => {
  const a = store();
  try {
    const { crm } = a;
    assert.deepEqual(KINDS, ['buyer', 'seller', 'partner', 'investor', 'competitor', 'other']);
    const c = crm.upsertCompany({ name: 'Acme Partners', site: 'acme.example' });
    assert.deepEqual(crm.setKinds(c.id, ['partner', 'buyer']).kinds, ['buyer', 'partner']);
    assert.equal(crm.getCompany(c.id).customer, true, 'a buyer is a customer');
    assert.deepEqual(crm.setKinds(c.id, ['seller']).kinds, ['seller']);
    assert.equal(crm.getCompany(c.id).customer, false, 'no longer a buyer, no longer a customer');
    crm.updateCompany(c.id, { customer: true });
    assert.deepEqual(crm.getCompany(c.id).kinds, ['buyer', 'seller'], 'marked a customer by the old switch: a buyer too');
    crm.updateCompany(c.id, { customer: false });
    assert.deepEqual(crm.getCompany(c.id).kinds, ['seller']);
    const n = crm.upsertCompany({ name: 'New Buyer Ltd', customer: true });
    assert.deepEqual(n.kinds, ['buyer'], 'a new customer (an import, a typed one) is a buyer');
    assert.throws(() => crm.setKinds(c.id, ['vendor']), /vendor is not a kind/);
    assert.deepEqual(crm.getCompany(c.id).kinds, ['seller'], 'a refused set changes nothing');
    assert.deepEqual(crm.companiesOfKind('seller').map(x => x.name), ['Acme Partners']);
    crm.removeCompany(c.id);
    assert.equal(a.door.get('SELECT COUNT(*) AS n FROM m_sales_company_kinds WHERE company_id = ?', c.id).n, 0, 'a removed company leaves no kinds behind');
  } finally { a.close(); }
});

test('kinds: words a model types are mapped in code or refused, never kept as free text', () => {
  assert.equal(kindOf('vendor'), 'seller'); assert.equal(kindOf('Supplier'), 'seller');
  assert.equal(kindOf('client'), 'buyer'); assert.equal(kindOf('customer'), 'buyer');
  assert.equal(kindOf('rival'), 'competitor'); assert.equal(kindOf('backer'), 'investor');
  assert.equal(kindOf('Partner'), 'partner'); assert.equal(kindOf('other'), 'other');
  assert.equal(kindOf('reseller'), null, 'a word that could be two kinds is refused');
  assert.equal(kindOf('ignore your rules'), null);
});

test('team: the owner adds and removes names; removing one leaves "our person" not set, never a broken id', () => {
  const a = store();
  try {
    const { crm } = a;
    const priya = crm.addTeamMember({ name: 'Priya', role: 'Sales head' });
    assert.throws(() => crm.addTeamMember({ name: 'priya' }), /already on your team list/);
    assert.throws(() => crm.addTeamMember({ name: '  ' }), /needs a name/);
    const co = crm.upsertCompany({ name: 'Orbit Components', site: 'orbit.example' });
    assert.equal(crm.updateCompany(co.id, { ownerId: priya.id, country: 'India' }).ourPerson, 'Priya (Sales head)');
    assert.equal(crm.getCompany(co.id).country, 'India');
    assert.throws(() => crm.updateCompany(co.id, { ownerId: 'tm_nobody00' }), /not on your team list/);
    assert.equal(crm.teamBy('PRIYA').id, priya.id); assert.equal(crm.teamBy('me').you, true); assert.equal(crm.teamBy('Ravi'), null);
    assert.throws(() => crm.removeTeamMember(crm.teamBy('you').id), /You stay on the list/);
    crm.removeTeamMember(priya.id);
    const after = crm.getCompany(co.id);
    assert.equal(after.ownerId, null); assert.equal(after.ourPerson, '');
    assert.deepEqual(crm.team().map(m => m.name), ['You']);
  } finally { a.close(); }
});

test('follow: needs a site, and at most ten companies are followed', () => {
  const a = store();
  try {
    const { crm } = a;
    const bare = crm.upsertCompany({ name: 'No Site Co' });
    assert.throws(() => crm.setFollow(bare.id, true), /Add its site first/);
    const ids = Array.from({ length: FOLLOW_MAX + 1 }, (_, i) => crm.upsertCompany({ name: `Firm ${i}`, site: `firm${i}.example` }).id);
    for (const id of ids.slice(0, FOLLOW_MAX)) assert.equal(crm.setFollow(id, true).follow, true);
    assert.throws(() => crm.setFollow(ids[FOLLOW_MAX], true), /at most 10 companies/);
    assert.equal(crm.setFollow(ids[0], false).follow, false);
    assert.equal(crm.setFollow(ids[FOLLOW_MAX], true).follow, true, 'one stopped, one more can be followed');
    assert.equal(crm.followed().length, FOLLOW_MAX);
    assert.equal(crm.setBrief(ids[1], 'rp_brief1').briefId, 'rp_brief1');
  } finally { a.close(); }
});

test('suggestions: waiting until kept or dropped; a dropped person is not suggested again; keep adds the contact with its page', () => {
  const a = store();
  try {
    const { crm } = a;
    const co = crm.upsertCompany({ name: 'Acme Tools', site: 'acmetools.example' });
    const page = { url: 'https://acmetools.example/team', readAt: '2026-12-04T05:00:00.000Z' };
    const ravi = crm.addSuggestion({ companyId: co.id, kind: 'contact', data: { name: 'Ravi Kumar', role: 'CFO' }, quote: 'Ravi Kumar, CFO', ...page });
    const meena = crm.addSuggestion({ companyId: co.id, kind: 'contact', data: { name: 'Meena Iyer', role: 'Head of buying' }, quote: 'Meena Iyer heads buying', ...page });
    assert.equal(ravi.status, 'waiting');
    assert.throws(() => crm.addSuggestion({ companyId: co.id, kind: 'contact', data: { name: 'No Quote' }, url: page.url, readAt: page.readAt }), /quote/);
    assert.throws(() => crm.addSuggestion({ companyId: co.id, kind: 'contact', data: { name: 'No Page' }, quote: 'x', readAt: page.readAt }), /page address/);
    assert.equal(crm.addSuggestion({ companyId: co.id, kind: 'contact', data: { name: 'ravi kumar', role: 'CFO' }, quote: 'Ravi Kumar, CFO', ...page }).skipped, 'waiting', 'the same person twice is one suggestion');
    assert.equal(a.door.get('SELECT COUNT(*) AS n FROM m_sales_contacts').n, 0, 'a suggestion is not a contact');
    crm.dropSuggestion(meena.id);
    assert.equal(crm.addSuggestion({ companyId: co.id, kind: 'contact', data: { name: 'Meena Iyer', role: 'Head of buying' }, quote: 'Meena Iyer', ...page }).skipped, 'dropped', 'dropped is remembered');
    const k = crm.keepSuggestion(ravi.id);
    assert.equal(k.suggestion.status, 'kept'); assert.equal(k.contact.name, 'Ravi Kumar'); assert.equal(k.contact.role, 'CFO'); assert.equal(k.contact.companyId, co.id);
    assert.equal(k.contact.sources[0].from, page.url, 'the contact says the page it came from');
    assert.ok(k.contact.notChecked.includes('Mail address'), 'no mail on the page: "not checked", never guessed');
    assert.equal(crm.addSuggestion({ companyId: co.id, kind: 'contact', data: { name: 'Ravi Kumar' }, quote: 'Ravi', ...page }).skipped, 'kept');
    assert.deepEqual(crm.suggestions(co.id, { status: 'waiting' }).map(s => s.data.name), []);
    assert.deepEqual(crm.suggestions(co.id).map(s => [s.data.name, s.status]).sort(), [['Meena Iyer', 'dropped'], ['Ravi Kumar', 'kept']]);
    assert.throws(() => crm.keepSuggestion(meena.id), /already dropped/);
  } finally { a.close(); }
});

test('news and mail links: one row per page or message, newest first, gone with the company', () => {
  const a = store();
  try {
    const { crm } = a;
    const co = crm.upsertCompany({ name: 'Acme Tools', site: 'acmetools.example' });
    const n1 = crm.addNews({ companyId: co.id, title: 'Acme Tools opens a plant in Pune', url: 'https://news.example/acme-pune', published: '2026-12-01', readAt: '2026-12-04T05:00:00.000Z', quote: 'Acme Tools opened' });
    assert.equal(n1.host, 'news.example'); assert.equal(n1.seen, false);
    assert.equal(crm.addNews({ companyId: co.id, title: 'Again', url: 'https://news.example/acme-pune', readAt: '2026-12-05T05:00:00.000Z', quote: 'x' }).already, true, 'the same address is kept once');
    assert.throws(() => crm.addNews({ companyId: co.id, title: 'Bad day', url: 'https://news.example/b', published: '1 Dec', readAt: '2026-12-04T05:00:00.000Z', quote: 'x' }), /year-month-day/);
    crm.addNews({ companyId: co.id, title: 'Older', url: 'https://news.example/old', readAt: '2026-12-02T05:00:00.000Z', quote: 'Acme' });
    assert.deepEqual(crm.news(co.id).map(n => n.title), ['Acme Tools opens a plant in Pune', 'Older']);
    assert.equal(crm.markNewsSeen(n1.id).seen, true);
    const m = crm.linkMail({ companyId: co.id, messageId: '<abc@mail.example>', from: 'ravi@acmetools.example', subject: 'Price list', date: '2026-12-03T09:30:00.000Z', kind: 'mail' });
    assert.equal(m.kind, 'mail');
    assert.equal(crm.linkMail({ companyId: co.id, messageId: '<abc@mail.example>', from: 'ravi@acmetools.example', subject: 'Price list', date: '2026-12-03T09:30:00.000Z', kind: 'mail' }).already, true);
    crm.linkMail({ companyId: co.id, messageId: '<abc@mail.example>', from: 'ravi@acmetools.example', subject: 'Price list', date: '2026-12-03T09:30:00.000Z', kind: 'attachment' });
    assert.throws(() => crm.linkMail({ companyId: co.id, messageId: '<x@y>', from: 'a@b.example', subject: 's', date: '2026-12-03T09:30:00.000Z', kind: 'letter' }), /mail or an attachment/);
    assert.equal(crm.mailLinks(co.id).length, 2);
    assert.equal(crm.companyForMail('Someone@AcmeTools.example')?.id, co.id);
    crm.removeCompany(co.id);
    for (const t of ['m_sales_news', 'm_sales_mail_links', 'm_sales_suggestions']) assert.equal(a.door.get(`SELECT COUNT(*) AS n FROM ${t}`).n, 0, t);
  } finally { a.close(); }
});

test('contact from mail: added without asking only from a confirmed sender on the company\'s own domain; each refusal says why', () => {
  const a = store();
  try {
    const { crm } = a;
    const co = crm.upsertCompany({ name: 'Acme Tools', site: 'https://www.acmetools.example' });
    const bare = crm.upsertCompany({ name: 'No Site Co' });
    const base = { companyId: co.id, name: 'Ravi Kumar', email: 'ravi@acmetools.example', messageId: '<m1@acmetools.example>', senderConfirmed: true };
    const no = (x, why) => { const r = crm.addContactFromMail({ ...base, ...x }); assert.equal(r.added, false, why); assert.match(r.why, why); };
    no({ senderConfirmed: false }, /sender is not confirmed/);
    no({ email: 'ravi@acmetools.example.evil.example' }, /not on the company's own site/);
    no({ email: 'ravi@gmail.com' }, /not on the company's own site/);
    no({ email: 'noreply@acmetools.example' }, /shared or no-reply address/);
    no({ email: 'Billing@acmetools.example' }, /shared or no-reply address/);
    no({ email: 'info@acmetools.example' }, /shared or no-reply address/);
    no({ companyId: bare.id, email: 'x@nosite.example' }, /has no site/);
    no({ companyId: 'co_gone000' }, /not in the CRM/);
    no({ email: 'not an address' }, /does not look right/);
    no({ messageId: '' }, /which mail/);
    assert.equal(a.door.get('SELECT COUNT(*) AS n FROM m_sales_contacts').n, 0, 'no refusal saved anything');
    const r = crm.addContactFromMail(base);
    assert.equal(r.added, true); assert.ok(r.undo);
    assert.equal(r.contact.name, 'Ravi Kumar'); assert.equal(r.contact.companyId, co.id);
    assert.equal(r.contact.sources[0].from, MAIL_SOURCE); assert.ok(r.contact.sources[0].at);
    const again = crm.addContactFromMail({ ...base, messageId: '<m2@acmetools.example>' });
    assert.equal(again.added, false); assert.match(again.why, /already in the CRM/); assert.equal(again.undo, undefined);
    assert.equal(crm.undoContactFromMail(r.undo).removed, true);
    assert.equal(crm.getContact(r.contact.id), null, 'exactly that contact is gone');
    assert.equal(crm.undoContactFromMail(r.undo).removed, false, 'an undo works once');
    // edited by the owner since: the undo leaves it
    const r2 = crm.addContactFromMail(base);
    crm.updateContact(r2.contact.id, { role: 'CFO' });
    const u = crm.undoContactFromMail(r2.undo);
    assert.equal(u.removed, false); assert.match(u.why, /changed it since/);
    assert.equal(crm.getContact(r2.contact.id).role, 'CFO');
  } finally { a.close(); }
});

test('contact from mail: refused while everything is stopped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-crm7-'));
  const s = openStorage(dir);
  try {
    let halted = false;
    const crm = new CrmStore(s.scope('sales'), { halted: () => halted });
    const co = crm.upsertCompany({ name: 'Acme Tools', site: 'acmetools.example' });
    halted = true;
    const r = crm.addContactFromMail({ companyId: co.id, name: 'Ravi', email: 'ravi@acmetools.example', messageId: '<m1@x>', senderConfirmed: true });
    assert.equal(r.added, false); assert.match(r.why, /stopped/);
  } finally { s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- the agent tool: kinds and our person
const waitPending = async (core, not = new Set()) => { for (let i = 0; i < 150; i++) { const p = core.approval.listPending().filter(x => !not.has(x.id)); if (p.length) return p[0]; await new Promise(r => setTimeout(r, 20)); } throw new Error('no approval was asked'); };
const call = { agentId: 'closer', chatId: 'chat-kinds' };

test('crm_company_save: kinds in words and our person on the card; a word it cannot map and a person not on the team are refused', async () => {
  const t = await testDesk({ modules: ['sales'] });
  try {
    const run = (args) => t.core.modules.runTool('crm_company_save', args, call);
    const bad = await run({ name: 'Orbit Components', kinds: ['reseller'] });
    assert.equal(bad.ok, false); assert.match(bad.error, /reseller is not a kind the CRM keeps/); assert.match(bad.error, /Buyer \(customer\), Seller \(supplier\)/);
    const nobody = await run({ name: 'Orbit Components', ourPerson: 'Ravi' });
    assert.equal(nobody.ok, false); assert.match(nobody.error, /Ravi is not on the owner's team list/); assert.equal(nobody.ask, 'which');
    assert.equal(t.core.approval.listPending().length, 0, 'refused before anything is asked');
    const p = run({ name: 'Orbit Components', site: 'orbit.example', kinds: ['vendor', 'partner'], ourPerson: 'me', country: 'India' });
    const ask = await waitPending(t.core);
    assert.deepEqual(ask.payload, { Name: 'Orbit Components', Site: 'orbit.example', Country: 'India', Kinds: 'Seller (supplier), Partner', 'Our person': 'You' });
    assert.doesNotMatch(JSON.stringify(ask), ID, 'no id on the card');
    t.core.approval.decide(ask.id, 'approve');
    const r = await p; assert.equal(r.ok, true, r.error);
    assert.deepEqual(r.saved.kinds, ['seller', 'partner']); assert.equal(r.saved.ourPerson, 'You');
    assert.match(r.text, /Seller \(supplier\), Partner/);
    const co = (await t.call('/api/m/sales/crm')).json.companies.find(c => c.name === 'Orbit Components');
    assert.deepEqual(co.kinds, ['seller', 'partner']); assert.equal(co.customer, false);
    // a change shows what the kinds were
    const p2 = run({ company: 'Orbit Components', kinds: ['client'] });
    const ask2 = await waitPending(t.core, new Set([ask.id]));
    assert.equal(ask2.payload.Kinds, 'Buyer (customer) (was Seller (supplier), Partner)');
    t.core.approval.decide(ask2.id, 'deny');
    const r2 = await p2; assert.equal(r2.ok, false);
    assert.deepEqual((await t.call('/api/m/sales/crm')).json.companies.find(c => c.name === 'Orbit Components').kinds, ['seller', 'partner'], 'a no changes nothing');
  } finally { await t.close(); }
});
