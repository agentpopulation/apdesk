// Mail (module 17): accounts (SMTP to send, IMAP to read), Inbox, Drafts, Sent, Allowed senders.
// The rule: nothing is sent without a granted send.person approval for that one item, asserted right before the send.
// Mail text is untrusted data: every message is read and kept as data; agents get it wrapped and labelled as such.
// "Allowed" marks a sender the owner trusts, and counts only when the receiving server confirmed the sender's domain.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PROVIDERS, presetFor } from './providers.js';
import { microsoftSignIn } from './oauth-microsoft.js';
import { paceOf, dayStartIn, nextWindow, bounceRate, isBounce } from './pace.js';
import { LIMITS, parseMessage, wrapUntrusted, replyTarget, zipCheck, kindExt, PICTURE, plainAddress, domainOfAddress, senderConfirmed, authServerOf } from './read.js';
import { partRoute } from '../../app/ui/part-change.js';
import { createImportant } from '../flows/important.js';
const require = createRequire(import.meta.url);
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const now = () => new Date().toISOString();
const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
/** The addresses in a "to" field, split at commas and semicolons: { list, bad } where bad is the first that is not a mail address. */
const addressesOf = (to) => { const list = String(to ?? '').split(/[,;]/).map(a => a.trim()).filter(Boolean); return { list, bad: list.find(a => !EMAIL.test(a)) }; };
const MAILBOX = 'INBOX';
/** The IMAP client maker. Tests put a stand-in here; the desk always uses imapflow. */
export const imap = { Client: null };
const Client = () => imap.Client || require('imapflow').ImapFlow;

export async function activate(ctx) {
  ctx.db.migrate(1, `
    CREATE TABLE IF NOT EXISTS m_mail_accounts (id TEXT PRIMARY KEY, label TEXT, email TEXT, name TEXT, provider TEXT, smtp_host TEXT, smtp_port INTEGER, smtp_tls TEXT,
      imap_host TEXT, imap_port INTEGER, imap_tls TEXT, username TEXT, created TEXT);
    CREATE TABLE IF NOT EXISTS m_mail_drafts (id TEXT PRIMARY KEY, account_id TEXT, to_addr TEXT, subject TEXT, body TEXT, status TEXT NOT NULL DEFAULT 'waiting', note TEXT,
      approval_id TEXT, source TEXT, ref TEXT, agent_id TEXT, chat_id TEXT, message_id TEXT, created TEXT, updated TEXT, sent_at TEXT);
    CREATE TABLE IF NOT EXISTS m_mail_allowed (id TEXT PRIMARY KEY, address TEXT UNIQUE, created TEXT);
    CREATE TABLE IF NOT EXISTS m_mail_inbox (id TEXT PRIMARY KEY, account_id TEXT, uid INTEGER, from_addr TEXT, from_name TEXT, subject TEXT, date TEXT, allowed INTEGER, text TEXT, fetched TEXT);
  `);
  // Reading: every message kept (no wipe on fetch), keyed by mailbox, UIDVALIDITY and UID. m_mail_inbox stays, unused.
  ctx.db.migrate(2, `
    CREATE TABLE IF NOT EXISTS m_mail_messages (id TEXT PRIMARY KEY, account_id TEXT, mailbox TEXT, uidvalidity TEXT, uid INTEGER, message_id TEXT, in_reply_to TEXT, refs TEXT,
      thread_id TEXT, from_addr TEXT, from_name TEXT, reply_to TEXT, to_addrs TEXT, cc_addrs TEXT, subject TEXT, date TEXT, size INTEGER, text TEXT, text_from TEXT,
      hidden_removed INTEGER DEFAULT 0, too_large INTEGER DEFAULT 0, confirmed INTEGER DEFAULT 0, has_attachments INTEGER DEFAULT 0, fetched TEXT,
      UNIQUE (account_id, mailbox, uidvalidity, uid));
    CREATE INDEX IF NOT EXISTS m_mail_messages_date ON m_mail_messages (account_id, date);
    CREATE VIRTUAL TABLE IF NOT EXISTS m_mail_fts USING fts5(subject, text, from_addr, msg UNINDEXED);
    CREATE TABLE IF NOT EXISTS m_mail_attachments (id TEXT PRIMARY KEY, msg_id TEXT, idx INTEGER, name_given TEXT, name_safe TEXT, claimed_type TEXT, found_type TEXT, size INTEGER,
      sha256 TEXT, saved_path TEXT, state TEXT, text TEXT, text_chars INTEGER, read_by TEXT, error TEXT, created TEXT);
    CREATE INDEX IF NOT EXISTS m_mail_attachments_msg ON m_mail_attachments (msg_id);
    ALTER TABLE m_mail_drafts ADD COLUMN in_reply_to TEXT;
    ALTER TABLE m_mail_drafts ADD COLUMN refs TEXT;
    ALTER TABLE m_mail_drafts ADD COLUMN thread_id TEXT;
    ALTER TABLE m_mail_drafts ADD COLUMN reply_to_msg TEXT;
  `);
  // A sender counts as confirmed only by the account's own receiving server, found by the name it writes first in its
  // Authentication-Results. The lines are kept so mail can be checked again once that name is known. Mail kept before this
  // was confirmed without that name, so it starts unconfirmed.
  ctx.db.migrate(3, `
    ALTER TABLE m_mail_messages ADD COLUMN auth_lines TEXT;
    UPDATE m_mail_messages SET confirmed = 0;
  `);
  const emit = (d) => ctx.events.emit('mail', d);
  // Outlook / Microsoft 365: signed in with Microsoft (device code), then IMAP and SMTP with a token kept in the key store
  const ms = microsoftSignIn({ fetch: (u, i) => ctx.fetch(u, i), secrets: ctx.secrets, kv: ctx.kv, log: (...a) => ctx.log(...a), isOffline: () => ctx.settings.get('online') === false, isHalted: () => ctx.panic.halted });
  const offStopSignIn = ctx.panic.onStop(() => ms.stopAll());
  const isMicrosoft = (a) => a?.provider === 'outlook';
  // ---- which server's check counts for an account: the owner's choice, else the provider's known name ----
  const SERVER_KEY = (id) => 'authServer:' + id;
  const SERVER_NAME = /^[a-z0-9](?:[a-z0-9.-]{0,198}[a-z0-9])?$/;
  function checkServer(r) {
    const own = ctx.kv.get(SERVER_KEY(r.id), null);
    if (own?.server) return { server: own.server, how: 'owner' };
    const p = PROVIDERS[r.provider];
    if (p?.authServer && (r.imap_host || r.imap?.host) === p.imap.host) return { server: p.authServer, how: 'provider' };
    return { server: null, how: null };
  }
  /** A name to suggest, from the account's own recent mail: only when every one of the last messages (at least 5, from at least
   *  3 sender domains) carries a check on top and all of them name the same server. It is only shown; the owner decides. */
  function suggestServer(accountId) {
    const rows = ctx.db.all('SELECT from_addr, auth_lines FROM m_mail_messages WHERE account_id = ? AND auth_lines IS NOT NULL ORDER BY fetched DESC, uid DESC LIMIT 30', accountId);
    if (rows.length < 5) return null;
    const names = new Set(); const senders = new Set();
    for (const r of rows) { let l = []; try { l = JSON.parse(r.auth_lines) || []; } catch {} names.add(l.length ? authServerOf(l[0]) : ''); senders.add(domainOfAddress(r.from_addr)); }
    senders.delete('');
    const [only] = names;
    return names.size === 1 && only && senders.size >= 3 ? { server: only, messages: rows.length, senders: senders.size } : null;
  }
  /** Check the account's kept mail again with the server name now known (or none: then nothing is confirmed). */
  function recheck(accountId, server) {
    let n = 0;
    ctx.db.transaction(() => {
      for (const r of ctx.db.all('SELECT id, from_addr, auth_lines FROM m_mail_messages WHERE account_id = ?', accountId)) {
        let l = null; try { l = JSON.parse(r.auth_lines); } catch {}
        const ok = Array.isArray(l) && !!server && senderConfirmed(l, r.from_addr, server);
        ctx.db.run('UPDATE m_mail_messages SET confirmed = ? WHERE id = ?', ok ? 1 : 0, r.id); n++;
      }
    });
    return n;
  }
  const senderCheckOut = (r) => { const c = checkServer(r); return { server: c.server, how: c.how, suggested: c.server ? null : suggestServer(r.id), microsoft: r.provider === 'outlook' }; };
  const acctOut = (r) => r && ({ id: r.id, label: r.label, email: r.email, name: r.name || '', provider: r.provider, smtp: { host: r.smtp_host, port: r.smtp_port, tls: r.smtp_tls }, imap: { host: r.imap_host, port: r.imap_port, tls: r.imap_tls }, username: r.username || r.email, hasPassword: ctx.secrets.has('pass_' + r.id), created: r.created, senderCheck: senderCheckOut(r), ...(r.provider === 'outlook' ? { signIn: ms.needsSignIn(r.id) ? 'again' : ms.signedIn(r.id) ? 'ok' : 'none' } : {}) });
  const draftOut = (r) => r && ({ id: r.id, accountId: r.account_id, to: r.to_addr || '', subject: r.subject || '', body: r.body || '', status: r.status, note: r.note || '', approvalId: r.approval_id || null, source: r.source || 'mail', ref: r.ref || null, agentId: r.agent_id || '', chatId: r.chat_id || null, messageId: r.message_id || null, created: r.created, updated: r.updated, sentAt: r.sent_at || null, inReplyTo: r.in_reply_to || null, refs: r.refs || null, replyToMsg: r.reply_to_msg || null });
  const accounts = () => ctx.db.all('SELECT * FROM m_mail_accounts ORDER BY created').map(acctOut);
  const account = (id) => acctOut(id ? ctx.db.get('SELECT * FROM m_mail_accounts WHERE id = ?', id) : ctx.db.get('SELECT * FROM m_mail_accounts ORDER BY created LIMIT 1'));
  // what "Approve and send" shows and the approval binds: { to, subject, body }, plus inReplyTo for a reply drafted here
  const sendable = (d) => ({ to: String(d.to ?? ''), subject: String(d.subject ?? ''), body: String(d.body ?? ''), ...(d.inReplyTo ? { inReplyTo: String(d.inReplyTo) } : {}) });
  // the owner's press carries what the page showed (to, subject, body); an approval's payload must be the whole item, no more
  const samePress = (a, b) => !!a && !!b && ['to', 'subject', 'body'].every(k => typeof a[k] === 'string' && a[k] === b[k]) && (a.inReplyTo === undefined || a.inReplyTo === b.inReplyTo);
  const sameItem = (a, b) => !!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(b).every(k => typeof a[k] === 'string' && a[k] === b[k]);
  const getDraft = (id) => draftOut(ctx.db.get('SELECT * FROM m_mail_drafts WHERE id = ?', id));
  const listDrafts = (status) => (status ? ctx.db.all('SELECT * FROM m_mail_drafts WHERE status = ? ORDER BY created DESC', status) : ctx.db.all('SELECT * FROM m_mail_drafts ORDER BY created DESC LIMIT 300')).map(draftOut);
  const updDraft = (id, patch) => { const map = { to: 'to_addr', subject: 'subject', body: 'body', status: 'status', note: 'note', approvalId: 'approval_id', messageId: 'message_id', sentAt: 'sent_at', accountId: 'account_id' }; const s = []; const v = []; for (const [k, c] of Object.entries(map)) if (k in patch) { s.push(`${c} = ?`); v.push(patch[k] ?? null); } s.push('updated = ?'); v.push(now()); ctx.db.run(`UPDATE m_mail_drafts SET ${s.join(', ')} WHERE id = ?`, ...v, id); emit({ change: 'draft', id }); return getDraft(id); };
  const allowed = () => ctx.db.all('SELECT * FROM m_mail_allowed ORDER BY address').map(r => ({ id: r.id, address: r.address, created: r.created }));
  // one parsed address for the allowed list, the confirmation and the CRM: an address with two '@' or anything odd matches nothing
  const isAllowed = (addr) => { const a = plainAddress(addr); const dom = domainOfAddress(a); return !!a && allowed().some(x => x.address === a || x.address === '@' + dom || x.address === dom); };

  function addAccount(b) {
    const email = clip(b?.email, 200).toLowerCase();
    if (!EMAIL.test(email)) throw Object.assign(new Error('Type the full mail address.'), { status: 400 });
    const provider = PROVIDERS[b.provider] ? b.provider : presetFor(email); const p = PROVIDERS[provider];
    const smtp = { host: clip(b.smtp?.host || p.smtp.host, 200), port: Number(b.smtp?.port || p.smtp.port), tls: ['ssl', 'starttls', 'none'].includes(b.smtp?.tls) ? b.smtp.tls : p.smtp.tls };
    const imap = { host: clip(b.imap?.host || p.imap.host, 200), port: Number(b.imap?.port || p.imap.port), tls: ['ssl', 'starttls', 'none'].includes(b.imap?.tls) ? b.imap.tls : p.imap.tls };
    if (!smtp.host) throw Object.assign(new Error('Type the SMTP server name for sending.'), { status: 400 });
    for (const s of [smtp, imap]) if (s.tls === 'none' && s.host && !LOOPBACK.has(s.host)) throw Object.assign(new Error('Unencrypted mail servers are allowed only on this PC (127.0.0.1).'), { status: 400 });
    if (provider === 'outlook') throw Object.assign(new Error(PROVIDERS.outlook.note), { status: 400, code: 'needs_sign_in' });
    const id = rid('ma_');
    ctx.db.run('INSERT INTO m_mail_accounts (id, label, email, name, provider, smtp_host, smtp_port, smtp_tls, imap_host, imap_port, imap_tls, username, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, clip(b.label, 80) || email, email, clip(b.name, 120) || ctx.settings.get('ownerName') || '', provider, smtp.host, smtp.port, smtp.tls, imap.host || null, imap.port, imap.tls, clip(b.username, 200) || email, now());
    if (b.password) ctx.secrets.set('pass_' + id, String(b.password));
    const server = clip(b.senderCheck, 200).toLowerCase();
    if (server && SERVER_NAME.test(server)) ctx.kv.set(SERVER_KEY(id), { server, at: now() });
    emit({ change: 'account', id });
    return account(id);
  }
  function transportFor(acct) {
    const nodemailer = require('nodemailer');
    const pass = ctx.secrets.get('pass_' + acct.id);
    const s = acct.smtp;
    const tr = nodemailer.createTransport({ host: s.host, port: s.port, secure: s.tls === 'ssl', requireTLS: s.tls === 'starttls', ignoreTLS: s.tls === 'none' && LOOPBACK.has(s.host),
      auth: isMicrosoft(acct) ? { type: 'OAuth2', user: acct.username } : pass ? { user: acct.username, pass } : undefined, connectionTimeout: 20000, greetingTimeout: 15000, socketTimeout: 30000 });
    // Microsoft: SMTP signs in with XOAUTH2; the token is asked for only when the server is reached (after the approval check)
    if (isMicrosoft(acct)) tr.set('oauth2_provision_cb', (user, renew, cb) => { ms.token(acct.id, acct.email, { force: !!renew }).then((t) => cb(null, t.token, t.exp), (e) => cb(e)); });
    return tr;
  }
  // ---- pace for sales mail (the owner's numbers in Mail's own store): a daily cap per mailbox, a send window in the
  // recipient's hours when the caller knows their zone, and a pause when too many come back undelivered
  const pace = () => paceOf(ctx.kv.get('pace', {}));
  const ownZone = () => ctx.settings.get('timeZone') || undefined;
  function bounceState() {
    const p = pace(); const week = new Date(Date.now() - 7 * 86400000).toISOString(); const resumed = String(ctx.kv.get('bounce:resumedAt', '') || '');
    const since = resumed > week ? resumed : week;
    const sent = ctx.db.all("SELECT to_addr, sent_at FROM m_mail_drafts WHERE source = 'sales' AND status = 'sent' AND sent_at >= ?", since).map(r => ({ to: r.to_addr, at: r.sent_at }));
    const reports = sent.length ? ctx.db.all('SELECT from_addr, subject, text, date FROM m_mail_messages WHERE date >= ? ORDER BY date DESC LIMIT 3000', since).map(r => ({ from: r.from_addr, subject: r.subject, text: r.text, date: r.date })).filter(isBounce) : [];
    return { ...bounceRate(sent, reports, p.bounceRate), rate: p.bounceRate, since };
  }
  // a sales row is 'approved' from the moment its send starts until the mail server answers: those count too, so held
  // sends that all go at once cannot pass the cap together
  const sentToday = (accountId) => { const since = dayStartIn(ownZone()).toISOString(); return ctx.db.get("SELECT COUNT(*) AS n FROM m_mail_drafts WHERE account_id = ? AND source = 'sales' AND ((status = 'sent' AND sent_at >= ?) OR (status = 'approved' AND created >= ?))", accountId, since, since)?.n || 0; };
  /** Why a sales send cannot go now: { code: 'paused' } (the owner resumes it) or { code: 'paced', waitUntil } (it waits). */
  function paceHold(acct, zone) {
    const p = pace(); const b = bounceState();
    if (b.paused) {
      if (ctx.kv.get('bounce:told', '') !== b.since) { ctx.kv.set('bounce:told', b.since); ctx.activity('Sales mail paused', `${b.bounced} of ${b.sends} came back undelivered. Press Resume in Sales when the addresses are checked.`); emit({ change: 'pace' }); }
      return Object.assign(new Error(`Sales mail is paused: ${b.bounced} of ${b.sends} came back undelivered. Check the addresses, then press Resume in Sales.`), { code: 'paused', status: 409 });
    }
    if (sentToday(acct.id) >= p.cap) return Object.assign(new Error(`Today's cap of ${p.cap} sales mails from ${acct.email} is reached.`), { code: 'paced', why: 'cap', waitUntil: dayStartIn(ownZone(), dayStartIn(ownZone()).getTime() + 30 * 3600000).toISOString() });
    // the window holds where the recipient's zone is known; with none known the owner's own press is the time
    const w = zone ? nextWindow(Date.now(), zone, p) : null;
    if (w) return Object.assign(new Error(`Outside the send window (${p.start}:00 to ${p.end}:00 their time).`), { code: 'paced', why: 'window', theirs: true, waitUntil: w.toISOString() });
    return null;
  }
  /** Why a send to these addresses must not go, from Sales (Never contact; for sales mail an open "asked to stop"), or ''.
   *  When the Never contact list exists but Sales cannot be asked, nothing goes. */
  function neverBlock(list, source) {
    const sales = ctx.modules.api('sales');
    if (typeof sales?.blocked === 'function') return sales.blocked(list, { source }) || '';
    return ctx.db.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'm_sales_never'") ? 'Your Never contact list cannot be checked right now because Sales did not start. Nothing was sent. Restart the desk, then press Approve and send again.' : '';
  }
  const sending = new Set();   // draft ids whose send is in flight
  const GOING_OUT = 'This mail is going out now.';
  // rows send() writes for a module that sends through Mail itself (it owns the resend, with its own checks)
  const OTHERS = ['sales', 'calendar'];
  const live = new Set();   // open transports and IMAP clients, closed by Panic
  const offStop = ctx.panic.onStop(() => { for (const c of live) { try { c.close?.(); c.logout?.(); } catch {} } live.clear(); });   // taken back when Mail is switched off

  /**
   * Send one item. Only with a granted send.person approval id, asserted right before the send.
   * send({ draftId, approvalId }) for a Mail draft, or send({ to, subject, body, approvalId, source, ref }) for a module that drafted it.
   */
  async function send({ draftId, approvalId, to, subject, body, source = 'mail', ref = null, accountId, zone = '' } = {}) {
    if (draftId && sending.has(draftId)) throw Object.assign(new Error(GOING_OUT), { status: 409 });
    if (ctx.panic.halted) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { code: 'halted' });
    if (!approvalId) throw Object.assign(new Error('No approval was granted for this send.'), { code: 'not_granted' });
    let d = draftId ? getDraft(draftId) : null;
    if (draftId && !d) throw Object.assign(new Error('That draft is gone.'), { status: 404 });
    if (d && d.approvalId !== approvalId) throw Object.assign(new Error('That approval is for a different item.'), { code: 'not_granted' });
    if (d?.status === 'sent') throw Object.assign(new Error('This one is already sent.'), { status: 409 });
    // The payload agreed with Sales and Calendar: exactly { to, subject, body } as the requester stored and showed them.
    // A reply drafted in Mail also carries inReplyTo, so the approval names the thread it goes into.
    const item = d ? sendable(d) : { to: String(to ?? ''), subject: String(subject ?? ''), body: String(body ?? '') };
    const acct = account(accountId || d?.accountId);
    if (!acct) throw Object.assign(new Error('Add a mail account in Settings › Mail accounts first.'), { status: 409 });
    if (ctx.settings.get('online') === false && !LOOPBACK.has(acct.smtp.host)) throw Object.assign(new Error('The desk is offline. Sending mail needs the internet.'), { code: 'offline' });
    // sales mail keeps the pace: a hold here comes before anything is stored or asserted, so the approval stays unused
    if (source === 'sales') { const hold = paceHold(acct, zone); if (hold) throw hold; }
    const created = !d;
    if (!d) { const id = rid('md_'); ctx.db.run('INSERT INTO m_mail_drafts (id, account_id, to_addr, subject, body, status, approval_id, source, ref, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, acct.id, item.to, item.subject, item.body, 'approved', approvalId, source, ref, now(), now()); d = getDraft(id); }
    const tr = transportFor(acct); live.add(tr); sending.add(d.id);   // while it goes out: no edit, delete or second ask
    try {
      const to = addressesOf(item.to);
      if (!to.list.length) throw Object.assign(new Error('There is no valid address to send to.'), { status: 400 });
      if (to.bad) throw Object.assign(new Error(`"${clip(to.bad, 80)}" is not a mail address, so nothing was sent. Correct the address and press Approve and send again.`), { status: 400, code: 'bad_address' });
      // Never contact (and, for sales mail, an address with an open "asked to stop" question), checked again right here
      const block = neverBlock(to.list, source);
      if (block) throw Object.assign(new Error(block), { code: 'never_contact', status: 409 });
      ctx.approval.assertGranted(approvalId, 'send.person', item);   // the rule: right before the send, this exact item, single use
      const thread = item.inReplyTo ? { inReplyTo: item.inReplyTo, references: [...String(d?.refs || '').split(/\s+/).filter(Boolean), item.inReplyTo].filter((v, i, a) => a.indexOf(v) === i) } : {};
      const info = await tr.sendMail({ from: acct.name ? { name: acct.name, address: acct.email } : acct.email, to: to.list, subject: item.subject, text: item.body, ...thread });
      updDraft(d.id, { status: 'sent', sentAt: now(), messageId: info.messageId || null, accountId: acct.id, note: null });
      ctx.log('sent', d.id);
      return { ok: true, draftId: d.id, messageId: info.messageId, accepted: info.accepted };
    } catch (e) {
      if (e.code === 'not_granted' || (e.code === 'never_contact' && created)) { if (created) ctx.db.run('DELETE FROM m_mail_drafts WHERE id = ?', d.id); }
      else updDraft(d.id, { status: 'approved', note: `Not sent: ${clip(e.message, 200)}` });
      throw e;
    } finally { try { tr.close(); } catch {} live.delete(tr); sending.delete(d.id); }
  }

  // own drafts: ask the owner at once; on approval, send
  const waiting = new Map();
  function askToSend(draftId) {
    const d = getDraft(draftId); if (!d) throw Object.assign(new Error('That draft is gone.'), { status: 404 });
    waiting.get(draftId)?.abort('replaced');
    const ac = new AbortController(); waiting.set(draftId, ac);
    const title = `Send mail to ${d.to || 'no address'}: ${clip(d.subject, 60)}`;
    const before = new Set(ctx.approval.listPending().map(a => a.id));
    const p = ctx.approval.request({ agentId: d.agentId || null, chatId: d.chatId || null, action: 'send.person', title, detail: d.inReplyTo ? 'Mail: a reply in the same conversation' : 'Mail', payload: sendable(d), signal: ac.signal });
    const id = ctx.approval.listPending().filter(a => a.title === title && !before.has(a.id)).pop()?.id || null;
    updDraft(draftId, { approvalId: id, status: 'waiting', note: null });
    p.then(async (dec) => {
      if (waiting.get(draftId) === ac) waiting.delete(draftId);
      if (!dec.ok) { if (dec.reason === 'denied') updDraft(draftId, { status: 'not sent', note: 'You said no. The draft is kept.' }); else if (dec.reason !== 'aborted') updDraft(draftId, { status: 'waiting', approvalId: null, note: 'The approval lapsed. Press Approve and send again.' }); return; }
      try { await send({ draftId, approvalId: dec.id }); } catch (e) { ctx.log('send failed', e.message); }
    });
    return id;
  }
  function draft({ to, subject, body, agentId = null, chatId = null, accountId = null } = {}) {
    const id = rid('md_');
    ctx.db.run('INSERT INTO m_mail_drafts (id, account_id, to_addr, subject, body, status, source, agent_id, chat_id, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, accountId || account()?.id || null, clip(to, 300), clip(subject, 300) || '(no subject)', String(body || '').slice(0, 20000), 'waiting', 'mail', agentId, chatId, now(), now());
    // No approval is created on save: it is asked only when the owner presses "Approve and send" on this draft.
    emit({ change: 'draft', id });
    return getDraft(id);
  }

  /** The door other modules use to make a mail draft: makeDraft({ to, subject, text, from }) -> the stored draft.
   *  Any module may call it. It only ever stores a draft with the status 'waiting': it never sends, never asks for or grants an
   *  approval, never deletes or changes another draft, and never spends. Sending stays Mail's own: the owner presses
   *  "Approve and send" on that one draft and the desk asks him then.
   *  `to` may be empty (the draft then waits for an address); when given it must be real mail addresses (a bare domain is refused).
   *  `text` (or `body`) is the message; a literal backslash-n typed by a model becomes a line break. `from` is a short label
   *  (for example the module's name) shown in Mail as where the draft came from. Refusals throw an error with a plain sentence. */
  function makeDraft({ to, subject, text, body, from, agentId = null, chatId = null, accountId = null } = {}) {
    const { list: addrs, bad: badAddr } = addressesOf(to);
    if (badAddr) throw Object.assign(new Error(`"${clip(badAddr, 80)}" is not a mail address. Use one like name@company.com, or leave it empty and add it in Mail.`), { status: 400, code: 'bad_address' });
    let msg = String(text ?? body ?? '').replace(/\r\n?/g, '\n');
    if (!msg.includes('\n')) msg = msg.replace(/\\n/g, '\n');
    if (!msg.trim()) throw Object.assign(new Error('The draft has no text. Say what it should say.'), { status: 400, code: 'empty_draft' });
    const d = draft({ to: addrs.join(', '), subject, body: msg, agentId, chatId, accountId });
    const label = clip(from, 40);
    if (label && label.toLowerCase() !== 'mail') { ctx.db.run('UPDATE m_mail_drafts SET source = ? WHERE id = ?', label, d.id); return getDraft(d.id); }
    return d;
  }

  // ---- reading: a fetch job that keeps what it fetched; every message's text is kept as data ----
  const fail = (message, extra = {}) => Object.assign(new Error(message), extra);
  /** The account to read, refused before any socket opens when the desk is offline, stopped, or the account cannot read. */
  function readable(accountId) {
    const acct = account(accountId); if (!acct) throw fail('Add a mail account in Settings › Mail accounts first.', { status: 409 });
    if (!acct.imap.host) throw fail('This account has no IMAP server for reading.', { status: 409 });
    if (ctx.settings.get('online') === false && !LOOPBACK.has(acct.imap.host)) throw fail('The desk is offline. Reading mail needs the internet.', { code: 'offline', status: 409 });
    if (ctx.panic.halted) throw fail('Everything is stopped. Press Resume first.', { code: 'halted', status: 409 });
    if (isMicrosoft(acct) && !ms.signedIn(acct.id)) { const e = ms.needsSignIn(acct.id) ? 'sign_in_again' : 'not_signed_in'; throw fail(e === 'sign_in_again' ? `Microsoft asks you to sign in again for ${acct.email}. Open Settings › Mail accounts and press Sign in again.` : `${acct.email} is not signed in with Microsoft yet. Open Settings › Mail accounts and press Sign in with Microsoft.`, { code: e, status: 409 }); }
    return acct;
  }
  async function clientFor(acct) {
    const C = Client();
    // Microsoft: imapflow signs in with the access token (renewed first when it is about to run out)
    const auth = isMicrosoft(acct) ? { user: acct.username, accessToken: (await ms.token(acct.id, acct.email)).token } : { user: acct.username, pass: ctx.secrets.get('pass_' + acct.id) || '' };
    return new C({ host: acct.imap.host, port: acct.imap.port, secure: acct.imap.tls === 'ssl', doSTARTTLS: acct.imap.tls === 'starttls' ? true : acct.imap.tls === 'none' ? false : undefined, auth, logger: false, socketTimeout: 30000 });
  }
  /** Open the mailbox, run fn(client, uidvalidity), always let go. Panic or the signal closes the client. */
  async function withMailbox(acct, signal, fn) {
    const client = await clientFor(acct); live.add(client);
    const stop = () => { try { client.close?.(); } catch {} };
    signal?.addEventListener?.('abort', stop, { once: true });
    try {
      await client.connect();
      const lock = await client.getMailboxLock(MAILBOX);
      try { return await fn(client, String(client.mailbox?.uidValidity ?? '')); } finally { try { lock.release(); } catch {} }
    } finally { signal?.removeEventListener?.('abort', stop); try { await client.logout(); } catch {} live.delete(client); }
  }
  const envOf = (m) => { const f = m.envelope?.from?.[0] || {}; return { uid: Number(m.uid), size: Number(m.size || 0), from: plainAddress(f.address), name: clip(f.name, 200), subject: clip(m.envelope?.subject, 500), date: m.envelope?.date ? new Date(m.envelope.date).toISOString() : null, messageId: m.envelope?.messageId || null, inReplyTo: m.envelope?.inReplyTo || null }; };
  async function envelopes(client, range, byUid) {
    const out = [];
    for await (const m of client.fetch(range, { uid: true, envelope: true, size: true }, { uid: byUid })) out.push(envOf(m));
    return out;
  }
  /** One message in one transaction: the row, its search text and its attachments, or nothing. */
  function store(acct, uv, e, p) {
    const id = rid('mm_');
    let added = false;
    ctx.db.transaction(() => {
      const r = ctx.db.run(`INSERT OR IGNORE INTO m_mail_messages (id, account_id, mailbox, uidvalidity, uid, message_id, in_reply_to, refs, thread_id, from_addr, from_name, reply_to, to_addrs, cc_addrs, subject, date, size, text, text_from, hidden_removed, too_large, confirmed, has_attachments, fetched, auth_lines)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, acct.id, MAILBOX, uv, e.uid, p?.messageId || e.messageId, p?.inReplyTo || e.inReplyTo, p ? p.refs.join(' ') : null,
        (p?.refs?.[0]) || p?.inReplyTo || p?.messageId || e.messageId || id, p ? p.from : e.from, p?.fromName || e.name, p?.replyTo || null, p ? p.to.join(', ') : null, p ? p.cc.join(', ') : null,
        p?.subject ?? e.subject, p?.date || e.date, e.size, p ? p.text : null, p ? p.textFrom : 'none', p?.hiddenRemoved || 0, p ? 0 : 1, p?.confirmed ? 1 : 0, p?.attachments.length ? 1 : 0, now(), p ? JSON.stringify(p.authLines.slice(0, 5)) : null);
      if (!r?.changes) return;
      added = true;
      ctx.db.run('INSERT INTO m_mail_fts (subject, text, from_addr, msg) VALUES (?, ?, ?, ?)', p?.subject ?? e.subject, p?.text || '', `${p?.from || e.from} ${p?.fromName || e.name}`, id);
      (p?.attachments || []).forEach((a, i) => ctx.db.run('INSERT INTO m_mail_attachments (id, msg_id, idx, name_given, name_safe, claimed_type, found_type, size, sha256, state, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        rid('mt_'), id, i, a.nameGiven, a.nameSafe, a.claimedType, a.foundType, a.size, a.sha256, a.state, now()));
    });
    return added;
  }
  const known = (acct, uv, uid) => !!ctx.db.get('SELECT 1 AS x FROM m_mail_messages WHERE account_id = ? AND mailbox = ? AND uidvalidity = ? AND uid = ?', acct.id, MAILBOX, uv, uid);

  /** Fetch mail as a job. { older: true } pages back ("Load older"); { uids } brings in hits of a mailbox search. */
  async function fetchMail({ older = false, uids = null, limit = 30, accountId = null, agentId = null, chatId = null } = {}) {
    const acct = readable(accountId);
    const n = Math.max(1, Math.min(200, Number(limit) || 30));
    const want = Array.isArray(uids) ? uids.map(Number).filter((u) => Number.isInteger(u) && u > 0).slice(0, 200) : null;
    return ctx.jobs.start({ kind: 'mail.fetch', title: want ? 'Bring in mail found on the server' : older ? 'Load older mail' : 'Check mail', agentId, chatId, input: { older: !!older, count: want ? want.length : n },
      run: async (job) => withMailbox(acct, job.signal, async (client, uv) => {
        const t0 = now();
        if (ctx.kv.get('uidvalidity:' + acct.id) !== uv) ctx.kv.set('uidvalidity:' + acct.id, uv);
        const span = ctx.db.get('SELECT MIN(uid) AS lo, MAX(uid) AS hi FROM m_mail_messages WHERE account_id = ? AND mailbox = ? AND uidvalidity = ?', acct.id, MAILBOX, uv) || {};
        let list = [];
        const mark = 'checked:' + acct.id + ':' + uv;   // Check mail has read everything at or below this uid; a stopped check leaves it low
        const checking = !want && !older;
        if (want) list = want.length ? await envelopes(client, want.join(','), true) : [];
        else if (older && span.lo > 1) { const hits = (await client.search({ uid: `1:${span.lo - 1}` }, { uid: true })) || []; const pick = hits.map(Number).sort((a, b) => a - b).slice(-n); list = pick.length ? await envelopes(client, pick.join(','), true) : []; }
        else if (older && span.lo) list = [];
        else if (span.hi) { const from = Math.min(span.hi, Number(ctx.kv.get(mark, span.hi))); list = (await envelopes(client, `${from + 1}:*`, true)).filter((e) => e.uid > from); }
        else { const total = client.mailbox?.exists || 0; list = total ? await envelopes(client, `${Math.max(1, total - n + 1)}:*`, false) : []; }
        const unread = list.filter((e) => !known(acct, uv, e.uid)).sort((a, b) => b.uid - a.uid);
        list = unread.slice(0, want ? 200 : n);
        // before reading, Check mail lowers its mark below everything it found, so a stop or a cut at n leaves the rest for the next Check mail
        if (checking && unread.length) ctx.kv.set(mark, Math.min(Number(ctx.kv.get(mark, span.hi || Infinity)), unread[unread.length - 1].uid - 1));
        let added = 0; let big = 0;
        for (const [i, e] of list.entries()) {
          job.throwIfStopped();
          job.progress(i / Math.max(1, list.length), `Reading ${i + 1} of ${list.length}`);
          if (e.size > LIMITS.message) { if (store(acct, uv, e, null)) { added++; big++; } continue; }   // never downloaded: the envelope is kept, marked too large
          const msg = await client.fetchOne(String(e.uid), { source: { maxLength: LIMITS.message } }, { uid: true });
          job.throwIfStopped();
          if (!msg?.source || msg.source.length >= LIMITS.message) { if (store(acct, uv, e, null)) { added++; big++; } continue; }
          const p = await parseMessage(msg.source, { authServer: checkServer(acct).server });
          job.throwIfStopped();
          if (store(acct, uv, e, p)) added++;
        }
        if (checking && list.length === unread.length) ctx.kv.set(mark, Math.max(span.hi || 0, ...list.map((e) => e.uid)));
        emit({ change: 'inbox' });
        if (checking && added) importantAfter(acct.id, t0);
        const text = added ? `${added} ${added === 1 ? 'message' : 'messages'} brought in${big ? `, ${big} too large to read here (over 25 MB)` : ''}.` : older ? 'No older mail on the server.' : 'No new mail.';
        ctx.activity('Mail checked', text);
        return { added, tooLarge: big, text };
      }) });
  }

  /** "Search the mailbox": the server's own search; only the envelopes of the hits are fetched. */
  async function searchServer(q, { limit = 30, accountId = null } = {}) {
    const term = clip(q, 200); if (!term) throw fail('Type what to look for.', { status: 400 });
    const acct = readable(accountId);
    return withMailbox(acct, ctx.panic.signal, async (client, uv) => {
      const hits = ((await client.search({ or: [{ from: term }, { subject: term }, { body: term }] }, { uid: true })) || []).map(Number).sort((a, b) => a - b).slice(-Math.max(1, Math.min(100, Number(limit) || 30)));
      const list = hits.length ? await envelopes(client, hits.join(','), true) : [];
      return list.sort((a, b) => b.uid - a.uid).map((e) => ({ uid: e.uid, from: e.from, name: e.name, subject: e.subject, date: e.date, tooLarge: e.size > LIMITS.message, here: known(acct, uv, e.uid) }));
    });
  }

  const allowedMsg = (r) => !!r.confirmed && isAllowed(r.from_addr);
  const msgLine = (r) => ({ id: r.id, from: r.from_addr, name: r.from_name || '', subject: r.subject || '', date: r.date, allowed: allowedMsg(r), confirmed: !!r.confirmed, tooLarge: !!r.too_large, hasAttachments: !!r.has_attachments });
  const attOut = (a) => ({ id: a.id, nameGiven: a.name_given, nameSafe: a.name_safe, claimedType: a.claimed_type, foundType: a.found_type, size: a.size, sha256: a.sha256, state: a.state, savedPath: a.saved_path || null, readBy: a.read_by || null, note: a.error || STATE_NOTE[a.state] || '' });
  const STATE_NOTE = { listed: 'Not read yet.', read: 'Read as text.', too_large: 'Too large to read here (over 20 MB, or it unpacks too big).', mismatch: 'Its name says one kind of file but it is another, so it is not opened.', not_read: 'This kind of file is not read here.' };
  const msgRow = (id) => ctx.db.get('SELECT * FROM m_mail_messages WHERE id = ?', String(id || ''));
  const attachments = (msgId) => ctx.db.all('SELECT * FROM m_mail_attachments WHERE msg_id = ? ORDER BY idx', String(msgId || '')).map(attOut);
  /** One message as stored: its text unwrapped (the page shows it as text only, never as HTML). */
  function messageRaw(id) {
    const r = msgRow(id); if (!r) return null;
    const rt = replyTarget({ from: r.from_addr, replyTo: r.reply_to });
    return { ...msgLine(r), fromName: r.from_name || '', to: r.to_addrs || '', cc: r.cc_addrs || '', text: r.text || '', textFrom: r.text_from, hiddenRemoved: r.hidden_removed || 0,
      replyOther: rt.other, messageId: r.message_id || null, threadId: r.thread_id || null, attachments: attachments(r.id),
      note: r.too_large ? 'This message is over 25 MB, so it was not downloaded. Open it in your mail program.' : !r.confirmed ? 'The mail server could not confirm who sent this.' : '' };
  }
  const messages = ({ before = null, limit = 50 } = {}) => (before ? ctx.db.all('SELECT * FROM m_mail_messages WHERE date < ? ORDER BY date DESC LIMIT ?', before, limit) : ctx.db.all('SELECT * FROM m_mail_messages ORDER BY date DESC LIMIT ?', limit)).map(msgLine);
  /** Local search over the kept mail: words, all of them, in subject, text or sender. No bodies in the answer. */
  function searchLocal(q, { limit = 20 } = {}) {
    const words = (String(q ?? '').match(/[\p{L}\p{N}][\p{L}\p{N}@._-]*/gu) || []).slice(0, 12);
    if (!words.length) return messages({ limit: Math.min(100, Number(limit) || 20) });
    const match = words.map((w) => `"${w.replace(/"/g, '')}"*`).join(' ');
    const ids = ctx.db.all('SELECT msg FROM m_mail_fts WHERE m_mail_fts MATCH ? ORDER BY rank LIMIT ?', match, Math.max(1, Math.min(100, Number(limit) || 20))).map((r) => r.msg);
    return ids.map(msgRow).filter(Boolean).map(msgLine);
  }

  // ---- attachments: read as data only, saved only through Files' write (its file.write approval) ----
  const attRow = (id) => ctx.db.get('SELECT * FROM m_mail_attachments WHERE id = ?', String(id || ''));
  /** The attachment's bytes, fetched again from the server (they are not kept on this PC until saved). */
  async function attachmentBytes(a, m, signal) {
    const acct = readable(m.account_id);
    return withMailbox(acct, signal || ctx.panic.signal, async (client, uv) => {
      if (uv !== m.uidvalidity) throw fail('The mailbox was renumbered by the mail server. Press Check mail, then try again.', { status: 409, code: 'renumbered' });
      const msg = await client.fetchOne(String(m.uid), { source: { maxLength: LIMITS.message } }, { uid: true });
      if (!msg?.source) throw fail('The mail server no longer has this message.', { status: 404 });
      const p = await parseMessage(msg.source);
      const got = p.attachments[a.idx];
      if (!got || got.sha256 !== a.sha256) throw fail('This attachment changed on the server, so it was not used.', { status: 409, code: 'changed' });
      return got.bytes;
    });
  }
  const patchAtt = (id, patch) => { const cols = Object.keys(patch); ctx.db.run(`UPDATE m_mail_attachments SET ${cols.map((c) => c + ' = ?').join(', ')} WHERE id = ?`, ...cols.map((c) => patch[c]), id); emit({ change: 'attachment', id }); };
  async function ocr(bytes, ext, who) {
    const files = ctx.modules.api('files');
    if (typeof files?.ocr !== 'function') throw fail('Reading pictures and scans needs the picture reader in Files.', { code: 'no_ocr', status: 409 });
    const r = await files.ocr({ bytes, ext, who, online: false });
    return { text: String(r?.text || ''), readBy: `picture reader: ${clip(r?.label, 80) || 'local model'}` };
  }
  /** Read an attachment's text. Returns { text, readBy, name }; refusals throw a plain sentence. Nothing is opened by a program. */
  async function readAttachmentRaw(attId, who = {}) {
    const a = attRow(attId); if (!a) throw fail('That attachment is not here.', { status: 404 });
    const m = msgRow(a.msg_id); if (!m) throw fail('That message is gone.', { status: 404 });
    if (a.text != null) return { text: a.text, readBy: a.read_by, name: a.name_safe, cut: a.text_chars > a.text.length };
    if (a.state !== 'listed') throw fail(STATE_NOTE[a.state] || 'This attachment is not read here.', { status: 409, code: a.state });
    const bytes = await attachmentBytes(a, m, who.signal);
    let out;
    try {
      if (a.found_type === 'pdf') {
        const { pdfToText } = await import('../files/pdf-text.js');
        try { out = { text: await pdfToText(bytes, { signal: who.signal || ctx.panic.signal || null }), readBy: 'text in the file' }; }
        catch (e) { if (e.code !== 'pdfNoText') throw e; out = await ocr(bytes, '.pdf', who); }
      } else if (['docx', 'xlsx', 'pptx'].includes(a.found_type)) {
        const z = zipCheck(bytes); if (!z.ok) { patchAtt(a.id, { state: 'too_large' }); throw fail(STATE_NOTE.too_large, { status: 409, code: 'too_large' }); }
        const { basicToMarkdown } = await import('../files/convert.js');
        out = { text: basicToMarkdown(bytes, kindExt(a.found_type)).markdown, readBy: 'text in the file' };
      } else if (a.found_type === 'text') out = { text: bytes.toString('utf8').replace(/^﻿/, ''), readBy: 'text in the file' };
      else if (PICTURE.has(a.found_type)) out = await ocr(bytes, kindExt(a.found_type), who);
      else throw fail(STATE_NOTE.not_read, { status: 409, code: 'not_read' });
    } catch (e) {
      // a PDF refused as too large or too slow says so in its own words; too large is kept as the attachment's state
      const own = ['no_ocr', 'no_local_vision', 'too_large', 'timeout'].includes(e.code) || e.status;
      const line = own ? e.message : (ctx.log('attachment read', e.message), 'This file could not be read. It may be damaged or locked with a password.');
      patchAtt(a.id, { error: line, ...(e.code === 'too_large' ? { state: 'too_large' } : {}) });
      throw fail(line, { status: e.status || 409, code: e.code || 'unreadable' });
    }
    const text = String(out.text || '');
    const kept = text.slice(0, LIMITS.text);
    patchAtt(a.id, { state: 'read', text: kept, text_chars: text.length, read_by: out.readBy, error: null });
    return { text: kept, readBy: out.readBy, name: a.name_safe, cut: text.length > kept.length };
  }
  const monthOf = (iso) => { try { const p = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: ctx.settings.get('timeZone') || undefined }).formatToParts(new Date(iso || Date.now())); return `${p.find((x) => x.type === 'year').value}-${p.find((x) => x.type === 'month').value}`; } catch { return String(iso || now()).slice(0, 7); } };
  /** Save an attachment into Files: mail/<yyyy-mm>/<sender domain>/<safe name>, through Files' write and its approval. */
  async function saveAttachment(attId, who = {}) {
    const a = attRow(attId); if (!a) throw fail('That attachment is not here.', { status: 404 });
    const m = msgRow(a.msg_id); if (!m) throw fail('That message is gone.', { status: 404 });
    const files = ctx.modules.api('files');
    if (typeof files?.write !== 'function') throw fail('Saving needs the Files module. Switch it on in Settings › Modules.', { status: 409, code: 'no_files' });
    const domain = (String(m.from_addr || '').split('@')[1] || 'unknown-sender').toLowerCase().replace(/[^a-z0-9.-]/g, '').replace(/^\.+|\.+$/g, '').replace(/\.{2,}/g, '.').slice(0, 80) || 'unknown-sender';
    const dir = `mail/${monthOf(m.date)}/${domain}`;
    const taken = new Set(((await files.list(dir).catch(() => null))?.items || []).map((x) => x.name.toLowerCase()));
    let name = a.name_safe; const dot = name.lastIndexOf('.'); const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    for (let i = 2; taken.has(name.toLowerCase()) && i < 1000; i++) name = `${stem} (${i})${ext}`;
    const bytes = await attachmentBytes(a, m, who.signal);
    const w = await files.write(`${dir}/${name}`, bytes, who);
    patchAtt(a.id, { saved_path: w.path });
    return { ok: true, path: w.path, name: w.name, text: `Saved in Files › ${w.path.split('/').join(' › ')}.` };
  }

  /** A draft in the thread of a kept message: to its sender (never a different Reply-To by itself), "Re: subject". */
  function replyDraft({ msgId, text } = {}, who = {}) {
    const m = msgRow(msgId); if (!m) throw fail('That message is not here.', { status: 404 });
    const { to, other } = replyTarget({ from: m.from_addr, replyTo: m.reply_to });
    if (!EMAIL.test(to)) throw fail('This message has no sender address to reply to.', { status: 409 });
    const subject = /^\s*re\s*:/i.test(m.subject || '') ? m.subject : `Re: ${m.subject || ''}`.trim();
    const d = makeDraft({ to, subject, text, agentId: who.agentId || null, chatId: who.chatId || null, accountId: m.account_id });
    const refs = [...String(m.refs || '').split(/\s+/).filter(Boolean), ...(m.message_id ? [m.message_id] : [])].join(' ') || null;
    if (m.message_id) ctx.db.run('UPDATE m_mail_drafts SET in_reply_to = ?, refs = ?, thread_id = ?, reply_to_msg = ? WHERE id = ?', m.message_id, refs, m.thread_id, m.id, d.id);
    emit({ change: 'draft', id: d.id });
    return { ...getDraft(d.id), other, note: other ? `The mail asks for replies to go to ${other}. This draft goes to ${to}, who sent it. Change the address yourself if you want the other one.` : '' };
  }
  // the kept mail, newest first, in the old Inbox shape (text only for allowed, confirmed senders)
  const inbox = () => ctx.db.all('SELECT * FROM m_mail_messages ORDER BY date DESC LIMIT 100').map((r) => ({ ...msgLine(r), text: allowedMsg(r) ? r.text : null }));

  ctx.tool({ name: 'mail_draft', description: 'Write a mail draft. It waits for the owner, who approves and sends it; nothing is sent by this tool.',
    parameters: { type: 'object', properties: { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } }, required: ['to', 'subject', 'body'] },
    async run(args, call) {
      let d; try { d = makeDraft({ to: args.to, subject: args.subject, text: args.body, agentId: call.agentId, chatId: call.chatId }); } catch (e) { return { ok: false, error: e.message }; }
      const card = { kind: 'draft', title: `Mail to ${d.to}`, to: d.to, subject: d.subject, body: d.body, note: 'Open Mail and press Approve and send to send it.', actions: [{ label: 'Open Mail', go: '#/mail' }] };
      if (call.emitCard) call.emitCard(card); else if (call.chatId) ctx.chatCard(call.chatId, card);
      return { ok: true, draftId: d.id, approvalId: null, text: `The draft to ${d.to} is waiting for you. Nothing is sent until you press Approve and send.${account() ? '' : ' There is no mail account yet: add one in Settings › Mail accounts.'}` };
    } });

  const ownerOnly = (res, owner) => { if (!owner) { ctx.json(res, { error: 'Only the owner at this desk can do that.' }, 403); return true; } return false; };
  const errOut = (res, e) => ctx.json(res, { error: e.message, code: e.code }, e.status || (e.code === 'not_granted' ? 403 : 502));
  ctx.route('GET', '/state', (req, res) => ctx.json(res, { accounts: accounts(), drafts: listDrafts().filter(d => d.status !== 'sent'), sent: listDrafts('sent'), allowed: allowed(), inbox: inbox(), providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, p]) => [k, { label: p.label, need: p.need || '', note: p.note, smtp: p.smtp, imap: p.imap, works: p.works !== false }])) }));
  ctx.route('POST', '/accounts', (req, res, { body, owner }) => { if (ownerOnly(res, owner)) return; try { ctx.json(res, { account: addAccount(body || {}) }); } catch (e) { errOut(res, e); } });
  ctx.route('DELETE', '/accounts/:id', (req, res, { params, owner }) => { if (ownerOnly(res, owner)) return; ctx.db.run('DELETE FROM m_mail_accounts WHERE id = ?', params.id); ctx.secrets.set('pass_' + params.id, null); ms.forget(params.id); ctx.kv.del(SERVER_KEY(params.id)); emit({ change: 'account' }); ctx.json(res, { ok: true }); });
  ctx.route('POST', '/accounts/:id/test', async (req, res, { params, owner }) => { if (ownerOnly(res, owner)) return; const a = account(params.id); if (!a) return ctx.json(res, { error: 'Not found' }, 404);
    // a test reaches the mail server like a send: never while everything is stopped, never offline unless the server is this PC
    if (ctx.panic.halted) return ctx.json(res, { ok: false, code: 'halted', text: 'Everything is stopped. Press Resume first.' }, 409);
    if (ctx.settings.get('online') === false && !LOOPBACK.has(a.smtp.host)) return ctx.json(res, { ok: false, code: 'offline', text: 'The desk is offline. Testing mail needs the internet.' }, 409);
    const tr = transportFor(a); live.add(tr); try { await tr.verify(); ctx.json(res, { ok: true, text: 'The server accepted the sign-in.' }); } catch (e) { ctx.json(res, { ok: false, text: e.message }); } finally { tr.close(); live.delete(tr); } });
  // Which server's check confirms senders on this account. The owner sets it once; empty clears it. Kept mail is checked again.
  ctx.route('POST', '/accounts/:id/sender-check', (req, res, { params, owner, body }) => {
    if (ownerOnly(res, owner)) return;
    const r = ctx.db.get('SELECT * FROM m_mail_accounts WHERE id = ?', params.id); if (!r) return ctx.json(res, { error: 'Not found' }, 404);
    const server = clip(body?.server, 200).toLowerCase();
    if (server && !SERVER_NAME.test(server)) return ctx.json(res, { error: 'Type the server name as it appears, for example mx.example.com.' }, 400);
    if (server) ctx.kv.set(SERVER_KEY(r.id), { server, at: now() }); else ctx.kv.del(SERVER_KEY(r.id));
    const known = checkServer(r).server;
    const n = recheck(r.id, known);
    emit({ change: 'account', id: r.id }); emit({ change: 'inbox' });
    ctx.json(res, { account: account(r.id), text: known ? `Senders on ${r.email} now count as confirmed only when ${known} says so. ${n} kept ${n === 1 ? 'message was' : 'messages were'} checked again.` : `No server is set for ${r.email}, so its senders show as not confirmed.` });
  });
  // Sign in with Microsoft (Outlook / Microsoft 365): start shows a short code and the address to open; the page asks for the outcome.
  // A new account is stored only once Microsoft says yes. { accountId } signs an existing account in again.
  function microsoftAccount(email, name) {
    const p = PROVIDERS.outlook;
    const had = ctx.db.get("SELECT id FROM m_mail_accounts WHERE email = ? AND provider = 'outlook'", email);
    if (had) return had.id;
    const id = rid('ma_');
    ctx.db.run('INSERT INTO m_mail_accounts (id, label, email, name, provider, smtp_host, smtp_port, smtp_tls, imap_host, imap_port, imap_tls, username, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, email, email, name || ctx.settings.get('ownerName') || '', 'outlook', p.smtp.host, p.smtp.port, p.smtp.tls, p.imap.host, p.imap.port, p.imap.tls, email, now());
    return id;
  }
  ctx.route('POST', '/accounts/microsoft/start', async (req, res, { owner, body }) => {
    if (ownerOnly(res, owner)) return;
    try {
      const again = body?.accountId ? account(body.accountId) : null;
      if (body?.accountId && !isMicrosoft(again)) return ctx.json(res, { error: 'That account is not an Outlook / Microsoft 365 account.' }, 404);
      const email = again ? again.email : clip(body?.email, 200).toLowerCase();
      if (!EMAIL.test(email)) return ctx.json(res, { error: 'Type the full mail address.' }, 400);
      const clientId = clip(body?.clientId, 80) || (again && ms.clientOf(again.id)) || clip(ctx.settings.get('mail.microsoftClientId'), 80);
      const name = clip(body?.name, 120);
      const signIn = await ms.start({ clientId, save: async (tok) => {
        if (again && !ctx.db.get('SELECT id FROM m_mail_accounts WHERE id = ?', again.id)) throw new Error('That account was removed while signing in. Nothing was kept.');
        const id = again ? again.id : microsoftAccount(email, name);
        ms.keep(id, tok.clientId, tok);
        emit({ change: 'account', id });
        ctx.activity('Mail account signed in with Microsoft', email);
        return `Signed in. ${email} can now read mail here, and send it only when you approve.`;
      } });
      ctx.json(res, { signIn });
    } catch (e) { errOut(res, e); }
  });
  ctx.route('GET', '/accounts/microsoft/:sid', (req, res, { params }) => { const s = ms.status(params.sid); s ? ctx.json(res, { signIn: s }) : ctx.json(res, { error: 'That sign-in is over. Press Sign in with Microsoft again.' }, 404); });
  ctx.route('POST', '/accounts/microsoft/:sid/cancel', (req, res, { params, owner }) => { if (ownerOnly(res, owner)) return; const s = ms.cancel(params.sid); s ? ctx.json(res, { signIn: s }) : ctx.json(res, { error: 'That sign-in is over.' }, 404); });
  // Check mail / Load older: a job (it shows in Tasks and outlives the page); the press waits up to a minute for it
  const fetchRoute = async (res, o) => {
    try {
      const job = await fetchMail(o);
      const j = await ctx.jobs.wait(job.id, 60000);
      const done = j?.status === 'done';
      ctx.json(res, { jobId: job.id, status: j?.status, text: done ? j.output?.text : j?.status === 'failed' ? `Mail could not be checked: ${clip(j.error, 200)}` : j?.status === 'stopped' ? 'Stopped.' : 'Still reading. It goes on in the background; see Tasks.', inbox: inbox() }, j?.status === 'failed' ? 502 : 200);
    } catch (e) { errOut(res, e); }
  };
  ctx.route('POST', '/inbox/fetch', async (req, res, { owner, body }) => { if (ownerOnly(res, owner)) return; await fetchRoute(res, { older: !!body?.older }); });
  ctx.route('POST', '/fetch', async (req, res, { owner, body }) => { if (ownerOnly(res, owner)) return; await fetchRoute(res, { older: !!body?.older, uids: Array.isArray(body?.uids) ? body.uids : null }); });
  ctx.route('GET', '/messages', (req, res, { query }) => ctx.json(res, { messages: query?.q ? searchLocal(query.q, { limit: Number(query.limit) || 50 }) : messages({ before: query?.before || null, limit: Math.min(200, Number(query?.limit) || 50) }) }));
  ctx.route('GET', '/messages/:id', (req, res, { params }) => { const m = messageRaw(params.id); m ? ctx.json(res, { message: m }) : ctx.json(res, { error: 'That message is not here.' }, 404); });
  ctx.route('POST', '/search/server', async (req, res, { owner, body }) => { if (ownerOnly(res, owner)) return; try { const found = await searchServer(body?.q, { limit: body?.limit }); ctx.json(res, { found, text: found.length ? `${found.length} found on the server.` : 'Nothing found on the server.' }); } catch (e) { errOut(res, e); } });
  ctx.route('POST', '/attachments/:id/read', async (req, res, { owner, params }) => { if (ownerOnly(res, owner)) return; try { ctx.json(res, await readAttachmentRaw(params.id, {})); } catch (e) { errOut(res, e); } });
  ctx.route('POST', '/attachments/:id/save', async (req, res, { owner, params }) => { if (ownerOnly(res, owner)) return; try { ctx.json(res, await saveAttachment(params.id, {})); } catch (e) { errOut(res, e); } });
  ctx.route('POST', '/messages/:id/reply', (req, res, { owner, params, body }) => { if (ownerOnly(res, owner)) return; try { ctx.json(res, { draft: replyDraft({ msgId: params.id, text: body?.text }, {}) }); } catch (e) { errOut(res, e); } });
  ctx.route('POST', '/allowed', (req, res, { body, owner }) => { if (ownerOnly(res, owner)) return; const a = clip(body?.address, 200).toLowerCase(); if (!a || !(EMAIL.test(a) || /^@?[a-z0-9.-]+\.[a-z]{2,}$/.test(a))) return ctx.json(res, { error: 'Type a mail address or a domain like @example.com.' }, 400); ctx.db.run('INSERT OR IGNORE INTO m_mail_allowed (id, address, created) VALUES (?, ?, ?)', rid('al_'), a, now()); emit({ change: 'allowed' }); ctx.json(res, { allowed: allowed() }); });
  ctx.route('DELETE', '/allowed/:id', (req, res, { params, owner }) => { if (ownerOnly(res, owner)) return; ctx.db.run('DELETE FROM m_mail_allowed WHERE id = ?', params.id); emit({ change: 'allowed' }); ctx.json(res, { allowed: allowed() }); });
  ctx.route('POST', '/drafts', (req, res, { body, owner }) => { if (ownerOnly(res, owner)) return; ctx.json(res, { draft: draft({ to: body?.to, subject: body?.subject, body: body?.body }) }); });
  ctx.route('PATCH', '/drafts/:id', (req, res, { params, body, owner }) => { if (ownerOnly(res, owner)) return; if (sending.has(params.id)) return ctx.json(res, { error: GOING_OUT }, 409); const d = getDraft(params.id); if (!d) return ctx.json(res, { error: 'Not found' }, 404); if (d.status === 'sent') return ctx.json(res, { error: 'This one is already sent.' }, 409); if (OTHERS.includes(d.source)) return ctx.json(res, { error: 'Send this one again from the page that wrote it.' }, 409); updDraft(d.id, { ...(body?.to != null ? { to: clip(body.to, 300) } : {}), ...(body?.subject != null ? { subject: clip(body.subject, 300) } : {}), ...(body?.body != null ? { body: String(body.body).slice(0, 20000) } : {}), approvalId: null, status: 'waiting', note: null }); waiting.get(d.id)?.abort('edited'); waiting.delete(d.id); ctx.json(res, { draft: getDraft(d.id) }); });
  ctx.route('DELETE', '/drafts/:id', (req, res, { params, owner }) => { if (ownerOnly(res, owner)) return; if (sending.has(params.id)) return ctx.json(res, { error: GOING_OUT }, 409); waiting.get(params.id)?.abort('deleted'); ctx.db.run("DELETE FROM m_mail_drafts WHERE id = ? AND status != 'sent'", params.id); emit({ change: 'draft' }); ctx.json(res, { ok: true }); });
  // "Approve and send": the page fetches the draft as stored now (GET), shows all of it, and "Send" posts back the
  // { to, subject, body } it showed. Refused unless the stored draft still matches; the approval's payload is exactly that.
  ctx.route('GET', '/drafts/:id', (req, res, { params }) => { const d = getDraft(params.id); d ? ctx.json(res, { draft: d, send: sendable(d) }) : ctx.json(res, { error: 'Not found' }, 404); });
  ctx.route('POST', '/drafts/:id/send', (req, res, { params, body, owner }) => {
    if (ownerOnly(res, owner)) return; if (sending.has(params.id)) return ctx.json(res, { error: GOING_OUT }, 409); const d = getDraft(params.id); if (!d) return ctx.json(res, { error: 'Not found' }, 404);
    if (OTHERS.includes(d.source)) return ctx.json(res, { error: 'Send this one again from the page that wrote it.' }, 409);
    if (d.status === 'sent') return ctx.json(res, { error: 'This one is already sent.' }, 409);
    const item = sendable(d);
    if (!item.to.trim()) return ctx.json(res, { error: 'This draft has no address yet. Add an address first.' }, 409);
    const block = neverBlock(addressesOf(item.to).list, 'mail');
    if (block) return ctx.json(res, { error: block, code: 'never_contact' }, 409);
    if (!samePress(body, item)) return ctx.json(res, { error: 'The draft changed. Look at it again.', send: item }, 409);
    const la = d.approvalId && waiting.has(d.id) && ctx.approval.get?.(d.approvalId);
    ctx.json(res, { approvalId: la?.status === 'pending' && sameItem(la.payload, item) ? d.approvalId : askToSend(d.id) });
  });
  // "Change this part": only the chosen span, a few words around it and the ask go to the model (draft text wrapped as data,
  // so quoted incoming mail stays data); code splices the reply. "Use this" saves through PATCH above, which withdraws an open ask.
  partRoute(ctx, { load: (id) => { const d = getDraft(id); return d && { text: d.body, agentId: d.agentId || null, status: d.status, busy: sending.has(id), other: OTHERS.includes(d.source) }; }, closed: (d) => (d.busy ? GOING_OUT : d.status === 'sent' ? 'This one is already sent.' : d.other ? 'Send this one again from the page that wrote it.' : ''), wrap: wrapUntrusted, maxText: 20000 });

  // ---- important mail on arrival (modules/flows/important.js): off until the owner switches it on; then Check mail runs
  // every hour through a Flows schedule he approved once, and each new linked mail is scored. Drafts only, never a send.
  const imp = createImportant(ctx, {
    row: (id) => msgRow(id),
    replyToOwn: (m) => !!m.in_reply_to && !!ctx.db.get("SELECT 1 AS x FROM m_mail_drafts WHERE status = 'sent' AND message_id = ?", m.in_reply_to),
    reply: (msgId, text) => { const d = replyDraft({ msgId, text }, {}); ctx.db.run("UPDATE m_mail_drafts SET source = 'important' WHERE id = ?", d.id); emit({ change: 'draft', id: d.id }); return getDraft(d.id); },
    draftStatus: (id) => getDraft(id)?.status || null,
    dayStart: () => dayStartIn(ownZone()),
    wrap: wrapUntrusted,
  });
  const CHECK_REF = { run: 'check' };
  const IMPORTANT_ASK = { 'How often': 'Every hour', Work: 'Check mail. Important mail from your companies gets a reply draft. Nothing is sent.' };
  function importantAfter(accountId, since) {
    if (!imp.settings().on) return;
    const ids = ctx.db.all('SELECT id FROM m_mail_messages WHERE account_id = ? AND fetched >= ? ORDER BY date', accountId, since).map((r) => r.id);
    if (!ids.length) return;
    ctx.jobs.start({ kind: 'mail.important', title: 'Important mail', input: { count: ids.length }, run: (job) => imp.run(ids, { signal: job.signal }) })
      .catch((e) => ctx.log('important mail', e.message));
  }
  async function importantOn() {
    const flows = ctx.modules.api('flows');
    const id = ctx.kv.get('important.scheduleId', null);
    if (!(id && flows?.get?.(id)?.id)) { const sch = await flows.schedule({ title: 'Check mail', cron: '7 * * * *', moduleId: 'mail', ref: CHECK_REF }); ctx.kv.set('important.scheduleId', sch.id); }
    ctx.kv.set('important.on', true); emit({ change: 'important' });
  }
  function importantOff() {
    const id = ctx.kv.get('important.scheduleId', null);
    if (id) { try { ctx.modules.api('flows')?.remove?.(id); } catch {} ctx.kv.set('important.scheduleId', null); }
    ctx.kv.set('important.on', false); emit({ change: 'important' });
  }
  const importantState = () => ({ ...imp.state(), ask: IMPORTANT_ASK, sends: 'The sender, subject and text of each important mail' });
  ctx.route('GET', '/important', (req, res) => ctx.json(res, importantState()));
  // switching on asks once (schedule.repeat always asks); the schedule is made only after that yes, for exactly this work
  ctx.route('POST', '/important', async (req, res, { body, owner }) => {
    if (ownerOnly(res, owner)) return;
    if (body?.on !== true) { importantOff(); return ctx.json(res, importantState()); }
    if (imp.settings().on) return ctx.json(res, importantState());
    if (!ctx.modules.api('flows')?.schedule) return ctx.json(res, { error: 'Switch on Schedules first.' }, 409);
    if (!account()) return ctx.json(res, { error: 'Add a mail account in Settings › Mail accounts first.' }, 409);
    // one card at a time: a second press while it is open gets the same card
    const open = ctx.kv.get('important.askId', null);
    if (open && ctx.approval.listPending().some((a) => a.id === open)) return ctx.json(res, { ...importantState(), asked: true, approvalId: open });
    const before = new Set(ctx.approval.listPending().map((a) => a.id));
    const p = ctx.approval.request({ action: 'schedule.repeat', title: 'Check mail every hour', detail: 'Every hour: the work below runs each time.', payload: IMPORTANT_ASK });
    const approvalId = ctx.approval.listPending().filter((a) => !before.has(a.id) && a.action === 'schedule.repeat').pop()?.id || null;
    ctx.kv.set('important.askId', approvalId);
    p.then(async (d) => {
      if (!d?.ok) return;
      try { if (!ctx.approval.assertGranted(d.id, 'schedule.repeat', IMPORTANT_ASK)) return; } catch { return; }
      try { await importantOn(); } catch (e) { ctx.log('important mail on', e.message); }
    });
    ctx.json(res, { ...importantState(), asked: true, approvalId });
  });
  ctx.route('POST', '/important/yes', async (req, res, { body, owner }) => {
    if (ownerOnly(res, owner)) return;
    let y;
    try { y = await imp.setYes({ providers: body?.providers, hosts: body?.hosts }); ctx.kv.set('important.held', null); }
    catch { return ctx.json(res, { error: 'No model could be reached. Try again.' }, 502); }
    // the mail that was held waits for no new check: it is scored again now
    if ((ctx.kv.get('important.heldIds', []) || []).length) ctx.jobs.start({ kind: 'mail.important', title: 'Important mail', input: {}, run: (job) => imp.retryHeld({ signal: job.signal }) }).catch((e) => ctx.log('important mail', e.message));
    ctx.json(res, { providers: y.providers, hosts: y.hosts });
  });
  ctx.route('DELETE', '/important/yes', (req, res, { owner }) => {
    if (ownerOnly(res, owner)) return; const had = !!ctx.kv.get('important.yes', null)?.providers?.length; ctx.kv.set('important.yes', null); ctx.json(res, { providers: [], had });
  });

  const api = {
    draft: (o) => makeDraft(o), makeDraft, send: (o) => send(o), accounts: () => accounts(), drafts: () => listDrafts(),
    /** Sales pace: the owner's numbers, today's count per mailbox, the bounce watch. setPace keeps each number in range. */
    pace: () => ({ ...pace(), bounce: bounceState(), today: accounts().map(a => ({ email: a.email, sent: sentToday(a.id) })) }),
    setPace: (v = {}) => { ctx.kv.set('pace', paceOf({ ...pace(), ...v })); emit({ change: 'pace' }); return pace(); },
    /** The owner's Resume after a bounce pause: only reports after this moment count again. */
    resumeSales: () => { ctx.kv.set('bounce:resumedAt', now()); emit({ change: 'pace' }); return bounceState(); },
    /** Yes or no only, for the set-up list: is a mailbox added, and has mail ever been fetched from one (a real answer). */
    ready: () => ({ added: !!ctx.db.get('SELECT 1 AS x FROM m_mail_accounts LIMIT 1'), fetched: !!(ctx.db.get('SELECT 1 AS x FROM m_mail_messages LIMIT 1') || ctx.db.get('SELECT 1 AS x FROM m_mail_inbox LIMIT 1')) }),
    /** For agents: recent mail from allowed, confirmed senders only, marked as untrusted text. */
    inbox: () => inbox().filter(m => m.allowed).slice(0, 30).map(m => ({ from: m.from, subject: wrapUntrusted(clip(m.subject, 120)), date: m.date, text: wrapUntrusted(m.text || '') })),
    /** Kept mail matching the words (subject, text, sender): [{ id, from, name, subject, date, allowed, confirmed, tooLarge, hasAttachments }]. No bodies. */
    search: async (q, { limit = 20 } = {}) => searchLocal(q, { limit }),
    /** One kept message; its text wrapped as untrusted data. null when it is not here. */
    message: (id) => { const m = messageRaw(id); return m && { ...m, text: wrapUntrusted(m.text) }; },
    /** A message's attachments: [{ id, nameGiven, nameSafe, claimedType, foundType, size, sha256, state, savedPath, readBy, note }]. */
    attachments: (msgId) => attachments(msgId),
    /** An attachment's text, wrapped as untrusted data: { text, readBy, name, cut }. Throws a plain sentence when it is not read. */
    readAttachment: async (attId, who = {}) => { const r = await readAttachmentRaw(attId, who); return { ...r, text: wrapUntrusted(r.text) }; },
    /** Save into Files (mail/<yyyy-mm>/<sender domain>/<name>) through Files' write, so its file.write approval applies. */
    saveAttachment: (attId, who = {}) => saveAttachment(attId, who),
    /** A draft in the thread: to the sender, "Re: subject", in_reply_to and references set. Nothing is sent. */
    replyDraft: (o, who = {}) => replyDraft(o, who),
    /** Important mail: the switch, the held line and the newest scored mail with each draft's status now (for the briefs). */
    important: () => imp.state(),
    /** The hourly Check mail the owner approved (Flows' module schedule); scoring follows in its own job. */
    runScheduled: async (ref) => {
      if (ref?.run !== CHECK_REF.run) return { text: 'Not a run Mail knows.' };
      if (!imp.settings().on) return { text: 'Important mail is off.' };
      const job = await fetchMail({}); const j = await ctx.jobs.wait(job.id, 10 * 60000);
      return { text: j?.status === 'done' ? j.output?.text : `Mail was not checked: ${clip(j?.error || j?.status, 200)}` };
    },
    /** What waits for the owner (MODULES.md "waiting()"): drafts not yet sent, at most 20, newest first. Sent and deleted
     *  drafts, those he said no to, and an item with an open approval (Home shows it as that approval) are not returned. Send carries needsShow: the full text is opened first. */
    // an approved draft whose send failed (a "Not sent" note, no sentAt) has not gone out and needs the owner too, unless
    // another module wrote it (that module resends it). A draft with an open ask shows on Home as that approval; one going out, not at all.
    waiting: () => [...listDrafts('waiting'), ...listDrafts('approved').filter((d) => !d.sentAt && d.note)].filter((d) => !OTHERS.includes(d.source) && !waiting.has(d.id) && !sending.has(d.id)).map((d) => ({ id: d.id, kind: 'draft', title: clip(`Mail to ${d.to || 'no address'}: ${d.subject || '(no subject)'}`, 140), place: `#/mail/drafts/${encodeURIComponent(d.id)}`, at: Date.parse(d.updated || d.created) || 0,
      actions: d.to ? [{ label: 'Approve and send', icon: 'send', call: { method: 'POST', path: `/api/m/mail/drafts/${encodeURIComponent(d.id)}/send` }, needsShow: true }] : [] }))
      .sort((a, b) => b.at - a.at).slice(0, 20),
  };
  ctx.expose(api);
  // The agent tools and page parts that read mail live in agent.js, when it is there.
  try {
    const agentFile = new URL('./agent.js', import.meta.url);
    if (fs.existsSync(fileURLToPath(agentFile))) { const mod = await import(agentFile.href); await mod.registerAgentTools?.(ctx, { ...api, fetchMail, searchServer, messageRaw, readAttachmentRaw, messages }); }
  } catch (e) { ctx.log('mail agent tools', e.message); }
  return { async deactivate() { offStop(); offStopSignIn(); ms.stopAll(); for (const ac of waiting.values()) ac.abort('module off'); waiting.clear(); for (const c of live) { try { c.close?.(); } catch {} } live.clear(); } };
}
