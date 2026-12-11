// Social (template: board): write a post (or let the model write it), rewrite it per network, change a part, approve each
// post. Four lanes: Drafts, Waiting, Approved, Posted. The look is ./ui.css, every page rule under #view.socialv and the
// Social accounts section's rules under .socialss. A post's text is shown as it is; the desk's own words stay few.
const API = 'm/social';
const CSS = ['social-look-css', '/modules/social/ui.css'];
const FORM_CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];   // the shared look of module settings sections
const ASKS = 'Asks first';
const LANES = [['draft', 'Drafts', 'edit'], ['waiting', 'Waiting', 'wait'], ['approved', 'Approved', 'check'], ['posted', 'Posted', 'send']];
const laneOf = (s) => s === 'declined' || s === 'failed' ? 'draft' : s;
const STATUS_CHIP = { declined: ['Declined', 'idle'], failed: ['Not posted', 'stop'] };

export const pages = {
  social: { title: 'Social', async render(view, ui, route) {
    const { h, api, btn, toast, fmt, icon } = ui;
    ui.linkCss?.(...CSS);
    view.classList.add('socialv');
    // #/social/drafts/<id> (Home's feed) marks that post and brings it into sight
    let want = route?.parts?.[0] === 'drafts' && route.parts[1] ? route.parts[1] : null;
    let nets = []; let drafts = [];
    const netSel = h('select', { 'aria-label': 'Network' });
    const brief = h('textarea', { class: 'sc-brief', rows: 5, placeholder: 'What is the post about?', 'aria-label': 'What the post is about, or the post itself' });
    const link = h('input', { type: 'text', placeholder: 'Link (optional)', 'aria-label': 'Link (optional)' });
    const status = h('span', { class: 'sub sc-said', role: 'status' });
    const board = h('div', { class: 'sc-board' });
    const busy = async (b, fn) => { b.disabled = true; try { await fn(); } catch (e) { toast(e.message, 'err'); } finally { b.disabled = false; } };
    const writeBtn = btn([icon('spark'), 'Write'], { kind: 'go', title: 'Write it with the model', onClick: () => !brief.value.trim() ? ui.needs(brief, 'Say what the post is about first.') : busy(writeBtn, async () => { const d = await api(`${API}/drafts/write`, { body: { network: netSel.value, brief: brief.value, link: link.value || undefined } }); status.textContent = `By ${d.label}${d.cut ? ' · cut to fit' : ''}`; await load(); }) });
    const saveBtn = btn([icon('save'), 'Save'], { kind: 'ghost', title: 'Save as typed', onClick: () => !brief.value.trim() ? ui.needs(brief, 'A post needs some text.') : busy(saveBtn, async () => { await api(`${API}/drafts`, { body: { network: netSel.value, text: brief.value, link: link.value || undefined } }); brief.value = ''; status.textContent = 'Saved.'; await load(); }) });
    view.replaceChildren(
      h('div', { class: 'phead sc-head' }, h('div', { class: 't' }, h('h2', { class: 'ptitle' }, ui.label?.('social', 'Social') || 'Social')),
        h('div', { class: 'row sc-hr' }, ui.safety('Each post asks first', 'slow', 'send'), ui.iconBtn('settings', 'Social accounts', { onClick: () => ui.go('settings', 'social') }))),
      h('div', { class: 'sc-two' },
        h('div', { class: 'sc-new' }, h('div', { class: 'row sc-nh' }, h('h3', null, 'New post'), ui.hint('Say what the post is about and press Write; the model writes it for the network you pick. Or type the post and press Save. For example: we opened a repair desk in Lagos; walk-ins welcome.', { title: 'New post' })),
          netSel, brief, link, h('div', { class: 'row sc-go' }, writeBtn, saveBtn), status),
        board));

    // ---- one post: network, time, the text as it is, its length, then the tools and the send step ----
    const rewrite = (d) => { const m = ui.modal({ title: 'Rewrite for', body: h('div', { class: 'row sc-nets' }, nets.filter(n => n.id !== d.network).map(n => btn(n.name, { kind: 'ghost sm', onClick: async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { const r = await api(`${API}/drafts/${d.id}/rewrite`, { body: { network: n.id } }); toast(`Rewritten for ${r.networkName} by ${r.label}`, 'ok'); m.close(); await load(); } catch (x) { toast(x.message, 'err'); b.disabled = false; }
    } }))), actions: [{ label: 'Close' }] }); };
    const approve = async (d) => {
      const ok = await ui.confirm(h('div', { class: 'stack' }, h('div', { class: 'draft sc-pre sc-long' }, d.text), ui.safety(d.connected ? `Posts from your ${d.networkName} account` : 'You post it yourself', 'slow', 'send')), { title: `Post this to ${d.networkName}?`, ok: d.connected ? 'Approve and post' : 'Approve' });
      if (!ok) return;
      try { const r = await api(`${API}/drafts/${d.id}/approve`, { method: 'POST' }); if (r.approvalId) await ui.decide(r.approvalId, 'approve'); setTimeout(load, 400); } catch (e) { toast(e.message, 'err'); }
    };
    // a change to a waiting post withdraws its ask first (the server does it); Approve then asks again
    const saved = (d) => toast(d.status === 'waiting' ? 'Changed. The open ask is withdrawn; approve it again.' : 'Changed.', 'ok');
    const edit = async (d) => { const t = await ui.ask(`Edit the ${d.networkName} post`, { value: d.text, multiline: true }); if (t == null) return; try { await api(`${API}/drafts/${d.id}/edit`, { body: { text: t } }); saved(d); await load(); } catch (e) { toast(e.message, 'err'); } };
    /** "Change a part": select a span of the post, say what to change; "Use this" saves through /edit. */
    async function changePart(d) {
      const { partChange } = await import('/ui/part-change.js');
      const host = h('div');
      ui.modal({ title: 'Change a part', wide: true, body: host, actions: [{ label: 'Close' }] });
      partChange(host, { route: API, id: d.id, text: d.text, ui, onUse: async (text) => { await api(`${API}/drafts/${d.id}/edit`, { body: { text } }); saved(d); await load(); } });
    }
    const copy = async (d) => { try { await navigator.clipboard.writeText(d.text); toast('Copied.', 'ok'); } catch { toast('The browser did not allow copying. Select the text instead.', 'err'); } };
    const discard = async (d) => { if (await ui.confirm('Discard this draft? Nothing was posted.', { ok: 'Discard', kind: 'stop' })) { try { await api(`${API}/drafts/${d.id}/discard`, { method: 'POST' }); load(); } catch (e) { toast(e.message, 'err'); } } };
    const postCard = (d) => {
      const over = d.chars > d.limit; const open = ['draft', 'declined', 'failed'].includes(d.status); const sc = STATUS_CHIP[d.status];
      const tools = [open || d.status === 'waiting' ? ui.iconBtn('edit', 'Edit', { kind: 'sm', onClick: () => edit(d) }) : null,
        open || d.status === 'waiting' ? ui.iconBtn('pen', 'Change a part', { kind: 'sm', onClick: () => changePart(d) }) : null,
        open ? ui.iconBtn('change', 'Rewrite for another network', { kind: 'sm', onClick: () => rewrite(d) }) : null,
        d.status !== 'waiting' && d.status !== 'posted' ? ui.iconBtn('delete', 'Discard', { kind: 'sm', onClick: () => discard(d) }) : null].filter(Boolean);
      const main = open ? btn([icon('send'), d.connected ? 'Post' : 'Approve'], { kind: 'go sm', title: d.connected ? 'Approve and post' : 'Approve, then post it yourself', onClick: () => approve(d) })
        : d.status === 'waiting' ? btn([icon('eye'), 'Review'], { kind: 'sm', onClick: () => ui.openApprovals() }) : null;
      return h('article', { class: 'sc-card' + (want === d.id ? ' cur' : ''), 'data-id': d.id },
        h('div', { class: 'row sc-ch' }, ui.chip(d.networkName, { kind: d.status === 'posted' ? 'live' : d.status === 'waiting' ? 'slow' : 'plain', dot: true }), sc ? ui.chip(sc[0], { kind: sc[1] }) : null, h('span', { class: 'grow' }), h('span', { class: 'sc-w' }, fmt.when(d.updated))),
        h('div', { class: 'draft sc-pre sc-text' }, d.text),
        h('div', { class: 'row sc-meta' }, h('span', { class: 'sc-n' + (over ? ' over' : ''), title: d.label ? `Written by ${d.label}` : 'Typed by you' }, `${d.chars}/${d.limit}`), over ? ui.chip('Too long', { kind: 'slow' }) : null, h('span', { class: 'grow' }), tools.length ? h('span', { class: 'sc-tools' }, ...tools) : null),
        d.note ? h('div', { class: 'sub sc-note' }, d.note) : null,
        d.postedUrl ? h('a', { class: 'sc-link', href: d.postedUrl, target: '_blank', rel: 'noopener noreferrer' }, icon('open'), 'Open the post') : null,
        main ? h('div', { class: 'row sc-send' }, ui.safety(ASKS, 'slow', 'send'), h('span', { class: 'grow' }), main) : null,
        d.status === 'approved' ? h('div', { class: 'row sc-send' }, ui.iconBtn('copy', 'Copy text', { kind: 'sm', onClick: () => copy(d) }),
          h('a', { class: 'ib sm', href: d.openUrl, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Open ${d.networkName}`, title: `Open ${d.networkName}` }, icon('open')), h('span', { class: 'grow' }),
          btn([icon('check'), 'I posted it'], { kind: 'ghost sm', onClick: async () => { try { await api(`${API}/drafts/${d.id}/mark-posted`, { method: 'POST' }); load(); } catch (e) { toast(e.message, 'err'); } } })) : null);
    };
    const paint = () => {
      board.replaceChildren(...LANES.map(([id, title, ic]) => { const items = drafts.filter(d => laneOf(d.status) === id);
        return h('section', { class: 'sc-lane', 'aria-label': title }, h('header', null, icon(ic), h('span', null, title), ui.count?.(items.length) || null), ...(items.length ? items.map(postCard) : [h('p', { class: 'sc-none' }, id === 'draft' ? 'No drafts yet.' : 'Nothing here.')])); }));
      if (want) { const c = board.querySelector('.sc-card.cur'); if (c) { try { c.scrollIntoView({ block: 'nearest' }); } catch {} } want = null; }
    };
    async function load() { try { drafts = (await api(`${API}/drafts`)).items; paint(); } catch (e) { toast(e.message, 'err'); } }
    nets = (await api(`${API}/networks`)).networks;
    netSel.replaceChildren(...nets.map(n => h('option', { value: n.id, title: `Up to ${n.limit} characters` }, n.name)));
    await load();
    ui.on('social', () => load()); ui.on('approval', () => setTimeout(load, 300));
  } },
};

export const settings = {
  social: { title: 'Social accounts', async render(el, ui) {
    const { h, api, btn, toast } = ui;
    ui.linkCss?.(...CSS); ui.linkCss?.(...FORM_CSS);
    const box = h('div', { class: 'stack socialss' }); el.append(box);
    const field = (...k) => h('span', { class: 'field sc-f' }, ...k.filter(Boolean));
    const paint = (list) => box.replaceChildren(
      ui.card({ class: 'ss' }, ui.formHead('share', 'Posting from the desk', { more: 'Each post still waits for your approval. Keys are kept in the desk’s key store and never shown again.' }),
        ui.keep(ui.safety('Each post asks first', 'slow', 'send'), ui.safety('In the key store · Never shown again', 'live', 'shield')),
        ...list.filter(n => n.connectable).map(n => {
          const inputs = n.fields.map(f => h('input', { type: /secret|password|token/i.test(f.key) ? 'password' : 'text', placeholder: f.label, 'aria-label': f.label, 'data-k': f.key, autocomplete: 'off' }));
          return h('div', { class: 'sc-acct' },
            ui.formItem({ icon: 'key', name: n.name, fact: h('span', { class: 'fi-f sc-fact' }, ui.hint(n.help, { title: n.name })), status: ui.chip(n.connected ? 'Connected' : 'Not connected', { kind: n.connected ? 'live' : 'idle', dot: true }),
              actions: [n.connected ? ui.iconBtn('close', `Disconnect ${n.name}`, { kind: 'sm', onClick: async () => { try { await api(`${API}/connect/${n.id}`, { body: { disconnect: true } }); toast(`${n.name} disconnected.`, 'ok'); } catch (e) { toast(e.message, 'err'); } reload(); } }) : null] }),
            h('div', { class: 'sc-keys' }, field(...inputs, btn([ui.icon('plug'), 'Connect'], { kind: 'sm', onClick: async () => { const b = {}; inputs.forEach(i => { if (i.value.trim()) b[i.dataset.k] = i.value.trim(); }); try { const r = await api(`${API}/connect/${n.id}`, { body: b }); toast(r.connected ? `${n.name} keys saved. The first approved post uses them.` : 'Some keys are still missing.', r.connected ? 'ok' : 'err'); reload(); } catch (e) { toast(e.message, 'err'); } } }))));
        })),
      ui.card({ class: 'ss' }, ui.formHead('copy', 'You post these', { tone: 'info', more: 'Approve the draft, then Copy text and Open the site.' }),
        ...list.filter(n => !n.connectable).map(n => ui.formItem({ icon: 'share', name: n.name, fact: `Up to ${n.limit} characters`, status: ui.chip('Copy and post', { kind: 'plain', icon: 'copy' }) }))));
    const reload = async () => paint((await api(`${API}/networks`)).networks);
    await reload();
  } },
};
