// Mail page (Inbox with search, a message as text, attachments, reply drafts; Drafts, Sent, Allowed senders) and the "Mail accounts" settings section.
const STATUS = { waiting: ['Waiting for you', 'wait'], approved: ['Approved, not sent', 'wait'], sent: ['Sent', 'ok'], 'not sent': ['Not sent', 'stop'] };
let tab = 0;

/**
 * "Approve and send": fetch the draft as stored now, show all of what will be sent (To, subject, full body); only that
 * confirm's "Send" approves, posting back the shown values (the server refuses if the draft changed since).
 * Returns the decided approval row, or null when the owner cancels; throws when nothing was approved.
 */
export async function confirmAndSend(ui, draftId) {
  const { h, api } = ui;
  const s = (await api(`m/mail/drafts/${draftId}`)).send;
  if (!s.to.trim()) throw new Error('This draft has no address yet. Add an address first.');
  const shown = h('div', { class: 'stack' }, h('div', null, h('b', null, 'To: '), s.to), h('div', null, h('b', null, 'Subject: '), s.subject), s.inReplyTo ? h('div', { class: 'sub' }, 'Reply in the same conversation') : null, h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap' } }, s.body));
  if (!(await ui.confirm(shown, { ok: 'Send', title: 'Send this mail?' }))) return null;
  const p = await api(`m/mail/drafts/${draftId}/send`, { body: { to: s.to, subject: s.subject, body: s.body, ...(s.inReplyTo ? { inReplyTo: s.inReplyTo } : {}) } });
  const row = p.approvalId ? await ui.decide(p.approvalId, 'approve') : null;
  if (row?.status !== 'approved') throw new Error('The draft changed. Look at it again.');
  return row;
}

// the kind found from a file's first bytes, in plain words
const KIND = { pdf: 'PDF', png: 'picture', jpeg: 'picture', gif: 'picture', webp: 'picture', tiff: 'picture', docx: 'Word document', xlsx: 'Excel sheet', pptx: 'PowerPoint', zip: 'zip archive', exe: 'program', html: 'web page', text: 'text file', unknown: 'unknown kind of file' };
const kindWord = (k) => KIND[k] || KIND.unknown;

export const pages = {
  mail: {
    title: 'Mail',
    async render(el, ui) {
      const { h, btn, pill, api, toast, fmt } = ui;
      el.style.overflow = 'hidden';
      const seg = ui.seg(['Inbox', 'Drafts', 'Sent', 'Allowed senders'], tab, (o, i) => { tab = i; paint(); });
      const body = h('div', { class: 'card', style: { flex: '1', minHeight: '0', overflow: 'auto' } });
      const head = h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('h2', null, 'Mail'), seg, h('span', { class: 'grow' }), btn('Check mail', { kind: 'ghost', onClick: fetchMail }), btn('New draft', { onClick: () => compose() }));
      el.replaceChildren(head, body);
      let s = null; let list = null; let found = null; let q = '';
      async function load() { s = await api('m/mail/state'); if (!q) list = null; paint(); }
      const busy = async (e, fn) => { const b = e?.currentTarget; if (b) b.disabled = true; try { await fn(); } catch (x) { toast(x.message, 'err'); } finally { if (b) b.disabled = false; } };
      function paint() {
        if (!s) return;
        if (!s.accounts.length && tab < 3) { body.replaceChildren(ui.empty('No mail account yet.'), h('div', { class: 'row', style: { justifyContent: 'center' } }, btn('Add a mail account', { onClick: () => ui.go('settings', 'mail') }))); if (tab !== 1) return; }
        if (tab === 0) paintInbox();
        else if (tab === 1) {
          body.replaceChildren(...(s.drafts.length ? s.drafts.map(d => { const [w, k] = STATUS[d.status] || [d.status, '']; return ui.line(`To ${d.to || 'no address'} · ${d.subject}`, `${d.source === 'mail' ? (d.inReplyTo ? 'Reply in the same conversation' : 'Draft') : 'From ' + d.source}${d.note ? ' · ' + d.note : ''} · ${fmt.when(d.created)}`, pill(w, k), btn('Review', { kind: 'ghost sm', onClick: () => review(d) })); })
            : [ui.empty('No drafts waiting.')]));
        } else if (tab === 2) {
          body.replaceChildren(...(s.sent.length ? s.sent.map(d => ui.line(`To ${d.to} · ${d.subject}`, `Sent ${fmt.when(d.sentAt)}${d.source !== 'mail' ? ' · from ' + d.source : ''}`, btn('Open', { kind: 'ghost sm', onClick: () => ui.modal({ title: d.subject, wide: true, body: h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap' } }, `To: ${d.to}\n\n${d.body}`), actions: [{ label: 'Close' }] }) })))
            : [ui.empty('Nothing sent yet.')]));
        } else {
          const inp = h('input', { type: 'text', placeholder: 'name@company.com or @company.com', style: { flex: '1', minWidth: '0' } });
          body.replaceChildren(h('p', { class: 'sub' }, 'Agents read the full text of mail from these senders, when the mail server confirms who sent it. From anyone else, agents get only a short summary made by a model that can do nothing else.'),
            h('div', { class: 'row' }, inp, btn('Allow', { onClick: () => allow(inp.value) })),
            ...(s.allowed.length ? s.allowed.map(a => ui.line(a.address, `Added ${fmt.date(a.created)}`, btn('Remove', { kind: 'ghost sm', onClick: (e) => busy(e, async () => { await api(`m/mail/allowed/${a.id}`, { method: 'DELETE' }); toast(`${a.address} removed. Agents now get only a summary of its mail.`, 'ok'); await load(); }) }))) : [ui.empty('No allowed senders yet.')]));
        }
      }
      // one plain line when some account has no server whose check confirms its senders, and what to do about it
      function senderCheckLine() {
        const open = s.accounts.filter(a => !a.senderCheck?.server);
        if (!open.length) return [];
        const ms = open.filter(a => a.senderCheck?.microsoft).map(a => a.email); const rest = open.filter(a => !a.senderCheck?.microsoft).map(a => a.email);
        const text = [rest.length ? `Senders on ${rest.join(', ')} show as not confirmed until you say which server checks your mail: Settings › Mail accounts › Sender check.` : '',
          ms.length ? `Microsoft's check names no server, so senders on ${ms.join(', ')} stay not confirmed and agents get only summaries.` : ''].filter(Boolean).join(' ');
        return [h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('span', { class: 'sub grow' }, text), rest.length ? btn('Mail accounts', { kind: 'ghost sm', onClick: () => ui.go('settings', 'mail') }) : null)];
      }
      // ---- Inbox: search, the kept mail, Load older ----
      function paintInbox() {
        const rows = list || s.inbox;
        const box = h('input', { type: 'search', value: q, placeholder: 'Search kept mail: sender, subject or words', style: { flex: '1', minWidth: '0' }, onkeydown: (e) => { if (e.key === 'Enter') search(e, box.value); } });
        const bar = h('div', { class: 'row', style: { flexWrap: 'wrap' } }, box, btn('Search', { kind: 'ghost', onClick: (e) => search(e, box.value) }), btn('Search the mailbox', { kind: 'ghost', onClick: (e) => searchServer(e, box.value) }), q ? btn('Show all', { kind: 'ghost', onClick: () => { q = ''; list = null; found = null; paint(); } }) : null);
        const items = rows.map(m => ui.line(m.subject || '(no subject)', [m.name || m.from, fmt.when(m.date), m.tooLarge ? 'too large to read here' : '', m.hasAttachments ? 'has attachments' : '', !m.confirmed ? 'could not confirm the sender' : !m.allowed ? 'agents get a summary only' : ''].filter(Boolean).join(' · '),
          btn('Open', { kind: 'ghost sm', onClick: () => openMsg(m.id) })));
        const server = found ? [h('h3', null, 'Found on the mail server'), ...(found.length ? found.map(f => ui.line(f.subject || '(no subject)', `${f.name || f.from} · ${fmt.when(f.date)}${f.tooLarge ? ' · too large to read here' : ''}`, f.here ? h('span', { class: 'sub' }, 'Already here') : btn('Bring in', { kind: 'ghost sm', onClick: (e) => busy(e, async () => { const r = await api('m/mail/fetch', { body: { uids: [f.uid] } }); toast(r.text || 'Done.', 'ok'); f.here = true; await load(); }) }))) : [ui.empty('Nothing found on the server.')])] : [];
        body.replaceChildren(...senderCheckLine(), bar, ...server, ...(items.length ? items : [ui.empty(q ? 'No kept mail matches. Try Search the mailbox to look on the mail server.' : 'Press Check mail to bring in recent mail. Every message is kept here as text.')]),
          !q && rows.length ? h('div', { class: 'row', style: { justifyContent: 'center' } }, btn('Load older', { kind: 'ghost', onClick: loadOlder })) : null);
      }
      async function search(e, text) { await busy(e, async () => { q = String(text || '').trim(); found = null; list = q ? (await api(`m/mail/messages?q=${encodeURIComponent(q)}&limit=50`)).messages : null; paint(); if (q) toast(list.length ? `${list.length} found in kept mail.` : 'No kept mail matches.', list.length ? 'ok' : ''); }); }
      async function searchServer(e, text) { const t = String(text || '').trim(); if (!t) return toast('Type what to look for first.', 'err'); await busy(e, async () => { const r = await api('m/mail/search/server', { body: { q: t } }); q = t; found = r.found; list = (await api(`m/mail/messages?q=${encodeURIComponent(t)}&limit=50`)).messages; paint(); toast(r.text, 'ok'); }); }
      async function loadOlder(e) {
        await busy(e, async () => {
          const rows = list || s.inbox; const oldest = rows[rows.length - 1]?.date;
          let more = oldest ? (await api(`m/mail/messages?before=${encodeURIComponent(oldest)}&limit=50`)).messages : [];
          let line = '';
          if (!more.length) { const r = await api('m/mail/fetch', { body: { older: true } }); line = r.text || ''; more = oldest ? (await api(`m/mail/messages?before=${encodeURIComponent(oldest)}&limit=50`)).messages : []; }
          list = [...rows, ...more.filter(m => !rows.some(x => x.id === m.id))]; paint();
          toast(more.length ? `${more.length} older ${more.length === 1 ? 'message' : 'messages'} shown.` : (line || 'No older mail.'), more.length ? 'ok' : '');
        });
      }
      // ---- one message: text only, never HTML ----
      async function openMsg(id) {
        let m; try { m = (await api(`m/mail/messages/${id}`)).message; } catch (x) { return toast(x.message, 'err'); }
        const notes = [m.note, m.hiddenRemoved ? `${m.hiddenRemoved} hidden ${m.hiddenRemoved === 1 ? 'piece' : 'pieces'} of text removed.` : '', !m.confirmed && !/confirm/.test(m.note || '') ? 'Could not confirm the sender.' : '', m.replyOther ? `It asks for replies to go to ${m.replyOther}. A reply drafted here goes to ${m.from}, who sent it.` : ''].filter(Boolean);
        const att = (m.attachments || []).map(a => {
          const out = h('div', { class: 'sub', style: { whiteSpace: 'pre-wrap' } }, a.state === 'mismatch' ? `It came named "${a.nameGiven || a.nameSafe}", but the file inside is a ${kindWord(a.foundType)}. The name and the content disagree, so it is not opened.` : a.state === 'too_large' || a.state === 'not_read' ? a.note : a.savedPath ? `Saved in Files › ${a.savedPath.split('/').join(' › ')}` : '');
          const read = ['listed', 'read'].includes(a.state) ? btn('Read', { kind: 'ghost sm', onClick: (e) => busy(e, async () => { const r = await api(`m/mail/attachments/${a.id}/read`, { method: 'POST' }); ui.modal({ title: r.name || a.nameSafe, wide: true, body: h('div', { class: 'stack' }, h('div', { class: 'sub' }, `How it was read: ${r.readBy || 'text in the file'}${r.cut ? ' · a long file: only the start is shown' : ''}`), h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap', maxHeight: '60vh', overflow: 'auto' } }, r.text || '(no text in this file)')), actions: [{ label: 'Close' }] }); }) }) : null;
          const save = a.state !== 'mismatch' ? btn('Save to Files', { kind: 'ghost sm', onClick: (e) => busy(e, async () => { const r = await api(`m/mail/attachments/${a.id}/save`, { method: 'POST' }); out.textContent = r.text; toast(r.text, 'ok'); }) }) : null;
          return h('div', null, ui.line(a.nameSafe, `${kindWord(a.foundType)} · ${fmt.bytes(a.size)}`, read, save), out);
        });
        ui.modal({ title: m.subject || '(no subject)', wide: true, body: h('div', { class: 'stack' },
          h('div', { class: 'sub' }, `From ${m.fromName ? `${m.fromName} <${m.from}>` : m.from} · ${fmt.when(m.date)}${m.to ? ' · to ' + m.to : ''}`),
          ...notes.map(n => h('div', { class: 'sub' }, n)),
          h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap', maxHeight: '45vh', overflow: 'auto' } }, m.text || (m.tooLarge ? '' : '(no text in this mail)')),
          att.length ? h('h3', null, 'Attachments') : null, ...att),
          actions: [{ label: 'Close' }, { label: 'Draft a reply', kind: '', onClick: () => { setTimeout(() => replyTo(m), 0); } }] });
      }
      function replyTo(m) {
        const txt = h('textarea', { rows: 8, placeholder: 'Write your reply' });
        ui.modal({ title: `Reply to ${m.fromName || m.from}`, wide: true, body: h('div', { class: 'stack' }, h('div', { class: 'sub' }, `Re: ${m.subject || ''} · goes to ${m.from}`), txt, h('span', { class: 'sub' }, 'The reply waits in Drafts. It is sent only when you press Approve and send.')),
          actions: [{ label: 'Cancel' }, { label: 'Save draft', kind: '', onClick: async () => { try { const { draft } = await api(`m/mail/messages/${m.id}/reply`, { body: { text: txt.value } }); toast(draft.note || 'Reply saved in Drafts. Nothing is sent.', 'ok'); tab = 1; seg.set(1); await load(); setTimeout(() => review(draft), 0); } catch (e) { toast(e.message, 'err'); return false; } } }] });
        setTimeout(() => txt.focus(), 30);
      }
      async function allow(address) { try { await api('m/mail/allowed', { body: { address } }); toast('Allowed', 'ok'); load(); } catch (e) { toast(e.message, 'err'); } }
      async function fetchMail(e) { await busy(e, async () => { const r = await api('m/mail/fetch', { body: {} }); tab = 0; seg.set(0); q = ''; found = null; await load(); toast(r.text || 'Mail checked.', 'ok'); }); }
      function compose(d = null, { focusTo = false } = {}) {
        const to = h('input', { type: 'email', value: d?.to || '', style: { width: '100%' } }); if (focusTo) setTimeout(() => to.focus(), 50); const subj = h('input', { type: 'text', value: d?.subject || '', style: { width: '100%' } }); const txt = h('textarea', { rows: 10 }, d?.body || '');
        ui.modal({ title: d ? 'Edit draft' : 'New draft', wide: true, body: h('div', { class: 'stack' }, h('label', { class: 'f' }, 'To', to), h('label', { class: 'f' }, 'Subject', subj), h('label', { class: 'f' }, 'Text', txt), h('span', { class: 'sub' }, 'The draft waits for you. It is sent only when you press Approve and send.')),
          actions: [{ label: 'Cancel' }, { label: 'Save draft', kind: '', onClick: async () => { try { if (d) await api(`m/mail/drafts/${d.id}`, { method: 'PATCH', body: { to: to.value, subject: subj.value, body: txt.value } }); else await api('m/mail/drafts', { body: { to: to.value, subject: subj.value, body: txt.value } }); toast('Draft saved. Nothing is sent.', 'ok'); tab = 1; seg.set(1); load(); } catch (e) { toast(e.message, 'err'); return false; } } }] });
      }
      function review(d) {
        ui.modal({ title: d.subject, wide: true, body: h('div', { class: 'stack' }, h('div', { class: 'sub' }, `To ${d.to || 'no address'}${d.inReplyTo ? ' · reply in the same conversation' : ''}`), d.note ? h('div', { class: 'sub' }, d.note) : null, h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap', maxHeight: '50vh', overflow: 'auto' } }, d.body)),
          actions: [{ label: 'Delete', onClick: async () => { try { await api(`m/mail/drafts/${d.id}`, { method: 'DELETE' }); toast('Draft deleted. Nothing was sent.', 'ok'); load(); } catch (e) { toast(e.message, 'err'); return false; } } }, { label: 'Edit', onClick: () => { setTimeout(() => compose(d), 0); } },
            // a draft with no address cannot be sent: the button opens its edit box with the To field ready instead
            !d.to ? { label: 'Add an address', kind: '', onClick: () => { setTimeout(() => compose(d, { focusTo: true }), 0); } } : { label: 'Approve and send', kind: '', onClick: () => { setTimeout(async () => { try { if (await confirmAndSend(ui, d.id)) { toast('Approved. Sending now.', 'ok'); setTimeout(load, 800); } } catch (e) { toast(e.message, 'err'); load(); } }, 0); } }] });
      }
      ui.on('mail', () => { clearTimeout(el._t); el._t = setTimeout(() => load().catch(() => {}), 200); });
      await load();
    },
  },
};

// Sign in with Microsoft (Outlook / Microsoft 365): the steps to get an Application (client) ID, as Microsoft's own pages give them
const MS_GUIDE = [
  'Microsoft asks for a free Azure account to register an application. Make one first if you have none.',
  'Sign in at entra.microsoft.com, go to Entra ID, then App registrations, and press New registration.',
  'Type any name, for example "My desk mail".',
  'Under Supported account types choose "Any Entra ID Tenant + Personal Microsoft accounts", so work, school and outlook.com accounts can all sign in. Press Register.',
  'On the Overview page, copy the Application (client) ID and paste it above.',
  'In the app registration, allow public client flows. Microsoft says the code sign-in needs it.',
  'No client secret is needed. Do not make one for this.',
];
const MS_ADMIN = 'At work or school, your admin can block this: by not allowing the app, or by turning off Authenticated SMTP for your mailbox (then reading works but sending does not).';
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The sign-in box: the code and the address as plain text with Copy, a countdown and Cancel, until Microsoft says yes, no, or the code runs out. */
function microsoftBox(ui, start, onEnd) {
  const { h, btn, api, toast } = ui;
  const box = h('div', { class: 'card stack', role: 'status', 'aria-live': 'polite' });
  const copy = (text, what) => btn(`Copy ${what}`, { kind: 'ghost sm', onClick: async () => { try { await navigator.clipboard.writeText(text); toast(`${what[0].toUpperCase() + what.slice(1)} copied.`, 'ok'); } catch { toast('Could not copy. Select it and copy it yourself.', 'err'); } } });
  let timer = null; let poll = null; let s = null; let left = 0;
  const stop = () => { clearInterval(timer); clearTimeout(poll); };
  function paint() {
    if (!s) { box.replaceChildren(h('p', { class: 'sub' }, 'Asking Microsoft for a code…')); return; }
    if (s.state !== 'waiting') { stop(); box.replaceChildren(h('p', null, s.text)); return; }
    const count = h('span', { class: 'sub' }, `The code runs out in ${mmss(left)}.`);
    box.replaceChildren(
      h('p', null, 'On any phone or computer, open this address and type the code. Then sign in with your Microsoft account and accept.'),
      h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('span', { style: { fontFamily: 'var(--mono)', overflowWrap: 'anywhere' } }, s.verificationUri), copy(s.verificationUri, 'address')),
      h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('span', { style: { fontFamily: 'var(--mono)', fontSize: '26px', letterSpacing: '.12em' } }, s.userCode), copy(s.userCode, 'code')),
      h('div', { class: 'row', style: { flexWrap: 'wrap' } }, count, h('span', { class: 'grow' }), btn('Cancel', { kind: 'ghost', onClick: async () => { try { s = (await api(`m/mail/accounts/microsoft/${s.id}/cancel`, { method: 'POST' })).signIn; } catch (x) { s = { state: 'cancelled', text: x.message }; } done(); } })),
      h('p', { class: 'sub' }, 'The desk opens nothing by itself. It waits here until Microsoft says yes or no.'));
    box._count = count;
  }
  function done() { paint(); toast(s.text, s.state === 'done' ? 'ok' : s.state === 'cancelled' ? '' : 'err'); onEnd?.(s); }
  async function ask() {
    try { s = (await api(`m/mail/accounts/microsoft/${s.id}`)).signIn; } catch (x) { s = { state: 'failed', text: x.message }; }
    left = s.expiresIn ?? 0;
    if (s.state !== 'waiting') return done();
    paint(); poll = setTimeout(ask, 3000);
  }
  paint();
  (async () => {
    try { s = (await api('m/mail/accounts/microsoft/start', { body: start })).signIn; } catch (x) { s = { state: 'failed', text: x.message }; return done(); }
    left = s.expiresIn; paint();
    timer = setInterval(() => { if (!box.isConnected) return stop(); left = Math.max(0, left - 1); if (box._count) box._count.textContent = `The code runs out in ${mmss(left)}.`; }, 1000);
    poll = setTimeout(ask, 3000);
  })();
  return box;
}

/** Which server's check confirms senders on an account: the owner types or keeps the name once. */
function senderCheck(ui, a, after) {
  const { h, api, toast } = ui;
  const c = a.senderCheck || {};
  const inp = h('input', { type: 'text', value: c.server || c.suggested?.server || '', placeholder: 'for example mx.example.com', style: { width: '100%' } });
  inp.autocomplete = 'off'; inp.spellcheck = false;
  ui.modal({ title: `Sender check for ${a.email}`, wide: true, body: h('div', { class: 'stack' },
    h('p', null, 'A sender counts as confirmed only when your own mail provider\'s server checked it. A sender can write a check of his own into a mail, so the desk needs the name of your provider\'s server: the first word of the "Authentication-Results" line it adds to your mail.'),
    c.how === 'provider' ? h('p', { class: 'sub' }, `${c.server} is the server your provider uses. Change it only if you know it is different.`) : null,
    !c.server && c.suggested ? h('p', { class: 'sub' }, `Your last ${c.suggested.messages} messages, from ${c.suggested.senders} senders, were all checked by ${c.suggested.server}. If that is your mail provider's server, press Save.`) : null,
    c.microsoft ? h('p', { class: 'sub' }, 'Microsoft\'s check names no server, so the desk cannot tell it from one a sender wrote. Senders on this account stay not confirmed, and agents get only summaries of their mail.') : null,
    h('label', { class: 'f' }, 'Your provider\'s server', inp),
    h('span', { class: 'sub' }, 'Leave it empty and no sender on this account counts as confirmed.')),
    actions: [{ label: 'Cancel' }, { label: 'Save', kind: '', onClick: async () => { try { const r = await api(`m/mail/accounts/${a.id}/sender-check`, { body: { server: inp.value.trim() } }); toast(r.text, 'ok'); after?.(); } catch (e) { toast(e.message, 'err'); return false; } } }] });
}

export const settings = {
  mail: {
    title: 'Mail accounts',
    async render(el, ui) {
      const { h, btn, api, toast } = ui;
      const s = await api('m/mail/state');
      const again = h('div');
      const signWord = { ok: 'signed in with Microsoft', again: 'sign in again', none: 'not signed in yet' };
      const list = h('div', { class: 'card' }, h('h3', null, 'Mail accounts'), h('p', { class: 'sub' }, 'Passwords and sign-ins are kept in the desk\'s key store and never shown again. Gmail, Zoho and other mailboxes use an app password. Outlook / Microsoft 365 uses Sign in with Microsoft.'),
        ...(s.accounts.length ? s.accounts.map(a => ui.line(a.email, `${s.providers[a.provider]?.label || 'Mailbox'}${a.signIn ? ' · ' + signWord[a.signIn] : ''} · sends via ${a.smtp.host}${a.imap.host ? ' · reads via ' + a.imap.host : ''} · ${a.senderCheck?.server ? 'senders confirmed by ' + a.senderCheck.server : 'senders not confirmed yet'}`,
          a.signIn && a.signIn !== 'ok' ? btn('Sign in again', { kind: 'ghost sm', onClick: () => again.replaceChildren(microsoftBox(ui, { accountId: a.id }, (r) => { if (r.state === 'done') settings.mail.render(el, ui); })) }) : null,
          btn('Sender check', { kind: 'ghost sm', onClick: () => senderCheck(ui, a, () => settings.mail.render(el, ui)) }),
          btn('Test', { kind: 'ghost sm', onClick: async (e) => { const b = e.currentTarget; b.disabled = true; toast('Testing the sign-in…'); try { const r = await api(`m/mail/accounts/${a.id}/test`, { method: 'POST' }); toast(r.text, r.ok ? 'ok' : 'err'); } catch (x) { toast(x.message, 'err'); } finally { b.disabled = false; } } }),
          btn('Remove', { kind: 'ghost sm', onClick: async () => { if (await ui.confirm(`Remove ${a.email}?`, { ok: 'Remove', kind: 'stop' })) { try { await api(`m/mail/accounts/${a.id}`, { method: 'DELETE' }); toast(`${a.email} removed. Its kept mail stays on this PC.`, 'ok'); settings.mail.render(el, ui); } catch (x) { toast(x.message, 'err'); } } } }))) : [ui.empty('No account yet.')]), again);
      const prov = h('select', null, Object.entries(s.providers).map(([k, p]) => h('option', { value: k }, p.label)));
      const f = (label, type = 'text', v = '') => { const i = h('input', { type, value: v, style: { width: '100%' } }); return [h('label', { class: 'f' }, label, i), i]; };
      const [eL, email] = f('Mail address', 'email'); const [nL, name] = f('Your name on mail', 'text', ui.state.settings?.ownerName || ''); const [pL, pass] = f('App password', 'password');
      const [sL, smtp] = f('Sending server (SMTP)'); const [spL, sport] = f('Port', 'number'); const [iL, imap] = f('Reading server (IMAP)'); const note = h('p', { class: 'sub' });
      // Outlook / Microsoft 365: an Application (client) ID and Sign in with Microsoft instead of a password and servers
      const [cL, clientId] = f('Application (client) ID', 'text', ui.state.settings?.['mail.microsoftClientId'] || '');
      clientId.placeholder = 'for example 00001111-aaaa-2222-bbbb-3333cccc4444'; clientId.autocomplete = 'off'; clientId.spellcheck = false;
      const guide = h('details', null, h('summary', null, 'How to get an Application (client) ID, free'), h('ol', { class: 'sub' }, ...MS_GUIDE.map(t => h('li', null, t))), h('p', { class: 'sub' }, MS_ADMIN));
      const signBox = h('div');
      const signBtn = btn('Sign in with Microsoft', { onClick: () => signBox.replaceChildren(microsoftBox(ui, { email: email.value, name: name.value, clientId: clientId.value }, (r) => { if (r.state === 'done') settings.mail.render(el, ui); })) });
      const addBtn = btn('Add account', { onClick: async () => { try { const p = s.providers[prov.value]; await api('m/mail/accounts', { body: { provider: prov.value, email: email.value, name: name.value, password: pass.value, smtp: { host: smtp.value, port: Number(sport.value), tls: Number(sport.value) === 465 ? 'ssl' : 'starttls' }, imap: { host: imap.value, port: p.imap.port, tls: 'ssl' } } }); toast('Account added', 'ok'); settings.mail.render(el, ui); } catch (e) { toast(e.message, 'err'); } } });
      const msOnly = [cL, guide, signBtn, signBox]; const pwOnly = [pL, sL, spL, iL, addBtn];
      const fill = () => { const p = s.providers[prov.value]; const m = prov.value === 'outlook'; smtp.value = p.smtp.host; sport.value = p.smtp.port; imap.value = p.imap.host; note.textContent = p.note; for (const x of msOnly) x.style.display = m ? '' : 'none'; for (const x of pwOnly) x.style.display = m ? 'none' : ''; };
      prov.onchange = fill;
      const add = h('div', { class: 'card stack' }, h('h3', null, 'Add an account'), h('label', { class: 'f' }, 'Provider', prov), note, eL, nL, cL, guide, pL, sL, spL, iL,
        h('div', { class: 'row' }, h('span', { class: 'grow' }), addBtn, signBtn), signBox);
      fill();
      el.replaceChildren(h('div', { class: 'stack' }, list, add));
    },
  },
};
