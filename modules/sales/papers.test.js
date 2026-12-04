// Papers from the owner's own template: code fills the blanks, a blank with no value reads [to fill], the draft starts
// with the no-legal-advice sentence and is named <Paper>-<Company>-DRAFT; no template means no paper and no ready-made
// text; the saved file is recorded on the deal's step. Office is a local stand-in that keeps what it was given.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openStorage } from '../../app/core/storage.js';
import { CrmStore } from './crm.js';
import { fillTemplate, paperName, draftPaper, listTemplates, filesThere, DRAFT_LINE, NO_TEMPLATE, TO_FILL } from './papers.js';

function desk({ templates = {}, settings = {}, panic = null, office = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-papers-'));
  const ws = path.join(dir, 'workspace'); fs.mkdirSync(ws, { recursive: true });
  if (Object.keys(templates).length) { fs.mkdirSync(path.join(ws, 'templates')); for (const [n, t] of Object.entries(templates)) fs.writeFileSync(path.join(ws, 'templates', n), t); }
  const s = openStorage(dir);
  const conf = { timeZone: 'Asia/Kolkata', locale: 'en-IN', currency: 'INR', ...settings };
  const crm = new CrmStore(s.scope('sales'), { timeZone: () => conf.timeZone, currency: () => conf.currency, kv: s.kvScope('m_sales') });
  const made = [];
  const makeDoc = async (a, who) => { made.push(a); const rel = `${a.dir}/${a.title}.docx`; fs.mkdirSync(path.join(ws, a.dir), { recursive: true }); fs.writeFileSync(path.join(ws, rel), a.markdown); return { path: rel, name: `${a.title}.docx` }; };
  const ctx = { workspace: ws, workspacePath: (...p) => path.join(ws, ...p), settings: { get: (k) => conf[k] }, panic, modules: { api: (id) => (id === 'office' && office ? { makeDoc } : null) } };
  return { ctx, crm, made, ws, close() { s.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('a blank with no value reads [to fill]; a value is put in once and never read again as a blank', () => {
  const r = fillTemplate('Between {{our_company}} and {{ their_company }}. Signed {{Date}}.', { their_company: 'Acme {{date}}', date: '4 December 2026' });
  assert.equal(r.text, `Between ${TO_FILL} and Acme {{date}}. Signed 4 December 2026.`);
  assert.deepEqual(r.blanks, ['our_company']);
  assert.equal(paperName('NDA template.md'), 'NDA'); assert.equal(paperName('mou.txt'), 'mou');
});

test('a draft: the owner\'s words filled by code, the DRAFT sentence first, named Paper-Company-DRAFT, recorded on the step', async () => {
  const d = desk({ templates: { 'NDA template.md': 'Mutual NDA between {{our_company}} ({{our_person}}) and {{their_company}} of {{their_city}}, dated {{date}}.\nTerm: {{term}}.' },
    settings: { companyName: 'Rao Exports', ownerName: 'Arjun Rao' } });
  try {
    const co = d.crm.upsertCompany({ name: 'Acme Tools', site: 'acmetools.example' });
    d.crm.updateCompany(co.id, { ownerId: d.crm.you().id });   // "You" on the team list: the owner's own name goes in
    const deal = d.crm.addDeal({ title: 'Acme partnership', companyId: co.id, track: 'engagement' });
    const r = await draftPaper(d.ctx, d.crm, { dealId: deal.id, template: 'NDA template.md', to: 'nda' });
    assert.equal(d.made.length, 1); const m = d.made[0];
    assert.equal(m.title, 'NDA-Acme-Tools-DRAFT'); assert.equal(m.format, 'docx'); assert.equal(m.dir, 'deals/Acme-Tools');
    const lines = m.markdown.split('\n').filter(Boolean);
    assert.equal(lines[0], '# NDA-Acme-Tools-DRAFT'); assert.equal(lines[1], DRAFT_LINE);
    assert.match(m.markdown, /Mutual NDA between Rao Exports \(Arjun Rao\) and Acme Tools of \[to fill\], dated \d{1,2} December 2026\./);
    assert.match(m.markdown, /Term: \[to fill\]\./, 'a blank the desk has no value for is left for the owner');
    assert.deepEqual(r.blanks.sort(), ['term', 'their_city']);
    assert.equal(r.moved, true); assert.equal(r.step.to, 'nda'); assert.equal(r.step.file, 'deals/Acme-Tools/NDA-Acme-Tools-DRAFT.docx');
    assert.equal(d.made.at(-1).fileName, 'NDA-Acme-Tools-DRAFT', 'the paper keeps its own name and capitals');
    assert.equal(d.crm.getDeal(deal.id).stage, 'nda');
    // the same paper again at the same stage: saved, no second step
    const again = await draftPaper(d.ctx, d.crm, { dealId: deal.id, template: 'NDA template.md', to: 'nda' });
    assert.equal(again.already, true); assert.equal(again.step, null); assert.equal(d.crm.steps(deal.id).length, 1);
  } finally { d.close(); }
});

test('no template: nothing is made, and the answer says where to put one with no ready-made legal text', async () => {
  const d = desk();
  try {
    const deal = d.crm.addDeal({ title: 'Kestrel', track: 'engagement' });
    assert.deepEqual(await listTemplates(d.ctx), []);
    await assert.rejects(draftPaper(d.ctx, d.crm, { dealId: deal.id, template: '' }), (e) => e.status === 409 && e.message === NO_TEMPLATE);
    assert.match(NO_TEMPLATE, /Files › templates/); assert.equal(d.made.length, 0);
  } finally { d.close(); }
});

test('only a template file inside Files › templates is read; Panic and a missing Office make nothing', async () => {
  const d = desk({ templates: { 'mou.txt': 'MoU with {{their_company}}' } });
  fs.writeFileSync(path.join(d.ws, 'secret.md'), 'not a template');
  try {
    const deal = d.crm.addDeal({ title: 'Deal', track: 'engagement' });
    for (const bad of ['../secret.md', '..\\secret.md', '/etc/passwd', 'mou.docx']) await assert.rejects(draftPaper(d.ctx, d.crm, { dealId: deal.id, template: bad }), (e) => e.status === 400);
    await assert.rejects(draftPaper(d.ctx, d.crm, { dealId: deal.id, template: 'mou.txt', to: 'won' }), (e) => e.field === 'stage');
    const r = await draftPaper(d.ctx, d.crm, { dealId: deal.id, template: 'mou.txt' });
    assert.equal(d.made[0].title, 'mou-No-company-DRAFT'); assert.match(d.made[0].markdown, /MoU with \[to fill\]/); assert.equal(r.step, null);
    d.ctx.panic = { halted: true };
    await assert.rejects(draftPaper(d.ctx, d.crm, { dealId: deal.id, template: 'mou.txt' }), /stopped/);
    d.ctx.panic = null; d.ctx.modules = { api: () => null };
    await assert.rejects(draftPaper(d.ctx, d.crm, { dealId: deal.id, template: 'mou.txt' }), /Office module/);
    assert.equal(d.made.length, 1);
  } finally { d.close(); }
});

test('a step whose file was moved or deleted is marked, so the page says so instead of a broken link', async () => {
  const d = desk();
  try {
    fs.mkdirSync(path.join(d.ws, 'deals')); fs.writeFileSync(path.join(d.ws, 'deals', 'a.docx'), 'x');
    const out = await filesThere(d.ctx, [{ file: 'deals/a.docx' }, { file: 'deals/gone.docx' }, { file: '' }]);
    assert.deepEqual(out.map(s => s.fileGone), [false, true, undefined]);
  } finally { d.close(); }
});

test('a value from records or mail is put in as plain words: no link, no heading, no bold, cut to length, no control signs', async () => {
  const { blocksOf, docDocx } = await import('../office/make.js');
  const JSZip = (await import('jszip')).default;
  const evil = 'Ravi Kumar [(review and e-sign here)](https://evil.example/sign) <https://evil.example/a> www.evil.example ravi@evil.example **now**';
  const r = fillTemplate('This NDA is between us and {{their_contact}}.\n\n{{their_company}}', { their_contact: evil, their_company: '# Acme‮\u0007 Tools\n- one' });
  const blocks = blocksOf(r.text);
  const runs = blocks.flatMap(b => b.runs || []);
  assert.ok(runs.length && runs.every(x => !x.link && !x.bold && !x.italic), 'no run is a link or a mark');
  assert.ok(blocks.every(b => b.type === 'p'), 'a value never makes a heading or a list');
  const words = runs.map(x => x.text).join('');
  assert.ok(words.includes('Ravi Kumar [(review and e-sign here)](https://evil.example/sign)'), 'printed as written');
  assert.ok(words.includes('# Acme Tools - one') && !/[‮\u0007]/.test(words), 'control signs out, one line');
  const zip = await JSZip.loadAsync(await docDocx({ title: 'NDA', markdown: r.text }));
  assert.ok(!(await zip.file('word/_rels/document.xml.rels').async('string')).includes('evil.example'), 'the Word file holds no link out');
  assert.equal(fillTemplate('{{x}}', { x: 'a'.repeat(5000) }).text.length, 200, 'cut to a sane length');
  assert.deepEqual(fillTemplate('{{x}}', { x: '\u0000\u0007 ' }).blanks, ['x'], 'a value of control signs only is a blank');
});
