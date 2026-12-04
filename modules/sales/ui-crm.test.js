// The CRM tabs on the real page kit in a small fake page: an empty list or a short import preview never prints "null";
// a deal moved with the keyboard keeps the focus through the repaint the change event brings; a long name is not cut by
// the input; a lane total never leaves out a deal in another currency; the import says its row limit up front.
import test from 'node:test'; import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

const { document, window } = parseHTML('<!doctype html><html><body><div id="toasts"></div><div id="modal" hidden></div><main id="pane"></main></body></html>');
globalThis.document = document; globalThis.Node = window.Node; globalThis.Event = window.Event; globalThis.location = { hash: '#/sales' };
// the small fake page has no focus: a focused element is kept here, and lost when it leaves the page, as in a browser
let focused = null;
window.HTMLElement.prototype.focus = function () { focused = this; };
Object.defineProperty(document, 'activeElement', { get: () => (focused && focused.isConnected ? focused : document.body) });
const kit = await import('../../app/ui/kit.js');
const { mountCrm } = await import('./ui-crm.js');
const tick = () => new Promise(r => setTimeout(r, 5));

function page(data, routes = {}) {
  const pane = document.createElement('div'); document.body.append(pane);
  const calls = [];
  const api = async (p, o = {}) => { calls.push({ p, o }); if (routes[p]) return structuredClone(await routes[p](o)); if (p === 'm/sales/crm') return structuredClone(data()); return {}; };
  kit.setPrefs({ locale: 'en-IN', currency: 'INR', timeZone: 'Asia/Kolkata' });
  const ui = { ...kit, api, toast: () => {}, state: { settings: { locale: 'en-IN' } }, plainError: (e) => e.message };
  return { pane, calls, crm: mountCrm(pane, ui) };
}
const base = (over = {}) => ({ companies: [], contacts: [], deals: [], stages: ['new', 'contacted', 'replied', 'meeting', 'won', 'lost'].map(id => ({ id, label: id[0].toUpperCase() + id.slice(1) })), imports: [], currency: 'INR', lawful: 'You are responsible for contacting people lawfully.', ...over });

test('an empty Contacts or Companies tab shows its words and never the word "null"', async () => {
  const { pane, crm } = page(() => base());
  crm.show('contacts'); await tick();
  assert.match(pane.textContent, /No contacts yet/); assert.doesNotMatch(pane.textContent, /\bnull\b|undefined/);
  crm.show('companies'); await tick();
  assert.match(pane.textContent, /No companies yet/); assert.doesNotMatch(pane.textContent, /\bnull\b|undefined/);
});

test('a deal moved with the right arrow keeps the focus after the change event repaints the board, so a second press moves it again', async () => {
  let stage = 'new';
  const deal = () => ({ id: 'd1', title: 'Big order', stage, stageLabel: stage, value: 100000, currency: 'INR', closeDate: '', nextStep: '', nextDate: '', companyName: '', contactName: '' });
  const { pane, crm, calls } = page(() => base({ deals: [deal()] }), { 'm/sales/crm/deals/d1': (o) => { stage = o.body.stage; return { deal: deal() }; } });
  crm.show('deals'); await tick();
  const key = (el) => el.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'ArrowRight' }));
  let card = pane.querySelector('[data-deal="d1"]'); card.focus(); key(card); await tick();
  await crm.refresh(); await tick();   // the 'sales' change event repaints once more
  card = pane.querySelector('[data-deal="d1"]');
  assert.equal(document.activeElement, card, 'the moved card has the focus');
  key(document.activeElement); await tick(); await crm.refresh(); await tick();
  assert.deepEqual(calls.filter(c => c.p === 'm/sales/crm/deals/d1').map(c => c.o.body.stage), ['contacted', 'replied']);
});

test('a lane total covers every deal: one sum per currency, the owner\'s first', async () => {
  const d = (id, value, currency) => ({ id, title: id, stage: 'new', stageLabel: 'New', value, currency, closeDate: '', nextStep: '', nextDate: '', companyName: '', contactName: '' });
  const { pane, crm } = page(() => base({ deals: [d('a', 100000, 'INR'), d('b', 155100, 'JPY'), d('c', 50000, 'INR')] }));
  crm.show('deals'); await tick();
  const head = pane.querySelector('.lane header').textContent;
  assert.match(head, /3 · ₹1,500 \+ (JP)?¥1,551/);
});

test('a currency with no smaller unit shows whole units: a yen deal of 50.5 reads ¥51 on the card and in the lane, never 50.50', async () => {
  const d = { id: 'y', title: 'Yen half', stage: 'new', stageLabel: 'New', value: 5050, currency: 'JPY', closeDate: '', nextStep: '', nextDate: '', companyName: '', contactName: '' };
  const { pane, crm } = page(() => base({ deals: [d] }));
  crm.show('deals'); await tick();
  const card = pane.querySelector('[data-deal="y"]').textContent; const head = pane.querySelector('.lane header').textContent;
  assert.match(card, /¥51/); assert.match(head, /¥51/);
  assert.doesNotMatch(card + head, /50\.5/);
});

test('the name boxes do not cut a long name: the desk refuses it with the reason instead', async () => {
  const { pane, crm } = page(() => base());
  crm.show('contacts'); await tick();
  [...pane.querySelectorAll('button')].find(b => b.textContent === 'Add contact').click(); await tick();
  const inputs = [...document.querySelectorAll('#modal input')];
  assert.ok(inputs.length > 2); assert.ok(inputs.every(i => !i.hasAttribute('maxlength')), 'no box cuts what is typed');
  document.querySelector('#modal').hidden = true;
});

test('the import box says its limit, and a short preview ends with no stray "null"', async () => {
  const preview = { header: true, columns: [{ heading: 'Company', field: 'company', example: 'Mehta' }], fields: [{ id: 'company', label: 'Company' }], total: 1, rows: [{ line: 2, company: 'Mehta', name: '', email: '', phone: '', action: 'new', with: '', warn: [] }], counts: { added: 1, merged: 0, already: 0, skipped: [] } };
  const { pane, crm } = page(() => base({ companies: [] }), { 'm/sales/crm/import/preview': () => preview });
  crm.show('companies'); await tick();
  [...pane.querySelectorAll('button')].find(b => b.textContent === 'Import customers').click(); await tick();
  const modal = document.querySelector('#modal');
  assert.match(modal.textContent, /A CSV file or an \.xlsx workbook \(its first sheet\), up to 5,000 rows and 4 MB/);
  const file = modal.querySelector('input[type=file]');
  Object.defineProperty(file, 'files', { value: [{ name: 'a.csv', size: 20, text: async () => 'Company\nMehta\n' }] });
  file.dispatchEvent(new window.Event('change')); await tick(); await tick();
  assert.match(modal.textContent, /1 row: 1 new/); assert.doesNotMatch(modal.textContent, /\bnull\b/);
});

// ---------------- the Companies tab (ui-companies.js): board, filters, this week, the company page
const co = await import('./ui-companies.js');
const crmJs = await import('./crm.js');
const missing = () => { throw Object.assign(new Error('That module is off or has no such route.'), { status: 404 }); };
const ID_ON_SCREEN = /\b(?:ct|co|dl|nt|im|tm|st|sg|nw|ml|rep)_[a-z0-9]{6,}|T\d\d:\d\d:\d\d|\bnull\b|undefined|\[object/;
const team = [{ id: 'tm_you0001', name: 'You', you: true, words: 'You' }, { id: 'tm_priya001', name: 'Priya', role: 'Sales head', words: 'Priya (Sales head)' }];
const coRow = (id, name, kinds, over = {}) => ({ id, name, site: '', host: '', city: '', country: '', customer: kinds.includes('buyer'), kinds, ownerId: null, ourPerson: '', follow: false, briefId: null, notes: '', sources: [], notChecked: [], ...over });
const eng = (id, companyId, stage, over = {}) => ({ id, title: id, track: 'engagement', companyId, companyName: '', contactName: '', stage, stageLabel: co.ENGAGEMENT.find(s => s.id === stage).label, open: !['closed_lost', 'closed_ended'].includes(stage), value: null, currency: 'INR', nextStep: '', nextDate: '', due: '', updated: '2026-12-01T10:00:00Z', ...over });

test('the screen\'s kind words, engagement stages and people sentence are the records\' own', async () => {
  assert.equal(co.PEOPLE_WORDS, (await import('./people-find.js')).PEOPLE_RULE);
  assert.deepEqual(co.KIND_WORDS, crmJs.KIND_WORDS); assert.deepEqual(co.KINDS, crmJs.KINDS);
  assert.deepEqual(co.ENGAGEMENT, crmJs.ENGAGEMENT_STAGES);
});

test('"this week" starts on Monday in the owner\'s zone, not in UTC', () => {
  const at = new Date('2026-12-06T20:00:00Z');   // Sunday evening in UTC, already Monday 7 Dec in India
  assert.deepEqual(co.weekOfZone('Asia/Kolkata', at), { today: '2026-12-07', monday: '2026-12-07', sunday: '2026-12-13' });
  assert.deepEqual(co.weekOfZone('America/Los_Angeles', at), { today: '2026-12-06', monday: '2026-11-30', sunday: '2026-12-06' });
  assert.equal(co.zoneStartIso('2026-12-07', 'Asia/Kolkata'), '2026-12-06T18:30:00.000Z');
  const w = co.weekItems({ steps: [{ at: '2026-12-06' }, { at: '2026-12-07' }], news: [{ readAt: '2026-12-06T18:00:00.000Z' }, { readAt: '2026-12-06T19:00:00.000Z' }],
    deals: [eng('a', 'c1', 'nda', { nextDate: '2026-12-13' }), eng('b', 'c1', 'nda', { nextDate: '2026-12-14' }), eng('c', 'c1', 'closed_lost', { nextDate: '2026-12-08' })] },
  { monday: '2026-12-07', sunday: '2026-12-13', mondayAt: co.zoneStartIso('2026-12-07', 'Asia/Kolkata') });
  assert.equal(w.moves.length, 1); assert.equal(w.news.length, 1); assert.deepEqual(w.due.map(d => d.id), ['a']);
});

test('the board puts a company with an NDA engagement in the NDA lane; the seller filter hides buyers', async () => {
  const companies = [coRow('co_acme0001', 'Acme Tools', ['buyer', 'partner'], { ownerId: 'tm_priya001', ourPerson: 'Priya (Sales head)' }), coRow('co_kest0001', 'Kestrel Steel', ['seller']), coRow('co_none0001', 'Quiet Ltd', [])];
  const deals = [eng('dl_a000001', 'co_acme0001', 'first_talk'), eng('dl_a000002', 'co_acme0001', 'nda', { nextStep: 'Send NDA', nextDate: '2026-12-10', contactName: 'Ravi Kumar' }), eng('dl_k000001', 'co_kest0001', 'proposal')];
  const rows = co.companyRows({ companies, deals, contacts: [], news: [] }, {});
  assert.deepEqual(rows.map(r => [r.company.name, r.stage]), [['Acme Tools', 'nda'], ['Kestrel Steel', 'proposal'], ['Quiet Ltd', '']]);
  assert.deepEqual(co.companyRows({ companies, deals }, { kind: 'seller' }).map(r => r.company.name), ['Kestrel Steel']);
  assert.deepEqual(co.companyRows({ companies, deals }, { person: 'tm_priya001' }).map(r => r.company.name), ['Acme Tools']);
  assert.deepEqual(co.companyRows({ companies, deals }, { stage: 'none' }).map(r => r.company.name), ['Quiet Ltd']);
  const { pane, crm } = page(() => base({ companies, deals, team, engagementStages: co.ENGAGEMENT }), { 'm/sales/crm/news': () => ({ news: [] }), 'm/sales/crm/suggestions': () => ({ suggestions: [] }) });
  crm.show('companies'); await tick(); await tick();
  const lane = (id) => [...pane.querySelectorAll(`.coboard [data-stage="${id}"] .cocard`)].map(c => c.dataset.company);
  assert.deepEqual(lane('nda'), ['Acme Tools']); assert.deepEqual(lane('none'), ['Quiet Ltd']); assert.deepEqual(lane('proposal'), ['Kestrel Steel']);
  assert.match(pane.textContent, /Buyer \(customer\)/); assert.match(pane.textContent, /Send NDA/);
  assert.doesNotMatch(pane.textContent, ID_ON_SCREEN);
  const pickIn = (sel, v) => { Object.defineProperty(sel, 'value', { value: v, configurable: true }); sel.dispatchEvent(new window.Event('change')); };
  pickIn(pane.querySelector('select[aria-label="Kind"]'), 'seller'); await tick();
  assert.deepEqual([...pane.querySelectorAll('.cocard')].map(c => c.dataset.company), ['Kestrel Steel']);
  pickIn(pane.querySelector('select[aria-label="Kind"]'), ''); await tick();
});

test('the company page: suggestions with page, read day and quote under the people sentence; Keep answers back; a missing file and a missing route are said in words', async () => {
  const c = coRow('co_acme0001', 'Acme Tools', ['buyer'], { site: 'https://acmetools.example', host: 'acmetools.example' });
  const deal = eng('dl_a000002', 'co_acme0001', 'nda', { title: 'Acme partnership' });
  const routes = {
    'm/sales/crm/news': missing, 'm/sales/crm/suggestions': () => ({ suggestions: [] }), 'm/sales/crm/papers/templates': () => ({ templates: [], noTemplate: 'No template yet. Put your own NDA in Files › templates.', draftLine: '' }),
    'm/sales/crm/companies/co_acme0001/page': () => ({ company: c, deals: [deal], notes: [], history: [],
      contacts: [{ id: 'ct_mail0001', name: 'Asha N', email: 'asha@acmetools.example', role: '', phone: '', companyId: c.id, sources: [{ from: 'from mail', at: '2026-12-04T05:00:00Z' }] }] }),
    'm/sales/crm/suggestions?companyId=co_acme0001&status=waiting': () => ({ suggestions: [{ id: 'sg_ravi0001', companyId: c.id, kind: 'contact', data: { name: 'Ravi Kumar', role: 'CFO' }, url: 'https://acmetools.example/team', readAt: '2026-12-03T06:00:00Z', quote: 'Ravi Kumar, CFO', status: 'waiting' }] }),
    'm/sales/crm/deals/dl_a000002/steps': () => ({ steps: [{ from: 'first_talk', fromLabel: 'First talk', to: 'nda', toLabel: 'NDA', at: '2026-12-02', by: 'Priya (Sales head)', file: 'deals/Acme-Tools/NDA-Acme-Tools-DRAFT.docx', fileGone: true }] }),
    'm/sales/crm/companies/co_acme0001/news': () => ({ news: [] }),
    'm/sales/crm/companies/co_acme0001/mail': missing,
    'm/sales/crm/suggestions/sg_ravi0001/keep': () => ({ suggestion: { status: 'kept' }, contact: { name: 'Ravi Kumar' } }),
  };
  const { pane, crm, calls } = page(() => base({ companies: [c], deals: [deal], team, engagementStages: co.ENGAGEMENT }), routes);
  crm.show('companies'); await tick();
  pane.querySelector('.cocard').click(); await tick(); await tick();
  const text = pane.textContent;
  assert.match(text, /People are found only on public pages/); assert.match(text, /Ravi Kumar, CFO/); assert.match(text, /acmetools\.example\/team/); assert.match(text, /read 3 Dec 2026/);
  assert.match(text, /NDA-Acme-Tools-DRAFT\.docx: file moved or deleted/); assert.match(text, /by Priya \(Sales head\)/);
  assert.match(text, /Added from mail/); assert.match(text, /Mail for a company is not available yet/);
  assert.match(text, /Your team list is names only\. They do not get access to this desk\./);
  assert.match(text, /Research this company/);
  assert.doesNotMatch(text, ID_ON_SCREEN);
  [...pane.querySelectorAll('button')].find(b => b.textContent === 'Keep').click(); await tick(); await tick();
  assert.ok(calls.some(x => x.p === 'm/sales/crm/suggestions/sg_ravi0001/keep'));
  // a move with no template: the dialog says where to put one, and offers no ready-made text
  [...pane.querySelectorAll('button')].find(b => b.textContent === 'Move stage').click(); await tick(); await tick();
  assert.match(document.querySelector('#modal').textContent, /No template yet\. Put your own NDA in Files › templates\./);
  document.querySelector('#modal').hidden = true;
});
