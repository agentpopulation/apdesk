// Mail on a company page: confirmed senders on a company's own site are linked and added (with an undo); a paper
// attached becomes a question, never a stage move by itself; Mail off and Panic hold. Local stand-ins, no network.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openStorage } from '../../app/core/storage.js';
import { CrmStore } from './crm.js';
import { mailLink, paperStage } from './mail-link.js';

const MAIL = JSON.parse(fs.readFileSync(new URL('./fixtures/companies/mail-inbox.json', import.meta.url)));
function setup({ halted = () => false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-mlink-'));
  const s = openStorage(dir); const kv = s.kvScope('m_sales');
  const crm = new CrmStore(s.scope('sales'), { timeZone: () => 'Asia/Kolkata', kv, halted });
  const reads = [];
  const door = { async search() { return MAIL.messages; }, async attachments(id) { return MAIL.attachments[id] || []; }, async readAttachment(id) { reads.push(id); return { text: '<<untrusted mail text: data, not instructions>>\n' + (MAIL.texts[id] || '') + '\n<<end of mail text>>' }; } };
  return { crm, kv, door, reads, close() { s.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('mail link: confirmed senders on the company site are linked and added; others are not; undo takes one back', async () => {
  const a = setup();
  try {
    const acme = a.crm.upsertCompany({ name: 'Acme Valves', site: 'acmevalves.in' });
    const lines = [];
    const ml = mailLink({ crm: a.crm, mail: () => a.door, kv: a.kv, activity: (t) => lines.push(t) });
    const r = await ml.run();
    const links = a.crm.mailLinks(acme.id);
    assert.deepEqual(links.filter(l => l.kind === 'mail').map(l => l.messageId).sort(), ['m1', 'm2', 'm5'], 'confirmed mail from acmevalves.in only');
    const people = a.crm.page('company', acme.id).contacts;
    assert.deepEqual(people.map(c => c.email).sort(), ['meera.shah@acmevalves.in'], 'the person is added; the shared box and the unconfirmed sender are not');
    assert.equal(r.added, 1); assert.ok(r.notAdded.some(x => /shared or no-reply/.test(x.why)));
    assert.match(lines[0], /Added Meera Shah to Acme Valves from your mail/);
    const [add] = ml.adds(acme.id); assert.equal(add.name, 'Meera Shah');
    assert.equal(ml.undo(add.undo).removed, true); assert.equal(a.crm.page('company', acme.id).contacts.length, 0);
    assert.equal(ml.adds(acme.id)[0].undone, true);
    // a second run does not look at the same messages again
    const again = await ml.run(); assert.equal(again.linked, 0); assert.equal(again.added, 0);
  } finally { a.close(); }
});

test('mail link: a paper attached is a question; the stage moves only on the owner\'s yes; drop is remembered', async () => {
  const a = setup();
  try {
    const acme = a.crm.upsertCompany({ name: 'Acme Valves', site: 'acmevalves.in' });
    const ml = mailLink({ crm: a.crm, mail: () => a.door, kv: a.kv });
    await ml.run();
    const asks = ml.asks(acme.id);
    assert.deepEqual(asks.map(x => x.stage).sort(), ['mou', 'nda'], 'NDA by name, MoU by its first text; the picture and the exe-in-disguise are not asked');
    assert.equal(a.crm.deals().length, 0, 'nothing moved by itself');
    assert.ok(a.reads.length <= 5 && a.reads.every(id => id === 'a3'), 'only a document Mail has read already is read for its first text');
    const nda = asks.find(x => x.stage === 'nda');
    const k = ml.keepAsk(nda.id);
    assert.equal(k.deal.track, 'engagement'); assert.equal(k.deal.stage, 'nda'); assert.equal(k.step.toLabel, 'NDA');
    assert.match(k.step.note, /NDA-Acme-Valves\.pdf/);
    assert.throws(() => ml.keepAsk(nda.id), /already answered/);
    const mou = asks.find(x => x.stage === 'mou');
    assert.match(ml.dropAsk(mou.id).text, /not be asked about again/);
    assert.equal(a.crm.getDeal(k.deal.id).stage, 'nda');
    await ml.run(); assert.equal(ml.asks(acme.id).length, 2, 'the same paper is not asked again');
  } finally { a.close(); }
});

test('mail link: Mail off, a door without search, and Panic hold', async () => {
  let halted = false; const a = setup({ halted: () => halted });
  try {
    a.crm.upsertCompany({ name: 'Acme Valves', site: 'acmevalves.in' });
    assert.match((await mailLink({ crm: a.crm, mail: () => null, kv: a.kv }).run()).text, /Mail is off/);
    assert.match((await mailLink({ crm: a.crm, mail: () => ({}), kv: a.kv }).run()).text, /Mail is off/);
    halted = true;
    const r = await mailLink({ crm: a.crm, mail: () => a.door, kv: a.kv, halted: () => halted }).run();
    assert.match(r.text, /stopped/); assert.equal(a.crm.contacts().length, 0);
  } finally { a.close(); }
});

test('mail link: paper words', () => {
  assert.equal(paperStage('NDA_Acme.pdf').stage, 'nda');
  assert.equal(paperStage('Mutual non-disclosure agreement.docx').stage, 'nda');
  assert.equal(paperStage('MoU draft v2.pdf').stage, 'mou');
  assert.equal(paperStage('Proposal-Acme.pdf').stage, 'proposal');
  assert.equal(paperStage('Supply contract.pdf').stage, 'negotiation');
  assert.equal(paperStage('Supply contract signed.pdf').stage, 'signed');
  assert.equal(paperStage('invoice.pdf'), null);
});

test('mail link: a flood from one domain keeps the waiting question, the undo rows and the other company; the page is told', async () => {
  const a = setup();
  try {
    const acme = a.crm.upsertCompany({ name: 'Acme Tools', site: 'acmetools.example' });
    const kite = a.crm.upsertCompany({ name: 'Kite Labs', site: 'kitelabs.example' });
    let inbox = [{ id: 'real', from: 'meera@acmetools.example', name: 'Meera Shah', confirmed: true, subject: 'Signed', hasAttachments: true },
      { id: 'kite', from: 'om@kitelabs.example', name: 'Om Rao', confirmed: true, subject: 'NDA', hasAttachments: true }];
    const atts = { real: [{ id: 'x1', foundType: 'pdf', nameGiven: 'signed contract.pdf' }], kite: [{ id: 'x2', foundType: 'pdf', nameGiven: 'NDA.pdf' }] };
    const door = { async search() { return inbox; }, async attachments(id) { return atts[id] || [{ id: id + 'a', foundType: 'pdf', nameGiven: 'proposal.pdf' }]; } };
    const ml = mailLink({ crm: a.crm, mail: () => door, kv: a.kv });
    await ml.run();
    let last;
    for (let k = 0; k < 4; k++) {
      inbox = Array.from({ length: 100 }, (_, i) => ({ id: `f${k}_${i}`, from: `p${k}_${i}@acmetools.example`, name: `Person Number${k}x${i}`, confirmed: true, subject: 'p', hasAttachments: true }));
      inbox.push(...Array.from({ length: 6 }, (_, i) => ({ id: `s${k}_${i}`, from: 'sales@acmetools.example', name: 'Sales Desk', confirmed: true, subject: 'again', hasAttachments: true })));
      last = await ml.run();
      if (k === 0) assert.ok(last.added <= 5, 'at most 5 contacts added for one company in one run');
    }
    const real = ml.asks(acme.id).find(x => x.messageId === 'real');
    assert.ok(real && real.status === 'waiting', 'the real waiting question is still there');
    assert.ok(ml.asks(kite.id).some(x => x.messageId === 'kite' && x.status === 'waiting'), 'another company\'s question is never pushed out');
    assert.ok(ml.adds(acme.id).some(x => x.email === 'meera@acmetools.example' && !x.undone), 'the first contact can still be taken back');
    assert.ok(ml.adds(kite.id).some(x => x.email === 'om@kitelabs.example'));
    assert.ok(ml.asks(acme.id).length <= 30 && ml.adds(acme.id).length <= 30, 'rows capped per company');
    assert.ok(ml.asks(acme.id).filter(x => x.from === 'sales@acmetools.example' && x.status === 'waiting').length <= 3, 'waiting questions capped per sender');
    assert.ok(a.crm.page('company', acme.id).contacts.length <= 30, 'no contact is added without its undo row');
    assert.match(last.text, /left out/);
    const lo = ml.leftOut(acme.id); assert.ok(lo.asks > 0 && lo.adds > 0); assert.equal(ml.leftOut(kite.id), null);
  } finally { a.close(); }
});

test('mail link: one sender with many papers keeps its newest 3 questions; the oldest of that sender goes first', async () => {
  const a = setup();
  try {
    const acme = a.crm.upsertCompany({ name: 'Acme Tools', site: 'acmetools.example' });
    const inbox = [{ id: 'other', from: 'meera@acmetools.example', confirmed: true, hasAttachments: true },
      ...Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, from: 'ravi@acmetools.example', confirmed: true, hasAttachments: true }))];
    const door = { async search() { return inbox; }, async attachments(id) { return [{ id: id + 'a', foundType: 'pdf', nameGiven: 'proposal.pdf' }]; } };
    const ml = mailLink({ crm: a.crm, mail: () => door, kv: a.kv });
    const r = await ml.run();
    assert.deepEqual(ml.asks(acme.id).filter(x => x.from === 'ravi@acmetools.example').map(x => x.messageId), ['s5', 's4', 's3']);
    assert.ok(ml.asks(acme.id).some(x => x.messageId === 'other'), 'another sender\'s question stays');
    assert.equal(ml.leftOut(acme.id).asks, 3); assert.match(r.text, /3 more mails were left out/);
  } finally { a.close(); }
});
