// Agents page (template t3, list + detail): the team as rows on the left (avatar, name, one status), the chosen agent on the
// right: its header (large avatar, name, role, one status, Retire and Chat), three facts that matter (which model answers and
// where, browser and computer, standing instructions), then the tabs: Profile, Model (models module), Tools and skills, Memory
// (memory module), Computer (browser module) and any tab another module declares.
// Built-in agents wear their role avatar (ui.agentAv) unless the owner chose a picture or a colour, which wins (ui-avatars.js).
// The look is ./ui.css, every rule under #view.agentsv.
import { AVATARS, COLOURS, LETTER, MOTION_KEY, avatarEl as drawAvatar, avatarValue, defaultAvatar, setAvatarMotion } from './ui-avatars.js';
import { agentLine, agentLineById, roleOf, ownName, storedName, suggestName, roleAvOf, comesBack } from './ui-roles.js';
// the one line that names an agent ("Kent · Secretary", or the role alone), for every page that shows one
export { agentLine, agentLineById, roleOf, ownName };

const API = 'm/agents/';
const TAB_ORDER = [['profile', 'Profile', 'agents'], ['model', 'Model', 'models'], ['tools', 'Tools and skills', 'agents'], ['memory', 'Memory', 'memory'], ['computer', 'Computer', 'browser']];
/** The agent page's tabs: the built-in ones whose module is on and declares them, then every other agent tab a module that
 *  is on declares (its manifest's agentTabs), in the modules' order. [id, title or null (the module's page names it), module]. */
export function tabsFor(modules = [], isOn = () => true) {
  const declared = (id) => modules.find(m => m.id === id)?.agentTabs || [];
  const fixed = TAB_ORDER.filter(([id, , mod]) => mod === 'agents' || (isOn(mod) && declared(mod).includes(id)));
  const seen = new Set(TAB_ORDER.map(t => t[0]));
  const more = [];
  for (const m of modules) { if (m.id === 'agents' || !isOn(m.id)) continue; for (const id of m.agentTabs || []) if (!seen.has(id)) { seen.add(id); more.push([id, null, m.id]); } }
  return [...fixed, ...more];
}
const tabWords = (id) => String(id).replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase());
/** Each tab's icon (one icon, one meaning): Memory is "what is kept" (eye), Computer the agent's computer use (monitor). */
const TAB_ICON = { profile: 'user', model: 'models', tools: 'wrench', memory: 'eye', computer: 'monitor', scorecard: 'scorecard', desktop: 'desktop' };
const JOB_WORDS = { running: ['Running', 'run'], waiting: ['Waiting for you', 'slow'], done: ['Done', 'live'], failed: ['Failed', 'fail'], stopped: ['Stopped', 'off'], interrupted: ['Stopped', 'off'] };

export const pages = { agents: { title: 'Agents', render } };
export const agentTabs = {
  profile: { title: 'Profile', render: profileTab },
  tools: { title: 'Tools and skills', render: toolsTab },
};

/** The avatar element for an agent, for any page: avatarEl(agent, '' | 's' | 'l', state?). Marked with the agent's id so a new choice shows at once.
 *  state (optional): 'working' | 'waiting' | 'idle' | 'failed', or { state }; with none the avatar is calm and its eyes stay alive. */
export function avatarEl(agent, size = '', state = null) { const el = drawAvatar(agent, size, null, state); el.dataset.agent = agent?.id || ''; return el; }
/** This page's face for an agent: the role avatar of a built-in agent, else the owner's choice (or its letters). size '' | 'l'. */
let kitRef = null;
function face(a, size = '', state = null) {
  const r = roleAvOf(a);
  const el = r && kitRef ? kitRef.agentAv(r, { size: size === 'l' ? 'lg' : '' }) : avatarEl(a, size, state);
  el.dataset.agent = a?.id || ''; el.dataset.sz = size || '-'; if (state) el.dataset.st = state;
  if (r) el.setAttribute('aria-hidden', 'true');
  return el;
}
const STATE_OF = { run: 'working', slow: 'waiting', fail: 'failed', live: 'idle', off: 'idle' };   // the page's status kinds, as avatar states
const repaintAvatars = (a) => {
  for (const el of document.querySelectorAll('[data-agent]')) {
    if (el.dataset.agent !== a.id || !(el.classList.contains('agav') || el.classList.contains('av'))) continue;
    if (el.dataset.sz) { el.replaceWith(face(a, el.dataset.sz === '-' ? '' : el.dataset.sz, el.dataset.st || null)); continue; }
    if (el.classList.contains('agav')) el.replaceWith(avatarEl(a, ['s', 'l'].find(c => el.classList.contains(c)) || '', el.dataset.state || null));
  }
};
/** Told when the Profile tab saves the agent, so the header and the facts show it at once. */
let onSaved = null;
/** Told when the Tools tab saves which tools the agent may use, so the facts read the agent again at once. */
let onToolsSaved = null;

function css() {
  if (typeof document !== 'undefined' && !document.getElementById('agents-look-css')) document.head.append(Object.assign(document.createElement('link'), { id: 'agents-look-css', rel: 'stylesheet', href: '/modules/agents/ui.css' }));
}

async function render(el, ui, route) {
  const { h, api, btn, toast, icon } = ui;
  kitRef = ui; css();
  // every rule of this page sits under #view.agentsv; the view is made new for each page, so the class goes when it is left
  el.classList.add('agentsv');
  const list = h('div', { class: 'nrows alist', id: 'a-list' });
  const off = h('div', { class: 'nrows', id: 'a-off' });   // built-in agents not on the team, one click to hire back
  const det = h('section', { class: 'ag-det', id: 'a-det' });
  const count = ui.chip('', { kind: 'idle' }); count.classList.add('ag-count');
  // Hire is a quiet row at the end of the team (the template's last row), not a second fill
  const hireBtn = btn([icon('add'), 'Hire'], { kind: 'hire', id: 'a-hire', 'aria-label': 'Hire an agent', title: 'Hire an agent', onClick: () => hire(ui, (a) => { ui.go('agents', a.id, 'profile'); }) });
  // an agent someone shared as a file: the card that asks shows the whole file; it starts switched off
  const addFile = ui.iconBtn('upload', 'Add an agent from a file', { kind: 'sm quiet', id: 'a-file', onClick: async () => { try { (await import('/modules/agents/ui-files.js')).importAgentFile(ui, (a) => ui.go('agents', a.id, 'profile')); } catch { toast('The file could not open just now.', 'err'); } } });
  el.append(
    h('aside', { class: 'ag-left' },
      h('div', { class: 'ag-head' }, h('h2', { class: 'ptitle' }, 'Agents'), count, addFile),
      list, hireBtn, off),
    det);
  let alive = true; let cleanupTab = null;
  /** The open agent's header and facts, read again after a change (set by paintDetail). */
  let liveDetail = null;
  ui.onLeave(() => { alive = false; onSaved = null; onToolsSaved = null; liveDetail = null; try { cleanupTab?.(); } catch {} });
  let agents = []; let jobs = [];
  const setCount = () => { count.textContent = String(agents.length); count.setAttribute('aria-label', `${agents.length} ${agents.length === 1 ? 'agent' : 'agents'}`); count.title = count.getAttribute('aria-label'); };
  const pickId = () => route?.parts?.[0] && agents.some(a => a.id === route.parts[0]) ? route.parts[0] : (agents[1] || agents[0])?.id;
  const tabs = async () => Promise.all(tabsFor(ui.state.modules || [], (id) => ui.moduleOn(id)).map(async ([id, title, mod]) => {
    if (title) return [id, title, mod];
    try { return [id, (await ui.moduleUi(mod)).agentTabs?.[id]?.title || tabWords(id), mod]; } catch { return [id, tabWords(id), mod]; }
  }));
  /** [kind, one status word, the longer words for the hover text] */
  const jobLine = (a) => {
    const run = jobs.find(j => j.agentId === a.id && j.status === 'running'); const wait = jobs.find(j => j.agentId === a.id && j.status === 'waiting');
    const pend = ui.state.pendingApprovals.filter(x => x.agentId === a.id).length;
    if (wait || pend) return ['slow', 'Waiting', wait ? `Waiting for you on ${wait.title}` : `Waiting for you to approve ${pend > 1 ? pend + ' steps' : 'a step'}`];
    if (run) return ['run', 'Working', `Working on ${run.title}`];
    return ['off', 'Idle', 'Idle, ready for a task'];
  };
  const stChip = ([kind, word, long]) => { const c = kind === 'run' ? ui.chip(word, { kind: 'live', dot: true }) : kind === 'slow' ? ui.chip(word, { kind: 'slow', dot: true }) : ui.chip(word, { kind: 'idle' }); c.title = long; return c; };
  const modelWords = (a) => a.model?.main ? (a.model.main.model || a.model.main.provider || 'Its own model') : 'Desk default';
  // which models are there (the models module), read once per visit: it names where an agent's model runs
  let groups = null;
  const groupsP = ui.moduleOn?.('models') ? api('m/models/available').then(r => { groups = r; return r; }).catch(() => null) : Promise.resolve(null);
  async function load() {
    let gone = [];
    try { [agents, jobs, gone] = await Promise.all([api('agents').then(r => r.agents), api('jobs?limit=60').then(r => r.jobs).catch(() => []), api(API + 'retired').then(r => r.agents).catch(() => [])]); ui.state.agents = agents; } catch (e) { toast(e.message, 'err'); return; }
    if (!alive) return;
    setCount();
    const cur = pickId();
    paintList(cur);
    off.replaceChildren(...(gone.length ? [ui.section('Not on your team'), ...gone.map(a => {
      const line = a.line || agentLine(a);
      const r = ui.row({ name: line, lead: face(a), status: ui.chip('Off', { kind: 'idle' }) });
      r.classList.add('acard', 'offc'); r.querySelector('.nm')?.classList.add('ac-n'); r.title = [line, a.role].filter(Boolean).join(' · ');
      r.append(ui.iconBtn('add', 'Hire ' + line, { kind: 'sm', onClick: () => hireBack(a) }));
      return r;
    })] : []));
    const sel = list.querySelector('[aria-current]'); if (sel && list.scrollWidth > list.clientWidth) list.scrollLeft = sel.offsetLeft - list.offsetLeft - 8;   // narrow window: the chosen agent in view in the row
    await paintDetail(cur);
  }
  // a row is the avatar, the name and one status; what it does and its model are the hover text
  function paintList(cur) {
    const keep = list.scrollLeft;
    list.replaceChildren(...agents.map(a => {
      const st = jobLine(a);
      const r = ui.row({ name: agentLine(a), lead: face(a, '', STATE_OF[st[0]]), status: stChip(st), current: a.id === cur, onClick: () => ui.go('agents', a.id, route?.parts?.[1] || 'profile') });
      r.classList.add('acard'); r.querySelector('.nm')?.classList.add('ac-n');
      r.title = [agentLine(a), a.role, modelWords(a)].filter(Boolean).join(' · ');
      return r;
    }));
    list.scrollLeft = keep;
  }
  async function hireBack(a) {
    try {
      const r = await api(API + 'retired/' + encodeURIComponent(a.id) + '/hire', { method: 'POST', body: {} });
      if (ui.moduleOn('chat')) await api('m/chat/rooms/fit', { method: 'POST' });   // the same call first start makes; a room with two of its agents on comes back
      toast(r.message || `${a.line || agentLine(a)} joined your team.`, 'ok'); ui.go('agents', a.id, 'profile');
    } catch (e) { toast(e.message, 'err'); }
  }

  /** The three facts that matter, in sight on every tab: the model and where it runs, browser and computer, standing instructions. */
  // brief: the Profile tab, whose rows show the instructions in full, so the tile only says whether there are any
  function facts(a, d, { brief = false } = {}) {
    // the value of a model is its name in the code font ('code'; the shared provider tile class would draw a square)
    const fact = (ico, tone, val, lab, { code = false, own = false, title } = {}) => h('div', { class: 'fact', title: title || null },
      h('span', { class: 'ti ' + tone }, icon(ico)), h('div', { class: 'fv' }, h('div', { class: 'val' + (code ? ' code' : '') + (own ? ' own' : '') }, val), lab ? h('div', { class: 'lb' }, lab) : null));
    const main = a.model?.main || null;
    let model;
    if (!main) {
      // the desk default: where it starts says what leaves the PC, the same way as a model chosen by name
      const chain = String(groups?.defaultLabel || '').match(/^Desk default \((.+)\)$/)?.[1] || '';
      const first = chain.split(', then ')[0].trim();
      const local = /^(ollama|llama|lm studio)/i.test(first);
      const lab = !first ? null : local ? `On this PC · ${first} first` : `Online · ${first} first`;
      model = fact(local ? 'chip' : first ? 'online' : 'switch', local ? 'live' : first ? 'slow' : 'info', 'Desk default', lab, { title: groups?.defaultLabel || null });
    } else {
      const p = String(main.provider || ''); const g = (groups?.groups || []).find(x => x.provider === p);
      const name = main.model || g?.label || 'Its own model';
      if (p === 'ollama' || p === 'llama') model = fact('chip', 'live', name, 'On this PC', { code: !!main.model, title: name });
      else if (p.startsWith('lan:')) model = fact('online', 'info', name, g?.label || 'On your network', { code: !!main.model, title: name });
      else model = fact('online', 'slow', name, g ? 'Online · ' + String(g.label).replace(/ by .+$/, '') : 'Online', { code: !!main.model, title: g ? `${name} · Online · ${g.label}` : name });
    }
    const browserOn = ui.moduleOn?.('browser');
    const bt = d ? (d.tools || []).filter(t => t.module === 'browser') : null;
    const may = !browserOn ? 'Off' : bt == null ? null : bt.length && bt.every(t => t.on) ? 'Allowed' : 'Not allowed';
    const browser = may ? fact('monitor', may === 'Allowed' ? 'brand' : '', may, 'Browser') : null;
    const ins = String(a.instructions || '').trim();
    const rules = brief ? fact('file', ins ? 'brand' : '', ins ? 'Set' : 'None yet', 'Standing instructions')
      : fact('file', ins ? 'brand' : '', ins || 'None yet', 'Standing instructions', { own: !!ins, title: ins || null });
    return h('div', { class: 'facts', 'data-apd': 'agent-facts' }, model, browser, rules);
  }

  async function paintDetail(id) {
    const a = agents.find(x => x.id === id); if (!a) { det.replaceChildren(ui.empty('No agents yet', 'users')); return; }
    const avail = await tabs();
    const tabId = avail.some(t => t[0] === route?.parts?.[1]) ? route.parts[1] : 'profile';
    const st = jobLine(a);
    const body = h('div', { class: 'work-body' });
    // capsule tabs with icons (kit.tabs); the "seg" class stays for the page checks
    const bar = ui.tabs(avail.map(t => ({ label: t[1], icon: TAB_ICON[t[0]] || 'spark' })), avail.findIndex(t => t[0] === tabId), (o, i) => ui.go('agents', a.id, avail[i][0]));
    bar.classList.add('seg'); bar.setAttribute('aria-label', 'About this agent');
    // each tab's words in a span, so a narrow detail can show the other tabs as icons alone (named by aria-label and title)
    for (const b of bar.children) { const w = [...b.childNodes].find(n => n.nodeType === 3); if (!w) continue; const name = w.textContent; b.setAttribute('aria-label', name); b.title = name; w.replaceWith(h('span', { class: 'tl' }, name)); }
    const sure = comesBack(a);
    // the header: the name line (its role words carry the role-name hook) and, off the Profile tab, what it does.
    // No status chip here: the list row says it once, and the large avatar wears the state.
    const title = h('h3');
    const sub = h('div', { class: 'wh-s' });
    const brief = tabId === 'profile';
    const paintHead = (x) => {
      const role = roleOf(x), own = ownName(x);
      title.replaceChildren(...(role ? [own ? own + ' · ' : '', h('span', { 'data-apd': 'role-name' }, role)] : [agentLine(x)]));
      sub.replaceChildren(...(!brief && x.role ? [h('span', { class: 'sub own', title: x.role }, x.role)] : []));
      sub.hidden = !sub.childNodes.length;
    };
    paintHead(a);
    const factSlot = h('div', { class: 'fact-slot' }, facts(a, null, { brief }));
    det.replaceChildren(
      h('div', { class: 'work-head' }, face(a, 'l', STATE_OF[st[0]]),
        h('div', { class: 'wh-t' }, title, sub),
        h('span', { class: 'grow' }),
        h('div', { class: 'wh-a' },
          h('div', { class: 'row' },
            a.id !== 'coordinator' ? ui.iconBtn('share', 'Share as a file', { kind: 'quiet', 'data-agent-share': a.id, onClick: async () => { try { await (await import('/modules/agents/ui-files.js')).agentFile(ui, a); } catch { toast('The file could not open just now.', 'err'); } } }) : null,
            a.id !== 'coordinator' ? btn([icon('delete'), 'Retire'], { kind: 'danger', onClick: () => retire(a) }) : null,
            btn([icon('chat'), 'Chat'], { kind: 'tint', onClick: () => ui.go('chat', 'dm-' + a.id) })),
          a.id !== 'coordinator' && !sure ? ui.safety('Retiring cannot be undone', 'stop') : null)),
      factSlot, bar, body);
    const refacts = (x, d) => factSlot.replaceChildren(facts(x, d, { brief }));
    let detail = null;
    const readDetail = () => api(API + 'agents/' + encodeURIComponent(a.id)).then((d) => { detail = d; if (alive && det.contains(factSlot)) refacts(a, detail); }).catch(() => {});
    readDetail();
    groupsP.then(() => { if (alive && det.contains(factSlot)) refacts(a, detail); });
    onSaved = (x) => { if (x.id !== a.id) return; Object.assign(a, x); paintHead(a); refacts(a, detail); };
    onToolsSaved = (id) => { if (id === a.id) readDetail(); };
    // a change saved anywhere (the Model tab, the Tools tab, another window): the header and the facts read it again
    liveDetail = { id: a.id, refresh: (x) => { if (!det.contains(factSlot)) return; Object.assign(a, x); paintHead(a); refacts(a, detail); readDetail(); } };
    try { cleanupTab?.(); } catch {} cleanupTab = null;
    const t = avail.find(x => x[0] === tabId);
    try {
      let def = agentTabs[tabId];
      if (t[2] !== 'agents') { const mod = await ui.moduleUi(t[2]); def = mod.agentTabs?.[tabId]; }
      if (!def) { body.replaceChildren(ui.empty(`${t[1]} could not open.`)); return; }
      const out = await def.render(body, ui, a);
      if (typeof out === 'function') cleanupTab = out;
    } catch (e) { console.error(e); body.replaceChildren(ui.empty(`${t[1]} hit an error: ${e.message}`)); }
  }
  async function retire(a) {
    const gone = comesBack(a) ? 'Its chats and files stay; it stops taking work. You can hire it back.' : 'Its chats and files stay; it stops taking work. This cannot be undone.';
    if (!await ui.confirm(`Retire ${agentLine(a)}? ${gone}`, { ok: 'Retire', kind: 'stop' })) return;
    try { await api(API + 'agents/' + encodeURIComponent(a.id), { method: 'DELETE' }); toast(`${agentLine(a)} retired.`); ui.go('agents'); } catch (e) { toast(e.message, 'err'); }
  }
  let t = null; const soon = () => { clearTimeout(t); t = setTimeout(() => alive && load(), 300); };
  // an update (a rename, a model, tools): read the team again, repaint the rows and the open agent's header and facts,
  // without painting the open tab again (an edit in it stays as it is)
  ui.on('agents', (d) => {
    if (d?.change !== 'update') { soon(); return; }
    clearTimeout(t); t = setTimeout(async () => {
      if (!alive) return;
      try { agents = (await api('agents')).agents; ui.state.agents = agents; } catch { return; }
      if (!alive) return;
      setCount();
      const cur = liveDetail?.id || pickId();
      paintList(cur);
      const x = liveDetail && agents.find(a => a.id === liveDetail.id); if (x) liveDetail.refresh(x);
    }, 300);
  });
  ui.on('job', (j) => { if (j?.status && j.status !== 'running') soon(); });
  await load();
}

// ---------- Profile: rows of label and value, each with its edit button; how it looks, what it is good at, what it did lately.
// Text fields are saved through the core route PATCH /api/agents/:id, each with its tick.
async function profileTab(el, ui, agent) {
  const { h, api, btn, savedMark, statusChip, fmt, icon } = ui;
  let a = agent;
  const patch = async (p) => { a = await api('agents/' + encodeURIComponent(a.id), { method: 'PATCH', body: p }); const i = ui.state.agents?.findIndex(x => x.id === a.id); if (i >= 0) ui.state.agents[i] = a; try { onSaved?.(a); } catch {} return a; };

  /** One row: label, value, the edit button. Edit opens a box with Save and Cancel in the row; the tick answers the save. */
  const field = (label, key, { multiline = false, empty = 'Not set', quote = false, more = null, write = null } = {}) => {
    const mark = savedMark();
    const wrap = h('div', { class: 'pf', 'data-key': key });
    const name = `Edit ${label.toLowerCase()}`;
    const show = () => {
      const v = key === 'name' ? ownName(a) : (a[key] || '');
      wrap.classList.remove('editing');
      wrap.replaceChildren(h('span', { class: 'pf-l' }, label, more ? ui.hint(more, { title: label }) : null),
        h('span', { class: 'pf-v' + (v ? ' own' : ' none') + (multiline ? ' long' : ''), title: v && multiline ? v : null }, v ? (quote ? `"${v}"` : v) : empty),
        mark, ui.iconBtn('edit', name, { kind: 'sm quiet', onClick: edit }));
    };
    const edit = () => {
      const was = key === 'name' ? ownName(a) : (a[key] || '');
      const box = multiline ? h('textarea', { rows: key === 'instructions' ? 6 : 3, 'aria-label': label }, was) : h('input', { type: 'text', value: was, 'aria-label': label, maxlength: key === 'name' ? 40 : 200, placeholder: key === 'name' ? suggestName((ui.state.agents || []).map(ownName)) : '' });
      const save = async () => {
        const v = box.value.trim();
        // an empty name gives the agent back its role alone; one with no role (his own agent) needs a name
        if (key === 'name' && !v && !roleOf(a)) { mark.fail('a name cannot be empty'); box.focus(); return; }
        if (v === was) { show(); return; }
        const ok = await mark.run(() => patch({ [key]: key === 'name' ? storedName(v, roleOf(a)) : v }));
        if (ok) { show(); if (key === 'name' || key === 'role') ui.toast(`${label} saved. The next reply uses it.`, 'ok'); }
      };
      box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); show(); } else if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } });
      wrap.classList.add('editing');
      wrap.replaceChildren(h('span', { class: 'pf-l' }, label), mark, box,
        h('div', { class: 'row pf-act' }, btn([icon('check'), 'Save'], { kind: 'sm', onClick: save }), btn('Cancel', { kind: 'quiet sm', onClick: show }), multiline ? ui.hint('The next reply uses it.', { title: label }) : null),
        write ? writeWith(ui, { what: write, current: () => box.value, onDraft: (d) => { box.value = d.text; box.focus(); } }) : null);
      setTimeout(() => { box.focus(); box.setSelectionRange?.(box.value.length, box.value.length); }, 20);
    };
    show(); return wrap;
  };
  // the role words are the header's (data-apd role-name there); this tab does not say them again
  const hasRole = !!roleOf(a);

  // how it looks: the colour dots in one row and "Change", which opens the grid of drawings; a choice saves at once and shows
  // everywhere on the page. A built-in agent wears its role avatar until the owner chooses.
  const lookMark = savedMark();
  const grid = h('div', { class: 'avgrid', id: 'ag-avgrid', role: 'group', 'aria-label': 'Avatar', hidden: true });
  const hues = h('div', { class: 'avhues', role: 'group', 'aria-label': 'Colour' });
  const change = btn([icon('change'), 'Change'], { kind: 'ghost sm', 'data-apd': 'look-change', 'aria-expanded': 'false', 'aria-controls': 'ag-avgrid', onClick: () => { grid.hidden = !grid.hidden; change.setAttribute('aria-expanded', String(!grid.hidden)); } });
  const chosen = () => avatarValue(a.avatar);
  const cur = () => chosen() || defaultAvatar(a.id);
  const choose = async (next) => {
    const before = a.avatar;
    a = { ...a, avatar: next }; paintLook(); repaintAvatars(a);
    const ok = await lookMark.run(() => patch({ avatar: next }));
    if (!ok) { a = { ...a, avatar: before }; paintLook(); repaintAvatars(a); } else repaintAvatars(a);
  };
  const paintLook = () => {
    const c = cur(); const shown = chosen() || !roleAvOf(a);   // a role avatar is no choice from the grid yet
    grid.replaceChildren(...[{ id: LETTER, label: 'Letters' }, ...AVATARS].map(x => h('button', { type: 'button', class: 'avpick', title: x.label, 'aria-label': x.label, 'aria-pressed': String(shown && c.look === x.id), onclick: () => (!shown || c.look !== x.id) && choose({ look: x.id, colour: c.colour }) }, drawAvatar(a, '', { look: x.id, colour: c.colour }))));
    hues.replaceChildren(...COLOURS.map(x => h('button', { type: 'button', class: 'avhue', title: x.label, 'aria-label': x.label, 'aria-pressed': String(shown && c.colour === x.id), style: { background: `var(${x.token})` }, onclick: () => (!shown || c.colour !== x.id) && choose({ look: c.look, colour: x.id }) })));
  };
  paintLook();
  // Avatar motion: one switch for the whole desk (the setting ui.avatarMotion, saved through the settings route); on unless switched off
  const motionMark = savedMark();
  const motionOn = ui.state.settings?.[MOTION_KEY] !== false;
  const motion = ui.sw(motionOn, 'Avatar motion', async (on) => {
    const ok = await motionMark.run(() => api('settings', { body: { [MOTION_KEY]: on } }));
    if (ok) { if (ui.state.settings) ui.state.settings[MOTION_KEY] = on; setAvatarMotion(on); } else return false;
  });
  const motionRow = h('div', { class: 'pf', 'data-apd': 'motion-all' },
    h('span', { class: 'pf-l' }, 'Avatar motion', ui.hint('Blinking eyes and small movements. It stays still if your system asks for less motion.', { title: 'Avatar motion' })),
    h('span', { class: 'pf-v none' }, 'All agents'), motionMark, motion);

  const skills = h('div', { class: 'chips' }, ui.spinner());
  const lately = h('div', { class: 'jls' }, h('div', { class: 'sub' }, 'Reading the records…'));
  el.replaceChildren(h('div', { class: 'pgrid' },
    h('section', { class: 'box ag-who' }, ...[field('Name', 'name'), field(hasRole ? 'What it does' : 'Role', 'role', { empty: 'No role yet' }), field('Personality', 'personality', { multiline: true, empty: 'Talks plainly', write: 'personality' }),
      field('Standing instructions', 'instructions', { multiline: true, empty: 'None yet', quote: true, write: 'instructions' })].filter(Boolean)),
    h('section', { class: 'box ag-look' },
      h('div', { class: 'bh look' }, ui.section('Look'), lookMark, h('span', { class: 'grow' }), change), hues, grid, motionRow,
      h('div', { class: 'hr' }),
      ui.section('Good at', 'Switch skills on or off in Tools and skills.'), skills,
      h('div', { class: 'hr' }),
      ui.section('Recent work'), lately)));

  // skills from the agents module; last jobs from the desk's records (only what the records hold)
  api(API + 'agents/' + encodeURIComponent(a.id)).then((d) => {
    const on = (d.skills || []).filter(s => s.on);
    skills.replaceChildren(...(on.length ? on.map(s => { const c = ui.chip(s.title, { kind: 'plain' }); c.title = s.description || ''; return c; }) : [h('span', { class: 'sub' }, 'No skills on yet')]));
  }).catch(() => skills.replaceChildren(h('span', { class: 'sub' }, 'Skills could not be read just now.')));
  api('jobs?limit=200').then((r) => {
    const mine = (r.jobs || []).filter(j => j.agentId === a.id && !j.quiet).slice(0, 5);
    lately.replaceChildren(...(mine.length ? mine.map(j => { const [w, k] = JOB_WORDS[j.status] || [j.status, 'off']; return h('div', { class: 'jl' }, h('span', { class: 'jl-t' }, j.title || 'A job'), statusChip(w, k), h('span', { class: 'sub jl-w' }, fmt.when(j.finished || j.updated || j.created))); }) : [h('div', { class: 'jl-none' }, icon('clock'), 'Nothing yet.')]));
  }).catch(() => lately.replaceChildren(h('div', { class: 'sub' }, 'The records could not be read just now.')));
}

// ---------- Tools and skills: which Coordinator tools it may use; skill packs on or off
async function toolsTab(el, ui, agent) {
  const { h, api, btn, toast, sw, empty, icon } = ui;
  el.replaceChildren(ui.spinner());
  let d;
  try { d = await api(API + 'agents/' + encodeURIComponent(agent.id)); } catch (e) { el.replaceChildren(empty(ui.plainError(e))); return; }
  const toolMark = ui.savedMark(), skillMark = ui.savedMark();
  const off = new Set(d.tools.filter(t => !t.on).map(t => t.name));
  const on = new Set(d.skills.filter(s => s.on).map(s => s.id));
  const saveTools = async () => { await api(API + `agents/${encodeURIComponent(agent.id)}/tools`, { method: 'PUT', body: { off: [...off] } }); try { onToolsSaved?.(agent.id); } catch {} };
  const saveSkills = async () => { await api(API + `agents/${encodeURIComponent(agent.id)}/skills`, { method: 'PUT', body: { on: [...on] } }); };
  const byModule = new Map(); for (const t of d.tools) { if (!byModule.has(t.moduleName)) byModule.set(t.moduleName, []); byModule.get(t.moduleName).push(t); }
  // a row is the module and its switch; the tools it holds are the switch's description (read out by a screen reader, shown
  // under the name while the switch has keyboard focus) and the hover text
  const toolRows = [...byModule.entries()].map(([mod, ts], i) => {
    const names = ts.map(t => words(t.name)).join(', '); const tid = `ag-tools-${i}`;
    return h('div', { class: 'pf trow', title: names },
      h('span', { class: 'pf-v' }, mod, h('span', { class: 'tnames', id: tid }, names)),
      sw(ts.every(t => !off.has(t.name)), mod, async (v) => { for (const t of ts) v ? off.delete(t.name) : off.add(t.name); const ok = await toolMark.run(saveTools); if (!ok) for (const t of ts) v ? off.add(t.name) : off.delete(t.name); return ok; }, { 'aria-describedby': tid }));
  });
  const skillList = h('div', { class: 'skl' });
  const count = h('span', { class: 'chip idle' });
  const paintSkills = () => { count.textContent = `${on.size} on`; skillList.replaceChildren(...d.skills.map(s => h('div', { class: 'pf trow', title: s.description || null },
    h('span', { class: 'pf-v' }, s.title), ui.iconBtn('open', 'Read ' + s.title, { kind: 'sm quiet', onClick: () => showSkill(ui, s.id) }),
    // skill export (Part B, ui-files.js) joins here: its icon button beside Read, for the owner's own skills (s.custom)
    s.custom ? ui.iconBtn('download', 'Save ' + s.title + ' as a file', { kind: 'sm quiet', 'data-skill-save': s.id, onClick: async () => { try { await (await import('/modules/agents/ui-files.js')).skillFile(ui, s); } catch { ui.toast('The file could not open just now.', 'err'); } } }) : null,
    sw(on.has(s.id), s.title, async (v) => { v ? on.add(s.id) : on.delete(s.id); const ok = await skillMark.run(saveSkills); if (!ok) v ? on.delete(s.id) : on.add(s.id); count.textContent = `${on.size} on`; return ok; })))); };
  paintSkills();
  el.replaceChildren(h('div', { class: 'tgrid' },
    h('section', { class: 'box' },
      h('div', { class: 'bh' }, ui.section('Tools it may use', d.toolsToTick ? 'Its tools are held. Tick the ones it may use.' : undefined), toolMark),
      toolRows.length ? h('div', null, toolRows) : empty('No tools on yet', 'wrench')),
    h('section', { class: 'box' },
      h('div', { class: 'bh' }, ui.section('Skills', 'Short instruction packs. The agent follows the steps when an ask fits.'), count, skillMark, h('span', { class: 'grow' }),
        btn([icon('add'), 'New skill'], { kind: 'ghost sm', 'aria-label': 'Write a skill', title: 'Write a skill', onClick: () => newSkill(ui, async (s) => { d.skills.push({ ...s, on: true }); on.add(s.id); await saveSkills(); paintSkills(); }) }),
        ui.moduleOn?.('store') ? btn([icon('upload'), 'From a file'], { kind: 'ghost sm', 'aria-label': 'Add a skill from a file', title: 'Add a skill from a file', onClick: async () => { try { (await import('/modules/store/ui-add.js')).addSkill(ui, null); } catch { toast('The Store could not open just now.', 'err'); } } }) : null),
      ui.safety('Text only: never run', 'live'),
      skillList)));
}
/** New skill: its name, when to use it and its steps, written by the owner or drafted with a model; Save adds it. */
function newSkill(ui, added) {
  const { h, api, toast } = ui;
  const title = h('input', { type: 'text', maxlength: 80, placeholder: 'Supplier comparison', style: { width: '100%' } });
  const desc = h('input', { type: 'text', maxlength: 160, placeholder: 'When two or more quotes arrive', style: { width: '100%' } });
  const body = h('textarea', { rows: 6, maxlength: 4000, placeholder: '1. ...\n2. ...' });
  const lab = (t, x) => h('label', { class: 'f' }, t, x);
  ui.modal({ title: 'New skill', wide: true, body: h('div', { class: 'stack', 'data-apd': 'skill-new' }, lab('Name', title), lab('When to use it', desc), lab('Its steps, in plain words', body),
    writeWith(ui, { what: 'skill', current: () => ({ title: title.value, description: desc.value, body: body.value }), onDraft: (x) => { if (x.title) title.value = x.title; if (x.description) desc.value = x.description; body.value = x.body; body.focus(); } })),   // a draft with no name keeps the owner's own
  actions: [{ label: 'Cancel' }, { label: 'Save', kind: '', onClick: async () => {
    if (!title.value.trim() || !body.value.trim()) { toast('A skill needs a name and its steps.', 'err'); return false; }
    try { const s = await api(API + 'skills', { body: { title: title.value.trim(), description: desc.value.trim(), body: body.value.trim() } }); await added(s); toast('Skill added and switched on.', 'ok'); }
    catch (e) { toast(e.message, 'err'); return false; }
  } }] });
  setTimeout(() => title.focus(), 30);
}
async function showSkill(ui, id) {
  try { const s = await ui.api(API + 'skills/' + encodeURIComponent(id)); ui.modal({ title: s.title, body: ui.h('div', { style: { maxHeight: '60vh', overflow: 'auto' } }, ui.md(s.body)), actions: [{ label: 'Close' }], wide: true }); } catch (e) { ui.toast(e.message, 'err'); }
}

// ---------- Hire: pick a role (its identity), then a name if you like (a suggestion you can change or clear)
const OWN = '__own';
async function hire(ui, done) {
  const { h, api, toast } = ui;
  let cat; try { cat = await api(API + 'catalog'); } catch (e) { toast(ui.plainError ? ui.plainError(e) : e.message, 'err'); return; }
  const roles = cat.roles || [];
  const taken = (ui.state.agents || []).map(ownName);
  const role = h('select', { style: { width: '100%' }, 'aria-label': 'Role' }, roles.map(r => h('option', { value: r.id }, r.blocked ? `${r.label} (needs ${r.moduleName})` : r.label)), h('option', { value: OWN }, 'Your own role'));
  const name = h('input', { type: 'text', maxlength: 40, value: suggestName(taken), placeholder: 'Leave empty to use the role', style: { width: '100%' } });
  const about = h('div', { class: 'hire-about', 'data-apd': 'hire-about' });
  const ownRole = h('input', { type: 'text', placeholder: 'What it does', style: { width: '100%' } });
  const pers = h('textarea', { placeholder: 'How it talks' });
  const ins = h('textarea', { rows: 4, maxlength: 4000, placeholder: 'Rules it keeps in every task' });
  const lab = (t, x) => h('label', { class: 'f' }, t, x);
  const ownBox = h('div', { class: 'stack', hidden: true }, lab('Role', ownRole), lab('Personality', pers), lab('Standing instructions', ins),
    writeWith(ui, { what: 'instructions', current: () => ins.value, onDraft: (x) => { ins.value = x.text; ins.focus(); } }));
  const cur = () => roles.find(r => r.id === role.value) || null;
  const paint = () => {
    const r = cur(); ownBox.hidden = !!r;
    about.replaceChildren(...(r ? [h('div', null, r.line + '.'), r.goodAt.length ? h('div', { class: 'sub' }, 'Good at: ' + r.goodAt.join(', ') + '.') : null, r.blocked ? h('div', { class: 'sub', role: 'status', 'data-apd': 'hire-blocked' }, r.blocked) : null].filter(Boolean) : [h('div', { class: 'sub' }, 'Your own agent: give it a name, the work it does and how it talks.')]));
  };
  role.onchange = paint; paint();
  ui.modal({ title: 'Hire an agent', body: h('div', { class: 'stack' }, lab('Role', role), about, lab('Name (you can change it)', name), ownBox), actions: [{ label: 'Cancel' }, { label: 'Hire', kind: '', onClick: async () => {
    const r = cur(); const n = name.value.trim();
    if (r?.blocked) { toast(r.blocked, 'err'); return false; }
    if (!r && !n) { toast('Give your own agent a name.', 'err'); return false; }
    try {
      const a = await api(API + 'hire', { body: r ? { roleId: r.id, name: n } : { name: n, role: ownRole.value.trim(), personality: pers.value.trim(), instructions: ins.value.trim() } });
      toast(a.message || `${a.line || agentLine(a)} joined your team.`, 'ok'); done?.(a);
    } catch (e) { toast(e.message, 'err'); return false; }
  } }] });
  setTimeout(() => role.focus(), 30);
}

function words(name) { return String(name).replace(/_/g, ' '); }

/** "Write it with a model": the Store's writer and its one model picker (modules/store/ui-picker.js), where the Store is on.
 *  The draft goes into the page's own boxes; the page's Save keeps it, nothing before. */
function writeWith(ui, opts) {
  if (!ui.moduleOn?.('store')) return null;
  const slot = ui.h('div', { style: { flex: '1 1 100%', minWidth: '0' } });
  import('/modules/store/ui-picker.js').then((m) => slot.replaceChildren(m.writeWith(ui, opts))).catch(() => {});
  return slot;
}
