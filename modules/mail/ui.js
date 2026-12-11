// Mail page (template t3, list + reader): Inbox with search, Drafts, Sent, Allowed senders; and the "Mail accounts" settings
// section. The look is ./ui.css, every page rule under #view.mailv. Mail text is someone else's work: shown as text, as it is.
const STATUS = { waiting: ['Waiting for you', 'slow'], approved: ['Approved', 'info'], sent: ['Sent', 'live'], 'not sent': ['Not sent', 'idle'] };
const CSS = ['mail-look-css', '/modules/mail/ui.css'];
const ASKS = 'Sends only after your yes';
let tab = 0;
// Ready asks for an empty inbox (the kit's readyAsks): a press only fills the chat box. None without the kit's part or Chat.
const MAIL_ASKS = [{ icon: 'mail', label: 'What needs a reply today?', text: 'Check my mail now and tell me what needs a reply today, for example a price question from a shop in Lagos, a moved meeting from Osaka or an invoice from Lima. One line each: who, what they ask, by when.' }];
const readyAsks = (ui) => (typeof ui.readyAsks === 'function' && ui.moduleOn?.('chat') !== false ? ui.readyAsks(MAIL_ASKS, { ui }) : null);

/**
 * "Approve and send": fetch the draft as stored now, show all of what will be sent (To, subject, full body); only that
 * confirm's "Send" approves, posting back the shown values (the server refuses if the draft changed since).
 * Returns the decided approval row, or null when the owner cancels; throws when nothing was approved.
 */
export async function confirmAndSend(ui, draftId) {
  const { h, api } = ui;
  const s = (await api(`m/mail/drafts/${draftId}`)).send;
  if (!s.to.trim()) throw new Error('This draft has no address yet. Add an address first.');
  const shown = h('div', { class: 'stack' }, h('div', null, h('b', null, 'To: '), s.to), h('div', null, h('b', null, 'Subject: '), s.subject), s.inReplyTo ? h('div', { class: 'sub' }, 'Reply in the same conversation') : null, h('div', { class: 'draft ml-pre' }, s.body));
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
    async render(el, ui, route) {
      const { h, btn, api, toast, fmt, icon } = ui;
      ui.linkCss?.(...CSS);
      el.classList.add('mailv');
      // #/mail/drafts/<id> (Home's feed) opens that draft
      const want = route?.parts?.[0] === 'drafts' && route.parts[1] ? { kind: 'draft', id: route.parts[1] } : null;
      if (want) tab = 1;
      const tabbar = ui.tabs([{ label: 'Inbox', icon: 'inbox' }, { label: 'Drafts', icon: 'edit' }, { label: 'Sent', icon: 'send' }, { label: 'Allowed', icon: 'shield' }], tab, (o, i) => { tab = i; sel = null; paint(); });
      const seg = { set: (i) => { [...tabbar.children].forEach((x, k) => x.setAttribute('aria-selected', String(k === i))); } };
      const list = h('div', { class: 'ml-col ml-list' }); const det = h('div', { class: 'ml-col ml-det', 'aria-live': 'off' });
      const two = h('div', { class: 'ml-two' }, list, det);
      el.replaceChildren(
        h('div', { class: 'phead ml-head' }, h('div', { class: 't' }, h('h2', { class: 'ptitle' }, ui.label?.('mail', 'Mail') || 'Mail')),
          h('div', { class: 'row ml-hr' }, tabbar, ui.iconBtn('refresh', 'Check mail', { onClick: fetchMail }), ui.iconBtn('add', 'New draft', { onClick: () => compose(), kind: 'send' }))),
        two);
      let s = null; let rows = null; let found = null; let q = ''; let sel = want;
      let imp = null;   // important mail: the switch, a held line, the scored mail (null when the route is not there)
      async function load() { s = await api('m/mail/state'); imp = await api('m/mail/important').catch(() => null); if (!q) rows = null; paint(); }
      const busy = async (e, fn) => { const b = e?.currentTarget; if (b) b.disabled = true; try { await fn(); } catch (x) { toast(x.message, 'err'); } finally { if (b) b.disabled = false; } };
      const pick = (kind, id) => { sel = { kind, id }; paint(); };
      const back = () => h('button', { class: 'btn ghost sm ml-back', type: 'button', 'aria-label': 'Back to the list', title: 'Back to the list', onclick: () => { sel = null; paint(); } }, icon('back'));
      function paint() {
        if (!s) return;
        two.classList.toggle('open', !!sel);
        if (!s.accounts.length && tab < 3 && tab !== 1) { list.replaceChildren(ui.empty('No mail account yet.', 'mail'), h('div', { class: 'row ml-mid' }, btn('Add a mail account', { onClick: () => ui.go('settings', 'mail') }))); det.replaceChildren(); return; }
        if (tab === 0) paintInbox();
        else if (tab === 1) paintDrafts();
        else if (tab === 2) paintSent();
        else paintAllowed();
      }
      const when = (iso) => h('span', { class: 'ml-w' }, fmt.when(iso));
      // ---- Inbox: search, the kept mail as rows (sender, subject, day), the reader beside it ----
      function senderCheckLine() {
        const open = s.accounts.filter(a => !a.senderCheck?.server);
        if (!open.length) return null;
        const ms = open.filter(a => a.senderCheck?.microsoft).map(a => a.email); const rest = open.filter(a => !a.senderCheck?.microsoft).map(a => a.email);
        const text = [rest.length ? `Senders on ${rest.join(', ')} show as not confirmed until you say which server checks your mail: Settings › Mail accounts › Sender check.` : '',
          ms.length ? `Microsoft's check names no server, so senders on ${ms.join(', ')} stay not confirmed and agents get only summaries.` : ''].filter(Boolean).join(' ');
        return h('div', { class: 'row ml-note' }, ui.chip('Senders not confirmed', { kind: 'idle', icon: 'shield' }), ui.hint(text, { title: 'Sender check' }), h('span', { class: 'grow' }), rest.length ? btn('Mail accounts', { kind: 'ghost sm', onClick: () => ui.go('settings', 'mail') }) : null);
      }
      function paintInbox() {
        const mail = rows || s.inbox;
        const box = h('input', { type: 'search', value: q, placeholder: 'Search kept mail', 'aria-label': 'Search kept mail: sender, subject or words', onkeydown: (e) => { if (e.key === 'Enter') search(e, box.value); } });
        const bar = h('div', { class: 'row ml-bar' }, box, ui.iconBtn('search', 'Search kept mail', { kind: 'sm', onClick: (e) => search(e, box.value) }), ui.iconBtn('globe', 'Search the mailbox', { kind: 'sm', onClick: (e) => searchServer(e, box.value) }), q ? ui.iconBtn('close', 'Show all', { kind: 'sm', onClick: () => { q = ''; rows = null; found = null; paint(); } }) : null);
        const marked = new Map((imp?.list || []).filter(r => r.important).map(r => [r.msgId, r]));
        const items = mail.map(m => ui.row({ lead: marked.has(m.id) ? 'bolt' : m.hasAttachments ? 'attach' : 'mail', name: h('span', { class: 'ml-two-l' }, h('span', { class: 'ml-from' }, m.name || m.from), h('span', { class: 'ml-subj' }, m.subject || '(no subject)')), status: h('span', { class: 'ml-st' }, marked.has(m.id) ? ui.chip(marked.get(m.id).stage || 'Important', { kind: 'sig', icon: 'bolt' }) : null, !m.confirmed ? ui.chip('Not confirmed', { kind: 'idle' }) : null, when(m.date)), onClick: () => pick('msg', m.id), current: sel?.kind === 'msg' && sel.id === m.id }));
        const server = found ? [ui.section('On the mail server'), ...(found.length ? found.map(f => ui.row({ lead: 'globe', name: h('span', { class: 'ml-two-l' }, h('span', { class: 'ml-from' }, f.name || f.from), h('span', { class: 'ml-subj' }, f.subject || '(no subject)')), status: f.here ? ui.chip('Here', { kind: 'plain' }) : btn('Bring in', { kind: 'ghost sm', onClick: (e) => busy(e, async () => { const r = await api('m/mail/fetch', { body: { uids: [f.uid] } }); toast(r.text || 'Done.', 'ok'); f.here = true; await load(); }) }) })) : [ui.empty('Nothing found on the server.', 'search')])] : [];
        list.replaceChildren(senderCheckLine() || '', importantLine() || '', bar, ...server, ...(items.length ? items : [ui.empty(q ? 'No kept mail matches.' : 'Press Check mail to bring in mail.', 'inbox'), (!q && !found && readyAsks(ui)) || '']),
          !q && mail.length ? h('div', { class: 'row ml-mid' }, btn('Load older', { kind: 'ghost sm', onClick: loadOlder })) : '');
        if (sel?.kind === 'msg') openMsg(sel.id); else det.replaceChildren(ui.empty('Choose a mail to read.', 'mail'));
      }
      async function search(e, text) { await busy(e, async () => { q = String(text || '').trim(); found = null; rows = q ? (await api(`m/mail/messages?q=${encodeURIComponent(q)}&limit=50`)).messages : null; paint(); if (q) toast(rows.length ? `${rows.length} found in kept mail.` : 'No kept mail matches.', rows.length ? 'ok' : ''); }); }
      async function searchServer(e, text) { const t = String(text || '').trim(); if (!t) return toast('Type what to look for first.', 'err'); await busy(e, async () => { const r = await api('m/mail/search/server', { body: { q: t } }); q = t; found = r.found; rows = (await api(`m/mail/messages?q=${encodeURIComponent(t)}&limit=50`)).messages; paint(); toast(r.text, 'ok'); }); }
      async function loadOlder(e) {
        await busy(e, async () => {
          const had = rows || s.inbox; const oldest = had[had.length - 1]?.date;
          let more = oldest ? (await api(`m/mail/messages?before=${encodeURIComponent(oldest)}&limit=50`)).messages : [];
          let line = '';
          if (!more.length) { const r = await api('m/mail/fetch', { body: { older: true } }); line = r.text || ''; more = oldest ? (await api(`m/mail/messages?before=${encodeURIComponent(oldest)}&limit=50`)).messages : []; }
          rows = [...had, ...more.filter(m => !had.some(x => x.id === m.id))]; paint();
          toast(more.length ? `${more.length} older ${more.length === 1 ? 'message' : 'messages'} shown.` : (line || 'No older mail.'), more.length ? 'ok' : '');
        });
      }
      // ---- important mail: one switch (asks once for the hourly check), and a held line that shows what would be sent where ----
      function importantLine() {
        if (!imp || !s.accounts.length) return null;
        const held = imp.on && imp.held;
        return h('div', { class: 'row ml-note' }, ui.sw(imp.on, 'Important mail', (on) => importantSwitch(on)), h('span', null, 'Important mail'),
          ui.hint('Every hour: Check mail, then a reply draft for important mail from your companies. Nothing is sent.', { title: 'Important mail' }),
          held ? ui.chip('Held', { kind: 'slow', icon: 'pause' }) : null, h('span', { class: 'grow' }), held ? btn('Review', { kind: 'ghost sm', onClick: () => importantYes(imp.held) }) : null);
      }
      async function importantSwitch(on) {
        try {
          const r = await api('m/mail/important', { body: { on } });
          if (r.asked && r.approvalId) {
            const shown = h('div', { class: 'stack' }, ...Object.entries(r.ask || {}).map(([k, v]) => h('div', null, h('b', null, `${k}: `), v)));
            const yes = await ui.confirm(shown, { ok: 'Approve', title: 'Check mail every hour?' });
            await ui.decide(r.approvalId, yes ? 'approve' : 'deny');
            if (yes) toast('On. Drafts wait for your yes.', 'ok');
          }
        } catch (x) { toast(x.message, 'err'); }
        setTimeout(load, 300);
      }
      async function importantYes(held) {
        const shown = h('div', { class: 'stack' }, h('div', null, h('b', null, 'Sent: '), imp.sends),
          ...(held.hosts || []).map(x => h('div', null, h('b', null, 'To: '), `${x.name} (${(x.hosts || []).join(', ')})`)), ui.safety('No model on this PC', 'slow', 'shield'));
        if (!(await ui.confirm(shown, { ok: 'Yes, send', title: 'Send mail text online?' }))) return;
        try { await api('m/mail/important/yes', { body: { providers: held.providers, hosts: Object.fromEntries((held.hosts || []).map(x => [x.provider, x.hosts || []])) } }); toast('Saved. Held mail is scored now.', 'ok'); load(); } catch (x) { toast(x.message, 'err'); }
      }
      // ---- one message in the reader: text only, never HTML ----
      async function openMsg(id) {
        let m; try { m = (await api(`m/mail/messages/${id}`)).message; } catch (x) { det.replaceChildren(ui.empty(x.message, 'mail')); return; }
        const notes = [m.note, m.hiddenRemoved ? `${m.hiddenRemoved} hidden ${m.hiddenRemoved === 1 ? 'piece' : 'pieces'} of text removed.` : '', !m.confirmed && !/confirm/.test(m.note || '') ? 'Could not confirm the sender.' : '', m.replyOther ? `It asks for replies to go to ${m.replyOther}. A reply drafted here goes to ${m.from}, who sent it.` : ''].filter(Boolean);
        const att = (m.attachments || []).map(a => {
          const out = h('div', { class: 'sub ml-pre' }, a.state === 'mismatch' ? `It came named "${a.nameGiven || a.nameSafe}", but the file inside is a ${kindWord(a.foundType)}. The name and the content disagree, so it is not opened.` : a.state === 'too_large' || a.state === 'not_read' ? a.note : a.savedPath ? `Saved in Files › ${a.savedPath.split('/').join(' › ')}` : '');
          const read = ['listed', 'read'].includes(a.state) ? btn('Read', { kind: 'ghost sm', onClick: (e) => busy(e, async () => { const r = await api(`m/mail/attachments/${a.id}/read`, { method: 'POST' }); ui.modal({ title: r.name || a.nameSafe, wide: true, body: h('div', { class: 'stack' }, h('div', { class: 'sub' }, `How it was read: ${r.readBy || 'text in the file'}${r.cut ? ' · a long file: only the start is shown' : ''}`), h('div', { class: 'draft ml-pre ml-long' }, r.text || '(no text in this file)')), actions: [{ label: 'Close' }] }); }) }) : null;
          const save = a.state !== 'mismatch' ? btn('Save to Files', { kind: 'ghost sm', onClick: (e) => busy(e, async () => { const r = await api(`m/mail/attachments/${a.id}/save`, { method: 'POST' }); out.textContent = r.text; toast(r.text, 'ok'); }) }) : null;
          return h('div', null, ui.line(a.nameSafe, `${kindWord(a.foundType)} · ${fmt.bytes(a.size)}`, read, save), out);
        });
        det.replaceChildren(h('div', { class: 'ml-rd' },
          h('div', { class: 'row ml-rh' }, back(), h('h3', { class: 'grow' }, m.subject || '(no subject)'), btn([icon('edit'), 'Reply'], { kind: 'ghost sm', onClick: () => replyTo(m) })),
          h('div', { class: 'ml-by' }, h('b', null, m.fromName || m.from), m.fromName ? h('span', { class: 'sub' }, m.from) : null, h('span', { class: 'grow' }), when(m.date)),
          notes.length ? h('div', { class: 'row ml-note' }, ui.chip(m.confirmed ? 'Note' : 'Not confirmed', { kind: 'idle', icon: 'info' }), ui.hint(notes.join(' '), { title: 'About this mail' })) : null,
          h('div', { class: 'draft ml-pre ml-text' }, m.text || (m.tooLarge ? '' : '(no text in this mail)')),
          att.length ? ui.section('Attachments') : null, ...att));
      }
      function replyTo(m) {
        const txt = h('textarea', { rows: 8, placeholder: 'Write your reply' });
        ui.modal({ title: `Reply to ${m.fromName || m.from}`, wide: true, body: h('div', { class: 'stack' }, h('div', { class: 'sub' }, `Re: ${m.subject || ''} · to ${m.from}`), txt, ui.safety(ASKS, 'slow', 'send')),
          actions: [{ label: 'Cancel' }, { label: 'Save draft', kind: '', onClick: async () => { try { const { draft } = await api(`m/mail/messages/${m.id}/reply`, { body: { text: txt.value } }); toast(draft.note || 'Reply saved in Drafts. Nothing is sent.', 'ok'); tab = 1; seg.set(1); sel = { kind: 'draft', id: draft.id }; await load(); } catch (e) { toast(e.message, 'err'); return false; } } }] });
        setTimeout(() => txt.focus(), 30);
      }
      // ---- Drafts: one row each (to, subject, ONE status); the reader shows all of it and the send step ----
      function paintDrafts() {
        list.replaceChildren(...(s.drafts.length ? s.drafts.map(d => { const [w, k] = STATUS[d.status] || [d.status, 'idle']; return ui.row({ lead: 'edit', name: h('span', { class: 'ml-two-l' }, h('span', { class: 'ml-from' }, d.to || 'No address'), h('span', { class: 'ml-subj' }, d.subject)), status: h('span', { class: 'ml-st' }, ui.chip(w, { kind: k, dot: true }), when(d.created)), onClick: () => pick('draft', d.id), current: sel?.kind === 'draft' && sel.id === d.id }); })
          : [ui.empty('No drafts waiting.', 'edit')]));
        const d = sel?.kind === 'draft' && s.drafts.find(x => x.id === sel.id);
        det.replaceChildren(d ? review(d) : ui.empty('Choose a draft.', 'edit'));
      }
      function paintSent() {
        list.replaceChildren(...(s.sent.length ? s.sent.map(d => ui.row({ lead: 'send', name: h('span', { class: 'ml-two-l' }, h('span', { class: 'ml-from' }, d.to), h('span', { class: 'ml-subj' }, d.subject)), status: when(d.sentAt), onClick: () => pick('sent', d.id), current: sel?.kind === 'sent' && sel.id === d.id }))
          : [ui.empty('Nothing sent yet.', 'send')]));
        const d = sel?.kind === 'sent' && s.sent.find(x => x.id === sel.id);
        det.replaceChildren(d ? h('div', { class: 'ml-rd' }, h('div', { class: 'row ml-rh' }, back(), h('h3', { class: 'grow' }, d.subject)), h('div', { class: 'ml-by' }, h('b', null, d.to), h('span', { class: 'grow' }), when(d.sentAt)), h('div', { class: 'draft ml-pre ml-text' }, d.body)) : ui.empty('Choose a sent mail.', 'send'));
      }
      function paintAllowed() {
        const inp = h('input', { type: 'text', placeholder: 'name@company.com or @company.com', 'aria-label': 'Sender to allow' });
        two.classList.remove('open');
        list.replaceChildren(h('div', { class: 'row ml-note' }, ui.safety('Full text only from these', 'live', 'shield'), ui.hint('Agents read the full text of mail from these senders, when the mail server confirms who sent it. From anyone else, agents get only a short summary made by a model that can do nothing else.', { title: 'Allowed senders' })),
          h('div', { class: 'row ml-bar' }, inp, btn('Allow', { kind: 'sm', onClick: () => allow(inp.value) })),
          ...(s.allowed.length ? s.allowed.map(a => ui.row({ lead: 'user', name: a.address, status: ui.iconBtn('delete', `Remove ${a.address}`, { kind: 'sm', onClick: (e) => busy(e, async () => { await api(`m/mail/allowed/${a.id}`, { method: 'DELETE' }); toast(`${a.address} removed. Agents now get only a summary of its mail.`, 'ok'); await load(); }) }) })) : [ui.empty('No allowed senders yet.', 'shield')]));
        det.replaceChildren();
      }
      async function allow(address) { try { await api('m/mail/allowed', { body: { address } }); toast('Allowed', 'ok'); load(); } catch (e) { toast(e.message, 'err'); } }
      async function fetchMail(e) { await busy(e, async () => { const r = await api('m/mail/fetch', { body: {} }); tab = 0; seg.set(0); q = ''; found = null; sel = null; await load(); toast(r.text || 'Mail checked.', 'ok'); }); }
      function compose(d = null, { focusTo = false } = {}) {
        const to = h('input', { type: 'email', value: d?.to || '' }); if (focusTo) setTimeout(() => to.focus(), 50); const subj = h('input', { type: 'text', value: d?.subject || '' }); const txt = h('textarea', { rows: 10 }, d?.body || '');
        ui.modal({ title: d ? 'Edit draft' : 'New draft', wide: true, body: h('div', { class: 'stack ml-form' }, h('label', { class: 'f' }, 'To', to), h('label', { class: 'f' }, 'Subject', subj), h('label', { class: 'f' }, 'Text', txt), ui.safety(ASKS, 'slow', 'send')),
          actions: [{ label: 'Cancel' }, { label: 'Save draft', kind: '', onClick: async () => { try { if (d) await api(`m/mail/drafts/${d.id}`, { method: 'PATCH', body: { to: to.value, subject: subj.value, body: txt.value } }); else { const r = await api('m/mail/drafts', { body: { to: to.value, subject: subj.value, body: txt.value } }); sel = { kind: 'draft', id: r.draft.id }; } toast('Draft saved. Nothing is sent.', 'ok'); tab = 1; seg.set(1); load(); } catch (e) { toast(e.message, 'err'); return false; } } }] });
      }
      /** "Change this part": select a span of the draft, say what to change; "Use this" saves it, which withdraws an open send ask. */
      async function changePart(d) {
        const { partChange } = await import('/ui/part-change.js');
        const host = h('div');
        ui.modal({ title: 'Change a part', wide: true, body: host, actions: [{ label: 'Close' }] });
        partChange(host, { route: 'm/mail', id: d.id, text: d.body, ui, onUse: async (text) => { await api(`m/mail/drafts/${d.id}`, { method: 'PATCH', body: { body: text } }); toast('Changed. Approve and send asks again.', 'ok'); await load(); } });
      }
      function review(d) {
        const acts = [{ label: 'Delete', icon: 'delete', onClick: async () => { if (!(await ui.confirm('Delete this draft? Nothing was sent.', { ok: 'Delete', kind: 'stop' }))) return; try { await api(`m/mail/drafts/${d.id}`, { method: 'DELETE' }); toast('Draft deleted. Nothing was sent.', 'ok'); sel = null; load(); } catch (e) { toast(e.message, 'err'); } } },
          // a Sales or Calendar row is changed and sent again from the page that wrote it
          ...(['sales', 'calendar'].includes(d.source) ? [null, null] : [{ label: 'Edit', icon: 'edit', onClick: () => compose(d) }, { label: 'Change a part', icon: 'pen', onClick: () => changePart(d) }]),
          // a draft with no address cannot be sent: the button opens its edit box with the To field ready instead
          ['sales', 'calendar'].includes(d.source) ? null : !d.to ? { label: 'Add an address', kind: '', onClick: () => { setTimeout(() => compose(d, { focusTo: true }), 0); } } : { label: 'Approve and send', kind: '', onClick: () => { setTimeout(async () => { try { if (await confirmAndSend(ui, d.id)) { toast('Approved. Sending now.', 'ok'); setTimeout(load, 800); } } catch (e) { toast(e.message, 'err'); load(); } }, 0); } }];
        const [tools, main] = [acts.slice(0, 3), acts[3]];
        return h('div', { class: 'ml-rd' },
          h('div', { class: 'row ml-rh' }, back(), h('h3', { class: 'grow' }, d.subject), ...tools.filter(Boolean).map(a => ui.iconBtn(a.icon, a.label, { kind: 'sm', onClick: a.onClick }))),
          h('div', { class: 'ml-by' }, h('b', null, d.to || 'No address'), d.inReplyTo ? ui.chip('Reply', { kind: 'plain', icon: 'mail' }) : null, h('span', { class: 'grow' }), when(d.created)),
          d.note ? h('div', { class: 'sub' }, d.note) : null,
          h('div', { class: 'draft ml-pre ml-text' }, d.body),
          main ? h('div', { class: 'row ml-send' }, ui.safety(ASKS, 'slow', 'send'), h('span', { class: 'grow' }), btn([icon(d.to ? 'send' : 'add'), main.label], { kind: 'go', onClick: main.onClick })) : null);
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
      h('div', { class: 'row ml-wrap' }, h('span', { class: 'ml-mono' }, s.verificationUri), copy(s.verificationUri, 'address')),
      h('div', { class: 'row ml-wrap' }, h('span', { class: 'ml-mono ml-code' }, s.userCode), copy(s.userCode, 'code')),
      h('div', { class: 'row ml-wrap' }, count, h('span', { class: 'grow' }), btn('Cancel', { kind: 'ghost', onClick: async () => { try { s = (await api(`m/mail/accounts/microsoft/${s.id}/cancel`, { method: 'POST' })).signIn; } catch (x) { s = { state: 'cancelled', text: x.message }; } done(); } })),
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
  const inp = h('input', { type: 'text', value: c.server || c.suggested?.server || '', placeholder: 'for example mx.example.com' });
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
      ui.linkCss?.(...CSS);
      const s = await api('m/mail/state');
      const again = h('div');
      const signWord = { ok: 'signed in with Microsoft', again: 'sign in again', none: 'not signed in yet' };
      const redraw = () => settings.mail.render(el, ui);
      // one row per account: the address, the provider, one state, and where its mail goes when a send is approved
      const accts = s.accounts.map(a => ui.formItem({ icon: 'mail', name: a.email,
        fact: h('span', { class: 'fi-f ml-fact' }, `${s.providers[a.provider]?.label || 'Mailbox'}${a.signIn ? ' · ' + signWord[a.signIn] : ''}`, ui.safety(`Sends via ${a.smtp.host}`, 'slow', 'send')),
        status: ui.chip(a.senderCheck?.server ? 'Senders confirmed' : 'Senders not confirmed', { kind: a.senderCheck?.server ? 'live' : 'idle', dot: true }),
        actions: [a.signIn && a.signIn !== 'ok' ? btn('Sign in again', { kind: 'ghost sm', onClick: () => again.replaceChildren(microsoftBox(ui, { accountId: a.id }, (r) => { if (r.state === 'done') redraw(); })) }) : null,
          ui.iconBtn('shield', `Sender check for ${a.email}`, { kind: 'sm', onClick: () => senderCheck(ui, a, redraw) }),
          ui.iconBtn('check', `Test ${a.email}`, { kind: 'sm', onClick: async (e) => { const b = e.currentTarget; b.disabled = true; toast('Testing the sign-in…'); try { const r = await api(`m/mail/accounts/${a.id}/test`, { method: 'POST' }); toast(r.text, r.ok ? 'ok' : 'err'); } catch (x) { toast(x.message, 'err'); } finally { b.disabled = false; } } }),
          ui.iconBtn('delete', `Remove ${a.email}`, { kind: 'sm', onClick: async () => { if (await ui.confirm(`Remove ${a.email}?`, { ok: 'Remove', kind: 'stop' })) { try { await api(`m/mail/accounts/${a.id}`, { method: 'DELETE' }); toast(`${a.email} removed. Its kept mail stays on this PC.`, 'ok'); redraw(); } catch (x) { toast(x.message, 'err'); } } } })] }));
      const list = ui.card({ class: 'ss ml-ss' }, ui.formHead('mail', 'Mail accounts', { more: 'Passwords and sign-ins are kept in the desk\'s key store and never shown again. Gmail, Yahoo, iCloud, Zoho and other mailboxes use an app password. Outlook / Microsoft 365 uses Sign in with Microsoft.' }),
        ui.keep(ui.safety('In the key store · Never shown again', 'live', 'shield'), ui.safety(ASKS, 'slow', 'send')),
        ...(accts.length ? accts : [ui.empty('No account yet.', 'mail')]), again);
      const prov = h('select', { 'aria-label': 'Provider' }, Object.entries(s.providers).map(([k, p]) => h('option', { value: k }, p.label)));
      const inp = (type = 'text', v = '', label = '') => h('input', { type, value: v, 'aria-label': label });
      const email = inp('email', '', 'Mail address'); const name = inp('text', ui.state.settings?.ownerName || '', 'Your name on mail'); const pass = inp('password', '', 'App password');
      const smtp = inp('text', '', 'Sending server (SMTP)'); const sport = inp('number', '', 'Port'); const imap = inp('text', '', 'Reading server (IMAP)');
      const need = h('span', { class: 'sub' }); const noteHint = h('span');
      // Outlook / Microsoft 365: an Application (client) ID and Sign in with Microsoft instead of a password and servers
      const clientId = inp('text', ui.state.settings?.['mail.microsoftClientId'] || '', 'Application (client) ID');
      clientId.placeholder = 'for example 00001111-aaaa-2222-bbbb-3333cccc4444'; clientId.autocomplete = 'off'; clientId.spellcheck = false;
      const guide = h('details', null, h('summary', null, 'How to get an Application (client) ID, free'), h('ol', { class: 'sub' }, ...MS_GUIDE.map(t => h('li', null, t))), h('p', { class: 'sub' }, MS_ADMIN));
      const signBox = h('div');
      const signBtn = btn('Sign in with Microsoft', { onClick: () => signBox.replaceChildren(microsoftBox(ui, { email: email.value, name: name.value, clientId: clientId.value }, (r) => { if (r.state === 'done') redraw(); })) });
      const addBtn = btn([ui.icon('add'), 'Add account'], { onClick: async () => { try { const p = s.providers[prov.value]; await api('m/mail/accounts', { body: { provider: prov.value, email: email.value, name: name.value, password: pass.value, smtp: { host: smtp.value, port: Number(sport.value), tls: Number(sport.value) === 465 ? 'ssl' : 'starttls' }, imap: { host: imap.value, port: p.imap.port, tls: 'ssl' } } }); toast('Account added', 'ok'); redraw(); } catch (e) { toast(e.message, 'err'); } } });
      const field = (...x) => h('span', { class: 'field' }, ...x);
      const rCid = ui.formRow('Client ID', null, field(clientId)); const rPass = ui.formRow('App password', null, field(pass));
      const rSmtp = ui.formRow('Sending server', null, field(smtp, sport)); const rImap = ui.formRow('Reading server', null, field(imap));
      const msOnly = [rCid, guide, signBtn, signBox]; const pwOnly = [rPass, rSmtp, rImap, addBtn];
      const fill = () => { const p = s.providers[prov.value]; const m = prov.value === 'outlook'; smtp.value = p.smtp.host; sport.value = p.smtp.port; imap.value = p.imap.host; need.textContent = p.need || ''; noteHint.replaceChildren(ui.hint(p.note, { title: p.label })); for (const x of msOnly) x.hidden = m ? false : true; for (const x of pwOnly) x.hidden = m ? true : false; };
      prov.onchange = fill;
      const add = ui.card({ class: 'ss ml-ss' }, ui.formHead('add', 'Add an account', { tone: 'info' }),
        ui.formRow('Provider', null, field(prov), need, noteHint), ui.formRow('Mail address', null, field(email)), ui.formRow('Your name', null, field(name)), rCid, guide, rPass, rSmtp, rImap,
        h('div', { class: 'row' }, h('span', { class: 'grow' }), addBtn, signBtn), signBox);
      fill();
      el.replaceChildren(h('div', { class: 'stack mailss' }, list, add));
    },
  },
};
