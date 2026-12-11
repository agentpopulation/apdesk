// Settings > Memory (Dream and Learn) and the agent tab "Memory".
const API = 'm/memory/';
const KIND = { fact: 'Fact', preference: 'Preference', lesson: 'Lesson', summary: 'Summary' };
const SOURCE = { owner: 'you added it', chat: 'learned from chat', 'chat-own': 'learned from chat', agent: 'saved by an agent', dream: 'written by Dream', company: 'kept from Your company' };

const CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];

// One remembered line: the words, ONE chip (always used, fading, or its kind), when, and Edit and Forget as named icon
// buttons. Drawn in Settings › Memory and in an agent's Memory tab; who keeps it and where it came from is its hover text.
function memoryRow(ui, m, onChange) {
  const { h, fmt, toast, confirm } = ui;
  const chip = m.kind === 'lesson' ? ui.chip('Always used', { kind: 'live' }) : m.weight < 0.6 ? ui.chip('Fading', { kind: 'idle' }) : ui.chip(KIND[m.kind] || m.kind, { kind: 'plain' });
  return ui.formItem({ name: m.text, status: chip, time: fmt.when(m.at), title: [KIND[m.kind] || m.kind, m.agentId ? ui.agent(m.agentId)?.name || m.scope : 'every agent', SOURCE[m.source] || ''].filter(Boolean).join(' · '),
    actions: [ui.iconBtn('edit', 'Edit', { kind: 'sm', onClick: async () => { const t = await ui.ask('Edit memory', { value: m.text, multiline: true }); if (t == null || !t.trim() || t === m.text) return; try { await ui.api(API + 'items/' + m.id, { body: { text: t } }); onChange(); } catch (e) { toast(e.message, 'err'); } } }),
      ui.iconBtn('delete', 'Forget', { kind: 'sm danger', onClick: async () => { if (!await confirm(`Forget "${m.text.slice(0, 120)}"?`, { ok: 'Forget', kind: 'stop' })) return; try { await ui.api(API + 'items/' + m.id, { method: 'DELETE' }); onChange(); } catch (e) { toast(e.message, 'err'); } } })] });
}

// One fact from a chat that waits for the owner: "Keep this?", the fact in full, where it came from, Keep and Drop.
function waitRow(ui, w, onChange) {
  const { h, fmt, toast } = ui;
  const press = (what) => async () => { try { await ui.api(API + 'waiting/' + w.id + '/' + what, { body: {} }); toast(what === 'keep' ? 'Kept' : 'Dropped', 'ok'); } catch (e) { toast(e.message, 'err'); } onChange(); };
  return ui.formItem({ name: w.text, fact: w.changes ? `${w.from} · changes "${w.changes}"` : w.from, time: fmt.when(w.at),
    actions: [ui.btn([ui.icon('check'), 'Keep'], { kind: 'sm', onClick: press('keep') }), ui.btn([ui.icon('close'), 'Drop'], { kind: 'ghost sm', onClick: press('drop') })] });
}

function addForm(ui, agentId, onAdded) {
  const { h, btn, toast } = ui;
  const input = h('input', { type: 'text', placeholder: agentId ? 'Something to remember, or a lesson: "When I ask for leads, always include the city"' : 'Something every agent should remember', 'aria-label': 'New memory', style: { flex: '1', minWidth: '200px' } });
  const kind = h('select', { 'aria-label': 'Kind' }, ['fact', 'preference', 'lesson'].map(k => h('option', { value: k }, KIND[k])));
  const add = async () => { const text = input.value.trim(); if (!text) return ui.needs(input, 'Type something to remember first.'); try { await ui.api(API + 'items', { body: { agentId, text, kind: kind.value } }); input.value = ''; toast('Remembered', 'ok'); onAdded(); } catch (e) { toast(e.message, 'err'); } };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  return h('div', { class: 'row ss-add' }, input, kind, btn([ui.icon('add'), 'Add'], { onClick: add }));
}

export const settings = {
  memory: { title: 'Memory', async render(el, ui) {
    const { h, card, sw, btn, fmt, toast, confirm, empty, plural } = ui;
    ui.linkCss(...CSS);
    const top = card({ class: 'ss ss-mem' }); const listCard = card({ class: 'ss ss-mem' }); const waitCard = card({ class: 'ss ss-mem' });
    const listBody = h('div', { class: 'ss-list' }); const q = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search memories' });
    el.append(waitCard, top, listCard);
    // each switch answers beside itself: Saving, then the tick, or the reason and the switch goes back
    const setOpt = (mark, patch) => mark.run(() => ui.api(API + 'settings', { body: patch }));
    const paintList = async () => {
      const r = await ui.api(API + 'items' + (q.value.trim() ? '?q=' + encodeURIComponent(q.value.trim()) : ''));
      listBody.replaceChildren(...(r.items.length ? r.items.map(m => memoryRow(ui, m, refresh)) : [empty(q.value ? 'Nothing matches' : 'Nothing is remembered yet', 'memory')]));
    };
    const paintWait = async () => {
      const r = await ui.api(API + 'waiting');
      waitCard.hidden = !r.items.length;
      waitCard.replaceChildren(ui.formHead('wait', 'Keep this?', { tone: 'info', more: 'Facts from chats wait here until you press Keep. Dropped after 30 days.' }), h('div', { class: 'ss-list' }, ...r.items.map(w => waitRow(ui, w, refresh))));
    };
    const paintTop = async () => {
      const s = await ui.api(API + 'status'); const learnMark = ui.savedMark(), nightMark = ui.savedMark();
      const k = s.byKind || {};
      const what = s.total ? `${plural(k.fact || 0, 'fact')}, ${plural(k.preference || 0, 'preference')}, ${plural(k.lesson || 0, 'lesson')}, ${plural(k.summary || 0, 'summary', 'summaries')}, about you, your business and your people.` : null;
      const d = s.lastDream;
      const dreamMore = [d ? `Started by ${d.startedBy || 'an earlier version'}: ${d.merged} merged, ${d.lowered} faded${d.label ? ' · ' + d.label : ''}.` : null,
        (s.dreams || []).length > 1 ? 'Earlier runs: ' + (s.dreams || []).slice(1, 6).map(x => `${fmt.when(x.at)}, started by ${x.startedBy || 'an earlier version'}`).join(' · ') + '.' : null].filter(Boolean).join(' ') || null;
      top.replaceChildren(...[ui.formHead('memory', 'Dream and Learn', { more: 'What agents keep about you, your business and your people, and the nightly tidy that keeps it short.' }),
        ui.formRow('Remembered', what, h('span', { class: 'field' }, h('span', { class: 'val' }, s.total ? plural(s.total, 'thing') : 'Nothing yet'), btn([ui.icon('list'), 'Review'], { kind: 'ghost sm', onClick: () => listCard.scrollIntoView({ behavior: 'smooth' }) }))),
        ui.formRow('Learn from chat', 'After a reply, offer lasting facts about you and your business to keep.', h('span', { class: 'field' }, sw(s.learnChat, 'Learn from chat', (on) => setOpt(learnMark, { learnChat: on })), learnMark)),
        ui.keep(ui.safety('Never passwords, codes or one-off asks', 'live', 'shield')),
        ui.formRow('Nightly Dream', 'Tidies memory at 3:17 at night when the desk is on: merges duplicates, writes a short summary, lets stale lines fade. A missed night is not run later.', h('span', { class: 'field' }, sw(s.nightly, 'Nightly Dream', (on) => setOpt(nightMark, { nightly: on })), nightMark)),
        ui.formRow('Last Dream', dreamMore, h('span', { class: 'field' }, d ? h('span', { class: 'val' }, fmt.when(d.at)) : null, btn([ui.icon('play'), 'Run Dream now'], { kind: 'ghost sm', onClick: async (e) => { const b = e.currentTarget; b.disabled = true; b.lastChild.textContent = 'Dreaming…'; try { await ui.api(API + 'dream', { body: {} }); } catch (err) { toast(err.message, 'err'); b.disabled = false; b.lastChild.textContent = 'Run Dream now'; } } }))),
        ui.formRow('How it is found', s.search?.ok ? 'By meaning and by words.' : 'By words and their related words. For search by meaning, pull an embedding model in Ollama.', h('span', { class: 'val' }, s.search?.ok ? h('span', null, 'By meaning (', h('span', { class: 'ss-mono' }, s.search.model), ') and words') : 'By words')),
        ui.formRow('Forget everything', 'Removes every memory and lesson for every agent.', btn([ui.icon('delete'), 'Forget everything'], { kind: 'danger sm', onClick: async () => { if (!await confirm('Forget everything every agent remembers, including the lessons you taught? This cannot be undone.', { ok: 'Forget everything', kind: 'stop' })) return; try { await ui.api(API + 'forget-all', { body: {} }); toast('Memory is empty', 'ok'); refresh(); } catch (e) { toast(e.message, 'err'); } } })),
        ui.keep(ui.safety('Cannot be undone', 'stop'))].filter(Boolean));
    };
    const refresh = () => Promise.all([paintWait(), paintTop(), paintList()]).catch(e => toast(e.message, 'err'));
    let tm; q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(paintList, 250); });
    listCard.append(ui.formHead('list', 'Everything remembered', { tone: 'info', end: q }), addForm(ui, null, refresh), listBody);
    await refresh();
    ui.on('memory', () => refresh());
    ui.on('job', (j) => { if (j?.kind === 'memory.dream' && j.status !== 'running') { if (j.status === 'done') toast(`Dream done: ${j.output?.merged ?? 0} merged`, 'ok'); refresh(); } });
  } },
};

export const agentTabs = {
  memory: { title: 'Memory', async render(el, ui, agent) {
    const { h, card, empty, toast } = ui;
    const own = h('div'); const shared = h('div'); const head = h('span', { class: 'sub' });
    const paint = async () => {
      const [a, s] = await Promise.all([ui.api(API + 'items?shared=0&agentId=' + encodeURIComponent(agent.id)), ui.api(API + 'items?shared=0&agentId=')]);
      const mine = a.items.sort((x, y) => (y.kind === 'lesson') - (x.kind === 'lesson'));
      head.textContent = `${mine.length} of ${agent.name}'s own, ${s.items.length} shared with every agent`;
      own.replaceChildren(...(mine.length ? mine.map(m => memoryRow(ui, m, paint)) : [empty(`${agent.name} has nothing of its own yet. Lessons you teach it appear here.`)]));
      shared.replaceChildren(...(s.items.length ? s.items.slice(0, 200).map(m => memoryRow(ui, m, paint)) : [empty('Nothing shared yet.')]));
    };
    el.append(card(h('div', { class: 'row' }, h('h3', { style: { flex: '1' } }, `What ${agent.name} remembers`), head), addForm(ui, agent.id, paint), own),
      card(h('h3', null, 'Shared with every agent'), h('p', { class: 'sub' }, 'Facts about you and your business that every agent uses.'), shared));
    await paint().catch(e => toast(e.message, 'err'));
    ui.on('memory', () => paint().catch(() => {}));
  } },
};
