// (ui-rows.js: the server serves only ui*.js files of a module to the page.) The words of "Get more from your desk", made from what the desk really holds now (facts, gathered in server.js).
// Plain data in, plain rows out, so every sentence can be checked by a test. No key, no part of one and no folder path
// is ever in the facts or the rows: only added or not added, and the date of a real answer.
//
// The rule for every "Without it" and "With it": a true statement of what this desk does, backed by something the code
// can show (a capability, the hardware scan's own estimate, or the desk's own records with their dates). Where there is
// nothing to show, the plain difference, with no comparing word.

/** The four providers the owner named, in his order; the rest of providers.json follows under "More providers". */
export const FIRST_PROVIDERS = ['openrouter', 'openai', 'anthropic', 'gemini'];
export const SHORT = { anthropic: 'Anthropic (Claude)', gemini: 'Google Gemini' };

export const STATE_WORDS = {
  working: 'Working', added: 'Added', failed: 'Added, the last try got no answer', none: 'Not added',
  notNeeded: 'Not needed', canDo: 'A model here can do this', cannot: 'No model here does this', told: 'Added',
};
const state = (kind, extra = {}) => ({ kind, word: STATE_WORDS[kind], ...extra });
const moduleState = (m, name) => m === 'absent' ? { kind: 'absent', word: `${name} is not part of this desk` } : { kind: 'off', word: `${name} is switched off` };
const switchOn = (id) => ({ label: 'Switch it on in Settings, Modules', href: '#/settings/modules?module=' + id });
const list = (names) => names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
const secs = (ms) => { const s = Math.round(ms / 100) / 10; return `${s} second${s === 1 ? '' : 's'}`; };

/** The one line about chat, true for this desk now (also the greeting's first line). when(iso): the screen's own date
 *  words in the owner's zone (kit.fmt.when); without it no date is written, never a UTC time. */
export function chatLine(chat, when = null) {
  if (chat?.now === 'offline') return 'The desk is set to Offline, and no model on this PC can answer. Switch it online, or get a model for this PC.';
  if (!chat || chat.now === 'none') return 'Two free ways to get an AI model: download one to this PC, or add a key from a provider with a free plan.';
  if (chat.now === 'local') return 'Chat runs on the model on this PC. It is free and stays on this PC.';
  if (chat.now === 'lmstudio') {
    if (chat.worked) return 'Chat runs on the model in LM Studio on this PC.';   // the door's last call through it got an answer
    if (chat.failed) { const d = chat.failed.at && when ? when(chat.failed.at) : ''; return `Chat is set to use the model in LM Studio on this PC. Its last try got no answer${d ? ` (${d})` : ''}.`; }
    return 'Chat is set to use the model in LM Studio on this PC.';
  }
  if (chat.now === 'key') {
    if (chat.worked) return `Chat runs on your key for ${chat.name}.`;   // the door's last call through it got an answer
    if (chat.failed) { const d = chat.failed.at && when ? when(chat.failed.at) : ''; return `Chat is set to use your key for ${chat.name}. Its last try got no answer${d ? ` (${d})` : ''}.`; }
    return `Chat is set to use your key for ${chat.name}.`;
  }
  if (chat.now === 'lan') {
    if (chat.worked) return `Chat runs on a model on another PC in your network (${chat.name}).`;   // the door's last call to it got an answer
    if (chat.failed) { const d = chat.failed.at && when ? when(chat.failed.at) : ''; return `Chat is set to use the model on ${chat.name} in your network. Its last try got no answer${d ? ` (${d})` : ''}.`; }
    return `Chat is set to use the model on ${chat.name} in your network.`;
  }
  return 'Chat runs on the free models of the Free API. They need no key but can be slow.';
}

/** The Free API's own record on this desk, for "Without it" of an online model: only when there are calls to show. */
function freeRecord(r) {
  if (!r || !r.calls) return '';
  const half = r.ok && r.medianMs != null ? `; half of its answers took more than ${secs(r.medianMs)}` : '';
  return ` In the last ${r.days} days it answered ${r.ok} of ${r.calls} calls on this desk${half}.`;
}

function providerRow(p, f) {
  const st = f.stayLocal && !p.added ? state('notNeeded', { why: 'You chose to stay with the model on this PC.' })
    : p.worked ? state('working', { at: p.worked.at }) : p.failed ? state('failed', { at: p.failed.at }) : p.added ? state('added') : state('none');
  return {
    id: 'provider:' + p.id, title: SHORT[p.id] || p.name, state: st, free: p.freeNote || null,
    unlocks: 'Chat and your agents answer with a model of this provider, on your key.',
    go: { label: p.added ? 'Open its keys' : 'Add a key', href: '#/models?open=' + encodeURIComponent(p.id) },
    tryIt: p.added && !p.worked ? { kind: 'model', provider: p.id } : null,
  };
}

/** At the top of Add these first: a link only to the starter set on Models, Downloads (that card is the Models page's). */
export const STARTER = Object.freeze({ id: 'starter', title: 'A starter set for this PC', go: Object.freeze({ label: 'See the starter set', href: '#/models?tab=Downloads&starter=1' }) });

/** Found on this PC: one line per model server that answered at its usual address on this PC, at most five names and
 *  "and N more", one button; after the press the row's state comes from the door's own records. Nothing answered at
 *  either address: one quiet row (for the set-up list; the greeting shows nothing). Not looked (Offline): no claim. */
export function foundLines(found) {
  const places = found?.places || [];
  const rows = places.filter(p => p.found).map(p => {
    const n = p.count ?? (p.models || []).length; const names = (p.models || []).slice(0, 5);
    const rest = n - names.length;
    const st = !p.used ? null : p.worked ? state('working', { at: p.worked.at }) : p.failed ? state('failed', { at: p.failed.at }) : state('added');
    return {
      id: 'found:' + p.id, line: `Found on this PC: ${p.name} with ${n} model${n === 1 ? '' : 's'}`,
      names: names.length ? list(names.concat(rest > 0 ? [`${rest} more`] : [])) : null,
      use: p.used ? null : 'Use these models', state: st,
      tryIt: p.used && !p.worked ? (p.id === 'lmstudio' ? (p.keyId ? { kind: 'model', provider: 'custom', keyId: p.keyId } : null) : { kind: 'model', provider: 'ollama' }) : null,
    };
  });
  const none = !rows.length && places.length && places.every(p => p.looked) ? {
    title: 'Ollama or LM Studio: not found on this PC',
    say: 'Ollama and LM Studio are free programs that run AI models on this PC. When one of them runs, the desk finds it here.',
  } : null;
  return { rows, none };
}

/** The whole page as data: { intro, chat, first: { rows, count, of }, more, also, kinds, stayLocal }. */
export function buildPage(f, { when = null } = {}) {
  const online = f.providers || [];
  const anyKey = online.some(p => p.added);
  const freeOn = f.chat?.free !== false;
  // ---- Add these first: (1) an online model of your choice
  const firstFour = FIRST_PROVIDERS.map(id => online.find(p => p.id === id)).filter(Boolean).map(p => providerRow(p, f));
  const more = online.filter(p => !FIRST_PROVIDERS.includes(p.id)).map(p => providerRow(p, f));
  const keyWorked = online.find(p => p.worked);
  const pickOnline = {
    id: 'online', title: 'One online model of your choice',
    state: keyWorked ? state('working', { at: keyWorked.worked.at }) : anyKey ? state('added') : f.stayLocal ? state('notNeeded', { why: 'You chose to stay with the model on this PC.' }) : state('none'),
    without: freeOn
      ? 'Without it: chat uses the free models of the Free API, which need no key and can be slow.' + freeRecord(f.freeApi)
      : 'Without it: chat has only the models on this PC and your network.',
    with: 'With it: chat and your agents use the provider you choose, on your own key and its plan.',
    choices: firstFour, more,
  };
  // ---- (2) a model on this PC
  const L = f.local || {};
  const plan = L.plan;
  const pickLocal = {
    id: 'local', title: 'A model on this PC',
    state: L.here ? (L.worked ? state('working', { at: L.worked.at }) : state('added')) : state('none'),
    name: L.here ? L.name : plan ? `${plan.name}, ${plan.sizeText}` : null,
    note: !L.here && !plan ? (L.reason || 'The desk has no model to suggest for this PC.') : null,
    without: f.chat?.lan ? `Without it: with the desk offline, the only model chat can use is the one on ${f.chat.lan} in your network.`
      : 'Without it: with the desk offline or with no internet, chat has no model to answer.',
    with: L.lmOnly ? 'With it: chat stays on this PC. The desk uses LM Studio only while it is online; a model from Local models also works offline.' : 'With it: chat also works offline and stays on this PC.'
      + (plan && plan.tools === false ? ' This model cannot use tools.' : '')
      // the hardware scan's own estimate, its first sentence only (the rest may compare with no figure beside it)
      + (plan?.wait ? ` The desk's estimate for this PC: ${String(plan.wait).split(/(?<=\.)\s+/)[0]}` : ''),
    go: { label: L.here ? 'Open Local models' : 'See it in Models, Local models', href: '#/models?tab=' + encodeURIComponent('Local models') },
    tryIt: L.here && !L.worked ? (L.lmOnly ? { kind: 'model', provider: 'custom', keyId: L.lmKeyId } : { kind: 'model', provider: 'llama' }) : null,
  };
  // ---- (3) one search key of your choice
  const S = f.search || { keyless: [], services: [] };
  const keyless = list(S.keyless || []);
  const svc = (S.services || []).map(s => ({
    id: 'search:' + s.id, title: s.name, free: s.free || null,
    state: s.worked ? state('working', { at: s.worked.at }) : s.failed ? state('failed', { at: s.failed.at }) : s.added ? state('added') : state('none'),
    without: `Without it: search uses the engines that need no key (${keyless}).`,
    with: `With it: search also asks ${s.name.replace(/\s*\(.*\)$/, '')}.`,
    go: { label: s.added ? 'Open its keys' : 'Add a key', href: '#/models?open=' + encodeURIComponent('svc:' + s.id) },
    tryIt: s.added && !s.worked && s.testKey ? { kind: 'search', service: s.id, key: s.testKey } : null,
  }));
  const searchWorked = (S.services || []).find(s => s.worked);
  const pickSearch = {
    id: 'search', title: 'One search key of your choice',
    state: searchWorked ? state('working', { at: searchWorked.worked.at }) : (S.services || []).some(s => s.added) ? state('added') : state('none'),
    note: 'Search already works with no key.',
    without: `Without it: search uses the engines that need no key (${keyless}).`,
    with: 'With it: search also asks the service you choose, on your key.',
    choices: svc,
  };
  // ---- (4) your mailbox
  const M = f.mail || {};
  const mailMod = f.modules?.mail || 'absent';
  const pickMail = {
    id: 'mail', title: 'Your mailbox',
    state: mailMod !== 'on' ? moduleState(mailMod, 'Mail') : M.fetched ? state('working') : M.added ? state('added') : state('none'),
    without: 'Without it: your agents can write a mail draft, but there is no mailbox to send it from or to fetch new mail into.',
    with: 'With it: your mail is fetched into Mail, and a draft you approve is sent from your own address.',
    go: mailMod === 'on' ? { label: M.added ? 'Open Mail accounts' : 'Add your mailbox', href: '#/settings/mail' } : mailMod === 'off' ? switchOn('mail') : null,
  };
  const picks = [pickOnline, pickLocal, pickSearch, pickMail];
  const added = [anyKey, !!L.here, (S.services || []).some(s => s.added), mailMod === 'on' && !!M.added].filter(Boolean).length;

  // ---- Also useful
  const also = [];
  const V = f.voice || {}; const voiceMod = f.modules?.voice || 'absent';
  const voiceHas = [V.whisper && 'whisper.cpp on this PC', V.piper && 'Piper on this PC', V.eleven?.added && 'ElevenLabs'].filter(Boolean);
  also.push({
    id: 'voice', title: 'Voice',
    state: voiceMod !== 'on' ? moduleState(voiceMod, 'Voice') : V.eleven?.worked ? state('working', { at: V.eleven.worked.at }) : voiceHas.length ? state('added') : state('none'),
    without: 'Without it: Voice listens and speaks with the browser\'s own speech (Edge, Chrome).',
    with: 'With it: Voice can also listen and speak with whisper.cpp and Piper on this PC, or with ElevenLabs on your key.' + (voiceHas.length ? ` Here now: ${list(voiceHas)}.` : ''),
    go: voiceMod === 'on' ? { label: 'Open Voice', href: '#/settings/voice' } : voiceMod === 'off' ? switchOn('voice') : null,
  });
  const A = f.alerts || {}; const chMod = f.modules?.channels || 'absent';
  also.push({
    id: 'alerts', title: 'Alerts on your phone',
    state: chMod !== 'on' ? moduleState(chMod, 'Channels') : A.telegram?.listening ? state('working') : (A.telegram?.added || A.ntfy?.on) ? state('added') : state('none'),
    without: 'Without it: the desk tells you about approvals and finished jobs only on this PC.',
    with: 'With it: the desk can send them to your phone through Telegram or ntfy.',
    go: chMod === 'on' ? { label: 'Open Channels', href: '#/settings/channels' } : chMod === 'off' ? switchOn('channels') : null,
  });
  const C = f.connect || {}; const cMod = f.modules?.connect || 'absent';
  also.push({
    id: 'connect', title: 'Outside tools',
    state: cMod !== 'on' ? moduleState(cMod, 'Outside tools') : C.worked ? state('working') : C.added ? state('added') : state('none'),
    without: 'Without it: your agents use the desk\'s own tools only.',
    with: 'With it: your agents can also use the tools you tick on outside tool servers, such as Apify and Composio, each with its own key.',
    go: cMod === 'on' ? { label: 'Open Outside tools', href: '#/connect' } : cMod === 'off' ? switchOn('connect') : null,
  });
  if (f.modules?.company === 'on') also.push({
    id: 'company', title: 'Your company',
    state: f.company?.told ? state('told') : state('none'),
    without: 'Without it: your agents do not know your company\'s name or what you do.',
    with: 'With it: your agents use your company\'s name and what you do when they write for you.',
    go: { label: 'Open Your company', href: '#/company' },
  });
  also.push({ id: 'space', title: 'AI space on this PC', space: true, go: { label: 'Open AI space', href: '#/settings/folder' } });

  return {
    intro: 'Nothing on this page is required. The desk works as it is; the only thing chat needs is one model.',
    chat: chatLine(f.chat, when),
    first: { title: 'Add these first', sub: 'Four picks, each your own choice.', starter: STARTER, rows: picks, added, of: picks.length, count: `${added} of ${picks.length} added` },
    also: { title: 'Also useful', rows: also },
    kinds: kindRows(f),
    stayLocal: { on: !!f.stayLocal, label: 'I will stay with the model on this PC', sub: 'Ticked, the dot on Models stops asking for an online key. You can untick it at any time.' },
  };
}

/** "By what you want to do": one row for each function a part of the desk calls today. Left out, and why, in LEFT_OUT. */
export const KINDS = ['ocr', 'embeddings', 'speech', 'voices'];
export const LEFT_OUT = 'Pictures and screenshots, Translation, Long documents and every other kind are under All kinds of model.';
export function kindRows(f) {
  const K = f.kinds || {}; const cats = new Map((f.categories || []).map(c => [c.id, c]));
  const out = [];
  const row = (id, st, without, withIt, extra = {}) => { const c = cats.get(id) || {}; out.push({ id: 'kind:' + id, title: c.name || id, say: extra.say === false ? null : (c.say || null), state: st, without, with: withIt, go: { label: 'Open in Models, Downloads', href: `#/models?tab=Downloads&cat=${encodeURIComponent(id)}` }, ...extra.more }); };
  const pick = (k) => k?.worked ? state('working', { at: k.worked.at }) : k?.here ? state('canDo') : state('cannot');
  const o = K.ocr || {};
  const door = o.noneLine || 'No model on this PC can read pictures.';   // the model door's own sentence for a scan nobody here can read
  row('ocr', pick(o), 'Without it: ' + door[0].toLowerCase() + door.slice(1),
    'With it: the text of scans and photos of documents is read on this PC, in Files, in Knowledge and in mail attachments.' + (o.onlineOnly ? ' An online model here can also read one file when you choose it for that file.' : ''));
  const e = K.embeddings || {};
  // categories.json says "Knowledge search"; in this version Memory is what uses it (Knowledge searches by words), so that sentence is not shown
  row('embeddings', f.modules?.memory === 'off' ? moduleState('off', 'Memory') : pick(e),
    'Without it: Memory finds what your agents remember by words only.', 'With it: Memory also finds remembered things by their meaning.', { say: false });
  const voiceMod = f.modules?.voice || 'absent';
  const s = K.speech || {};
  row('speech', voiceMod !== 'on' ? moduleState(voiceMod, 'Voice') : pick(s),
    'Without it: Voice writes down what you say only with the browser\'s own speech service (Edge, Chrome).', 'With it: Voice can also write down speech with whisper.cpp on this PC or with ElevenLabs.');
  const v = K.voices || {};
  row('voices', voiceMod !== 'on' ? moduleState(voiceMod, 'Voice') : pick(v),
    'Without it: answers are read aloud with the browser\'s own voices.', 'With it: answers can also be read aloud by Piper on this PC or by ElevenLabs.');
  return { title: 'By what you want to do', sub: 'Models by what they do. The desk asks for none of these; add one when you want it.', rows: out, leftOut: LEFT_OUT, all: { label: 'All kinds of model', href: '#/models?tab=Downloads' } };
}

// ---------------------------------------------------------------------------------------------------------------------
// The face of the page (the less-text look): rows grouped by what the owner gets. Each row: an icon, a name, at most 10
// words of what it adds, its signs (cost, what leaves this PC, size), at most ONE state, ONE main action, and the "i" with
// the longer sentences above (buildPage) in its sheet. Plain data, so a test can hold every word to its cap.

/** The privacy mark of a provider's plan (app/core/providers.json "plans", sent by the Models module): the same rule and
 *  words as the Downloads tab (modules/models/ui-downloads.js privacyOf). null plan: "No statement · treat as kept". */
export function planMark(plan, planId) {
  if (!plan) return { kind: 'leaves', text: 'No statement · treat as kept' };
  const { keeps, trains, logsDays } = plan;
  if (trains === 'yes') return { kind: 'leaves', text: planId === 'free' ? 'Trains on free use' : 'Trains on what you send' };
  if (keeps === 'yes' || keeps === 'may') {
    const text = logsDays ? `Logs up to ${logsDays} days` : keeps === 'yes' ? 'Keeps prompts · No customer data' : 'May keep prompts · No customer data';
    return { kind: 'leaves', text, title: trains == null ? `${text} · training not stated` : null };
  }
  if (trains === 'may') return { kind: 'leaves', text: 'May train on prompts' };
  if (keeps === 'no' && trains === 'no') return { kind: 'safe', text: 'Not kept, not trained on' };
  return { kind: 'leaves', text: 'No statement · treat as kept' };
}

/** Which plan a provider row speaks for: its free plan where it has one, else its paid plan. A free plan not offered in
 *  the owner's country (the server's "offered", or the kit route's) never speaks: the paid plan does, or none. */
export function planOf(plans, id, { freeOff = false } = {}) {
  const p = plans?.[id]; if (!p) return { id: null, plan: null };
  const off = freeOff || p.free?.offered === false;
  return p.free && !off ? { id: 'free', plan: p.free } : p.paid ? { id: 'paid', plan: p.paid } : { id: null, plan: null };
}
/** The plan's own terms that are safety, cost or where-it-goes lines (the Downloads tab's TERMS): drawn word for word. */
const TERMS = ['testingOnly', 'noPersonalText', 'where', 'someModelsPaid', 'oneAtATime'];
const termsOf = (pl) => pl && (TERMS.some(k => pl[k]) || pl.business === false) ? (pl.said || []) : [];

/** The words of the Providers and keys tab for a key held while Paid model calls is off (modules/models/ui.js, the tier
 *  chip and the billing hint), and Your kit's face for it (modules/models/ui-kit.js: Off, "held while ..."). */
export const HELD_SAID = 'held while Paid model calls is off';
export const HELD_WHY = 'A key not marked Free tier is called only while Paid model calls is on.';

/** An address on this PC or the owner's own network, by the model door's rule (app/core/offline.js isLocalAddress): a
 *  Custom key there costs nothing, so the door does not hold it. */
const LOCAL_END = /\.(local|lan|home|home\.arpa|internal|localdomain|ts\.net|fritz\.box)$/;
const v4Private = (a, b) => a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
export function localAddress(u) {
  let x; try { x = new URL(String(u)); } catch { return false; }
  const host = x.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (['localhost', '127.0.0.1', '::1'].includes(host)) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host); if (v4) return v4Private(Number(v4[1]), Number(v4[2]));
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host); if (mapped) { const hi = parseInt(mapped[1], 16); return v4Private(hi >> 8, hi & 255); }
  if (host.includes(':')) return /^(fc|fd|fe8|fe9|fea|feb)/.test(host);
  return !host.includes('.') || LOCAL_END.test(host);
}
/** Would the model door call this key now? The door's own test (app/core/model-door.js estimate and keyTier): with Paid
 *  model calls off it calls only a key it prices at nothing: OpenRouter (its free models), a key marked Free tier on a
 *  provider that can have one, a Custom key to this PC or the home network. The server's own flag wins where it sends one. */
function keyHeld(prov, k) {
  if (typeof k.held === 'boolean') return k.held;
  const tier = prov.tier || 'paid';
  if (prov.id === 'custom') return !(k.tier === 'free' || (k.tier !== 'paid' && k.baseUrl && localAddress(k.baseUrl)));
  return !(k.tier === 'free' && tier !== 'paid');
}

/** The one sign for what answers chat now: its words (at most 7), a state where the desk has a record, a mark. */
export function chatSign(chat) {
  const rec = (c) => c?.worked ? { word: 'Ready', at: c.worked.at, said: 'last answer' } : c?.failed ? { word: 'Failed', at: c.failed.at, said: 'last try got no answer' } : null;   // no answer on record: the row's words say it is set, the action tries it
  if (chat?.now === 'offline') return { text: 'Offline · nothing here answers', state: { word: 'Off', said: 'the desk is set to Offline' } };
  if (!chat || chat.now === 'none') return { text: 'Get a free model', state: null };
  if (chat.now === 'local') return { text: 'On this PC', mark: { kind: 'here', text: 'Stays on this PC' } };
  if (chat.now === 'lmstudio') return { text: 'LM Studio on this PC', state: rec(chat) };
  if (chat.now === 'key') return { text: `Your ${chat.name} key`, state: rec(chat), mark: { kind: 'leaves', text: `Chats go to ${chat.name}` } };
  if (chat.now === 'lan') return { text: `${chat.name}, in your network`, state: rec(chat) };
  return { text: 'Free API', mark: { kind: 'leaves', text: 'May keep prompts' } };
}

const strip = (s) => s ? String(s).replace(/^With(out)? it: /, '').replace(/^./, (c) => c.toUpperCase()) : null;
const sheetOf = (r, more = {}) => ({ facts: [['Without it', strip(r.without)], ['With it', strip(r.with)], ...(more.facts || [])], why: more.why || null, more: more.more || [] });
/** A state from buildPage's state words, as a sign: the kit's word list, a dated record, or the not-tried sign. */
function signOf(st, name) {
  if (!st) return null;
  switch (st.kind) {
    case 'working': return { word: 'Ready', at: st.at || null, said: st.at ? 'last answer' : 'working', days: st.days || null };
    case 'failed': return { word: 'Failed', at: st.at || null, said: 'last try got no answer' };
    case 'added': return null;   // added, no answer on record: the row offers Try it
    case 'told': return { plain: 'Added', label: `${name}: added` };   // what he told the desk; no check of it is made, so never Ready
    case 'canDo': return { covered: 'here' };
    case 'cannot': return null;   // no model here does it: the row's action finds one
    case 'off': return { word: 'Off', said: st.word };
    case 'absent': return { word: 'Off', said: st.word };
    default: return null;   // not added, not needed: the default is not drawn; the row's action says it
  }
}
const btnOf = (go) => go ? { label: go.label, href: go.href } : null;
const LABEL = { 'Add a key': 'Add key', 'Open its keys': 'Open keys', 'Add your mailbox': 'Add mailbox', 'Open Mail accounts': 'Open Mail', 'Switch it on in Settings, Modules': 'Switch on',
  'Open Voice': 'Open Voice', 'Open Channels': 'Open Channels', 'Open Outside tools': 'Open Outside tools', 'Open Your company': 'Open company', 'Open AI space': 'Open space',
  'Open in Models, Downloads': 'Find models', 'All kinds of model': 'All kinds', 'Open Local models': 'Local models', 'See it in Models, Local models': 'Local models' };
const short = (go) => go ? { ...go, label: LABEL[go.label] || go.label } : null;
const KIND_FACE = {
  ocr: { icon: 'scan', name: 'Scans', adds: null, marks: [{ kind: 'asks', text: 'Online reading only if you choose' }, { kind: 'leaves', text: 'Text may go to your model' }] },
  embeddings: { icon: 'knowledge', name: 'Search by meaning', adds: null, marks: [] },
  speech: { icon: 'mic', name: 'Speech to text', adds: null, marks: [] },
  voices: { icon: 'speaker', name: 'Read aloud', adds: null, marks: [] },
};
/** A search service's own free note as a cost sign of at most 5 words; a longer note in fewer words only where the same
 *  words say it (no figure is added); otherwise the note as it is. Its spoken name is the whole note. */
const FREE_SHORT = { 'Free plan with a monthly allowance': 'Free monthly allowance', '2,500 free searches on sign-up': 'Free 2,500 on sign-up', '1,000 free searches a month': 'Free 1,000/month' };
const freeSign = (note) => note ? { t: 'free', text: FREE_SHORT[note] || note, title: note } : null;

/** The three steps to a free search key, drawn only when the Search module says keyless search answered little today
 *  (f.search.guide: its health().guide). Each service: its own free note, its own sign-up page opened in the person's
 *  browser, the existing key field, and the existing one-call Try it. Nothing is signed up for the person. */
export const GUIDE_STEPS = [{ n: 1, icon: 'open', label: 'Open sign-up' }, { n: 2, icon: 'key', label: 'Paste the key' }, { n: 3, icon: 'play', label: 'Try it' }];
export function searchGuide(S) {
  const list = (S?.guide?.services || []).filter(x => x && x.id);
  if (!list.length) return null;
  return { apd: 'search-guide', title: 'A free search key', steps: GUIDE_STEPS,
    services: list.map(x => ({ id: x.id, name: x.name, free: freeSign(x.free), signup: x.signup || null, key: { label: 'Add key', href: '#/models?open=' + encodeURIComponent('svc:' + x.id) },
      tryIt: x.keyId ? { kind: 'search', service: x.id, key: x.keyId } : null })) };
}

/** faces(f, extra): the groups of the page. extra: plans (the Models module's plans, null when not read), keys (the
 *  Providers list: [{ id, tier, keys: [{ id, enabled, tier, baseUrl, held? }] }], null when not read), paidOn, kit
 *  (local-engine/kit, or null: its online providers carry the server's own offered and held), found ({ places } or
 *  null), space, folder, when. */
export function faces(f, { plans = null, keys = null, paidOn = false, kit = null, found = null, space = null, folder = null, when = null } = {}) {
  const p = buildPage(f, { when });
  const [online, local, search, mail] = p.first.rows;
  const lmId = f.local?.lmKeyId || null;
  const kitProv = new Map(((kit?.rows || []).find(x => x.id === 'online')?.providers || []).map(x => [x.id, x]));
  // a key the model door holds now: the kit route's own flag where it lists the provider, else the door's rule on the key
  // list; null: not known (the key list was not read)
  const heldOf = (id) => {
    if (paidOn || id === 'openrouter') return false;
    const kp = kitProv.get(id); if (kp && kp.keys > 0) return kp.held === true;
    if (!keys) return null;
    const prov = keys.find(k => k.id === id) || { id, keys: [] };
    const on = (prov.keys || []).filter(k => k.enabled && k.id !== lmId);
    return on.length > 0 && on.every(k => keyHeld(prov, k));
  };
  const day = (at) => at && when ? when(at) : null;
  const provRow = (r) => {
    const id = r.id.slice(9); const fp = (f.providers || []).find(x => x.id === id) || {};
    const kp = kitProv.get(id);
    const freeOff = plans?.[id]?.free?.offered === false || kp?.offered === false;
    const pl = planOf(plans, id, { freeOff });
    const notOffered = freeOff && !plans?.[id]?.paid;
    const held = fp.added ? heldOf(id) : false;
    const offSaid = plans?.[id]?.free?.notOfferedSaid || null;
    const state = notOffered ? { word: 'Not offered here', said: offSaid || 'not offered in your country' }
      : held === true ? { word: 'Off', said: HELD_SAID }
      : held === null ? { untried: 'Not checked', label: `${r.title}: not known whether Paid model calls holds this key` }
      : f.stayLocal && !fp.added ? null : signOf(r.state, r.title);
    const signs = notOffered ? [] : [
      pl.id === 'free' ? { t: 'cost', free: true } : pl.id === 'paid' ? { t: 'paid' } : null,
      pl.plan && (pl.plan.perDay != null || pl.plan.perMonth != null || pl.plan.perMin != null) && !pl.plan.limitsCover ? { t: 'limit', plan: pl.plan } : null,
      { t: 'mark', ...planMark(pl.plan, pl.id) },
      ...termsOf(pl.plan).map(text => ({ t: 'term', text })),
    ].filter(Boolean);
    const stillMine = fp.added ? short(btnOf(r.go)) : null;
    const action = notOffered ? stillMine : held !== false ? short(btnOf(r.go)) : r.tryIt ? { label: 'Try it', try: r.tryIt } : short(btnOf(r.go));
    const more = notOffered ? [] : [r.tryIt && action?.try == null ? { label: 'Try it', try: r.tryIt } : null, action?.try ? short(btnOf(r.go)) : null].filter(Boolean);
    return { id: r.id, apd: 'gm-choice', icon: 'key', name: r.title, adds: null, signs, state, action,
      sheet: { facts: [['Plan note', r.free], ['Plan', freeOff ? offSaid || 'The free plan is not offered in your country.' : null], ['Limits', pl.plan ? { limit: pl.plan } : null],
        ['Last answer', held !== false && fp.worked ? day(fp.worked.at) : null], ['Keys', held === true ? HELD_WHY : null]],
        why: r.unlocks, source: pl.plan?.source ? { url: pl.plan.source, read: pl.plan.read } : null, more } };
  };
  // ----- chat models: one kit row, what was found on this PC, the online keys
  const L = f.local || {};
  const kc = kit?.rows?.find(x => x.id === 'chat')?.pick || null;
  const kp = kc ? (kc.rec || kc.only || kc.smallest || null) : null;
  const pickShown = !L.here && !!kp;
  const fw = found ? foundLines(found) : { rows: [], none: null }; const fwNone = fw.none;
  const kitRow = {
    id: 'local', apd: 'gm-pick', icon: 'kit', name: 'Model on this PC', adds: 'Chats offline',
    signs: L.here ? [{ t: 'name', text: L.name }, { t: 'covered', kind: 'here' }]
      : kp ? [{ t: 'name', text: kp.name, label: 'Kit pick' }, { t: 'size', text: kp.size }, { t: 'fit', pick: kp, room: kit.room, fastGb: kit.fastGb }, { t: 'mark', kind: 'asks', text: 'Downloads ask first' }] : [],
    state: L.here ? signOf(local.state, 'The model on this PC') : null,
    action: { label: 'Your kit', href: STARTER.go.href, apd: 'gm-starter' },
    sheet: sheetOf(local, { facts: [['On this PC', L.here ? L.name : null], ['Kit pick', pickShown ? `${kp.name}, ${kp.size}` : null], ['Minimum', kc?.min && !L.here ? `${kc.min.name}, ${kc.min.size}` : null],
      ['Ollama, LM Studio', fwNone ? `Not found on this PC. ${fwNone.say}` : null, 'found-none']],
      why: kc?.none ? 'None is quick enough on this PC; the smallest is shown, and it is slow here.' : null,
      more: [short(btnOf(local.go)), local.tryIt ? { label: 'Try it', try: local.tryIt } : null].filter(Boolean) }),
  };
  const foundRows = fw.rows.map(r => ({ id: r.id, apd: 'found-row', icon: 'program', name: r.id === 'found:lmstudio' ? 'LM Studio' : 'Ollama',
    adds: r.line.replace(/^Found on this PC: (Ollama|LM Studio) with /, '') + ' found on this PC', signs: [],
    state: r.state ? signOf(r.state, r.line) : null,
    action: r.use ? { label: 'Use models', use: r.id.slice(6), apd: 'found-use' } : r.tryIt ? { label: 'Try it', try: r.tryIt, apd: 'found-try' } : null,
    sheet: { facts: [['Models', r.names]], why: 'Nothing is downloaded. Chat can use these models once you press Use models.', more: [] } }));
  const first = online.choices.map(provRow); const rest = online.more.map(provRow);
  const chat = {
    id: 'chat', icon: 'models', title: 'Chat models', sign: chatSign(f.chat), said: chatLine(f.chat, when),
    rows: [kitRow, ...foundRows], found: !!found, none: fw.none ? { title: 'Ollama, LM Studio', word: 'Not found', say: fw.none.say } : null,
    online: { title: 'Online keys', marks: [], paidOn, stay: p.stayLocal, rows: first, more: rest, without: online.without, with: online.with },
  };
  // ----- search: each service says its own free note (one-off sign-up credits are not a free plan)
  const jina = (s) => /^jina/i.test(s.id) || /^Jina/.test(s.title);
  const srch = {
    id: 'search', icon: 'search', title: 'Search', guide: searchGuide(f.search), covered: { kind: 'built-in', text: 'No key needed' }, said: `${search.note} ${search.without.replace(/^Without it: /, 'Without a key, ')}`,
    marks: [{ kind: 'leaves', text: 'Search words to the added service' }],
    rows: search.choices.map(c => ({ id: c.id, apd: 'gm-choice', icon: 'search', name: c.title, adds: null,
      signs: [freeSign(c.free), jina(c) ? { t: 'mark', kind: 'leaves', text: 'Search words, page addresses to Jina' } : null].filter(Boolean),
      state: signOf(c.state, c.title), action: c.tryIt ? { label: 'Try it', try: c.tryIt } : short(btnOf(c.go)),
      sheet: { facts: [['Plan note', c.free], ['With it', strip(c.with)]], why: null, more: c.tryIt ? [short(btnOf(c.go))] : [] } })),
  };
  // ----- also useful: mail, voice, alerts, outside tools, your company, AI space
  const by = (id) => p.also.rows.find(r => r.id === id);
  // a module that is switched off: its button "Switch on" says it, so no Off beside it (the button's name says it in full)
  const rowOf = (r, icon, name, adds, marks, extra = {}) => { if (!r) return null; const off = r.state?.kind === 'off' && r.go;
    return { id: r.id, apd: extra.apd || 'gm-row', icon, name, adds, off: !!off, signs: marks.filter(Boolean).map(m => ({ t: 'mark', ...m })),
      state: off ? null : signOf(r.state, name), action: off ? { ...short(btnOf(r.go)), said: r.state.word } : short(btnOf(r.go)), sheet: sheetOf(r, extra.sheet) }; };
  const V = f.voice || {};
  const voiceOn = f.modules?.voice === 'on';
  const hereNow = [V.whisper && 'whisper.cpp', V.piper && 'Piper'].filter(Boolean);
  const spaceR = by('space');
  const also = {
    id: 'also', icon: 'spark', title: 'Also useful',
    rows: [
      rowOf(mail, 'mail', 'Your mailbox', null, [{ kind: 'asks', text: 'Sends only after your yes' }, { kind: 'leaves', text: 'Mail text goes to your model' }], { apd: 'gm-pick' }),
      rowOf(by('voice'), 'mic', 'Voice', null, [hereNow.length ? { kind: 'here', text: `${hereNow.join(', ')}: on this PC` } : null, { kind: 'leaves', text: 'ElevenLabs: sound and text sent there' }],
        { sheet: { facts: [['Here now', [...hereNow.map(n => n + ' on this PC'), V.eleven?.added && 'ElevenLabs'].filter(Boolean).join(', ') || null]] } }),
      rowOf(by('alerts'), 'bell', 'Phone alerts', null, [{ kind: 'leaves', text: 'Notices via Telegram or ntfy' }], { sheet: { why: 'Approvals and finished jobs. Approval titles are in the notices.' } }),
      rowOf(by('connect'), 'plug', 'Outside tools', null, [{ kind: 'leaves', text: 'Tools see what agents send' }, { kind: 'cost', text: 'May cost on that account' }]),
      rowOf(by('company'), 'company', 'Your company', null, []),
      spaceR ? { id: 'space', apd: 'gm-row', icon: 'drive', name: 'AI space', adds: null,
        signs: [space?.total?.bytes != null ? { t: 'used', bytes: space.total.bytes, more: !!space.total.more, whole: !!space.whole } : null].filter(Boolean),
        state: null, limit: space?.limit?.line || null, action: short(btnOf(spaceR.go)),
        sheet: { facts: [['Files of your agents', folder?.folder || { folder: true }], ['Warning', space?.limit?.line || 'No warning about space is set. You can set one in AI space.']], why: null, more: [] } } : null,
    ].filter(Boolean),
  };
  // ----- models by kind
  const kindMarks = { speech: [voiceOn ? { kind: 'leaves', text: 'Browser: voice to Google or Microsoft' } : null, V.whisper ? { kind: 'here', text: 'whisper.cpp on this PC' } : null, { kind: 'leaves', text: 'ElevenLabs: sound sent there' }] };
  const kinds = {
    id: 'kinds', icon: 'kind', title: 'Models by kind', said: p.kinds.sub,
    rows: p.kinds.rows.map(r => { const k = r.id.slice(5); const F = KIND_FACE[k] || { icon: 'spark', name: r.title, adds: null, marks: [] };
      return { id: r.id, apd: 'gm-kind', icon: F.icon, name: F.name, adds: F.adds, signs: [...F.marks, ...(kindMarks[k] || [])].filter(Boolean).map(m => ({ t: 'mark', ...m })), state: signOf(r.state, F.name), action: short(btnOf(r.go)),
        sheet: sheetOf(r, { facts: [['Kind', r.title]], why: r.say }) }; }),
    left: { label: LEFT_OUT }, all: short(btnOf(p.kinds.all)),
  };
  return { count: `${p.first.added} of ${p.first.of} picks added`, added: p.first.added, of: p.first.of, stamp: [{ kind: 'safe', text: 'All optional', title: 'Nothing on this page is required. The desk works as it is; the only thing chat needs is one model.' }], intro: p.intro,
    estimates: pickShown && kp.fit != null, groups: [chat, srch, also, kinds], stayLocal: p.stayLocal };
}

/** Every word a face draws (for the word-cap tests): row by row, the name, what it adds, the sign words, the state, the action. */
export const faceWords = (r) => [r.name, r.adds, ...(r.signs || []).map(s => [s.label, s.text].filter(Boolean).join(' ')), r.state?.word || r.state?.untried || r.state?.plain || '', r.action?.label || ''].filter(Boolean).join(' ');
