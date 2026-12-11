// Models page and the agent tab "Model".
import { drawMyModels } from './ui-my-models.js';
import { tabKit, drawKit, keepFocus } from './ui-kit.js';
import { tabDownloads as dlTab, drawDownloads as dlDraw } from './ui-downloads.js';
import { privacyOf, limitOf, planOf } from './ui-plans.js';
const API = 'm/models/';
const UNSAFE = /uncensor|abliterat/i;
/** The owner's five ways to rotate several keys of one provider: id, sign, name, what it does (behind the "i"). */
const ROTATE = [
  ['one', 'key', 'One key only', 'Only your first key is used. At its limit, this provider waits. A refused key lets the next one answer.'],
  ['next', 'forward', 'Next key at a limit', 'Your first key answers; at its limit, your next key does.'],
  ['turns', 'refresh', 'Take turns', 'Each ask starts at your next key in turn. At a limit, the next key answers.'],
  ['least', 'bars', 'Least used today', 'Each ask starts at the key with the fewest calls today. At a limit, the next key answers.'],
  ['free', 'coins', 'Free keys first', 'Keys marked free answer first. Paid keys only after, and only while Paid model calls is on.'],
];

/** The day a provider's terms were read, from the server's own words "(read 7 Dec 2026)", as a plain ISO day. */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function readDay(said) {
  const m = /\(read (\d{1,2}) ([A-Z][a-z]{2}) (\d{4})\)/.exec(String(said || '')); const i = m ? MON.indexOf(m[2]) : -1;
  return i < 0 ? null : `${m[3]}-${String(i + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function css() {
  if (document.getElementById('models-css')) return;
  document.head.append(Object.assign(document.createElement('link'), { id: 'models-css', rel: 'stylesheet', href: '/modules/models/ui.css' }));
}
const initials = (s) => String(s || '?').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const secs = (ms) => (Math.max(0, Number(ms) || 0) / 1000).toFixed(1) + ' s';
// Why a test failed: the provider could not be reached (network, offline, no answer in time), or it answered and refused the key.
// Only a real refusal is called refused. Anything else is left unnamed.
// The desk's failure kind decides when the test carries one (why, or a code that names a kind); the words of the desk's
// own lines are read only for a test saved before it carried one. "Not available" (no working key, or one cooling down)
// is neither: nothing was tried.
const UNREACHED_KINDS = new Set(['not_online', 'offline', 'no_answer', 'timeout', 'broke', 'stalled']);
const OTHER_KINDS = new Set(['busy', 'no_credit', 'not_found', 'provider_fault', 'failed', 'not_available', 'spend_limit', 'no_tools', 'halted', 'stopped']);
const UNREACHED = /nothing answers|no answer|could not reach|not online|connection broke|fetch failed|offline|ECONN|ENOTFOUND|EAI_AGAIN|timed? ?out/i;
const REFUSED = /refused|HTTP 40[13]/i;
export const failKind = (t) => {
  if (!t || t.ok || t.skipped) return null;
  const kind = String(t.why || t.code || ''); const words = String(t.error || '');
  if (UNREACHED_KINDS.has(kind)) return 'unreached';
  if (kind === 'refused') return 'refused';
  if (OTHER_KINDS.has(kind)) return 'other';
  if (/^not available\b/i.test(words)) return 'other';
  return UNREACHED.test(words) ? 'unreached' : REFUSED.test(words) ? 'refused' : 'other';
};
/** The chip on a provider's row: its key count, or what the last tests of every key in use say. */
export function keyChipWords(keys) {
  if (!keys.length) return ['No key', ''];
  const on = keys.filter(k => k.enabled); const good = on.some(k => k.test?.ok);
  const kinds = on.map(k => failKind(k.test));
  if (on.length && kinds.every(k => k === 'refused')) return ['Key refused', 'stop'];
  if (on.length && kinds.every(k => k === 'unreached')) return ['Could not be reached', 'wait'];
  return [`${keys.length} key${keys.length > 1 ? 's' : ''}`, good || !on.length ? (on.length ? 'ok' : '') : ''];
}
/** The last Test: a pill, and under it why it failed (or what a local model said), with the time of the test. */
function testLine(t, ui) {
  if (!t) return null;
  const when = 'tested ' + ui.fmt.when(t.at);
  if (t.ok) {
    const text = `Answers · ${secs(t.ms)} · ${t.model}`;
    return ui.h('span', { class: 'mdl-test' }, ui.h('span', { class: 'chip live', title: `${text} · ${when}` }, text),
      t.said ? ui.h('span', { class: 'sub mdl-reason', 'data-apd': 'test-said' }, `It said: "${t.said}" · ${when}`) : null);
  }
  return ui.h('span', { class: 'mdl-test' }, ui.h('span', { class: 'chip stop' }, failKind(t) === 'unreached' ? 'Could not be reached' : 'Does not answer'),
    ui.h('span', { class: 'sub mdl-reason', 'data-apd': 'test-reason' }, `${t.error || 'No reason was given.'} · ${when}`));
}

// ---------- the model picker (Models › Per agent, and the agent tab)
const enc = (p, m) => p + '\u0001' + (m || '');
function pickerSelect(ui, groups, current, { noneLabel, apd }) {
  const sel = ui.h('select', { 'aria-label': apd === 'model-main' ? 'Main model' : 'Fallback model', 'data-apd': apd });
  // The desk default names its whole chain, which does not fit a table column: the option shows the short name, the
  // full chain is its title (and the line under the table).
  const short = String(noneLabel).replace(/\s*\(.*\)$/, '');
  sel.append(ui.h('option', { value: '', title: short !== noneLabel ? noneLabel : null }, short));
  let found = !current;
  for (const g of groups) {
    const og = ui.h('optgroup', { label: g.label });
    for (const m of g.models) {
      const v = enc(g.provider, m); const on = current && current.provider === g.provider && (current.model || '') === m;
      if (on) found = true;
      const why = g.failing?.[m];
      // A model whose last real call failed is marked, and stays selectable: the quota may reset, and the door falls back anyway.
      og.append(ui.h('option', { value: v, selected: on }, (m === 'auto' ? 'auto (rotates the free models)' : m) + (why ? ` (${why})` : '')));
    }
    sel.append(og);
  }
  sel.missing = !found;
  const tip = () => { const o = sel.selectedOptions?.[0]; sel.title = o ? (o.title || o.textContent) : ''; };   // the whole choice, for when the box cuts it
  sel.addEventListener('change', tip); tip();
  return sel;
}
const decode = (v) => { if (!v) return null; const [provider, model] = v.split('\u0001'); return { provider, model: model || null }; };
function savedName(ui, groups, m) { if (!m) return ''; const g = groups.find(x => x.provider === m.provider); return `${g?.label || (m.provider === 'router' ? 'Free API' : m.provider.startsWith('lan:') ? 'a LAN node' : m.provider)} · ${m.model || 'auto'}`; }

function agentModelRow(ui, agent, groups, { compact = false } = {}) {
  const main = pickerSelect(ui, groups, agent.model?.main, { noneLabel: groups.defaultLabel || 'Desk default', apd: 'model-main' });
  const fb = pickerSelect(ui, groups, agent.model?.fallback, { noneLabel: 'No fallback', apd: 'model-fallback' });
  const note = ui.h('span', { class: 'sub' });
  const warn = [main.missing && `Saved main ${savedName(ui, groups, agent.model.main)} is not reachable now.`, fb.missing && `Saved fallback ${savedName(ui, groups, agent.model.fallback)} is not reachable now.`].filter(Boolean).join(' ');
  if (warn) note.textContent = warn;
  // every choice saves the moment it is made and answers with the kit's tick (or the reason, with the old choice back)
  const mark = ui.savedMark();
  const old = { main: main.value, fb: fb.value };
  const save = (sel, key) => mark.run(async () => {
    const a = await ui.api('agents/' + encodeURIComponent(agent.id), { method: 'PATCH', body: { model: { main: decode(main.value), fallback: decode(fb.value) } } });
    Object.assign(agent, a); old.main = main.value; old.fb = fb.value; if (note.textContent && !warn) note.textContent = '';
  }, { field: sel, old: old[key] });
  main.addEventListener('change', () => save(main, 'main')); fb.addEventListener('change', () => save(fb, 'fb'));
  return { main, fb, note, mark, compact };
}

async function availableGroups(ui) { const r = await ui.api(API + 'available'); const g = r.groups; g.defaultLabel = r.defaultLabel; return g; }
const groupNotes = (ui, groups) => groups.filter(g => g.note).map(g => ui.h('p', { class: 'mdl-warn', 'data-apd': 'model-note' }, g.note));

// ---------- agent tab
export const agentTabs = {
  model: {
    title: 'Model',
    async render(el, ui, agent) {
      css(); el.replaceChildren(ui.spinner());
      const groups = await availableGroups(ui);
      const r = agentModelRow(ui, agent, groups);
      const out = ui.h('div', { class: 'sub' });
      const test = ui.btn([ui.icon('retry'), 'Test this agent'], { kind: 'ghost sm', onClick: async () => {
        test.disabled = true; out.textContent = 'Asking…';
        try { const t = await ui.api(API + 'test-agent', { body: { agentId: agent.id } }); out.textContent = t.ok ? `${t.label} answered in ${secs(t.ms)}${t.fallbackUsed ? ' (after a fallback)' : ''}.` : t.error; }
        catch (e) { out.textContent = ui.plainError(e); } finally { test.disabled = false; }
      } });
      // the t5 form: label left, choice right; the explanations behind the "i"
      el.replaceChildren(ui.card({ class: 'mdl-tab' },
        ui.h('h3', null, 'Model', ui.hint('Each choice is saved as you make it. Only models that answer or are installed now are offered. Every reply names the model that answered.', { title: 'Model' })),
        ui.h('label', { class: 'mdl-f mdl-f3' }, ui.h('span', null, 'Main model'), r.main, ui.h('span', { class: 'mdl-fm' })),
        ui.h('label', { class: 'mdl-f mdl-f3' }, ui.h('span', null, 'Fallback'), r.fb, ui.h('span', { class: 'mdl-fm' }, r.mark)),
        r.note, ...groupNotes(ui, groups), ui.h('div', { class: 'row mdl-tabtest' }, test, out)));
    },
  },
};

// ---------- the page (template t4, the board): title, value tiles, Active now cards, capsule tabs, then each tab.
// The page's look lives in ui.css, every rule under .view.mdlc. Explanations sit behind ui.hint; safety, privacy and cost
// lines stay in plain sight with their icon (ui.safety).
// a provider's mark: its letters on its own gradient (never a real logo)
const MONO = { router: '', ollama: 'ol', llama: 'ol', openrouter: 'or', gemini: 'gg', groq: 'gq', mistral: 'mi', cerebras: 'cb', serper: 'se', tavily: 'ta' };
const HUES = ['or', 'gg', 'gq', 'mi', 'cb', 'se', 'ta', 'ol'];
const monoClass = (id) => id in MONO ? MONO[id] : HUES[[...String(id)].reduce((s, c) => s + c.charCodeAt(0), 0) % HUES.length];
// two letters always: a one-word name gives its first two ("Groq" GR), a known one its usual pair ("OpenRouter" OR)
const LETTERS = { router: 'AP', openrouter: 'OR', groq: 'GQ', gemini: 'GG', mistral: 'MI', cerebras: 'CB', ollama: 'OL', llama: 'LC', serper: 'SE', tavily: 'TA', lan: 'LN' };
const letters = (id, name) => LETTERS[id] || (initials(name).length > 1 ? initials(name) : String(name || id).replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase());
const mono = (ui, id, name, small) => ui.h('span', { class: 'mono ' + (small ? 's ' : '') + monoClass(id), 'aria-hidden': 'true' }, letters(id, name));
const SLOW_MS = 8000;
/** What a key's last test says, in the words on its row. */
// a held key: a paid provider's waits for Paid model calls; a sign-up provider's is also called once it is marked Free tier
const HELD = { always: ['Held: Paid model calls are off', 'No key of it is called while Paid model calls is off; its last test is kept'],
  account: ['Held until marked Free tier or paid calls on', 'Not called while Paid model calls is off, unless you mark it Free tier (only if it is on a free plan); its last test is kept'] };
function keyWords(t, testing, held) {
  if (testing) return { kind: 'run', text: 'Testing this key…' };
  if (held) return { kind: 'held', text: (HELD[held] || HELD.always)[0] };
  if (!t) return { kind: '', text: '' };   // no test yet: the row's Test button is the next step, nothing more is said
  if (t.ok) return { kind: 'ok', text: `Key works, answered in ${secs(t.ms)}` };
  if (t.skipped) return { kind: '', text: t.error };
  return { kind: 'fail', text: t.error || 'It did not answer.' };
}
function keyRow(ui, { label, sub, test, testing, actions, held = false }) {
  const w = keyWords(test, testing, held);
  const mark = ui.h('span', { class: 'mdl-tick', 'aria-hidden': 'true' });
  if (w.kind === 'run') mark.append(ui.spinner()); else if (w.kind === 'held') mark.append(ui.icon('minus')); else if (w.kind === 'fail' || w.kind === 'ok') mark.append(ui.icon(w.kind === 'ok' ? 'check' : 'close'));
  // a key: its name and one status (the last test); when it was added is the hover text, its value is never shown
  return ui.h('div', { class: 'mdl-keyrow ' + w.kind, 'data-apd': 'key-row' }, mark,
    ui.h('div', { class: 'n', title: sub }, ui.h('span', { class: 'kn mdl-nm' }, label), ui.h('em', { 'data-apd': 'key-result', title: held ? (HELD[held] || HELD.always)[1] : test?.at ? 'tested ' + ui.fmt.when(test.at) : null }, w.text),
      // the server's own sentence for a held key (which switch, and the Free tier way out) behind an "i"
      held && test?.skipped && test.error ? ui.hint(test.error, { title: 'Held' }) : null),
    ui.h('div', { class: 'mdl-kact' }, ...actions.filter(Boolean)));
}
/** Whether another key on the same service is on and not resting, so a resting one is covered. */
const otherKey = (k, keys) => (keys || []).some(o => o.id !== k.id && o.enabled && !o.resting);
const restWords = (k, keys) => !k.resting ? '' : (k.resting === 'refused' ? ' · refused' : ' · resting') + (otherKey(k, keys) ? ', the next key is used' : ', no other key to use');
/** A key's last test, without the sentence about the next key when there is none. */
const lastKeyTest = (k, keys) => k.test && !otherKey(k, keys) && /next key/i.test(k.test.error || '') ? { ...k.test, error: k.test.error.replace(/\s*The next key is used[^.]*\.?/i, '') } : k.test;
// a form row (template t5): the label on the left, the control on the right, no wider than it needs
const field = (ui, label, input) => ui.h('label', { class: 'mdl-f' }, ui.h('span', null, label), input);
// a name (a model, a provider, a file): the word counts of the page leave names out, so they carry this class
const nm = (ui, text, attrs = {}) => ui.h('span', { class: 'mdl-nm', ...attrs }, text);
// the old pill kinds of the desk's own words (ok | wait | stop | run | '') as the status chips of the new look
const CHIP = { ok: 'live', wait: 'slow', stop: 'stop', run: 'info', '': 'idle', live: 'live', slow: 'slow', fail: 'stop', off: 'idle' };
const stChip = (ui, text, kind = '') => ui.chip(text, { kind: CHIP[kind] || 'idle', dot: true });
// an "i" that a test or a link can find by its hook
const hintAt = (ui, text, title, apd) => { const b = ui.hint(text, { title }); b.setAttribute('data-apd', apd); return b; };
// a button with its icon; label() changes the words and keeps the icon
// a stamp whose own words start with "times estimated" (no day before it) starts with a capital
const firstUp = (el) => { const t = el?.querySelector('.stamp-t > span:last-child'); if (t && /^[a-z]/.test(t.textContent)) t.textContent = t.textContent[0].toUpperCase() + t.textContent.slice(1); return el; };
const ibtn = (ui, name, text, opts = {}) => { const b = ui.btn([ui.icon(name), text], opts); b.label = (t) => b.replaceChildren(ui.icon(name), t); return b; };

export const pages = {
  models: {
    title: 'Models',
    async render(el, ui, route) {
      css();
      el.classList.add('mdlc', 'scroll');
      const st = { tab: 0, open: null, data: null, groups: [], hw: null, ollama: null, loras: null, ll: null, usage: null, jobs: {}, testing: {}, autoDone: new Set(), many: false };
      // a link from another page (Get more from your desk): #/models?open=<provider or svc:id>, ?tab=<tab name>&cat=<kind>
      const q = route?.params || {}; if (q.open) st.open = String(q.open); if (q.cat) st.cat = String(q.cat);
      const head = ui.h('div', { class: 'mdl-head' });
      // the head's facts, one row of signs: what answers first, how many are active (a button to their cards), the room for a model
      const tiles = ui.h('div', { class: 'mdl-facts mdl-hfacts', 'data-apd': 'model-tiles' });
      const act = ui.h('div', { class: 'mdl-cards', 'data-apd': 'active-cards' });
      const body = ui.h('div', { class: 'mdl-tabbody', role: 'tabpanel' });
      body.addEventListener('focusout', () => setTimeout(() => { if (st.dirty && st.tab === T('Providers and keys') && !body.contains(document.activeElement)) { st.dirty = false; drawProviders(); } }, 0));
      const TAB_HELP = { 'Find more models': 'Search Hugging Face for model files the desk\'s own engine can run', Downloads: 'Models listed by what they are for, with what fits this PC', Router: 'The free models the desk uses when you have no key of your own', LoRAs: 'Small add-on files that change how a local model answers', Nodes: 'Other PCs on your network that run models' };
      // Your kit first: the default tab while nothing local is installed (decided on the first load), else Providers and keys
      const TABS = ['Your kit', 'Providers and keys', 'Per agent', 'Router', 'Local models', 'Downloads', 'LoRAs', 'Nodes', 'Usage', 'Find more models'];
      const T = (name) => TABS.indexOf(name);
      st.tab = T('Providers and keys');
      if (q.tab && TABS.includes(q.tab)) st.tab = TABS.indexOf(q.tab); else if (!q.open) st.tabAuto = true;
      // #/models?tab=Downloads&starter=1 (the set-up list): the starter set is now Your kit
      if (q.starter) { st.tab = T('Your kit'); st.tabAuto = false; }
      // the same tab names for links (?tab=Providers and keys ...); the bar shows a shorter word where one fits, with its icon
      const TAB_LOOK = { 'Your kit': ['Your kit', 'kit'], 'Providers and keys': ['Providers', 'key'], 'Per agent': ['Agents', 'users'], Router: ['Router', 'switch'], 'Local models': ['Local', 'chip'], Downloads: ['Downloads', 'download'], LoRAs: ['LoRAs', 'layers'], Nodes: ['Nodes', 'nodes'], Usage: ['Usage', 'bars'], 'Find more models': ['Find', 'search'] };
      const tabs = ui.tabs(TABS.map(t => ({ label: TAB_LOOK[t][0], icon: TAB_LOOK[t][1] })), st.tab, (_, i) => goTab(i));
      [...tabs.children].forEach((b, i) => { b.title = TAB_HELP[TABS[i]] || (TAB_LOOK[TABS[i]][0] !== TABS[i] ? TABS[i] : ''); b.dataset.tab = TABS[i]; });
      tabs.setAttribute('aria-label', 'Models');
      const goTab = (i) => { st.tab = i; st.tabAuto = false; [...tabs.children].forEach((b, k) => b.setAttribute('aria-selected', String(k === i))); drawTab(); };
      // one brand fill per view: on Your kit, Get kit is the brand button and Test all is drawn plain
      const markTab = () => { el.classList.toggle('mdl-kiton', st.tab === T('Your kit')); el.classList.toggle('mdl-roomed', st.tab === T('Your kit') || st.tab === T('Downloads')); };
      // what leaves the PC, said while the desk is online; offline, the green sub-line in the head says it instead
      const cloudLine = ui.h('span', { class: 'mdl-cloud' });
      // Add a provider: the board's quiet last card, or this capsule when the cards fill their rows exactly
      const addHead = ibtn(ui, 'add', 'Add provider', { kind: 'quiet sm', 'data-apd': 'add-provider-head', hidden: true, onClick: () => addProvider() });
      // the compact head (title, Test all, one row of facts with the cloud line), then the tab bar; Active now lives on Providers and keys
      const actLbl = ui.section('Active now'); actLbl.setAttribute('tabindex', '-1');   // "N active" moves the focus here
      const actHead = ui.h('div', { class: 'mdl-acthead' }, actLbl, ui.h('span', { class: 'mdl-actr' }, addHead));
      el.replaceChildren(ui.h('div', { class: 'mdl-top' }, head, ui.h('div', { class: 'mdl-hrow' }, tiles, cloudLine)), ui.h('div', { class: 'mdl-area' }, tabs, body));
      ui.tabbarEdges?.(tabs);   // at phone width the bar scrolls: the side that goes on fades, the open tab is in view

      const set = async (patch) => { const r = await ui.api('settings', { body: patch }); Object.assign(ui.state.settings, patch); return r; };
      async function load() {
        const [d, g, sv] = await Promise.all([ui.api(API + 'overview'), availableGroups(ui), ui.api(API + 'services').catch(() => ({ services: [], many: false }))]);
        // a service no part of this version uses gets no key box, unless a key is already saved (so it can be removed)
        st.data = d; st.groups = g; st.services = (sv.services || []).filter(v => v.built !== false || v.hasKey); st.many = !!sv.many;
        if (!st.open) st.open = d.providers.find(p => p.keys.length)?.id || 'openrouter';
        // the first load decides the default tab: Your kit while nothing local is installed (the desk's engine or Ollama models)
        if (st.tabAuto) { st.tabAuto = false; const local = d.active.some(a => a.provider === 'llama' || (a.provider === 'ollama' && a.ok && (a.models || []).length)); st.tab = local ? T('Providers and keys') : T('Your kit'); st.kitScroll = !local; [...tabs.children].forEach((b, k) => b.setAttribute('aria-selected', String(k === st.tab))); }
        drawHead(); drawTiles(); drawActive();
        // what this PC can hold, from the same hardware facts as Local models and Nodes; no tile until the desk says it
        if (!st.hw && !st.hwAsked) { st.hwAsked = true; ui.api(API + 'hardware').then((hw) => { st.hw = hw; drawTiles(); }).catch(() => {}); }
        // never redraw under the owner's typing: a field being filled in waits until he leaves it
        if (st.tab === T('Providers and keys')) { if (body.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) st.dirty = true; else drawProviders(); }
        autoLocal();
      }
      /** One test with the footer line saying what runs; the page is drawn again when it ends. */
      async function testing(text, fn) { const end = ui.announce(text); try { return await fn(); } finally { end(); } }

      // ----- header: the page title, and Test all with how the last one went
      function drawHead() {
        const d = st.data; const s = d.testAll;
        const say = ui.h('span', { class: 'say', 'data-apd': 'test-all-result' });
        if (s) say.append(ui.h('span', { class: s.ok === s.total ? 'ok' : 'bad' }, s.ok === s.total ? `All ${s.total} answered` : `${s.ok} of ${s.total} answered, ${s.total - s.ok} did not`), ` · tested ${ui.fmt.when(s.at)}`);
        else say.hidden = true;   // nothing tested yet: each card says so
        const word = s ? 'Test again' : 'Test all';
        const testAll = ibtn(ui, 'retry', word, { kind: 'tint', 'data-apd': 'test-all', title: 'Each active model answers one short question', onClick: async () => {
          testAll.disabled = true; testAll.label('Testing…');
          try { await testing('Testing every active model…', () => ui.api(API + 'test-all', { method: 'POST' })); await load(); }
          catch (e) { ui.toast(e.message, 'err'); testAll.disabled = false; testAll.label(word); }
        } });
        const t = ui.pageTitle('Models');
        // one sub-line: online, the promise of the page; offline, the reassurance that nothing leaves the network
        t.querySelector('.t').append(d.online
          ? ui.h('p', { class: 'psub' }, 'Every reply names the model that answered', ui.hint('Only models that answer or are installed now are offered.', { title: 'Models' }))
          : ui.h('p', { class: 'psub', 'data-apd': 'offline-line' }, ui.safety('Offline: nothing leaves your network', 'live', 'shield'), ui.hint('Only models on this PC and LAN nodes answer.', { title: 'Offline' })));
        head.replaceChildren(t, ui.h('div', { class: 'mdl-retest' }, say, testAll));
      }
      /** The head's facts: only what the desk gave (a fact with no value is not drawn), one row of signs. */
      function drawTiles() {
        const d = st.data; if (!d) return;
        const live = d.active.filter(a => a.ok && !heldProv(a)).length;   // a provider whose every key is held is not active
        // the model the desk tries first: the first link of its own chain, as the desk names it ("Desk default (Free API, then ...)")
        const chain = st.groups?.defaultLabel || ''; const first = (/\(([^,)]+)/.exec(chain) || [])[1]?.trim() || null;
        const local = d.active.find(a => a.ok && (a.provider === 'llama' || (a.provider === 'ollama' && (a.models || []).length)));
        const localName = local ? (local.provider === 'llama' ? local.name : local.model || (local.models || [])[0]) : null;
        // offline the cloud link of the chain does not answer, so it is left out (the cards say what answers)
        const t1 = d.online && first ? ui.num(first, { icon: 'models', unit: 'answers first', label: `Answers first: ${chain}` }) : null;
        const t3 = localName ? ui.num(localName, { icon: 'chip', unit: 'on this PC', label: `Runs on this PC: ${localName}` }) : null;
        if (t1) t1.classList.add('mdl-nm'); if (t3) t3.classList.add('mdl-nm');
        // "N active" opens Providers and keys at the Active now cards (said there once, not again here)
        const n = ui.h('button', { type: 'button', class: 'chip ' + (live ? 'live' : 'slow') + ' mdl-hact', 'data-apd': 'active-count', 'aria-label': `${live} active: see them under Providers and keys`, title: `${live} active: see them under Providers and keys`, onclick: () => showActive() },
          ui.icon(live ? 'check' : 'minus'), `${live} active`);
        const room = st.hw && st.hw.budgetGb != null ? ui.num(`${st.hw.budgetGb} GB`, { icon: 'drive', unit: 'room', label: `Room for a model: ${st.hw.budgetGb} GB${st.hw.line ? '. ' + st.hw.line : ''}` }) : null;
        if (room) room.classList.add('mdl-room');
        tiles.replaceChildren(...[t1, n, t3, room].filter(Boolean));
      }
      /** Providers and keys, with the Active now cards brought into sight. */
      // the keyboard goes there too: the Active now heading takes the focus
      function showActive() { if (st.tab !== T('Providers and keys')) goTab(T('Providers and keys')); setTimeout(() => { const h = body.querySelector('.mdl-acthead .lbl'); if (!h) return; h.scrollIntoView?.({ block: 'nearest' }); h.focus?.({ preventScroll: true }); }, 0); }
      function testBtn(args, after, { label, round = false } = {}) {
        // on a board card the Test is a round icon button (its name says what it tests); its words show in its hover text
        const onClick = async () => {
          b.disabled = true; b.label('Testing…');
          // a local model that is not in memory yet is loaded by its first call, which can take a minute or two
          if (args.provider === 'llama') ui.api('local-engine').then(r => { if (r.phase !== 'running' && b.disabled) { b.label('Starting the local model…'); b.title = 'Its first call loads it into memory. This can take a minute or two on a laptop.'; } }).catch(() => {});
          if (args.provider === 'ollama') ui.api(API + 'ollama/loaded' + (args.model ? '?model=' + encodeURIComponent(args.model) : '')).then(r => { if (!r.loaded && b.disabled) { b.label('Loading the model…'); b.title = 'A local model\'s first call loads it into memory. This can take a minute or two on a laptop.'; } }).catch(() => {});
          if (args.keyId) { st.testing[args.keyId] = true; }
          try { const r = await testing(`Testing ${label || 'the model'}…`, () => ui.api(API + 'test', { body: args })); if (!args.keyId) ui.toast(r.ok ? `${r.label} answered in ${secs(r.ms)}` : `${r.label}: ${r.error}`, r.ok ? 'ok' : 'err'); }
          catch (e) { ui.toast(e.message, 'err'); } finally { delete st.testing[args.keyId]; b.disabled = false; b.label('Test'); b.title = ''; await (after || load)(); }
        };
        let b;
        if (round) { b = ui.iconBtn('retry', `Test ${label || 'the model'}`, { kind: 'sm', onClick }); b.label = (t) => { b.title = t === 'Test' ? `Test ${label || 'the model'}` : t; b.setAttribute('aria-label', b.title); }; }
        else b = ibtn(ui, 'retry', 'Test', { kind: 'ghost sm', onClick });
        return b;
      }
      // a local model that is found or installed tests itself once, so its card shows whether it answers
      function autoLocal() {
        for (const a of st.data.active) {
          if (!(a.provider === 'ollama' || a.provider === 'llama') || !a.ok || a.test || st.autoDone.has(a.provider)) continue;
          if (a.provider === 'ollama' && !(a.models || []).length) continue;
          st.autoDone.add(a.provider);
          testing('Testing the local model…', () => ui.api(API + 'test', { body: { provider: a.provider, auto: true } })).then(() => load()).catch(() => {});
        }
      }

      // ----- Active now: one card each, the answer time large, a speed bar, slow shown apart from fast
      function drawActive() {
        const d = st.data; const rs = d.router;
        cloudLine.replaceChildren(...(d.online ? [ui.safety('Cloud models see what you send', 'slow', 'eye')] : []));
        // Ollama is listed here only while it answers. Not running, it is one of the ways to add a model (Providers and keys).
        const cards = d.active.filter(a => !a.refused && !(a.provider === 'ollama' && !a.ok));
        const noAnswer = d.active.filter(a => a.refused);
        act.replaceChildren(...cards.map(a => {
          let sub;
          if (a.provider === 'router') sub = rs.mode === 'owner' ? `Your own router · ${rs.models.length} model${rs.models.length === 1 ? '' : 's'}` : rs.mode === 'builtin' ? `Built-in, no sign-in · ${rs.upstreams.filter(u => u.enabled).length} free hosts` : rs.line;
          else if (a.provider === 'llama') sub = a.ok ? `${a.name} · ${a.running ? 'running now' : 'starts when needed'}` : 'Switched off on the Local models tab.';
          else if (a.kind === 'local') sub = a.ok ? `${a.models.length} installed${a.model ? ' · ' + a.model : ''}` : 'Not running. Start Ollama on this PC.';
          else if (a.kind === 'lan') sub = `LAN node · ${a.model || 'auto'}`;
          else sub = `${a.keys} key${a.keys === 1 ? '' : 's'} on · ${a.model}`;
          if (!d.online && a.kind !== 'local' && a.kind !== 'lan') sub = 'Off while the desk is offline';
          const t = a.test; const slow = t?.ok && t.ms >= SLOW_MS;
          const held = a.ok && heldProv(a);
          const kind = !a.ok || held ? 'off' : !t ? 'off' : !t.ok ? (t.skipped ? 'off' : 'fail') : slow ? 'slow' : 'live';
          // no test yet, or one skipped (its reason stays in the foot): no word; the card's Test button is the next step
          const word = !a.ok ? 'Off now' : held ? 'Held' : !t || t.skipped ? null : t.ok ? (slow ? 'Answers · slow' : 'Answers') : failKind(t) === 'unreached' ? 'Could not be reached' : 'Does not answer';
          const name = a.provider === 'ollama' ? 'Ollama on this PC' : a.label;
          // the foot: the model in mono, what it said, or why it failed (one line; the whole of it in the hover text)
          const foot = t?.ok ? (t.said ? ui.h('span', { class: 'said', 'data-apd': 'test-said', title: t.said }, ui.h('q', null, t.said)) : null)
            : t ? ui.h('span', { class: t.skipped ? 'why off' : 'why', 'data-apd': 'test-reason', title: t.error || null }, t.error || 'No reason was given.') : null;
          const code = (t?.ok && t.model) || a.model || '';
          // where its messages go, in plain sight: this PC (lock), another PC on the owner's network, or the router's hosts
          const where = a.provider === 'llama' || a.provider === 'ollama' ? ui.chip('On this PC', { kind: 'plain', icon: 'lock' })
            : a.kind === 'lan' ? ui.chip('On your network', { kind: 'plain', icon: 'nodes' })
            : a.provider === 'router' ? routerChip(rs) : null;
          return ui.card({ class: 'mdl-ac ' + kind, 'data-apd': 'active-card', 'data-provider': a.provider, title: t?.at ? 'tested ' + ui.fmt.when(t.at) : null },
            ui.h('div', { class: 'top' }, mono(ui, a.provider === 'llama' || a.provider === 'ollama' ? a.provider : a.provider.startsWith('lan:') ? 'lan' : a.provider, name),
              where,
              a.provider === 'router' ? ui.sw(rs.enabled, 'Free models', async (on) => { await set({ 'router.enabled': on }); await load(); }) : null),
            ui.h('h3', { class: 'mdl-nm', title: sub }, name),
            code ? ui.h('code', { class: 'mdl-code', title: code }, code) : null,
            t?.ok ? ui.h('div', { class: 'mdl-rt' }, ui.icon('clock'), ui.h('b', { class: 'metric' }, (Math.max(0, t.ms) / 1000).toFixed(1), ui.h('small', null, ' s'))) : null,
            ui.h('div', { class: 'mdl-ft' }, word ? stChip(ui, word, kind) : null, foot, a.ok || a.provider !== 'ollama' ? testBtn({ provider: a.provider }, null, { label: name, round: true }) : null));
        }), ...(cards.length ? [addCard()] : []), ...(noAnswer.length ? [ui.h('div', { class: 'mdl-noans', 'data-apd': 'not-answering' }, ui.h('span', { class: 'lbl' }, 'Does not answer'),
          ...noAnswer.map(a => ui.chip(`${a.label} · ${a.test?.error || 'The key was refused.'}`, { kind: 'stop', icon: 'warning' })))] : []));
        if (!cards.length && !noAnswer.length) act.replaceChildren(ui.empty('Add a key or a local model', 'models'));
        placeAdd(cards.length);
      }
      // the add card only fills a gap in the last row; a row of its own would push the tabs down, so the head carries it then
      function placeAdd(n) {
        const card = act.querySelector('[data-apd=add-provider]');
        const tracks = typeof getComputedStyle === 'function' ? String(getComputedStyle(act).gridTemplateColumns || '').split(' ').filter(x => /px$/.test(x)).length : 0;
        const cols = tracks || 3; const inRow = n > 0 && n % cols !== 0;
        if (card) card.hidden = !inRow;
        addHead.hidden = !n || inRow;
      }
      function addProvider() {
        const p = st.data.providers.find(x => x.tier === 'free-signup' && !x.keys.length) || st.data.providers.find(x => !x.keys.length);
        if (p) st.open = p.id;
        goTab(T('Providers and keys')); setTimeout(showWork, 0);
      }
      // the quiet last card of the board: opens Providers and keys on the first free provider that has no key yet
      function addCard() {
        return ui.h('button', { type: 'button', class: 'mdl-ac mdl-add', 'data-apd': 'add-provider', onclick: () => addProvider() }, ui.h('span', { class: 'mdl-addi', 'aria-hidden': 'true' }, ui.icon('add')), ui.h('span', null, 'Add a provider'));
      }
      // the router's one status: whose hosts it uses (where messages go)
      const routerChip = (rs) => rs.mode === 'owner' ? ui.chip('Your router', { kind: 'plain', icon: 'switch' }) : rs.mode === 'builtin' ? ui.chip('Built-in hosts', { kind: 'plain', icon: 'switch' }) : null;

      // ----- Providers and keys: Active now, then the grouped cards, and the open one's work panel
      // a provider's plan, read once a page from the Downloads list (the one route that sends the plans); the view never
      // asks again for it while it is drawn again
      function readPlans() {
        if (st.dl?.plans && !st.plans) st.plans = st.dl.plans;
        if (st.plans || st.plansAsked) return;
        st.plansAsked = true;
        ui.api(API + 'categories').then((c) => { st.plans = c?.plans || null; if (st.tab === T('Providers and keys') && st.data) { if (body.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) st.dirty = true; else drawProviders(); } }).catch(() => {});
      }
      // a provider's model list, asked once for each read of the overview: the redraw when the plans arrive does not ask again
      const catalogs = new WeakMap();
      const catalogOf = (id) => { let m = catalogs.get(st.data); if (!m) catalogs.set(st.data, m = new Map());
        if (!m.has(id)) m.set(id, ui.api(API + 'catalog/' + encodeURIComponent(id)).catch((e) => { m.delete(id); throw e; }));
        return m.get(id); };
      const paidOn = () => ui.state.settings?.['spend.paidModels'] === true;
      // a key the one switch holds: a paid provider's, or a sign-up provider's not marked Free tier, while Paid model calls is off
      // (OpenRouter's key still calls its free models, so it is not held)
      // (a key the server marks held or not, by the model door's own rule, is drawn as the server says)
      const heldKey = (p, k) => !!k && (typeof k.held === 'boolean' ? k.held : !paidOn() && (p.paid === 'always' || (p.paid === 'account' && k.tier !== 'free')));
      const heldProv = (a) => { const p = st.data?.providers?.find(x => x.id === a.provider); const on = (p?.keys || []).filter(k => k.enabled); return !!p && on.length > 0 && on.every(k => heldKey(p, k)); };
      // the plan's own terms that are safety, cost or where-it-goes lines, kept word for word in sight (as Downloads keeps them)
      const TERMS = ['testingOnly', 'noPersonalText', 'where', 'someModelsPaid', 'oneAtATime'];
      const termsOf = (pl) => pl && (TERMS.some(k => pl[k]) || pl.business === false) ? (pl.said || []).map(t => ui.safety(t, 'slow', 'eye')) : [];
      const offeredOf = (p) => { const [pl] = planOf(st.plans, p); return !st.plans ? null : !pl ? true : typeof pl.offered === 'boolean' ? pl.offered : null; };
      function drawProviders() {
        const d = st.data; const rs = d.router; const svcs = st.services || [];
        readPlans();
        const narrow = window.matchMedia('(max-width:820px)').matches;
        const work = st.open?.startsWith('svc:') ? serviceWork(svcs.find(v => 'svc:' + v.id === st.open)) : providerWork(d.providers.find(p => p.id === st.open));
        // a card: the row (its mark, its name and one status) that opens the work panel, its plan's signs, and its "i"
        const row = (key, id, name, chips, title, { signs = [], sheet = null } = {}) => {
          const open = st.open === key;
          const b = ui.h('button', { type: 'button', class: 'mdl-pv' + (open ? ' open' : ''), 'aria-expanded': String(open), 'data-apd': 'provider-row', title: title || null, onclick: () => { st.open = key; drawProviders(); showWork(); } },
            mono(ui, id, name, true), ui.h('span', { class: 'n mdl-nm' }, name), ...chips, open ? ui.h('span', { class: 'chev' }, ui.icon('right')) : null);
          const sg = signs.filter(Boolean); const i = sheet ? ui.sheetButton(name, sheet) : null;
          // a card with no signs carries its "i" on its one row, not on a row of its own
          const card = ui.h('div', { class: 'mdl-pc' + (open ? ' open' : ''), 'data-apd': 'provider-card', 'data-provider': id, 'data-face': '' },
            sg.length ? b : ui.h('div', { class: 'mdl-pcr' }, b, i),
            sg.length ? ui.h('div', { class: 'mdl-pcs' }, ...sg, ui.h('span', { class: 'grow' }), i) : null);
          return open && narrow && work ? [card, ui.h('div', { class: 'mdl-inrow' }, work)] : [card];
        };
        const keyChip = (keys, p) => {
          const on = keys.filter(k => k.enabled);
          if (p && on.length && on.every(k => heldKey(p, k))) return Object.assign(ui.chip('Held', { kind: 'idle', icon: 'minus' }), { title: p.paid === 'account' && offeredOf(p) !== false ? 'Held: Paid model calls are off; a key you mark Free tier is called' : 'Held: Paid model calls are off, so no key of it is called' });
          const [w, k] = keyChipWords(keys); return stChip(ui, w, k); };
        // under the Paid heading the heading says Paid once
        const paidChip = (p, gid) => p.paidOn ? ui.chip('Paid on', { kind: 'slow', icon: 'coins' }) : p.paid === 'always' && gid !== 'paid' ? ui.chip('Paid', { kind: 'slow', icon: 'coins' }) : null;
        // the plan's privacy mark: said once on the group head when every card of the group says the same
        // a plan not offered here is not the plan the owner's key is on: the desk then holds no statement for it
        const privMark = (p) => { const [pl, id] = planOf(st.plans, p); return offeredOf(p) === false ? privacyOf(ui, null) : privacyOf(ui, pl, id); };
        const privText = (p) => st.plans ? privMark(p)?.textContent || null : null;
        const provRow = (p, shared, gid) => {
          const [pl, planId] = planOf(st.plans, p); const offered = offeredOf(p);
          const lim = offered === false ? null : limitOf(ui, pl);
          const priv = st.plans && p.id !== 'custom' && privText(p) !== shared ? privMark(p) : null;
          const state = offered === false ? ui.stateSign('Not offered here', { title: `Free plan not offered here. ${pl?.notOfferedSaid || 'It is not offered in your country.'}` }) : null;
          return row(p.id, p.id, p.name, [paidChip(p, gid), state && !p.keys.length ? null : keyChip(p.keys, p)].filter(Boolean), p.paidOn ? 'Paid models are on' : p.paid === 'always' ? 'Paid API' : null,
            { signs: [state, lim?.el, priv, ...(offered === false ? [] : termsOf(pl))], sheet: () => providerSheet(p, pl, planId, offered, lim) });
        };
        const svcRow = (v) => row('svc:' + v.id, v.id, v.name, [v.keys?.length ? keyChip(v.keys) : stChip(ui, v.fromEnvironment ? 'From environment' : 'No key', v.fromEnvironment ? 'ok' : '')]);
        const grp = (title, rows, gid, mark) => rows.length ? ui.h('div', { class: 'mdl-grp', 'data-apd': 'provider-group', 'data-group': gid || null }, ui.h('div', { class: 'mdl-gh' }, ui.section(title), mark || null), ui.h('div', { class: 'mdl-rows' }, ...rows)) : null;
        // the privacy mark the most cards of a group share is said once on its head: every card says it when all do, else
        // "Unless marked" says the cards with their own mark differ (at least three must share it, and no other as many)
        const provGroup = (title, list, gid) => {
          const ps = list.filter(p => p.id !== 'custom'); const texts = ps.map(privText);
          const tally = new Map(); for (const t of texts) if (t) tally.set(t, (tally.get(t) || 0) + 1);
          const top = [...tally.entries()].sort((a, b) => b[1] - a[1]); const all = texts.length > 1 && top.length === 1 && top[0][1] === texts.length;
          const shared = all || (top[0] && top[0][1] >= 3 && (top.length === 1 || top[1][1] < top[0][1])) ? top[0][0] : null;
          const headMark = shared ? privMark(ps[texts.indexOf(shared)]) : null;
          return grp(title, list.flatMap(p => provRow(p, shared, gid)), gid, headMark ? (all ? headMark : ui.h('span', { class: 'mdl-most' }, ui.h('span', { class: 'sub' }, 'Unless marked'), headMark)) : null);
        };
        const free = d.providers.filter(p => p.tier === 'free-signup'); const paid = d.providers.filter(p => p.tier !== 'free-signup');
        const list = ui.h('div', { class: 'mdl-list' },
          grp('Free, no sign-in', [ui.h('div', { class: 'mdl-pv' }, mono(ui, 'router', 'AP', true), ui.h('span', { class: 'n mdl-nm' }, rs.shortName || 'Free API'), routerChip(rs),
            ui.iconBtn('settings', 'Router settings', { kind: 'sm', onClick: () => goTab(T('Router')) }), ui.sw(rs.enabled, 'Free models', async (on) => { await set({ 'router.enabled': on }); await load(); }))]),
          provGroup('Free with sign-up', free, 'free'),
          grp('On this PC', d.active.some(a => a.provider === 'ollama' && !a.ok) ? [ui.h('div', { class: 'mdl-pv', 'data-apd': 'ollama-offer' }, mono(ui, 'ollama', 'Ollama', true),
            ui.h('span', { class: 'n mdl-nm' }, 'Ollama'), ui.chip('Optional', { kind: 'idle' }),
            ibtn(ui, 'open', 'Get it', { kind: 'ghost sm', title: 'Not running here. A free program that runs models on this PC: how to get it', onClick: () => goTab(T('Local models')) }))] : []),
          provGroup('Paid', paid, 'paid'),
          grp('Search and reading', svcs.filter(v => v.kind === 'search').flatMap(svcRow)),
          grp('Voice and audio', svcs.filter(v => v.kind !== 'search' && v.kind !== 'hub').flatMap(svcRow)),
          grp('Model and skill sites', svcs.filter(v => v.kind === 'hub').flatMap(svcRow)));
        // the head and the Active now cards are the same nodes each time: one that had the focus (after "N active") keeps it
        const had = document.activeElement;
        body.replaceChildren(actHead, act, ui.h('div', { class: 'mdl-split' }, list, narrow ? null : work));
        if (had && had !== document.activeElement && body.contains(had)) had.focus?.({ preventScroll: true });
        placeAdd(act.querySelectorAll('[data-apd=active-card]').length);
      }
      /** A provider's details: its plan, what it says about your data, where it is not offered; the source and day. */
      function providerSheet(p, pl, planId, offered, lim) {
        const terms = String(p.terms || '').replace(/^Paid\.\s*/, '').trim();
        const facts = [
          ['Plan', planId === 'free' || (!planId && p.tier === 'free-signup') ? 'Free with sign-up' : 'Paid'],
          ['Limits', lim?.said || null],
          ['Privacy', st.plans ? [privacyOf(ui, pl, planId), pl?.logsDays ? ` Logs up to ${pl.logsDays} days.` : null] : null],
          ['Your data', terms && terms !== (pl?.said || []).join(' ') ? terms : null],   // the same sentences are said once, under Terms
          ['Offered', offered === false ? pl?.notOfferedSaid || 'Not offered in your country' : null],
          ['Terms', pl?.said?.length ? pl.said.join(' ') : null],
        ];
        return ui.sheet({ icon: 'key', name: p.name, facts, source: pl?.source ? { url: pl.source, read: pl.read } : null, why: p.freeNote || null });
      }
      // the open one's work panel is brought into sight when its row is far down the list
      const showWork = () => { const w = body.querySelector('[data-apd="work-panel"]'); if (!w) return; const r = w.getBoundingClientRect(); if (r.top < 0 || r.top > window.innerHeight - 120) w.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
      /** Save a new key, then test it by itself at once; the footer says so while it runs. */
      async function saveThenTest(btn, mark, save, test, name) {
        btn.disabled = true;
        const ok = await mark.run(save, { word: 'Saved. Testing it now…' });
        btn.disabled = false;
        if (!ok) return;
        await load();
        const k = ok && mark._key;
        if (k) { st.testing[k] = true; drawProviders(); }
        try { await testing(`Testing the ${name} key…`, test); } catch (e) { ui.toast(e.message, 'err'); }
        finally { if (k) delete st.testing[k]; await load(); }
      }
      // the open one: its mark, name, one status and at most two facts; the provider's own note sits behind its "i"
      function workPanel(id, name, facts, chip, boxes, note = null) {
        return ui.h('div', { class: 'work mdl-work', 'data-apd': 'work-panel' },
          ui.h('div', { class: 'work-head' }, mono(ui, id, name), ui.h('div', { class: 'grow' }, ui.h('h3', { class: 'mdl-nm' }, name),
            ui.h('div', { class: 'mdl-facts' }, ...facts.filter(Boolean), note ? hintAt(ui, note, name, 'provider-note') : null)), chip),
          ui.h('div', { class: 'work-body' }, ui.h('div', { class: 'mdl-wb' }, ...boxes)));
      }
      // the head says whether the provider answers: any key that works says yes; else the newest result
      const headChip = (keys) => { const all = keys.filter(k => k.enabled && k.test).map(k => k.test).sort((a, b) => String(b.at).localeCompare(String(a.at))); const t = all.find(x => x.ok) || all[0];
        return !t ? null : t.ok ? stChip(ui, `Answers · ${secs(t.ms)}`, t.ms >= SLOW_MS ? 'slow' : 'live') : t.skipped ? null : stChip(ui, failKind(t) === 'unreached' ? 'Could not be reached' : 'Does not answer', 'fail'); };
      const keysWord = (n) => n ? `${n} key${n > 1 ? 's' : ''}` : null;
      // the add-a-key form (template t5): shown at once when there is no key yet, else folded behind "Add key" (a folded form is hidden, so inert)
      function keyForm(rows, saveRow, open, beside = null) {
        const form = ui.h('div', { class: 'mdl-form', 'data-apd': 'key-form', hidden: !open }, ...rows.filter(Boolean), saveRow);
        if (open) return beside ? [ui.h('div', { class: 'mdl-addrow' }, beside), form] : [form];
        const toggle = ibtn(ui, 'add', 'Add key', { kind: 'ghost sm', 'aria-expanded': 'false', 'data-apd': 'add-key', onClick: () => { const show = form.hidden; form.hidden = !show; toggle.setAttribute('aria-expanded', String(show)); if (show) form.querySelector('input')?.focus(); } });
        return [ui.h('div', { class: 'mdl-addrow' }, toggle, beside), form];
      }
      /** Sign in: the owner-only route starts the flow and gives the maker's own page, opened by this page in a new tab (the
       *  desk starts no program). With no rate for his currency the cap is asked in the maker's currency first. */
      async function signIn(p, b) {
        b.disabled = true;
        try {
          let r; try { r = await ui.api(API + 'signin', { body: { provider: p.id } }); }
          catch (e) {
            if (!e.data?.needCap) throw e;
            const typed = await ui.ask(e.message, { placeholder: '10', ok: 'Sign in' }); if (typed == null || !String(typed).trim()) return;
            r = await ui.api(API + 'signin', { body: { provider: p.id, cap: Number(String(typed).replace(/[^\d.]/g, '')) } });
          }
          const tab = window.open(r.url, '_blank'); if (tab) try { tab.opener = null; } catch {}
          if (!tab) ui.toast(ui.h('span', null, 'The new tab was blocked. ', ui.h('a', { class: 'mdl-link', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, `Open ${p.name}`)), 'ok', 15000);
          ui.toast(`Finish signing in on ${p.name}'s page.`, 'ok');
        } catch (e) { ui.toast(e.message, 'err'); }
        finally { b.disabled = false; }
      }
      // the one empty line of a Keys box (providers and services alike)
      const noKey = (withHint) => ui.h('p', { class: 'mdl-note mdl-empty' }, ui.icon('key'), 'Add a key', withHint ? ui.hint('A key is tested by itself the moment you save it.', { title: 'Keys' }) : null);
      const keysHead = (more) => ui.h('div', { class: 'mdl-boxhead' }, ui.section('Keys', more), ui.safety('Stored on this PC only', 'live', 'lock'));
      function providerWork(p) {
        if (!p) return null;
        const label = ui.h('input', { type: 'text', placeholder: 'Work key', 'aria-label': 'Label' });
        const value = ui.h('input', { type: 'password', placeholder: 'Paste the key', autocomplete: 'off', 'aria-label': 'Key' });
        const base = p.id === 'cloudflare' ? ui.h('input', { type: 'text', placeholder: 'Base URL with your account id' }) : p.id === 'custom' ? ui.h('input', { type: 'text', placeholder: 'http://127.0.0.1:4000/v1' }) : null;
        const cmodel = p.id === 'custom' ? ui.h('input', { type: 'text', placeholder: 'Model name' }) : null;
        const mark = ui.savedMark();
        const add = ibtn(ui, 'save', 'Save key', { kind: 'sm', 'data-apd': 'save-key', onClick: () => saveThenTest(add, mark, async () => {
          const k = await ui.api(API + 'keys', { body: { provider: p.id, value: value.value, label: label.value, baseUrl: base?.value, model: cmodel?.value } });
          value.value = ''; label.value = ''; mark._key = k.id; return true;
        }, () => ui.api(API + 'test', { body: { provider: p.id, keyId: mark._key, auto: true } }), p.name) });
        // the owner tells the desk whether a key is free: then its calls cost nothing; paid prices them at the list price; not sure leaves the cost unknown
        const TIERS = [['Free tier', 'free'], ['Paid', 'paid'], ['Not sure', null]];
        // a plan not offered in the owner's country (said by the server): a paid key can still be added; Free tier is not offered
        const offered = offeredOf(p); const [pl] = planOf(st.plans, p);
        const tierChoice = (k) => { const sg = ui.seg(TIERS.map(o => o[0]), Math.max(0, TIERS.findIndex(([, v]) => v === (k.tier || null))), async (_, i) => { try { await ui.api(API + `keys/${encodeURIComponent(k.id)}/tier`, { body: { tier: TIERS[i][1] } }); await load(); } catch (e) { ui.toast(e.message, 'err'); } });
          if (offered === false && sg.children[0]) { sg.children[0].disabled = true; sg.children[0].title = 'The free plan is not offered here'; }
          return ui.h('span', { class: 'ktier', title: 'Is this key charged?' }, sg); };
        // a key from signing in at the maker: no value at all (not even masked), a signed-in sign, its cap, and Sign out (here only)
        const signOutBtn = (p, k) => ibtn(ui, 'close', 'Sign out', { kind: 'ghost sm', 'data-apd': 'sign-out', onClick: async () => {
          if (!await ui.confirm(`Sign out of ${p.name} on this desk? Its key is removed here.`, { ok: 'Sign out', title: 'Sign out?' })) return;
          await ui.api(API + 'keys/' + encodeURIComponent(k.id), { method: 'DELETE' }); await load(); } });
        const signedInLine = (p, k) => ui.h('p', { class: 'mdl-note', 'data-apd': 'signed-in' }, ui.chip('Signed in', { kind: 'live', icon: 'user' }),
          k.cap ? ui.h('span', { 'data-apd': 'sign-in-cap' }, ui.safety(`Cap asked ${ui.fmt.money(k.cap.minor, k.cap.currency)}`, 'slow', 'coins'), ui.hint(`What ${p.name} applied shows on its own keys page.`, { title: 'Cap' }))
            : ui.h('span', { 'data-apd': 'sign-in-cap' }, ui.safety('No cap: no monthly spend limit set', 'slow', 'coins'), ui.hint('Set spend limits in Settings › Payments, then sign in again for a capped key.', { title: 'Cap' })),
          ui.safety('Sign out removes it here only', 'slow', 'key'), ui.hint(`To remove the key at ${p.name} too, delete it on ${p.name}'s own keys page.`, { title: 'Sign out' }));
        // Sign in at the maker (only where its data offers it): the maker's own page opens in a new tab; the key comes back here
        const signInBtn = p.signIn ? ibtn(ui, 'user', 'Sign in', { kind: 'ghost sm', 'data-apd': 'sign-in', title: `Sign in to ${p.name}`, onClick: () => signIn(p, signInBtn) }) : null;
        const rows = p.keys.map(k => keyRow(ui, { label: k.fromEnv ? 'Key from the environment' : k.label, sub: k.fromEnv ? 'this run only, not saved' : 'added ' + ui.fmt.date(k.created), test: k.test, testing: st.testing[k.id], held: k.enabled && heldKey(p, k) ? (p.paid === 'account' && offered !== false ? 'account' : 'always') : false,
          actions: [p.paid === 'always' ? null : tierChoice(k), k.fromEnv ? null : ui.sw(k.enabled, k.label, async (on) => { await ui.api(API + `keys/${encodeURIComponent(k.id)}/toggle`, { body: { on } }); await load(); }),
            testBtn({ provider: p.id, keyId: k.id }, null, { label: `the ${p.name} key` }),
            k.fromEnv ? null : k.via === 'signin' ? signOutBtn(p, k) : ui.iconBtn('delete', `Remove ${k.label}`, { kind: 'sm', 'data-apd': 'key-remove', onClick: async () => { if (!await ui.confirm(`Remove ${k.label} from ${p.name}?`, { ok: 'Remove' })) return; await ui.api(API + 'keys/' + encodeURIComponent(k.id), { method: 'DELETE' }); await load(); } })] }))
          .flatMap((r, i) => p.keys[i].via === 'signin' ? [r, signedInLine(p, p.keys[i])] : [r]);
        // two or more keys: the owner's way to rotate them, five signs in one row; the chosen one by name, and when he chose it
        const poolChoice = (p) => {
          const at = Math.max(0, ROTATE.findIndex(([m]) => m === p.pool.mode));
          const sg = ui.seg(ROTATE.map(([, icon]) => ui.icon(icon)), at, async (o, i) => {
            try { const r = await ui.api(API + 'pool', { body: { provider: p.id, mode: ROTATE[i][0] } }); ui.toast(r.line || 'Saved.', 'ok'); await load(); }
            catch (e) { sg.set(at); ui.toast(e.message, 'err'); }
          });
          [...sg.children].forEach((b, i) => { b.setAttribute('aria-label', ROTATE[i][2]); b.title = ROTATE[i][2]; b.dataset.mode = ROTATE[i][0]; });
          return ui.h('div', { class: 'mdl-pool', 'data-apd': 'key-pool-switch' },
            ui.h('div', { class: 'n' }, ui.h('span', { 'data-apd': 'key-pool' }, ROTATE[at][2]), p.pool.chosen ? ui.h('span', { class: 'sub' }, p.pool.chosen) : null,
              ui.hint(ROTATE[at][3], { title: 'Several keys' })),
            Object.assign(sg, { className: 'seg mdl-rot', role: 'group' }));
        };
        // the provider's terms on several keys: a short mark and the page read (domain · day) in sight; its own sentence behind the "i"
        // (and once for screen readers in reading order)
        const poolWarn = (p) => {
          if (!p.pool.warn) return null;
          const unread = /not checked\.?$/.test(p.pool.warn);
          return ui.h('p', { class: 'mdl-note mdl-quiet', 'data-apd': 'key-pool-warn' },
            unread ? ui.safety('Terms on extra keys: not checked', 'slow', 'warning') : ui.safety('Their terms may forbid extra keys', 'slow', 'warning'),
            p.pool.source ? ui.source({ url: p.pool.source, read: p.pool.read || readDay(p.pool.warn) }) : null,
            ui.h('span', { class: 'vh' }, p.pool.warn), ui.hint(p.pool.warn, { title: 'Several keys' }));
        };
        // what costs money stays in sight with the coin; the longer words are behind the "i"
        // a person who is not the Admin sees the state, not a switch that answers 403 (as on Payments)
        const notAdmin = !!(ui.state.multi && ui.state.me && !ui.state.me.keeper);
        const paid = p.paid === 'switch' ? ui.h('div', { class: 'mdl-opt', 'data-apd': 'paid-switch' },
          ui.h('div', { class: 'n' }, ui.h('span', { class: 'on' }, 'Paid model calls', ui.hint(p.paidOn ? 'On: paid keys may be called, and every model is listed here; paid ones are marked Paid. Your spend limits still apply.' : 'Off: no paid model key is called, and only free models are listed here. One switch for every key, also in Settings › Payments.', { title: 'Paid model calls' })),
            p.paidOn ? ui.safety('Paid calls on; limits still apply', 'slow', 'coins') : ui.safety('No paid model key is called', 'live', 'shield')),
          notAdmin ? ui.chip(p.paidOn ? 'On' : 'Off', { kind: p.paidOn ? 'slow' : 'live' }) : ui.sw(p.paidOn, 'Paid model calls', async (on) => {
            if (on && !await ui.confirm('This switches on paid calls for every key at once. They are billed by the providers. Your spend limits still apply.', { title: 'Switch on paid model calls?', ok: 'Switch on' })) return false;
            await ui.api('settings/paid-models', { body: { on } }); ui.state.settings['spend.paidModels'] = on; await load();
          }))
          : p.paid === 'always' ? ui.h('p', { class: 'mdl-note', 'data-apd': 'paid-api' }, ui.safety('Paid API: each call costs money', 'slow', 'coins'), ui.hint('A paid key is called only while Paid model calls is on (Settings › Payments). Your spend limits still apply.', { title: 'Paid API' }))
          : p.paid === 'account' ? ui.h('p', { class: 'mdl-note', 'data-apd': 'billing-note' }, ui.safety('Billing is on your own account', 'slow', 'coins'), ui.hint(`Free or paid depends on your own account with ${p.name}. A key not marked Free tier is called only while Paid model calls is on.`, { title: 'Billing' })) : null;
        const terms = String(p.terms || '').replace(/^Paid\.\s*/, '').trim();
        const notHere = offered === false ? ui.h('span', { class: 'mdl-nothere', 'data-apd': 'not-offered' }, ui.stateSign('Not offered here', { title: `Free plan not offered here. ${pl?.notOfferedSaid || 'It is not offered in your country.'} A key on a paid plan can still be added.` })) : null;
        const tier = notHere ? notHere : p.tier === 'free-signup' ? Object.assign(ui.chip('Free plan', { kind: 'live', icon: 'key' }), { title: 'Free with sign-up. A key not marked Free tier is called only while Paid model calls is on.' }) : ui.chip('Paid', { kind: 'slow', icon: 'coins' });
        // the head adds the reply time; a failure is already said by the list row and the key row
        const hc = headChip(p.keys.filter(k => !heldKey(p, k))); const [, rowKind] = keyChipWords(p.keys);
        return workPanel(p.id, p.name, [tier], rowKind === 'stop' || rowKind === 'wait' ? null : hc, [
          ui.h('div', { class: 'box' }, keysHead(),
            ...(rows.length ? rows : [noKey(true)]),
            // two or more keys: the owner's way to rotate them, and the provider's terms as a quiet warning
            p.pool ? poolChoice(p) : null,
            p.pool ? poolWarn(p) : null,
            ...keyForm([field(ui, 'Label', label), field(ui, 'Key', value), base ? field(ui, 'Base URL', base) : null, cmodel ? field(ui, 'Model', cmodel) : null],
              ui.h('div', { class: 'mdl-save' }, add, mark), !p.keys.length, signInBtn),
            // what leaves this PC: what you send goes to this provider; its own terms behind the "i"
            // its data terms stay in plain sight too (a bare "Paid." is the tier chip already; a custom server's line only explains)
            ui.h('p', { class: 'mdl-note mdl-data' }, ui.safety(`What you send goes to ${p.name}`, 'slow', 'eye'),
              terms && p.id !== 'custom' && !st.plans ? ui.h('span', { 'data-apd': 'provider-terms' }, ui.safety(terms, 'slow', 'eye')) : null, terms && p.id === 'custom' ? ui.hint(terms, { title: 'Your data' }) : null,
              p.signup ? ui.h('a', { class: 'mdl-link', href: p.signup, target: '_blank', rel: 'noopener noreferrer' }, ui.icon('open'), 'Get a key') : null)),
          ui.h('div', { class: 'box' }, ui.section('Models'), paid, modelBox(p))], p.freeNote);
      }
      function serviceWork(v) {
        if (!v) return null;
        const label = ui.h('input', { type: 'text', placeholder: 'Work account', 'aria-label': 'Label' });
        const value = ui.h('input', { type: 'password', placeholder: v.hasKey ? 'Paste another key' : 'Paste the key', autocomplete: 'off', 'aria-label': 'Key' });
        const mark = ui.savedMark();
        const svc = (p, o) => ui.api(API + 'services/' + p, o);
        const add = ibtn(ui, 'save', 'Save key', { kind: 'sm', 'data-apd': 'save-service-key', onClick: () => {
          if (!value.value.trim()) { mark.fail('paste the key first'); return; }
          if (!st.many) return mark.run(async () => { await ui.api('keys/services/' + encodeURIComponent(v.id), { body: { value: value.value.trim() } }); value.value = ''; await load(); });
          return saveThenTest(add, mark, async () => { const k = await svc(encodeURIComponent(v.id) + '/keys', { body: { value: value.value.trim(), label: label.value } }); value.value = ''; label.value = ''; mark._key = k.id; return true; },
            () => svc(`${encodeURIComponent(v.id)}/keys/${encodeURIComponent(mark._key)}/test`, { method: 'POST' }), v.name.replace(/\s*\(.*\)$/, ''));
        } });
        const name = v.name.replace(/\s*\(.*\)$/, '');
        const tBtn = (k) => { const b = ibtn(ui, 'retry', 'Test', { kind: 'ghost sm', onClick: async () => {
          b.disabled = true; st.testing[k.id] = true; drawProviders();
          try { await testing(`Testing the ${name} key…`, () => svc(`${encodeURIComponent(v.id)}/keys/${encodeURIComponent(k.id)}/test`, { method: 'POST' })); } catch (e) { ui.toast(e.message, 'err'); }
          finally { delete st.testing[k.id]; await load(); }
        } }); return b; };
        const rows = (v.keys || []).map(k => keyRow(ui, { label: k.label, sub: 'added ' + ui.fmt.date(k.created) + restWords(k, v.keys), test: lastKeyTest(k, v.keys), testing: st.testing[k.id],
          actions: st.many ? [ui.sw(k.enabled, k.label, async (on) => { await svc('keys/' + encodeURIComponent(k.id) + '/toggle', { body: { on } }); await load(); }), tBtn(k),
            ui.iconBtn('delete', `Remove ${k.label}`, { kind: 'sm', onClick: async () => { if (!await ui.confirm(`Remove ${k.label} from ${name}?`, { ok: 'Remove' })) return; await svc('keys/' + encodeURIComponent(k.id), { method: 'DELETE' }); await load(); } })]
            : [ui.sw(v.enabled, v.name, async (on) => { await ui.api('keys/services/' + encodeURIComponent(v.id), { body: { enabled: on } }); await load(); }),
              ui.iconBtn('delete', `Remove the ${name} key`, { kind: 'sm', onClick: async () => { if (await ui.confirm(`Remove the ${name} key?`, { ok: 'Remove' })) { await ui.api('keys/services/' + encodeURIComponent(v.id), { method: 'DELETE' }); await load(); } } })] }));
        if (v.fromEnvironment) rows.push(keyRow(ui, { label: 'Key from the environment', sub: 'this run only, not saved', test: null, actions: [] }));
        const about = v.built === false ? 'Not used by this version. The saved key is kept until you remove it.' : v.about ? v.about : v.kind === 'search' ? 'Used by search and page reading, not by chat. Search works without it.' : 'Used by the voice module, not by chat.';
        const n = (v.keys || []).length;
        return workPanel(v.id, v.name, [ui.chip(v.kind === 'search' ? 'Search and reading' : v.kind === 'hub' ? 'Model and skill sites' : 'Voice and audio', { kind: 'plain' }), n ? ui.chip(keysWord(n), { kind: 'plain', icon: 'key' }) : v.fromEnvironment ? ui.chip('Key from the environment', { kind: 'plain', icon: 'key' }) : null], headChip(v.keys || []), [
          ui.h('div', { class: 'box' }, keysHead(st.many ? 'Several keys help when they come from accounts or plans you are allowed to hold.' : 'One key per service on this desk.'),
            ...(rows.length ? rows : [noKey(st.many)]),
            ...keyForm([st.many ? field(ui, 'Label', label) : null, field(ui, 'Key', value)], ui.h('div', { class: 'mdl-save' }, add, mark), !rows.length),
            st.many ? ui.h('p', { class: 'mdl-note', 'data-apd': 'several-keys' }, ui.safety('Extra free accounts may break terms', 'slow', 'eye'), ui.hint('Several keys help when they come from accounts or plans you are allowed to hold; a provider\'s terms may forbid extra free accounts.', { title: 'Several keys' })) : null),
          ui.h('div', { class: 'box' }, ui.section('About', about),
            v.free ? ui.h('p', { class: 'mdl-note', title: 'Free allowance: ' + v.free }, ui.safety(v.free, 'live', 'coins')) : null,
            // a test that spends nothing is a kept-safe mark, its sentence behind the "i"; one that spends keeps its words in sight
            st.many && v.spends ? ui.h('p', { class: 'mdl-note', 'data-apd': 'test-spends' }, /spends nothing\.?$/i.test(v.spends) ? ui.mark('safe', 'Test spends nothing') : ui.safety(v.spends, 'slow', 'coins'),
              ui.hint(`${/spends nothing\.?$/i.test(v.spends) ? v.spends + ' ' : ''}When a key is refused or its allowance runs out, the next key is used.`, { title: 'Next key' })) : null,
            v.signup ? ui.h('p', { class: 'mdl-note' }, ui.h('a', { class: 'mdl-link', href: v.signup, target: '_blank', rel: 'noopener noreferrer' }, ui.icon('open'), 'Get a key')) : null)]);
      }
      /** The Default model box: every model the provider gives, searchable, marked Free or Paid where it says. */
      function modelBox(p) {
        const q = ui.h('input', { type: 'search', placeholder: 'Type to filter', 'aria-label': `Filter ${p.name} models`, class: 'mdl-mq' });
        const list = ui.h('div', { class: 'mdl-mlist', role: 'listbox', 'aria-label': `${p.name} models`, 'data-apd': 'model-list' });
        const info = ui.h('div', { class: 'sub mdl-minfo', 'data-apd': 'model-info' }, 'Reading the list…');
        const cur = ui.h('code', { class: 'mdl-mcur' }, p.defaultModel || 'none');
        const mark = ui.savedMark();
        let all = [];
        const choose = (id) => mark.run(async () => { await set({ [`provider.${p.id}.model`]: id || null }); p.defaultModel = id; cur.textContent = id || 'none'; paint(); });
        const paint = () => {
          const f = q.value.trim().toLowerCase();
          const hits = f ? all.filter(m => m.id.toLowerCase().includes(f)) : all;
          const rows = hits.map(m => ui.h('button', { type: 'button', class: 'mdl-mopt', role: 'option', 'aria-selected': String(m.id === p.defaultModel), title: m.id, onclick: () => choose(m.id) },
            ui.h('span', { class: 'mdl-mid' }, m.id), m.price ? (m.price === 'free' ? ui.chip('Free', { kind: 'live' }) : ui.chip('Paid', { kind: 'slow', icon: 'coins' })) : null));
          const typed = q.value.trim();
          if (typed && !all.some(m => m.id === typed)) rows.push(ui.h('button', { type: 'button', class: 'mdl-mopt', onclick: () => choose(typed) }, ui.h('span', { class: 'mdl-mid' }, `Use "${typed}"`)));
          list.replaceChildren(...(rows.length ? rows : [ui.h('div', { class: 'sub mdl-none' }, ui.icon('search'), 'No model matches.')]));
          list.dataset.count = String(hits.length);
        };
        q.oninput = paint;
        catalogOf(p.id).then(c => {
          all = c.models || [];
          info.textContent = c.source === 'live'
            ? `${ui.plural(c.total, 'model')}${c.hiddenPaid ? ` · ${c.hiddenPaid} paid hidden` : ''}`
            : c.needsKey ? `Suggested default only. Add a key to see every model.` : `Suggested models only. ${c.error || 'The list did not answer.'}`;
          if (c.source === 'live') info.title = `From ${p.name}, read ${ui.fmt.when(c.at)}${c.hiddenPaid ? `; ${c.hiddenPaid} paid ones are hidden while Paid models is off` : ''}`;
          if (c.needsKey) info.classList.add('mdl-needkey');
          paint();
        }).catch(e => { info.textContent = ui.plainError(e); });
        return ui.h('div', { class: 'mdl-mbox' }, ui.h('div', { class: 'well mdl-def' }, ui.h('span', null, 'Default model'), ui.h('span', { class: 'mdl-defv' }, cur, mark)), info, q, list);
      }

      // ----- tabs
      async function drawTab() {
        const i = st.tab; markTab();
        if (i === T('Providers and keys')) { if (st.data) drawProviders(); return; }
        body.replaceChildren(ui.spinner());
        try {
          const el2 = await [tabYourKit, null, tabAgents, tabRouter, tabLocal, tabDownloads, tabLoras, tabNodes, tabUsage, tabFind][i]();
          if (st.tab === i) body.replaceChildren(...[].concat(el2).filter(x => x != null));   // a skipped part is left out, never shown as "null"
        } catch (e) { body.replaceChildren(ui.empty(ui.plainError(e))); }
      }
      let wasNarrow = window.matchMedia('(max-width:820px)').matches;
      const onResize = () => { if (!el.isConnected) return window.removeEventListener('resize', onResize); if (st.data) placeAdd(act.querySelectorAll('[data-apd=active-card]').length); const n = window.matchMedia('(max-width:820px)').matches; if (n !== wasNarrow) { wasNarrow = n; if (st.tab === T('Providers and keys') && st.data) drawProviders(); } };
      window.addEventListener('resize', onResize);
      async function tabAgents() {
        st.groups = await availableGroups(ui);
        const agents = (await ui.api('agents')).agents;
        const rows = agents.map(a => { const r = agentModelRow(ui, a, st.groups); return ui.h('tr', null, ui.h('td', null, ui.h('span', { class: 'mdl-agent' }, ui.agentLine(a)), r.note.textContent ? ui.h('div', null, r.note) : null), ui.h('td', null, r.main), ui.h('td', null, r.fb), ui.h('td', { class: 'mk' }, r.mark)); });
        const chain = (st.groups.defaultLabel || 'desk default').replace(/^Desk default/, 'desk default');
        return [ui.h('div', { class: 'mdl-boxhead' }, ui.h('div', { class: 'lbl', 'data-apd': 'saved-as-made' }, ui.h('span', null, 'Each choice saves at once'), ui.hint(`Main model, then fallback, then the ${chain}. Only models that answer or are installed now are offered.`, { title: 'Per agent' }))),
          ...groupNotes(ui, st.groups),
          agents.length ? ui.h('div', { class: 'scroll' }, ui.h('table', { class: 'mdl-agents' }, ui.h('thead', null, ui.h('tr', null, ui.h('th', null, 'Agent'), ui.h('th', null, 'Main model'), ui.h('th', null, 'Fallback'), ui.h('th', null, ''))), ui.h('tbody', null, rows))) : ui.empty('Add an agent', 'users'),
          smallChoice(st.groups)];
      }
      /** The small helper model: quick side jobs (search words, short checks) go to it first. Saved as the setting model.small. */
      function smallChoice(groups) {
        const cur = ui.state.settings?.['model.small'] || null;
        const sel = pickerSelect(ui, groups, cur && cur.provider ? cur : null, { noneLabel: 'None: each agent\'s own model does it', apd: 'model-small' });
        sel.setAttribute('aria-label', 'Small helper model'); sel.id = 'mdl-small-sel';
        let old = sel.value;
        sel.addEventListener('change', async () => {
          const v = decode(sel.value) || '';
          try { await ui.api('settings', { body: { 'model.small': v } }); ui.state.settings['model.small'] = v; old = sel.value; ui.toast(v ? `Saved. Quick side jobs go to ${v.model || 'auto'} first.` : 'Saved. Quick side jobs use each agent\'s own model.', 'ok'); }
          catch (e) { sel.value = old; ui.toast(`Not saved: ${e.message}`, 'err'); }
        });
        // a form row (t5): the label and its "i" on the left, the choice on the right; a saved choice that is gone says so
        return ui.h('div', { class: 'mdl-form mdl-small', 'data-apd': 'small-choice' },
          ui.h('div', { class: 'mdl-f' }, ui.h('span', null, ui.h('label', { for: 'mdl-small-sel' }, 'Small helper model'), ui.hint('Quick side jobs, such as search words and short checks, go to this model first. A small model on this PC keeps them fast and free.', { title: 'Small helper model' })), sel),
          sel.missing ? ui.h('span', { class: 'mdl-warn' }, `The saved choice ${savedName(ui, groups, cur)} is not reachable now.`) : null);
      }
      const coolWords = (c) => c.why === 'not_online' ? 'not reached: this PC is not online' : c.why === 'unavailable' ? 'Unavailable at the host' : c.why === 'busy' ? `busy, tried again after ${ui.fmt.time(c.until)}` : c.why === 'timeout' ? `slow, tried again after ${ui.fmt.time(c.until)}` : c.why === 'no_credit' ? `out of credit, tried again after ${ui.fmt.time(c.until)}` : `skipped until ${ui.fmt.time(c.until)}`;
      async function tabRouter() {
        const rs = await ui.api(API + 'router');
        const url = ui.h('input', { type: 'text', value: rs.baseUrl, class: 'mdl-addr', 'aria-label': 'Router address' });
        const saveUrl = ibtn(ui, 'save', 'Save', { kind: 'sm', onClick: async () => { try { await set({ 'router.baseUrl': url.value.trim().replace(/\/$/, '') }); await load(); drawTab(); ui.toast('Saved.', 'ok'); } catch (e) { ui.toast(e.message, 'err'); } } });
        const raw = rs.raw;
        // t5 rows: a label (with its "i" only where the label does not say what it does) and the control on the right
        const frow = (label, more, ...ctl) => ui.h('div', { class: 'mdl-frow' }, ui.h('span', { class: 'fl' }, label, more ? ui.hint(more, { title: label }) : null), ui.h('span', { class: 'fc' }, ...ctl));
        return [
          ui.h('div', { class: 'mdl-boxhead' }, ui.h('div', { class: 'lbl', 'data-apd': 'router-what' }, ui.h('span', null, 'The router'), ui.hint('The router is the part of the desk that passes a question to a free model and tries the next one when a model is busy.', { title: 'The router' })), ui.safety('Free hosts get what you send', 'slow', 'eye')),
          ui.h('div', { class: 'mdl-form' },
            frow(rs.name, 'Free models that need no sign-in. On by default. Off means none of these is used.', ui.sw(rs.enabled, 'Free models', async (on) => { await set({ 'router.enabled': on }); await load(); drawTab(); })),
            frow('Your own router', 'Only if you run a router program on this PC: the desk uses it first, then the built-in free hosts below.', url, saveUrl,
              rs.ownerAnswers ? ui.chip(`Answers with ${ui.plural(rs.models.length, 'model')}`, { kind: 'live', dot: true }) : ui.chip('Nothing answers here now', { kind: 'idle', dot: true })),
            frow('Built-in free hosts', 'Used when no router of your own answers: free hosts that need no sign-in', ui.sw(rs.builtin, 'Built-in free hosts', async (on) => { await set({ 'router.builtin': on }); await load(); drawTab(); }))),
          // the stamp says once where the terms and limits come from; each host then carries its own mark, its test, its
          // switch and its "i" (models, tools, limit and its terms in full)
          ui.stamp({ read: '2026-11-12', from: 'Terms and limits read', marks: [routerLine(rs)] }),
          ...(rs.upstreams.length ? rs.upstreams.map(u => ui.h('div', { class: 'line mdl-host', 'data-apd': 'router-host', 'data-face': '' },
            ui.h('div', null, ui.h('span', { class: 'mdl-hn' }, nm(ui, u.name), ui.sheetButton(u.name, () => hostSheet(u)), hostLimit(u)),
              u.models.length ? ui.h('span', { class: 'd mdl-nm' }, u.models.map(m => m + (rs.cooling?.[u.id]?.[m] ? ` (${coolWords(rs.cooling[u.id][m])})` : '')).join(', ')) : null,
              ui.h('span', { class: 'mdl-facts' }, ...hostMarks(u))),
            testLine(rs.tests?.[u.id], ui),
            ui.sw(u.enabled, u.name, async (on) => { await set({ 'router.upstreams': raw.map(x => x.id === u.id ? { ...x, enabled: on } : x) }); await load(); drawTab(); }),
            u.enabled ? testBtn({ provider: 'router', upstream: u.id }, async () => { await load(); drawTab(); }) : null)) : [ui.empty('No free hosts listed', 'globe')]),
        ];
      }
      // a built-in host's data terms as one or two marks, worded from its own terms sentence (catalog.js, list read 12 Nov 2026);
      // a host this list has no words for, or whose sentence has changed, keeps its whole sentence in sight
      const HOST_MARKS = {
        ovh: [/^Says it does not keep or train on prompts and replies\. Hosted in the EU\. Read the host's terms before business use\.$/, [['leaves', 'Says not kept, not trained'], ['leaves', 'Read terms before business use']]],
        llm7: [/^No statement on keeping prompts, so treat it as logging\. The free quota can shrink without notice\.$/, [['leaves', 'No statement · treat as kept'], ['leaves', 'Free quota may shrink']]],
        pollinations: [/^No statement on keeping prompts, so treat it as logging\. Only one model works without a key\.$/, [['leaves', 'No statement · treat as kept'], ['plain', 'One model without a key']]],
        kilo: [/^May send your prompts on to providers that log them\. The free pool changes often\. Read the host's terms before business use\.$/, [['leaves', 'May pass prompts to loggers'], ['leaves', 'Read terms before business use'], ['plain', 'Free pool changes often']]],
        aihorde: [/^Volunteer machines read your prompts, so treat everything you send as public\. Answers can wait in a queue\.$/, [['leaves', 'Volunteers read it · treat as public'], ['plain', 'Answers may queue']]],
      };
      // each host's limit as one short sign, its whole sentence as the sign's name (and in the sheet); a limit this list has
      // no words for draws no sign (the sheet still says it)
      const HOST_LIMITS = {
        ovh: [/^About 2 requests a minute per address for each model, without a key\.$/, 'num', 'About 2/min'],
        kilo: [/^About 200 requests an hour per address on the free models\.$/, 'num', 'About 200/h'],
        llm7: [/^Off by default\. Without a token it answered/, 'plain', 'Token needed'],
        pollinations: [/^Not published\. A careful guess: about 4 a minute\.$/, 'untried', 'Limit unpublished · guess: 4/min'],
        aihorde: [/^Not published\./, 'untried', 'Limit unpublished'],
      };
      function hostLimit(u) {
        const m = HOST_LIMITS[u.id]; if (!u.limit || !m || !m[0].test(u.limit)) return null;
        const said = `Limit: ${u.limit}`;
        if (m[1] === 'num') return ui.num(m[2], { icon: 'clock', label: said });
        if (m[1] === 'untried') return ui.untried(m[2], { label: said });
        const c = ui.chip(m[2], { kind: 'idle', icon: 'key' }); c.setAttribute('role', 'img'); c.setAttribute('aria-label', said); c.title = said; return c;
      }
      // where the router's messages go now, in sight (the hosts by name); the server's whole sentence behind its "i"
      function routerLine(rs) {
        if (!rs.line) return null;
        const names = rs.upstreams.filter(u => u.enabled).map(u => u.name);
        const face = rs.mode === 'builtin' ? (names.length ? ['Used now: ', nm(ui, names.join(', '))] : ['No free host switched on']) : rs.mode === 'owner' ? ['Your own router answers'] : rs.mode === 'off' ? [`${rs.shortName || 'Free API'} is off`] : ['No free host in use'];
        return ui.h('span', { class: 'mdl-rline', 'data-apd': 'router-line' }, ui.icon('switch'), ...face, ui.hint(rs.line, { title: 'Built-in free hosts' }));
      }
      function hostMarks(u) {
        const m = HOST_MARKS[u.id];
        if (!u.terms) return [];
        if (!m || !m[0].test(u.terms)) return [ui.safety(`Your data: ${u.terms}`, 'slow', 'eye')];
        return m[1].map(([k, t]) => k === 'plain' ? ui.chip(t, { kind: 'idle' }) : ui.mark(k, t));
      }
      function hostSheet(u) {
        const tools = u.models.length ? (u.noTools?.length ? `Can use tools: ${u.models.filter(x => !u.noTools.includes(x)).join(', ') || 'none'}. Chat only, skipped when an agent uses tools: ${u.noTools.join(', ')}.` : 'All its models can use tools.') : null;
        return ui.sheet({ icon: 'switch', name: u.name, facts: [['Models', u.models.length ? u.models.join(', ') : (u.liveModels ? 'Model names are read from the host once you switch it on.' : 'No models listed.')], ['Tools', tools], ['Limit', u.limit || null], ['Your data', u.terms || null],
          ['Sign-up', u.signup ? ui.h('a', { class: 'mdl-link', href: u.signup, target: '_blank', rel: 'noopener noreferrer' }, ui.icon('open'), 'Its page') : null]], why: 'Limits are estimates, not promises.' });
      }
      async function tabLocal() {
        const [o, hw] = await Promise.all([ui.api(API + 'ollama'), st.hw ? st.hw : ui.api(API + 'hardware')]);
        st.hw = hw;
        st.engineEl = ui.h('div', { class: 'mdl-eng-wrap' }); await drawEngine();
        st.mineEl = ui.h('div', { class: 'mdl-eng-wrap', 'data-apd': 'my-models-wrap' }); await drawMine();
        const installed = new Set(o.models.map(m => m.name));
        // a download under way: one status chip (Waiting for you, or how far it is) and its bar
        const prog = (tag) => { const j = Object.values(st.jobs).find(x => x.input?.model === tag && ['running', 'waiting'].includes(x.status)); return j ? ui.h('span', { class: 'mdl-prog', 'data-apd': 'pull-progress' }, j.status === 'waiting' ? ui.chip('Waiting for you', { kind: 'slow', icon: 'wait' }) : ui.chip(`Downloading ${ui.fmt.pct(j.progress)}`, { kind: 'info', icon: 'download' }), ui.meter(j.progress || 0, { live: true })) : null; };
        const pull = async (tag) => { try { const j = await ui.api(API + 'ollama/pull', { body: { model: tag } }); st.jobs[j.id] = j; ui.toast(`Download of ${tag} is waiting for your approval.`); drawTab(); } catch (e) { ui.toast(e.message, 'err'); } };
        const other = ui.h('input', { type: 'text', placeholder: 'Any Ollama model, for example qwen3:14b', class: 'mdl-addr', 'aria-label': 'Any Ollama model' });
        return [
          // said once for the whole tab: every download here waits for the owner's yes
          // the wait on the engine card is the desk's estimate: "times estimated" once, as on Downloads
          firstUp(ui.stamp({ estimates: !!(st.plan?.model?.wait && Number(st.plan.model.waitSeconds) > 0 && st.plan.model.fits !== false), marks: [ui.mark('asks', 'Downloads ask first')] })),
          st.engineEl,
          st.mineEl,
          ui.h('div', { class: 'card mdl-eng mdl-oll' },
            ui.h('div', { class: 'mdl-ehead' }, mono(ui, 'ollama', 'Ollama', true), ui.h('h3', { class: 'mdl-nm' }, 'Ollama'), o.ok ? stChip(ui, 'Running', 'ok') : ui.stateSign('Off', { title: `Optional. ${o.line}` }), o.ok ? ui.hint(o.line, { title: 'Ollama' }) : null,
              o.ok ? null : ui.h('span', { class: 'mdl-note', 'data-apd': 'ollama-get' }, ui.h('a', { class: 'mdl-link', href: 'https://ollama.com/download', target: '_blank', rel: 'noopener' }, ui.icon('open'), 'Get Ollama'), ui.hint(`${o.line} Ollama is optional. It is a free program that runs models on this PC. Start it, and its models show here.`, { title: 'Ollama' }))),
            ...o.models.map(m => ui.h('div', { class: 'line' }, ui.h('div', null, nm(ui, m.name), ui.h('span', { class: 'mdl-facts' }, ui.chip(ui.fmt.bytes(m.size), { kind: 'plain' }), UNSAFE.test(m.name) ? ui.chip('Never picked by default', { kind: 'slow' }) : null), ui.h('span', { class: 'd' }, [m.parameters, m.quant].filter(Boolean).join(' · '))), stChip(ui, 'Installed', 'ok'),
              ui.iconBtn('delete', `Remove ${m.name}`, { kind: 'sm', onClick: async () => { await ui.api(API + 'ollama/delete', { body: { model: m.name } }); ui.toast('Removal is waiting for your approval.'); } }))),
            ui.section('Download for this PC'),
            ...hw.picks.filter(p => !installed.has(p.tag)).map(p => ui.h('div', { class: 'line' }, ui.h('div', { title: p.why }, nm(ui, p.tag), ui.h('span', { class: 'mdl-facts' }, ui.num(`${p.gb} GB`, { icon: 'download', label: `Download about ${p.gb} gigabytes, from the Ollama library` }), ui.fit({ state: p.fits ? 'fits' : 'big', needGb: p.needGb, roomGb: hw.budgetGb, timed: false }))),
              prog(p.tag) || (p.fits ? ibtn(ui, 'download', 'Download', { kind: 'ghost sm', disabled: !o.ok, title: o.ok ? null : 'Start Ollama first', onClick: () => pull(p.tag) }) : null))),
            ui.h('div', { class: 'mdl-addrow' }, other, ibtn(ui, 'download', 'Download', { kind: 'ghost sm', disabled: !o.ok, onClick: () => other.value.trim() && pull(other.value.trim()) }), ui.hint('Every download asks you first and can be stopped with Panic. Sizes are about, from the Ollama library.', { title: 'Downloads' }))),
        ];
      }
      // ----- Downloads (ui-downloads.js): the kinds grid, one stamp per view, the model cards with the shared signs. The tab
      // reads the list once; a kind, a fold, a size or a job event redraws from what was read.
      // onPaid: Providers and keys on that provider, focus on its Paid model calls switch (the one switch is drawn there)
      const dlCtx = { st, onKey: (id) => kitCtx.onKey(id), redraw: () => { if (st.tab === T('Downloads') && st.dl) dlAgain(); },
        onPaid: (id) => { st.open = id; goTab(T('Providers and keys')); let n = 0;
          // the tab draws after its list is read: wait for the switch (at most two seconds), then show it and give it the focus
          const look = () => { const sw = body.querySelector('[data-apd="paid-switch"] button.sw'); if (sw) { showWork(); sw.focus({ preventScroll: true }); } else if (++n < 40) setTimeout(look, 50); else showWork(); };
          setTimeout(look, 0); } };
      const tabDownloads = () => dlTab(ui, dlCtx);
      /** The Downloads view drawn again in place from what was read, with the keyboard where it was and the scroll kept. */
      function dlAgain() {
        // every control the view draws has a steady key (data-ctl: the Get, the "i", the fold, the size choice, Add key), so the
        // keyboard goes back to the same control, not to the first button of its card
        const a = document.activeElement; const inView = a && body.contains(a); const q = (v) => String(v).replace(/["\\]/g, '\\$&');
        const sel = !inView ? null : a.dataset?.apd === 'dl-chip' ? `[data-apd=dl-chip][data-kind="${q(a.dataset.kind)}"]` : a.dataset?.ctl ? `[data-ctl="${q(a.dataset.ctl)}"]` : null;
        body.replaceChildren(...dlDraw(ui, dlCtx));
        const t = sel ? body.querySelector(sel) : null; if (t && !t.disabled) t.focus({ preventScroll: true });
      }
      // ----- Your kit (ui-kit.js): the needs of the owner's work with a Minimum and a Recommended pick for this PC; it
      // replaces the starter set card that was here. Ticks, switches and the fold redraw from the kit already read.
      // Add key: Providers and keys on that provider, focus in its key field
      const kitCtx = { st, get jobs() { return st.jobs; }, onKey: (id) => { st.open = id; goTab(T('Providers and keys')); setTimeout(() => { showWork(); body.querySelector('[data-apd="work-panel"] input[type=password]')?.focus({ preventScroll: true }); }, 0); },
        redraw: () => { if (st.tab === T('Your kit') && st.kit) body.replaceChildren(...drawKit(ui, kitCtx)); } };
      // the automatic default: the tab bar is brought to the top once, so the kit is in sight, not under the tiles
      const tabYourKit = async () => { const r = await tabKit(ui, kitCtx); if (st.kitScroll) { st.kitScroll = false; setTimeout(() => tabs.scrollIntoView?.({ block: 'start' }), 0); } return r; };
      /** A local-engine change while on Your kit: the kit read again and swapped in place, no spinner, place and focus kept. */
      const kitAgain = () => ui.api('local-engine/kit').then((k) => { st.kit = k; keepFocus(kitCtx.redraw); }).catch(() => {});

      // ----- Find more models: Hugging Face, searched from inside the desk; nothing here was tried by AP Desk
      const HUB_KINDS = [['chat', 'Everyday chat'], ['coding', 'Coding'], ['translation', 'Translation']];
      async function tabFind() {
        st.find ||= { q: '', kind: null, res: null, open: {}, files: {} };
        const f = st.find;
        const q = ui.h('input', { type: 'search', value: f.q, placeholder: 'A name or a maker', title: 'For example granite or ibm-granite', 'aria-label': 'Search Hugging Face', 'data-apd': 'hub-q', class: 'mdl-addr' });
        const out = ui.h('div', { class: 'mdl-hub', 'data-apd': 'hub-results' });
        const run = async (kind = null) => {
          f.q = q.value.trim(); f.kind = kind; out.replaceChildren(ui.h('p', { class: 'sub' }, 'Asking Hugging Face…'));
          try { f.res = await ui.api('local-engine/hub/search?' + new URLSearchParams({ q: f.q, ...(kind ? { kind } : {}) })); f.files = {}; }
          catch (e) { f.res = { error: e.message }; }
          out.replaceChildren(...results());
          for (const b of chips.children) b.setAttribute('aria-pressed', String(HUB_KINDS.find(k => k[1] === b.textContent)?.[0] === kind));
        };
        q.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') run(null); });
        const chips = ui.h('div', { class: 'chips', role: 'group', 'aria-label': 'What it is for' }, HUB_KINDS.map(([id, name]) =>
          ui.h('button', { type: 'button', class: 'chip', 'data-apd': 'hub-kind', 'aria-pressed': String(f.kind === id), onclick: () => run(id) }, name)));
        const fresh = ui.h('div', { 'data-apd': 'hub-new' }, ui.h('p', { class: 'sub' }, 'Reading…'));
        ui.api('local-engine/hub/new').then((n) => fresh.replaceChildren(...newList(n))).catch((e) => fresh.replaceChildren(ui.h('p', { class: 'mdl-warn' }, e.message)));
        if (f.res) out.replaceChildren(...results());
        return [
          ui.h('div', { class: 'mdl-boxhead' }, ui.h('div', { class: 'lbl', 'data-apd': 'hub-what' }, ui.h('span', null, 'Hugging Face'), ui.hint('Search Hugging Face for model files the desk\'s own engine (llama.cpp) can run: GGUF files. Every download asks you first, goes only into the desk\'s models folder, and stops with Panic.', { title: 'Find more models' })),
            // said once for the view: the search words go to Hugging Face, downloads ask first
            ui.stamp({ marks: [ui.mark('leaves', 'Searches go to Hugging Face'), ui.mark('asks', 'Downloads ask first')] })),
          ui.h('div', { class: 'mdl-addrow' }, q, ui.btn([ui.icon('search'), 'Search'], { kind: 'sm', 'data-apd': 'hub-search', onClick: () => run(null) })),
          chips, out,
          ui.section('New from the makers you already use'), fresh,
          ui.h('p', { class: 'mdl-note', 'data-apd': 'hub-github' }, ui.h('a', { class: 'mdl-link', href: 'https://github.com/ggml-org/llama.cpp/releases', target: '_blank', rel: 'noopener noreferrer' }, ui.icon('open'), 'llama.cpp releases'),
            ui.hint('The engine itself comes from its release page on GitHub. Model files are not kept on GitHub, so the desk does not search it for models.', { title: 'GitHub' })),
        ];
      }
      const num = (n) => n == null ? null : Number(n).toLocaleString(ui.state.settings?.locale || undefined);
      function results() {
        const f = st.find; const r = f.res;
        if (!r) return [];
        if (r.error) return [ui.h('p', { class: 'mdl-warn', 'data-apd': 'hub-error' }, r.error)];
        if (!r.results.length) return [ui.empty('Hugging Face listed nothing for this.', 'search')];
        return [ui.h('p', { class: 'sub', 'data-apd': 'hub-how' }, `Hugging Face's own list of ${r.how}${r.words ? ` ("${r.words}")` : ''}, most downloaded first, as it gave them on ${ui.fmt.when(r.at)}.`), ...r.results.map(hubRow)];
      }
      const licenceWords = (l) => l ? `Licence: ${l} (as its page states it)` : 'No licence stated';
      function hubRow(x) {
        const f = st.find; const files = f.files[x.repo];
        const more = ui.btn(files ? 'Hide the files' : 'See the files', { kind: 'ghost sm', 'data-apd': 'hub-files', onClick: async () => {
          if (f.files[x.repo]) { delete f.files[x.repo]; return redrawFind(); }
          more.disabled = true; more.textContent = 'Reading the files…';
          try { f.files[x.repo] = await ui.api('local-engine/hub/files?repo=' + encodeURIComponent(x.repo)); } catch (e) { f.files[x.repo] = { error: e.message }; }
          redrawFind();
        } });
        return ui.h('div', { class: 'line mdl-dlrow mdl-hubrow', 'data-apd': 'hub-row' },
          ui.h('div', null, ui.h('span', { class: 'mdl-famlabel mdl-nm' }, x.name), ' ', ui.h('span', { class: 'sub' }, 'by ' + x.maker),
            ui.h('span', { class: 'd' }, [licenceWords(x.licence), x.downloads != null ? `${num(x.downloads)} downloads` : null, x.lastModified ? `last changed ${ui.fmt.date(x.lastModified)}` : null].filter(Boolean).join(' · ')),
            x.onList ? ui.h('span', { class: 'd', 'data-apd': 'hub-tried' }, 'On the desk\'s own list too (Downloads), where its maker\'s words are kept with the date read.') : null,
            x.gated ? ui.h('span', { class: 'd', 'data-apd': 'hub-gated' }, 'Its maker asks you to accept their conditions on its page before you download it. ', ui.h('a', { href: 'https://huggingface.co/' + x.repo, target: '_blank', rel: 'noopener noreferrer' }, 'Open its page')) : null,
            files ? filesBlock(x, files) : null),
          more);
      }
      function redrawFind() { const out = body.querySelector('[data-apd=hub-results]'); if (out) out.replaceChildren(...results()); }
      function filesBlock(x, r) {
        if (r.error) return ui.h('p', { class: 'mdl-warn' }, r.error);
        const arch = r.arch ? (r.archKnown ? `The desk's engine (${r.engine}) names this kind of model (${r.arch}) in its source.` : `The desk's engine (${r.engine}) does not name this kind of model (${r.arch}), so it may not start.`) : 'Hugging Face gave no model kind for these files, so it was not checked against the engine.';
        const gated = r.gated && !r.tokenSaved;
        return ui.h('div', { class: 'mdl-hubfiles', 'data-apd': 'hub-filelist' },
          ui.h('span', { class: 'd' }, arch),
          r.helpers ? ui.h('span', { class: 'd' }, `${r.helpers} helper file${r.helpers > 1 ? 's' : ''} (for pictures or drafting) not listed: the engine does not load them.`) : null,
          gated ? ui.h('span', { class: 'd mdl-warn', 'data-apd': 'hub-gated-todo' }, 'To download it: open its page and accept its maker\'s conditions there, then save your Hugging Face token under Providers and keys.') : null,
          ...(r.models.length ? r.models.map(m => ui.h('div', { class: 'mdl-fampick', 'data-apd': 'hub-file' },
            ui.h('div', null, ui.h('span', { class: 'sub' }, m.name),
              ui.h('span', { class: 'd' }, [ui.fmt.bytes(m.size), m.parts > 1 ? `${m.parts} files` : null, m.fitWord].filter(Boolean).join(' · ')),
              m.fitLine ? ui.h('span', { class: 'd' }, m.fitLine) : null,
              ui.h('span', { class: 'd' }, m.hashed ? 'Checked against the SHA-256 Hugging Face lists, after the download.' : 'Hugging Face lists no SHA-256 for it: not checked against a hash.'),
              ui.h('span', { class: 'd' }, `As Hugging Face listed it on ${ui.fmt.when(r.at)}.`)),
            m.here ? stChip(ui, 'In the built-in engine', 'ok') : m.onList ? ui.h('span', { class: 'val' }, 'On the desk\'s list: see Downloads')
              : ui.btn('Download', { kind: 'ghost sm', 'data-apd': 'hub-get', disabled: gated, title: gated ? 'Accept its conditions and save your Hugging Face token first' : null, onClick: () => hubGet(x, r, m) })))
            : [ui.h('span', { class: 'd' }, 'No GGUF model file in it that the engine can open.')]));
      }
      async function hubGet(x, r, m) {
        const had = st.plan?.model?.here || st.eng?.model?.here ? (st.eng?.model?.name || st.plan?.model?.name) : null;
        // too big for this PC: still one yes (an open platform: the owner may still choose it), with why and whose decision it is
        const big = m.fits === false ? ` ${m.fitLine || 'Too big for this PC.'} It may be very slow or not start. This is your decision.` : '';
        const words = `${m.name} from ${x.repo}, ${ui.fmt.bytes(m.size)}. ${licenceWords(r.licence)}.${had ? ` The built-in engine keeps one model: when this one is downloaded and checked, ${had} is removed to free its space.` : ''}${big}`;
        if (!await ui.confirm(words, { title: 'Download for the built-in engine?', ok: 'Download' })) return;
        try { st.eng = await ui.api('local-engine/hub/add', { body: { repo: x.repo, path: m.path } }); ui.toast(`Download of ${m.name} is waiting for your approval. You can keep working meanwhile.`, 'ok'); st.plan = null; }
        catch (e) { ui.toast(`Not started: ${e.message}`, 'err'); }
      }
      function newList(n) {
        // the new list was not read: Failed when Hugging Face was asked and did not answer (read again tomorrow), else Off
        // (offline, or everything stopped: not asked); the desk's own line in the sign's name
        const head = n.line ? ui.h('p', { class: 'mdl-note', 'data-apd': 'hub-new-line' }, n.code ? ui.stateSign('Failed', { title: n.line }) : ui.stateSign('Off', { title: n.line }), ui.h('span', null, n.code ? 'New list not read today' : 'Not asked today')) : null;
        const when = n.at ? ui.h('p', { class: 'sub' }, ui.safety('A list only: nothing is downloaded', 'live', 'shield'),
          ui.hint(`The newest GGUF models of ${(n.makers || []).join(', ')} on Hugging Face, read ${ui.fmt.when(n.at)} (at most once a day, while this page is open). A list only: nothing is downloaded or switched on.`, { title: 'New models' })) : null;
        const rows = (n.results || []).map(x => ui.h('div', { class: 'line mdl-dlrow', 'data-apd': 'hub-new-row' },
          ui.h('div', null, ui.h('span', { class: 'mdl-famlabel' }, x.name), ' ', ui.h('span', { class: 'sub' }, 'by ' + x.maker),
            ui.h('span', { class: 'd' }, [licenceWords(x.licence), x.created ? `added ${ui.fmt.date(x.created)}` : null].filter(Boolean).join(' · '))),
          ui.btn('Look', { kind: 'ghost sm', onClick: () => { const box = body.querySelector('[data-apd=hub-q]'); if (box) { box.value = x.repo; body.querySelector('[data-apd=hub-search]')?.click(); } } })));
        return [head, when, ...(rows.length ? rows : n.line ? [] : [ui.h('p', { class: 'sub' }, 'Nothing new listed.')])].filter(Boolean);
      }

      // ----- Try it on this PC: the desk's three fixed questions, timed on this PC; answers shown as they are
      const secs = (ms) => Math.round(ms / 100) / 10;
      // a try that loaded the model names the load apart from the first word once loaded
      const triedWords = (t) => `answered, ${t.wordsPerSecond != null ? `${t.wordsPerSecond} words a second` : 'words a second unknown'}${t.loadMs != null ? `, started in about ${secs(t.loadMs)} seconds (loading the model)${t.firstWordMs != null ? `, then the first word after about ${secs(t.firstWordMs)} seconds` : ''}` : t.firstWordMs != null ? `, first word after about ${secs(t.firstWordMs)} seconds` : ''}`;
      function triedLines(m) {
        const t = st.tries?.tries?.[m.id];
        if (m.from === 'own') return [ui.h('span', { class: 'sub', 'data-apd': 'own-added' }, 'Added by you from a file · not checked against a hash'), t ? ui.h('span', { class: 'sub', 'data-apd': 'try-line' }, `Tried on this PC on ${ui.fmt.date(t.at)}: ${t.answered ? triedWords(t) : (t.error || 'it did not answer all three questions.')}`) : null,
          t?.answers?.length ? ui.h('details', { class: 'sub', 'data-apd': 'try-answers' }, ui.h('summary', null, 'What it answered (shown as it is; the desk does not grade it)'), ...t.answers.map(a => ui.h('p', { class: 'sub' }, ui.h('span', null, a.q), ui.h('br'), ui.h('span', null, a.a || '(nothing)')))) : null].filter(Boolean);
        const from = m.from === 'hf' ? [ui.h('span', { class: 'sub', 'data-apd': 'hf-added' }, `Added by you from Hugging Face on ${ui.fmt.date(m.addedAt)}.`), m.hashChecked === false ? ui.h('span', { class: 'sub' }, 'Not checked against a hash: Hugging Face listed none for it.') : null] : [];
        const line = t ? `Tried on this PC on ${ui.fmt.date(t.at)}: ${t.answered ? triedWords(t) : (t.error || 'it did not answer all three questions.')}` : null;
        // a model with no try yet shows its Try it button, nothing more
        const said = line;
        const answers = t?.answers?.length ? ui.h('details', { class: 'sub', 'data-apd': 'try-answers' }, ui.h('summary', null, 'What it answered (shown as it is; the desk does not grade it)'),
          ...t.answers.map(a => ui.h('p', { class: 'sub' }, ui.h('span', null, a.q), ui.h('br'), ui.h('span', null, a.a || '(nothing)')))) : null;
        return [...from, said ? ui.h('span', { class: 'sub', 'data-apd': 'try-line' }, said) : null, answers].filter(Boolean);
      }
      function tryBtn(m) {
        const j = st.tryJob || (st.tries?.running ? { id: st.tries.running } : null);
        if (j) return ui.h('span', { class: 'row', 'data-apd': 'try-running' }, ui.h('span', { class: 'sub' }, `Trying… ${j.detail && j.detail !== 'Starting' ? j.detail.toLowerCase() : ''}`.trim()),
          ui.btn([ui.icon('stop'), 'Stop'], { kind: 'ghost sm', onClick: () => ui.api(`jobs/${encodeURIComponent(j.id)}/stop`, { method: 'POST' }).then(() => ui.toast('Stopped.', 'ok')).catch(e => ui.toast(e.message, 'err')) }));
        return ui.btn([ui.icon('play'), 'Try it'], { kind: 'ghost sm', 'data-apd': 'try-it', title: 'Try it on this PC: three short questions, the same for every model; it measures the first word and the words a second on this PC', onClick: async (ev) => {
          const b = ev?.currentTarget || ev?.target; if (b?.disabled) return; if (b) b.disabled = true;   // one press, until it is answered
          try { st.tryJob = await ui.api(API + 'try', { body: {} }); ui.toast(`Trying ${m.name} with three short questions. You can stop it at any time.`, 'ok'); await drawEngine(); }
          catch (e) { ui.toast(`Not started: ${e.message}`, 'err'); if (b) b.disabled = false; }
        } });
      }
      // ----- the desk's own local model (llama.cpp's llama-server and one model, fetched in the background)
      async function drawEngine() {
        if (!st.engineEl) return;
        let e, plan;
        try { [e, plan] = await Promise.all([ui.api('local-engine'), st.plan && Date.now() - st.planAt < 60000 ? st.plan : ui.api('local-engine/plan')]); }
        catch (err) { st.engineEl.replaceChildren(ui.card({ class: 'mdl-eng' }, ui.h('b', null, 'Local model on this PC'), ui.h('p', { class: 'mdl-warn' }, err.message))); return; }
        st.plan = plan; st.planAt = Date.now();
        try { st.tries = await ui.api(API + 'tries'); } catch { st.tries = st.tries || { tries: {} }; }
        st.engineEl.replaceChildren(engineCard(e, plan));
      }
      // ----- My own models: the owner's .gguf files in the desk's my-models folder (ui-my-models.js)
      async function drawMine() { await drawMyModels(ui, st.mineEl, async () => { st.plan = null; await drawEngine(); await drawMine(); await load(); }); }
      const PHASE = { none: [null, ''],   // nothing here yet: no word; the Get button with its size is the next step
        downloading: ['Downloading', 'wait'], ready: ['Ready', 'ok'], starting: ['Starting', 'wait'], running: ['Running', 'ok'], stopped: ['Stopped', ''], off: ['Switched off', ''], failed: ['Did not work', 'stop'] };
      // the expected wait per answer, from the plan's own seconds (the hardware rule); none given, the words say speed only
      // the expected wait as the Fit sign (minutes are the desk's estimate); a model with no seconds says speed only
      const waitSign = (c, plan) => { const s = c?.waitSeconds; const state = c?.fits === false ? 'big' : c?.usable === false ? 'slow' : 'fits';
        return (s != null || state === 'big' ? ui.fit({ state, needGb: c?.needsGb, roomGb: plan.hardware?.budgetGb, seconds: s }) : null) || ui.h('span', { class: 'mdl-wl' }, ui.icon('clock'), 'Answer time'); };
      const left = (s) => s == null ? '' : s < 90 ? `about ${Math.max(5, Math.round(s / 5) * 5)} s left` : s < 5400 ? `about ${Math.round(s / 60)} min left` : `about ${Math.round(s / 3600)} h left`;
      function engineCard(e, plan) {
        const act = (path, body, msg) => async () => { try { const r = await ui.api('local-engine/' + path, { body: body || {} }); if (msg) ui.toast(typeof msg === 'function' ? msg(r) : msg, 'ok'); if (r?.ownNote) ui.toast(r.ownNote, 'ok'); st.plan = null; await drawEngine(); await drawMine(); await load(); } catch (err) { ui.toast(err.message, 'err'); } };
        // every download still waits for the owner's yes: the head says so, not Downloading
        const allWait = e.phase === 'downloading' && (e.downloads || []).length > 0 && e.downloads.every(d => d.state === 'waiting');
        const [word, kind] = allWait ? ['Waiting for you', 'wait'] : PHASE[e.phase] || [e.phase, ''];
        const m = e.model || plan.model; const here = e.phase === 'ready' || e.phase === 'running' || e.phase === 'stopped' || e.phase === 'starting';
        // every model in the list, with its size and the memory it needs; one too large for this PC can be chosen after one warning
        const pick = ui.h('select', { 'aria-label': 'Model for this PC', 'data-apd': 'engine-model' }, plan.model ? null : ui.h('option', { value: '', selected: true, disabled: true }, 'Choose a model'),
          ...(plan.choices || []).map(c => ui.h('option', { value: c.id, 'data-fits': String(!!c.fits), selected: c.id === (plan.model?.id) }, `${c.name} · ${c.sizeText} · needs about ${c.needsGb} GB${c.fits ? (c.usable === false ? ' · fits in memory, too slow here' : c.id === plan.recommended ? ' · suggested for this PC' : '') : ' · more than this PC has'}`)));
        pick.onchange = async () => {
          const c = (plan.choices || []).find(x => x.id === pick.value);
          if (c && c.fits && c.usable === false && !await ui.confirm(c.wait, { title: `Choose ${c.name}?`, ok: 'Choose it' })) { pick.value = plan.model?.id || ''; return; }
          if (c && !c.fits && !await ui.confirm('This model needs more memory than this PC has. It may be very slow or not start.', { title: `Choose ${c.name}?`, ok: 'Choose it' })) { pick.value = plan.model?.id || ''; return; }
          try { await ui.api('local-engine/choose', { body: { model: pick.value } }); st.plan = null; await drawEngine(); } catch (err) { ui.toast(err.message, 'err'); }
        };
        const get = ui.btn([ui.icon('download'), here && e.model && plan.model && e.model.id !== plan.model.id ? `Get ${plan.model.name} (${plan.totalText})` : e.phase === 'failed' ? `Try again (${plan.totalText})` : `Get a local model (${plan.totalText})`], { kind: 'sm', 'data-apd': 'engine-get', disabled: !plan.ok || !e.on, title: plan.ok ? null : plan.reason, onClick: act('get', { model: pick.value }, 'Each download asks you first. You can keep working meanwhile.') });
        // a download: its name, one status chip (waiting, paused, next, or how far), the bar, and Pause or Resume and Cancel
        // the status is said once: when every download waits, the head says so and the rows carry no chip; the progress
        // line says how far only while one runs (its hook stays, empty)
        const dls = (e.downloads || []).map(d => ui.h('div', { class: 'mdl-dl', 'data-apd': 'engine-download' },
          ui.h('div', { class: 'mdl-dlhead' }, ui.h('span', { class: 'mdl-dl-title mdl-nm', title: d.title }, d.title),
            allWait ? null : d.state === 'waiting' ? ui.chip('Waiting for you', { kind: 'slow', icon: 'wait' }) : d.state === 'paused' ? ui.chip('Paused', { kind: 'idle', icon: 'pause' }) : d.state === 'queued' ? ui.chip('Next in line', { kind: 'idle' }) : ui.chip(`Downloading ${d.total ? Math.floor(d.done / d.total * 100) : 0}%`, { kind: 'info', icon: 'download' })),
          ui.h('span', { class: 'sub', 'data-apd': 'engine-progress', hidden: ['waiting', 'paused', 'queued'].includes(d.state) }, ['waiting', 'paused', 'queued'].includes(d.state) ? '' : `${d.doneText} of ${d.totalText}${d.speedText ? ' · ' + d.speedText : ''}${d.secondsLeft != null ? ' · ' + left(d.secondsLeft) : ''}`),
          ui.meter(d.total ? d.done / d.total : 0, { live: d.state === 'running' }),
          d.reason && d.state !== 'waiting' ? ui.h('span', { class: 'sub mdl-reason' }, d.reason) : null,
          ui.h('div', { class: 'row' }, d.state === 'paused' ? ibtn(ui, 'play', 'Resume', { kind: 'ghost sm', onClick: () => ui.api(`downloads/${d.id}/resume`, { body: {} }).then(drawEngine).catch(err => ui.toast(err.message, 'err')) }) : d.state === 'running' || d.state === 'queued' ? ibtn(ui, 'pause', 'Pause', { kind: 'ghost sm', onClick: () => ui.api(`downloads/${d.id}/pause`, { body: {} }).then(drawEngine).catch(err => ui.toast(err.message, 'err')) }) : null,
            ibtn(ui, 'close', 'Cancel', { kind: 'ghost sm', onClick: () => ui.api(`downloads/${d.id}/cancel`, { body: {} }).then(drawEngine).catch(err => ui.toast(err.message, 'err')) }))));
        const hwLine = plan.hardware?.line ? `${plan.hardware.line}${plan.hardware.budgetGb != null ? ` About ${plan.hardware.budgetGb} GB of its memory can go to a model.` : ''}${plan.hardware.memoryLine ? ' ' + plan.hardware.memoryLine : ''}` : null;
        const facts = m?.from === 'own' ? `${m.name} · ${m.sizeText} · your own file from your models folder · tools not checked` : m ? `${m.name} · ${m.sizeText} · ${m.licence}${m.publisher ? ' · by ' + m.publisher : ''} · ${m.tools ? 'can use tools' : 'chat only, no tools'}` : 'No model is recommended for this PC. One can still be chosen from the list.';
        const eng = e.engine ? `llama.cpp ${e.engine.release} (${e.engine.licence}) · ${e.engine.label}` : plan.engine ? `llama.cpp ${plan.engine.name.replace('llama.cpp ', '')} (${plan.engine.licence}) · ${plan.engine.label} · ${plan.engine.sizeText}` : null;
        // the card: what it is, one status and its switch; the model with its size; what runs here and why behind the "i"
        const factsEl = m ? ui.h('div', { class: 'mdl-facts', title: facts }, nm(ui, m.name), ui.chip(m.sizeText, { kind: 'plain', icon: 'download' }), m.from === 'own' ? ui.chip('Your own file', { kind: 'plain', icon: 'folder' }) : ui.chip(m.tools ? 'Uses tools' : 'Chat only', { kind: 'plain' }),
          m.from !== 'own' && m.licence ? ui.chip(`Licence: ${m.licence}`, { kind: 'plain' }) : null)
          : ui.h('div', { class: 'sub' }, facts);
        const why = [eng, hwLine].filter(Boolean).join(' ');
        return ui.card({ class: 'mdl-eng', 'data-apd': 'engine-card', 'data-phase': e.phase },
          ui.h('div', { class: 'mdl-ehead' }, ui.h('span', { class: 'ti info' }, ui.icon('chip')), ui.h('h3', null, 'Local model on this PC'), why ? ui.hint(why, { title: 'This PC' }) : null, word ? stChip(ui, word, kind) : null, ui.h('span', { class: 'grow' }),
            ui.sw(e.on, 'Local engine', async (on) => { await act('switch', { on }, on ? 'Local engine on.' : 'Local engine off: it is stopped and nothing is downloaded.')(); })),
          factsEl,
          ...(here && e.model ? triedLines(e.model) : []),
          m?.wait || plan.model?.wait ? ui.h('p', { class: 'sub mdl-wait', 'data-apd': 'engine-wait' }, waitSign(plan.model || m, plan), ui.hint(plan.model?.wait || m.wait, { title: 'Answer time' })) : null,
          // why the sizes stop where they do: the desk's own sentence behind its "i"
          plan.note ? ui.h('p', { class: 'sub mdl-wait', 'data-apd': 'engine-note' }, ui.icon('chip'), 'Smaller models offered', ui.hint(plan.note, { title: 'Model sizes' })) : null,
          plan.freeNote && !here ? ui.h('p', { class: 'sub', 'data-apd': 'engine-free' }, plan.freeNote) : null,
          plan.warning && !here ? ui.h('p', { class: 'mdl-warn', 'data-apd': 'engine-warning' }, plan.warning) : null,
          e.ownNote ? ui.h('p', { class: 'sub', 'data-apd': 'engine-own' }, e.ownNote) : null,
          e.reason ? ui.h('p', { class: e.phase === 'failed' || e.phase === 'off' ? 'mdl-warn' : 'sub', 'data-apd': 'engine-reason' }, e.reason) : null,
          !plan.ok && plan.reason && !here ? ui.h('p', { class: 'mdl-warn' }, plan.reason) : null,
          ...dls,
          ui.h('div', { class: 'row mdl-eng-acts' },
            e.phase === 'downloading' ? null : [pick, (!here || (e.model && plan.model && e.model.id !== plan.model.id && !(e.own && plan.model.here))) ? get : null],
            here && e.on ? testBtn({ provider: 'llama' }, async () => { await drawEngine(); await load(); }) : null,
            here && e.on ? tryBtn(e.model) : null,
            e.phase === 'running' ? ibtn(ui, 'stop', 'Stop', { kind: 'ghost sm', onClick: act('stop', null, 'Stopped. It starts again when a local model is needed.') }) : null,
            here || e.downloads?.length || e.used ? ui.btn([ui.icon('delete'), 'Remove'], { kind: 'ghost sm', 'data-apd': 'engine-remove', onClick: async () => { if (!await ui.confirm(`Remove the local model and its program from this PC? This frees ${ui.fmt.bytes(e.used || 0)}. It can be downloaded again.`, { title: 'Remove the local model?', ok: 'Remove' })) return; await act('remove', null, (r) => `Removed. ${r.freedText} freed.`)(); } }) : null),
          here ? ui.h('div', { class: 'mdl-frow' }, ui.h('span', { class: 'fl' }, 'Keep the local model loaded', ui.hint(`Start it when the desk starts and keep it in memory. Off: it starts when needed and stops after ${ui.plural(e.idleMinutes, 'minute')} without use.`, { title: 'Keep loaded' })), ui.h('span', { class: 'fc' }, ui.sw(e.keepLoaded, 'Keep the local model loaded', (on) => act('keep-loaded', { on })()))) : null,
          ui.h('p', { class: 'mdl-note mdl-safe' }, ui.safety('Runs on this PC, works offline', 'live', 'lock'),
            ui.hint('Runs only on this PC and works while the desk is offline. Each download asks you first, is checked against its published fingerprint (SHA-256) before use, and stops with Panic.', { title: 'Downloads' })));
      }
      async function tabLoras() {
        const l = await ui.api(API + 'loras');
        const folder = ui.h('input', { type: 'text', value: l.folder?.folder || '', placeholder: 'A folder with adapters, for example D:\\Models\\loras', class: 'mdl-addr', 'aria-label': 'Folder with adapters' });
        return [
          ui.h('div', { class: 'mdl-boxhead' }, ui.h('div', { class: 'lbl', 'data-apd': 'lora-what' }, ui.h('span', null, 'Add-on files'), ui.hint('A LoRA is a small add-on file that changes how a local model answers. Most people never need one.', { title: 'LoRAs' })),
            ui.h('span', { class: 'mdl-note' }, Object.assign(ui.chip('Adapters: Ollama models only', { kind: 'idle', icon: 'layers' }), { title: 'Adapters work inside Ollama models' }), ui.hint('The desk does not train LoRAs, does not switch adapters while a model runs, and cannot add adapters to router or keyed models. To use a GGUF adapter, build an Ollama model with a Modelfile that has an ADAPTER line, then pick that model.', { title: 'Adapters' }))),
          ui.section('Adapters inside Ollama models'),
          ...(l.ollama.ok ? (l.ollama.items.length ? l.ollama.items.map(x => ui.line(x.adapter, `Built into ${x.model} (Modelfile ADAPTER)`, stChip(ui, 'In use', 'ok'))) : [ui.empty('No adapters in the Ollama models', 'layers')]) : [ui.empty('Ollama is not running', 'layers')]),
          ui.section('A folder you pick'),
          ui.h('div', { class: 'mdl-addrow' }, folder, ibtn(ui, 'folder', 'Look', { kind: 'ghost sm', onClick: async () => { try { await ui.api(API + 'loras/scan', { body: { folder: folder.value } }); ui.toast('Opening a folder outside the workspace asks you first.'); } catch (e) { ui.toast(e.message, 'err'); } } })),
          ...(l.folder ? (l.folder.items.length ? l.folder.items.map(x => ui.line(x.name, `${x.kind} · ${ui.fmt.bytes(x.size)}`)) : [ui.empty(`No adapters found in ${l.folder.folder}.`, 'folder')]) : []),
        ];
      }
      async function tabNodes() {
        const [hw, ll, gw] = await Promise.all([st.hw ? st.hw : ui.api(API + 'hardware'), ui.api(API + 'litellm'), ui.api(API + 'gateway').catch(() => ({ found: false }))]);
        st.hw = hw;
        const nodes = ui.state.settings['network.lanNodes'] || (await ui.api('settings'))['network.lanNodes'] || [];
        // a refused save (a person who is not the keeper, a bad address) says why and changes nothing on the page
        const saveNodes = async (list, words) => {
          let r; try { r = await set({ 'network.lanNodes': list }); } catch (e) { ui.toast(e, 'err'); return false; }
          st.nodeNotice = r?.notice || null;   // saved, but an address outside this PC and the owner's network: said beside the field
          await load(); drawTab(); if (words) ui.toast(words, 'ok'); return true;
        };
        const scan = ibtn(ui, 'retry', 'Scan', { kind: 'ghost sm', onClick: async () => { scan.disabled = true; scan.label('Scanning…'); try { st.hw = await ui.api(API + 'hardware?force=1'); drawTab(); } catch (e) { ui.toast(e.message, 'err'); } } });
        const name = ui.h('input', { type: 'text', placeholder: 'Name, for example Ryzen PC', 'aria-label': 'Name' });
        const addr = ui.h('input', { type: 'text', placeholder: 'Address, for example 192.168.1.20:11434', 'aria-label': 'Address' });
        const model = ui.h('input', { type: 'text', placeholder: 'Model on that PC', 'aria-label': 'Model on that PC' });
        const llKey = ui.h('input', { type: 'password', placeholder: 'LiteLLM key (master key)', class: 'mdl-pw', 'aria-label': 'LiteLLM key' });
        const tests = st.data?.active || [];
        // the drive that holds the models, free and total, and how much AP Desk uses (Settings, AI space on this PC); filled when counted
        const drive = ui.h('span', { class: 'd', 'data-apd': 'hw-drive' });
        ui.api('space-use').then((s) => { if (s?.hardwareLine) drive.replaceChildren(ui.icon('drive'), 'Drive', ui.hint(s.hardwareLine + ` Counted ${ui.fmt.when(s.at)}.`, { title: 'Drive' })); }).catch(() => {});
        return [
          ui.h('div', { class: 'mdl-boxhead' }, ui.h('div', { class: 'lbl', 'data-apd': 'nodes-what' }, ui.h('span', null, 'This PC and your network'), ui.hint('A node is another PC on your own network that runs models for this desk.', { title: 'Nodes' })),
            ui.safety('Nodes stay on your own network', 'live', 'shield')),
          ui.h('div', { class: 'line mdl-host' }, ui.h('div', { title: hw.line + ` Scanned ${ui.fmt.when(hw.at)}.` }, ui.h('span', { class: 'mdl-hn' }, ui.h('span', { class: 'ti info' }, ui.icon('chip')), 'This PC', ui.hint(hw.line + ` Scanned ${ui.fmt.when(hw.at)}.`, { title: 'This PC' })),
            ui.h('span', { class: 'mdl-facts' }, ui.chip(hw.gpu ? `${hw.gpu.name} · ${hw.gpu.vramGb} GB` : 'No graphics card found', { kind: 'plain' }), ui.chip(`${hw.ramGb} GB RAM`, { kind: 'plain' }), ui.chip(hw.cpu.name, { kind: 'plain' })), drive), scan),
          ui.section('Other PCs on your network', 'Another PC running Ollama or a router. Offline, the desk still uses these, because they are on your own network.'),
          ...(nodes.length ? nodes.map(n => ui.h('div', { class: 'line' }, ui.h('div', null, nm(ui, n.name || n.baseUrl), ui.h('span', { class: 'd mdl-nm' }, `${n.baseUrl} · ${n.model || 'auto'}`)),
            testLine(tests.find(a => a.provider === 'lan:' + n.id)?.test, ui),
            ui.sw(n.enabled !== false, n.name || 'Node', (on) => saveNodes(nodes.map(x => x.id === n.id ? { ...x, enabled: on } : x))),
            n.enabled !== false ? testBtn({ provider: 'lan:' + n.id, model: n.model || null }, async () => { await load(); drawTab(); }) : null,
            ui.iconBtn('delete', `Remove ${n.name || 'the node'}`, { kind: 'sm', onClick: () => saveNodes(nodes.filter(x => x.id !== n.id), `${n.name || 'The node'} removed.`) }))) : [ui.empty('Add another PC on your network', 'nodes')]),
          ui.h('div', { class: 'mdl-addrow mdl-nodeadd' }, name, addr, model, ibtn(ui, 'add', 'Add', { kind: 'ghost sm', onClick: async () => {
            if (!addr.value.trim()) return ui.needs(addr, 'Type the address of the other PC.');
            let base = addr.value.trim().replace(/\/$/, ''); if (!/^https?:\/\//.test(base)) base = 'http://' + base; if (/:11434$/.test(base)) base += '/v1';
            let probe; try { probe = await ui.api(API + 'lan/probe', { body: { baseUrl: base } }); } catch (e) { probe = { ok: false, models: [] }; }
            const id = (name.value || 'node').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) + '-' + Date.now().toString(36).slice(-4);
            const models = probe.models || [];
            await saveNodes([...nodes, { id, name: name.value.trim() || base, baseUrl: base, model: model.value.trim() || models[0] || '', enabled: true }],
              probe.ok ? `Saved. It answers with ${ui.plural(models.length, 'model')}.` : 'Saved. It does not answer now: check that the program on that PC is running.');
          } })),
          st.nodeNotice ? ui.h('p', { class: 'sub', role: 'status', 'data-apd': 'node-notice', style: { margin: '6px 0 10px' } }, st.nodeNotice) : null,
          ll.found || gw.found ? ui.section('Found on this PC') : null,
          // a model gateway the person runs here: named as it names itself; its calls are "cost not known"
          gw.found ? ui.h('div', { 'data-apd': 'gateway-card' }, ui.line(`${gw.name} on this PC`, gw.added ? 'Added as a provider' : `Answers · ${ui.plural(gw.models.length, 'model')}`, gw.added ? stChip(ui, 'Added', 'ok') : null),
            ui.h('p', { class: 'mdl-note' }, ui.safety(`What you send goes to ${gw.name}, then onward`, 'slow', 'share')),
            ui.h('p', { class: 'mdl-note' }, ui.safety('Cost not known: held while paid calls are off', 'slow', 'coins'), ui.hint('Mark the key Free tier under Providers and keys if every model behind it is free.', { title: 'Cost' })),
            gw.added ? null : ui.h('div', { class: 'mdl-addrow' }, ui.btn([ui.icon('add'), 'Add as a provider'], { kind: 'ghost sm', onClick: async () => {
              try { await ui.api(API + 'keys', { body: { provider: 'custom', value: 'desk-on-this-pc', label: `${gw.name} on this PC`, baseUrl: gw.url, model: gw.models[0] || '', gateway: true } }); ui.toast(`${gw.name} added. Test it under Providers and keys.`, 'ok'); await load(); drawTab(); } catch (e) { ui.toast(e.message, 'err'); }
            } }))) : null,
          ll.found ? (ll.added ? ui.line('LiteLLM on this PC', `Added as a Custom provider · ${ll.models.join(', ')}`, stChip(ui, 'Added', 'ok'))
            : ui.h('div', null, ui.line('LiteLLM on this PC', `Answers${ll.models.length ? ' · ' + ll.models.join(', ') : ' · its model list needs your LiteLLM key'}`), ui.h('div', { class: 'mdl-addrow' }, llKey, ui.btn([ui.icon('add'), 'Add as a provider'], { kind: 'ghost sm', onClick: async () => {
              try { await ui.api(API + 'keys', { body: { provider: 'custom', value: llKey.value || 'sk-no-key-needed', label: 'LiteLLM on this PC', baseUrl: ll.url, model: ll.models[0] || '' } }); ui.toast('LiteLLM added. Test it under Providers and keys.', 'ok'); await load(); drawTab(); } catch (e) { ui.toast(e.message, 'err'); }
            } }))))
            : null,
        ];
      }
      async function tabUsage() {
        const u = await ui.api(API + 'usage');
        const tot = u.today.reduce((s, r) => ({ calls: s.calls + r.calls, failed: s.failed + r.failed, cost: s.cost + r.cost, unknown: s.unknown + (r.unknown || 0) }), { calls: 0, failed: 0, cost: 0, unknown: 0 });
        // a call whose cost the desk cannot know is shown as "not known", with its tokens, never as 0
        const costCell = (r) => r.unknown ? (r.cost ? `${ui.fmt.money(r.cost, u.currency)} + not known` : 'not known') : ui.fmt.money(r.cost, u.currency);
        // the day in tiles (real figures only), what it cost in the owner's currency, and the free ones said once
        const money = tot.unknown ? (tot.cost ? `${ui.fmt.money(tot.cost, u.currency)} + not known` : 'Not known') : ui.fmt.money(tot.cost, u.currency);
        return [ui.h('div', { class: 'tilerow mdl-stats', 'data-apd': 'usage-today' },
            ui.tile({ icon: 'chat', value: tot.calls, label: 'Calls today', tone: 'brand' }), ui.tile({ icon: 'warning', value: tot.failed, label: 'Failed today', tone: tot.failed ? 'slow' : 'live' }),
            ui.tile({ icon: 'coins', value: money, label: 'Cost today (about)', tone: 'slow', warm: tot.cost > 0 })),
          ui.h('p', { class: 'mdl-note', title: `Today: ${ui.plural(tot.calls, 'call')}, ${tot.failed} failed, about ${ui.fmt.money(tot.cost, u.currency)}${tot.unknown ? `, and ${tot.unknown} call${tot.unknown === 1 ? '' : 's'} whose cost is not known` : ''}.` }, ui.safety('Free API and local models cost nothing', 'live', 'shield')),
          ui.table([{ label: 'Model', render: r => r.label }, { label: 'Calls', render: r => String(r.calls) }, { label: 'Failed', render: r => String(r.failed) }, { label: 'Tokens', render: r => String(r.tokens) }, { label: 'Cost (about)', render: costCell }], u.today, { empty: 'No model calls today.' })];
      }

      ui.on('models', (c) => { load().catch(() => {}); if (c?.change === 'signin') ui.toast(c.ok ? 'Signed in. The key is saved on this PC.' : c.code === 'stopped' ? 'Sign-in stopped.' : 'Sign-in did not finish. Try again, or add a key.', c.ok ? 'ok' : 'err'); if (c?.change === 'local-engine' && st.tab === T('Local models')) drawEngine().catch(() => {}); if (c?.change === 'local-engine' && st.tab === T('Your kit')) kitAgain(); });
      let dlTimer = null;
      ui.on('downloads', () => { if (st.tab !== T('Local models') || dlTimer) return; dlTimer = setTimeout(() => { dlTimer = null; drawEngine().catch(() => {}); }, 400); });
      // the paid switch flipped elsewhere (Settings, another window): the held marks follow it
      ui.on('settings', (c) => { if (c && 'spend.paidModels' in c && ui.state.settings) ui.state.settings['spend.paidModels'] = c['spend.paidModels'] === true; if (c && ('online' in c || 'spend.paidModels' in c)) load().catch(() => {}); });
      ui.on('job', (j) => {
        if (!j || !String(j.kind || '').startsWith('models.')) return;
        st.jobs[j.id] = j;
        if (j.kind === 'models.pull' && st.tab === T('Local models')) drawTab();
        // Downloads: the card says how far it is from the job itself; only a finished download reads the list again (it is now installed)
        if (j.kind === 'models.pull' && st.tab === T('Downloads')) { if (j.status === 'done') drawTab(); else dlCtx.redraw(); }
        if (j.kind === 'models.pull' && st.tab === T('Your kit')) keepFocus(kitCtx.redraw);
        // a model just installed tests itself, so its card shows whether it answers
        if (j.kind === 'models.pull' && j.status === 'done' && j.input?.model) testing('Testing the local model…', () => ui.api(API + 'test', { body: { provider: 'ollama', model: j.input.model, auto: true } })).then(() => load()).catch(() => {});
        if (j.kind === 'models.try') { st.tryJob = ['running', 'waiting'].includes(j.status) ? j : null; if (st.tab === T('Local models')) drawEngine().catch(() => {}); if (j.status === 'done') ui.toast(j.output?.answered ? `The try is done: ${triedWords(j.output)}` : `The try is done: ${j.output?.error || 'it did not answer all three questions.'}`, j.output?.answered ? 'ok' : 'err'); }
        if (j.kind === 'models.lora' && st.tab === T('LoRAs') && j.status !== 'running' && j.status !== 'waiting') drawTab();
        if (j.status === 'failed') ui.toast(`${j.title}: ${j.error}`, 'err');
      });
      await load();
      drawTab();
    },
  },
};
