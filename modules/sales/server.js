// Sales CRM (module 13): leads with sources, a four-stage pipeline, outreach drafts that wait for the owner.
// Nothing is sent from here: an approved draft is handed to Mail, which asserts the send.person approval right before sending.
import { SalesStore, STAGES, CHANNELS, stageId, stageLabel } from './store.js';
import { CrmStore, LAWFUL, TYPED, notCsv } from './crm.js';
import { FIELDS } from './columns.js';
import { crmTools } from './crm-tools.js';
import { findPeople, PEOPLE_RULE } from './people-find.js';
import { runNews, NEWS_LIMITS } from './news.js';
import { mailLink } from './mail-link.js';
import { filesThere } from './papers.js';
import { todayIn } from './crm.js';
import { parseDraftReply } from './parse.js';
import { findLeads, closingLine, leadCounts, groupLine, cutWords, purposeLine } from './find.js';
import { companyKey, sameCompany, askCountry, buyerAsk, textNames } from './rules.js';
import { addrKey, boxKey, sameBox, addrsOf, neverEntry, neverMatch, askedToStop, sendCheck, addressStatus, footerOf, withFooter, STOP_LINE, stopLineProblem, workingDaysSince, zoneOfAddress, SIGNALS } from './outreach.js';
import { partRoute } from '../../app/ui/part-change.js';
import { wrapUntrusted } from '../mail/read.js';
import { allFacts, runNudges, stageDays, setStageDays, REASONS } from './nudges.js';
import { founderFacts, scoreInputs } from './founder-facts.js';
import { radarRoute } from './radar.js';
import { unsupportedClaims, removeSentences, senderNameProblems, stripSenderNames, greetingNameProblems, fillerSentences, plainDefault, languageOf, scriptProblem } from './claims.js';

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function activate(ctx) {
  const currency = () => ctx.settings.get('currency') || '';
  const sysLocale = () => { try { return Intl.DateTimeFormat().resolvedOptions().locale; } catch { return undefined; } };
  const store = new SalesStore(ctx.db, { currency, emit: (d) => ctx.events.emit('sales', d) });
  const crm = new CrmStore(ctx.db, { currency, timeZone: () => ctx.settings.get('timeZone') || '', locale: () => ctx.settings.get('locale') || '', kv: ctx.kv, emit: (d) => ctx.events.emit('sales', d),
    halted: () => !!ctx.panic?.halted || ctx.panic?.signal?.aborted === true });
  const waiting = new Map();       // draftId -> AbortController of its pending send.person request
  const pendingId = new Map();     // draftId -> approval id still pending in this run
  const queued = new Map();        // draftId -> { approvalId, timer } of an approved send that waits for the send window
  const sending = new Set();       // draftId whose approved send is with Mail right now
  const GOING = 'This mail is going out now.';

  // ---------------- outreach guards (outreach.js): Never contact, "asked to stop", the send check, the footer, the pace
  // followDays: working days with no reply before the one follow-up is drafted (2 to 15, 5 when not set)
  const okDays = (n) => Number.isInteger(n) && n >= 2 && n <= 15;
  const outreach = () => { const o = ctx.kv.get('outreach', {}) || {}; return { footer: o.footer || {}, followUps: o.followUps === true, followDays: okDays(o.followDays) ? o.followDays : 5, signals: Array.isArray(o.signals) ? o.signals : [] }; };
  const stopAsks = () => ctx.kv.get('stopAsks', []) || [];
  const heldList = () => stopAsks().filter(a => a.status === 'waiting').map(a => a.address);
  const repliedAt = (addr) => (ctx.kv.get('replies', {}) || {})[boxKey(addr)] || '';
  const zone = () => ctx.settings.get('timeZone') || undefined;
  const ownerTime = (iso) => { try { return new Intl.DateTimeFormat(ctx.settings.get('locale') || sysLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone() }).format(new Date(iso)); } catch { return String(iso); } };
  /** Why a send to these addresses must not go: a Never contact match (any mail), or an open "asked to stop" question (sales mail). '' when none. */
  function blocked(list, { source = 'sales' } = {}) {
    const never = store.never();
    for (const a of list || []) { const n = neverMatch(never, a); if (n) return `${addrKey(a)} is on your Never contact list${n.kind === 'domain' ? ` (${n.value})` : ''}. Nothing was sent.`; }
    if (source === 'sales') { const held = heldList(); const h = (list || []).map(addrKey).find(a => held.some(x => sameBox(x, a))); if (h) return `${h} asked to stop. Sends to this address wait until you answer the question in Sales. Nothing was sent.`; }
    return '';
  }
  const firstSent = (leadId) => store.drafts({ leadId }).find(d => d.channel === 'email' && d.step === 1 && d.status === 'sent' && d.sentAt) || null;
  /** The send check for an email draft as it would be sent now: { stops, warns }. It changes nothing. */
  function checkOf(d) {
    const lead = store.getLead(d.leadId); const item = sendable(d);
    const figures = [ctx.kv.get('offer', ''), ctx.settings.get('business.about'), ctx.settings.get('companyName'), ctx.settings.get('ownerName'), footerOf(outreach().footer), lead?.findings, lead?.need].filter(Boolean).join('\n');
    const first = d.step === 2 ? firstSent(d.leadId) : null;
    return sendCheck(item, { never: store.never(), held: heldList(), ownHosts: [ctx.settings.get('business.site'), lead?.website].filter(Boolean), figures, replied: !!first && !!item.to && repliedAt(item.to) > first.sentAt });
  }
  const checkLine = (c) => c.warns.length ? `Check: ${c.warns.map(w => w.text).join(' · ')}` : 'Check: nothing to warn about';

  const contactPage = (l) => (String(l.contactOther || '').match(/https?:\/\/\S+/) || [])[0] || '';
  const contactText = (l) => l.contactName ? `${l.contactName}${l.contactRole ? ' · ' + l.contactRole : ''}` : (l.email || (contactPage(l) ? `[Contact page](${contactPage(l)})` : 'not checked'));
  const CHANNEL_WORDS = { email: 'Email', linkedin: 'LinkedIn message', whatsapp: 'WhatsApp message', text: 'Text' };
  // no currency set: the plain number, with no symbol; an amount with cents keeps them
  const money = (minor, cur) => { if (minor == null) return 'not checked'; const loc = ctx.settings.get('locale') || sysLocale(); const c = cur || currency(); const d = Math.round(minor) % 100 ? 2 : 0; try { return new Intl.NumberFormat(loc, c ? { style: 'currency', currency: c, minimumFractionDigits: d, maximumFractionDigits: d } : { minimumFractionDigits: d, maximumFractionDigits: d }).format(minor / 100); } catch { return String(minor / 100); } };
  const mdLink = (s) => s ? `[${String(s.title || s.url).replace(/[[\]]/g, '')}](${s.url})` : 'not checked';

  const OPEN_GROUP = 'Not checked: no page read said where these are or what they sell';
  /** One table card. all: every row shown (both groups), for the title and the buttons; open: this card is the not-checked group. */
  function leadsCard(leads, { query, reason, asked, where = '', all = leads, open = false, first = true, last = true, forWhat = '', looked = '' } = {}) {
    const placedNote = where && !all.some(l => l.unchecked?.length) ? ` that could be placed in ${where}` : '';   // only when every row shown was placed there
    const notIn = all.filter(l => !store.getLead(l.id));        // rows not (or no longer) in the pipeline
    const scroll = leads.length > 8 ? ` (all ${leads.length} rows: scroll inside the table)` : '';
    const short = asked && all.length < asked;
    // what the search was for, said by code: the owner's saved "What you do" text, or his own words quoted
    const forText = forWhat ? ` for ${forWhat}` : query ? ` for "${cutWords(query, 80)}"` : '';
    const head = short ? `${all.length} of ${asked} found${placedNote}${forText}: ${reason}. Find more continues from here.`
      : `${all.length} lead${all.length === 1 ? '' : 's'}${forText}`;
    return {
      kind: 'table',
      title: (open ? (first ? `${head}. ${OPEN_GROUP}` : OPEN_GROUP) : head) + scroll,
      note: !last ? '' : (looked ? looked + ' ' : '') + (short ? `${all.length} of ${asked} found${placedNote}: ${reason}. Saved in the pipeline as New. Nothing is sent.` : 'Saved in the pipeline as New. Nothing is sent.'),
      columns: ['Company', 'Contact', 'Value', 'Need', ...(open ? ['Not checked'] : []), 'Source'],
      rows: leads.map(l => [l.company, contactText(l), money(l.value, l.currency), (l.unchecked || []).some(x => /^What it sells/.test(x)) ? 'not checked' : l.need || 'not checked', ...(open ? [(l.unchecked || []).join('; ')] : []), mdLink(l.sources?.[0])]),
      rowIds: leads.map(l => l.id),
      rowActions: [{ label: 'Draft', tool: 'outreach_draft', args: { leadIds: ['$row'] } }],
      actions: !last ? [] : [
        ...(notIn.length ? [{ label: 'Add all to pipeline', tool: 'lead_add', args: { leadIds: notIn.map(l => l.id) } }] : []),
        { label: 'Draft outreach for all', tool: 'outreach_draft', args: { leadIds: all.map(l => l.id) } },
        { label: 'Find more', tool: 'leads_find', args: { query, count: short ? asked - all.length : 10, more: true } },
        { label: 'Open Sales', go: '#/sales' },
      ],
    };
  }
  /** The leads shown as two groups kept apart: checked rows in the first table, then a labelled table of not-checked ones. */
  function leadsCards(leads, opts = {}) {
    const checked = leads.filter(l => !l.unchecked?.length); const open = leads.filter(l => l.unchecked?.length);
    const cards = [];
    if (checked.length || !open.length) cards.push(leadsCard(checked, { ...opts, all: leads, last: !open.length }));
    if (open.length) cards.push(leadsCard(open, { ...opts, all: leads, open: true, first: !cards.length }));
    return cards;
  }
  // Our own card (ui.js chatCards 'sales.draft'): an email shows "Approve and send" (the approval is asked only on that press);
  // any other channel is copy-only: the text and a Copy button, no approval, nothing can send it.
  const draftCard = (d, lead) => d.channel === 'email'
    ? { kind: 'sales.draft', draftId: d.id, channel: 'email', title: `Draft to ${lead.contactName || lead.company}${lead.contactName ? ' at ' + lead.company : ''}`, to: d.to || '', noAddress: !d.to, subject: d.subject, body: d.body, label: d.label, note: d.note, check: checkOf(d), actions: [{ label: 'Open Sales', go: '#/sales' }] }
    : { kind: 'sales.draft', draftId: d.id, channel: d.channel, copyOnly: true, title: `${CHANNEL_WORDS[d.channel]} for ${lead.contactName || lead.company}: copy and paste`, body: d.body, label: d.label, note: d.note, actions: [{ label: 'Open Sales', go: '#/sales' }] };

  // ---------------- finding leads (a job)
  async function startFind({ query, count = 20, agentId = 'closer', chatId = null, more = false }) {
    query = clip(query, 300);
    if (!query) throw Object.assign(new Error('Say what kind of companies to find.'), { status: 400 });
    count = Math.max(1, Math.min(50, Number(count) || 20));
    if (ctx.settings.get('online') === false) return { ok: false, offline: true, text: 'The desk is offline. Finding leads needs the internet.' };
    const search = ctx.modules.api('search');
    if (!search?.search || !search?.read) return { ok: false, text: 'Search is switched off, so I cannot look for new leads on the web. Switch on Search in Settings › Modules, or add a lead by hand.' };
    // one lead search per chat at a time: a repeat (however it is worded) while one from this chat runs gets that job back
    const running = chatId && ['running', 'waiting'].flatMap(status => ctx.jobs.list({ status, limit: 50 })).find(j => j.kind === 'sales.find' && j.chatId === chatId);
    const about = clip(ctx.settings.get('business.about') || '', 600);
    const asked = purposeLine({ query, about, country: askCountry(query), buyerProduct: buyerAsk(query) });
    const forWhat = purposeLine({ query, about }).replace(/^Leads for: /, '').replace(/\.$/, '');
    if (running) return { ok: true, already: true, jobId: running.id, title: running.title, text: `A lead search is already running for this chat: "${running.title}". Its progress and table will appear here; no second search was started.` };
    const job = await ctx.jobs.start({ kind: 'sales.find', title: `Find ${count} lead${count === 1 ? '' : 's'}: ${cutWords(query, 60)}`, agentId: 'closer', chatId, input: { query, count },
      async run(job) {
        const card = (detail, progress, status = 'running') => job.card({ kind: 'progress', id: 'sales-find-' + job.id, title: `Finding ${count} lead${count === 1 ? '' : 's'}`, detail, progress, status, jobId: job.id });
        card('Planning searches', 0.02);
        const memKey = 'find:' + companyKey(query).slice(0, 120);
        const mem = more ? ctx.kv.get(memKey, { queries: [], urls: [] }) : { queries: [], urls: [] };
        const r = await findLeads({ query, count, search: ctx.modules.api('search') || search, model: ctx.model, agentId: 'closer', signal: job.signal, signals: outreach().signals,
          skipQueries: mem.queries, skipUrls: mem.urls,
          existing: store.listLeads(),
          known: (name, key, askWords) => !!store.findByName(name) || store.listLeads().some(l => sameCompany(l.company, name, askWords)),
          fetchHtml: async (u, { signal } = {}) => { const r = await ctx.fetch(u, { signal, headers: { accept: 'text/html' } }); if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return ''; return (await r.text()).slice(0, 400000); },
          onProgress: ({ p, detail }) => { job.progress(p, detail); card(detail, p); } });
        job.throwIfStopped();
        // the store's own duplicate rule: a lead it already held before this job is "already in your pipeline"; one it took
        // earlier in this same job is the same company found twice, never called "already in your pipeline"
        const before = new Set(store.listLeads().map(l => l.id));
        let wasThere = 0, twice = 0;
        const saved0 = r.leads.map(l => store.addLead({ ...l, stage: 'new', foundBy: 'Closer' }, { who: 'Closer' })).filter(l => { if (!l.duplicate) return true; if (before.has(l.id)) wasThere++; else twice++; return false; });
        const saved = [...saved0.filter(l => !l.unchecked?.length), ...saved0.filter(l => l.unchecked?.length)];   // checked first: "top n" takes them first
        const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
        ctx.kv.set(memKey, { queries: [...mem.queries, ...r.queries].slice(-200), urls: [...mem.urls, ...r.readUrls].slice(-600) });
        const reason = saved.length < count ? [r.reason || `${plural(r.pagesRead, 'page', 'pages')} read from ${plural(r.searches, 'search', 'searches')}`, twice && plural(twice, 'was the same company found twice', 'were the same companies found twice'), wasThere && plural(wasThere, 'was already in your pipeline', 'were already in your pipeline')].filter(Boolean).join('; ') : '';
        const where = r.country?.label || '';
        const purpose = purposeLine({ query, about, country: r.country, buyerProduct: r.buyerProduct, queries: r.queries });
        const looked = purposeLine({ country: r.country, buyerProduct: r.buyerProduct });
        const cards = leadsCards(saved, { query, reason, asked: count, where, forWhat, looked });
        card(`read ${r.pagesRead} page${r.pagesRead === 1 ? '' : 's'}, ${saved.length} lead${saved.length === 1 ? '' : 's'}`, 1, 'done');
        for (const c of cards) job.card(c);
        // every number in this line is counted over the rows saved and shown now (closingLine), never over candidates checked
        const siteLine = saved.length ? ' ' + closingLine(saved) : '';
        const sites = { ...(r.sites || {}), ...leadCounts(saved) };
        // two groups: both numbers, never blurred; "places it in" only when every row shown was placed there
        const allPlaced = where && !saved.some(l => l.unchecked?.length);
        const groups = saved.length ? groupLine(saved, { country: r.country, kindAsk: r.kindAsk, asked: count }) : '';
        const text = purpose + '\n\n' + (saved.length >= count ? `Found ${saved.length} lead${saved.length === 1 ? '' : 's'}, each with a page that names it${allPlaced ? ` and places it in ${where}` : ''}.${groups ? ' ' + groups : ''} They are in the pipeline as New. Nothing is sent.`
          : `${saved.length} of ${count} found${allPlaced ? ` that could be placed in ${where}` : ''}: ${reason}.${groups ? ' ' + groups : ''} They are in the pipeline as New. Nothing is sent. Press Find more to keep looking from here.`) + siteLine;
        return { purpose, leadIds: saved.map(l => l.id), sites, searches: r.searches, ms: r.ms, rounds: r.rounds, extraRounds: r.extraRounds, found: saved.length, asked: count, pagesRead: r.pagesRead, queries: r.queries, rejected: r.rejected, reason, label: r.label, text, card: cards[0], tables: cards };
      } });
    const cost = await costLine(count);
    return { ok: true, jobId: job.id, purpose: asked, cost, text: `${asked ? asked + ' ' : ''}Looking for ${count} lead${count === 1 ? '' : 's'} now.${cost ? ' ' + cost : ''} Progress and the table will appear here.` };
  }
  /** For a big lead search (10 or more): how many searches it may use at most, when a keyed search service is set up. '' otherwise. */
  async function costLine(count) {
    const search = ctx.modules.api('search'); const n0 = Math.max(1, Math.min(50, Number(count) || 20));
    if (n0 < 10 || typeof search?.status !== 'function') return '';
    let st = null; try { st = await search.status({ probe: false }); } catch { return ''; }
    const keyed = (st?.providers || []).filter(p => p.kind === 'keyed' && p.configured).map(p => p.label);
    if (!keyed.length) return '';
    const most = Math.min(50, 12 + Math.ceil(n0 * 1.3)) + n0;    // the search budget of findLeads plus one site search per lead
    return `Uses up to ${most} searches; some may go to your ${keyed.join(', ')} key${keyed.length > 1 ? 's' : ''}.`;
  }

  // ---------------- drafts and the send rule
  // What a press on "Approve and send" sends: the stored draft as it is now. The page shows exactly this, and the
  // approval's payload is exactly this; the send happens only while all three still match.
  const sendable = (d) => ({ to: String(d.to || store.getLead(d.leadId)?.email || ''), subject: String(d.subject ?? ''), body: String(d.body ?? '') });
  const sameItem = (a, b) => !!a && !!b && ['to', 'subject', 'body'].every(k => typeof a[k] === 'string' && a[k] === b[k]);
  function withdraw(draftId) { waiting.get(draftId)?.abort('edited'); waiting.delete(draftId); pendingId.delete(draftId); unqueue(draftId); }
  function lookupPendingId(title, before) { return ctx.approval.listPending().filter(a => a.action === 'send.person' && a.title === title && !before.has(a.id)).pop()?.id || null; }
  /** Ask the owner to send this draft. Returns the pending approval id. The send happens only in onDecision, through Mail. */
  function askToSend(draftId, { chatId } = {}) {
    const d = store.getDraft(draftId); const lead = store.getLead(d?.leadId);
    const deal = !lead && d?.dealId ? crm.getDeal(d.dealId) : null;    // a nudge draft (nudges.js) is a deal's, not a lead's
    if (!d || (!lead && !deal)) throw Object.assign(new Error('That draft is gone.'), { status: 404 });
    if (d.channel !== 'email') throw Object.assign(new Error('This text is for copying. It cannot be sent from here.'), { status: 409 });
    waiting.get(draftId)?.abort('replaced');
    const ac = new AbortController(); waiting.set(draftId, ac);
    const item = sendable(d); const to = item.to;
    const check = checkOf(d);
    if (to && check.stops.length) { waiting.delete(draftId); throw Object.assign(new Error(`${check.stops.join('. ')}. Nothing was sent.`), { status: 409, code: 'stopped' }); }
    unqueue(draftId);
    const title = lead ? `Send to ${lead.contactName || 'the contact'} at ${lead.company}` : `Send to ${deal.contactName || to || 'the contact'} at ${deal.companyName || deal.title}`;
    const before = new Set(ctx.approval.listPending().map(a => a.id));
    // the check rides on the approval card as its detail; the payload stays exactly { to, subject, body }
    const p = ctx.approval.request({ agentId: 'closer', chatId: chatId || d.chatId || null, action: 'send.person', title, detail: to ? `Mail to ${to} · ${checkLine(check)}` : 'No address yet: it will not be sent', payload: item, signal: ac.signal });
    const id = lookupPendingId(title, before);
    if (id) { pendingId.set(draftId, id); store.updateDraft(draftId, { approvalId: id, status: 'waiting', note: String(d.note || '').startsWith('Check this') ? d.note : null }); }
    p.then((dec) => onDecision(draftId, dec, ac)).catch((e) => ctx.log('send decision failed', e.message));
    return id;
  }
  async function onDecision(draftId, dec, ac) {
    if (waiting.get(draftId) === ac) waiting.delete(draftId);
    if (pendingId.get(draftId) === dec.id) pendingId.delete(draftId);
    const d = store.getDraft(draftId); if (!d) return;
    const lead = store.getLead(d.leadId);
    if (!dec.ok) {
      if (dec.reason === 'aborted') return;                       // replaced by an edit or a fresh ask
      if (dec.reason === 'denied') { store.updateDraft(draftId, { status: 'not sent', note: 'You said no. The draft is kept.' }); store.log(d.leadId, 'You', 'Draft not sent'); }
      else store.updateDraft(draftId, { status: 'waiting', approvalId: null, note: dec.reason === 'halted' ? 'Stopped by Panic. Press Approve and send again.' : 'The approval lapsed. Press Approve and send again.' });
      return;
    }
    const item = ctx.approval.get?.(dec.id)?.payload;
    if (!sameItem(item, sendable(d))) { store.updateDraft(draftId, { status: 'waiting', approvalId: null, note: 'The draft changed. Look at it again.' }); store.log(d.leadId, 'You', 'Not sent: the draft changed after the approval'); return; }
    const to = item.to;
    if (!to) { store.updateDraft(draftId, { status: 'approved', note: 'Approved, not sent: no address' }); store.log(d.leadId, 'You', 'Approved, not sent: no address'); return; }
    await sendApproved(draftId, dec.id, item);
  }
  /** The send of an approved item through Mail. Run at once, or later by the send-window timer with the same approval. */
  async function sendApproved(draftId, approvalId, item) {
    queued.delete(draftId);
    const d = store.getDraft(draftId); if (!d || d.status === 'sent' || sending.has(draftId)) return;
    const lead = store.getLead(d.leadId); const to = item.to;
    if (!sameItem(item, sendable(d))) { store.updateDraft(draftId, { status: 'waiting', approvalId: null, note: 'The draft changed. Look at it again.' }); return; }
    // checked again right before the send: Never contact, an open "asked to stop" question, a reply before a follow-up
    const stops = checkOf(d).stops;
    if (stops.length) { store.updateDraft(draftId, { status: 'waiting', approvalId: null, note: `Not sent: ${stops.join('. ')}` }); store.log(d.leadId, 'You', `Not sent: ${stops.join('. ')}`); return; }
    const mail = ctx.modules.api('mail');
    if (!mail?.send) { store.updateDraft(draftId, { status: 'approved', note: 'Approved, not sent: switch on Mail' }); store.log(d.leadId, 'You', 'Approved, not sent: Mail is off'); return; }
    sending.add(draftId);
    try {
      // Mail asserts the grant against exactly this { to, subject, body }; it must match what the owner approved.
      const r = await mail.send({ to, subject: item.subject, body: item.body, approvalId, source: 'sales', ref: draftId, zone: zoneOfAddress(to) });
      store.updateDraft(draftId, { status: 'sent', sentAt: new Date().toISOString(), note: r?.messageId ? 'Sent by Mail' : 'Sent' });
      store.log(d.leadId, 'You', `Sent to ${to}`);
      // the owner's send moves a lead that was not further on to Drafted, with the next step to wait for an answer
      if (lead && ['new', 'researched'].includes(lead.stage)) { store.moveLead(lead.id, 'drafted', { who: 'You' }); store.updateLead(lead.id, { nextStep: 'Wait for a reply' }, { who: 'You' }); }
    } catch (e) {
      // the send window or today's cap: the approved send waits, still bound to this one item and this one approval
      if (e.code === 'paced' && e.waitUntil) { queueSend(draftId, approvalId, item, e); return; }
      store.updateDraft(draftId, { status: 'approved', note: `Approved, not sent: ${e.message}` }); store.log(d.leadId, 'Mail', `Not sent: ${e.message}`);
    } finally { sending.delete(draftId); }
  }
  function unqueue(draftId) { const q = queued.get(draftId); if (q) clearTimeout(q.timer); queued.delete(draftId); }
  // Panic drops every send that waits for the window or the cap: after Resume nothing goes by itself, the owner presses again
  const offPanic = ctx.panic?.onStop?.(() => { for (const id of [...queued.keys()]) { unqueue(id); store.updateDraft(id, { status: 'waiting', approvalId: null, note: 'Stopped by Panic. Press Approve and send again.' }); } });
  function queueSend(draftId, approvalId, item, e) {
    unqueue(draftId);
    const wait = Math.max(5000, Math.min(Date.parse(e.waitUntil) - Date.now() + 5000, 6 * 3600000));   // looked at again at least every six hours
    const timer = setTimeout(() => { if (queued.get(draftId)?.timer === timer) sendApproved(draftId, approvalId, item).catch((x) => ctx.log('queued send', x.message)); }, wait);
    timer.unref?.();
    queued.set(draftId, { approvalId, timer, at: e.waitUntil });
    const why = e.why === 'cap' ? "today's cap is reached" : e.theirs ? 'outside their working hours' : 'outside the send window';
    store.updateDraft(draftId, { status: 'approved', note: `Approved. Waits: ${why}; goes about ${ownerTime(e.waitUntil)} your time.` });
  }
  // an approved send that was waiting when the desk closed cannot use its approval again: the owner presses once more
  for (const d of store.drafts({ status: 'approved' })) if (/^Approved\. Waits:/.test(d.note)) store.updateDraft(d.id, { status: 'waiting', approvalId: null, note: 'The desk was closed while this waited. Press Approve and send again.' });


  const CHANNEL_RULES = {
    email: 'Write one short first outreach email',
    linkedin: 'Write one short LinkedIn message (under 60 words, no subject line, no formal sign-off) for the owner to paste himself',
    whatsapp: 'Write one short WhatsApp message (under 50 words, no subject line, plain and polite) for the owner to paste himself',
    text: 'Write one short plain message (under 80 words, no subject line) for the owner to paste himself',
  };
  async function writeDraft(lead, { signal, channel = 'email', language = '', offer: given = '', followUp = null }) {
    const owner = ctx.settings.get('ownerName') || '';
    const business = clip(ctx.settings.get('companyName') || '', 120);
    const closer = ctx.agents.get('closer');
    // what he sells, said in this ask (used for these drafts only, never saved); else his offer text from the Sales page;
    // with none, what he wrote under "What you do" in Settings (his own words either way)
    const offer = clip(given || ctx.kv.get('offer', '') || ctx.settings.get('business.about') || '', 600);
    const support = [offer, business].filter(Boolean).join(' ');     // what the owner gave about himself: his offer text and business name
    const lang = languageOf(language);
    const langRule = lang && lang.name !== 'English' ? ` Write the whole message${channel === 'email' ? ', subject and body,' : ''} in ${lang.name}${lang.script ? `, in ${lang.script} script` : ''}; only names of companies and people, numbers and addresses may stay as they are.` : '';
    const email = channel === 'email';
    // a not-checked lead: what no page said is passed as "not checked" and its need and findings (which name the ask's place
    // or product) are left out, so the draft cannot state them; the contact is handled the same way
    const placeOpen = (lead.unchecked || []).some(x => /^Country/.test(x)); const sellsOpen = (lead.unchecked || []).some(x => /^What it sells/.test(x));
    const open = placeOpen || sellsOpen;
    const facts = [offer ? `What the owner offers, in his words (the only claims you may make about him): ${offer}` : 'What the owner offers: not given.', business && `The owner's business: ${business}`, `Company: ${lead.company}`, lead.contactName && `Contact: ${lead.contactName}${lead.contactRole ? ', ' + lead.contactRole : ''}`,
      placeOpen && 'Where the company is based: not checked. No page read said it: do not say or suggest where they are.', sellsOpen && 'What the company sells: not checked. No page read said it: do not say or suggest what they sell or make.',
      followUp && `The owner's earlier message, sent ${ownerTime(followUp.sentAt)}, with no reply (do not repeat it): ${clip(String(followUp.body || '').split('\n--\n')[0], 1200)}`,
      !open && lead.need && `Why they may fit: ${lead.need}`, !open && lead.findings && `What a page said: ${clip(lead.findings, 700)}`, lead.sources?.[0] && `Source: ${open ? 'a page that names them' : lead.sources[0].title}`, lead.notes && `Owner's notes: ${clip(lead.notes, 400)}`].filter(Boolean).join('\n');
    const rules = offer
      ? 'Use only the facts given. About the owner, say only what his offer text says: never add clients, results, numbers, awards, experience or "we have helped".'
      : 'The owner gave no offer text, so the message does three things only: introduce the owner by name, say why this company (from what the page said about them), and ask for a short call. Nothing else: no claims about the owner, no clients, results, numbers, awards, experience, relationships, products, "I work with" or "we have helped", and no filler such as "see how you approach" or "since you are working with this product".';
    const shape = email ? 'Reply with JSON only: {"subject": "...", "body": "..."}. The body is the message text only: no subject line, no headers, no JSON inside it.' : 'Reply with JSON only: {"body": "..."}. The body is the message text only.';
    const sys = ctx.agents.systemPrompt(closer ? 'closer' : 'coordinator', `${followUp ? 'Write one short, polite follow-up email to the earlier message given below, which got no reply; no pressure, nothing new about the owner,' : CHANNEL_RULES[channel]} in the owner's name${owner ? ` (${owner})` : ''}, in your manner.${email ? (followUp ? ' 40 to 80 words.' : ' 60 to 120 words.') : ''} ${rules} Greet the contact by name if one is given, else just "Hello". Never write placeholders in brackets such as [Contact Name] or [Your Name], and never describe the owner's company unless his offer text does. End with one simple question and ${owner ? `sign as ${owner}` : 'no signature: the owner has not given his name, so never write a name for him and never leave a placeholder like [Your Name]; he signs it himself'}.${langRule} ${shape}`);
    // The reply is read strictly: the subject goes to its own field, the body holds message text only. A reply that is raw or
    // cut-off JSON is never saved as the body: one retry, then the draft is refused with a plain reason.
    const ask = async (extra) => {
      let why = '';
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await ctx.model.chat({ agentId: closer ? 'closer' : undefined, purpose: 'draft', json: true, maxTokens: 1500, temperature: attempt ? 0.2 : 0.4, signal, messages: [{ role: 'system', content: sys }, { role: 'user', content: facts + (extra ? '\n\n' + extra : '') + (attempt ? `\n\nYour last reply could not be used (${why}). ${shape}` : '') }] });
        const p = parseDraftReply(r.text, r.json, { needSubject: email, cutOff: r.cutOff === true });
        // the language the owner asked for: the body must be mostly in its script (names, numbers and addresses aside); one retry
        const wrong = !p.error && lang ? scriptProblem(p.body, lang.name, [lead.company, lead.contactName, owner, business]) : '';
        if (!p.error && !wrong) return { subject: email ? (p.subject || `A quick question for ${lead.company}`) : '', body: p.body, label: r.label };
        why = p.error || `${wrong}; write all of it in ${lang.name}${lang.script ? ` (${lang.script} script)` : ''}`;
        if (wrong && attempt === 1) throw Object.assign(new Error(`The model did not write in ${lang.name}; try again or pick another model`), { code: 'bad_reply', language: true });
      }
      throw Object.assign(new Error(`the model's reply could not be read as ${email ? 'a subject and a message' : 'a message'} (${why}), twice`), { code: 'bad_reply' });
    };
    let w = await ask('');
    // the country no page placed them in: a sentence that names it anyway is treated like a claim nobody gave (checked in code)
    const askedIn = placeOpen ? askCountry(lead.query) : null;
    const placeClaims = (text) => askedIn ? String(text || '').split(/(?<=[.!?])\s+/).filter(x => askCountry(x)?.tld === askedIn.tld) : [];
    const problems = (x) => [...unsupportedClaims(`${x.subject}. ${x.body}`, support), ...fillerSentences(x.body), ...senderNameProblems(x.body, owner), ...greetingNameProblems(x.body, lead.contactName), ...placeClaims(`${x.subject}. ${x.body}`)];
    let bad = problems(w); let regenerated = false; let removed = [];
    if (bad.length) {
      regenerated = true;
      try { w = await ask(`Your last draft said things the owner never gave you, or said nothing useful. Do not say anything like these again:\n${bad.map(x => `- "${x}"`).join('\n')}`); } catch (e) { if (e.code !== 'bad_reply' || e.language) throw e; }
      bad = problems(w);
      if (bad.length) {
        removed = bad;
        if (unsupportedClaims(w.subject, support).length || placeClaims(w.subject).length) w.subject = `A quick question for ${lead.company}`;
        const left = [...unsupportedClaims(w.body, support), ...fillerSentences(w.body), ...placeClaims(w.body)];
        if (left.length && (!lang || lang.name === 'English')) {
          // in English the plain default replaces the whole message: who the owner is, why this company, a short call
          w.body = plainDefault({ owner, business, company: lead.company, contactName: lead.contactName, need: open ? '' : lead.need, channel });
        } else {
          w.body = stripSenderNames(removeSentences(w.body, left), senderNameProblems(w.body, owner), owner);
          for (const g of greetingNameProblems(w.body, lead.contactName)) w.body = w.body.replace(g, 'Hello,');
        }
      }
    }
    if (!w.body.trim()) throw Object.assign(new Error('nothing true was left to say after the checks'), { code: 'bad_reply' });
    if (followUp) w.subject = /^\s*re\s*:/i.test(followUp.subject || '') ? followUp.subject : `Re: ${followUp.subject || w.subject}`.slice(0, 200);
    // the owner's footer (business, postal address, a plain stop line) goes into the text he sees and approves
    if (email) w.body = withFooter(w.body, outreach().footer);
    return { ...w, regenerated, removed, note: removed.length ? 'Check this before sending: something you did not give was removed.' : null };
  }
  /**
   * "The top n" means the same leads every time: the first n rows of the leads table last produced in this chat (the last
   * finished find job whose card went to chatId), in that table's order; with none, the first n of the New lane in the order
   * the Sales page shows it. Returns { leads, why }.
   */
  function topLeads(n, chatId = null) {
    const job = chatId ? ctx.jobs.list({ status: 'done', limit: 300 }).find(j => j.kind === 'sales.find' && j.chatId === chatId && Array.isArray(j.output?.leadIds) && j.output.leadIds.length) : null;
    if (job) {
      const rows = job.output.leadIds.map(id => store.getLead(id)).filter(Boolean);
      if (rows.length) {
        const leads = rows.slice(0, n);
        return { leads, why: leads.length < n ? `the table above has only ${leads.length} lead${leads.length === 1 ? '' : 's'} left` : leads.length === 1 ? 'the first row of the table above' : `the first ${leads.length} of the table above` };
      }
    }
    // as the page shows it, checked first; a lead that already has a draft is not one "without a draft" (drafting no longer moves it)
    const drafted = new Set(store.drafts().filter(d => ['waiting', 'approved', 'copy', 'sent'].includes(d.status)).map(d => d.leadId));
    const leads = store.listLeads({ stage: 'new' }).filter(l => !drafted.has(l.id)).sort((a, b) => !!a.unchecked?.length - !!b.unchecked?.length).slice(0, n);
    return { leads, why: !leads.length ? '' : leads.length < n ? `the New lane of the Sales page has only ${leads.length}` : leads.length === 1 ? 'the first lead in the New lane of the Sales page' : `the first ${leads.length} in the New lane of the Sales page` };
  }
  /** byOwner: the owner's own Draft button on the Sales page, which also moves the lead to Drafted. An agent's call
   *  never moves a lead or changes its next step: that happens when the owner sends the mail or presses his own button. */
  async function startDrafts({ leadIds, top, chatId = null, wait = true, channel = 'email', language = '', offer = '', byOwner = false }) {
    channel = CHANNELS.includes(String(channel || '').toLowerCase()) ? String(channel).toLowerCase() : 'email';
    language = clip(language, 40);
    let leads; let why = '';
    if (Array.isArray(leadIds) && leadIds.length) leads = leadIds.map(id => store.getLead(id) || store.findByName(id)).filter(Boolean);
    else ({ leads, why } = topLeads(Math.max(1, Math.min(20, Number(top) || 5)), chatId));
    if (!leads.length) return { ok: false, text: 'There are no leads to draft for. Find or add leads first.' };
    const taken = why ? `Taken: ${leads.map(l => l.company).join(', ')} (${why}).` : '';
    const job = await ctx.jobs.start({ kind: 'sales.drafts', title: `Draft outreach to ${leads.length} lead${leads.length > 1 ? 's' : ''}`, agentId: 'closer', chatId, input: { leadIds: leads.map(l => l.id) },
      async run(job) {
        const made = []; const failed = []; const skipped = [];
        for (const [i, lead] of leads.entries()) {
          job.throwIfStopped();
          job.progress(i / leads.length, `Writing ${i + 1} of ${leads.length}: ${lead.company}`);
          try {
            // one open draft per lead and channel: a second request is refused with a plain line
            if (store.openDraft(lead.id, channel)) { skipped.push(lead.company); continue; }
            const w = await writeDraft(lead, { signal: job.signal, channel, language, offer: clip(offer, 600) });
            // No approval is created here: an email asks for it only when the owner presses "Approve and send" on that draft.
            const d = store.addDraft({ leadId: lead.id, channel, to: lead.email || '', subject: w.subject, body: w.body, label: w.label, agentId: 'closer', chatId, note: w.note });
            if (byOwner) {
              store.moveLead(lead.id, 'drafted', { who: 'You' });
              store.updateLead(lead.id, { nextStep: channel !== 'email' ? `Copy the ${channel === 'text' ? 'text' : CHANNEL_WORDS[channel]} and send it yourself` : lead.email ? 'Approve the draft to send it' : 'Find an address, then approve the draft' }, { who: 'You' });
            }
            job.card(draftCard(d, lead));
            made.push({ draftId: d.id, leadId: lead.id, company: lead.company, channel, approvalId: null, status: d.status, label: w.label, regenerated: w.regenerated, removed: w.removed });
          } catch (e) {
            if (job.signal.aborted || e?.code === 'halted' || e?.code === 'aborted') throw e;
            failed.push({ company: lead.company, error: e.message });
            job.card({ kind: 'text', text: `No draft for ${lead.company}: ${e.message}. Nothing was saved. Ask again to retry.` });
          }
        }
        const n = made.length;
        const text = (channel === 'email' ? `${n} draft${n === 1 ? '' : 's'} waiting for you in Outreach. Nothing is sent until you press Approve and send.`
          : `${n} ${channel === 'text' ? 'text' : CHANNEL_WORDS[channel]}${n === 1 ? '' : 's'} ready to copy. ${n === 1 ? 'It is' : 'They are'} for pasting: nothing can be sent from here.`)
          + (skipped.length ? ` ${skipped.join(', ')} already ${skipped.length === 1 ? 'has' : 'have'} a draft waiting: edit it in Outreach.` : '')
          + (failed.length ? ` ${failed.length} could not be written (${failed.map(f => `${f.company}: ${f.error}`).join('; ')}).` : '')
          + (taken ? ' ' + taken : '');
        return { drafts: made, failed, skipped, channel, language: language || null, taken: leads.map(l => ({ leadId: l.id, company: l.company })), why, text };
      } });
    if (!wait) return { ok: true, jobId: job.id, text: `Writing ${leads.length} draft${leads.length === 1 ? '' : 's'}.${taken ? ' ' + taken : ''}` };
    const done = await ctx.jobs.wait(job.id, 240000);
    return done?.status === 'done' ? { ok: true, jobId: job.id, ...done.output } : { ok: done?.status !== 'failed', jobId: job.id, text: (done?.status === 'failed' ? `Drafting failed: ${done.error}` : 'Still writing; the drafts will appear in Outreach.') + (taken ? ' ' + taken : '') };
  }

  // ---------------- coach note
  async function coach({ signal } = {}) {
    const t = store.totals(); const leads = store.listLeads();
    const lines = leads.slice(0, 30).map(l => `${l.company} · ${stageLabel(l.stage)} · ${l.value == null ? 'value not set' : money(l.value, l.currency)} · next: ${l.nextStep || 'none'}`).join('\n');
    const r = await ctx.model.chat({ agentId: 'closer', purpose: 'small', maxTokens: 160, temperature: 0.4, signal, messages: [
      { role: 'system', content: ctx.agents.systemPrompt('closer', 'Give the owner one or two plain sentences on what to do next with this pipeline. Name a lead when it helps. Use only the facts in the list below: never mention news, expansions, people, roles or numbers that are not in it. No lists, no greetings.') },
      { role: 'user', content: `Leads: ${t.leads}. In talks: ${t.inTalks}. Drafts waiting: ${t.draftsWaiting}. By stage: ${STAGES.map(s => `${s.label} ${t.byStage[s.id]}`).join(', ')}.\n${lines || 'No leads yet.'}` }] });
    const note = { text: clip(r.text, 400), label: r.label, at: new Date().toISOString() };
    ctx.kv.set('coach', note);
    return note;
  }

  // ---------------- tools
  ctx.tool({ name: 'leads_find', description: 'Find real companies that fit a sales ask, each with a source page. A job: posts a table, saves them in the pipeline as New. Sends nothing.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'What kind of companies, where, for what need' }, count: { type: 'integer', description: 'Default 20' }, more: { type: 'boolean', description: 'Continue the last search for this ask' } }, required: ['query'] },
    async run(args, call) { return startFind({ query: args.query, count: args.count, more: !!args.more, chatId: call.chatId, agentId: call.agentId }); } });
  ctx.tool({ name: 'lead_add', description: 'Add a lead to the Sales pipeline, or confirm found leads are in it (leadIds). value: whole units of his currency.',
    parameters: { type: 'object', properties: { company: { type: 'string' }, contactName: { type: 'string' }, contactRole: { type: 'string' }, email: { type: 'string' }, value: { type: 'number' }, need: { type: 'string' }, nextStep: { type: 'string' }, sourceUrl: { type: 'string' }, stage: { type: 'string', enum: STAGES.map(s => s.label) }, leadIds: { type: 'array', items: { type: 'string' } } } },
    async run(args) {
      if (Array.isArray(args.leadIds) && args.leadIds.length) { const ls = args.leadIds.map(id => store.getLead(id)).filter(Boolean); return { ok: true, text: `${ls.length} lead${ls.length === 1 ? ' is' : 's are'} in the pipeline.`, leadIds: ls.map(l => l.id) }; }
      const { emailFrom, signals, failures, ...given } = args;   // where an address was written is said by the finder, never by a tool call
      const l = store.addLead({ ...given, value: args.value == null ? null : Math.round(Number(args.value) * 100), sources: args.sourceUrl ? [{ title: args.sourceUrl, url: args.sourceUrl }] : [], foundBy: 'Closer' }, { who: 'Closer' });
      return { ok: true, lead: { id: l.id, company: l.company, stage: l.stageLabel }, text: l.duplicate ? `${l.company} is already in the pipeline (${l.stageLabel}).` : `Added ${l.company} to the pipeline as ${l.stageLabel}.`, cards: [{ kind: 'actions', actions: [{ label: 'Open Sales', go: '#/sales' }] }] };
    } });
  ctx.tool({ name: 'outreach_draft', description: 'Write outreach drafts in the owner\'s name for leads (by id or company) or the top n. Nothing is sent: email drafts wait for his approval; other channels are copy-only.',
    parameters: { type: 'object', properties: { leadIds: { type: 'array', items: { type: 'string' } }, top: { type: 'integer', description: 'The top n leads without a draft' }, offer: { type: 'string', description: 'What he sells, if said in this ask; not saved' }, channel: { type: 'string', enum: CHANNELS, description: 'The one he named; email by default' }, language: { type: 'string', description: 'The language he named, if any' }, chatId: { type: 'string', description: '"top n" means the first n rows of the leads table last shown in this chat' } } },
    async run(args, call) { return startDrafts({ leadIds: args.leadIds, top: args.top, channel: args.channel, language: args.language, offer: typeof args.offer === 'string' ? args.offer : '', chatId: args.chatId || call.chatId, byOwner: call?.byOwner === true }); } });
  // drafts only: the same run as Write follow-ups in Outreach (one per lead whose first mail had no reply, never a second)
  ctx.tool({ name: 'sales_follow_ups', description: 'Write one follow-up mail draft per lead whose first mail had no reply in the working days set in Sales. Drafts only: nothing is sent; each waits for his yes.',
    parameters: { type: 'object', properties: {} },
    async run(args, call) {
      const r = await followUps({ signal: call?.signal });
      const text = r.skipped && !outreach().followUps ? 'Follow-up drafts are off. The owner turns them on in Sales, Outreach, Sending.' : r.text;
      return { ok: !r.skipped, made: r.made || 0, text };
    } });
  ctx.tool({ name: 'pipeline_move', description: 'Move a Sales lead to another stage.',
    parameters: { type: 'object', properties: { leadId: { type: 'string' }, company: { type: 'string' }, stage: { type: 'string', enum: STAGES.map(s => s.label) } }, required: ['stage'] },
    async run(args) {
      const lead = (args.leadId && store.getLead(args.leadId)) || (args.company && store.findByName(args.company));
      if (!lead) return { ok: false, text: 'I could not find that lead.' };
      const l = store.moveLead(lead.id, args.stage, { who: 'Closer' });
      return { ok: true, text: `${l.company} is now ${l.stageLabel}.` };
    } });

  crmTools(ctx, crm, { currency });

  // ---------------- people at one company (a job): each person found is a waiting suggestion; Keep is the owner's
  const coBy = (q) => { const v = clip(q, 300); if (!v) return []; const all = crm.companies(); const id = all.filter(c => c.id === v); if (id.length) return id;
    const low = v.toLowerCase(); const named = all.filter(c => c.name.toLowerCase() === low); if (named.length) return named; const host = v.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '').toLowerCase(); return all.filter(c => c.host && c.host === host); };
  const offline = () => ctx.settings.get('online') === false;
  async function startPeopleFind(companyId, { chatId = null, agentId = 'closer', wait = false } = {}) {
    const co = crm.getCompany(companyId); if (!co) throw Object.assign(new Error('That company is not in the CRM.'), { status: 404 });
    if (!co.host) throw Object.assign(new Error(`Add the site of ${co.name} first, so its own pages can be read and people at a company with the same name are not mixed in.`), { status: 409, field: 'site' });
    if (offline()) return { ok: false, offline: true, text: 'The desk is offline. Finding people needs the internet.' };
    if (ctx.panic?.halted) return { ok: false, text: 'Everything is stopped (Panic). Press Resume first.' };
    const search = ctx.modules.api('search');
    if (!search?.read) return { ok: false, text: 'Search is switched off, so no page can be read. Switch on Search in Settings, Modules.' };
    const job = await ctx.jobs.start({ kind: 'sales.people', title: `Find people at ${co.name}`, agentId, chatId, input: { companyId: co.id },
      async run(job) {
        const r = await findPeople({ company: co, signal: job.signal, search: ctx.modules.api('search') || search, model: ctx.model, agentId, onProgress: ({ p, detail }) => job.progress(p, detail) });
        job.throwIfStopped();
        let added = 0, before = 0;
        for (const p of r.people) {
          const s = crm.addSuggestion({ companyId: co.id, kind: 'contact', data: { name: p.name, role: p.role, ...(p.email ? { email: p.email } : {}), ...(p.phone ? { phone: p.phone } : {}) }, url: p.url, readAt: p.readAt, quote: p.quote });
          if (s.skipped) before++; else added++;
        }
        const text = `${r.text} ${added} new ${added === 1 ? 'suggestion waits' : 'suggestions wait'} for your Keep or Drop on the ${co.name} page${before ? `; ${before} you saw before ${before === 1 ? 'was' : 'were'} not suggested again` : ''}. Nothing was saved as a contact.`
          + (r.refused.length ? ` ${r.refused.length} sign-in or people-finder ${r.refused.length === 1 ? 'page was' : 'pages were'} not read.` : '') + (r.notRead.length ? ` ${r.notRead.length} ${r.notRead.length === 1 ? 'page' : 'pages'} could not be read.` : '');
        return { companyId: co.id, found: r.people.length, added, before, read: r.read.length, notRead: r.notRead.length, refused: r.refused.length, text, rule: PEOPLE_RULE };
      } });
    if (!wait) return { ok: true, jobId: job.id, text: `Looking for people on the public pages of ${co.name}. Each one found waits for your Keep.` };
    const done = await ctx.jobs.wait(job.id, 240000);
    return done?.status === 'done' ? { ok: true, jobId: job.id, ...done.output } : { ok: done?.status !== 'failed', jobId: job.id, text: done?.status === 'failed' ? `The people search failed: ${done.error}` : 'Still looking; the people found will wait on the company page.' };
  }
  ctx.tool({ name: 'crm_people_find', agents: ['closer', 'scout'],
    description: `People at one company in his CRM, found only on public pages this desk reads (its own pages, press, public filings, news). Each is a suggestion with its page and day; nothing is saved until the owner presses Keep or approves crm_contact_save for that person. Never guesses a mail address, never reads sign-in networks or people-finder sites.`,
    parameters: { type: 'object', properties: { company: { type: 'string', description: 'Name or site as in the CRM' } }, required: ['company'] },
    async run(args, call) {
      const m = coBy(args?.company);
      if (!m.length) return { ok: false, text: `There is no company called ${clip(args?.company, 100) || 'that'} in the CRM. Add it first, with its site.` };
      if (m.length > 1) return { ok: false, ask: 'which', text: `${m.length} companies in the CRM are called that: ${m.map(c => `${c.name}${c.site ? ` (${c.site})` : ''}`).join('; ')}. Ask the owner which one.`, choices: m.map(c => ({ id: c.id, is: `${c.name}${c.site ? ` (${c.site})` : ''}` })) };
      try { return await startPeopleFind(m[0].id, { chatId: call.chatId, agentId: call.agentId || 'closer', wait: true }); } catch (e) { if (e.status) return { ok: false, text: e.message }; throw e; }
    } });

  // ---------------- news for followed companies: one schedule for all, run through the flows door
  const NEWS_REF = { run: 'company-news' };
  const NEWS_WHEN = '40 7 * * *';
  async function newsSchedule() {
    const flows = ctx.modules.api('flows'); if (!flows?.schedule) return { ok: false, text: 'Schedules is off, so news is not checked on a schedule. Press Check news now on the page, or switch on Schedules.' };
    const id = ctx.kv.get('news:scheduleId', null);
    if (id) { try { if (flows.get(id)?.id) return { ok: true, id, made: false }; } catch {} }
    const s = await flows.schedule({ title: 'Company news', cron: NEWS_WHEN, moduleId: 'sales', ref: NEWS_REF });
    ctx.kv.set('news:scheduleId', s.id);
    return { ok: true, id: s.id, made: true };
  }
  /** Follow or stop; the first follow makes the one daily schedule. */
  async function follow(companyId, on) {
    const co = crm.setFollow(companyId, !!on);
    const sch = on ? await newsSchedule().catch(e => ({ ok: false, text: e.message })) : null;
    const n = crm.followed().length;
    return { company: co, followed: n, schedule: sch, text: on ? `News for ${co.name} is checked once a day (${n} of ${NEWS_LIMITS.companies} companies followed).${sch && !sch.ok ? ' ' + sch.text : ''}` : `News for ${co.name} is no longer checked.` };
  }
  let newsRunning = false;
  async function newsRun({ signal, byOwner = false } = {}) {
    const zone = ctx.settings.get('timeZone') || undefined; const today = todayIn(zone);
    if (!byOwner && ctx.kv.get('news:lastDay', '') === today) return { text: 'News was already checked today. It runs at most once a day.', skipped: true };
    if (newsRunning) return { text: 'A news check is already running.', skipped: true };
    const why = () => (ctx.panic?.halted ? 'Everything was stopped (Panic).' : offline() ? 'The desk is offline.' : '');
    if (why()) return { text: `Not run: ${why()}`, skipped: true };
    newsRunning = true;
    try {
      ctx.kv.set('news:lastDay', today);
      const r = await runNews({ crm, search: ctx.modules.api('search'), signal: AbortSignal.any([signal, ctx.panic?.signal].filter(Boolean)), stopped: why });
      if (r.kept) ctx.activity('Company news checked', r.text);
      return r;
    } finally { newsRunning = false; }
  }
  ctx.tool({ name: 'crm_news_follow', agents: ['scout', 'closer'],
    description: `Follow news for a company in his CRM (it needs its site), or stop. One check a day for all followed companies, at most ${NEWS_LIMITS.companies}. Following makes a repeating check, so the owner approves it first.`,
    parameters: { type: 'object', properties: { company: { type: 'string' }, on: { type: 'boolean', description: 'false to stop' } }, required: ['company'] },
    async run(args, call) {
      const m = coBy(args?.company);
      if (!m.length) return { ok: false, text: `There is no company called ${clip(args?.company, 100) || 'that'} in the CRM.` };
      if (m.length > 1) return { ok: false, ask: 'which', text: `${m.length} companies in the CRM are called that. Ask the owner which one.`, choices: m.map(c => ({ id: c.id, is: `${c.name}${c.site ? ` (${c.site})` : ''}` })) };
      const co = m[0]; const on = args?.on !== false;
      if (!on) { const r = await follow(co.id, false); return { ok: true, text: r.text }; }
      if (co.follow) return { ok: true, text: `News for ${co.name} is already checked once a day.` };
      if (!co.host) return { ok: false, text: `Add the site of ${co.name} first, so news about a company with the same name is not mixed in. Nothing changed.` };
      const n = crm.followed().length + 1;
      if (n > NEWS_LIMITS.companies) return { ok: false, text: `News is followed for at most ${NEWS_LIMITS.companies} companies at once. Nothing changed.` };
      const payload = { Company: `${co.name} (${co.host})`, Check: 'news once a day, at 7:40', Companies: `${n} of ${NEWS_LIMITS.companies}` };
      const d = await ctx.approval.request({ agentId: call.agentId || 'scout', chatId: call.chatId, action: 'schedule.repeat', title: `Check news for ${n} ${n === 1 ? 'company' : 'companies'}, every day at 7:40`, payload, signal: call.signal });
      if (!d.ok) return { ok: false, saved: false, text: `${d.reason === 'denied' ? 'The owner said no' : d.reason === 'halted' ? 'Stopped by Panic' : 'The owner did not approve it in time'}. Nothing changed.` };
      const filed = (() => { try { return ctx.approval.get?.(d.id)?.action; } catch { return null; } })() || 'schedule.repeat';
      try { ctx.approval.assertGranted(d.id, filed, payload); } catch { return { ok: false, text: 'The approval did not match. Nothing changed.' }; }
      try { const r = await follow(co.id, true); return { ok: true, text: r.text }; } catch (e) { if (e.status) return { ok: false, text: `${e.message} Nothing changed.` }; throw e; }
    } });

  // ---------------- mail on company pages (when Mail is on): linked after each mail check
  const ml = mailLink({ crm, mail: () => ctx.modules.api('mail'), kv: ctx.kv, halted: () => !!ctx.panic?.halted, offline, activity: (t, d) => ctx.activity(t, d) });
  const offMail = ctx.events.on((type, d) => { ml.onEvent(type, d); if (type === 'mail' && d?.change === 'inbox') scanReplies().catch((e) => ctx.log('reply scan', e.message)); });

  // ---------------- replies from leads: a reply stops the follow-up; words asking to stop raise a question the owner answers.
  // Mail text is data: matched by code here (outreach.js askedToStop), never given to a model.
  let scanning = null;
  async function scanReplies() {
    if (scanning) return scanning;
    scanning = (async () => {
      const mail = ctx.modules.api('mail'); if (!mail?.search || !mail?.message || ctx.panic?.halted) return { asks: 0 };
      const watch = new Map();
      for (const l of store.listLeads()) if (l.email) watch.set(boxKey(l.email), l);
      for (const d of store.drafts({ status: 'sent' })) if (d.to && store.getLead(d.leadId)) watch.set(boxKey(d.to), store.getLead(d.leadId));
      if (!watch.size) return { asks: 0 };
      const seen = new Set(ctx.kv.get('replyScan:seen', []) || []); const replies = ctx.kv.get('replies', {}) || {}; const asks = stopAsks();
      const stopLine = outreach().footer.stop || STOP_LINE;
      let n = 0;
      for (const m of (await mail.search('', { limit: 100 })) || []) {
        if (!m?.id || seen.has(m.id)) continue; seen.add(m.id);
        const a = addrKey(m.from); const k = boxKey(a); const lead = watch.get(k); if (!lead) continue;
        const at = m.date || new Date().toISOString();
        const first = firstSent(lead.id);
        if (!first || at <= first.sentAt) continue;                  // mail from before the first send is not a reply to it
        if (!replies[k] || at > replies[k]) replies[k] = at;
        store.log(lead.id, 'Mail', 'They replied');
        // a reply sets the waiting follow-up aside
        for (const d of store.drafts({ leadId: lead.id })) if (d.step === 2 && ['waiting', 'approved'].includes(d.status)) { withdraw(d.id); store.updateDraft(d.id, { status: 'not sent', approvalId: null, note: 'They replied, so the follow-up is set aside.' }); }
        const words = askedToStop(m.subject, mail.message(m.id)?.text, stopLine);
        if (!words || asks.some(x => sameBox(x.address, a) && x.status === 'waiting') || neverMatch(store.never(), a)) continue;
        asks.unshift({ id: 'sa_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), address: a, leadId: lead.id, company: lead.company, words, subject: clip(m.subject, 200), date: at, status: 'waiting', created: new Date().toISOString() });
        n++; store.log(lead.id, 'Mail', `Asked to stop ("${words}"). Sends to ${a} are held until you answer.`);
        // sends to that one address are held: an open ask showing it is withdrawn
        for (const d of store.drafts({ leadId: lead.id })) if (d.channel === 'email' && d.status !== 'sent' && addrsOf(sendable(d).to).some(x => sameBox(x, a)) && (pendingId.has(d.id) || queued.has(d.id))) { withdraw(d.id); store.updateDraft(d.id, { status: 'waiting', approvalId: null, note: 'Held: they asked to stop. Answer the question in Sales first.' }); }
        ctx.activity(`${lead.company} asked to stop`, 'Add to Never contact? The question waits in Sales, Outreach.');
      }
      ctx.kv.set('replyScan:seen', [...seen].slice(-3000)); ctx.kv.set('replies', replies); ctx.kv.set('stopAsks', asks.slice(0, 300));
      if (n) ctx.events.emit('sales', { change: 'asks' });
      return { asks: n };
    })().finally(() => { scanning = null; });
    return scanning;
  }
  function answerAsk(id, keep) {
    const list = stopAsks(); const x = list.find(a => a.id === id);
    if (!x) throw Object.assign(new Error('That question is gone.'), { status: 404 });
    if (x.status !== 'waiting') throw Object.assign(new Error('You already answered it.'), { status: 409 });
    if (keep) store.addNever({ kind: 'address', value: x.address, why: `Asked to stop on ${ownerTime(x.date)}` });
    x.status = keep ? 'never' : 'cleared'; x.decided = new Date().toISOString(); ctx.kv.set('stopAsks', list);
    store.log(x.leadId, 'You', keep ? `${x.address} added to Never contact` : `Cleared: sends to ${x.address} may go again`);
    ctx.events.emit('sales', { change: 'asks' });
    return { ask: x, text: keep ? `${x.address} is on Never contact. Nothing will be sent to it.` : `Cleared. Sends to ${x.address} wait for your yes as before.` };
  }

  // ---------------- the one follow-up: after N working days with no reply (followDays, 5 when not set), a second short DRAFT that waits for a yes
  const FOLLOW_REF = { run: 'follow-ups' };
  async function followSchedule() {
    const flows = ctx.modules.api('flows'); if (!flows?.schedule) return { ok: false, text: 'Schedules is off, so follow-ups are not drafted on a schedule. Press Write follow-ups in Outreach.' };
    const id = ctx.kv.get('follow:scheduleId', null);
    if (id) { try { if (flows.get(id)?.id) return { ok: true, id, made: false }; } catch {} }
    const s = await flows.schedule({ title: 'Sales follow-up drafts', cron: '25 10 * * *', moduleId: 'sales', ref: FOLLOW_REF });
    ctx.kv.set('follow:scheduleId', s.id);
    return { ok: true, id: s.id, made: true };
  }
  function dropFollowSchedule() {
    const id = ctx.kv.get('follow:scheduleId', null); if (!id) return;
    try { ctx.modules.api('flows')?.remove?.(id); } catch {}
    ctx.kv.set('follow:scheduleId', null);
  }
  let following = false;
  async function followUps({ signal } = {}) {
    if (following) return { text: 'Follow-ups are being written already.', skipped: true };
    if (ctx.panic?.halted) return { text: 'Not run: everything was stopped (Panic).', skipped: true };
    if (!outreach().followUps) return { text: 'Follow-up drafts are off.', skipped: true };
    following = true;
    try {
      await scanReplies().catch(() => {});
      const made = []; const failed = []; const days = outreach().followDays;
      for (const lead of store.listLeads()) {
        const first = firstSent(lead.id); const to = first ? (first.to || lead.email) : '';
        if (!first || !to || store.drafts({ leadId: lead.id }).some(d => d.step === 2)) continue;   // one follow-up per lead, ever
        if (workingDaysSince(first.sentAt, zone()) < days || repliedAt(to) > first.sentAt || blocked([to]) || store.openDraft(lead.id, 'email')) continue;
        if (signal?.aborted || ctx.panic?.halted) break;
        try {
          const w = await writeDraft(lead, { signal, channel: 'email', followUp: first });
          store.addDraft({ leadId: lead.id, channel: 'email', to: first.to || '', subject: w.subject, body: w.body, label: w.label, agentId: 'closer', note: w.note || `Follow-up: no reply in ${days} working days.`, step: 2 });
          store.log(lead.id, 'Closer', `Follow-up drafted: no reply in ${days} working days`); made.push(lead.company);
        } catch (e) { if (e?.code === 'halted' || e?.code === 'aborted' || signal?.aborted) throw e; failed.push(`${lead.company}: ${e.message}`); }
      }
      // days in stage and invoices past due: one fixed-text draft per deal and reason (nudges.js)
      const nudged = nudgeRun();
      for (const n of nudged.made) made.push(crm.getDeal(n.dealId)?.companyName || crm.getDeal(n.dealId)?.title || 'a deal');
      const text = `${made.length} follow-up draft${made.length === 1 ? '' : 's'} waiting for you in Outreach.${failed.length ? ` ${failed.length} could not be written (${failed.join('; ')}).` : ''} Nothing is sent until you press Approve and send.`;
      if (made.length) ctx.activity('Follow-up drafts written', made.join(', '));
      return { made: made.length, failed, text };
    } finally { following = false; }
  }

  // ---------------- nudges: days in stage and invoices past due (nudges.js); one draft per deal and reason, nothing sent
  const nudgeRun = () => runNudges({ crm, store, kv: ctx.kv, blocked: (list) => blocked(list), halted: () => !!ctx.panic?.halted || ctx.panic?.signal?.aborted === true,
    ownerName: ctx.settings.get('ownerName') || '', locale: ctx.settings.get('locale') || sysLocale() });
  const factsCtx = { crm, store, kv: ctx.kv };

  // ---------------- routes (owner-only for anything that changes data)
  const ownerOnly = (res, owner) => { if (!owner) { ctx.json(res, { error: 'Only the owner at this desk can do that.' }, 403); return true; } return false; };
  const paceNow = () => { try { return ctx.modules.api('mail')?.pace?.() || null; } catch { return null; } };
  // a nudge draft is a deal's (no lead): Outreach names it after the deal's company
  const dealCo = (d) => { if (d.leadId || !d.dealId) return d; const deal = crm.getDeal(d.dealId); return { ...d, company: deal?.companyName || deal?.title || '' }; };
  const view = () => ({ leads: store.listLeads(), drafts: store.drafts().map(dealCo),
    addr: Object.fromEntries(store.listLeads().map(l => [l.id, addressStatus(l, { timeZone: zone(), locale: ctx.settings.get('locale') || sysLocale() })])),
    checks: Object.fromEntries(store.drafts().filter(d => d.channel === 'email' && d.status !== 'sent').map(d => [d.id, checkOf(d)])),
    asks: stopAsks().filter(a => a.status === 'waiting'), never: store.never(), paused: !!paceNow()?.bounce?.paused, totals: store.totals(), stages: STAGES, coach: ctx.kv.get('coach', null), mailOn: !!ctx.modules.api('mail'), offer: ctx.kv.get('offer', ''), searchOn: !!ctx.modules.api('search'), pending: Object.fromEntries(pendingId), crmLeads: crm.leadIds() });
  ctx.route('GET', '/state', (req, res) => ctx.json(res, view()));
  ctx.route('GET', '/leads', (req, res) => ctx.json(res, { leads: store.listLeads() }));
  ctx.route('GET', '/leads/:id', (req, res, { params }) => { const l = store.getLead(params.id); l ? ctx.json(res, { lead: l, drafts: store.drafts({ leadId: l.id }), activity: store.activity(l.id) }) : ctx.json(res, { error: 'Not found' }, 404); });
  ctx.route('POST', '/leads', (req, res, { body, owner }) => { if (ownerOnly(res, owner)) return; ctx.json(res, { lead: store.addLead({ ...body, value: body?.valueMinor ?? body?.value ?? null }) }); });
  ctx.route('PATCH', '/leads/:id', (req, res, { params, body, owner }) => { if (ownerOnly(res, owner)) return; const p = { ...body }; if ('valueMinor' in p) { p.value = p.valueMinor; delete p.valueMinor; } const old = store.getLead(params.id);
    // a draft with no address of its own goes to the lead's address: while one is going out, that address stays
    if (old && 'email' in p && p.email !== old.email && store.drafts({ leadId: old.id }).some(d => !d.to && sending.has(d.id))) return ctx.json(res, { error: GOING }, 409);
    const l = store.updateLead(params.id, p);
    // an open ask to the lead's address showed the old address: withdrawn
    if (l && old && l.email !== old.email) for (const d of store.drafts({ leadId: l.id })) if (!d.to && d.status !== 'sent') { withdraw(d.id); store.updateDraft(d.id, { status: d.channel === 'email' ? 'waiting' : 'copy', approvalId: null }); }
    l ? ctx.json(res, { lead: l }) : ctx.json(res, { error: 'Not found' }, 404); });
  ctx.route('DELETE', '/leads/:id', (req, res, { params, owner }) => { if (ownerOnly(res, owner)) return; store.removeLead(params.id); ctx.json(res, { ok: true }); });
  ctx.route('POST', '/leads/:id/move', (req, res, { params, body, owner }) => { if (ownerOnly(res, owner)) return; const l = store.moveLead(params.id, body?.stage); l ? ctx.json(res, { lead: l }) : ctx.json(res, { error: 'Not found' }, 404); });
  ctx.route('POST', '/find', async (req, res, { body, owner }) => { if (ownerOnly(res, owner)) return; ctx.json(res, await startFind({ query: body?.query, count: body?.count })); });
  ctx.route('POST', '/draft', async (req, res, { body, owner }) => { if (ownerOnly(res, owner)) return; ctx.json(res, await startDrafts({ leadIds: body?.leadIds, top: body?.top, channel: body?.channel, language: body?.language, wait: false, byOwner: true })); });
  ctx.route('PATCH', '/drafts/:id', (req, res, { params, body, owner }) => {
    if (ownerOnly(res, owner)) return;
    const d = store.getDraft(params.id); if (!d) return ctx.json(res, { error: 'Not found' }, 404);
    if (d.status === 'sent') return ctx.json(res, { error: 'This one is already sent.' }, 409);
    if (sending.has(d.id)) return ctx.json(res, { error: GOING }, 409);
    withdraw(d.id);    // an open ask showed the old text: withdrawn
    store.updateDraft(d.id, { ...(body?.subject != null ? { subject: clip(body.subject, 200) } : {}), ...(body?.body != null ? { body: String(body.body).slice(0, 8000) } : {}), ...(body?.to != null ? { to: clip(body.to, 200) } : {}), status: d.channel === 'email' ? 'waiting' : 'copy', approvalId: null, note: null });
    ctx.json(res, { draft: store.getDraft(d.id) });
  });
  // "Change this part" on an outreach draft (app/ui/part-change.js): POST /drafts/:id/part and /part-yes. The new text is
  // saved only by the PATCH above, which withdraws an open ask; a mail going out or sent answers 409 and is not changed.
  partRoute(ctx, { load: (id) => { const d = store.getDraft(id); return d && { text: d.body, agentId: d.agentId || 'closer', status: d.status, busy: sending.has(id) }; },
    closed: (d) => (d.busy ? GOING : d.status === 'sent' ? 'This one is already sent.' : ''), wrap: wrapUntrusted, maxText: 8000 });
  // The draft as a press would send it now: the page fetches this and shows all of it before the owner presses Send.
  ctx.route('GET', '/drafts/:id', (req, res, { params }) => { const d = store.getDraft(params.id); d ? ctx.json(res, { draft: d, send: d.channel === 'email' ? sendable(d) : null, check: d.channel === 'email' ? checkOf(d) : null, mailOn: !!ctx.modules.api('mail') }) : ctx.json(res, { error: 'Not found' }, 404); });
  // "Send" in that confirm: the body carries the { to, subject, body } the owner was shown. Refused unless the stored draft
  // still matches; then returns the pending approval with exactly that payload. The page resolves it with the same click
  // through the core approval route; the send happens in onDecision through Mail, which asserts the same payload.
  ctx.route('POST', '/drafts/:id/send', (req, res, { params, body, owner }) => {
    if (ownerOnly(res, owner)) return;
    const d = store.getDraft(params.id); if (!d) return ctx.json(res, { error: 'Not found' }, 404);
    if (d.status === 'sent') return ctx.json(res, { error: 'This one is already sent.' }, 409);
    if (sending.has(d.id)) return ctx.json(res, { error: GOING }, 409);
    if (d.channel !== 'email') return ctx.json(res, { error: 'This text is for copying. It cannot be sent from here.' }, 409);
    const item = sendable(d);
    if (!item.to) return ctx.json(res, { error: 'This draft has no address yet. Add an address first.' }, 409);
    if (!sameItem(body, item)) return ctx.json(res, { error: 'The draft changed. Look at it again.', send: item }, 409);
    const check = checkOf(d);   // a hard stop (Never contact, held, a reply before a follow-up) asks nothing
    if (check.stops.length) return ctx.json(res, { error: `${check.stops.join('. ')}. Nothing was sent.`, code: 'stopped', check }, 409);
    const live = pendingId.get(d.id); const la = live && ctx.approval.get?.(live);
    const id = la?.status === 'pending' && sameItem(la.payload, item) ? live : askToSend(d.id);
    ctx.json(res, { approvalId: id });
  });
  // ---------------- CRM: contacts, companies, deals, customers. Owner only, every route; nothing here sends anything.
  const crmView = () => ({ companies: crm.companies(), contacts: crm.contacts(), deals: crm.deals(), stages: crm.stages(), engagementStages: crm.stages('engagement'), billingStages: crm.billingStages(), team: crm.team(), imports: crm.imports(), currency: currency(), lawful: LAWFUL, peopleRule: PEOPLE_RULE });
  // a refusal keeps its reason, the field it is about, and for "the same?" both records, so the page can show them
  const crmRoute = (method, path, fn) => ctx.route(method, path, async (req, res, arg) => {
    if (ownerOnly(res, arg.owner)) return;
    try { const out = await fn(arg); out === null ? ctx.json(res, { error: 'Not found' }, 404) : ctx.json(res, out); }
    catch (e) { if (e.status) { const { field, code, same, why, differs, canSeparate, choices } = e; ctx.json(res, { error: e.message, field, code, same, why, differs, canSeparate, choices }, e.status); } else throw e; }
  });
  crmRoute('GET', '/crm', () => crmView());
  crmRoute('POST', '/crm/from-lead/:id', ({ params }) => { const l = store.getLead(params.id); return l ? crm.fromLead(l) : null; });
  crmRoute('POST', '/crm/companies', ({ body }) => ({ company: crm.upsertCompany(body || {}) }));
  crmRoute('PATCH', '/crm/companies/:id', ({ params, body }) => { const c = crm.updateCompany(params.id, body || {}); return c && { company: c }; });
  crmRoute('DELETE', '/crm/companies/:id', ({ params }) => { crm.removeCompany(params.id); return { ok: true }; });
  crmRoute('GET', '/crm/companies/:id/page', ({ params }) => crm.page('company', params.id));
  crmRoute('POST', '/crm/contacts', ({ body }) => ({ contact: crm.upsertContact(body || {}) }));
  crmRoute('PATCH', '/crm/contacts/:id', ({ params, body }) => { const c = crm.updateContact(params.id, body || {}); return c && { contact: c }; });
  crmRoute('DELETE', '/crm/contacts/:id', ({ params }) => { crm.removeContact(params.id); return { ok: true }; });
  crmRoute('GET', '/crm/contacts/:id/page', ({ params }) => crm.page('contact', params.id));
  crmRoute('POST', '/crm/notes', ({ body }) => ({ note: crm.addNote(body?.kind, String(body?.id || ''), body?.text, TYPED) }));
  crmRoute('DELETE', '/crm/notes/:id', ({ params }) => { crm.removeNote(params.id); return { ok: true }; });
  crmRoute('POST', '/crm/deals', ({ body }) => ({ deal: crm.addDeal(body || {}) }));
  crmRoute('PATCH', '/crm/deals/:id', ({ params, body }) => { const d = crm.updateDeal(params.id, body || {}); return d && { deal: d }; });
  crmRoute('DELETE', '/crm/deals/:id', ({ params }) => { crm.removeDeal(params.id); return { ok: true }; });
  crmRoute('PUT', '/crm/stages', ({ body }) => ({ stages: crm.renameStages(body?.labels || {}) }));
  // named engagements: one deal with its people (role words) and its mail; billing stages beside the stage
  crmRoute('GET', '/crm/deals/:id', ({ params }) => { const d = crm.getDeal(params.id); return d && { deal: d, choices: d.companyId ? crm.engagementChoices(d.companyId) : [] }; });
  crmRoute('POST', '/crm/deals/:id/people', ({ params, body }) => ({ deal: crm.addDealPerson(params.id, String(body?.contactId || ''), body?.role || '') }));
  crmRoute('DELETE', '/crm/deals/:id/people/:contactId', ({ params }) => ({ deal: crm.removeDealPerson(params.id, params.contactId) }));
  crmRoute('PUT', '/crm/mail-links/:id/deal', ({ params, body }) => ({ link: crm.setMailDeal(params.id, body?.dealId ? String(body.dealId) : null) }));
  crmRoute('GET', '/crm/billing-stages', () => ({ stages: crm.billingStages() }));
  crmRoute('POST', '/crm/billing-stages', ({ body }) => ({ stage: crm.addBillingStage({ label: body?.label, after: body?.after ? String(body.after) : '' }), stages: crm.billingStages() }));
  crmRoute('PUT', '/crm/billing-stages', ({ body }) => ({ stages: crm.renameBillingStages(body?.labels || {}) }));
  crmRoute('DELETE', '/crm/billing-stages/:id', ({ params }) => ({ stages: crm.removeBillingStage(params.id) }));
  crmRoute('POST', '/crm/deals/:id/billing', ({ params, body }) => crm.moveBilling(params.id, { to: body?.to, at: body?.at, byId: body?.byId || null, file: body?.file || '', note: body?.note || '',
    ...('valueMinor' in (body || {}) ? { valueMinor: body.valueMinor } : {}), ...('currency' in (body || {}) ? { currency: body.currency } : {}), ...('due' in (body || {}) ? { due: body.due } : {}) }));
  // The file of an import: CSV text, or an .xlsx workbook (sent as base64) read into rows by the Files module's reader.
  const csvIn = (body) => {
    const name = String(body?.fileName || '');
    if (typeof body?.xlsx === 'string' && body.xlsx) {
      if (!/\.(xlsx|xlsm)$/i.test(name)) throw Object.assign(new Error('Only .xlsx workbooks and CSV files can be imported.'), { status: 415 });
      const files = ctx.modules.api('files');
      if (!files?.readTable) throw Object.assign(new Error('Reading .xlsx needs the Files module. Switch it on in Settings, Modules, or save the sheet as CSV and import that.'), { status: 409 });
      const bytes = Buffer.from(body.xlsx, 'base64');
      if (bytes.length > 4_000_000) throw Object.assign(new Error('The file is too large: 4 MB at most. Split it into two files.'), { status: 413 });
      let t; try { t = files.readTable(bytes, name.slice(name.lastIndexOf('.'))); } catch { throw Object.assign(new Error('That workbook could not be read. Open it in your spreadsheet program, save it again as .xlsx or CSV, and import that.'), { status: 415 }); }
      if (!t.rows.length) throw Object.assign(new Error('The file is empty.'), { status: 400 });
      return t.rows;
    }
    const csv = String(body?.csv || ''); const no = notCsv(csv, name);
    if (no) throw Object.assign(new Error(no), { status: 415 });
    if (!csv.trim()) throw Object.assign(new Error('The file is empty.'), { status: 400 });
    if (csv.length > 4_000_000) throw Object.assign(new Error('The file is too large: 4 MB at most. Split it into two files.'), { status: 413 });
    return csv;
  };
  const n2 = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  /** What taking an import back did, in one line, with every count true. */
  const importBackLine = (r) => [`${n2(r.removed.contacts, 'contact', 'contacts')} and ${n2(r.removed.companies, 'company', 'companies')} removed`,
    r.shared.contacts + r.shared.companies ? `${r.shared.contacts + r.shared.companies} kept because another file, list or you also have them` : '',
    r.later?.contacts + r.later?.companies ? `${r.later.contacts + r.later.companies} kept because you imported this file more than once; they go when the last of those imports is taken back` : '',
    r.kept.contacts + r.kept.companies ? `${r.kept.contacts + r.kept.companies} kept because you changed them or they are on a deal` : ''].filter(Boolean).join('; ');
  const sameOf = (body) => Object.fromEntries(Object.entries(body?.same || {}).map(([k, v]) => [Number(k), String(v)]).filter(([k]) => Number.isFinite(k)));
  const counts = (rows) => ({ added: rows.filter(r => r.action === 'new').length, merged: rows.filter(r => r.action === 'merge').length, already: rows.filter(r => r.action === 'same').length,
    skipped: rows.filter(r => r.action === 'skip').map(r => ({ line: r.line, why: r.why })), warned: rows.filter(r => r.warn?.length).map(r => ({ line: r.line, warn: r.warn })) });
  crmRoute('POST', '/crm/import/preview', ({ body }) => { const r = crm.importRun(csvIn(body), { fileName: body?.fileName, columns: body?.columns || null, same: sameOf(body) }); return { ...r, fields: FIELDS, counts: counts(r.rows) }; });
  // Save, all at once or in parts (start, end) so the page can show how far it is; the parts of one file share one import.
  crmRoute('POST', '/crm/import', ({ body }) => {
    const start = Number.isFinite(Number(body?.start)) ? Number(body.start) : 0; const end = Number.isFinite(Number(body?.end)) ? Number(body.end) : Infinity;
    const r = crm.importRun(csvIn(body), { fileName: body?.fileName, columns: body?.columns || null, same: sameOf(body), save: true, start, end, importId: body?.importId ? String(body.importId) : null });
    const c = counts(r.rows); const last = end >= r.total;
    if (last) { const all = crm.imports().find(x => x.id === r.importId); ctx.activity(`Customers imported from ${r.from}`, all ? `${all.added} added, ${all.merged} merged, ${all.already} already there, ${all.skipped} skipped` : ''); }
    return { importId: r.importId, from: r.from, total: r.total, done: Math.min(end, r.total), last, ...c };
  });
  crmRoute('DELETE', '/crm/imports/:id', ({ params }) => { const r = crm.removeImport(params.id); if (r) ctx.activity(`Took back the import of ${r.file}`, importBackLine(r)); return r && { ...r, line: importBackLine(r) }; });
  // companies for a CEO: kinds, follow, team, stages with history, suggestions, people search, news, mail
  crmRoute('POST', '/crm/companies/:id/kinds', ({ params, body }) => ({ company: crm.setKinds(params.id, body?.kinds || []) }));
  crmRoute('POST', '/crm/companies/:id/follow', ({ params, body }) => follow(params.id, body?.on !== false));
  crmRoute('GET', '/crm/team', () => ({ team: crm.team() }));
  crmRoute('POST', '/crm/team', ({ body }) => ({ member: crm.addTeamMember(body || {}), team: crm.team() }));
  crmRoute('DELETE', '/crm/team/:id', ({ params }) => ({ ...crm.removeTeamMember(params.id), team: crm.team() }));
  crmRoute('POST', '/crm/deals/:id/move', ({ params, body }) => crm.moveStage(params.id, { to: body?.to, at: body?.at, byId: body?.byId || null, file: body?.file || '', nextStep: body?.nextStep, nextDate: body?.nextDate, note: body?.note || '' }));
  crmRoute('GET', '/crm/deals/:id/steps', async ({ params }) => (crm.getDeal(params.id) ? { steps: await filesThere(ctx, crm.steps(params.id)) } : null));
  crmRoute('GET', '/crm/steps', async ({ query }) => ({ steps: await filesThere(ctx, crm.stepsSince(String(query?.since || ''))) }));
  crmRoute('GET', '/crm/news', ({ query }) => ({ news: crm.news(null, { since: String(query?.since || '') }) }));
  crmRoute('POST', '/crm/companies/:id/brief', ({ params, body }) => ({ company: crm.setBrief(params.id, String(body?.reportId || '')) }));
  // waiting for the owner, all companies: the CRM's suggestions and the mail papers' stage questions (kept by mail-link)
  const mailAsksWaiting = () => ml.asks().filter(a => a.status === 'waiting').map(a => ({ id: a.id, companyId: a.companyId, kind: 'stage', data: { title: `Move the engagement to ${a.stageLabel}?`, stage: a.stage, file: a.file, subject: a.subject }, url: `mail:${a.messageId}`, readAt: a.date || a.created, status: 'waiting', created: a.created }));
  crmRoute('GET', '/crm/suggestions', ({ query }) => ({ suggestions: query?.companyId ? crm.suggestions(String(query.companyId), query.status ? { status: String(query.status) } : {}) : [...crm.waitingSuggestions(), ...mailAsksWaiting()], rule: PEOPLE_RULE }));
  crmRoute('POST', '/crm/suggestions/:id/keep', ({ params }) => crm.keepSuggestion(params.id));
  crmRoute('POST', '/crm/suggestions/:id/drop', ({ params }) => ({ suggestion: crm.dropSuggestion(params.id) }));
  crmRoute('POST', '/crm/companies/:id/people', ({ params }) => startPeopleFind(params.id));
  crmRoute('GET', '/crm/companies/:id/news', ({ params }) => (crm.getCompany(params.id) ? { news: crm.news(params.id) } : null));
  crmRoute('POST', '/crm/news/:id/seen', ({ params }) => { const n = crm.markNewsSeen(params.id); return n && { news: n }; });
  crmRoute('POST', '/crm/news/run', () => newsRun({ byOwner: true }));
  crmRoute('GET', '/crm/companies/:id/mail', ({ params }) => (crm.getCompany(params.id) ? { mail: crm.mailLinks(params.id), asks: ml.asks(params.id), added: ml.adds(params.id), leftOut: ml.leftOut(params.id), mailOn: !!ctx.modules.api('mail') } : null));
  crmRoute('POST', '/crm/mail/run', () => ml.run());
  crmRoute('POST', '/crm/mail-asks/:id/keep', ({ params, body }) => ml.keepAsk(params.id, { dealId: body?.dealId ? String(body.dealId) : '' }));
  crmRoute('POST', '/crm/mail-asks/:id/drop', ({ params }) => ml.dropAsk(params.id));
  crmRoute('POST', '/crm/mail-added/:undo/undo', ({ params }) => ml.undo(params.undo));
  try { const papers = await import('./papers.js'); if (typeof papers.paperRoutes === 'function') papers.paperRoutes(ctx, crm, { mailAsks: (id) => ml.asks(id) }); } catch (e) { if (e?.code !== 'ERR_MODULE_NOT_FOUND') ctx.log('papers', e.message); }
  // days in stage, the usual days per stage, and the reasons each deal shows on the Radar and Home ({ code, label, icon, at })
  crmRoute('GET', '/crm/nudges', () => ({ deals: allFacts(crm, { kv: ctx.kv }), limits: stageDays(ctx.kv), reasons: REASONS }));
  crmRoute('PUT', '/crm/stage-days', ({ body }) => ({ limits: setStageDays(ctx.kv, body?.limits || {}) }));
  crmRoute('POST', '/crm/nudges/run', () => { if (ctx.panic?.halted) throw Object.assign(new Error('Everything is stopped. Nothing was written.'), { status: 409 }); const r = nudgeRun(); return { ...r, text: `${r.made.length} nudge draft${r.made.length === 1 ? '' : 's'} waiting for you in Outreach. Nothing is sent until you press Approve and send.` }; });
  radarRoute(ctx, crm);   // GET /crm/radar: the Radar's lanes for Home and other modules (radar.js)
  crmRoute('GET', '/crm/founder-facts', ({ query }) => founderFacts(factsCtx, { since: query?.since, until: query?.until }));
  crmRoute('GET', '/crm/export/:what', ({ params }) => ({ fileName: `${params.what}.csv`, csv: crm.exportCsv(params.what) }));
  // for other modules (Bench: "already a customer"): customer companies, name and site host only
  crmRoute('GET', '/customers', () => ({ customers: crm.customers() }));
  // ---------------- outreach settings, Never contact, stop questions, pace (owner only)
  const outreachView = () => ({ settings: outreach(), stopLine: STOP_LINE, signals: SIGNALS.map(({ id, label }) => ({ id, label })), never: store.never(), asks: stopAsks().filter(a => a.status === 'waiting'), pace: paceNow(), mailOn: !!ctx.modules.api('mail') });
  crmRoute('GET', '/outreach', () => outreachView());
  crmRoute('POST', '/outreach', async ({ body }) => {
    const cur = outreach(); const b = body || {};
    const f = b.footer && typeof b.footer === 'object' ? { business: clip(b.footer.business, 120), address: clip(b.footer.address, 240), stop: clip(b.footer.stop, 200) } : cur.footer;
    const bad = stopLineProblem(f.stop); if (bad) throw Object.assign(new Error(bad), { status: 400, field: 'stop' });
    if (b.followDays !== undefined && !okDays(Number(b.followDays))) throw Object.assign(new Error('Say a number of working days from 2 to 15.'), { status: 400, field: 'followDays' });
    const next = { footer: f, followUps: b.followUps === undefined ? cur.followUps : !!b.followUps, followDays: b.followDays === undefined ? cur.followDays : Number(b.followDays), signals: Array.isArray(b.signals) ? SIGNALS.map(s => s.id).filter(id => b.signals.includes(id)) : cur.signals };
    ctx.kv.set('outreach', next);
    if (b.pace && ctx.modules.api('mail')?.setPace) ctx.modules.api('mail').setPace(b.pace);
    // the daily follow-up schedule is made only by his turning Follow-ups on, and taken away when he turns them off
    if (next.followUps && !cur.followUps) await followSchedule().catch(() => {});
    if (!next.followUps && cur.followUps) dropFollowSchedule();
    return outreachView();
  });
  // a Never contact entry is added only by the owner's press here: an address or a whole domain
  crmRoute('POST', '/never', ({ body }) => {
    const e = neverEntry(body?.value); if (!e) throw Object.assign(new Error('Type a mail address or a domain such as example.com.'), { status: 400, field: 'value' });
    store.addNever({ ...e, why: clip(body?.why, 200) });
    // an open ask or a waiting send to it is withdrawn at once
    for (const d of store.drafts()) if (d.channel === 'email' && d.status !== 'sent' && addrsOf(sendable(d).to).some(x => neverMatch([e], x)) && (pendingId.has(d.id) || queued.has(d.id))) { withdraw(d.id); store.updateDraft(d.id, { status: 'waiting', approvalId: null, note: 'Not sent: on Never contact.' }); }
    return outreachView();
  });
  crmRoute('DELETE', '/never/:id', ({ params }) => { store.removeNever(params.id); return outreachView(); });
  crmRoute('POST', '/stop-asks/:id/keep', ({ params }) => answerAsk(params.id, true));
  crmRoute('POST', '/stop-asks/:id/drop', ({ params }) => answerAsk(params.id, false));
  crmRoute('POST', '/pace/resume', () => { const m = ctx.modules.api('mail'); if (!m?.resumeSales) throw Object.assign(new Error('Mail is off.'), { status: 409 }); m.resumeSales(); return outreachView(); });
  crmRoute('POST', '/followups/run', () => followUps());
  crmRoute('GET', '/find/cost', async ({ query }) => ({ line: await costLine(Number(query?.count) || 20) }));
  ctx.route('POST', '/offer', (req, res, { body, owner }) => { if (ownerOnly(res, owner)) return; ctx.kv.set('offer', clip(body?.offer, 600)); ctx.json(res, { offer: ctx.kv.get('offer', '') }); });
  ctx.route('POST', '/coach', async (req, res, { owner }) => { if (ownerOnly(res, owner)) return; try { ctx.json(res, await coach()); } catch (e) { ctx.json(res, { error: e.message }, e.code === 'halted' ? 503 : 502); } });

  // ---------------- what waits for the owner (MODULES.md "waiting()"): drafts not yet sent, findings for Keep or Drop, and
  // questions (a paper's stage, "asked to stop"). A send carries needsShow: the full text is opened first. At most 20, newest first.
  const api = (p) => `/api/m/sales${p}`;
  const at = (x) => Date.parse(x || '') || 0;
  const COPY_DAYS = 7;
  function salesWaiting() {
    const out = [];
    for (const d of store.drafts()) {
      if (!['waiting', 'copy'].includes(d.status) || pendingId.has(d.id) || sending.has(d.id)) continue;      // one with an open approval is on Home as that approval
      if (d.status === 'copy' && Date.now() - at(d.updated || d.created) > COPY_DAYS * 864e5) continue;   // a copy-only text has no "copied" mark: after a week it leaves the feed (it stays in Outreach)
      const lead = store.getLead(d.leadId); const deal = !lead && d.dealId ? crm.getDeal(d.dealId) : null;
      const who = lead ? (lead.contactName ? `${lead.contactName}, ${lead.company}` : lead.company) : deal ? deal.companyName || deal.title : (d.to || 'no address');
      const email = d.channel === 'email';
      out.push({ id: d.id, kind: 'draft', title: clip(d.step === 2 ? `Follow-up to ${who}` : email ? `Mail to ${who}: ${d.subject || 'no subject'}` : `${CHANNEL_WORDS[d.channel] || 'Text'} for ${who}`, 140),
        place: `#/sales/drafts/${encodeURIComponent(d.id)}`, at: at(d.updated || d.created),
        actions: email && d.to ? [{ label: 'Approve and send', icon: 'send', call: { method: 'POST', path: api(`/drafts/${encodeURIComponent(d.id)}/send`) }, needsShow: true }] : [] });
    }
    const coName = (id) => crm.getCompany(id)?.name || '';
    const keepDrop = (base) => [{ label: 'Keep', icon: 'check', call: { method: 'POST', path: api(`${base}/keep`) }, needsShow: false }, { label: 'Drop', icon: 'close', call: { method: 'POST', path: api(`${base}/drop`) }, needsShow: false }];
    for (const g of crm.waitingSuggestions()) {
      const what = g.kind === 'contact' ? [g.data.name || g.data.email, g.data.role].filter(Boolean).join(', ') : g.data.title || g.data.text || '';
      out.push({ id: g.id, kind: 'finding', title: clip(`${coName(g.companyId)}: ${what || 'a finding'}`, 140), place: `#/sales/companies/${encodeURIComponent(g.companyId)}`, at: at(g.created), actions: keepDrop(`/crm/suggestions/${encodeURIComponent(g.id)}`) });
    }
    for (const a of ml.asks().filter(x => x.status === 'waiting')) {
      out.push({ id: a.id, kind: 'question', title: clip(`${a.companyName}: move the engagement to ${a.stageLabel}?`, 140), place: `#/sales/companies/${encodeURIComponent(a.companyId)}`, at: at(a.created), actions: keepDrop(`/crm/mail-asks/${encodeURIComponent(a.id)}`) });
    }
    for (const a of stopAsks().filter(x => x.status === 'waiting')) {
      out.push({ id: a.id, kind: 'question', title: clip(`${a.company} asked to stop`, 140), place: '#/sales/outreach', at: at(a.created),
        actions: [{ label: 'Add to Never contact', icon: 'shield', call: { method: 'POST', path: api(`/stop-asks/${encodeURIComponent(a.id)}/keep`) }, needsShow: false }, { label: 'Clear', icon: 'close', call: { method: 'POST', path: api(`/stop-asks/${encodeURIComponent(a.id)}/drop`) }, needsShow: false }] });
    }
    return out.sort((x, y) => y.at - x.at).slice(0, 20);
  }

  const otherSource = (from) => { const f = clip(from, 500); if (!f || f === TYPED) throw Object.assign(new Error('Say which source the row came from.'), { status: 400 }); return f; };
  ctx.expose({
    listLeads: () => store.listLeads(),
    offer: () => ctx.kv.get('offer', ''),
    addLead: (lead) => store.addLead(lead, { who: 'Closer' }),
    moveLead: (id, stage) => store.moveLead(id, stage, { who: 'Closer' }),
    drafts: () => store.drafts(),
    totals: () => store.totals(),
    /** A lead search with every evidence rule that saves nothing: Bench shows the leads as proposals; the owner's Keep adds one. */
    async searchLeads({ query, count = 10, signal, budget = {}, model = ctx.model } = {}) {
      query = clip(query, 300); if (!query) throw new Error('Say what kind of companies to find.');
      const search = ctx.modules.api('search'); if (!search?.search || !search?.read) throw Object.assign(new Error('Search is switched off.'), { code: 'no_search' });
      const r = await findLeads({ query, count, search, model, agentId: 'closer', signal, budget, existing: [] });   // leads already in the pipeline come back too: Bench marks them so
      const purpose = purposeLine({ query, about: clip(ctx.settings.get('business.about') || '', 600), country: r.country, buyerProduct: r.buyerProduct, queries: r.queries });
      return { leads: r.leads, purpose, label: r.label, pagesRead: r.pagesRead, searches: r.searches, reason: r.reason };
    },
    sameCompany: (a, b) => sameCompany(a, b),
    customers: () => crm.customers(),
    // The CRM for other modules (Tables): the same merge rules; `from` is the page or file the row came from, `at` when it was read.
    // sync: a later read of the same source updates the fields it filled itself (never one the owner changed since);
    // the answer lists them in synced, and the ones left as the owner changed them in left
    addCompany: (x, { from, at } = {}) => crm.upsertCompany(x, { from: otherSource(from), at: at || new Date().toISOString(), fresh: true, sync: true }),
    addContact: (x, { from, at } = {}) => crm.upsertContact(x, { from: otherSource(from), at: at || new Date().toISOString(), fresh: true, sync: true }),
    removeSource: (from) => crm.removeSource(otherSource(from)),
    /** A row no longer on a watched list: the contact (or company) it gave is marked with the date, never deleted. */
    markGone: (x, { from, at } = {}) => crm.markGone(x, { from: otherSource(from), at: at || new Date().toISOString() }),
    pageNames: (text, company) => textNames(text, company),
    /** One more kind for a company (the Your company page keeps a competitor): the kinds it had stay. */
    addKind: (id, kind) => { const c = crm.getCompany(id); if (!c) return null; return c.kinds.includes(kind) ? c : crm.setKinds(id, [...c.kinds, kind]); },
    // read-only lists for other modules (Playbooks, Meeting notes): the same records the CRM page shows
    deals: (filter) => (filter ? crm.dealsWhere(filter) : crm.deals()),
    contacts: () => crm.contacts(),
    companies: () => crm.companies(),
    // query: words in the name or mail address (contacts) or the name or site (companies); none lists all
    listContacts: (query = '') => { const q = String(query || '').trim().toLowerCase(); return crm.contacts().filter(c => !q || [c.name, c.email].some(x => String(x || '').toLowerCase().includes(q))).map(c => ({ id: c.id, name: c.name, email: c.email, companyId: c.companyId })); },
    listCompanies: (query = '') => { const q = String(query || '').trim().toLowerCase(); return crm.companies().filter(c => !q || [c.name, c.host].some(x => String(x || '').toLowerCase().includes(q))).map(c => ({ id: c.id, name: c.name })); },
    customerContacts: () => crm.customerContacts(),
    /** A dated note on a contact or company; source says where it came from (shown on its page). */
    addNote: (kind, id, text, source) => crm.addNote(kind, String(id || ''), text, otherSource(source)),
    // attachNote(kind, id, text, source), or one object { kind, id, text, from }
    // for Mail ("Auto-add contacts too") and the company page: the store's own mail path, with its refusals and undo
    companyForMail: (address) => { try { return crm.companyForMail(address); } catch { return null; } },
    addContactFromMail: (x) => crm.addContactFromMail(x),
    undoContactFromMail: (token) => crm.undoContactFromMail(token),
    linkMail: (x) => crm.linkMail(x),
    mailLinks: (companyId) => crm.mailLinks(companyId),
    setBrief: (companyId, reportId) => crm.setBrief(companyId, reportId),
    /** The flows door's daily run: company news for every followed company. */
    runScheduled: async (ref, { signal } = {}) => { if (ref?.run === FOLLOW_REF.run) return followUps({ signal }); if (ref?.run !== NEWS_REF.run) return { text: 'Not a run Sales knows.' }; return newsRun({ signal }); },
    /** For Mail, right before a send: why it must not go (Never contact; for sales mail also an open "asked to stop"), or ''. */
    blocked: (list, o) => blocked(list, o),
    waiting: () => salesWaiting(),
    /** For the founder briefs (Flows): facts by code for days (or instants) since..until in the owner's zone. */
    founderFacts: ({ since, until } = {}) => founderFacts(factsCtx, { since, until }),
    /** For the important-mail score (Flows): what the CRM knows of each sender; an unlinked sender is left out. */
    scoreInputs: (messages) => scoreInputs(factsCtx, messages),
    /** For the Radar and Home: each open deal's days in stage and reasons, most urgent first. */
    nudges: () => allFacts(crm, { kv: ctx.kv }),
    attachNote: (kind, id, text, source) => { const o = kind && typeof kind === 'object' ? kind : { kind, id, text, from: source }; return crm.addNote(o.kind, String(o.id || ''), o.text, otherSource(o.from ?? o.source)); },
  });
  return { async deactivate() { try { offMail?.(); } catch {} try { offPanic?.(); } catch {} for (const ac of waiting.values()) ac.abort('module off'); waiting.clear(); for (const id of [...queued.keys()]) unqueue(id); } };
}
export { stageId };
