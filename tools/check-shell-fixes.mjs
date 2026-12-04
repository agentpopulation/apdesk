// Shell checks in a real browser: a pop-up closes on navigation, the top bar holds with many modules on (with the
// theme, network and download icons), downloads and network in the bar, Settings › Modules keeps its place, the
// first-start local model offer, the code for another browser, the installed app, and slow Chat routes; menus your way
// (Settings › Menu), the agent tracker (icon, pop-up, page, Stop, Panic), the update dot and the "needs you" notice.
// Run from the repository root, no model keys needed:  node tools/check-shell-fixes.mjs [screenshot dir]
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { testDesk } from '../test/helpers/desk.js';
import { startDownloadHost, sha } from '../test/helpers/download-host.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const SHOTS = process.argv[2] || path.join(os.tmpdir(), 'apd-shell-checks'); fs.mkdirSync(SHOTS, { recursive: true });
const ids = fs.readdirSync(new URL('../modules/', import.meta.url)).filter(d => d !== 'looks' && fs.existsSync(new URL(`../modules/${d}/module.json`, import.meta.url)));
let fails = 0; const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) fails++; };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t0 > ms) return v; await wait(100); } };
const t = await testDesk({ modules: ids });
try {
  for (const id of ['mail', 'calendar', 'social', 'code', 'connect', 'life', 'studio', 'network', 'voice', 'bench']) { try { await t.core.modules.set(id, true); } catch (e) { console.log('could not switch on', id, e.message); } }
  const b = await chromium.launch();
  for (const [w, hgt] of [[1280, 800], [1024, 768], [1920, 1080]]) {
    const p = await b.newPage({ viewport: { width: w, height: hgt } });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(t.base + '/#/home'); await p.waitForTimeout(1200);
    await p.getByText('Skip, show everything').click().catch(() => {}); await p.waitForTimeout(600);
    await p.locator('#onb .btn:has-text("Skip for now")').click({ timeout: 4000 }).catch(() => {}); await p.waitForTimeout(400);   // step two stays until it is saved or skipped
    const m = await p.evaluate(() => {
      const r = (el) => { const x = el.getBoundingClientRect(); return { l: Math.round(x.left), r: Math.round(x.right), w: Math.round(x.width) }; };
      const name = document.querySelector('.name'), menu = document.getElementById('menu'), panic = document.querySelector('.panic'), bar = document.querySelector('.bar');
      return { name: r(name), nameClipped: name.scrollWidth > name.clientWidth + 1, menu: r(menu), over: menu.classList.contains('over'), items: menu.children.length, panic: r(panic), bar: r(bar), pageScroll: document.documentElement.scrollWidth - window.innerWidth };
    });
    check(`${w}x${hgt}: title whole, menu inside its space, Panic inside the bar, no page scroll`, !m.nameClipped && m.menu.l >= m.name.r && m.menu.r <= m.panic.l && m.panic.r <= m.bar.r && m.pageScroll <= 0, JSON.stringify(m));
    await p.screenshot({ path: `${SHOTS}/topbar_${w}x${hgt}.png` });
    if (w === 1280) {
      await p.evaluate(async () => { const k = await import('/ui/kit.js'); k.modal({ title: 'New chain of agents', body: 'A pop-up left open.', actions: [{ label: 'Close' }] }); });
      const open1 = await p.evaluate(() => !document.getElementById('modal').hidden);
      await p.evaluate(() => { location.hash = '#/chat'; }); await p.waitForTimeout(500);
      const open2 = await p.evaluate(() => !document.getElementById('modal').hidden);
      check('a pop-up left open closes when the owner moves to another page', open1 && !open2, `open before ${open1}, after ${open2}`);
      await p.evaluate(async () => { location.hash = '#/sales'; const k = await import('/ui/kit.js'); k.modal({ title: 'Opened with the move', body: 'x', actions: [{ label: 'Close' }] }); }); await p.waitForTimeout(500);
      check('a pop-up opened together with a move stays open', await p.evaluate(() => !document.getElementById('modal').hidden));
      await p.getByRole('button', { name: 'Close' }).click().catch(() => {});
    }
    check(`${w}x${hgt}: no page errors`, errs.length === 0, errs.join(' | ').slice(0, 200));
    await p.close();
  }
  await barChecks(b); await approvalChecks(b); await trackerChecks(b); await menuChecks(b); await downloadChecks(b); await networkChecks(b); await moduleChecks(b); await settingsChecks(b); await lookChecks(b); await dialogChecks(b);
  await b.close();
} finally { await t.close(); }
await firstStartChecks(); await pairChecks(); await freshThemeChecks();
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);

async function open(b, w, hgt, theme = 'light', hash = '#/home', ctxOpts = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: hgt }, ...ctxOpts }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript((th) => { try { localStorage.setItem('apd-theme', th); } catch {} }, theme);
  t.core.settings.set('theme', theme); t.core.settings.set('ui.themeChosen', true); t.core.settings.set('onboarded', true);
  // the first page's Skip left first start's step two open (ui.firstStep 'open'), which covered every later page
  if (t.core.settings.get('ui.firstStep') === 'open') t.core.settings.set('ui.firstStep', 'skipped');
  await p.goto(t.base + '/' + hash); await p.waitForSelector('#menu .nav'); await p.waitForTimeout(700);
  return { ctx, p, errs };
}
function barGeometry(p) { return p.evaluate(() => {
  const r = (el) => { const x = el.getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom }; };
  const bar = r(document.querySelector('.bar')), menu = document.getElementById('menu');
  const ctl = [...document.querySelectorAll('.bar>div:last-child>*')].filter(e => e.offsetWidth).map(e => ({ id: e.id, ...r(e) }));
  const panic = r(document.getElementById('panic'));
  const overlap = (a, c) => a.l < c.r - 0.5 && c.l < a.r - 0.5 && a.t < c.b - 0.5 && c.t < a.b - 0.5;
  const m = r(menu), left = r(document.querySelector('.bar>div:first-child'));
  const clash = [...ctl.map(c => overlap(m, c) ? 'menu/' + c.id : null), ...ctl.map(c => overlap(left, c) ? 'title/' + c.id : null), ...ctl.flatMap((a, i) => ctl.slice(i + 1).map(c => overlap(a, c) ? a.id + '/' + c.id : null))].filter(Boolean);
  const cut = ctl.filter(c => c.l < bar.l || c.r > bar.r || c.t < bar.t || c.b > bar.b).map(c => c.id);
  const textCut = ctl.filter(c => { const el = document.getElementById(c.id); return el.scrollWidth > el.clientWidth + 1; }).map(c => c.id);
  return { items: menu.querySelectorAll('.nav').length, arrows: [...menu.querySelectorAll('.more')].map(a => getComputedStyle(a).visibility === 'visible' && a.getBoundingClientRect().width > 0), over: menu.classList.contains('over'), fades: [menu.classList.contains('fl'), menu.classList.contains('fr')], menuInBar: m.l >= bar.l && m.r <= bar.r && m.b <= bar.b, clash, cut, textCut, panicWhole: panic.l >= 0 && panic.r <= innerWidth && panic.t >= 0 && panic.b <= innerHeight, ctl: ctl.map(c => c.id), pageScroll: document.documentElement.scrollWidth - innerWidth };
}); }

/** Menu places drawn across an edge or under a fade (they would read as half a word), the first and last whole ones. */
function halfWords(p) { return p.evaluate(() => {
  const m = document.getElementById('menu'), mr = m.getBoundingClientRect(), FADE = 26;
  const L = mr.left + (m.classList.contains('fl') ? FADE : 0), R = mr.right - (m.classList.contains('fr') ? FADE : 0);
  const drawn = [...m.querySelectorAll('.nav')].filter(n => getComputedStyle(n).opacity !== '0' && getComputedStyle(n).visibility !== 'hidden').map(n => ({ n, r: n.getBoundingClientRect() })).filter(x => x.r.right > mr.left + 0.5 && x.r.left < mr.right - 0.5);
  const cut = drawn.filter(x => x.r.left < L - 0.5 || x.r.right > R + 0.5).map(x => `${x.n.textContent} ${Math.round(x.r.left - mr.left)}..${Math.round(x.r.right - mr.left)}`);
  const cur = m.querySelector('[aria-current="page"]');
  return { cut, first: drawn[0]?.n.textContent, last: drawn.at(-1)?.n.textContent, current: !!cur && drawn.some(x => x.n === cur) && !cut.some(c => c.startsWith(cur.textContent + ' ')), scroll: Math.round(m.scrollLeft) };
}); }

// ---- 1, 8: the theme is an icon; the top bar holds with every menu place on, the download icon shown too, at three sizes
async function barChecks(b) {
  const body = Buffer.alloc(64 * 1024, 7); const host = await startDownloadHost({ '/one': { body, slowMs: 400, chunk: 1024 } });
  const d = await t.core.downloads.start({ title: 'Bar check file', url: host.url('/one'), allowHosts: ['127.0.0.1'], size: body.length, sha256: sha(body), to: path.join(t.dataDir, 'dl', 'bar.bin'), kind: 'check' });
  let release; const held = new Promise(r => { release = r; });
  const job = await t.core.jobs.start({ kind: 'research.check', title: 'Bar check job', run: async (j) => { j.progress(0.3, 'Reading'); await held; } });
  t.core.settings.set('ui.menu', { names: { bench: 'Night shift' } });
  try {
    for (const [w, hgt] of [[1366, 768], [1920, 1080], [390, 844]]) for (const theme of ['light', 'dark']) {
      const { ctx, p, errs } = await open(b, w, hgt, theme);
      t.core.events.emit('update', { canInstall: true, release: { version: '9.9.9' } }); await until(() => p.evaluate(() => !document.getElementById('upd').hidden), 3000);
      const th = await p.evaluate(() => { const e = document.getElementById('theme'); return { text: e.textContent.trim(), svg: !!e.querySelector('svg'), name: e.getAttribute('aria-label'), icon: e.dataset.icon, opacity: getComputedStyle(e).opacity }; });
      const wantName = theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme';
      check(`${w}x${hgt} ${theme}: the theme control is a dull icon with no words, named for what it does`, th.text === '' && th.svg && th.name === wantName && th.icon === (theme === 'dark' ? 'sun' : 'moon') && Math.abs(Number(th.opacity) - 0.6) < 0.05, JSON.stringify(th));
      const g = await barGeometry(p);
      const named = await p.evaluate(() => [...document.querySelectorAll('#menu .nav')].some(n => n.textContent === 'Night shift') && document.getElementById('trk').textContent === '1');
        check(`${w}x${hgt} ${theme}: ${g.items} menu places (one renamed), the update, tracker, download, network and theme icons and Panic: nothing cut, nothing covered`, named && g.items >= 16 && ['upd', 'trk', 'dl', 'net', 'theme'].every(x => g.ctl.includes(x)) && !g.clash.length && !g.cut.length && !g.textCut.length && g.panicWhole && g.menuInBar && g.pageScroll <= 0, JSON.stringify(g));
      if (g.over) check(`${w}x${hgt} ${theme}: the menu shows a "more places" arrow only where places are hidden`, g.fades[1] === true && g.fades[0] === false && g.arrows[0] === false && g.arrows[1] === true, JSON.stringify({ fades: g.fades, arrows: g.arrows }));
      if (g.over) { await p.evaluate(() => { const m = document.getElementById('menu'); m.scrollLeft = m.scrollWidth; }); await p.waitForTimeout(150); const f = await p.evaluate(() => [...document.getElementById('menu').classList, ...[...document.querySelectorAll('#menu .more')].map(a => getComputedStyle(a).visibility)]); check(`${w}x${hgt} ${theme}: scrolled to the end, only the start shows the arrow`, f.includes('fl') && !f.includes('fr') && f.at(-2) === 'visible' && f.at(-1) === 'hidden', f.join(' ')); await p.evaluate(() => { document.getElementById('menu').scrollLeft = 0; }); }
      if (g.over && theme === 'light') {
        const s0 = await p.evaluate(() => document.getElementById('menu').scrollLeft);
        await p.click('#menu .more.r'); await p.waitForTimeout(700);
        const hwA = await halfWords(p), s1 = await p.evaluate(() => document.getElementById('menu').scrollLeft);
        check(`${w}x${hgt} ${theme}: a press on the "more places" arrow shows the next places, all whole`, s1 > s0 && !hwA.cut.length, JSON.stringify({ s0, s1, cut: hwA.cut }));
        await p.evaluate(() => { document.getElementById('menu').scrollLeft = 0; }); await p.waitForTimeout(200);
      }
      await p.screenshot({ path: `${SHOTS}/topbar_${w}x${hgt}_${theme}.png` });
      // the menu never shows half a word: at the start, with the last place open (the menu scrolls to it), and after a small wheel turn
      const hw0 = await halfWords(p);
      check(`${w}x${hgt} ${theme}: the first and last places shown are whole`, !hw0.cut.length, JSON.stringify(hw0));
      const last = await p.evaluate(() => [...document.querySelectorAll('#menu .nav')].at(-1).dataset.v);
      await p.evaluate((id) => { location.hash = '#/' + id; }, last); await p.waitForTimeout(800);
      const hw1 = await halfWords(p);
      check(`${w}x${hgt} ${theme}: with the last place open it is in view, and every place shown is whole`, !hw1.cut.length && hw1.current, JSON.stringify(hw1));
      await p.mouse.move(...await p.evaluate(() => { const r = document.getElementById('menu').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }));
      await p.mouse.wheel(0, -7); await p.waitForTimeout(400);
      const hw2 = await halfWords(p);
      check(`${w}x${hgt} ${theme}: a small wheel turn moves the menu by whole places`, !hw2.cut.length && (!g.over || hw2.scroll !== hw1.scroll), JSON.stringify(hw2));
      if (w === 1366 && theme === 'light') await p.screenshot({ path: `${SHOTS}/topbar_last_place_${w}x${hgt}_${theme}.png` });
      await p.evaluate(() => { location.hash = '#/home'; }); await p.waitForTimeout(400);
      if (w === 1366 && theme === 'light') {
        await p.hover('#theme'); await p.waitForTimeout(250);
        check('the theme icon rises to full on hover', await p.evaluate(() => getComputedStyle(document.getElementById('theme')).opacity) === '1');
        await p.click('#theme'); await p.waitForTimeout(300);
        const after = await p.evaluate(() => ({ theme: document.documentElement.dataset.theme, name: document.getElementById('theme').getAttribute('aria-label') }));
        check('a press switches the theme and the icon then offers the way back', after.theme === 'dark' && after.name === 'Switch to the light theme', JSON.stringify(after));
        await p.evaluate(() => { location.hash = '#/settings/appearance'; }); await p.waitForTimeout(600);
        check('Settings › Appearance keeps the choice in words', await p.evaluate(() => /White/.test(document.querySelector('.seg')?.textContent || '') && /Black/.test(document.querySelector('.seg')?.textContent || '')));
      }
      check(`${w}x${hgt} ${theme}: no page errors`, errs.length === 0, errs.join(' | ').slice(0, 200));
      await ctx.close();
    }
  } finally { release(); await t.core.jobs.wait(job.id, 3000); t.core.settings.set('ui.menu', null); try { t.core.downloads.cancel(d.id); } catch {} for (const x of t.core.approval.listPending()) t.core.approval.decide(x.id, 'deny'); await host.close(); }
}

// ---- an approval asked while the window is in front opens its card at once; the field the owner types in keeps the focus
async function approvalChecks(b) {
  const ask = (title) => t.core.approval.request({ action: 'install', title, detail: 'A check' });
  for (const [w, hgt] of [[1366, 768], [390, 844]]) {
    const { ctx, p, errs } = await open(b, w, hgt, 'light', '#/chat');
    try {
      const field = await p.evaluate(() => { const f = document.querySelector('#view textarea, #view input[type="text"]'); if (!f) return null; f.id ||= 'typing-here'; return f.id; });
      await p.click('#' + field); await p.keyboard.type('Hello ');
      ask('Approval check: in front');
      await until(() => p.evaluate(() => document.getElementById('pop').dataset.kind === 'approvals' && !document.getElementById('pop').hidden), 3000);
      await p.keyboard.type('there');
      const st = await p.evaluate((id) => ({ kind: document.getElementById('pop').hidden ? null : document.getElementById('pop').dataset.kind, card: /Approval check: in front/.test(document.getElementById('pop').textContent), who: /The desk asks · A check/.test(document.getElementById('pop').textContent) && !/An agent asks/.test(document.getElementById('pop').textContent), focus: document.activeElement?.id === id, value: document.getElementById(id).value }), field);
      check(`${w}x${hgt}: an approval asked while the window is in front opens its card at once (no agent: "The desk asks"); typing goes on in the same field`, st.kind === 'approvals' && st.card && st.who && st.focus && st.value === 'Hello there', JSON.stringify(st));
      await p.screenshot({ path: `${SHOTS}/approval_opens_${w}x${hgt}_light.png` });
      for (const x of t.core.approval.listPending()) t.core.approval.decide(x.id, 'deny');
      await p.click('#pop button:has-text("Close")'); await p.waitForTimeout(300);
      // another pop-up the owner opened stays; the pill says one waits
      await p.click('#trk'); await until(() => p.evaluate(() => document.getElementById('pop').dataset.kind === 'tracker'), 2000);
      ask('Approval check: tracker open');
      await until(() => p.evaluate(() => !document.getElementById('waiting').hidden), 3000); await p.waitForTimeout(400);
      check(`${w}x${hgt}: with another pop-up open it stays; the pill shows the waiting approval`, await p.evaluate(() => document.getElementById('pop').dataset.kind === 'tracker' && !document.getElementById('waiting').hidden));
      for (const x of t.core.approval.listPending()) t.core.approval.decide(x.id, 'deny');
      check(`${w}x${hgt}: approvals: no page errors`, errs.length === 0, errs.join(' | ').slice(0, 200));
    } finally { for (const x of t.core.approval.listPending()) t.core.approval.decide(x.id, 'deny'); await ctx.close(); }
  }
  // a window in the background: only the pill and the notice, nothing opens
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } }); const q = await ctx.newPage();
  await q.addInitScript(() => { Object.defineProperty(document, 'hidden', { get: () => true }); });
  try {
    await q.goto(t.base + '/#/home'); await q.waitForSelector('#menu .nav'); await q.waitForTimeout(600);
    ask('Approval check: background');
    await until(() => q.evaluate(() => !document.getElementById('waiting').hidden), 3000); await q.waitForTimeout(400);
    check('a window in the background: the approval card does not open by itself', await q.evaluate(() => document.getElementById('pop').hidden));
  } finally { for (const x of t.core.approval.listPending()) t.core.approval.decide(x.id, 'deny'); await ctx.close(); }
}

// ---- the agent tracker: the icon's count, the pop-up and the page, live from the 'job' events, Stop and Panic; "needs you"
async function trackerChecks(b) {
  const gates = []; const hold = () => new Promise(r => gates.push(r));
  const agent = t.core.agents.list()[0];
  const { ctx, p, errs } = await open(b, 1366, 768, 'light');
  let lists = 0; p.on('request', r => { if (new URL(r.url()).pathname === '/api/jobs') lists++; });
  try {
    check('no job running: the tracker icon shows no count', await p.evaluate(() => document.getElementById('trk').textContent === '' && /no job running/.test(document.getElementById('trk').getAttribute('aria-label'))));
    // a running job with no agent is the desk's own work
    const dj = await t.core.jobs.start({ kind: 'apis.check', title: 'Tracker check: the desk', run: async () => { await hold(); } });
    await until(() => p.evaluate(() => document.getElementById('trk').textContent === '1'));
    await p.click('#trk'); await until(() => p.evaluate(() => document.getElementById('pop').dataset.kind === 'tracker'));
    const dt = await p.evaluate(() => document.querySelector('#pop [data-tracker="agents"]')?.textContent || '');
    check('a running job with no agent: the pop-up says the desk is working on it, not that no agent is working', /The desk is working: Tracker check: the desk/.test(dt) && !/No agent is working/.test(dt), dt);
    t.core.jobs.stop(dj.id); await until(() => p.evaluate(() => document.getElementById('trk').textContent === ''), 3000);
    await p.keyboard.press('Escape'); await until(() => p.evaluate(() => document.getElementById('pop').hidden), 2000);
    let step;
    const a = await t.core.jobs.start({ kind: 'research.check', title: 'Tracker check: research', agentId: agent?.id || null, run: async (j) => { step = (x) => j.progress(x, 'Reading sources'); step(0.2); await hold(); } });
    const w = await t.core.jobs.start({ kind: 'sales.check', title: 'Tracker check: waiting', run: async (j) => { j.waiting('Waiting for your approval: Send'); await hold(); } });
    await until(() => p.evaluate(() => document.getElementById('trk').textContent === '1'));
    check('a running job: the tracker icon counts it', await p.evaluate(() => document.getElementById('trk').textContent === '1' && /1 job running/.test(document.getElementById('trk').getAttribute('aria-label'))));
    await p.click('#trk'); await p.waitForTimeout(300);
    const agentLine = agent ? await p.evaluate((id) => window.apd.agentLine(id), agent.id) : null;   // an agent shows by role and own name, not its stored name
    const pop = await p.evaluate(() => { const q = document.getElementById('pop'); return { text: q.textContent, running: !!q.querySelector('[data-todo="running"] [data-job]'), waiting: !!q.querySelector('[data-todo="waiting"] [data-job]'), panic: !!q.querySelector('[data-apd="tracker-panic"]'), open: [...q.querySelectorAll('button')].some(x => x.textContent === 'Open Tracker'), stop: q.querySelectorAll('[data-job] button[aria-label^="Stop"]').length }; });
    check('the pop-up: agents now, running and waiting jobs with progress and a dash for time left, Stop on each, Open Tracker and Panic', pop.running && pop.waiting && pop.panic && pop.open && pop.stop === 2 && /Agents now/.test(pop.text) && /Progress 20%/.test(pop.text) && /Time left –/.test(pop.text) && (!agent || pop.text.includes(agentLine)), JSON.stringify(pop).slice(0, 300));
    await p.screenshot({ path: `${SHOTS}/tracker_pop_1366x768_light.png` });
    const before = lists; step(0.6); await p.waitForTimeout(800);
    check('progress moves from the event stream, not polling', lists === before && await p.evaluate(() => /Progress 60%/.test(document.getElementById('pop').textContent)), `job list reads: ${lists - before}`);
    await p.click(`#pop [data-job="${a.id}"] button[aria-label^="Stop"]`);
    await until(() => t.core.jobs.get(a.id).status === 'stopped', 3000);
    await until(() => p.evaluate(() => document.getElementById('trk').textContent === ''), 3000);
    check('Stop stops the job through the jobs route; the count goes and it is listed as ended', t.core.jobs.get(a.id).status === 'stopped' && await p.evaluate((id) => !!document.querySelector(`#pop [data-todo="done"] [data-job="${id}"]`), a.id));
    await p.click('#pop button:has-text("Open Tracker")'); await p.waitForTimeout(600);
    const page = await p.evaluate(() => ({ hash: location.hash, h2: document.querySelector('#view h2')?.textContent, parts: [...document.querySelectorAll('#view [data-tracker]')].map(x => x.dataset.tracker), panic: !!document.querySelector('#view [data-apd="tracker-panic"]'), pop: document.getElementById('pop').hidden }));
    check('Open Tracker: the full page with agents, to-do, downloads and Panic', page.hash === '#/tracker' && page.h2 === 'Tracker' && ['agents', 'todo', 'downloads'].every(x => page.parts.includes(x)) && page.panic && page.pop, JSON.stringify(page));
    for (const theme of ['light', 'dark']) { await p.evaluate((th) => window.apd.setTheme(th === 'dark'), theme); await p.waitForTimeout(200); await p.screenshot({ path: `${SHOTS}/tracker_page_1366x768_${theme}.png` }); }
    check('job events read the job list only at start', lists === 0 || lists === before, `reads ${lists}`);
    check('tracker: no page errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  } finally { for (const g of gates) g(); await ctx.close(); }
  // phone width: the pop-up fits, nothing cut
  for (const theme of ['light', 'dark']) {
    const { ctx: c2, p: q, errs: e2 } = await open(b, 390, 844, theme);
    const g2 = []; const j = await t.core.jobs.start({ kind: 'research.check', title: 'A long job title that has to wrap at phone width without cutting', run: async (h) => { h.progress(0.5); await new Promise(r => g2.push(r)); } });
    try {
      await until(() => q.evaluate(() => document.getElementById('trk').textContent === '1'));
      await q.click('#trk'); await q.waitForTimeout(300);
      const fit = await q.evaluate(() => { const r = document.getElementById('pop').getBoundingClientRect(); const cut = [...document.querySelectorAll('#pop button, #pop b')].filter(x => { const y = x.getBoundingClientRect(); return y.right > r.right + 0.5 || y.left < r.left - 0.5; }).length; return { l: r.left, r: r.right, w: innerWidth, cut, scroll: document.documentElement.scrollWidth - innerWidth }; });
      check(`390x844 ${theme}: the tracker pop-up fits the screen, nothing cut`, fit.l >= 0 && fit.r <= fit.w && fit.cut === 0 && fit.scroll <= 0, JSON.stringify(fit));
      await q.screenshot({ path: `${SHOTS}/tracker_pop_390x844_${theme}.png` });
      await q.evaluate(() => { location.hash = '#/tracker'; }); await q.waitForTimeout(500);
      check(`390x844 ${theme}: the Tracker page has no sideways scroll`, await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('view').scrollWidth <= document.getElementById('view').clientWidth + 1));
      await q.screenshot({ path: `${SHOTS}/tracker_page_390x844_${theme}.png` });
      check(`390x844 ${theme}: tracker: no page errors`, e2.length === 0, e2.join(' | ').slice(0, 200));
    } finally { g2.forEach(r => r()); await t.core.jobs.wait(j.id, 3000); await c2.close(); }
  }
  // "needs you": a desktop notification when a job goes to waiting, only in a background window, once
  for (const hidden of [true, false]) {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } }); const q = await ctx.newPage();
    await q.addInitScript((hid) => {
      window.__notes = []; Object.defineProperty(document, 'hidden', { get: () => hid });
      window.Notification = class { constructor(title, o) { window.__notes.push([title, o?.body]); } static get permission() { return 'granted'; } };
    }, hidden);
    await q.goto(t.base + '/#/home'); await q.waitForSelector('#menu .nav'); await q.waitForTimeout(600);
    const gs = []; const j = await t.core.jobs.start({ kind: 'sales.check', title: 'Needs you check', run: async (h) => { h.waiting('Waiting for your approval'); await new Promise(r => gs.push(r)); h.resumed(); h.waiting('Waiting again'); await new Promise(r => gs.push(r)); } });
    await q.waitForTimeout(600); gs.shift()(); await q.waitForTimeout(600);
    const notes = await q.evaluate(() => window.__notes.filter(n => /Needs you/.test(n[1] || '')));
    check(hidden ? 'a job went to waiting in a background window: one "needs you" notification, not two' : 'the window in front: no desktop notification for it', hidden ? notes.length === 1 && notes[0][1] === 'Needs you: Needs you check' : notes.length === 0, JSON.stringify(notes));
    for (const g of gs) g(); await new Promise(r => setTimeout(r, 50)); for (const g of gs) g(); t.core.jobs.stop(j.id); await ctx.close();
  }
}

// ---- menus your way: rename, move by button and by drag, hide, the first place, reset; nothing else changes
async function menuChecks(b) {
  t.core.settings.set('ui.menu', null);
  const { ctx, p, errs } = await open(b, 1366, 768, 'light', '#/settings/menu');
  const navs = () => p.evaluate(() => [...document.querySelectorAll('#menu .nav')].map(n => n.dataset.v + ':' + n.childNodes[0].textContent));
  const before = { role: t.core.settings.get('role'), level: t.core.approval.state().level, modules: t.core.modules.list().map(m => m.id + m.on).join() };
  try {
    check('Settings › Menu lists every menu place', await p.evaluate(() => document.querySelectorAll('#view .mrow').length) === (await navs()).length);
    await p.fill('[data-place-name="bench"]', 'Night shift'); await p.press('[data-place-name="bench"]', 'Tab'); await p.waitForTimeout(500);
    check('rename: the menu says Night shift', (await navs()).includes('bench:Night shift'), (await navs()).join(' '));
    check('the browser tab names the place the owner is on', await p.title() === 'Settings · AP Desk', await p.title());
    await p.click('#view button[aria-label="Move Tasks up"]'); await p.waitForTimeout(500);
    const n1 = (await navs()).map(x => x.split(':')[0]);
    check('the up button moves Tasks before Research', n1.indexOf('tasks') === n1.indexOf('research') - 1, n1.join(' '));
    await p.evaluate(() => { document.getElementById('view').scrollTop = 0; }); await p.waitForTimeout(100);
    await p.dragAndDrop('#view .mrow[data-place="sales"] .grip', '#view .mrow[data-place="chat"]', { targetPosition: { x: 20, y: 2 } }); await p.waitForTimeout(600);
    const n2 = (await navs()).map(x => x.split(':')[0]);
    check('a drag moves Sales to the top', n2[0] === 'sales', n2.join(' '));
    await p.click('#view [data-place-shown="mail"]'); await p.waitForTimeout(500);
    check('hide: Mail leaves the menu', !(await navs()).some(x => x.startsWith('mail:')));
    check('Settings cannot be hidden', await p.evaluate(() => !document.querySelector('[data-place-shown="settings"]') && /Always shown/.test(document.querySelector('.mrow[data-place="settings"]').textContent)));
    await p.selectOption('#menu-first', 'tasks'); await p.waitForTimeout(500);
    await p.screenshot({ path: `${SHOTS}/settings_menu_1366x768_light.png` });
    await p.goto(t.base + '/'); await p.waitForSelector('#menu .nav'); await p.waitForTimeout(800);
    check('the chosen place opens first', await p.evaluate(() => location.hash === '#/tasks'));
    await p.evaluate(() => { location.hash = '#/bench'; }); await p.waitForTimeout(1200);
    check('a renamed place: its page heading says the owner\'s name', await p.evaluate(() => document.querySelector('#view h2')?.textContent === 'Night shift'), await p.evaluate(() => document.querySelector('#view h2')?.textContent));
    check('a renamed place: the browser tab says "Night shift · AP Desk"', await p.title() === 'Night shift · AP Desk', await p.title());
    check('modules can ask the owner\'s name for a place (ui.placeName)', await p.evaluate(() => window.apd.placeName('bench') === 'Night shift' && window.apd.placeName('chat') === 'Chat' && window.apd.placeName('no-such-place') === null));
    await t.core.modules.set('bench', false); await p.waitForTimeout(1200);
    check('a renamed place switched off: the notice uses the owner\'s name', await p.evaluate(() => /Night shift is switched off/.test(document.getElementById('view').textContent)));
    await t.core.modules.set('bench', true); await p.waitForTimeout(800);
    for (const [w, hgt] of [[390, 844], [1920, 1080]]) for (const theme of ['light', 'dark']) {
      await p.setViewportSize({ width: w, height: hgt }); await p.evaluate((th) => window.apd.setTheme(th === 'dark'), theme);
      await p.evaluate(() => { location.hash = '#/settings/menu'; }); await p.waitForTimeout(600);
      const fit = await p.evaluate(() => ({ scroll: document.documentElement.scrollWidth - innerWidth, rows: [...document.querySelectorAll('.mrow')].filter(r => r.scrollWidth > r.clientWidth + 1).length }));
      check(`${w}x${hgt} ${theme}: Settings › Menu fits, no row cut`, fit.scroll <= 0 && fit.rows === 0, JSON.stringify(fit));
      await p.screenshot({ path: `${SHOTS}/settings_menu_${w}x${hgt}_${theme}.png` });
    }
    await p.setViewportSize({ width: 1366, height: 768 }); await p.evaluate(() => window.apd.setTheme(false));
    await p.click('#menu-reset'); await p.waitForTimeout(500);
    const n3 = (await navs()).map(x => x.split(':')[0]);
    check('Reset to the default menu: the default order and names, Mail back', t.core.settings.get('ui.menu') == null && n3[0] === 'chat' && n3.includes('mail') && (await navs()).includes('bench:Bench'), n3.join(' '));
    const after = { role: t.core.settings.get('role'), level: t.core.approval.state().level, modules: t.core.modules.list().map(m => m.id + m.on).join() };
    check('customising changed no role, level or module switch', JSON.stringify(before) === JSON.stringify(after));
    // the update dot opens Settings › Backup at Updates; nothing installs from it
    let installs = 0; p.on('request', r => { if (/\/api\/update\/install/.test(r.url())) installs++; });
    t.core.events.emit('update', { canInstall: true, release: { version: '9.9.9' } }); await until(() => p.evaluate(() => !document.getElementById('upd').hidden), 3000);
    await p.click('#upd'); await p.waitForTimeout(1200);
    check('the update dot leads to Settings › Backup › Updates and installs nothing', await p.evaluate(() => /#\/settings\/backup/.test(location.hash) && !!document.querySelector('#view [data-updates]')) && installs === 0);
    t.core.events.emit('update', { canInstall: false, release: null }); await p.waitForTimeout(300);
    check('no update to install: no dot', await p.evaluate(() => document.getElementById('upd').hidden));
    check('menus: no page errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  } finally { t.core.settings.set('ui.menu', null); await ctx.close(); }
}

/** A stand-in download on loopback (Range support): it sends slowly up to holdAt bytes, then waits for release(). */
async function heldDownloadHost(body, { slowMs, chunk, holdAt }) {
  const http = await import('node:http');
  let release; const held = new Promise(r => { release = r; });
  const server = http.createServer(async (req, res) => {
    if (req.url !== '/slow') { res.writeHead(404); return res.end(); }
    const m = /bytes=(\d+)-/.exec(req.headers.range || ''); const from = m ? Number(m[1]) : 0;
    res.writeHead(m ? 206 : 200, { 'accept-ranges': 'bytes', 'content-length': String(body.length - from), ...(m ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) });
    for (let i = from; i < body.length; i += chunk) {
      if (i + chunk > holdAt) await held;
      if (res.destroyed) return;
      res.write(body.subarray(i, Math.min(i + chunk, body.length)));
      if (i + chunk < holdAt) await wait(slowMs);
    }
    res.end();
  });
  server.on('connection', (c) => c.unref());
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: (p) => `http://127.0.0.1:${server.address().port}${p}`, release, close: () => { release(); return new Promise(r => { server.closeAllConnections?.(); server.close(() => r()); }); } };
}

// ---- 2: downloads in the top bar, live from the event stream
async function downloadChecks(b) {
  // the stand-in download sends slowly and cannot finish until released: Pause always lands on a download that is still moving
  const body = Buffer.alloc(96 * 1024, 3); const host = await heldDownloadHost(body, { slowMs: 200, chunk: 2048, holdAt: body.length - 8192 });
  const { ctx, p, errs } = await open(b, 1366, 768, 'light');
  let lists = 0; p.on('request', r => { if (new URL(r.url()).pathname === '/api/downloads') lists++; });
  try {
    check('no downloads: no download icon', await p.evaluate(() => document.getElementById('dl').hidden));
    const d = await t.core.downloads.start({ title: 'Engine for the check', url: host.url('/slow'), allowHosts: ['127.0.0.1'], size: body.length, sha256: sha(body), to: path.join(t.dataDir, 'dl', 'slow.bin'), kind: 'check' });
    await until(() => p.evaluate(() => !document.getElementById('dl').hidden));
    const shown = await p.evaluate(() => ({ text: document.getElementById('dl').textContent, name: document.getElementById('dl').getAttribute('aria-label') }));
    check('a download waiting for approval shows the icon with a count', shown.text === '0 of 1' && /Downloads: 0 of 1/.test(shown.name), JSON.stringify(shown));
    await p.click('#dl'); await p.waitForTimeout(300);
    check('the list says it waits for the owner, with Review, Pause and Cancel', await p.evaluate(() => { const r = document.querySelector('#pop [data-dl]'); return !!r && /Waiting for you to approve/.test(r.textContent) && /Engine for the check/.test(r.textContent) && [...r.querySelectorAll('button')].map(x => x.textContent).join(',') === 'Review,Pause,Cancel'; }));
    const ap = t.core.approval.listPending().find(x => x.action === 'install' && /Engine for the check/.test(x.title)); t.core.approval.decide(ap.id, 'approve');
    await until(() => p.evaluate(() => /Downloading/.test(document.querySelector('#pop [data-dl]')?.textContent || '')));
    await p.waitForTimeout(1500);
    const run = await p.evaluate(() => { const r = document.querySelector('#pop [data-dl]'); return { text: r.textContent, meter: !!r.querySelector('.meter b'), width: r.querySelector('.meter b')?.style.width, icon: document.getElementById('dl').textContent }; });
    check('downloading: progress bar, done and total size, speed, time left, and the count', run.meter && /KB of 96\.0 KB/.test(run.text) && /\/s/.test(run.text) && /left/.test(run.text) && run.icon === '1 of 1', JSON.stringify(run));
    await p.screenshot({ path: `${SHOTS}/downloads_1366x768_light.png` });
    const before = lists;
    await p.waitForTimeout(2000);
    const w1 = await p.evaluate(() => document.querySelector('#pop [data-dl] .meter b')?.style.width);
    check('live updates come from the event stream, not polling', lists === before && w1 !== run.width, `list reads during 2 s: ${lists - before}; bar ${run.width} -> ${w1}`);
    await p.click('#trk'); await until(() => p.evaluate(() => document.getElementById('pop').dataset.kind === 'tracker' && !!document.querySelector('#pop [data-tracker="downloads"] [data-dl] .meter b')));
    const t1 = await p.evaluate(() => document.querySelector('#pop [data-tracker="downloads"] [data-dl] .meter b')?.style.width);
    await p.waitForTimeout(2000);
    const t2 = await p.evaluate(() => document.querySelector('#pop [data-tracker="downloads"] [data-dl] .meter b')?.style.width);
    check('the tracker pop-up\'s downloads move live from the event stream too', !!t1 && t1 !== t2, `bar ${t1} -> ${t2}`);
    await p.click('#dl'); await until(() => p.evaluate(() => document.getElementById('pop').dataset.kind === 'downloads'));
    await p.click('#pop [data-dl] button:has-text("Pause")');
    await until(() => p.evaluate(() => /Paused/.test(document.querySelector('#pop [data-dl]')?.textContent || '')));
    check('Pause works and the row says Paused with Resume', await p.evaluate(() => [...document.querySelectorAll('#pop [data-dl] button')].some(x => x.textContent === 'Resume')) && t.core.downloads.get(d.id)?.state === 'paused', t.core.downloads.get(d.id)?.state);
    t.core.panic.resume?.();
    host.release();
    await p.click('#pop [data-dl] button:has-text("Resume")');
    await until(() => t.core.downloads.get(d.id)?.state === 'done', 30000);
    await until(() => p.evaluate(() => document.getElementById('dl').hidden), 5000);
    await p.waitForTimeout(400);
    const end = await p.evaluate(() => ({ hidden: document.getElementById('dl').hidden, notices: [...document.querySelectorAll('.toast')].filter(x => /Downloaded: Engine for the check/.test(x.textContent)).length, row: document.querySelector('#pop [data-dl]')?.textContent || '' }));
    check('finished: the icon goes, one notice says so, the list shows it done', end.hidden && end.notices === 1 && /Done/.test(end.row), JSON.stringify(end));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    check('Escape closes the list', await p.evaluate(() => document.getElementById('pop').hidden));
    check('downloads: no page errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  } finally { await ctx.close(); await host.close(); }
}

// ---- Esc closes the top dialog and gives the focus back; Enter does not choose the destructive button; the footer says who writes
async function dialogChecks(b) {
  const { ctx, p, errs } = await open(b, 1366, 768, 'light', '#/home');
  try {
        await p.evaluate(async () => { const k = await import('/ui/kit.js'); window.__answer = 'none'; k.confirm('Remove this key?', { ok: 'Remove', kind: 'danger' }).then(v => { window.__answer = v; }); });
    await p.waitForTimeout(200);
    const focused = await p.evaluate(() => document.activeElement?.textContent);
    check('a confirm opens with Cancel in focus, not the destructive button', focused === 'Cancel', String(focused));
    await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    check('Enter on a confirm does not choose the destructive button', await p.evaluate(() => window.__answer === false && document.getElementById('modal').hidden));
    await p.click('#trk'); await p.waitForTimeout(200);
    await p.evaluate(async () => { const k = await import('/ui/kit.js'); window.__answer = 'none'; k.confirm('Remove it?', { ok: 'Remove' }).then(v => { window.__answer = v; }); });
    await p.waitForTimeout(100); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    const st = await p.evaluate(() => ({ modal: document.getElementById('modal').hidden, pop: document.getElementById('pop').hidden, answer: window.__answer }));
    check('Esc closes the dialog on top only; the pop-up under it stays', st.modal && !st.pop && st.answer === false, JSON.stringify(st));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    check('a second Esc closes the pop-up and the focus goes back to its icon', await p.evaluate(() => document.getElementById('pop').hidden && document.activeElement?.id === 'trk'));
    // the footer names who writes while a chat reply streams, and says Ready again after
    t.core.events.emit('chat', { type: 'message', chatId: 'c1', message: { id: 91, chatId: 'c1', role: 'assistant', agentId: 'scout', status: 'streaming', text: '' } }); await p.waitForTimeout(300);
    const foot = () => p.evaluate(() => document.getElementById('foot-now').textContent);
    const writing = await foot();
    check('the footer says an agent is writing while a reply streams', /is writing…$/.test(writing) && !/^Ready/.test(writing), writing);
    t.core.events.emit('chat', { type: 'message', chatId: 'c1', message: { id: 91, chatId: 'c1', role: 'assistant', agentId: 'scout', status: 'done', text: 'x' } }); await p.waitForTimeout(300);
    check('the footer says Ready again when the reply ends', (await foot()) === 'Ready', await foot());
    check('dialogs: no page errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  } finally { await ctx.close(); }
}

// ---- 3: the network icon
async function networkChecks(b) {
  const { ctx, p, errs } = await open(b, 1366, 768, 'light');
  try {
    const st = () => p.evaluate(() => { const n = document.getElementById('net'); return { state: n.dataset.state, name: n.getAttribute('aria-label'), color: getComputedStyle(n).color }; });
    const up = await st();
    check('online: a green network icon whose name says Online', up.state === 'up' && /Network: Online/.test(up.name), JSON.stringify(up));
    await p.click('#net'); await p.waitForTimeout(500);
    const pop = await p.evaluate(() => ({ text: document.getElementById('pop').textContent, buttons: [...document.querySelectorAll('#pop button')].map(x => x.textContent) }));
    check('the popover says the state in words and has Open Network', /Online\. This PC is online/.test(pop.text) && pop.buttons.includes('Open Network'), JSON.stringify(pop));
    await p.screenshot({ path: `${SHOTS}/network_online_1366x768_light.png` });
    await p.mouse.click(600, 500); await p.waitForTimeout(200);
    check('a press elsewhere closes it', await p.evaluate(() => document.getElementById('pop').hidden));
    await ctx.setOffline(true); await p.waitForTimeout(300);
    const down = await st();
    check('no internet: red, and the name says No internet', down.state === 'down' && /No internet/.test(down.name) && down.color !== up.color, JSON.stringify(down));
    await p.screenshot({ path: `${SHOTS}/network_down_1366x768_light.png` });
    await ctx.setOffline(false);
    await p.evaluate(() => window.apd.setOnline(false)); await p.waitForTimeout(400);
    const off = await st();
    check('Offline by choice: grey, named so', off.state === 'off' && /Offline by your choice/.test(off.name), JSON.stringify(off));
    await p.evaluate(() => window.apd.setOnline(true)); await p.waitForTimeout(300);
    // the Network module off: the popover offers to switch it on, at its card in Settings › Modules
    await t.core.modules.set('network', false); await p.waitForTimeout(1200);
    await p.click('#net'); await p.waitForTimeout(400);
    const offPop = await p.evaluate(() => [...document.querySelectorAll('#pop button')].map(x => x.textContent));
    check('Network module off: the popover has Switch on Network', offPop.includes('Switch on Network'), offPop.join(','));
    await p.click('#pop button:has-text("Switch on Network")'); await p.waitForTimeout(1200);
    const at = await p.evaluate(() => { const c = document.querySelector('[data-card="network"]'); const r = c?.getBoundingClientRect(); return { hash: location.hash, focus: document.activeElement?.getAttribute('data-module'), inView: !!r && r.top >= 0 && r.bottom <= innerHeight }; });
    check('it opens Settings › Modules at the Network card, its switch focused', /settings\/modules/.test(at.hash) && at.focus === 'network' && at.inView, JSON.stringify(at));
    await p.screenshot({ path: `${SHOTS}/network_switch_on_1366x768_light.png` });
    await t.core.modules.set('network', true); await p.waitForTimeout(800);
    // with the module on, its summary adds latency and watched sites down; a 404 is coped with
    await p.route('**/api/m/network/summary', r => r.fulfill({ json: { online: true, viaLastCheckAt: new Date().toISOString(), latencyMs: 23, down: 2, note: 'Online.' } }));
    await p.click('#net'); await p.waitForTimeout(500);
    const withMod = await p.evaluate(() => document.getElementById('pop').textContent);
    check('with the module: latency and the number of watched sites down', /23 ms/.test(withMod) && /Watched sites down\s*2/.test(withMod), withMod.slice(0, 200));
    await p.screenshot({ path: `${SHOTS}/network_module_1366x768_light.png` });
    await p.unroute('**/api/m/network/summary'); await p.route('**/api/m/network/summary', r => r.fulfill({ status: 404, json: { error: 'off' } }));
    await p.evaluate(() => window.apd.refresh()); await p.click('#net'); await p.click('#net'); await p.waitForTimeout(500);
    check('a 404 from the module leaves the icon working', await p.evaluate(() => document.getElementById('net').dataset.state === 'up' && !document.getElementById('pop').hidden));
    check('network: no page errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  } finally { await ctx.close(); }
}

// ---- 4: switching a module on in Settings › Modules keeps the place, the focus and adds the menu place without a reload
async function moduleChecks(b) {
  await t.core.modules.set('studio', false);
  const { ctx, p, errs } = await open(b, 1366, 768, 'light', '#/settings/modules');
  try {
    await p.evaluate(() => { window.__noReload = true; });
    const last = await p.evaluate(() => { const s = [...document.querySelectorAll('#view [data-module]')]; return s[s.length - 1].getAttribute('data-module'); });
    const sw = p.locator(`#view [data-module="${last}"]`);
    await sw.scrollIntoViewIfNeeded(); 
    const before = await p.evaluate((id) => ({ top: (document.getElementById('view').scrollTop + document.getElementById('pane').scrollTop), on: document.querySelector(`[data-module="${id}"]`).getAttribute('aria-pressed'), menu: document.getElementById('menu').children.length }), last);
    await sw.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(2500);
    const after = await p.evaluate((id) => ({ top: (document.getElementById('view').scrollTop + document.getElementById('pane').scrollTop), on: document.querySelector(`[data-module="${id}"]`)?.getAttribute('aria-pressed'), focus: document.activeElement?.getAttribute('data-module'), menu: document.getElementById('menu').children.length, same: window.__noReload === true }), last);
    check(`switching on the last module (${last}) at 1366x768 keeps the scroll offset, the focus, no reload`, before.top > 100 && Math.abs(after.top - before.top) < 2 && after.focus === last && after.same && after.on !== before.on, JSON.stringify({ before, after }));
    await p.screenshot({ path: `${SHOTS}/modules_switched_1366x768_light.png` });
    await sw.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(2000);
    const back = await p.evaluate((id) => ({ top: (document.getElementById('view').scrollTop + document.getElementById('pane').scrollTop), focus: document.activeElement?.getAttribute('data-module'), same: window.__noReload === true }), last);
    check('switching it off again: same place, same focus', Math.abs(back.top - before.top) < 2 && back.focus === last && back.same, JSON.stringify(back));
    // a module with a menu place: the place appears and goes without a reload
    await p.evaluate(() => { location.hash = '#/settings/modules?module=studio'; }); await p.waitForTimeout(900);
    const st = p.locator('#view [data-module="studio"]'); const top0 = await p.evaluate(() => (document.getElementById('view').scrollTop + document.getElementById('pane').scrollTop));
    await st.click(); await p.waitForTimeout(2000);
    const s1 = await p.evaluate(() => ({ place: !!document.querySelector('#menu .nav[data-v="studio"]'), top: (document.getElementById('view').scrollTop + document.getElementById('pane').scrollTop), same: window.__noReload === true }));
    check('Studio switched on: its menu place appears in place, the page stays where it was', s1.place && s1.same && Math.abs(s1.top - top0) < 2, JSON.stringify({ top0, ...s1 }));
    check('modules: no page errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  } finally { await ctx.close(); }
}

// ---- 7, 8: the desk's address in General; the installed app; slow Chat routes leave no blank card
async function settingsChecks(b) {
  const { ctx, p, errs } = await open(b, 1366, 768, 'light', '#/settings/general');
  try {
    const g = await p.evaluate(() => ({ addr: document.getElementById('desk-address')?.textContent, copy: !!document.querySelector('#desk-address + button'), text: document.getElementById('view').textContent }));
    check('Settings › General: the address with Copy and how to open or install it', g.addr === t.base && g.copy && /Open this address in Chrome or Edge on this PC\. To keep it handy, install it as an app from the browser's menu\./.test(g.text), JSON.stringify({ addr: g.addr, copy: g.copy }));
    await p.screenshot({ path: `${SHOTS}/settings_general_1366x768_light.png` });
    const cdp = await ctx.newCDPSession(p);
    const inst = await cdp.send('Page.getInstallabilityErrors');
    inst.installabilityErrors = inst.installabilityErrors.filter(e => e.errorId !== 'in-incognito');   // a test browser profile is always private
    const man = await cdp.send('Page.getAppManifest');
    check('Chrome finds the manifest and can install the desk as an app', !inst.installabilityErrors.length && /AP Desk/.test(man.data || '') && !man.errors.length, JSON.stringify({ inst: inst.installabilityErrors, errors: man.errors }));
    // slow Chat routes: Settings is drawn at once and says it is still reading
    await p.route('**/api/m/chat/**', async (r) => { await wait(6000); r.continue().catch(() => {}); });
    await p.evaluate(() => { location.hash = '#/settings/appearance'; }); await p.waitForTimeout(300);
    const t0 = Date.now(); await p.evaluate(() => { location.hash = '#/settings/general'; });
    await p.waitForSelector('#desk-address', { timeout: 3000 }).catch(() => {});
    const slow = await p.evaluate(() => ({ cards: document.querySelectorAll('#view .card').length, sel: document.getElementById('answer-length')?.selectedOptions[0]?.textContent, disabled: document.getElementById('answer-length')?.disabled }));
    check('Chat routes slow: Settings › General is all there at once, the answer length says Reading', Date.now() - t0 < 2000 && slow.cards >= 3 && slow.sel === 'Reading…' && slow.disabled === true, JSON.stringify({ ms: Date.now() - t0, ...slow }));
    await p.screenshot({ path: `${SHOTS}/settings_slow_chat_1366x768_light.png` });
    check('settings: no page errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  } finally { await ctx.close(); }
}

// ---- the look: the Doctor icon in the top bar, the footer line, the shared saved tick
async function lookChecks(b) {
  for (const [w, hgt] of [[1366, 768], [390, 844]]) {
    const { ctx, p, errs } = await open(b, w, hgt, 'dark', '#/home');
    try {
      t.core.settings.set('ui.doctorLast', null);
      await p.reload(); await p.waitForSelector('#menu .nav'); await p.waitForTimeout(600);
      const d = await p.evaluate(() => { const doc = document.getElementById('doc'), net = document.getElementById('net'), r = doc.getBoundingClientRect(), bar = document.querySelector('.bar').getBoundingClientRect();
        return { shown: !doc.hidden && r.width > 0, beside: doc.nextElementSibling === net, inBar: r.top >= bar.top && r.bottom <= bar.bottom && r.right <= bar.right, inMenu: !!document.querySelector('#menu .nav[data-v="doctor"]'), mark: !!doc.querySelector('.probdot'), name: doc.getAttribute('aria-label'), outline: !!doc.querySelector('svg[fill="none"]') }; });
      check(`${w}x${hgt}: Doctor is a quiet outline icon beside the network icon, not in the menu, no mark before a check`, d.shown && d.beside && d.inBar && !d.inMenu && !d.mark && d.outline && /Doctor/.test(d.name), JSON.stringify(d));
      if (w === 1366) {
        await p.click('#doc'); await p.waitForTimeout(500);
        check('the Doctor icon opens the Doctor page', await p.evaluate(() => location.hash === '#/doctor' && !!document.getElementById('doc-check')));
        await p.route('**/api/m/doctor/check', (r) => r.fulfill({ json: { at: new Date().toISOString(), atText: 'now', problems: 2, checks: [{ id: 'a', name: 'A model answers', state: 'problem', line: 'No model answered.' }, { id: 'b', name: 'Disk', state: 'problem', line: 'Low disk.' }], learned: null } }));
        await p.click('#doc-check'); await p.waitForTimeout(600);
        const after = await p.evaluate(() => ({ mark: !!document.querySelector('#doc .probdot'), name: document.getElementById('doc').getAttribute('aria-label') }));
        await p.reload(); await p.waitForSelector('#menu .nav'); await p.waitForTimeout(600);
        const kept = await p.evaluate(() => !!document.querySelector('#doc .probdot'));
        check('a check that found problems puts a small mark on the Doctor icon, kept after a reload', after.mark && /2 problems/.test(after.name) && kept, JSON.stringify({ ...after, kept }));
        await p.unroute('**/api/m/doctor/check');
        await p.screenshot({ path: `${SHOTS}/doctor_icon_${w}x${hgt}_dark.png`, clip: { x: 0, y: 0, width: w, height: 70 } });
      }
      // the footer: one line, Ready when nothing runs, the version, an announced activity while it lasts, a press opens the Tracker
      await p.evaluate(() => { location.hash = '#/home'; }); await p.waitForTimeout(400);
      const f = await p.evaluate(() => { const el = document.getElementById('foot'), r = el.getBoundingClientRect(); return { shown: r.height > 0, h: Math.round(r.height), inView: r.left >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5, now: document.getElementById('foot-now').textContent, ver: document.getElementById('foot-ver').textContent, verShown: document.getElementById('foot-ver').offsetWidth > 0, nowrap: getComputedStyle(el).whiteSpace, pageScroll: document.documentElement.scrollWidth - innerWidth }; });
      const ver = t.desk.core?.version || (await t.call('/api/state')).json?.version;
      check(`${w}x${hgt}: the footer is one line inside the window: Ready, and the version where there is room`, f.shown && f.h <= 32 && f.inView && f.now === 'Ready' && f.nowrap === 'nowrap' && f.pageScroll <= 0 && (w < 420 || f.ver === 'Version ' + ver), JSON.stringify({ ...f, want: ver }));
      const a = await p.evaluate(async () => { const end = window.apd.announce('Scanning this PC…'); await new Promise(r => setTimeout(r, 50)); const on = document.getElementById('foot-now').textContent; const spin = !!document.querySelector('#foot .fspin'); end(); await new Promise(r => setTimeout(r, 50)); return { on, spin, off: document.getElementById('foot-now').textContent }; });
      check(`${w}x${hgt}: a page announces an activity: the footer says it while it lasts, then Ready`, a.on === 'Scanning this PC…' && a.spin && a.off === 'Ready', JSON.stringify(a));
      await p.screenshot({ path: `${SHOTS}/footer_${w}x${hgt}_dark.png` });
      await p.click('#foot'); await p.waitForTimeout(400);
      check(`${w}x${hgt}: a press on the footer opens the Tracker`, await p.evaluate(() => location.hash === '#/tracker'));
      check(`${w}x${hgt}: look checks: no page errors`, errs.length === 0, errs.join(' | ').slice(0, 200));
    } finally { await ctx.close(); }
  }
  // the saved tick: Saving…, then a drawn tick named "Saved"; on failure a cross with the reason, and the old value back
  const { ctx, p, errs } = await open(b, 1366, 768, 'light', '#/settings/general');
  try {
    t.core.settings.set('companyName', 'Old name');
    await p.reload(); await p.waitForSelector('input[data-key="companyName"]');
    await p.route('**/api/settings', async (r) => { if (r.request().method() === 'POST') await wait(400); r.continue().catch(() => {}); });
    await p.fill('input[data-key="companyName"]', 'New name'); await p.press('input[data-key="companyName"]', 'Tab');
    await p.waitForTimeout(120);
    const busy = await p.evaluate(() => { const m = document.querySelector('input[data-key="companyName"]').parentElement.querySelector('.saved'); return { text: m.textContent, state: m.dataset.saved }; });
    await p.waitForTimeout(800);
    const ok = await p.evaluate(() => { const m = document.querySelector('input[data-key="companyName"]').parentElement.querySelector('.saved'); return { state: m.dataset.saved, tick: !!m.querySelector('svg path'), title: m.title, name: m.getAttribute('aria-label'), shownText: [...m.querySelectorAll('span')].filter(x => x.getBoundingClientRect().width > 1).map(x => x.textContent).join(''), weight: getComputedStyle(m).fontWeight }; });
    check('Settings › General: a field shows Saving… while it saves', busy.state === 'busy' && /Saving…/.test(busy.text), JSON.stringify(busy));
    check('Settings › General: then a small drawn tick, "Saved" as its hover text and name, no bold', ok.state === 'ok' && ok.tick && ok.title === 'Saved' && ok.name === 'Saved' && ok.shownText === '' && Number(ok.weight) < 600 && t.core.settings.get('companyName') === 'New name', JSON.stringify(ok));
    await p.screenshot({ path: `${SHOTS}/saved_tick_1366x768_light.png` });
    await p.unroute('**/api/settings');
    await p.route('**/api/settings', (r) => r.request().method() === 'POST' ? r.fulfill({ status: 400, json: { error: 'The desk is busy' } }) : r.continue());
    await p.fill('input[data-key="companyName"]', 'Third name'); await p.press('input[data-key="companyName"]', 'Tab'); await p.waitForTimeout(500);
    const bad = await p.evaluate(() => { const i = document.querySelector('input[data-key="companyName"]'), m = i.parentElement.querySelector('.saved'); return { state: m.dataset.saved, cross: !!m.querySelector('svg'), text: m.textContent, value: i.value }; });
    check('Settings › General: a failed save shows a cross with the reason and keeps the old value', bad.state === 'err' && bad.cross && /Not saved: The desk is busy/.test(bad.text) && bad.value === 'New name', JSON.stringify(bad));
    await p.unroute('**/api/settings');
    check('saved tick: no page errors', errs.length === 0, errs.join(' | ').slice(0, 200));
  } finally { await ctx.close(); }
}
/** A fresh desk in a browser that never opened it: dark. The owner's own choice of light is kept across a reload. */
async function freshThemeChecks() {
  const d = await testDesk({ modules: [] }); const b = await chromium.launch();
  try {
    d.core.settings.set('onboarded', true);
    const ctx = await b.newContext({ viewport: { width: 1366, height: 768 }, colorScheme: 'light' }); const p = await ctx.newPage();
    await p.goto(d.base + '/#/home'); await p.waitForSelector('#menu .nav'); await p.waitForTimeout(500);
    const th = await p.evaluate(() => ({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.documentElement).getPropertyValue('--desk').trim() }));
    check('a fresh desk opens in the dark theme, even on a PC in light mode', th.theme === 'dark' && th.bg === '#06061a', JSON.stringify(th));
    await p.click('#theme'); await p.waitForTimeout(400);
    await p.reload(); await p.waitForSelector('#menu .nav'); await p.waitForTimeout(500);
    const kept = await p.evaluate(() => document.documentElement.dataset.theme);
    const ctx2 = await b.newContext({ viewport: { width: 1366, height: 768 } }); const p2 = await ctx2.newPage();
    await p2.goto(d.base + '/#/home'); await p2.waitForSelector('#menu .nav'); await p2.waitForTimeout(500);
    const other = await p2.evaluate(() => document.documentElement.dataset.theme);
    check('the owner\'s choice of light is kept: after a reload and in another browser', kept === 'light' && other === 'light' && d.core.settings.get('ui.themeChosen') === true, JSON.stringify({ kept, other }));
    await ctx.close(); await ctx2.close();
  } finally { await b.close(); await d.close(); }
}

// ---- 5, 8: first start offers the local model; nothing is downloaded without Save; slow Chat routes
async function firstStartChecks() {
  const b = await chromium.launch();
  const fresh = async (opts = {}) => {
    const d = await testDesk({ modules: ['chat', 'agents', 'models'] });
    const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } }); const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    const gets = []; await p.route('**/api/local-engine/get', (r) => { gets.push(r.request().postDataJSON()); r.fulfill({ json: { downloads: [] } }); });
    if (opts.plan) await p.route('**/api/local-engine/plan*', (r) => r.fulfill({ json: opts.plan }));
    if (opts.slowChat) await p.route('**/api/m/chat/**', async (r) => { await wait(6000); r.continue().catch(() => {}); });
    if (opts.offline) d.core.settings.set('online', false);
    if (opts.hw) { d.core.localEngine.hardwareFn = typeof opts.hw === 'function' ? opts.hw : async () => opts.hw; d.core.localEngine.hw = null; }
    await p.goto(d.base + '/#/chat'); await p.waitForSelector('#roles .role');
    const t0 = Date.now(); await p.click(`#roles .role >> nth=${opts.role ?? 2}`);
    await p.waitForSelector('#onb-about', { timeout: 3000 }).catch(() => {});
    const ms = Date.now() - t0;
    return { d, ctx, p, errs, gets, ms, close: async () => { await ctx.close(); await d.close(); } };
  };
  const box = (p) => p.evaluate(() => { const cb = document.getElementById('onb-local'); return { checked: cb?.checked, disabled: cb?.disabled, text: document.querySelector('[data-apd="local-model"]')?.textContent || '' }; });
  try {
    let f = await fresh({ slowChat: true, role: 1 });   // Sales: two agents left unticked, so Save asks Chat to fit the rooms
    check('Chat routes slow: the first-start card is there at once', f.ms < 2000 && await f.p.evaluate(() => /What do you do\?/.test(document.querySelector('#onb .card').textContent)), `${f.ms} ms`);
    await until(async () => (await box(f.p)).disabled === false, 8000);
    let bx = await box(f.p);
    const plan = (await f.d.call('/api/local-engine/plan')).json;
    check('first start: an unticked box (nothing is ticked for him) with the model, its engine and the total size, and the plain line', !bx.checked && !bx.disabled && bx.text.includes(`${plan.model.name} and its engine, ${plan.totalText}`) && /It runs on this PC and works without the internet/.test(bx.text) && /Choose another/.test(bx.text), bx.text.slice(0, 200));
    await f.p.click('[data-apd="local-model"] button:has-text("Choose another")'); await f.p.waitForTimeout(200);
    const choices = await f.p.evaluate(() => [...document.querySelectorAll('[name="onb-model"]')].map(r => r.closest('label').textContent));
    check('Choose another lists the plan\'s choices with sizes', choices.length === plan.choices.length && plan.choices.every((c, i) => choices[i].includes(c.name) && choices[i].includes(c.sizeText)), choices.join(' | ').slice(0, 200));
    const small = plan.choices.find(c => c.fits && c.id !== plan.model.id);
    await f.p.check(`[name="onb-model"][value="${small.id}"]`); await f.p.waitForTimeout(800);
    bx = await box(f.p);
    const plan2 = (await f.d.call('/api/local-engine/plan?model=' + small.id)).json;
    check('choosing another updates the name and the total', bx.text.includes(`${small.name} and its engine, ${plan2.totalText}`), bx.text.slice(0, 160));
    await f.p.screenshot({ path: `${SHOTS}/first_start_local_1366x768_light.png` });
    check('nothing is downloaded before Save', f.gets.length === 0 && !(await f.d.call('/api/downloads')).json.downloads.length);
    const t1 = Date.now(); await f.p.click('#onb .btn:has-text("Save")');
    await until(() => f.p.evaluate(() => document.getElementById('onb').hidden), 4000);
    check('Save with the box ticked asks for that model, and does not wait on the slow Chat routes', f.gets.length === 1 && f.gets[0].model === small.id && Date.now() - t1 < 3000, JSON.stringify({ gets: f.gets, ms: Date.now() - t1 }));
    check('first start: no page errors', f.errs.length === 0, f.errs.join(' | ').slice(0, 200));
    await f.close();
    f = await fresh();
    await until(async () => (await box(f.p)).disabled === false, 8000);
    await f.p.click('#onb .btn:has-text("Skip for now")'); await f.p.waitForTimeout(800);
    check('Skip never downloads anything', f.gets.length === 0 && !(await f.d.call('/api/downloads')).json.downloads.length);
    await f.close();
    f = await fresh({ offline: true });
    await f.p.waitForTimeout(1500); bx = await box(f.p);
    check('Offline: the box is unticked and disabled with the reason', !bx.checked && bx.disabled && /Offline/.test(bx.text), bx.text.slice(0, 160));
    await f.p.screenshot({ path: `${SHOTS}/first_start_offline_1366x768_light.png` });
    await f.close();
    f = await fresh({ plan: { ok: false, reason: 'There is no ready-made llama.cpp build for this PC (linux riscv64).', model: null, choices: [], totalBytes: 0 } });
    await f.p.waitForTimeout(1500); bx = await box(f.p);
    check('no build fits: unticked and disabled with the plain reason', !bx.checked && bx.disabled && /no ready-made llama\.cpp build/.test(bx.text), bx.text.slice(0, 160));
    await f.p.click('#onb .btn:has-text("Save")'); await f.p.waitForTimeout(800);
    check('then Save downloads nothing', f.gets.length === 0);
    await f.close();
    // what fits is decided from the whole memory; free memory now is only a note; there is always a choice
    const radios = (p) => p.evaluate(() => [...document.querySelectorAll('[name="onb-model"]')].map(r => ({ id: r.value, fits: r.dataset.fits === 'true', disabled: r.disabled, visible: !!r.offsetParent, text: r.closest('label').textContent })));
    const extra = (p) => p.evaluate(() => { const g = (k) => document.querySelector(`[data-apd="${k}"]`); return { free: g('local-model-free')?.hidden ? '' : g('local-model-free')?.textContent, warn: g('local-model-warn')?.hidden ? '' : g('local-model-warn')?.textContent, open: !!g('local-model-open') && !g('local-model-open').hidden }; });
    const pickAndSave = async (f, id, label) => {
      await f.p.evaluate(() => { const b = [...document.querySelectorAll('[data-apd="local-model"] button')].find(x => x.textContent === 'Choose another'); if (b && b.getAttribute('aria-expanded') !== 'true') b.click(); });
      await f.p.check(`[name="onb-model"][value="${id}"]`); await until(async () => (await box(f.p)).text.includes('Granite') && !(await box(f.p)).text.includes('Checking…'), 4000); await f.p.waitForTimeout(200);
      const bx = await box(f.p), x = await extra(f.p);
      await f.p.click('#onb .btn:has-text("Save")'); await until(() => f.p.evaluate(() => document.getElementById('onb').hidden), 4000);
      check(`${label}: a choice can be made and Save asks for it`, bx.checked && !bx.disabled && f.gets.length === 1 && f.gets[0].model === id, JSON.stringify({ gets: f.gets, bx: bx.text.slice(0, 120) }));
      return x;
    };
    f = await fresh({ hw: { ramGb: 16, ramFreeGb: 1.5, gpu: null, line: 'Test PC with 16 GB of memory.' } });
    const nPins = f.d.core.localEngine.pins.models.list.length;
    await until(async () => (await box(f.p)).disabled === false, 8000); bx = await box(f.p); let x = await extra(f.p); let rs = await radios(f.p);
    check('16 GB PC with 1.5 GB free: a model is offered (unticked until he ticks it), with the "close some programs" note, and every model listed', !bx.checked && !bx.disabled && /Granite 4\.2 3B and its engine/.test(bx.text) && /^Close some programs before you use it: it needs about 3\.2 GB and about 1\.5 GB is free right now\.$/.test(x.free) && rs.length === nPins && rs.every(r => !r.disabled && /needs about [\d.]+ GB/i.test(r.text)), JSON.stringify({ text: bx.text.slice(0, 200), x, n: rs.length }));
    await f.p.screenshot({ path: `${SHOTS}/first_start_little_free_1366x768_light.png` });
    await pickAndSave(f, 'granite-4.0-1b', '16 GB PC with 1.5 GB free');
    check('16 GB PC: no page errors', f.errs.length === 0, f.errs.join(' | ').slice(0, 200)); await f.close();
    // the owner unticks the box, then presses Check again: his untick stays, and Save asks for no model
    f = await fresh({ hw: { ramGb: 16, ramFreeGb: 1.5, gpu: null, line: 'Test PC with 16 GB of memory.' } });
    await until(async () => (await box(f.p)).disabled === false, 8000);
    await f.p.check('#onb-local'); await f.p.uncheck('#onb-local');   // he ticks it, then changes his mind
    const againShown = await f.p.isVisible('[data-apd="local-model"] button:has-text("Check again")');
    await f.p.click('[data-apd="local-model"] button:has-text("Check again")');
    await until(async () => !(await box(f.p)).text.includes('Checking…'), 4000); await f.p.waitForTimeout(300); bx = await box(f.p);
    check('16 GB PC: Check again after an untick leaves the box unticked', againShown && !bx.checked && !bx.disabled, JSON.stringify({ againShown, bx: { checked: bx.checked, disabled: bx.disabled } }));
    await f.p.click('#onb .btn:has-text("Save")'); await until(() => f.p.evaluate(() => document.getElementById('onb').hidden), 4000);
    check('16 GB PC: then Save asks for no model', f.gets.length === 0, JSON.stringify(f.gets)); await f.close();
    f = await fresh({ hw: { ramGb: 8, ramFreeGb: 6, gpu: null, line: 'Test PC with 8 GB of memory.' } });
    await until(async () => (await box(f.p)).disabled === false, 8000); bx = await box(f.p); rs = await radios(f.p);
    const big = rs.find(r => r.id === 'granite-4.2-8b');
    check('8 GB PC with no graphics card: the 3B is the most offered; the 8B is listed with the reason and can be picked', !bx.checked && !bx.disabled && /Granite 4\.2 3B and its engine/.test(bx.text) && big && !big.fits && !big.disabled && /more than this PC has/.test(big.text), JSON.stringify({ text: bx.text.slice(0, 160), big }));
    x = await pickAndSave(f, 'granite-4.2-8b', '8 GB PC, the 8B by hand');
    check('8 GB PC: choosing the 8B shows the one plain warning', x.warn === 'This model needs more memory than this PC has. It may be very slow or not start.', JSON.stringify(x));
    await f.close();
    f = await fresh({ hw: { ramGb: 2, ramFreeGb: 1, gpu: null, line: 'Test PC with 2 GB of memory.' } });
    await until(async () => (await radios(f.p)).length > 0, 8000); await f.p.waitForTimeout(300); bx = await box(f.p); x = await extra(f.p); rs = await radios(f.p);
    check('2 GB PC: none recommended, unticked, why in one line, the list shown and Open Models', !bx.checked && /2 GB of memory/.test(bx.text) && /none is recommended/.test(bx.text) && rs.length === nPins && rs.every(r => r.visible && !r.disabled && !r.fits) && x.open, JSON.stringify({ text: bx.text.slice(0, 220), x, rs: rs.map(r => r.id) }));
    await f.p.screenshot({ path: `${SHOTS}/first_start_none_fits_1366x768_light.png` });
    x = await pickAndSave(f, 'granite-4.0-1b', '2 GB PC, the 1B by hand');
    check('2 GB PC: choosing one shows the warning', /needs more memory than this PC has/.test(x.warn), JSON.stringify(x));
    check('2 GB PC: no page errors', f.errs.length === 0, f.errs.join(' | ').slice(0, 200)); await f.close();
    f = await fresh({ hw: { ramGb: 2, ramFreeGb: 1, gpu: null } }); await f.p.setViewportSize({ width: 390, height: 844 });
    await until(async () => (await extra(f.p)).open, 8000);
    await f.p.screenshot({ path: `${SHOTS}/first_start_none_fits_390x844_light.png` });
    await f.p.click('[data-apd="local-model-open"]'); await until(() => f.p.evaluate(() => document.getElementById('onb').hidden), 4000);
    check('2 GB PC: Open Models saves the step without the model and opens Models', f.gets.length === 0 && await f.p.evaluate(() => document.getElementById('onb').hidden && location.hash === '#/models'), await f.p.evaluate(() => location.hash));
    await f.close();
    f = await fresh({ hw: async () => { throw new Error('no answer'); } });
    await until(async () => (await radios(f.p)).length > 0, 8000); rs = await radios(f.p);
    const scanPlan = (await f.d.call('/api/local-engine/plan')).json;
    check('a hardware scan that fails: memory from the system count, the list is still there', scanPlan.hardware.memoryFrom === 'system' && rs.length === nPins, JSON.stringify({ from: scanPlan.hardware.memoryFrom, n: rs.length }));
    await pickAndSave(f, 'granite-4.0-1b', 'a scan that fails');
    await f.close();
    // phone width: the card fits
    f = await fresh(); await f.p.setViewportSize({ width: 390, height: 844 }); await until(async () => (await box(f.p)).disabled === false, 8000);
    await f.p.screenshot({ path: `${SHOTS}/first_start_local_390x844_light.png` }); await f.close();
  } finally { await b.close(); }
}

// ---- 6: the code for another browser, shown in the owner's paired window only, for 60 seconds
async function pairChecks() {
  const d = await testDesk({ pairing: true });
  const b = await chromium.launch();
  try {
    let paired;   // the owner's browser, paired by the one-time link: the second size reuses its cookie
    for (const [w, hgt, theme] of [[1366, 768, 'light'], [390, 844, 'dark']]) {
      const ctx = await b.newContext({ viewport: { width: w, height: hgt }, ...(paired ? { storageState: paired } : {}) }); const p = await ctx.newPage();
      const errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.clock.install();
      await p.addInitScript((th) => { try { localStorage.setItem('apd-theme', th); } catch {} }, theme);
      d.core.settings.set('onboarded', true); d.core.settings.set('theme', theme);
      if (!paired) await p.goto(d.base + d.desk.firstOpenPath());   // the owner's browser: paired by the launcher's one-time link
      await p.goto(d.base + '/#/settings/security'); await p.waitForSelector('[data-apd="pair"]');
      await p.click('[data-apd="pair"] button:has-text("Show code")'); await p.waitForTimeout(400);
      const shown = await p.evaluate(() => ({ text: document.getElementById('pair-code').textContent, copies: [...document.querySelectorAll('#pair-code button')].map(x => x.getAttribute('aria-label') || x.textContent) }));
      check(`${w}x${hgt}: Show code shows the code, the address and a copy button for the address only`, shown.text.includes(`${d.desk.pairCode.slice(0, 3)} ${d.desk.pairCode.slice(3)}`) && shown.text.includes(d.base) && shown.copies.filter(x => /Copy/.test(x)).length === 1 && shown.copies.includes('Copy the address'), JSON.stringify(shown).slice(0, 220));
      await p.locator('#pair-code').scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${SHOTS}/settings_show_code_${w}x${hgt}_${theme}.png` });
      await p.clock.runFor(61000); await p.waitForTimeout(200);
      check(`${w}x${hgt}: after 60 seconds the code is hidden again`, await p.evaluate((c) => !document.getElementById('pair-code').textContent.includes(c.slice(0, 3) + ' ' + c.slice(3)) && !!document.querySelector('[data-apd="pair"] button:not([hidden])'), d.desk.pairCode));
      check(`${w}x${hgt}: pairing: no page errors`, errs.length === 0, errs.join(' | ').slice(0, 200));
      paired = await ctx.storageState(); await ctx.close();
    }
    // another browser (not paired) gets neither the page nor the code
    const other = await b.newContext(); const q = await other.newPage(); await q.goto(d.base + '/');
    const r = await q.evaluate(async () => { try { return (await fetch('/api/security/pair-code', { method: 'POST' })).status; } catch { return 'blocked by the pairing page'; } });
    const r2 = (await q.request.post(d.base + '/api/security/pair-code')).status();
    check('a browser that is not paired is refused the code', (r === 'blocked by the pairing page' || r === 401 || r === 403) && (r2 === 401 || r2 === 403), `${r}, ${r2}`);
    await other.close();
  } finally { await b.close(); await d.close(); }
}
