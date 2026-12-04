// Browser check of the CRM tables at phone width (390x844), white and black themes: Contacts, Companies (as a table) and
// the Import customers preview show every column without a side scroll; the Companies board, This week and a company's
// page fit at 390x844 and 1366x768 with no side scroll of the page. Prints PASS|FAIL lines and writes screenshots.
//   node modules/sales/ui-crm-check.mjs [outDir]
import os from 'node:os'; import path from 'node:path'; import fs from 'node:fs';
import { createRequire } from 'node:module';
import { testDesk } from '../../test/helpers/desk.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || path.join(os.tmpdir(), 'apd-sales-crm-ui'); fs.mkdirSync(out, { recursive: true });
const results = []; const check = (n, ok, ev = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${ev}`); };
const t = await testDesk({ modules: ['sales'] });
const co = (await t.call('/api/m/sales/crm/companies', { body: { name: 'Harlow and Penn Industrial Supplies', site: 'https://www.harlow-and-penn.example/' } })).json.company;
const kes = (await t.call('/api/m/sales/crm/companies', { body: { name: 'Kestrel Labs', site: 'kestrel.example', customer: true } })).json.company;
await t.call(`/api/m/sales/crm/companies/${co.id}/kinds`, { body: { kinds: ['seller', 'partner'] } });
const priya = (await t.call('/api/m/sales/crm/team', { body: { name: 'Priya Menon', role: 'Sales head' } })).json?.member;
if (priya) await t.call(`/api/m/sales/crm/companies/${co.id}`, { method: 'PATCH', body: { ownerId: priya.id } });
const eng = (await t.call('/api/m/sales/crm/deals', { body: { title: 'Harlow supply agreement', companyId: co.id, track: 'engagement' } })).json.deal;
await t.call(`/api/m/sales/crm/deals/${eng.id}/move`, { body: { to: 'nda', nextStep: 'Their legal to return the NDA', nextDate: '2026-12-10' } });
await t.call('/api/m/sales/crm/deals', { body: { title: 'Kestrel pilot', companyId: kes.id, track: 'engagement' } });
await t.call('/api/m/sales/crm/contacts', { body: { name: 'Asha N', email: 'asha.narayanan@harlow-and-penn.example', role: 'Head of purchasing', companyId: co.id } });
await t.call('/api/m/sales/crm/contacts', { body: { name: 'V Rao', companyId: co.id } });
await t.call('/api/settings', { body: { onboarded: true } });
const csvFile = path.join(out, 'customers.csv');
fs.writeFileSync(csvFile, 'Company,Website,Contact,Email\nHarlow and Penn Industrial Supplies,harlow-and-penn.example,Asha N,asha.narayanan@harlow-and-penn.example\nMarlow Automation,marlow.example,,\nBad,,,\n');
const browser = await chromium.launch();
const errors = [];
// every cell of every visible table sits inside the window and its box does not scroll sideways; every column label is on screen
const fits = (sel) => document.querySelectorAll(sel).length > 0 && [...document.querySelectorAll(sel)].every(tb => {
  const box = tb.closest('.scroll') || tb.parentElement;
  const cells = [...tb.querySelectorAll('td')].filter(td => td.offsetParent);
  const heads = [...tb.querySelectorAll('th')].map(x => x.textContent);
  const blank = (lab) => [...tb.querySelectorAll('td')].filter(td => td.dataset.label === lab).every(td => !td.textContent.trim());   // an empty column has nothing to show
  const shown = (lab) => blank(lab) || cells.some(td => td.dataset.label === lab && td.getBoundingClientRect().width > 0) || [...tb.querySelectorAll('th')].some(th => th.textContent === lab && th.offsetParent && th.getBoundingClientRect().right <= innerWidth);
  return box.scrollWidth <= box.clientWidth + 1 && cells.every(td => { const r = td.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5; }) && heads.every(shown) && document.documentElement.scrollWidth <= innerWidth;
});
for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !/\/modules\/(agents|chat)\//.test(r.url())) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await page.goto(t.base + '/#/sales'); await page.waitForSelector('.salesv .seg');
  await page.evaluate((th) => window.apd.setTheme(th === 'dark'), theme); await page.waitForTimeout(200);
  for (const [i, tab] of [[1, 'contacts'], [2, 'companies']]) {
    await page.locator('.salesv > .row .seg').first().locator('button').nth(i).click();
    if (tab === 'companies') { await page.waitForSelector('.co-view .seg'); await page.locator('.co-view .seg button', { hasText: 'Table' }).click(); }
    await page.waitForSelector('.crm-pane table'); await page.waitForTimeout(200);
    const ok = await page.evaluate(`(${fits})('.crm-pane table')`);
    const from = tab === 'companies' || await page.evaluate(() => [...document.querySelectorAll('.crm-pane td')].some(td => /typed by you/.test(td.textContent) && td.getBoundingClientRect().right <= innerWidth));
    check(`${tab} 390x844 ${theme}: every column on screen, no side scroll`, ok && from, `from shown: ${from}`);
    await page.screenshot({ path: path.join(out, `${tab}_390x844_${theme}.png`), fullPage: true });
  }
  await page.locator('button', { hasText: 'Import customers' }).click();
  await page.locator('#modal input[type=file]').setInputFiles(csvFile); await page.waitForSelector('#modal table'); await page.waitForTimeout(200);
  const ok = await page.evaluate(`(${fits})('#modal table')`);
  const what = await page.evaluate(() => [...document.querySelectorAll('#modal td')].filter(td => /New customer|Merged with|Skipped/.test(td.textContent)).every(td => td.getBoundingClientRect().right <= innerWidth));
  const line = await page.locator('#modal p.sub').first().textContent();
  check(`import preview 390x844 ${theme}: What happens is on screen for every row`, ok && what, line);
  check(`import preview ${theme}: a bare name is skipped, not counted as saved`, /3 rows: 1 new, 1 merged, 0 already there, 1 skipped/.test(line), line);
  await page.screenshot({ path: path.join(out, `import-preview_390x844_${theme}.png`), fullPage: true });
  await page.close();
}
// the Companies board, This week and a company's page, at phone and laptop width: no side scroll of the page, no id or raw time
const clean = () => !/\b(?:ct|co|dl|nt|im|tm|st|sg|nw|ml|rep)_[a-z0-9]{6,}|T\d\d:\d\d:\d\d|\bnull\b|undefined|\[object/.test(document.querySelector('.crm-pane').innerText) && document.documentElement.scrollWidth <= innerWidth;
for (const [w, hh] of [[1366, 768], [390, 844]]) {
  const pg = await browser.newPage({ viewport: { width: w, height: hh } });
  pg.on('pageerror', (e) => errors.push(e.message));
  await pg.goto(t.base + '/#/sales'); await pg.waitForSelector('.salesv .seg'); await pg.evaluate(() => window.apd.setTheme(false));
  await pg.locator('.salesv > .row .seg').first().locator('button').nth(2).click(); await pg.waitForSelector('.coboard'); await pg.waitForTimeout(300);
  const nda = await pg.evaluate(() => [...document.querySelectorAll('.coboard [data-stage="nda"] .cocard')].map(c => c.dataset.company));
  check(`companies board ${w}x${hh}: the company with an NDA engagement is in the NDA lane; page clean`, nda.includes('Harlow and Penn Industrial Supplies') && await pg.evaluate(clean), nda.join(', '));
  await pg.screenshot({ path: path.join(out, `companies-board_${w}x${hh}_light.png`), fullPage: true });
  await pg.locator('.co-view .seg button', { hasText: 'This week' }).click(); await pg.waitForTimeout(400);
  check(`this week ${w}x${hh}: the NDA move is listed; page clean`, /Harlow and Penn Industrial Supplies: First talk to NDA/.test(await pg.locator('.co-week').innerText()) && await pg.evaluate(clean), '');
  await pg.screenshot({ path: path.join(out, `companies-week_${w}x${hh}_light.png`), fullPage: true });
  await pg.locator('.co-view .seg button', { hasText: 'Board' }).click(); await pg.locator('.cocard', { hasText: 'Harlow' }).click(); await pg.waitForSelector('.co-page .co-item'); await pg.waitForTimeout(500);
  const txt = await pg.locator('.co-page').innerText();
  check(`company page ${w}x${hh}: kinds, our person, team line, people sentence, history; page clean`, /Seller \(supplier\)/.test(txt) && /Your team list is names only/.test(txt) && /People are found only on public pages/.test(txt) && /First talk to NDA/.test(txt) && await pg.evaluate(clean), '');
  await pg.screenshot({ path: path.join(out, `company-page_${w}x${hh}_light.png`), fullPage: true });
  await pg.close();
}
// the wide layout keeps the plain table
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
await page.goto(t.base + '/#/sales'); await page.waitForSelector('.salesv .seg');
await page.locator('.salesv > .row .seg').first().locator('button').nth(1).click(); await page.waitForSelector('.crm-pane table');
check('contacts 1366x768: the column heads show as a normal table', await page.evaluate(() => getComputedStyle(document.querySelector('.crm-pane thead')).display !== 'none'), '');
await page.screenshot({ path: path.join(out, 'contacts_1366x768_light.png') });
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close(); await t.close();
console.log(`${results.filter(Boolean).length} of ${results.length} passed. Screenshots: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
