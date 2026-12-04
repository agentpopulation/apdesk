// Engagements with dated steps: a deal is on the sales track (the six stages of before) or the engagement track (first
// talk, NDA, MoU, proposal, negotiation, signed, live, closed). Every stage change writes one history row: the day, who,
// the file, what is next. Rows are only added. The Sales expert moves a stage only through the owner's yes, with a card
// in words. Local stand-ins only, no network.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openStorage } from '../../app/core/storage.js';
import { testDesk } from '../../test/helpers/desk.js';
import { CrmStore, DEAL_STAGES, ENGAGEMENT_STAGES, todayIn } from './crm.js';

function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-crm7s-'));
  const s = openStorage(dir); const door = s.scope('sales');
  const crm = new CrmStore(door, { timeZone: () => 'Asia/Kolkata', currency: () => 'INR', kv: s.kvScope('m_sales') });
  return { crm, door, close() { s.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const ID = /\b(?:ct|co|dl|nt|im|tm|st|sg|nw|ml)_[a-z0-9]{6,}/;

test('tracks: an old deal stays on the sales track with its six stages; an engagement starts at First talk', () => {
  const a = store();
  try {
    const { crm } = a;
    assert.deepEqual(DEAL_STAGES.map(s => s.id), ['new', 'contacted', 'replied', 'meeting', 'won', 'lost']);
    assert.deepEqual(ENGAGEMENT_STAGES.map(s => s.id), ['first_talk', 'nda', 'mou', 'proposal', 'negotiation', 'signed', 'live', 'closed_lost', 'closed_ended']);
    const old = crm.addDeal({ title: 'Annual order' });
    assert.equal(old.track, 'sales'); assert.equal(old.stage, 'new'); assert.equal(old.stageLabel, 'New');
    assert.throws(() => crm.updateDeal(old.id, { stage: 'nda' }), /That stage does not exist/);
    const co = crm.upsertCompany({ name: 'Acme Tools', site: 'acmetools.example' });
    const e = crm.addDeal({ title: 'Acme partnership', companyId: co.id, track: 'engagement' });
    assert.equal(e.track, 'engagement'); assert.equal(e.stage, 'first_talk'); assert.equal(e.stageLabel, 'First talk');
    assert.throws(() => crm.addDeal({ title: 'X', track: 'love' }), /sales or engagement/);
    assert.deepEqual(crm.stages('engagement').map(s => s.label).slice(0, 3), ['First talk', 'NDA', 'MoU']);
    assert.equal(crm.renameStages({ nda: 'Secrecy paper' }, 'engagement').find(s => s.id === 'nda').label, 'Secrecy paper');
    assert.equal(crm.stages().find(s => s.id === 'new').label, 'New', 'renaming one track leaves the other');
    assert.deepEqual(crm.dealsWhere({ stage: 'open' }).map(d => d.title).sort(), ['Acme partnership', 'Annual order']);
    assert.deepEqual(crm.dealsWhere({ stage: 'First talk' }).map(d => d.title), ['Acme partnership']);
  } finally { a.close(); }
});

test('stage move: one history row with the day, who, the file and what is next; a refused move writes nothing', () => {
  const a = store();
  try {
    const { crm } = a;
    const priya = crm.addTeamMember({ name: 'Priya', role: 'Sales head' });
    const co = crm.upsertCompany({ name: 'Acme Tools', site: 'acmetools.example' });
    const d = crm.addDeal({ title: 'Acme partnership', companyId: co.id, track: 'engagement', ownerId: priya.id });
    assert.equal(d.ourPerson, 'Priya (Sales head)');
    const r = crm.moveStage(d.id, { to: 'nda', at: '2026-12-04', byId: priya.id, file: 'workspace/deals/Acme Tools/NDA-Acme-DRAFT.docx', nextStep: 'Send to their legal', nextDate: '2026-12-10', note: 'They asked for mutual terms' });
    assert.equal(r.deal.stage, 'nda'); assert.equal(r.deal.nextStep, 'Send to their legal'); assert.equal(r.deal.nextDate, '2026-12-10');
    assert.deepEqual({ from: r.step.fromLabel, to: r.step.toLabel, at: r.step.at, by: r.step.by, file: r.step.file, next: r.step.nextStep, nextDate: r.step.nextDate, note: r.step.note },
      { from: 'First talk', to: 'NDA', at: '2026-12-04', by: 'Priya (Sales head)', file: 'workspace/deals/Acme Tools/NDA-Acme-DRAFT.docx', next: 'Send to their legal', nextDate: '2026-12-10', note: 'They asked for mutual terms' });
    const count = () => a.door.get('SELECT COUNT(*) AS n FROM m_sales_steps').n;
    assert.equal(count(), 1);
    assert.throws(() => crm.moveStage(d.id, { to: 'nda' }), /already at NDA/);
    assert.throws(() => crm.moveStage(d.id, { to: 'won' }), /That stage does not exist/);
    assert.throws(() => crm.moveStage(d.id, { to: 'mou', at: '4 Dec' }), /year-month-day/);
    assert.throws(() => crm.moveStage(d.id, { to: 'mou', byId: 'tm_nobody00' }), /not on your team list/);
    assert.throws(() => crm.moveStage(d.id, { to: 'mou', file: '../../secret.txt' }), /file/);
    assert.throws(() => crm.moveStage('dl_gone0000', { to: 'mou' }), /not in the CRM/);
    assert.equal(count(), 1, 'no refused move wrote a row'); assert.equal(crm.getDeal(d.id).stage, 'nda');
    // no day, no person: today in the owner's zone, by you; the next step stays as it was
    const r2 = crm.moveStage(d.id, { to: 'mou' });
    assert.equal(r2.step.at, todayIn('Asia/Kolkata')); assert.equal(r2.step.by, 'You'); assert.equal(r2.step.file, '');
    assert.equal(r2.deal.nextStep, 'Send to their legal');
    // the owner's own change of stage (a board drag) is a step too
    crm.updateDeal(d.id, { stage: 'proposal' });
    assert.deepEqual(crm.steps(d.id).map(s => `${s.fromLabel} > ${s.toLabel}`), ['MoU > Proposal', 'NDA > MoU', 'First talk > NDA'], 'newest first');
    assert.deepEqual(crm.stepsSince('2026-12-01').map(s => [s.dealTitle, s.companyName]).slice(0, 1), [['Acme partnership', 'Acme Tools']]);
    assert.doesNotMatch(JSON.stringify(crm.steps(d.id).map(({ id, dealId, ...x }) => x)), ID, 'nothing but the row\'s own keys carries an id');
    // a team member removed later: the history keeps the name as it was
    crm.removeTeamMember(priya.id);
    assert.equal(crm.steps(d.id).at(-1).by, 'Priya (Sales head)'); assert.equal(crm.getDeal(d.id).ourPerson, '');
    crm.removeDeal(d.id); assert.equal(count(), 0, 'a removed deal takes its history with it');
  } finally { a.close(); }
});

// ---- the agent tool
const waitPending = async (core, not = new Set()) => { for (let i = 0; i < 150; i++) { const p = core.approval.listPending().filter(x => !not.has(x.id)); if (p.length) return p[0]; await new Promise(r => setTimeout(r, 20)); } throw new Error('no approval was asked'); };
const call = { agentId: 'closer', chatId: 'chat-steps' };

test('crm_stage_move: the Sales expert asks with a card in words; yes writes one step, no writes nothing; other agents cannot use it', async () => {
  const t = await testDesk({ modules: ['sales'] });
  try {
    t.core.settings.set('timeZone', 'Asia/Kolkata'); t.core.settings.set('locale', 'en-IN');
    const run = (name, args, c = call) => t.core.modules.runTool(name, args, c);
    const tool = t.core.modules.tools.get('crm_stage_move');
    assert.deepEqual(tool.agents, ['closer']);
    await assert.rejects(run('crm_stage_move', { deal: 'Acme partnership', to: 'NDA' }, { agentId: 'scout', chatId: 'c' }), /not one of this agent's tools/);
    // an engagement added through crm_deal_save
    const p0 = run('crm_deal_save', { title: 'Acme partnership', company: 'Acme Tools', track: 'engagement' });
    const a0 = await waitPending(t.core); assert.equal(a0.payload.Stage, 'First talk'); assert.equal(a0.payload.Kind, 'Engagement');
    t.core.approval.decide(a0.id, 'approve'); assert.equal((await p0).ok, true);
    const nobody = await run('crm_stage_move', { deal: 'Acme partnership', to: 'NDA', by: 'Ravi' });
    assert.equal(nobody.ok, false); assert.match(nobody.error, /Ravi is not on the owner's team list/);
    const wrong = await run('crm_stage_move', { deal: 'Acme partnership', to: 'Won' });
    assert.equal(wrong.ok, false); assert.match(wrong.error, /First talk, NDA, MoU/);
    assert.equal(t.core.approval.listPending().length, 0, 'refused before anything is asked');
    const p1 = run('crm_stage_move', { deal: 'Acme partnership', to: 'NDA', day: '2026-12-04', nextStep: 'Send to their legal', nextDate: '2026-12-10' });
    const a1 = await waitPending(t.core, new Set([a0.id]));
    assert.equal(a1.action, 'record.change'); assert.match(a1.title, /Move Acme partnership from First talk to NDA/);
    assert.deepEqual(a1.payload, { Engagement: 'Acme partnership (Acme Tools)', From: 'First talk', To: 'NDA', Day: '4 Dec 2026', By: 'You', File: 'no file attached', Next: 'Send to their legal, by 10 Dec 2026' });
    assert.doesNotMatch(JSON.stringify(a1), ID);
    t.core.approval.decide(a1.id, 'deny');
    const r1 = await p1; assert.equal(r1.ok, false); assert.match(r1.error, /Nothing was saved/);
    let crm = (await t.call('/api/m/sales/crm')).json;
    assert.equal(crm.deals.find(d => d.title === 'Acme partnership').stage, 'first_talk', 'a no moves nothing');
    const p2 = run('crm_stage_move', { deal: 'Acme partnership', to: 'nda', day: '2026-12-04' });
    const a2 = await waitPending(t.core, new Set([a0.id, a1.id]));
    t.core.approval.decide(a2.id, 'approve');
    const r2 = await p2; assert.equal(r2.ok, true, r2.error);
    assert.match(r2.text, /Moved Acme partnership from First talk to NDA on 4 Dec 2026/);
    crm = (await t.call('/api/m/sales/crm')).json;
    assert.equal(crm.deals.find(d => d.title === 'Acme partnership').stage, 'nda');
  } finally { await t.close(); }
});
