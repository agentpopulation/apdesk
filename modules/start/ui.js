// Get more from your desk: what you can add when you want, as short rows grouped by what you get. Each row: an icon, a
// name, at most 10 words of what it adds, its signs (cost, what leaves this PC, size), at most one state and one main
// action; the longer sentences (without it, with it, how) are behind the row's "i". This page never takes or shows a
// key, and never adds, downloads or switches on anything by itself. Its look is in ui.css, every rule under .gmv.
import { faces } from '/modules/start/ui-rows.js';
import { useFound, tryModel } from '/modules/start/ui-found.js';

function css() {
  if (document.getElementById('start-css')) return;
  document.head.append(Object.assign(document.createElement('link'), { id: 'start-css', rel: 'stylesheet', href: '/modules/start/ui.css' }));
}
const TITLE = 'Add more';

export const pages = {
  start: {
    title: TITLE,
    async render(el, ui) {
      css();
      const { h } = ui;
      el.classList.add('scroll', 'gm', 'gmv');
      const said = h('p', { class: 'gmv-said', role: 'status', 'aria-live': 'polite', 'data-apd': 'gm-said' });
      const tell = (text) => { said.textContent = text; };
      // the page title in at most 3 words (the place keeps its full name in the menu)
      const head = (count = null) => h('div', { class: 'phead gmv-head' }, h('h2', { class: 'ptitle', title: TITLE }, 'Add more'), count);
      el.replaceChildren(head(), ui.spinner());

      // ----- what the page reads: the set-up facts, the kit and what was found; the plans and the space once; the key list
      // only when a held key must be told apart and the kit route does not say it; the folder only when its sheet opens
      const st = { paid: ui.state.settings?.['spend.paidModels'] === true, more: false, f: null, kit: null, keys: undefined, found: null, plans: undefined, space: undefined, folder: undefined };
      const models = typeof ui.moduleOn === 'function' ? ui.moduleOn('models') : true;
      // the Models module's own plan signs (the stated limit in the Providers tab's words); without the module, none
      const P = models ? await import('/modules/models/ui-plans.js').catch(() => null) : null;
      const kitHas = (id) => ((st.kit?.rows || []).find((x) => x.id === 'online')?.providers || []).some((x) => x.id === id && x.keys > 0);
      const needKeys = () => models && !st.paid && (st.f?.providers || []).some((p) => p.added && p.id !== 'openrouter' && !kitHas(p.id));
      const keysOf = (v) => (v.providers || []).map((p) => ({ id: p.id, tier: p.tier, keys: (p.keys || []).map((k) => ({ id: k.id, enabled: k.enabled, tier: k.tier, baseUrl: k.baseUrl, ...(typeof k.held === 'boolean' ? { held: k.held } : {}) })) }));
      async function readKeys(fresh) {
        if (!needKeys() || (!fresh && st.keys !== undefined)) return false;
        st.keys = await ui.api('m/models/providers').then(keysOf).catch(() => null);
        return true;
      }
      async function read({ facts = true, kit = true, found = true, keys = false } = {}) {
        const once = (k, ask) => st[k] === undefined ? ask().then((v) => { st[k] = v; }) : null;   // ask is called only when not read yet
        await Promise.all([
          facts ? ui.api('m/start/state').then((v) => { st.f = v; }) : null,
          kit ? ui.api('local-engine/kit').then((v) => { st.kit = v; }).catch(() => { st.kit = null; }) : null,
          found ? ui.api('m/start/found').then((v) => { st.found = v; }).catch(() => { st.found = null; }) : null,
          once('plans', () => models ? ui.api('m/models/categories').then((v) => v.plans || null).catch(() => null) : Promise.resolve(null)),
          once('space', () => ui.api('space-use').catch(() => null)),
        ].filter(Boolean));
        await readKeys(keys);
      }

      // ----- the signs
      const day = (iso) => ui.fmt.day ? ui.fmt.day(iso) : ui.fmt.date(iso);
      const dayLong = (iso) => ui.fmt.day ? ui.fmt.day(iso, { long: true }) : ui.fmt.date(iso);
      const markEl = (m) => {
        if (m.kind === 'cost') return ui.safety(m.text, 'slow', 'coins');
        const e = ui.mark(m.kind, m.text); if (e && m.title) { e.title = m.title; e.setAttribute('role', 'img'); e.setAttribute('aria-label', m.title); } return e;
      };
      const gb = (s) => String(s).replace(/ GB$/, ' gigabytes').replace(/ MB$/, ' megabytes');
      const signEl = (s) => {
        switch (s.t) {
          case 'cost': return ui.cost({ free: true });
          // a search service's own free note: the cost sign's look, the whole note as its spoken name
          case 'free': { const c = ui.chip(s.text, { kind: 'plain', icon: 'coins' }); c.dataset.cost = 'free'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Free plan: ${s.title}`); c.title = s.title; return c; }
          case 'limit': return P?.limitOf?.(ui, s.plan)?.el || null;
          case 'term': return ui.safety(s.text, 'slow', 'eye');
          case 'paid': return ui.chip('Paid', { kind: 'slow', icon: 'coins' });
          case 'mark': return markEl(s);
          case 'name': return !s.text ? null : s.label ? h('span', { class: 'gmv-pick' }, h('span', { class: 'gmv-pl' }, s.label), h('span', { class: 'gmv-mono' }, s.text)) : h('span', { class: 'gmv-mono' }, s.text);
          case 'size': return ui.num(s.text, { icon: 'download', label: `Download ${gb(s.text)}` });
          case 'fit': return ui.fit({ state: s.pick.fit, needGb: s.pick.needGb, roomGb: s.room, fastGb: s.fastGb, seconds: s.pick.seconds, timed: s.pick.timed });
          case 'covered': return ui.covered(s.kind);
          case 'used': { const t = (s.more ? 'at least ' : '') + ui.fmt.bytes(s.bytes); return ui.num(t, { icon: 'drive', unit: 'used', label: `AP Desk uses ${t} on this PC${s.whole ? '' : ' for you'}` }); }
          default: return null;
        }
      };
      /** One state: a state word (with its day on the face), the not-tried sign, or what covers it. */
      const stateEl = (x, name) => {
        if (!x) return null;
        if (x.untried) return ui.untried(x.untried, { label: x.label });
        if (x.covered) return ui.covered(x.covered);
        if (x.plain) { const c = ui.chip(x.plain, { kind: 'idle', icon: 'check' }); c.setAttribute('role', 'img'); c.setAttribute('aria-label', x.label || x.plain); c.title = x.label || x.plain; return c; }
        const c = ui.stateSign(x.word); if (!c) return null;
        const full = `${name}: ${x.word}${x.said ? ', ' + x.said : ''}${x.at ? ' ' + dayLong(x.at) : x.days ? ` in the last ${x.days} days` : ''}`;
        if (x.at) c.append(h('span', { class: 'gmv-day' }, ' · ' + day(x.at)));
        c.setAttribute('role', 'img'); c.setAttribute('aria-label', full); c.title = full;
        return c;
      };

      // ----- the actions: each sends what it sent before
      const ICON = { 'Add key': 'key', 'Open keys': 'key', 'Try it': 'play', 'Use models': 'check', 'Your kit': 'kit', 'Local models': 'chip', 'Find models': 'download', 'All kinds': 'grid',
        'Add mailbox': 'mail', 'Open Mail': 'mail', 'Switch on': 'switch', 'Open Voice': 'mic', 'Open Channels': 'bell', 'Open Outside tools': 'plug', 'Open company': 'company', 'Open space': 'drive' };
      const actBtn = (a, row, { main = true, say = tell, tip = null } = {}) => {
        if (!a) return null;
        const name = (row ? `${a.label}: ${row}` : a.label) + (a.said ? ` (${a.said})` : '');
        const b = ui.btn([ui.icon(ICON[a.label] || 'open'), h('span', { class: 'gmv-bt' }, a.label)], { kind: 'ghost sm', 'aria-label': name, title: tip || name, 'data-apd': a.apd || (a.try ? 'gm-try' : null) });
        b.classList.add(main ? 'gmv-main' : 'gmv-more');
        b.onclick = async () => {
          if (a.href) { location.hash = a.href; return; }
          if (a.try) {
            b.disabled = true; say('Trying it now with one short real call…');
            if (a.try.kind === 'search') {
              try { const r = await ui.api(`m/models/services/${encodeURIComponent(a.try.service)}/keys/${encodeURIComponent(a.try.key)}/test`, { method: 'POST' }); say(r.ok ? 'It answered. The row now says Ready.' : `It did not answer: ${r.error || 'no reason was given.'}`); }
              catch (err) { say('Failed: ' + ui.plainError(err)); }
            } else { const w = await tryModel(ui.api, a.try); say(w === 'It answered.' ? 'It answered. The row now says Ready.' : w); }
            await read({ kit: false, keys: false, found: !!a.apd }).catch(() => {}); draw(); return;
          }
          if (a.use) {
            const p = (st.found?.places || []).find((x) => x.id === a.use); if (!p) return;
            b.disabled = true; say(`Adding ${p.name}…`);
            const r = await useFound(ui.api, p); say(r.say);
            if (!r.ok) { b.disabled = false; return; }
            await read({ kit: false }).catch(() => {}); draw();
          }
        };
        return b;
      };

      // ----- one row: icon, name and what it adds, its signs, one state, one action, the "i"
      // a fact that is read only when its sheet opens (the folder of the agents' files): its own line, filled when it answers
      const lateFolder = () => {
        const v = h('span', { 'data-apd': 'gm-folder' }, 'Reading…');
        const put = (x) => { if (x?.folder) v.replaceChildren(...(ui.pathText ? ui.pathText(x.folder) : [x.folder])); else v.closest('.fr')?.remove(); };
        if (st.folder !== undefined) put(st.folder); else ui.api('ai-folder').catch(() => null).then((x) => { st.folder = x; put(x); });
        return v;
      };
      const factOf = ([k, v]) => {
        if (v && typeof v === 'object' && v.folder === true) return [k, lateFolder()];
        if (v && typeof v === 'object' && v.limit) { const l = P?.limitOf?.(ui, v.limit); return l?.said ? [k, l.said] : null; }
        return [k, String(v)];
      };
      const sheetOf = (r) => () => {
        const rows = (r.sheet?.facts || []).filter((x) => x[1]).map((x) => ({ f: factOf(x), hook: x[2] || null })).filter((o) => o.f);
        const facts = rows.map((o) => o.f);
        const box = ui.sheet({ icon: r.icon, name: r.name, state: r.state?.word || null, facts,
          source: r.sheet?.source || null, why: r.sheet?.why || null,
          action: r.sheet?.more?.length ? h('div', { class: 'gmv-sa' }, ...r.sheet.more.map((a) => actBtn(a, r.name, { main: false }))) : null });
        // a fact with a hook of its own (the "not found" line of Found on this PC)
        rows.forEach((o, i) => { if (o.hook) box?.querySelectorAll('.fr')[i]?.setAttribute('data-apd', o.hook); });
        return box;
      };
      // a pop-over sheet stays inside the main pane: near its bottom it opens above its "i" instead of over the status bar
      const inPane = (b) => {
        if (!b) return b;
        b.addEventListener('click', () => {
          const id = b.getAttribute('aria-controls'); const box = id && document.getElementById(id);
          if (!box || box.classList.contains('dw')) return;
          const pr = el.getBoundingClientRect(); const lo = Math.max(pr.top, 0) + 8, hi = Math.min(pr.bottom, window.innerHeight) - 8;
          const ib = b.getBoundingClientRect(); const br = box.getBoundingClientRect(); const bh = Math.max(br.height, box.scrollHeight);
          const ptr = [...document.querySelectorAll('.dsheet-ptr')].pop();
          const under = !!ptr?.classList.contains('t');   // the sheet hangs under its "i" (a row too wide to have it beside)
          if (under ? ib.bottom + 8 + bh <= hi : br.bottom <= hi) return;
          let top;
          if (under) { top = Math.max(lo, ib.top - 8 - bh); box.style.maxHeight = Math.floor(ib.top - 8 - top) + 'px'; ptr.hidden = true; }
          else { top = Math.max(lo, hi - br.height); box.style.maxHeight = Math.floor(hi - top) + 'px'; if (ptr) ptr.style.top = Math.round(Math.max(top + 14, Math.min(ib.top + ib.height / 2 - 7, hi - 28))) + 'px'; }
          box.style.top = Math.round(top) + 'px';
        });
        return b;
      };
      const rowEl = (r, { say = tell } = {}) => {
        const done = r.state?.word === 'Ready';
        const signs = (r.signs || []).map(signEl).filter(Boolean);
        if (r.limit !== undefined) { const c = r.limit ? Object.assign(ui.chip('Warning set', { kind: 'idle', icon: 'bell' }), { title: r.limit }) : Object.assign(ui.chip('No warning', { kind: 'idle', icon: 'minus' }), { title: 'No warning about space is set. You can set one in AI space.' }); c.dataset.apd = 'gm-limit'; signs.push(c); }
        return h('div', { class: 'gmv-row' + (done ? ' done' : ''), 'data-face': '', 'data-apd': r.apd, 'data-row': r.id },
          h('span', { class: 'ti' + (done ? ' live' : ' brand'), 'aria-hidden': 'true' }, ui.icon(r.icon)),
          h('div', { class: 'gmv-m' }, h('span', { class: 'gmv-l' }, h('span', { class: 'gmv-n' }, r.name), r.adds ? h('span', { class: 'gmv-a' }, r.adds) : null), signs.length ? h('div', { class: 'gmv-s' }, ...signs) : null),
          h('div', { class: 'gmv-e' }, h('span', { class: 'gmv-st', 'data-apd': r.apd === 'found-row' ? 'found-state' : 'gm-state' }, stateEl(r.state, r.name)), actBtn(r.action, r.name, { say }), inPane(ui.sheetButton(r.name, sheetOf(r)))));
      };
      const groupHead = (g, ...extra) => h('div', { class: 'gmv-gh' }, h('span', { class: 'ti brand', 'aria-hidden': 'true' }, ui.icon(g.icon)), h('h3', null, g.title), ...extra.filter(Boolean));

      async function stay(on, box) {
        box.disabled = true;
        try { await ui.api('settings', { body: { 'ui.stayLocal': on } }); ui.state.settings['ui.stayLocal'] = on; ui.refresh?.().catch(() => {});
          st.f.stayLocal = on;
          tell(on ? 'Saved. The dot on Models no longer asks for an online key.' : 'Saved. The dot on Models asks again until an online key is added.'); }
        catch (err) { box.checked = !on; tell('Nothing was saved: ' + ui.plainError(err)); }
        box.disabled = false;
        if (st.f.stayLocal === on) { const at = document.activeElement === box; draw(); if (at) el.querySelector('#gm-stay')?.focus({ preventScroll: true }); }
      }

      // ----- the free search key, in three steps (only while Search says keyless search answered little today): a service
      // picker, its own sign-up page in a new tab, the existing key field, and Try it once a key is added. Nothing is signed up here.
      function guideEl(g) {
        if (!g?.services?.length) return null;
        const svc = g.services.find((x) => x.id === st.guideSvc) || g.services[0];
        const pick = g.services.length > 1 ? h('select', { 'aria-label': 'Search service', onchange: (e) => { st.guideSvc = e.currentTarget.value; draw(); } },
          ...g.services.map((x) => h('option', { value: x.id, selected: x.id === svc.id }, x.name))) : h('span', null, svc.name);
        const [s1, s2, s3] = g.steps;
        const step = (s, control) => h('div', { class: 'row gmv-step', role: 'listitem', 'data-step': String(s.n) }, control);
        const label = (s) => [ui.icon(s.icon), h('span', { class: 'gmv-bt' }, `${s.n} ${s.label}`)];
        const open = svc.signup ? h('a', { class: 'btn ghost sm', href: svc.signup, target: '_blank', rel: 'noopener noreferrer', title: `${svc.name} sign-up page` }, ...label(s1))
          : ui.btn(label(s1), { kind: 'ghost sm', disabled: true });
        const key = ui.btn(label(s2), { kind: 'ghost sm', onClick: () => { location.hash = svc.key.href; } });
        const tryIt = svc.tryIt ? actBtn({ label: 'Try it', try: svc.tryIt }, svc.name) : ui.btn(label(s3), { kind: 'ghost sm', disabled: true, title: 'Add a key first' });
        const bt = svc.tryIt && tryIt.querySelector('.gmv-bt'); if (bt) bt.textContent = `${s3.n} ${s3.label}`;   // the step's number, as steps 1 and 2
        return h('div', { class: 'gmv-sub', 'data-apd': g.apd },
          h('div', { class: 'gmv-sh' }, h('span', { class: 'gmv-sl' }, g.title), pick, svc.free ? signEl(svc.free) : null),
          h('div', { class: 'gmv-list gmv-steps', role: 'list' }, step(s1, open), step(s2, key), step(s3, tryIt)));
      }

      // ----- the page, from what was read (a redraw never asks the server again)
      function draw() {
        if (!st.f) return;
        const F = faces(st.f, { plans: st.plans || null, keys: st.keys === undefined ? [] : st.keys, paidOn: st.paid, kit: st.kit, found: st.found, space: st.space, folder: st.folder, when: ui.fmt.when });
        const [chat, srch, also, kinds] = F.groups;
        const scroller = el; const y = scroller.scrollTop;

        const cs = chat.sign;
        const chatEl = h('span', { class: 'gmv-chat', 'data-apd': 'gm-chat' }, h('span', { class: 'gmv-ct' }, cs.text),
          cs.state ? stateEl(cs.state, 'Chat') : null, cs.mark ? markEl(cs.mark) : null, ui.hint(chat.said, { title: 'Chat now' }));
        const tick = h('input', { type: 'checkbox', id: 'gm-stay', checked: !!F.stayLocal.on, onchange: (e) => stay(e.currentTarget.checked, e.currentTarget) });
        const stayEl = h('span', { class: 'gmv-stayw' }, h('label', { class: 'tick gmv-stay', 'data-apd': 'gm-stay' }, tick, h('span', null, 'Stay local')),
          ui.hint(`${F.stayLocal.label}. ${F.stayLocal.sub}`, { title: 'Stay local' }));
        const on = chat.online;
        // the Downloads tab's sign for the one switch (its words), with the Providers tab's sentence as its spoken name
        const paidLine = on.paidOn ? ui.safety('Paid calls on; limits still apply', 'slow', 'coins') : ui.safety('Paid calls off', 'live', 'shield');
        if (!on.paidOn) { paidLine.setAttribute('role', 'img'); paidLine.setAttribute('aria-label', 'Paid model calls are off: no paid model key is called'); paidLine.title = 'Paid model calls are off: no paid model key is called'; }
        const fold = on.more.length ? ui.fold({ label: 'More providers', range: String(on.more.length), open: st.more, onToggle: (o) => { st.more = o; }, children: () => on.more.map((r) => rowEl(r)) }) : null;
        if (fold) fold.classList.add('gmv-fold');
        // the parts whose module is switched off, folded into one row as Your kit folds its Optional needs; each row inside
        // keeps its marks and its Switch on
        const offFold = (rows) => { if (!rows.length) return null;
          const f = ui.fold({ label: 'Switched off: ' + rows.map((r) => r.name).join(', '), range: String(rows.length), open: st.offOpen, onToggle: (o) => { st.offOpen = o; }, children: () => rows.map((r) => rowEl(r)) });
          f?.classList.add('gmv-fold'); return f; };
        // Found on this PC: its rows, the quiet "not found" line and its own status line (the greeting's hook), drawn
        // whenever what was found could be read
        const foundSaid = h('p', { class: 'gmv-said', role: 'status', 'aria-live': 'polite', 'data-apd': 'found-said' });
        const say = (t) => { foundSaid.textContent = t; };
        // nothing answered at the usual addresses: no words in sight (REWRITE: in the sheet); the kit row's sheet says it
        const none = null;
        const foundRows = chat.rows.slice(1);
        const foundEl = chat.found ? h('div', { class: 'gmv-list', 'data-apd': 'gm-found', hidden: !foundRows.length }, ...foundRows.map((r) => rowEl(r, { say })), foundSaid) : null;

        const back = !ui.state.settings?.onboarded && typeof ui.showFirstStart === 'function'
          ? h('p', { class: 'gmv-back', 'data-apd': 'gm-back' }, 'First start is not finished. ', h('button', { type: 'button', class: 'link', onclick: () => ui.showFirstStart() }, 'Back to first start')) : null;
        const count = ui.num(F.count, { label: `Online model, model on this PC, search key, mailbox: ${F.count}` });
        count.dataset.apd = 'gm-count';
        const intro = markEl(F.stamp[0]); intro.dataset.apd = 'gm-intro';
        // the minutes on the kit row are the desk's estimate: said once, in the stamp, while they are drawn
        const stamp = ui.stamp({ estimates: F.estimates, marks: [intro] });

        el.replaceChildren(...[
          head(count), back, stamp, said,
          h('section', { class: 'gmv-g', 'data-group': 'chat', 'aria-label': chat.title }, groupHead(chat, chatEl),
            h('div', { class: 'gmv-list' }, rowEl(chat.rows[0]), foundEl),
            h('div', { class: 'gmv-sub', 'data-apd': 'gm-pick', 'data-row': 'online' },
              h('div', { class: 'gmv-sh' }, h('span', { class: 'gmv-sl' }, on.title), ...on.marks.map(markEl), paidLine, ui.hint(`${on.without} ${on.with}`, { title: on.title }), h('span', { class: 'grow' }), stayEl),
              h('div', { class: 'gmv-list' }, ...on.rows.map((r) => rowEl(r))), fold)),
          h('section', { class: 'gmv-g', 'data-group': 'search', 'aria-label': srch.title, 'data-apd': 'gm-pick', 'data-row': 'search' },
            groupHead(srch, ui.covered(srch.covered.kind, srch.covered.text), ...srch.marks.map(markEl), ui.hint(srch.said, { title: 'Search' })),
            h('div', { class: 'gmv-list' }, ...srch.rows.map((r) => rowEl(r))), guideEl(srch.guide)),
          h('section', { class: 'gmv-g', 'data-group': 'also', 'aria-label': also.title }, groupHead(also),
            h('div', { class: 'gmv-list' }, ...also.rows.filter((r) => !r.off).map((r) => rowEl(r)), offFold(also.rows.filter((r) => r.off)))),
          h('section', { class: 'gmv-g', 'data-group': 'kinds', 'aria-label': kinds.title }, groupHead(kinds, ui.hint(kinds.said, { title: kinds.title })),
            h('div', { class: 'gmv-list' }, ...kinds.rows.map((r) => rowEl(r))),
            h('div', { class: 'gmv-end' }, actBtn(kinds.all, null, { tip: kinds.left.label }))),
        ].filter(Boolean));
        scroller.scrollTop = y;
      }
      try { await read(); draw(); }
      catch (e) { el.replaceChildren(head(), ui.empty('This page could not read the desk just now: ' + ui.plainError(e))); }
      // a model change: only what it can change is read again (the paid switch: the facts and the kit's held keys; a
      // search key: the facts; a model key: the facts, the kit, what was found and the key list)
      ui.on('models', (ch) => {
        const c = ch?.change;
        const o = c === 'paid' ? { found: false } : c === 'service-key' ? { kit: false, found: false } : { keys: true };
        read(o).then(draw).catch(() => {});
      });
      // Paid model calls switched anywhere (Settings, Your kit): the held words follow at once
      // the owner's country changed: which free plans are offered here changes (the plans and the kit say it), nothing else
      ui.on('settings', (ch) => { if (ch && 'country' in ch) { st.plans = undefined; read({ facts: false, found: false }).then(draw).catch(() => {}); } });
      ui.on('settings', (ch) => { if (ch && 'spend.paidModels' in ch) { st.paid = ch['spend.paidModels'] === true; draw(); readKeys(false).then((did) => { if (did) draw(); }).catch(() => {}); } });
    },
  },
};
