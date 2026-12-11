// Settings › Page reading: optional reading services for pages the desk's own read found empty.
const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
const CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];

/** The one press: read a page built in the browser in the desk's browser. Hidden while the read is Held; a human check is
 *  handed to the person with a link to open the page themselves. after(r) gets the route's answer. */
export function renderedButton(ui, url, after) {
  const b = ui.btn([ui.icon('window'), "Read in the desk's browser"], { kind: 'ghost sm', 'data-apd': 'read-rendered' });
  b.hidden = true;
  ui.api('m/search/read-rendered').then((r) => { b.hidden = !r?.open; }).catch(() => {});
  b.onclick = async () => {
    b.disabled = true;
    let r; try { r = await ui.api('m/search/read-rendered', { body: { url } }); } catch (e) { r = { ...(e.data || {}), error: ui.plainError(e) }; }
    b.hidden = true; after(r);
  };
  return b;
}
const openLink = (ui, url) => ui.h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'ib sm', 'aria-label': 'Open the page yourself', title: 'Open the page yourself' }, ui.icon('open'));
/** What the press gave, in one line: the page read (the next ask can use it), or why not. */
export function renderedLine(ui, r, url) {
  if (r?.ok) return [ui.icon('check'), ` ${r.title} · ${plural(r.words, 'word')}. Ask again to use it.`];
  return [r?.code === 'blocked' ? ui.icon('user') : ui.icon('warning'), ' ' + (r?.error || 'Not read.'), ' ', openLink(ui, url)];
}

// the press opens the address the agent chose: shown as host and path (the query cut), as the browser's own ask shows it
const shortAddress = (u) => { try { const x = new URL(u); return (x.hostname + x.pathname).replace(/\/$/, '').slice(0, 80); } catch { return String(u || '').slice(0, 80); } };
// A chat card: the page an agent could not read because it is built in the browser.
export const chatCards = {
  'search.page': (c, ui) => {
    const { h } = ui; const url = String(c.url || '');
    const said = h('span', { class: 'sub', role: 'status' });
    const b = renderedButton(ui, url, (r) => said.replaceChildren(...renderedLine(ui, r, url)));
    return h('div', { class: 'card', 'data-apd': 'page-not-read' }, h('div', { class: 'line' },
      h('div', { title: url }, ui.icon('globe'), ' ', shortAddress(url) || c.host), b, said));
  },
};
export const settings = {
  reading: { title: 'Page reading', async render(el, ui) {
    const { h, api, card, btn, sw, toast, empty } = ui;
    ui.linkCss(...CSS);
    const row = ui.formRow; const field = (...k) => h('span', { class: 'field' }, ...k.filter(Boolean));
    const box = h('div'), capBox = h('div'), tryBox = h('div');
    const act = async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok, 'ok'); await paint(); return r; } catch (e) { toast(e, 'err'); return false; } };
    const pw = (ph, label) => h('input', { type: 'password', placeholder: ph, 'aria-label': label, autocomplete: 'new-password' });
    // the desk's own words about what a service sees, behind the card's "i"; the short line stays in sight on each service
    let notice = '';
    const head = () => ui.formHead('globe', 'Reading services', { more: notice || null });

    const service = (s) => {
      const key = pw(s.hasKey ? 'Replace the key' : 'Paste the key', `${s.label} key`);
      const saveKey = s.keyFrom === 'here'
        ? () => api('m/search/readers', { body: { id: s.id, key: key.value, on: true } })
        : () => api('keys/services/' + s.id, { body: { value: key.value } }).then(() => api('m/search/readers', { body: { id: s.id, on: true } }));
      // the key's state as one chip beside its label; where the key comes from is the chip's hover text
      const keyFact = ui.chip(s.hasKey ? (s.keyFrom === 'here' ? 'Key added' : 'From Keys and logins') : 'No key', { kind: s.hasKey ? 'live' : 'idle' });
      if (s.hasKey && s.keyFrom !== 'here') keyFact.title = 'Uses the Jina key in Keys and logins';
      return h('div', { class: 'ss-svc', 'data-reader': s.id },
        h('div', { class: 'line' }, h('div', { class: 'lk' }, h('b', null, s.label), s.robots ? ui.hint(s.robots, { title: s.label }) : null),
          field(s.switchedOn && !s.on ? ui.chip('Needs a key or its keyless tier', { kind: 'slow' }) : null, h('span', { class: 'val' }, `${plural(s.usedToday, 'page')} today`),
            sw(s.switchedOn, `Use ${s.label}`, (on) => act(() => api('m/search/readers', { body: { id: s.id, on } }))))),
        ui.keep(ui.safety(`${s.label} sees each page address sent`, 'slow', 'eye')),
        h('div', { class: 'line wrap' }, h('div', { class: 'lk' }, h('b', null, 'Key'), keyFact),
          field(key, btn([ui.icon('save'), 'Save'], { kind: 'ghost sm', onClick: () => key.value.trim() ? act(saveKey, `${s.label} key saved`) : ui.needs(key, 'Paste the key first.') }),
            s.hasKey && s.keyFrom === 'here' ? ui.iconBtn('delete', `Remove the ${s.label} key`, { kind: 'sm', onClick: () => act(() => api('m/search/readers', { body: { id: s.id, removeKey: true } }), 'Key removed') }) : null,
            btn([ui.icon('play'), 'Test'], { kind: 'ghost sm', onClick: async () => { try { const r = await api('m/search/readers/test', { body: { id: s.id } }); toast(r.ok ? r.note : r.error, r.ok ? 'ok' : 'err'); await paint(); } catch (e) { toast(e.message, 'err'); } } }),
            h('a', { href: s.signup, target: '_blank', rel: 'noopener noreferrer', class: 'ib sm', 'aria-label': `Get a ${s.label} key`, title: `Get a ${s.label} key` }, ui.icon('link')))),
        s.keylessLine ? row('Without a key', s.keylessLine, sw(s.keyless, `${s.label} without a key`, (on) => act(() => api('m/search/readers', { body: { id: s.id, keyless: on } })))) : null);
    };

    const paint = async () => {
      let d; try { d = await api('m/search/readers'); } catch (e) { box.replaceChildren(empty(ui.plainError(e), 'warning')); return; }
      notice = d.notice; servicesCard.firstChild.replaceWith(head());
      box.replaceChildren(...d.services.map(service));
      const cap = h('input', { type: 'number', min: 1, max: 1000, value: d.cap, 'aria-label': 'Daily cap' });
      capBox.replaceChildren(row('Daily cap', 'Pages each service may read in one day. The count starts again at midnight in your time zone.', field(cap,
        btn([ui.icon('save'), 'Save'], { kind: 'ghost sm', onClick: async () => {
          // a cap the desk cannot keep is refused beside the box, and the cap in use stays in it
          const n = Number(cap.value);
          if (cap.value.trim() === '' || !(n >= 1 && n <= 1000)) { cap.value = String(d.cap); return ui.needs(cap, 'Type a number from 1 to 1000.'); }
          try { await api('m/search/readers/cap', { body: { cap: n } }); } catch (e) { cap.value = String(d.cap); return ui.needs(cap, ui.plainError(e)); }
          toast('Cap saved', 'ok'); await paint();
        } }))));
    };

    // Try a page: read it the desk's own way; when that comes back empty, offer "Read with <service>".
    const addr = h('input', { type: 'url', placeholder: 'https://', autocomplete: 'off', 'aria-label': 'Address of a page' });
    const out = h('div', { class: 'ss-sub', role: 'status' });
    const show = (r) => { out.replaceChildren(r.error ? r.error : `Read "${r.title}"${r.through ? '' : ' the desk\'s own way'}. ${plural(r.text.length, 'character')}.`); };
    const readIt = async (withId) => {
      if (!addr.value.trim()) return ui.needs(addr, 'Type the address of a page first.');
      out.textContent = 'Reading…';
      let r; try { r = await api('m/search/read?url=' + encodeURIComponent(addr.value.trim()) + (withId ? '&with=' + encodeURIComponent(withId) : '')); } catch (e) { r = e.data?.error ? { ...e.data, error: ui.plainError(e) } : { error: ui.plainError(e) }; }
      show(r);
      for (const s of r.readWith || []) out.append(' ', btn(`Read with ${s.label}`, { kind: 'ghost sm', onClick: () => readIt(s.id) }));
      const u = addr.value.trim(); if (r.browserBuilt) out.append(' ', renderedButton(ui, u, (x) => out.replaceChildren(...renderedLine(ui, x, u))));
      if (withId) await paint();
    };
    tryBox.replaceChildren(row('Address', 'Read the desk\'s own way first. If it comes back empty, a button offers each service that is on.', field(addr, btn([ui.icon('globe'), 'Read'], { kind: 'ghost sm', onClick: () => readIt(null) }))), out);

    const servicesCard = card({ class: 'ss ss-read' }, head(), ui.keep(ui.safety('A service may charge or count it', 'slow', 'coins')), box, capBox);
    el.append(servicesCard, card({ class: 'ss ss-read' }, ui.formHead('search', 'Try a page', { tone: 'info' }), tryBox));
    await paint();
    ui.on('models', paint);
  } },
};
