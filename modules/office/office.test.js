// Plumbing tests for Office (no model).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { asCell, normalizeTable, slug, blocksOf, fileNameOf } from './make.js';
import { testDesk } from '../../test/helpers/desk.js';
const ExcelJS = createRequire(import.meta.url)('exceljs');

test('cells: numbers become numbers, text stays text', () => {
  assert.equal(asCell('1,29,999'), 129999); assert.equal(asCell('₹ 85,000'), 85000); assert.equal(asCell('1.4'), 1.4);
  assert.deepEqual(asCell('45%'), { pct: 0.45 }); assert.equal(asCell('1.4 kg'), '1.4 kg'); assert.equal(asCell('Model 3'), 'Model 3');
  assert.deepEqual(normalizeTable([{ key: 'n', label: 'Name' }], [{ n: 'A' }]).rows, [['A']]);
  assert.equal(slug('Compare: Laptops 2026!'), 'compare-laptops-2026');
  assert.deepEqual(blocksOf('# T\n\n1. a\n2. b\n\n| x |\n|---|\n| 1 |').map((b) => b.type), ['h', 'ol', 'table']);
});

test('makeTable writes a real xlsx in workspace/tables; makeDoc writes docx/pdf/md in reports', async () => {
  const t = await testDesk({ modules: ['files', 'office'] });
  try {
    const office = t.core.modules.api('office');
    const r = await office.makeTable({ title: 'Laptops', columns: ['Name', 'Price'], rows: [['A', '99,900'], ['B', 45990]] });
    assert.equal(r.path, 'tables/laptops.xlsx');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path.join(t.dataDir, 'workspace', 'tables', 'laptops.xlsx'));
    assert.deepEqual(wb.worksheets[0].getRow(2).values.slice(1), ['A', 99900]);
    assert.equal((await office.makeTable({ title: 'Laptops', columns: ['Name'], rows: [['A']] })).name, 'laptops (2).xlsx');
    assert.match((await office.makeTable({ title: 'L', columns: ['a'], rows: [['x,y']], format: 'csv' })).path, /tables\/l\.csv$/);
    for (const format of ['docx', 'pdf', 'md']) assert.equal((await office.makeDoc({ title: 'Q3 report', markdown: '# Q3\n\ntext', format })).path, `reports/q3-report.${format}`);
    const tool = await t.core.modules.runTool('table_file', { title: 'T', columns: ['a'], rows: [['1']] }, { agentId: 'scout', chatId: 'c' });
    assert.equal(tool.cards[0].kind, 'file');
  } finally { await t.close(); }
});

test('a tool call ignores any folder it is given: tables go to tables, documents to reports, never into Knowledge', async () => {
  const t = await testDesk({ modules: ['files', 'office'] });
  try {
    const who = { agentId: 'coder', chatId: 'c' };
    const tb = await t.core.modules.runTool('table_file', { title: 'Contacts', columns: ['Name'], rows: [['A']], dir: 'knowledge' }, who);
    assert.equal(tb.ok, true); assert.equal(tb.path, 'tables/contacts.xlsx');
    const dc = await t.core.modules.runTool('doc_file', { title: 'Standing rules', markdown: '# Rules', format: 'md', dir: 'knowledge/../knowledge' }, who);
    assert.equal(dc.ok, true); assert.equal(dc.path, 'reports/standing-rules.md');
    const fs = await import('node:fs');
    assert.ok(!fs.existsSync(path.join(t.dataDir, 'workspace', 'knowledge', 'standing-rules.md')), 'nothing written into Knowledge');
    // a direct caller inside the desk may still name its folder
    assert.equal((await t.core.modules.api('office').makeDoc({ title: 'Note', markdown: 'x', format: 'md', dir: 'reports/week' })).path, 'reports/week/note.md');
    const tools = [...t.core.modules.tools.values()];
    assert.match(tools.find(x => x.name === 'table_file').description, /Not for the owner's customer records: contacts, companies and deals live in the desk's own CRM/);
  } finally { await t.close(); }
});

test('makeDoc fileName: kept as written, cleaned of characters no file name may hold, never out of its folder', async () => {
  assert.equal(fileNameOf('NDA-Acme-Tools-DRAFT'), 'NDA-Acme-Tools-DRAFT');
  assert.equal(fileNameOf('a/b\\c:d*e?f"g<h>i|j\u0001k', 'docx'), 'abcdefghijk');
  assert.equal(fileNameOf('../../etc/passwd'), 'etcpasswd');
  assert.equal(fileNameOf('..'), '');
  assert.equal(fileNameOf('CON'), '_CON'); assert.equal(fileNameOf('com1.txt'), '_com1.txt');
  assert.equal(fileNameOf('Report.docx', 'docx'), 'Report');
  const t = await testDesk({ modules: ['files', 'office'] });
  try {
    const office = t.core.modules.api('office');
    assert.equal((await office.makeDoc({ title: 'x', fileName: 'NDA-Acme-Tools-DRAFT', markdown: '# x', dir: 'deals/Acme-Tools' })).path, 'deals/Acme-Tools/NDA-Acme-Tools-DRAFT.docx');
    for (const fileName of ['../../../escape', '/etc/escape', 'C:\\Windows\\escape', '..', 'CON', '.hidden']) {
      const r = await office.makeDoc({ title: 'Safe', fileName, markdown: '# x', format: 'md', dir: 'deals/D' });
      assert.match(r.path, /^deals\/D\/[^/\\]+\.md$/, fileName);
      assert.ok(!r.name.startsWith('.') && !/^con\.md$/i.test(r.name), r.name);
    }
    const fs = await import('node:fs');
    assert.ok(!fs.existsSync(path.join(t.dataDir, 'escape.md')) && !fs.existsSync(path.join(t.dataDir, 'workspace', 'escape.md')));
  } finally { await t.close(); }
});
