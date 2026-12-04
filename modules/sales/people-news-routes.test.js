// Sales routes and tools for companies: follow makes one daily schedule (an agent's follow asks first), team, stage
// moves with history, suggestions kept or dropped, people search refusals, news run, mail on a company page, and the
// Sales door's mail path for the Mail module. A throwaway desk, no network.
import test from 'node:test'; import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';

const waitPending = async (core, n = 1) => { for (let i = 0; i < 100; i++) { const p = core.approval.listPending(); if (p.length >= n) return p; await new Promise(r => setTimeout(r, 20)); } throw new Error('no approval was asked'); };
const M = '/api/m/sales';

test('routes: follow makes one daily schedule; a company without a site is refused; the team list and a stage move with history', async () => {
  const t = await testDesk({ modules: ['sales', 'flows'] });
  try {
    t.core.settings.set('timeZone', 'Asia/Kolkata');
    const a = (await t.call(M + '/crm/companies', { body: { name: 'Acme Valves', site: 'acmevalves.in' } })).json.company;
    const b = (await t.call(M + '/crm/companies', { body: { name: 'Beta Pumps', site: 'betapumps.in' } })).json.company;
    const c = (await t.call(M + '/crm/companies', { body: { name: 'No Site Co' } })).json.company;
    const f1 = await t.call(M + `/crm/companies/${a.id}/follow`, { body: { on: true } });
    assert.equal(f1.status, 200); assert.match(f1.json.text, /once a day \(1 of 10 companies followed\)/);
    await t.call(M + `/crm/companies/${b.id}/follow`, { body: { on: true } });
    const sch = t.core.modules.api('flows').list().filter(s => s.moduleId === 'sales');
    assert.equal(sch.length, 1, 'one schedule for all followed companies'); assert.equal(sch[0].title, 'Company news');
    const f3 = await t.call(M + `/crm/companies/${c.id}/follow`, { body: { on: true } });
    assert.equal(f3.status, 400); assert.match(f3.json.error, /Add its site first/); assert.equal(f3.json.field, 'site');
    // the scheduled run: refused a second time the same day
    const api = t.core.modules.api('sales');
    const r1 = await api.runScheduled({ run: 'company-news' }, {});
    assert.match(r1.text, /Search is switched off/);
    assert.match((await api.runScheduled({ run: 'company-news' }, {})).text, /already checked today/);
    // the team list
    const m = (await t.call(M + '/crm/team', { body: { name: 'Priya', role: 'Sales head' } })).json.member;
    assert.deepEqual((await t.call(M + '/crm/team')).json.team.map(x => x.name), ['You', 'Priya']);
    // an engagement moves with a history row
    const d = (await t.call(M + '/crm/deals', { body: { companyId: a.id, track: 'engagement' } })).json.deal;
    const mv = await t.call(M + `/crm/deals/${d.id}/move`, { body: { to: 'nda', byId: m.id, file: 'workspace/deals/Acme/NDA-Acme-DRAFT.docx', nextStep: 'Send to their legal' } });
    assert.equal(mv.status, 200); assert.equal(mv.json.step.toLabel, 'NDA'); assert.equal(mv.json.step.by, 'Priya (Sales head)');
    assert.equal((await t.call(M + `/crm/deals/${d.id}/steps`)).json.steps.length, 1);
    const bad = await t.call(M + `/crm/deals/${d.id}/move`, { body: { to: 'mou', file: '../secret.txt' } });
    assert.equal(bad.status, 400); assert.equal(bad.json.field, 'file');
    assert.equal((await t.call(M + `/crm/team/${m.id}`, { method: 'DELETE' })).json.removed, true);
    const view = (await t.call(M + '/crm')).json; assert.ok(view.peopleRule.includes('nothing is saved until you press Keep')); assert.equal(view.engagementStages[1].label, 'NDA');
    // owner only
    assert.equal((await t.call(M + `/crm/companies/${a.id}/follow`, { body: { on: false }, session: false })).status, 403);
  } finally { await t.close(); }
});

test('routes: people search needs a site and Search; mail on the company page; the Sales door for Mail with its undo', async () => {
  const t = await testDesk({ modules: ['sales'] });
  try {
    const a = (await t.call(M + '/crm/companies', { body: { name: 'Acme Valves', site: 'acmevalves.in' } })).json.company;
    const crmApi = t.core.modules.api('sales');
    assert.equal(typeof crmApi.addContactFromMail, 'function'); assert.equal(typeof crmApi.linkMail, 'function');
    const ns = (await t.call(M + `/crm/companies/${(await t.call(M + '/crm/companies', { body: { name: 'Plain' } })).json.company.id}/people`, { body: {} }));
    assert.equal(ns.status, 409); assert.match(ns.json.error, /Add the site/);
    const off = await t.call(M + `/crm/companies/${a.id}/people`, { body: {} });
    assert.match(off.json.text, /Search is switched off/);
    // suggestions are made by the people search; here one is made directly through the store's own rule, as the job does
    const list0 = (await t.call(M + `/crm/suggestions?companyId=${a.id}`)).json.suggestions; assert.equal(list0.length, 0);
    assert.equal((await t.call(M + '/crm')).json.contacts.length, 0);
    const mail = { messageId: 'm1', from: 'meera.shah@acmevalves.in', subject: 'Hello', date: '2026-12-02T05:10:00.000Z', kind: 'mail' };
    assert.ok(crmApi.companyForMail('meera.shah@acmevalves.in')); assert.equal(crmApi.companyForMail('x@other.in'), null, 'no company on that domain is null, not a fault');
    crmApi.linkMail({ companyId: a.id, ...mail });
    const added = crmApi.addContactFromMail({ companyId: a.id, name: 'Meera Shah', email: mail.from, messageId: 'm1', senderConfirmed: true });
    assert.equal(added.added, true);
    const page = (await t.call(M + `/crm/companies/${a.id}/mail`)).json;
    assert.equal(page.mail.length, 1); assert.equal(page.mailOn, false);
    const back = await t.call(M + `/crm/mail-added/${added.undo}/undo`, { body: {} });
    assert.equal(back.json.removed, true);
  } finally { await t.close(); }
});

test('tools: an agent follow asks schedule.repeat first; a no changes nothing', async () => {
  const t = await testDesk({ modules: ['sales', 'flows'] });
  try {
    const a = (await t.call(M + '/crm/companies', { body: { name: 'Acme Valves', site: 'acmevalves.in' } })).json.company;
    const call = { agentId: 'scout', chatId: 'c1' };
    const p = t.core.modules.runTool('crm_news_follow', { company: 'Acme Valves' }, call);
    const [ask] = await waitPending(t.core);
    assert.equal(ask.action, 'schedule.repeat'); assert.match(ask.title, /every day at 7:40/);
    assert.deepEqual(ask.payload, { Company: 'Acme Valves (acmevalves.in)', Check: 'news once a day, at 7:40', Companies: '1 of 10' });
    t.core.approval.decide(ask.id, 'deny');
    const r = await p; assert.match(r.text || r.result?.text || JSON.stringify(r), /said no/);
    assert.equal((await t.call(M + '/crm')).json.companies.find(c => c.id === a.id).follow, false);
    const p2 = t.core.modules.runTool('crm_news_follow', { company: 'Acme Valves' }, call);
    const [ask2] = await waitPending(t.core); t.core.approval.decide(ask2.id, 'approve');
    await p2;
    assert.equal((await t.call(M + '/crm')).json.companies.find(c => c.id === a.id).follow, true);
    const pf = await t.core.modules.runTool('crm_people_find', { company: 'Nobody Ltd' }, call);
    assert.match(JSON.stringify(pf), /no company called Nobody Ltd/);
  } finally { await t.close(); }
});

test('routes: all news, steps since a day with missing files marked, the brief link, mail questions waiting, and an unknown mail domain', async () => {
  const t = await testDesk({ modules: ['sales'] });
  try {
    const fs = await import('node:fs'); const path = await import('node:path');
    const a = (await t.call(M + '/crm/companies', { body: { name: 'Acme Tools', site: 'acmetools.in' } })).json.company;
    const d = (await t.call(M + '/crm/deals', { body: { companyId: a.id, track: 'engagement' } })).json.deal;
    fs.mkdirSync(path.join(t.dataDir, 'workspace', 'deals', 'Acme-Tools'), { recursive: true });
    fs.writeFileSync(path.join(t.dataDir, 'workspace', 'deals', 'Acme-Tools', 'NDA-Acme-Tools-DRAFT.docx'), 'x');
    await t.call(M + `/crm/deals/${d.id}/move`, { body: { to: 'nda', file: 'deals/Acme-Tools/NDA-Acme-Tools-DRAFT.docx' } });
    await t.call(M + `/crm/deals/${d.id}/move`, { body: { to: 'mou', file: 'deals/Acme-Tools/MoU-gone.docx' } });
    const one = (await t.call(M + `/crm/deals/${d.id}/steps`)).json.steps;
    assert.deepEqual(one.map(s => s.fileGone).sort(), [false, true]);
    const since = await t.call(M + '/crm/steps?since=2000-01-01'); assert.equal(since.status, 200);
    assert.equal(since.json.steps.length, 2); assert.equal(since.json.steps.find(s => s.toLabel === 'MoU')?.fileGone, true);
    assert.equal((await t.call(M + '/crm/steps?since=2999-01-01')).json.steps.length, 0);
    const news = await t.call(M + '/crm/news?since=2000-01-01'); assert.equal(news.status, 200); assert.deepEqual(news.json.news, []);
    const br = await t.call(M + `/crm/companies/${a.id}/brief`, { body: { reportId: 'rp_1' } });
    assert.equal(br.status, 200); assert.equal(br.json.company.briefId, 'rp_1');
    assert.equal((await t.call(M + '/crm/companies/co_none/brief', { body: { reportId: 'rp_1' } })).status, 404);
    // a mail paper's stage question counts among the suggestions waiting (all companies), not on the company's own list
    t.core.storage.kvScope('m:sales').set('mailLink:asks', [{ id: 'ma_1', companyId: a.id, companyName: a.name, stage: 'mou', word: 'MoU', file: 'MoU.pdf', messageId: 'm1', from: 'ravi@acmetools.in', subject: 'Our MoU', date: '2026-12-03T06:00:00Z', status: 'waiting', created: '2026-12-03T06:00:00Z', decided: null },
      { id: 'ma_2', companyId: a.id, stage: 'nda', status: 'dropped', messageId: 'm2', created: '2026-12-02T06:00:00Z' }]);
    const all = (await t.call(M + '/crm/suggestions')).json.suggestions;
    assert.equal(all.length, 1); assert.equal(all[0].kind, 'stage'); assert.equal(all[0].url, 'mail:m1'); assert.match(all[0].data.title, /^Move the engagement to MoU\?$/);
    assert.equal((await t.call(M + `/crm/suggestions?companyId=${a.id}&status=waiting`)).json.suggestions.length, 0);
    // the Sales door: a mail address on a domain no company has is no company, not an error
    const api = t.core.modules.api('sales');
    assert.equal(api.companyForMail('someone@nowhere.example'), null);
    assert.equal(api.companyForMail('ravi@acmetools.in').id, a.id);
    // non-owner: refused like the other CRM routes
    for (const p of ['/crm/steps?since=2000-01-01', '/crm/news']) assert.equal((await t.call(M + p, { session: false })).status, 403, p);
    assert.equal((await t.call(M + `/crm/companies/${a.id}/brief`, { session: false, body: { reportId: 'x' } })).status, 403);
  } finally { await t.close(); }
});

test('module.json lists the people and news tools after the stage move', async () => {
  const fs = await import('node:fs');
  const tools = JSON.parse(fs.readFileSync(new URL('./module.json', import.meta.url), 'utf8')).tools;
  assert.deepEqual(tools.slice(tools.indexOf('crm_stage_move'), tools.indexOf('crm_stage_move') + 3), ['crm_stage_move', 'crm_people_find', 'crm_news_follow']);
});
