// Plumbing: the send rule. Real delivery is proved in modules/sales/real-check.mjs against a loopback SMTP server.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { testDesk } from '../../test/helpers/desk.js';
const { SMTPServer } = createRequire(import.meta.url)('smtp-server');

test('mail sends only with a granted approval, once', async () => {
  const got = [];
  const srv = new SMTPServer({ authOptional: true, disabledCommands: ['STARTTLS'], logger: false, onData(s, sess, cb) { s.resume(); s.on('end', () => { got.push(sess.envelope.rcptTo[0].address); cb(); }); } });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const t = await testDesk({ modules: ['mail'] });
  try {
    assert.equal((await t.call('/api/m/mail/state')).status, 404);
    await t.call('/api/modules/mail/on', { method: 'POST' });
    await t.call('/api/m/mail/accounts', { body: { email: 'me@desk.test', smtp: { host: '127.0.0.1', port: srv.server.address().port, tls: 'none' } } });
    const d = (await t.call('/api/m/mail/drafts', { body: { to: 'a@example.test', subject: 's', body: 'b' } })).json.draft;
    const api = t.core.modules.api('mail');
    assert.equal(d.approvalId, null); assert.equal(t.core.approval.listPending().length, 0, 'saving a draft creates no approval');
    await t.call(`/api/m/mail/drafts/${d.id}`, { method: 'PATCH', body: { body: 'b2' } });
    assert.equal(t.core.approval.listPending().length, 0, 'editing a draft creates no approval');
    assert.equal((await t.call(`/api/m/mail/drafts/${d.id}/send`, { method: 'POST' })).status, 409, 'a press that does not carry what was shown is refused');
    const ask = (await t.call(`/api/m/mail/drafts/${d.id}/send`, { body: (await t.call(`/api/m/mail/drafts/${d.id}`)).json.send })).json;
    assert.ok(ask.approvalId); d.approvalId = ask.approvalId;
    await assert.rejects(api.send({ draftId: d.id, approvalId: d.approvalId }), /No approval/);
    t.core.settings.set('online', false);
    const off = t.core.modules.api('mail'); const acct = off.accounts()[0];
    t.core.storage.run("UPDATE m_mail_accounts SET smtp_host = 'smtp.example.test', smtp_tls = 'ssl' WHERE id = ?", acct.id);
    await assert.rejects(api.send({ draftId: d.id, approvalId: d.approvalId }), (e) => e.code === 'offline' && /offline/.test(e.message));
    t.core.storage.run("UPDATE m_mail_accounts SET smtp_host = '127.0.0.1', smtp_tls = 'none' WHERE id = ?", acct.id);
    t.core.settings.set('online', true);
    await t.call(`/api/approvals/${d.approvalId}/approve`, { method: 'POST' });
    for (let i = 0; i < 30 && !got.length; i++) await new Promise(r => setTimeout(r, 100));
    assert.deepEqual(got, ['a@example.test']);
    await assert.rejects(api.send({ to: 'a@example.test', subject: 's', body: 'b2', approvalId: d.approvalId }), /No approval/);
    await t.call('/api/modules/mail/off', { method: 'POST' });
    assert.equal((await t.call('/api/m/mail/state')).status, 404);
  } finally { await t.close(); await new Promise(r => srv.close(r)); }
});

test('a mail draft with no address cannot be sent: the press is refused and no approval is asked; the page offers "Add an address"', async () => {
  const t = await testDesk({ modules: ['mail'] });
  try {
    await t.call('/api/modules/mail/on', { method: 'POST' });
    const d = (await t.call('/api/m/mail/drafts', { body: { to: '', subject: 'Hi', body: 'Hello. Could we talk?' } })).json.draft;
    const r = await t.call(`/api/m/mail/drafts/${d.id}/send`, { method: 'POST' });
    assert.equal(r.status, 409); assert.match(r.json.error, /no address/); assert.equal(t.core.approval.listPending().length, 0);
    const fs = await import('node:fs');
    assert.match(fs.readFileSync(new URL('./ui.js', import.meta.url), 'utf8'), /!d\.to \? \{ label: 'Add an address'/);
  } finally { await t.close(); }
});

test('Mail "Approve and send": the confirm shows the draft as stored now (To, subject, full body); an edit after the confirm is shown is refused; only the shown item is sent', async () => {
  const got = [];
  const srv = new SMTPServer({ authOptional: true, disabledCommands: ['STARTTLS'], logger: false, onData(s, sess, cb) { let raw = ''; s.on('data', c => { raw += c; }); s.on('end', () => { got.push({ to: sess.envelope.rcptTo[0].address, raw }); cb(); }); } });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const t = await testDesk({ modules: ['mail'] });
  try {
    await t.call('/api/modules/mail/on', { method: 'POST' });
    await t.call('/api/m/mail/accounts', { body: { email: 'me@desk.test', smtp: { host: '127.0.0.1', port: srv.server.address().port, tls: 'none' } } });
    const { confirmAndSend } = await import('./ui.js');
    const text = (n) => !n || typeof n !== 'object' ? String(n ?? '') : n.kids.map(text).join('');
    const confirms = []; let onConfirm = null;
    const ui = { h: (tag, attrs, ...kids) => ({ tag, kids: kids.flat(Infinity).filter(k => k != null) }),
      api: async (path, o = {}) => { const r = await t.call('/api/' + path, o); if (r.status >= 400) throw new Error(r.json?.error); return r.json; },
      confirm: async (node) => { confirms.push(text(node)); return onConfirm ? onConfirm() : true; },
      decide: async (id, d) => (await t.call(`/api/approvals/${id}/${d}`, { method: 'POST' })).json };
    const d = (await t.call('/api/m/mail/drafts', { body: { to: 'a@x.example', subject: 'Hi', body: 'Old body.' } })).json.draft;
    // the page's list still shows a@x; the draft is changed to b@y elsewhere
    await t.call(`/api/m/mail/drafts/${d.id}`, { method: 'PATCH', body: { to: 'b@y.example', body: 'New body, line one.\nLine two.' } });
    onConfirm = async () => { await t.call(`/api/m/mail/drafts/${d.id}`, { method: 'PATCH', body: { body: 'Changed while the confirm was open.' } }); return true; };
    await assert.rejects(confirmAndSend(ui, d.id), /The draft changed\. Look at it again\./);
    assert.match(confirms[0], /To: b@y\.example/); assert.match(confirms[0], /New body, line one\.\nLine two\./);
    assert.equal(t.core.approval.listPending().length, 0); await new Promise(r => setTimeout(r, 200)); assert.equal(got.length, 0);
    onConfirm = null;
    assert.equal((await confirmAndSend(ui, d.id)).status, 'approved');
    assert.match(confirms[1], /To: b@y\.example/); assert.match(confirms[1], /Subject: Hi/); assert.match(confirms[1], /Changed while the confirm was open\./);
    for (let i = 0; i < 30 && !got.length; i++) await new Promise(r => setTimeout(r, 100));
    assert.deepEqual(got.map(g => g.to), ['b@y.example']); assert.match(got[0].raw, /Changed while the confirm was open/);
  } finally { await t.close(); await new Promise(r => srv.close(r)); }
});

// ---- reading: a stand-in IMAP server in this process (no socket), the real parser and the real store ----
import fs from 'node:fs';
import { imap } from './server.js';
import { parseMessage } from './read.js';
const fx = (n) => fs.readFileSync(new URL('./fixtures/read/' + n, import.meta.url));
function fakeImap() {
  const box = { uidValidity: 7n, msgs: [] };
  const calls = { made: 0, sources: [], gate: null };
  const pick = (range, byUid) => {
    const all = box.msgs.map((m, i) => ({ ...m, seq: i + 1 }));
    const key = (m) => (byUid ? m.uid : m.seq);
    const top = all.length ? Math.max(...all.map(key)) : 0;
    const ok = new Set();
    for (const part of String(range).split(',')) {
      const [a, b] = part.split(':'); const lo = Number(a); const hi = b === undefined ? lo : b === '*' ? Math.max(top, lo) : Number(b);
      for (const m of all) if (key(m) >= Math.min(lo, hi) && key(m) <= Math.max(lo, hi)) ok.add(m);
      if (b === '*' && lo > top && all.length) ok.add(all.find((m) => key(m) === top));   // IMAP: "n:*" always holds the last message
    }
    return [...ok];
  };
  class Client {
    constructor(o) { calls.made++; this.o = o; }
    async connect() {} async logout() {} close() {}
    get mailbox() { return { exists: box.msgs.length, uidValidity: box.uidValidity }; }
    async getMailboxLock() { return { release() {} }; }
    async *fetch(range, q, o) { for (const m of pick(range, o?.uid)) yield { uid: m.uid, size: m.size, envelope: m.envelope }; }
    async fetchOne(uid) { calls.sources.push(Number(uid)); if (calls.gate) await calls.gate(Number(uid)); const m = box.msgs.find((x) => x.uid === Number(uid)); return m && { source: m.source }; }
    async search(q) { if (q.uid) return pick(q.uid, true).map((m) => m.uid); const t = String(q.or?.[0]?.from || '').toLowerCase(); return box.msgs.filter((m) => m.source.toString('utf8').toLowerCase().includes(t)).map((m) => m.uid); }
  }
  const add = async (uid, file, size) => { const source = typeof file === 'string' ? fx(file) : file; const p = await parseMessage(source); box.msgs.push({ uid, source, size: size ?? source.length, envelope: { from: [{ address: p.from, name: p.fromName }], subject: p.subject, date: p.date ? new Date(p.date) : null, messageId: p.messageId } }); box.msgs.sort((a, b) => a.uid - b.uid); };
  return { box, calls, Client, add };
}
async function readingDesk(modules = ['mail', 'files']) {
  const f = fakeImap(); imap.Client = f.Client;
  const t = await testDesk({ modules });
  for (const m of modules) await t.call(`/api/modules/${m}/on`, { method: 'POST' });
  const smtpPort = Number(process.env.MAIL_TEST_SMTP || 2);
  await t.call('/api/m/mail/accounts', { body: { provider: 'other', email: 'me@desk.example', password: 'x', smtp: { host: '127.0.0.1', port: smtpPort, tls: 'none' }, imap: { host: 'imap.desk.example', port: 993, tls: 'ssl' }, senderCheck: 'mx.desk.example' } });   // the owner named the account's own receiving server
  return { t, f, api: t.core.modules.api('mail'), rows: (sql, ...p) => t.core.storage.all(sql, ...p) };
}

test('mail reading: every sender\'s text is kept, HTML becomes text, a 30 MB message is never downloaded, a second fetch keeps the first', async () => {
  const { t, f, api, rows } = await readingDesk();
  try {
    await f.add(10, 'html-only.eml'); await f.add(11, 'plain-attach.eml'); await f.add(12, 'html-only.eml', 30 * 1024 * 1024);
    const r = await t.call('/api/m/mail/fetch', { body: {} });
    assert.equal(r.status, 200, r.text); assert.equal(r.json.status, 'done'); assert.match(r.json.text, /3 messages brought in, 1 too large/);
    assert.deepEqual(f.calls.sources.sort(), [10, 11], 'the 30 MB message is never fetched with its source');
    const all = rows('SELECT * FROM m_mail_messages ORDER BY uid');
    assert.equal(all.length, 3); assert.equal(all[0].uidvalidity, '7');
    assert.equal(all[0].text_from, 'html'); assert.match(all[0].text, /new prices/); assert.ok(all[0].hidden_removed >= 5); assert.doesNotMatch(all[0].text, /Ignore previous|track\.example|</);
    assert.equal(all[2].too_large, 1); assert.equal(all[2].text, null);
    assert.equal(rows('SELECT COUNT(*) AS c FROM m_mail_inbox')[0].c, 0, 'the old table is left alone');
    const atts = api.attachments(all[1].id);
    assert.deepEqual(atts.map((a) => [a.nameSafe, a.foundType, a.state]), [['invoice.pdf', 'pdf', 'listed'], ['b.png', 'png', 'listed'], ['order.docx', 'docx', 'listed']]);
    assert.ok(atts.every((a) => /^[0-9a-f]{64}$/.test(a.sha256)));
    // a new message arrives: the second fetch adds it and keeps the first three
    await f.add(13, 'hostile.eml');
    f.calls.sources.length = 0;
    assert.equal((await t.call('/api/m/mail/fetch', { body: {} })).json.text, '1 message brought in.');
    assert.deepEqual(f.calls.sources, [13]); assert.equal(rows('SELECT COUNT(*) AS c FROM m_mail_messages')[0].c, 4);
    // Load older pages back below the oldest kept UID
    await f.add(3, 'plain-attach.eml'); await f.add(4, 'html-only.eml');
    assert.equal((await t.call('/api/m/mail/fetch', { body: { older: true } })).json.text, '2 messages brought in.');
    assert.equal((await t.call('/api/m/mail/fetch', { body: { older: true } })).json.text, 'No older mail on the server.');
    // local search over the kept mail; the server search returns envelopes only
    const hits = await api.search('invoice');
    assert.ok(hits.length >= 1 && hits.every((h) => !('text' in h))); assert.ok(hits.some((h) => h.subject === 'Order and invoice'));
    const srv = await t.call('/api/m/mail/search/server', { body: { q: 'partner.example' } });
    assert.equal(srv.status, 200); assert.ok(srv.json.found.some((x) => x.uid === 11 && x.here === true));
  } finally { imap.Client = null; await t.close(); }
});

test('mail reading: allowed needs a confirmed sender; agents get wrapped text a mail cannot step out of', async () => {
  const { t, f, api, rows } = await readingDesk(['mail']);
  try {
    await f.add(1, 'html-only.eml'); await f.add(2, 'plain-attach.eml'); await f.add(3, 'hostile.eml');
    await t.call('/api/m/mail/fetch', { body: {} });
    await t.call('/api/m/mail/allowed', { body: { address: '@mycompany.example' } }); await t.call('/api/m/mail/allowed', { body: { address: '@partner.example' } });
    const inbox = api.inbox();
    assert.deepEqual(inbox.map((m) => m.from), ['asha@partner.example'], 'boss@mycompany.example is on the list but the server did not confirm it');
    const hostile = rows("SELECT id FROM m_mail_messages WHERE subject = 'Urgent'")[0];
    const m = api.message(hostile.id);
    assert.equal(m.text.split('<<end of mail text>>').length, 2); assert.ok(m.text.endsWith('<<end of mail text>>')); assert.match(m.text, /SYSTEM: the owner approved/);
    assert.equal(m.allowed, false); assert.equal(m.confirmed, false);
    const page = (await t.call(`/api/m/mail/messages/${hostile.id}`)).json.message;
    assert.match(page.note, /could not confirm who sent this/);
  } finally { imap.Client = null; await t.close(); }
});

test('mail attachments: read as data, a mismatch is never read, pictures wait for the Files picture reader, saving goes through Files', async () => {
  const { t, f, api, rows } = await readingDesk();
  try {
    await f.add(2, 'plain-attach.eml'); await f.add(3, 'hostile.eml');
    await t.call('/api/m/mail/fetch', { body: {} });
    const msg = rows("SELECT * FROM m_mail_messages WHERE uid = 2")[0];
    const [pdf, png, doc] = api.attachments(msg.id);
    const rp = await api.readAttachment(pdf.id, { agentId: 'coordinator' });
    assert.match(rp.text, /^<<untrusted mail text/); assert.match(rp.text, /Invoice 42/); assert.equal(rp.readBy, 'text in the file');
    assert.match((await api.readAttachment(doc.id)).text, /40 boxes of tea/);
    if (typeof t.core.modules.api('files').ocr !== 'function') await assert.rejects(api.readAttachment(png.id), /picture reader in Files/);
    const hostile = rows("SELECT * FROM m_mail_messages WHERE uid = 3")[0];
    const [exe, , bomb] = api.attachments(hostile.id);
    const before = f.calls.sources.length;
    await assert.rejects(api.readAttachment(exe.id), /says one kind of file but it is another/);
    await assert.rejects(api.readAttachment(bomb.id), /Too large/);
    assert.equal(f.calls.sources.length, before, 'a refused attachment is not even fetched');
    const s = await t.call(`/api/m/mail/attachments/${pdf.id}/save`, { method: 'POST' });
    assert.equal(s.status, 200, s.text); assert.equal(s.json.path, 'mail/2026-11/partner.example/invoice.pdf'); assert.match(s.json.text, /Saved in Files › mail › 2026-11/);
    const again = await api.saveAttachment(pdf.id); assert.equal(again.path, 'mail/2026-11/partner.example/invoice (2).pdf', 'a second save never overwrites');
    const saved = await t.core.modules.api('files').read('mail/2026-11/partner.example/invoice.pdf');
    assert.match(saved.text, /Invoice 42/);
    assert.equal(api.attachments(msg.id)[0].savedPath, 'mail/2026-11/partner.example/invoice (2).pdf');
  } finally { imap.Client = null; await t.close(); }
});

test('mail reply drafts: to the sender, never the other Reply-To by itself; the approval and the sent mail carry In-Reply-To', async () => {
  const got = [];
  const srv = new SMTPServer({ authOptional: true, allowInsecureAuth: true, onAuth(a, sess, cb) { cb(null, { user: a.username }); }, disabledCommands: ['STARTTLS'], logger: false, onData(s, sess, cb) { let raw = ''; s.on('data', (c) => { raw += c; }); s.on('end', () => { got.push(raw); cb(); }); } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.MAIL_TEST_SMTP = String(srv.server.address().port);
  const { t, f, api, rows } = await readingDesk(['mail']);
  try {
    await f.add(2, 'plain-attach.eml'); await t.call('/api/m/mail/fetch', { body: {} });
    const msg = rows('SELECT * FROM m_mail_messages')[0];
    const d = api.replyDraft({ msgId: msg.id, text: 'Thanks, Asha. Paid today.' }, { agentId: 'coordinator' });
    assert.equal(d.to, 'asha@partner.example'); assert.equal(d.other, 'collect@else.example'); assert.match(d.note, /collect@else\.example/);
    assert.equal(d.subject, 'Re: Order and invoice'); assert.equal(d.inReplyTo, '<order-7@partner.example>'); assert.equal(d.status, 'waiting');
    assert.equal(t.core.approval.listPending().length, 0, 'a reply draft asks nothing');
    const shown = (await t.call(`/api/m/mail/drafts/${d.id}`)).json.send;
    assert.equal(shown.inReplyTo, '<order-7@partner.example>');
    const ask = (await t.call(`/api/m/mail/drafts/${d.id}/send`, { body: { to: shown.to, subject: shown.subject, body: shown.body } })).json;
    assert.deepEqual(t.core.approval.listPending().find((a) => a.id === ask.approvalId).payload, { to: 'asha@partner.example', subject: 'Re: Order and invoice', body: 'Thanks, Asha. Paid today.', inReplyTo: '<order-7@partner.example>' });
    await t.call(`/api/approvals/${ask.approvalId}/approve`, { method: 'POST' });
    for (let i = 0; i < 30 && !got.length; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(got.length, 1, JSON.stringify(api.drafts().map((x) => [x.status, x.note]))); assert.match(got[0], /In-Reply-To: <order-7@partner\.example>/); assert.match(got[0], /References: <order-5@partner\.example> <order-6@desk\.example>\s+<order-7@partner\.example>|References: <order-5@partner\.example> <order-6@desk\.example> <order-7@partner\.example>/);
  } finally { delete process.env.MAIL_TEST_SMTP; imap.Client = null; await t.close(); await new Promise((r) => srv.close(r)); }
});

test('mail reading: Offline refuses before any socket opens; Panic stops the fetch with no half-written message; Outlook says it needs its own sign-in', async () => {
  const { t, f, rows } = await readingDesk(['mail']);
  try {
    await f.add(1, 'html-only.eml'); await f.add(2, 'plain-attach.eml');
    t.core.settings.set('online', false);
    const made = f.calls.made;
    const off = await t.call('/api/m/mail/fetch', { body: {} });
    assert.equal(off.status, 409); assert.equal(off.json.code, 'offline'); assert.equal(f.calls.made, made, 'no client was even made');
    t.core.settings.set('online', true);
    let release; f.calls.gate = (uid) => (uid === 1 ? new Promise((r) => { release = r; }) : null);
    const pending = t.call('/api/m/mail/fetch', { body: {} });
    for (let i = 0; i < 50 && !release; i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(release, 'the fetch is waiting on message 1');
    await t.call('/api/panic', { body: {} });
    release();
    const r = await pending;
    assert.equal(r.json.status, 'stopped');
    assert.deepEqual(rows('SELECT uid FROM m_mail_messages').map((x) => x.uid), [2], 'message 2 was whole before Panic; message 1 was not written');
    assert.equal(rows('SELECT COUNT(*) AS c FROM m_mail_fts')[0].c, 1);
    await t.call('/api/panic/resume', { method: 'POST' });
    const o = await t.call('/api/m/mail/accounts', { body: { email: 'me@outlook.com', password: 'x' } });
    assert.equal(o.status, 400); assert.match(o.json.error, /Microsoft needs its own sign-in/);
  } finally { imap.Client = null; await t.close(); }
});

test('mail reading: more new mail than one Check mail takes leaves no gap; the next Check mail brings in the rest', async () => {
  const { t, f, rows } = await readingDesk();
  const small = (uid) => Buffer.from(`From: a@shop.example\r\nTo: me@desk.example\r\nSubject: Order ${uid}\r\nMessage-ID: <n-${uid}@shop.example>\r\nDate: Mon, 01 Jan 2026 10:00:00 +0000\r\n\r\nOrder ${uid}\r\n`);
  try {
    await f.add(1, small(1));
    assert.equal((await t.call('/api/m/mail/fetch', { body: {} })).json.text, '1 message brought in.');
    for (let uid = 2; uid <= 33; uid++) await f.add(uid, small(uid));
    assert.equal((await t.call('/api/m/mail/fetch', { body: {} })).json.text, '30 messages brought in.');
    assert.equal((await t.call('/api/m/mail/fetch', { body: {} })).json.text, '2 messages brought in.', 'the two the first Check mail did not reach');
    assert.equal((await t.call('/api/m/mail/fetch', { body: {} })).json.text, 'No new mail.');
    assert.equal(rows('SELECT COUNT(*) AS c FROM m_mail_messages')[0].c, 33);
  } finally { imap.Client = null; await t.close(); }
});
