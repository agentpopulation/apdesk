// News for followed companies: kept only when the page names the company by site or exact name; one address once;
// Offline and Panic stop the run; reads capped per company and per run; a gap between reads of one site.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openStorage } from '../../app/core/storage.js';
import { CrmStore, FOLLOW_MAX } from './crm.js';
import { runNews, pageNames, pageDay, NEWS_LIMITS } from './news.js';

const PAGES = JSON.parse(fs.readFileSync(new URL('./fixtures/companies/news-pages.json', import.meta.url)));
function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apd-news-'));
  const s = openStorage(dir); const crm = new CrmStore(s.scope('sales'), { timeZone: () => 'Asia/Kolkata', kv: s.kvScope('m_sales') });
  return { crm, close() { s.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
function fakeSearch({ hits = PAGES.hits, pages = PAGES.pages, onRead = () => {} } = {}) {
  const reads = []; const searches = [];
  return { reads, searches,
    async search(q) { searches.push(q); return (hits[q.match(/"([^"]+)"/)?.[1]] || []).map(url => ({ url })); },
    async read(url, opts = {}) { reads.push({ url, at: Date.now(), noService: opts.noService === true }); onRead(url); const p = pages[url]; if (!p) throw new Error('404'); return { url, finalUrl: url, title: p.title, text: p.text, published: p.published || null, fetchedAt: '2026-12-04T02:00:00.000Z' }; } };
}
const follow = (crm, name, site) => { const c = crm.upsertCompany({ name, site }); crm.setFollow(c.id, true); return c; };

test('news: kept only when the page names the company by site or exact name; one address once; nothing to a model', async () => {
  const a = store();
  try {
    const acme = follow(a.crm, 'Acme Valves', 'acmevalves.in');
    const s = fakeSearch();
    const slept = [];
    const r = await runNews({ crm: a.crm, search: s, sleep: async (ms) => { slept.push(ms); } });
    const items = a.crm.news(acme.id);
    assert.deepEqual(items.map(n => n.title).sort(), ['Acme Valves opens a plant in Chakan', 'Valve makers meet in Pune'].sort());
    assert.ok(!items.some(n => /Acme Corp/.test(n.title)), 'a page about Acme Corp (no site, other name) is not kept');
    assert.equal(r.reads, 3, 'at most 3 reads a company'); assert.equal(r.kept, 2); assert.equal(r.notKept, 1);
    assert.equal(items.find(n => /Chakan/.test(n.title)).published, '2026-11-30', 'the day from the address');
    assert.ok(items.every(n => n.quote && n.readAt === '2026-12-04T02:00:00.000Z'));
    assert.ok(s.reads.every(x => x.noService));
    assert.ok(slept.length >= 1 && slept.every(ms => ms > 0 && ms <= NEWS_LIMITS.siteGapMs), 'a gap before a second read of one site');
    const again = await runNews({ crm: a.crm, search: fakeSearch(), sleep: async () => {} });
    assert.equal(again.kept, 0); assert.equal(again.already, 2); assert.equal(a.crm.news(acme.id).length, 2, 'the same address is kept once');
  } finally { a.close(); }
});

test('news: Offline and Panic stop the run before the next read; a run stores nothing while stopped', async () => {
  const a = store();
  try {
    follow(a.crm, 'Acme Valves', 'acmevalves.in');
    const s = fakeSearch();
    const r = await runNews({ crm: a.crm, search: s, stopped: () => 'The desk is offline.', sleep: async () => {} });
    assert.equal(s.reads.length, 0); assert.equal(a.crm.news().length, 0); assert.match(r.text, /offline/);
    let halted = false;
    const s2 = fakeSearch({ onRead: () => { halted = true; } });
    const r2 = await runNews({ crm: a.crm, search: s2, stopped: () => (halted ? 'Everything was stopped (Panic).' : ''), sleep: async () => {} });
    assert.equal(s2.reads.length, 1, 'Panic during a read: no further read'); assert.match(r2.stoppedWhy, /Panic/);
  } finally { a.close(); }
});

test('news: 40 reads a run at most; follow needs a site and at most 10 companies', async () => {
  const a = store();
  try {
    const hits = {}; const pages = {};
    for (let i = 0; i < FOLLOW_MAX; i++) {
      const name = `Company Number ${i}`; follow(a.crm, name, `company${i}.in`);
      hits[name] = [1, 2, 3, 4, 5].map(k => `https://paper${k}.in/c${i}-${k}`);
      for (const u of hits[name]) pages[u] = { title: `About company${i}.in`, text: `A story on company${i}.in.` };
    }
    // the 11th is refused with the reason; a company without a site cannot be followed
    const extra = a.crm.upsertCompany({ name: 'Eleven', site: 'eleven.in' });
    assert.throws(() => a.crm.setFollow(extra.id, true), /at most 10/);
    const nosite = a.crm.upsertCompany({ name: 'No Site Co' });
    assert.throws(() => a.crm.setFollow(nosite.id, true), /site/);
    const r = await runNews({ crm: a.crm, search: fakeSearch({ hits, pages }), sleep: async () => {}, limits: { ...NEWS_LIMITS, readsPerRun: 20 } });
    assert.equal(r.reads, 20); assert.match(r.text, /stopped at 20 page reads/);
  } finally { a.close(); }
});

test('news: the name rules on their own', () => {
  assert.ok(pageNames('Shares of acmevalves.in rose', { name: 'Acme Valves', host: 'acmevalves.in' }));
  assert.ok(pageNames('Acme Valves opened a plant', { name: 'Acme Valves', host: 'acmevalves.in' }));
  assert.ok(!pageNames('Acme opened a plant', { name: 'Acme Valves', host: 'acmevalves.in' }));
  assert.equal(pageDay({ published: '2026-11-02T10:00:00Z' }), '2026-11-02');
  assert.equal(pageDay({ url: 'https://x.in/2026/02/30/story' }), '', 'a day that does not exist is not taken');
  assert.equal(pageDay({ url: 'https://x.in/story' }), '');
});
