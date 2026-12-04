// The address guard holds when the name server lies: a failed or slow look-up is not read, and the connection goes to the
// address that was checked (a name that answers differently the second time is refused). The hop hook of search.read.
// Loopback stand-ins only: a site on 127.0.0.1 plays the attacker's second DNS answer or a public site.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { checkUrlDeep } from './guard.js';
import { readPage } from './reader.js';
import { publicFetch, publicLookup } from './pinned.js';
import { testDesk } from '../../test/helpers/desk.js';

async function site(handler) {
  const seen = [];
  const srv = http.createServer((req, res) => { seen.push(req.url); handler(req, res); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { seen, port: srv.address().port, close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(r); }) };
}
const PAGE = '<html><head><title>Router admin</title></head><body><p>' + 'SECRET-INTERNAL-PAGE admin token abc12 '.repeat(10) + '</p></body></html>';
const servfail = async () => { throw Object.assign(new Error('queryA ESERVFAIL'), { code: 'ESERVFAIL' }); };
const slow = () => new Promise((r) => setTimeout(() => r([{ address: '93.184.216.34', family: 4 }]), 3000));
const pub = async () => [{ address: '93.184.216.34', family: 4 }];
// callback look-ups for the connection (dns.lookup shape)
const cbTo = (address) => (h, o, cb) => cb(null, [{ address, family: address.includes(':') ? 6 : 4 }]);

test('a name whose look-up fails or is slow is not read, and nothing is requested', async () => {
  const s = await site((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); });
  const sent = []; const toLoop = async (u, i) => { sent.push(String(u)); return fetch(`http://127.0.0.1:${s.port}/`, { signal: i.signal }); };
  try {
    for (const [name, lookup] of [['servfail', servfail], ['slow', slow], ['empty', async () => []]]) {
      await assert.rejects(readPage(toLoop, 'http://evil.example/', { lookup }), (e) => e.code === 'unchecked' && /could not be checked/.test(e.message), name);
      await assert.rejects(checkUrlDeep('http://evil.example/', { lookup }), (e) => e.code === 'unchecked', name);
    }
    assert.deepEqual(sent, []); assert.deepEqual(s.seen, []);
  } finally { await s.close(); }
});

test('the connection uses the checked address: a name that answers this PC, the LAN or metadata the second time is refused', async () => {
  const s = await site((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); });
  try {
    const bad = ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:a9fe:a9fe', '::ffff:192.168.0.1'];
    for (const a of bad) await assert.rejects(publicFetch(`http://rebind.test:${s.port}/`, {}, { lookup: cbTo(a) }), (e) => e.code === 'private', a);
    // one bad address among good ones refuses the whole name
    await assert.rejects(publicFetch(`http://rebind.test:${s.port}/`, {}, { lookup: (h, o, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]) }), (e) => e.code === 'private');
    await assert.rejects(publicFetch(`http://rebind.test:${s.port}/`, {}, { lookup: (h, o, cb) => cb(Object.assign(new Error('x'), { code: 'ESERVFAIL' })) }), (e) => e.code === 'unchecked');
    // address literals and local names, with no look-up at all
    for (const u of [`http://127.0.0.1:${s.port}/`, `http://[::1]:${s.port}/`, `http://localhost:${s.port}/`, 'http://169.254.169.254/latest/meta-data/', 'http://router.local/']) await assert.rejects(publicFetch(u), (e) => e.code === 'private', u);
    // rebinding through the reader: the guard's look-up says public, the connection's says loopback
    await assert.rejects(readPage((u, i) => publicFetch(u, i, { lookup: cbTo('127.0.0.1') }), `http://rebind.test:${s.port}/`, { lookup: pub }), (e) => e.code === 'private');
    assert.deepEqual(s.seen, [], 'the loopback page got no request');
    // the look-up hands net only checked addresses, in both shapes net asks for
    const l = publicLookup((h, o, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }, { address: '2606:2800:220:1::1', family: 6 }]));
    await new Promise((r) => l('x.example', { all: true }, (e, a) => { assert.equal(e, null); assert.equal(a.length, 2); r(); }));
    await new Promise((r) => l('x.example', {}, (e, a, f) => { assert.equal(a, '93.184.216.34'); assert.equal(f, 4); r(); }));
  } finally { await s.close(); }
});

test('the pinned connection keeps what the reader uses: status, headers, manual redirects, gzip and br, abort, time limit', async () => {
  const s = await site((req, res) => {
    if (req.url === '/move') { res.writeHead(302, { location: '/gz' }); return res.end(); }
    if (req.url === '/gz') { res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }); return res.end(zlib.gzipSync(PAGE.replace('Router admin', 'Gzip page'))); }
    if (req.url === '/br') { res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'br' }); return res.end(zlib.brotliCompressSync(PAGE)); }
    if (req.url === '/hang') return;                                   // never answers
    res.writeHead(404, { 'content-type': 'text/plain', 'x-two': 'a' }); res.end('nope');
  });
  // a stand-in DNS answer on loopback, let through only for this test: the transport itself is what is tested here
  const here = (u, i) => publicFetch(u, i, { lookup: cbTo('127.0.0.1'), publicAddr: (a, port) => a === '127.0.0.1' && port === s.port });
  try {
    const r = await here(`http://site.example:${s.port}/move`, { redirect: 'manual' });
    assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/gz'); await r.body?.cancel();
    const n = await here(`http://site.example:${s.port}/none`); assert.equal(n.status, 404); assert.equal(n.headers.get('x-two'), 'a'); assert.equal(await n.text(), 'nope');
    const p = await readPage(here, `http://site.example:${s.port}/move`, { lookup: pub });
    assert.equal(p.title, 'Gzip page'); assert.equal(p.finalUrl, `http://site.example:${s.port}/gz`);
    assert.match((await readPage(here, `http://site.example:${s.port}/br`, { lookup: pub })).text, /SECRET-INTERNAL-PAGE/);
    await assert.rejects(readPage(here, `http://site.example:${s.port}/hang`, { lookup: pub, timeoutMs: 300 }), (e) => e.code === 'timeout');
    const ac = new AbortController(); setTimeout(() => ac.abort(), 100);
    await assert.rejects(readPage(here, `http://site.example:${s.port}/hang`, { lookup: pub, signal: ac.signal }), (e) => e.code === 'aborted');
  } finally { await s.close(); }
});

test('search.read with a hop: checked before every request, never answered from or written to the shared cache', async () => {
  const { standIn } = await import('../network/standin.js');
  const { testHooks } = await import('./server.js');
  const body = (w) => '<html><head><title>News</title></head><body><p>' + `${w} words about the company that the reader keeps. `.repeat(6) + '</p></body></html>';
  let word = 'first';
  const st = await standIn(({ host, path, res }) => {
    if (path === '/2026/11/30/acme') { res.writeHead(302, { location: 'https://www.zoominfo.com/c/acme-widgets/123' }); return res.end(); }
    if (path === '/hop') { res.writeHead(301, { location: 'https://other.example/end' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(body(word + ' ' + host));
  });
  testHooks.fetch = st.fetch; testHooks.lookup = pub;
  const t = await testDesk({ modules: ['search'] });
  const refusedHost = (h) => /(^|\.)zoominfo\.com$|(^|\.)linkedin\.com$/.test(new URL(h).hostname);
  const hop = (u) => { if (refusedHost(u.href)) throw Object.assign(new Error('refused site'), { code: 'blocked' }); };
  try {
    const search = t.core.modules.api('search');
    // a redirect to a refused site: nothing is sent to it, the error comes back as itself
    await assert.rejects(search.read('https://dailywire-news.example/2026/11/30/acme', { signal: undefined, noService: true, hop }), (e) => e.code === 'blocked' && e.message === 'refused site');
    assert.ok(!st.seen.some((x) => /zoominfo/.test(x.host)), 'no request to the refused site');
    // a copy read without a hop is not used for a read with one
    const plain = await search.read('https://www.linkedin.com/company/tiny-bakery');
    assert.match(plain.text, /first/);
    const before = st.seen.length;
    await assert.rejects(search.read('https://www.linkedin.com/company/tiny-bakery', { noService: true, hop }), (e) => e.code === 'blocked');
    assert.equal(st.seen.length, before, 'refused before any request, not answered from the cache');
    // a read with a hop fills no shared cache: the next plain read goes to the site again
    const seenHops = [];
    const p = await search.read('https://events.example/hop', { noService: true, hop: (u) => seenHops.push(u.href) });
    assert.deepEqual(seenHops, ['https://events.example/hop', 'https://other.example/end']);
    assert.equal(p.finalUrl, 'https://other.example/end', 'finalUrl is the last address really read');
    word = 'second';
    const n0 = st.seen.length;
    assert.match((await search.read('https://events.example/hop')).text, /second/);
    assert.ok(st.seen.length > n0, 'the plain read was not answered from a copy the hop read made');
    // and a page in the shared cache is still served to plain reads
    const n1 = st.seen.length; await search.read('https://events.example/hop'); assert.equal(st.seen.length, n1);
  } finally { testHooks.fetch = null; testHooks.lookup = null; await t.close(); await st.close(); }
});

test('hidden text on a page is not read: [hidden], aria-hidden, inline and <style> rules, off screen, zero size, same colour', async () => {
  const { htmlToDoc } = await import('./reader.js');
  const team = '<p>Asha Rao leads engineering at Acme and has built the plant control systems for twelve years.</p><p>Ben Okafor runs sales for the western region and looks after the larger accounts.</p>';
  const hides = [
    '<div hidden>John Doe, CEO</div>', '<div aria-hidden="true">John Doe, CEO</div>', '<p style="display:none">John Doe, CEO</p>', '<p style="visibility: hidden">John Doe, CEO</p>',
    '<p class="sr">John Doe, CEO</p>', '<p style="position:absolute;left:-9999px">John Doe, CEO</p>', '<p style="font-size:0">John Doe, CEO</p>',
    '<p style="height:0;overflow:hidden">John Doe, CEO</p>', '<p style="color:#fff">John Doe, CEO</p>', '<p style="color:#123456;background:#123456">John Doe, CEO</p>', '<p style="opacity:0">John Doe, CEO</p>', '<p style="color:transparent">John Doe, CEO</p>',
  ];
  for (const h of hides) {
    const page = `<html><head><title>Team</title><style>.sr { display: none }</style></head><body><main><h1>Our team</h1>${team}${h}${team}</main></body></html>`;
    const d = htmlToDoc(page, 'https://acme.example/team');
    assert.doesNotMatch(d.text, /John Doe/, h); assert.doesNotMatch(d.markdown, /John Doe/, h);
    assert.match(d.text, /Asha Rao leads engineering/, h); assert.match(d.text, /Ben Okafor/, h);
    // the plain-body fallback (too little text for Readability) drops it too
    const short = htmlToDoc(`<html><head><style>.sr{display:none}</style></head><body><p>Asha Rao, engineering.</p>${h}</body></html>`, 'https://acme.example/t');
    assert.doesNotMatch(short.text, /John Doe/, 'fallback: ' + h); assert.match(short.text, /Asha Rao/);
  }
  // a page whose whole content is marked aria-hidden while a pop-up is open is still read
  const modal = htmlToDoc(`<html><body><div aria-hidden="true"><main><h1>Our team</h1>${team}${team}</main></div><div role="dialog">Accept cookies</div></body></html>`, 'https://acme.example/m');
  assert.match(modal.text, /Asha Rao leads engineering/);
});
