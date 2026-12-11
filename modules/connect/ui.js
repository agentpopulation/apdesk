// Connect (MCP) page: add servers, start and stop them, tick the tools agents may use, try a tool, read the call log.
import { tester, callLog } from './ui-tester.js';
import { find } from './ui-find.js';
const put = (el, ...xs) => el.replaceChildren(...xs.flat().filter((x) => x != null && x !== false));
const KINDS = [['outside', 'May reach a person or the outside world (asks every time)'], ['change', 'Changes things (asks by your level)'], ['read', 'Reads only (no asking)']];
const KIND_SHORT = { outside: 'Asks you every time', change: 'Asks by your security level', read: 'You marked it reads only: runs without asking' };
export const pages = {
  connect: {
    title: 'Outside tools',
    async render(el, ui, route) {
      const { h, api, card, btn, pill, toast, empty, line, sw, fmt } = ui;
      const name = h('input', { type: 'text', placeholder: 'Name, e.g. Workspace files' });
      const cmd = h('input', { type: 'text', placeholder: 'Command or web address', title: 'A command, for example npx -y …, or a web address, for example https://…/mcp', style: { flex: '1', minWidth: '260px' } });
      const listEl = h('div', { class: 'stack' });
      const tryEl = h('div', { class: 'stack' }, empty('Pick a tool and press Try to call it here.'));
      const callsEl = h('div', { class: 'stack' }); let servers = [];
      const { presets, common, starters } = await api('m/connect/presets');
      // ready-made starter lines: each pins one version (presets.json says where it was read)
      const EXAMPLES = (starters?.lines || []).map((x) => [x.label, x.name, x.command]);
      const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
      const para = (...xs) => h('p', { class: 'sub', style: { whiteSpace: 'normal', overflowWrap: 'anywhere', margin: '4px 0' } }, ...xs);
      const keyInput = (placeholder) => h('input', { type: 'password', autocomplete: 'off', placeholder, style: { flex: '1', minWidth: '220px' } });
      // A ready-made entry: one press fills the name and the address; the owner types his own key.
      let chosen = null; const presetEl = h('div');
      // An entry from Find: the form holds its line; the values it needs are typed here (a key is kept like any key)
      let filled = null; const envEl = h('div', { class: 'stack', style: { gap: '4px' } }); let envInputs = [];
      const unfill = () => { filled = null; envInputs = []; put(envEl); };
      const newKey = keyInput('Paste your key here');
      // Another web address that needs a key: one header name and its value (sent only to that address).
      const headerName = h('input', { type: 'text', placeholder: 'Key header, if it needs one (e.g. Authorization)', style: { minWidth: '220px' } });
      const ownKey = keyInput('Key (sent only to this address)');
      const ownKeyRow = h('div', { class: 'row', hidden: true }, headerName, ownKey);
      cmd.addEventListener('input', () => { if (filled && cmd.value.trim() !== (filled.line || filled.url)) unfill(); if (chosen && cmd.value.trim() !== chosen.url) { chosen = null; put(presetEl); } ownKeyRow.hidden = !!chosen || !/^https?:\/\//.test(cmd.value.trim()); });
      const choose = (p) => {
        unfill(); chosen = p; name.value = p.name; cmd.value = p.url; ownKeyRow.hidden = true; newKey.value = ''; newKey.placeholder = p.keyLabel;
        put(presetEl, h('div', { class: 'stack', style: { gap: '4px' } },
          para(p.what),
          para('Get your key here: ', link(p.keyLink, p.keyLink.replace(/^https:\/\//, ''))),
          para(common.cost, ' ', link(p.priceLink, `${p.name} prices`)),
          para(common.leaves),
          h('div', { class: 'row' }, newKey)));
      };
      const add = async () => {
        const v = cmd.value.trim(); if (!v) return toast('Give a command or a web address.', 'err');
        const extra = chosen ? { preset: chosen.id, key: newKey.value.trim() } : headerName.value.trim() ? { header: headerName.value.trim(), key: ownKey.value.trim() } : {};
        if (filled?.command) {
          const env = { ...(filled.env || {}) }; const envKeys = {};
          for (const { need, input } of envInputs) if (input.value.trim()) (need.secret ? envKeys : env)[need.env] = input.value.trim();
          if (Object.keys(env).length) extra.env = env;
          if (Object.keys(envKeys).length) extra.envKeys = envKeys;
        }
        try {
          const s = await api('m/connect/servers', { body: { name: name.value.trim() || v.split(/\s+/).pop(), ...(/^https?:\/\//.test(v) ? { url: v } : { command: v }), ...extra } });
          toast(s.key ? (s.key.saved ? `Added ${s.name}. Your key is saved. Press Start to see its tools.` : `Added ${s.name}. Add your key on its card before you start it.`) : `Added ${s.name}.`, 'ok');
          name.value = ''; cmd.value = ''; newKey.value = ''; headerName.value = ''; ownKey.value = ''; ownKeyRow.hidden = true; chosen = null; put(presetEl); unfill(); paint();
        } catch (e) { toast(e.message, 'err'); }
      };
      /** The key row on a server card: "saved" with Replace and Remove; the value is never shown again. */
      function keyRow(s) {
        const input = keyInput('Paste the key');
        const save = btn('Save key', { kind: 'sm', onClick: async () => { try { await api(`m/connect/servers/${s.id}/key`, { body: { value: input.value } }); input.value = ''; toast('Key saved. It is sent only to ' + new URL(s.url).host + '.', 'ok'); paint(); } catch (e) { toast(e.message, 'err'); } } });
        if (!s.key.saved) return h('div', { class: 'row' }, h('span', { class: 'sub' }, 'Your key:'), input, save);
        const row = h('div', { class: 'row' }, h('span', { class: 'sub' }, 'Your key:'), pill('Saved', 'ok'),
          btn('Replace', { kind: 'ghost sm', onClick: () => put(row, h('span', { class: 'sub' }, 'New key:'), input, save) }),
          btn('Remove', { kind: 'ghost sm', onClick: async () => { if (!(await ui.confirm(`Remove your key for ${s.name}?`, { ok: 'Remove' }))) return; await api(`m/connect/servers/${s.id}/key`, { method: 'DELETE' }); toast('Key removed from this desk.', 'ok'); paint(); } }));
        return row;
      }
      /** What a Look it up press found on the store page, with the date. */
      const lookedUp = (lk) => !lk ? '' : ` Looked up on ${fmt.date(lk.at)}: ` + (lk.error ? lk.error : lk.status === 200 ? (lk.title ? `apify.com has a page for it, titled "${lk.title}".` : 'apify.com has a page for it.')
        : lk.status === 404 ? 'apify.com has no page by that name (it answered 404).' : `apify.com answered ${lk.status}.`);
      /** Scrapers from Apify's store: each one off until the owner ticks it; he may add others by their store name. */
      function scrapers(s, p) {
        const tick = (path, body, msg) => async (on) => { await api(`m/connect/servers/${s.id}/${path}`, { body: { ...body, on } }); toast(on ? msg : 'Off. Your agents cannot run it now.', 'ok'); };
        // a scraper runs through call-actor: until the owner ticks that too, the answer says so (nothing is ticked for him);
        // before the server was first started its tools are not listed yet, so the page says to start it once
        const ready = s.ticked.includes('call-actor'); const listed = s.tools.some(t => t.name === 'call-actor');
        const needs = listed ? 'once you also tick call-actor above' : `after you start ${s.name} once and tick call-actor in its tools`;
        const asks = s.askByLevel?.['call-actor'] ? 'It asks by your security level.' : 'It asks you every time.';
        const cost = (x) => { const c = x.runCharge ? p.scraperRunCost : p.scraperCost; return `${c[0].toUpperCase()}${c.slice(1)}; its store page lists the charges.`; };
        const row = (label, desc, actor, page, ...more) => line(label, desc, link(page, 'Store page'), ...more,
          sw(s.actors.includes(actor), 'Agents may run ' + label, tick('actor', { actor }, ready ? `On. Your agents may run ${label}. ${asks}` : `On. Your agents can run ${label} ${needs}.`)));
        const name = h('input', { type: 'text', placeholder: p.addScraper.placeholder, style: { flex: '1', minWidth: '220px' } });
        const addOne = btn('Add scraper', { kind: 'sm', onClick: async () => { try { await api(`m/connect/servers/${s.id}/scraper`, { body: { name: name.value } }); name.value = ''; toast('Added to the list. It is off until you tick it.', 'ok'); paint(); } catch (e) { toast(e.message, 'err'); } } });
        const added = (a) => row(a.actor, `Added by you on ${fmt.date(a.added)}. Published by ${a.actor.split('/')[0]}. Charged on your Apify account; ${p.addScraper.charge}.${lookedUp(a.lookup)}`, a.actor, 'https://apify.com/' + a.actor,
          btn('Look it up', { kind: 'ghost sm', title: 'Reads its store page on apify.com once', onClick: async () => { try { const r = await api(`m/connect/servers/${s.id}/scraper/lookup`, { body: { actor: a.actor } }); const lk = r?.added?.find(x => x.actor === a.actor)?.lookup; toast(lk ? lookedUp(lk).trim() : 'Looked up.', 'ok'); paint(); } catch (e) { toast(e.message, 'err'); } } }),
          btn('Remove', { kind: 'ghost sm', onClick: async () => { try { await api(`m/connect/servers/${s.id}/scraper/remove`, { body: { actor: a.actor } }); toast(`Removed ${a.actor} from the list.`, 'ok'); paint(); } catch (e) { toast(e.message, 'err'); } } }));
        return h('div', { class: 'stack', style: { gap: '4px', marginTop: '8px' } },
          h('h3', { style: { margin: '4px 0' } }, p.scrapersTitle),
          para(p.scrapersNotice),
          ready ? null : para(`Your agents can run a scraper only ${listed ? 'once you also tick call-actor above' : `after you start ${s.name} once and tick call-actor in its tools`}.`),
          ...p.scrapers.map(x => row(x.label, `${x.reads}. Published by ${x.publisher}. ${cost(x)}`, x.actor, x.page)),
          ...(s.added || []).map(added),
          h('div', { class: 'row' }, h('span', { class: 'sub' }, p.addScraper.title + ':'), name, addOne),
          line(p.anyActor.label, `${p.anyActor.reads}${s.askByLevel?.['call-actor'] ? ' An Actor you did not tick by name asks you every time, also while call-actor asks by your security level.' : ''} ${p.scrapersNotice}`,
            sw(s.anyActor, 'Agents may run any Actor', tick('any-actor', {}, ready ? `On. Your agents may run any Actor from the store. ${s.askByLevel?.['call-actor'] ? 'Each run of an Actor you did not tick by name asks you.' : 'Each run asks you.'}` : `On. Your agents can run any Actor from the store ${needs}. Each run asks you.`))));
      }
      /** How an Apify tool that runs an Actor asks: every time, or (the owner's choice, confirmed) by his security level. */
      function askSwitch(s, tool, p) {
        return sw(!!s.askByLevel?.[tool], 'Ask by my security level for ' + tool, async (on) => {
          if (on && !(await ui.confirm(`Ask by your security level before ${tool} runs? ${p.askChoice.confirm}`, { title: p.askChoice.label, ok: 'Yes, ask by my level' }))) return false;
          await api(`m/connect/servers/${s.id}/ask`, { body: on ? { tool, byLevel: true, confirmed: true } : { tool, byLevel: false } });
          toast(on ? `Saved. ${tool} now asks by your security level.` : `Saved. ${tool} asks you every time again.`, 'ok'); paint();
        });
      }
      function tryTool(s, t, args) {
        const kind = s.classes[t.name] || 'outside';
        tester(tryEl, ui, s, t, { kindLabel: KIND_SHORT[kind], kindTone: kind === 'read' ? 'ok' : 'wait', args, afterCall: () => paint() });
      }
      /** Try again from the call log: the tester opens with that call's args in the JSON box. */
      const retry = (c) => {
        const s = servers.find(x => x.id === c.serverId); const t = s?.tools.find(x => x.name === c.tool);
        if (!t) return toast('That tool is no longer on this server.', 'err');
        tryTool(s, t, c.args || '{}');
      };
      // a tool a ready-made entry marks (it runs work outside this PC), or an Actor tool: its class cannot be changed
      const isLocked = (s, tool) => s.alwaysAsk.includes(tool) || (s.preset === 'apify' && /^[\w.-]+(\/|--)[\w.-]+$/.test(tool));
      const lockNote = (s, tool) => {
        const p = presets.find(x => x.id === s.preset); if (!p || !isLocked(s, tool)) return '';
        const runs = (p.runsActor || []).includes(tool) ? ' It runs only the scrapers you ticked below, unless you tick "Any Actor".' : '';
        const chose = s.askByLevel?.[tool] ? ` You chose on ${fmt.date(s.askByLevel[tool])} that it asks by your security level.` : '';
        return ' ' + (p.alwaysAsk[tool] || p.alwaysAsk['call-actor']) + runs + chose;
      };
      async function paint() {
        ({ servers } = await api('m/connect/servers'));
        callLog(callsEl, ui, servers, retry).catch(() => {});
        put(listEl, ...(servers.length ? servers.map(s => card(
          h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, s.name), s.running ? pill('Running', 'ok') : pill('Stopped'), h('span', { class: 'grow' }),
            s.running ? btn('Stop', { kind: 'ghost sm', onClick: async () => { await api(`m/connect/servers/${s.id}/stop`, { method: 'POST' }); paint(); } })
              : btn('Start', { kind: 'sm', onClick: async () => { try { await api(`m/connect/servers/${s.id}/start`, { method: 'POST' }); toast('Starting. Approve the card to let it run.', 'ok'); } catch (e) { toast(e.message, 'err'); } } }),
            btn('Remove', { kind: 'ghost sm', onClick: async () => { if (await ui.confirm(`Remove ${s.name}?`, { ok: 'Remove' })) { await api(`m/connect/servers/${s.id}`, { method: 'DELETE' }); paint(); } } })),
          h('p', { class: 'sub', style: { fontFamily: 'var(--mono)', wordBreak: 'break-all' } }, s.display),
          s.error ? h('p', { class: 'sub' }, 'Last problem: ' + s.error) : null,
          s.key ? keyRow(s) : null,
          s.preset ? para(common.leaves) : null,
          presets.find(p => p.id === s.preset)?.askFixed ? para(presets.find(p => p.id === s.preset).askFixed) : null,
          s.tools.length ? h('div', null, h('span', { class: 'sub' }, `${ui.plural(s.tools.length, 'tool')}. Tick the ones your agents may use.`), ...s.tools.map(t => line(t.name, t.description.split('\n')[0].slice(0, 140) + (t.readOnly ? ' (The server says this tool only reads; that is its own claim.)' : '') + lockNote(s, t.name),
                isLocked(s, t.name) ? [pill(s.askByLevel?.[t.name] ? 'Asks by your security level' : 'Asks you every time', 'wait'), (s.lowerable || []).includes(t.name) ? askSwitch(s, t.name, presets.find(p => p.id === s.preset)) : null] : h('select', { 'aria-label': 'What ' + t.name + ' can do', title: 'You decide what this tool can do. Until you choose, it is treated as one that may reach a person.', onchange: async (e) => { try { await api(`m/connect/servers/${s.id}/class`, { body: { tool: t.name, cls: e.target.value } }); } catch (er) { toast(er.message, 'err'); } } }, KINDS.map(([v, label]) => h('option', { value: v, selected: (s.classes[t.name] || 'outside') === v }, label))), btn('Try', { kind: 'ghost sm', onClick: () => tryTool(s, t) }), sw(s.ticked.includes(t.name), 'Agents may use ' + t.name, async (on) => { await api(`m/connect/servers/${s.id}/tick`, { body: { tool: t.name, on } }); }))))
            : h('p', { class: 'sub' }, 'Start it once to see its tools.'),
          s.preset && presets.find(p => p.id === s.preset)?.scrapers ? scrapers(s, presets.find(p => p.id === s.preset)) : null)) : [empty('No servers yet. Add one above, or pick an example.')]));
      }
      /** Find's Add: fill the form with one list entry and show it. Nothing is added until the owner presses the form's Add. */
      const fill = (form, from) => {
        chosen = null; put(presetEl); unfill(); filled = form;
        name.value = form.name || ''; cmd.value = form.line || form.url || '';
        const header = (form.needs || []).find(n => n.header);
        headerName.value = header ? header.header : ''; ownKey.value = ''; ownKey.placeholder = header ? `${header.label || 'Key'} (sent only to this address)` : 'Key (sent only to this address)';
        ownKeyRow.hidden = !form.url;
        envInputs = (form.needs || []).filter(n => n.env).map(need => ({ need, input: need.secret ? keyInput(need.label || need.env) : h('input', { type: 'text', placeholder: need.label || need.env, style: { flex: '1', minWidth: '0' } }) }));
        put(envEl, from ? para(`From ${from}. Check it, then press Add.`) : null,
          ...Object.entries(form.env || {}).map(([k, v]) => para(h('span', { style: { fontFamily: 'var(--mono)', wordBreak: 'break-all' } }, `${k}=${v}`))),
          ...envInputs.map(({ need, input }) => h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('span', { class: 'sub', style: { fontFamily: 'var(--mono)' } }, need.env), input)));
        show('servers');
        addCard.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); name.focus?.({ preventScroll: true });
      };
      const addCard = card(h('h3', null, 'Add a server'), h('div', { class: 'row' }, name, cmd, btn('Add', { onClick: add })),
        h('div', { class: 'row' }, h('span', { class: 'sub' }, 'Ready-made:'), ...presets.map(p => btn(p.name, { kind: 'ghost sm', onClick: () => choose(p) }))),
        ownKeyRow, presetEl, envEl,
        h('div', { class: 'row' }, h('span', { class: 'sub' }, 'Examples:'), ...EXAMPLES.map(([label, n, c]) => btn(label, { kind: 'ghost sm', onClick: () => { chosen = null; put(presetEl); unfill(); name.value = n; cmd.value = c; } }))),
        h('p', { class: 'sub' }, '{workspace} stands for your workspace folder.'));
      // two tabs: the owner's servers, and Find (drawn the first time it opens)
      const TABS = [['servers', 'Servers'], ['find', 'Find']];
      const tabBar = h('div', { class: 'tabbar', role: 'tablist', style: { marginBottom: '4px' } });
      const findEl = h('div', { class: 'stack', hidden: true, style: { minWidth: '0' } }); let findDrawn = false;
      let serversEl = null; let tab = 'servers';
      function show(t) {
        tab = t; put(tabBar, ...TABS.map(([k, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), onclick: () => show(k) }, label)));
        if (serversEl) serversEl.hidden = tab !== 'servers'; findEl.hidden = tab !== 'find';
        if (subLine) subLine.hidden = tab !== 'servers';   // Find says what it needs in its own rows
        if (tab === 'find' && !findDrawn) { findDrawn = true; find(findEl, ui, { fill }).catch((e) => toast(e.message, 'err')); }
      }
      let subLine = null;
      el.append(
        h('div', null, h('h2', { style: { margin: 0 } }, 'Outside tools'), subLine = h('p', { class: 'sub', style: { margin: '4px 0 0', whiteSpace: 'normal', overflow: 'visible', overflowWrap: 'anywhere' } }, 'MCP servers give your agents more tools. Every start of a program and every connect to a web address asks you. Their answers are treated as outside data.')),
        tabBar,
        serversEl = h('div', { class: 'cols', style: { flex: '1', minHeight: '0' } },
          h('div', { class: 'stack', style: { minHeight: '0' } }, addCard, listEl),
          h('div', { class: 'stack', style: { alignSelf: 'start', minWidth: '0' } }, card(tryEl), card(callsEl))),
        findEl);
      show(route?.parts?.[0] === 'find' ? 'find' : 'servers');
      await paint();
      ui.on('connect', () => paint().catch(() => {}));
    },
  },
};
