// Settings › Channels: Telegram (your own phone talking to the desk), ntfy pushes to your own phone, the other channels.
const API = 'm/channels';
const CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];
const STATE_CHIP = { listening: ['Listening', 'live'], token_refused: ['Token not accepted', 'stop'], conflict: ['Busy elsewhere', 'stop'], unreachable: ['Retrying', 'slow'], offline: ['Offline', 'slow'], paused: ['Stopped by Panic', 'idle'], off: ['Paused', 'idle'], needs_token: ['No token', 'idle'], error: ['Stopped', 'stop'] };
const DRAFT_WORD = { waiting: ['Waiting for you', 'slow'], sent: ['Sent', 'live'], denied: ['Declined', 'idle'], failed: ['Not sent', 'stop'], 'not sent': ['Not sent', 'idle'] };

export const settings = {
  channels: { title: 'Channels and mail', async render(el, ui) {
    const { h, api, card, btn, toast, sw, fmt, empty, needs } = ui;
    ui.linkCss(...CSS);
    const row = ui.formRow; const field = (...k) => h('span', { class: 'field' }, ...k.filter(Boolean));
    const box = h('div', { class: 'stack' }); el.append(box);
    const post = async (p, body) => { try { const r = await api(`${API}${p}`, { body: body ?? {} }); return r; } catch (e) { toast(e, 'err'); return null; } };
    // a press that changes something says so only after the desk did it; a failure has already said why
    const done = async (p, body, words) => { const r = await post(p, body); if (r) toast(words, 'ok'); paint(); return r; };
    // a change that saves by itself answers back: a tick beside the field when the page stays as it is, a toast when it repaints
    const say = async (p, body) => { const r = await post(p, body); if (r) toast('Saved.', 'ok'); return r; };
    async function paint() {
      const [s, inbox, drafts] = await Promise.all([api(`${API}/status`), api(`${API}/inbox`), api(`${API}/drafts`)]);
      const t = s.telegram; const [cw, ck] = STATE_CHIP[t.state] || [t.state, 'idle'];
      const token = h('input', { type: 'password', placeholder: t.hasToken ? 'Paste a new one to replace it' : 'Bot token from @BotFather', 'aria-label': 'Bot token', autocomplete: 'off' });
      const agentMark = ui.savedMark();
      const agentSel = h('select', { 'aria-label': 'Who answers', onchange: (e) => agentMark.run(() => api(`${API}/telegram/settings`, { body: { agentId: e.target.value } }), { field: e.target, old: t.agentId }) }, ui.state.agents.map(a => h('option', { value: a.id, selected: a.id === t.agentId }, ui.agentLine ? ui.agentLine(a) : a.name)));
      const apiMark = ui.savedMark();
      const apiBase = h('input', { type: 'text', value: t.apiBase, 'aria-label': 'Telegram address', onchange: (e) => apiMark.run(() => api(`${API}/telegram/settings`, { body: { apiBase: e.target.value } }), { field: e.target, old: t.apiBase }) });
      const allowIn = h('input', { type: 'text', placeholder: 'Chat number', 'aria-label': 'Chat number' });
      const strangers = inbox.items.filter(i => !i.allowed);
      const n = s.ntfy; const jobsMark = ui.savedMark(), waitMark = ui.savedMark(), mailMark = ui.savedMark(), serverMark = ui.savedMark();
      box.replaceChildren(...[
        card({ class: 'ss ss-chan' }, ui.formHead('message', 'Telegram', { more: 'Talk to your desk from your phone. Anyone else who writes to your bot is listed below and never answered.',
          end: t.hasToken ? sw(t.enabled, 'Receive messages', async (on) => { await say('/telegram/settings', { enabled: on }); paint(); }) : null }),
          ui.keep(ui.safety('Only your own chat is answered', 'live', 'shield')),
          // the state once, as a chip; the desk's own line about it is the chip's hover text. With no token the row below asks for one.
          t.hasToken ? row('Status', null, field(Object.assign(ui.chip(cw, { kind: ck, dot: ck === 'live' }), t.line ? { title: t.line } : {}))) : null,
          row('Bot token', t.hasToken ? 'Saved in the key store.' : 'Make a bot with @BotFather in Telegram and paste its token.', field(t.hasToken ? ui.chip('Saved', { kind: 'live', icon: 'lock' }) : null, token,
            btn([ui.icon('save'), 'Save'], { kind: 'sm', onClick: async () => { if (!token.value.trim()) return needs(token, 'Type a token first.'); if (await post('/telegram/token', { token: token.value })) { toast('Token saved.', 'ok'); } paint(); } }),
            t.hasToken ? ui.iconBtn('refresh', 'Check again', { kind: 'sm', onClick: async () => { await post('/telegram/check'); paint(); } }) : null,
            t.hasToken ? ui.iconBtn('delete', 'Remove the bot token', { kind: 'sm danger', onClick: async () => { if (await ui.confirm('Remove the bot token?', { ok: 'Remove' })) await done('/telegram/token', { remove: true }, 'Token removed.'); } }) : null)),
          row('Your chats', t.allowed.length ? null : 'Send your bot a message from your phone; it shows below, then press "This is me".',
            field(t.allowed.length ? h('span', { class: 'ss-chats' }, ...t.allowed.flatMap(c => [ui.chip(`chat ${c}`, { kind: 'plain' }), ui.iconBtn('close', `Remove ${c}`, { kind: 'sm', onClick: () => done('/telegram/allow', { chatId: c, allow: false }, 'Chat removed.') })])) : h('span', { class: 'val' }, 'None yet'),
              allowIn, btn([ui.icon('check'), 'Allow'], { kind: 'ghost sm', onClick: async () => { if (!allowIn.value.trim()) return needs(allowIn, 'Type the chat number first.'); if (await post('/telegram/allow', { chatId: allowIn.value.trim() })) toast('Chat allowed.', 'ok'); paint(); } }))),
          row('Who answers', null, field(agentSel, agentMark)),
          row('Telegram address', 'Leave as it is unless you run your own Bot API server.', field(apiBase, apiMark))),
        card({ class: 'ss ss-chan' }, ui.formHead('inbox', 'Messages received', { tone: 'info', end: strangers.length ? btn([ui.icon('delete'), 'Clear unknown'], { kind: 'ghost sm', title: 'Clear the unknown ones', onClick: () => done('/inbox/clear', {}, 'Cleared.') }) : null }),
          strangers.length ? ui.keep(ui.safety('Unknown chats are never answered or read', 'live', 'shield')) : null,
          h('div', { class: 'ss-list' }, ...(inbox.items.length ? inbox.items.slice(0, 20).map(i => i.allowed
            ? ui.formItem({ icon: 'user', name: i.firstLine, fact: `You${i.label ? ' · answered by ' + i.label : ''}`, status: ui.chip(i.status, { kind: 'plain' }), time: fmt.when(i.at) })
            : ui.formItem({ icon: 'warning', name: i.sender, fact: `"${i.firstLine}"`, status: ui.chip('Not on your list', { kind: 'slow' }), time: fmt.when(i.at), title: `chat ${i.chatId} · not answered, not read by any agent`,
              actions: [btn([ui.icon('check'), 'This is me'], { kind: 'ghost sm', onClick: async () => { if (await ui.confirm(`Allow chat ${i.chatId}? Its messages will be answered by your desk. Only do this for your own Telegram account.`, { ok: 'Allow' })) await done('/telegram/allow', { chatId: i.chatId }, 'Chat allowed.'); } })] }))
            : [empty('No messages yet', 'inbox')]))),
        card({ class: 'ss ss-chan' }, ui.formHead('send', 'Messages to people', { tone: 'slow', more: 'Agents can draft a Telegram message to someone else.' }),
          ui.keep(ui.safety('Goes out only after you approve it', 'slow', 'send')),
          h('div', { class: 'ss-list' }, ...(drafts.items.length ? drafts.items.slice(0, 20).map(d => { const [w, k] = DRAFT_WORD[d.status] || [d.status, 'plain']; return ui.formItem({ icon: 'message', name: `${d.channelName} to ${d.toName || d.to}`, fact: `"${d.text.slice(0, 120)}"${d.note ? ' · ' + d.note : ''}`, status: ui.chip(w, { kind: k }), time: fmt.when(d.created),
            actions: [d.status === 'waiting' ? btn([ui.icon('wait'), 'Review'], { kind: 'ghost sm', onClick: () => ui.openApprovals() }) : null,
              ['not sent', 'denied', 'failed'].includes(d.status) ? ui.iconBtn('retry', 'Ask again', { kind: 'sm', onClick: () => done(`/drafts/${d.id}/again`, {}, 'Asked again. It waits for your approval.') }) : null,
              d.status !== 'waiting' ? ui.iconBtn('close', 'Discard', { kind: 'sm', onClick: () => done(`/drafts/${d.id}/discard`, {}, 'Discarded.') }) : null] }); }) : [empty('No drafts', 'send')]))),
        card({ class: 'ss ss-chan' }, ui.formHead('bell', 'Phone pushes', { tone: 'info', more: 'A short push to your own phone (ntfy) when a job finishes or something waits for you. Install the ntfy app and subscribe to your topic.',
          end: sw(n.on, 'Phone pushes', async (on) => { await say('/ntfy', { on }); paint(); }) }),
          ui.keep(ui.safety('Anyone with the topic can read pushes', 'slow', 'eye')),
          row('Your topic', null, field(n.topic ? h('span', { class: 'val ss-mono' }, n.topic) : h('span', { class: 'val' }, 'Made when you switch pushes on'),
            n.topic ? btn([ui.icon('refresh'), 'New topic'], { kind: 'ghost sm', onClick: async () => { if (await ui.confirm('Make a new topic? Your phone has to subscribe again.', { ok: 'New topic' })) await done('/ntfy', { newTopic: true }, 'New topic made. Subscribe to it on your phone.'); } }) : null)),
          row('Server', 'ntfy.sh, or your own.', field(h('input', { type: 'text', value: n.server, 'aria-label': 'Server', onchange: (e) => serverMark.run(() => api(`${API}/ntfy`, { body: { server: e.target.value } }), { field: e.target, old: n.server }) }), serverMark)),
          row('When a job finishes', null, field(sw(n.jobs, 'Jobs', (on) => jobsMark.run(() => api(`${API}/ntfy`, { body: { jobs: on } }))), jobsMark)),
          row('When something waits', null, field(sw(n.waiting, 'Waiting', (on) => waitMark.run(() => api(`${API}/ntfy`, { body: { waiting: on } }))), waitMark)),
          row('When an important mail comes', 'Sender, stage, one line. A tap opens your phone page.', field(sw(n.important !== false, 'Important mail', (on) => mailMark.run(() => api(`${API}/ntfy`, { body: { important: on } }))), mailMark)),
          h('div', { class: 'ss-foot' }, h('span', { class: 'grow' }), btn([ui.icon('send'), 'Send a test'], { kind: 'ghost sm', title: 'Send a test push', disabled: !n.topic, onClick: async () => { const r = await post('/ntfy/test'); if (r) toast(r.ok ? 'Sent to your topic.' : r.error, r.ok ? 'ok' : 'err'); } }))),
      ].filter(Boolean));
    }
    await paint();
    ui.on('channel', () => paint().catch(() => {}));
  } },
};
