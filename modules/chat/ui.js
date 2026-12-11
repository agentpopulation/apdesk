// Chat page: rail of chats, the conversation at full width, the folding panel. Matches the Chat section of the approved preview.
import { chipText, chipNeedsBusiness } from '/ui/pages/home.js';
import { cleanReply, uniqueOutputs, previewText, stepChips, footTag, waitLine, hasTable, shortCell, railLine, liveText, PANEL_PREFIXES, BARE_LINES, bareStart, lastAsk, cutAtWord, LENGTH_ASK, siteAboutText, startersFor, recordLine } from '/modules/chat/ui-text.js';
import { commandsFor } from '/modules/chat/ui-commands.js';
import { parts as nameParts } from '/modules/chat/ui-names.js';
import { guardOutside, bindPictures, LINK_CSS } from '/modules/chat/ui-links.js';
import { nextAsks, takenLine, firstWordLine, keptKey, KEPT_MAX } from '/modules/chat/ui-next.js';

/** The Everyone chat holds every agent and is never edited (the same line as the server's). */
const EVERYONE_LINE = 'Everyone always holds all your agents. To talk to fewer, make a new group.';
const COORDINATOR_LINE = 'The Manager is in every group: it sums up';
const WHO_ANSWERS = [['everyone', 'Everyone, then a summary'], ['coordinator', 'The Manager']];
// auto-approve, in plain words: what it approves (every ask but these), what it never does, and for how long
const AUTO_WHAT = 'While it is on, the desk says yes for you whenever an agent would ask you first: to save or delete a file, run a command, use the browser, post to a site, log in, change your calendar, or spend within your limits.';
const AUTO_NEVER = 'It never sends anything to a person, never runs a program in Code, never adds or removes a module, never connects to a tool server at a new web address, never starts a playbook for an agent, never changes your customer records, never makes a repeating schedule or a standing instruction for your agents, never lets an agent use a program on this PC, and never spends more than your limits. Press the chip again to switch it off.';
const AUTO_FOR = [[15, '15 minutes'], [60, '1 hour'], ['today', 'Until midnight']];
const AUTO_ON = { 15: 'Auto-approve is on for 15 minutes.', 60: 'Auto-approve is on for 1 hour.', today: 'Auto-approve is on until midnight.' };
// the rating thumbs: outlines drawn here, dim at rest (one path, turned over for "poor")
const THUMB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 11v9H4v-9z"/><path d="M7 11l4-7c1.5 0 2.5 1.2 2.2 2.7L12.7 9H19a2 2 0 0 1 2 2.4l-1.3 6.5A2 2 0 0 1 17.7 20H7"/></svg>';

const API = 'm/chat/';
const PRESETS = [['everyone', 'Everyone'], ['sales-room', 'Sales room'], ['build-room', 'Build room']];
const PRESET_MEMBERS = { 'sales-room': ['coordinator', 'closer', 'scout'], 'build-room': ['coordinator', 'coder', 'operator'] };
const PROVIDER_NAMES = { ollama: 'Ollama', gemini: 'Gemini', openai: 'OpenAI', anthropic: 'Anthropic', openrouter: 'OpenRouter', groq: 'Groq', mistral: 'Mistral', deepseek: 'DeepSeek', together: 'Together', fireworks: 'Fireworks', cerebras: 'Cerebras', xai: 'xAI', custom: 'Custom' };
const STATUS = { running: ['Running', 'run'], waiting: ['Waiting for you', 'wait'], done: ['Done', 'ok'], failed: ['Did not finish', 'stop'], stopped: ['Stopped', 'stop'], interrupted: ['Stopped', 'stop'] };
// the built-in roles and the hired roles of the same kind: their avatar is the role's own icon (Manager route, Researcher book, ...)
const ROLE_AV = { coordinator: 'mgr', scout: 'res', closer: 'sal', operator: 'ops', coder: 'cod', researcher: 'res', sales: 'sal', maker: 'cod' };
const DRAFT_WORDS = { pending: 'Waiting for you', approved: 'Approved', denied: 'Denied', timeout: 'Timed out', aborted: 'Stopped', halted: 'Stopped', sent: 'Sent', failed: 'Not sent' };

let mdLib = null;
async function loadMarkdown() {
  if (mdLib !== null) return mdLib;
  try {
    const [{ marked }, purify] = await Promise.all([import('/vendor/marked/marked.esm.js'), import('/vendor/dompurify/purify.es.mjs')]);
    const DOMPurify = purify.default || purify;
    mdLib = (text) => DOMPurify.sanitize(marked.parse(String(text ?? ''), { gfm: true, breaks: true }), { ADD_ATTR: ['target'] });
    mdLib.inline = (text) => DOMPurify.sanitize(marked.parseInline(String(text ?? ''), { gfm: true }), { ADD_ATTR: ['target'] });
  } catch (e) { console.warn('markdown libraries did not load; using the kit renderer', e); mdLib = false; }
  return mdLib;
}
/** Html built in an inert document (nothing loads there), its outside pictures and links guarded, then put in the page. */
function safeHtml(tag, cls, html) {
  const inert = new DOMParser().parseFromString(`<${tag}${cls ? ` class="${cls}"` : ''}>${html}</${tag}>`, 'text/html');
  guardOutside(inert.body.firstElementChild);
  return bindPictures(document.importNode(inert.body.firstElementChild, true));
}
/** A reply drawn from its text. plain: the chat was made plain (createChat({ plain: true })): text only, no links, pictures or
 *  markup. Otherwise the html is built in an inert document (nothing loads there), outside pictures and links are guarded
 *  (ui-links.js), and only then is it put in the page. */
function md(ui, text, plain = false) {
  if (plain) return ui.h('div', { class: 'md plain', style: { whiteSpace: 'pre-wrap' } }, String(text ?? ''));
  if (!mdLib) return marks(guardOutside(ui.md(text)));
  const el = safeHtml('div', 'md', mdLib(text));
  for (const t of el.querySelectorAll('table')) { const w = document.createElement('div'); w.className = 'scroll'; t.replaceWith(w); w.append(t); }
  for (const c of el.querySelectorAll('th, td')) if (shortCell(c.textContent)) c.classList.add('nw');   // "Day 1" stays on one line
  return marks(el);
}
/** The reply's own source numbers ("AED 1.60 [1]") drawn as a small marker after the figure, and a cell that says only
 *  "not checked" drawn quiet: the words stay exactly the reply's, only their look changes. */
function marks(el) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const hits = []; for (let n = walk.nextNode(); n; n = walk.nextNode()) if (/\[\d{1,2}(?:\s*[,–-]\s*\d{1,2})*\]/.test(n.nodeValue) && !n.parentElement?.closest('a, code, pre')) hits.push(n);
  for (const n of hits) {
    const frag = document.createDocumentFragment(); let last = 0; const v = n.nodeValue;
    for (const m of v.matchAll(/\s?\[(\d{1,2}(?:\s*[,–-]\s*\d{1,2})*)\]/g)) {
      frag.append(v.slice(last, m.index));
      const sup = document.createElement('sup'); sup.className = 'srck'; sup.textContent = m[1].replace(/\s+/g, ''); sup.title = 'Source ' + sup.textContent;
      frag.append(sup); last = m.index + m[0].length;
    }
    frag.append(v.slice(last)); n.replaceWith(frag);
  }
  for (const c of el.querySelectorAll('td')) if (/^\s*not checked\.?\s*$/i.test(c.textContent)) c.classList.add('nc');
  return el;
}

/** One table cell or short line as inline markdown: links open in a new tab. */
function mdInline(ui, text) {
  const s = String(text ?? '');
  if (!/[[*_`]|https?:\/\//.test(s)) return s;
  if (/^https?:\/\/\S+$/.test(s)) return ui.h('a', { href: s, target: '_blank', rel: 'noopener noreferrer', title: s, 'data-where': s }, (() => { try { return new URL(s).hostname.replace(/^www\./, ''); } catch { return s; } })());
  const span = mdLib?.inline ? safeHtml('span', '', mdLib.inline(s)) : (() => { const d = ui.md(s); const p = d.querySelector('p'); return guardOutside(p ? ui.h('span', { html: p.innerHTML }) : d); })();
  for (const a of span.querySelectorAll('a[href]')) { if (!/^https?:/i.test(a.getAttribute('href'))) a.removeAttribute('href'); }
  return span;
}
function fillRow(v, id) { if (v === '$row') return id; if (Array.isArray(v)) return v.map(x => fillRow(x, id)); if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillRow(x, id)])); return v; }
function hasRow(v) { return v === '$row' || (Array.isArray(v) ? v.some(hasRow) : v && typeof v === 'object' ? Object.values(v).some(hasRow) : false); }

function css() {
  if (document.getElementById('chat-css')) return;
  const s = document.createElement('style'); s.id = 'chat-css';
  s.textContent = LINK_CSS + `
.chatv .talk{min-width:0}.chatv .who-t .nm{flex:1}
.chatv .msg{overflow-wrap:anywhere;min-width:0}
.chatv .msg.tbl{max-width:100%}
.chatv .msg .scroll{overflow-x:auto;max-width:100%}
.chatv .msg th,.chatv .msg td{overflow-wrap:normal;word-break:normal;min-width:7em;vertical-align:top}
.chatv .msg th{hyphens:none}.chatv .msg td{overflow-wrap:break-word}
.chatv .msg th.nw,.chatv .msg td.nw{white-space:nowrap;min-width:0}.chatv .msg .md p{margin:0 0 6px}.chatv .msg .md p:last-child{margin:0}
.chatv .msg.it .card{margin-top:8px}.chatv .msg.it .card table{font-size:13px}
.chatv .msg .steps{font-size:11.5px;color:var(--dim);margin-top:4px;display:flex;flex-wrap:wrap;gap:4px 10px}
.chatv .msg.sys{align-self:center;background:none;color:var(--dim);font-size:12px;padding:2px 8px;animation:none}
.chatv .msg .foot{display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center;margin-top:6px}.chatv .msg .foot .time{white-space:nowrap}
/* the shell's .who is the 30 px round avatar button; inside a bubble it is the line that names who answered */
.chatv .msg .who{display:block;width:auto;max-width:100%;height:auto;padding:0;border-radius:0;opacity:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:3px}
.chatv .msg .who .mdl{opacity:.75}
/* chat side panel */
.chatv .talk{position:relative}
/* the one-time tip sits in the header row, clear of the messages, just left of the button it names */
.chatv .panel-tip{margin:0 34px 0 auto;max-width:min(300px,50%);padding:3px 10px;border-radius:8px;background:var(--bubble,var(--card));color:var(--dim);border:1px solid var(--line);font-size:12px;line-height:1.35;flex-shrink:1;min-width:0}
.chatv .panel-tip[hidden]{display:none}
.chatv .msg .act{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.chatv .chat .empty{margin:auto}
.chatv .drawer .line>div:first-child b,.chatv .drawer .line .d{overflow-wrap:anywhere;word-break:break-word}.chatv .drawer .line>.pill,.chatv .drawer .line>.btn{flex-shrink:0;align-self:flex-start}
.chatv .compose .btn.stop{background:var(--stop)}
.chatv .cmds{display:flex;flex-direction:column;gap:2px;margin:0 0 6px;padding:4px;border:1px solid var(--line);border-radius:12px;background:var(--panel,var(--bg));max-height:220px;overflow:auto}
.chatv .cmds[hidden]{display:none}
.chatv .cmds .cmd{display:flex;gap:10px;align-items:baseline;text-align:left;padding:7px 10px;border:0;border-radius:8px;background:none;color:var(--fg);font:inherit;cursor:pointer;min-width:0}
.chatv .cmds .cmd:hover,.chatv .cmds .cmd:focus-visible{background:var(--bubble)}
.chatv .cmds .cn{font-weight:500;flex-shrink:0}.chatv .cmds .ch{color:var(--dim);font-size:13px;overflow-wrap:anywhere;min-width:0}
.chatv .under .mini b{font-weight:500}
.chatv .msg .waiting{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.chatv .msg .wait{font-size:12px;color:var(--dim)}
.chatv .chip.main{background:var(--accent);color:var(--on-accent);border-color:var(--accent);font-weight:500}
.chatv .under a.mini{color:var(--accent);text-decoration:underline;text-underline-offset:2px}
.chatv .alen .q{margin:2px 0 8px;color:var(--dim)}.chatv .alen .ab{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.chatv .alen .ab>div{border:1px solid var(--line);border-radius:8px;padding:8px 10px;min-width:0}.chatv .alen .ab ul{margin:0;padding-left:18px}
.chatv .alen .ab b.k{display:block;margin-bottom:4px}.chatv .alen .act{align-items:center}.chatv .alen .act .mini{margin-left:auto}
@media (max-width:700px){.chatv .alen .ab{grid-template-columns:1fr}}
/* a pass, a time-out, the "still writing" line: one quiet line, not a bubble */
.chatv .msg.sys.quiet{font-style:normal}
.chatv .msg .who{display:flex;align-items:center;justify-content:flex-start;gap:7px;text-align:left}.chatv .msg .who .agav{width:22px;height:22px;border-radius:7px;font-size:10px;box-shadow:none}
.chatv .msg .who .nm2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.chatv .msg .rec{font-size:11.5px;color:var(--dim);margin-top:4px;overflow-wrap:anywhere}
.chatv .rail .who-t .agav{width:28px;height:28px;border-radius:9px;font-size:11px}
/* a narrow rail: the name stays under each picture, so three agents that start with C read apart */
@media (max-width:860px){.chatv .rail .who-t{flex-direction:column;gap:2px;padding:5px 1px}.chatv .rail .who-t .nm{display:block;max-width:100%;font-size:10px;line-height:1.15;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center;flex:none}.chatv .rail .who-t .nm small{display:none}}
/* the drawer's own close button, only where the drawer covers the page */
.chatv .panel-close{display:none}
.chatv .who-answers select{display:block;width:100%;max-width:100%;margin:2px 0 8px}
@media (max-width:860px){.chatv .panel-close{display:inline-flex;position:sticky;top:0;float:right;z-index:1;margin:-4px -4px 0 0}}
/* rating: two dim thumbs beside the time; clearer when the pointer or focus is on the reply */
.chatv .msg .foot{width:0;min-width:100%;max-width:100%;height:auto;padding:0;background:none;border:0;border-radius:0;white-space:normal;color:inherit;font-size:inherit;flex-shrink:1;gap:4px 6px}   /* the page footer's .foot rules stay out of a bubble */   /* the row never makes the bubble wider than its text: it wraps inside it */
.chatv .msg.it{min-width:min(230px,100%)}
.chatv .msg .rate{display:inline-flex;align-items:center;gap:2px;flex-wrap:wrap;min-width:0;max-width:100%}
.chatv .msg .rate .th{width:26px;height:26px;padding:0;border:0;border-radius:8px;background:none;color:var(--faint,var(--dim));display:inline-grid;place-items:center;opacity:.55;cursor:pointer;font-weight:400}
.chatv .msg:hover .rate .th,.chatv .msg:focus-within .rate .th{opacity:.95}
.chatv .msg .rate .th:hover,.chatv .msg .rate .th:focus-visible{background:var(--well,var(--bubble));color:var(--fg)}
.chatv .msg .rate .th svg{width:15px;height:15px;display:block}.chatv .msg .rate .th.dn svg{transform:scaleY(-1)}
.chatv .msg .rate .th[aria-pressed="true"]{opacity:1;color:var(--accent)}.chatv .msg .rate .th.dn[aria-pressed="true"]{color:var(--slow,var(--accent))}
.chatv .msg .rate .lab{font-size:12px;color:var(--dim);margin:0 2px 0 6px;font-weight:400}
.chatv .msg .rate .sep{color:var(--line);margin:0 4px}
.chatv .msg .rate .saved svg{width:14px;height:14px}
.chatv .msg .why{flex-basis:100%;display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;min-width:0}
.chatv .msg .why .chip{font-size:12px;padding:2px 9px;font-weight:400}.chatv .msg .why .chip[aria-pressed="true"]{background:var(--brand-soft,var(--bubble));border-color:var(--accent);color:var(--accent)}
/* a research plan card on a narrow screen: the title gets the whole line, the bar and the state go under it */
@media (max-width:560px){.chatv .msg .card[data-card="progress"] .line{flex-wrap:wrap;row-gap:6px}.chatv .msg .card[data-card="progress"] .line>div:first-child{flex:1 1 100%;min-width:0}.chatv .msg .card[data-card="progress"] .line b{overflow-wrap:break-word;word-break:normal;hyphens:auto}}
.chatv .msg .why .note{font-size:12px;color:var(--dim);background:none;border:0;padding:2px 4px;text-decoration:underline;text-underline-offset:2px;cursor:pointer;font-weight:400}`;
  document.head.append(s);
  // the page's look (template t2): the chat list, the conversation, the composer, the rail of icon controls
  if (!document.getElementById('chat-look-css')) document.head.append(Object.assign(document.createElement('link'), { id: 'chat-look-css', rel: 'stylesheet', href: '/modules/chat/ui.css' }));
}

export const pages = { chat: { title: 'Chat', render, unmount() {} } };

async function render(el, ui, route) {
  // a chat made plain (createChat({ plain: true })) is drawn as text only
  const mdc = (text) => md(ui, text, chat?.settings?.plain === true);
  const { h, api, btn, pill, toast, fmt, empty, line, sw } = ui;
  css(); await loadMarkdown();
  el.classList.add('chatv');
  const rail = h('aside', { class: 'rail', 'aria-label': 'Chats' });
  const grp = h('select', { id: 'grp', 'aria-label': 'Who is in this chat' });
  const grpN = h('span', { class: 'pill hd-n' });
  const hdAv = h('span', { class: 'hd-av' });
  // the panel's own button (folds or opens the whole panel); the rail beside it opens one group at a time
  const panelBtn = h('button', { class: 'mini panel-btn', type: 'button', 'aria-pressed': 'true', 'aria-label': 'Chat panel', title: 'Chat panel', 'aria-controls': 'drawer' }, ui.icon('more'));
  const chatEl = h('div', { class: 'chat', id: 'chat', 'aria-live': 'polite' });
  const chips = h('div', { class: 'chips', id: 'chips' });
  // My asks: the owner's own saved asks (kept by the Chat module, edited on Home); a press fills the box, nothing is sent
  const myAsksEl = h('div', { class: 'myasks', 'data-my-asks': '', role: 'group', 'aria-label': 'My asks', hidden: true });
  const input = h('input', { type: 'text', id: 'ask', placeholder: 'Message', autocomplete: 'off', 'aria-label': 'Message' });
  // the one tinted button of the page: Send (Stop while a reply comes with an empty box); its words stay in the button for screen readers
  const sendWord = h('span', { class: 'vh' }, 'Send');
  const sendIcon = h('span', { class: 'si', 'aria-hidden': 'true' }, ui.icon('send'));
  const sendBtn = h('button', { class: 'ib send', type: 'submit', 'aria-label': 'Send', title: 'Send' }, sendIcon, sendWord);
  const micBtn = ui.iconBtn('mic', 'Speak instead of typing', { kind: 'quiet', hidden: true });
  const attachBtn = ui.iconBtn('attach', 'Add a file to this chat', { kind: 'quiet', onClick: () => fileIn.click() });
  // Kept: his unsent words came back after a reload or a visit elsewhere; the sign goes at his first key
  const keptSign = h('span', { class: 'kept', 'data-kept': '', role: 'status', title: 'Your unsent words are back', hidden: true }, ui.icon('history'), 'Kept');
  const form = h('form', { class: 'compose', id: 'form' }, attachBtn, input, keptSign, micBtn, sendBtn);
  const under = h('div', { class: 'under' });
  const drawerBody = h('div', { class: 'dbody' });
  const pinBtn = h('button', { class: 'ib panel-pin', type: 'button', 'aria-pressed': 'false' }, ui.icon('pin'));
  const closeBtn = h('button', { class: 'mini panel-close', type: 'button', 'aria-label': 'Close the panel', title: 'Close the panel' }, ui.icon('close'));
  const drawer = h('aside', { class: 'drawer', id: 'drawer', 'aria-label': 'Chat panel' }, h('div', null, closeBtn, drawerBody));
  const hdTitle = h('b', { class: 'hd-title', hidden: true }, 'Everyone');
  const tip = h('div', { class: 'panel-tip', role: 'status', hidden: true }, 'Panel folded. The icons on the right open it.');
  const fileIn = h('input', { type: 'file', hidden: true, multiple: true });
  // the rail of icon controls: one per group of the panel; each opens the panel on its own group (the same controls)
  const GROUPS = [['team', 'users', 'Team'], ['schedule', 'calendar', 'Schedule'], ['task', 'tasks', 'Tasks'], ['files', 'files', 'Outputs'], ['research', 'research', 'Deep research']];
  const railBtns = new Map(GROUPS.map(([k, ic, label]) => [k, h('button', { class: 'ib', type: 'button', 'data-group': k, 'aria-label': label, title: label, 'aria-controls': 'drawer', 'aria-expanded': 'false', onclick: () => openGroup(k) }, ui.icon(ic), h('span', { class: 'pdot', 'aria-hidden': 'true', hidden: true }))]));
  railBtns.set('settings', h('button', { class: 'ib', type: 'button', 'data-group': 'settings', 'aria-label': 'This chat', title: 'This chat', 'aria-controls': 'drawer', 'aria-expanded': 'false', onclick: () => openGroup('settings') }, ui.icon('settings')));
  const icoRail = h('nav', { class: 'icorail', 'aria-label': 'Chat panel groups' }, ...GROUPS.map(([k]) => railBtns.get(k)), pinBtn, h('span', { class: 'sp' }), h('span', { class: 'dv', 'aria-hidden': 'true' }), railBtns.get('settings'));
  // the commands modules offer, shown as the owner types "/" at the start of the box (a module's own hint beside each)
  const cmdBox = h('div', { class: 'cmds', id: 'cmds', role: 'listbox', 'aria-label': 'Commands', hidden: true });
  el.append(rail, h('div', { class: 'talk' }, h('div', { class: 'row hd' }, hdAv, grp, hdTitle, grpN, tip, panelBtn), chatEl, chips, myAsksEl, cmdBox, form, under, fileIn), drawer, icoRail);

  // The panel shows when a chat opens and folds away 3 seconds later, unless it is pinned, the pointer is over it, focus is in it
  // or one of its pop-ups is open. On a narrow screen it stays a drawer that opens only from its button (nothing folds by itself, nothing is remembered).
  // shown: the group the panel holds now ('all' when pinned or opened from its own button)
  const narrow = () => { try { return matchMedia('(max-width: 860px)').matches; } catch { return false; } };
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };
  const FOLD_MS = 3000;
  let pinned = store.get('apd-chat-pin') === '1';
  let panelOpen = !narrow() && (pinned || store.get('apd-chat-panel') !== 'closed');
  let shown = pinned ? 'all' : 'team';
  let foldTimer = null; let tipTimer = null; let tipShown = false; const news = new Set();
  const inUse = () => drawer.matches(':hover') || drawer.contains(document.activeElement) || !!document.querySelector('#modal:not([hidden])');
  const paintPanel = () => {
    drawer.classList.toggle('open', panelOpen); panelBtn.setAttribute('aria-pressed', String(panelOpen));
    drawer.inert = !panelOpen;   // a folded panel's controls are out of the Tab order and out of reach of screen readers
    if (pinned) shown = 'all';
    drawer.dataset.show = shown;
    for (const g of drawerBody.querySelectorAll(':scope > [data-group]')) g.hidden = shown !== 'all' && g.dataset.group !== shown;
    if (panelOpen) { news.delete(shown); if (shown === 'all') news.clear(); tip.hidden = true; clearTimeout(tipTimer); }
    for (const [k, b] of railBtns) { const on = panelOpen && (shown === k || shown === 'all'); b.classList.toggle('on', on && shown === k); b.setAttribute('aria-expanded', String(on)); const d = b.querySelector('.pdot'); if (d) d.hidden = !news.has(k); }
    pinBtn.setAttribute('aria-pressed', String(pinned));
    pinBtn.replaceChildren(ui.icon(pinned ? 'unpin' : 'pin'));
    const t = pinned ? 'Let the panel fold away' : 'Keep the panel open'; pinBtn.title = t; pinBtn.setAttribute('aria-label', t);
  };
  const armFold = () => {
    clearTimeout(foldTimer); if (narrow() || pinned || !panelOpen) return;
    foldTimer = setTimeout(() => {
      if (!alive || pinned || !panelOpen) return;
      if (inUse()) { if (document.querySelector('#modal:not([hidden])')) armFold(); return; }
      panelOpen = false; paintPanel(); firstFoldTip();
    }, FOLD_MS);
  };
  const firstFoldTip = () => {
    if (tipShown || store.get('apd-chat-panel-tip') === '1') return;
    tipShown = true; store.set('apd-chat-panel-tip', '1'); tip.hidden = false;
    tipTimer = setTimeout(() => { tip.hidden = true; }, 6000);
  };
  // keep: the owner chose it, so it is remembered. Without it the panel only showed or folded by itself.
  const setPanel = (open, { keep = true } = {}) => {
    panelOpen = open; paintPanel();
    if (keep && !narrow()) store.set('apd-chat-panel', open ? 'open' : 'closed');
    if (open && !narrow()) armFold(); else clearTimeout(foldTimer);
  };
  // something new for the owner here (group: where it is): show that group for a moment, or only mark its icon while he is typing
  const panelNews = (group = 'all') => {
    if (narrow() || !alive) return;
    if (panelOpen) { armFold(); return; }
    if (input.value.trim() && document.activeElement === input) { news.add(group); paintPanel(); return; }
    if (!pinned) shown = group;
    setPanel(true, { keep: false });
  };
  /** A rail icon: the panel opens on that group, with the focus in it; the same icon again (or Escape) folds it. */
  function openGroup(k) {
    if (panelOpen && shown === k && !pinned) { setPanel(false, { keep: false }); return; }
    if (!pinned) shown = k;
    setPanel(true, { keep: false });
    const first = drawerBody.querySelector(`:scope > [data-group="${k}"] :is(button, select, input, a[href])`);
    try { (first || railBtns.get(k)).focus({ preventScroll: true }); } catch {}
  }
  setPanel(panelOpen, { keep: false });
  panelBtn.onclick = () => { if (!panelOpen && !pinned) shown = 'all'; setPanel(!panelOpen); };
  closeBtn.onclick = () => { setPanel(false); try { panelBtn.focus({ preventScroll: true }); } catch {} };
  pinBtn.onclick = () => { pinned = !pinned; store.set('apd-chat-pin', pinned ? '1' : '0'); if (pinned) { clearTimeout(foldTimer); store.set('apd-chat-panel', 'open'); shown = 'all'; panelOpen = true; } else armFold(); paintPanel(); };
  // Escape folds the panel (a pinned one stays) and gives the focus back to the icon that opened it
  drawer.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.shiftKey || pinned) return; if (document.querySelector('#modal:not([hidden])') || document.querySelector('.hint-pop')) return; e.preventDefault(); const back = railBtns.get(shown) || panelBtn; setPanel(false, { keep: false }); try { back.focus({ preventScroll: true }); } catch {} });
  // an "i" inside the panel opens its pop-over inside the panel's box, clear of the rail of icons beside it
  drawer.addEventListener('click', (e) => {
    const b = e.target.closest?.('button.hint'); if (!b) return;
    setTimeout(() => {
      const pop = document.getElementById(b.getAttribute('aria-controls') || ''); const box = drawer.firstElementChild; if (!pop || !box) return;
      const r = b.getBoundingClientRect(); const bx = box.getBoundingClientRect(); const w = parseFloat(pop.style.width) || pop.offsetWidth;   // its set width (it may still be growing in)
      const left = Math.round(Math.max(bx.left + 8, Math.min(parseFloat(pop.style.left) || r.left, bx.right - w - 8)));
      pop.style.left = left + 'px';
      const ptr = pop.querySelector('.ptr'); if (ptr) ptr.style.left = Math.round(Math.max(10, Math.min(w - 24, r.left + r.width / 2 - left - 7))) + 'px';
    }, 0);
  }, true);
  drawer.addEventListener('pointerenter', () => clearTimeout(foldTimer));
  drawer.addEventListener('pointerleave', () => { if (!drawer.contains(document.activeElement)) armFold(); });
  drawer.addEventListener('focusin', () => clearTimeout(foldTimer));
  drawer.addEventListener('focusout', (e) => { if (!drawer.contains(e.relatedTarget) && !drawer.matches(':hover')) armFold(); });

  let chats = []; let chat = null; let messages = []; let alive = true;
  const msgEls = new Map();       // message id -> element
  const streaming = new Map();    // message id -> text so far
  const ratingCache = new Map();  // message id -> the owner's rating, so a repaint keeps it
  let curId = route?.parts?.[0] || null;
  if (!curId) { try { curId = localStorage.getItem('apd-chat') || 'everyone'; } catch { curId = 'everyone'; } }
  // the seconds on a waiting reply tick once a second
  const waitTick = setInterval(() => { for (const w of chatEl.querySelectorAll('.wait[data-wait]')) { try { w.textContent = waitLine(JSON.parse(w.dataset.wait)); } catch {} } }, 1000);
  ui.onLeave(() => { alive = false; clearInterval(waitTick); clearTimeout(foldTimer); clearTimeout(tipTimer); });

  const openFile = (p) => { if (typeof ui.openFile === 'function') ui.openFile(p); else location.hash = '#/files?path=' + encodeURIComponent(p || ''); };
  // an agent is shown by its role, with the owner's own name for it when he gave one ("Kent · Researcher"); a display line
  // the desk already gives with the agent wins
  // the one rule is the Agents module's (ui.agentLine and /modules/agents/ui-roles.js); Chat's own copy is used only when that
  // module's file cannot be loaded
  let roles = null; try { roles = await import('/modules/agents/ui-roles.js'); } catch {}
  const agentName = (id) => { const a = ui.agent(id) || { id }; return roles?.agentLine ? roles.agentLine(a) : typeof ui.agentLine === 'function' ? ui.agentLine(a) : nameParts(a).line; };
  const ownNameOf = (id) => { const a = ui.agent(id); return !a ? '' : roles?.ownName ? roles.ownName(a) : nameParts(a).name; };
  const roleNameOf = (id) => { const a = ui.agent(id) || { id }; return (roles?.roleOf ? roles.roleOf(a) : nameParts(a).role) || 'agent'; };
  /** The three starters of a hired role, from the role itself. */
  const roleStarters = (id) => roles?.hireRole?.(ui.agent(id)?.meta?.roleId || id)?.starters || null;
  // each agent's avatar from the Agents page's own helper; letters in a circle only if that page cannot be loaded
  let drawAvatar = null; try { drawAvatar = (await import('/modules/agents/ui.js')).avatarEl || null; } catch {}
  // "Every…" under a finished reply opens the Schedules card (Flows' own page file); while that file cannot load, or Schedules
  // is off, the action is not drawn. The card saves only on the owner's own press.
  let openRegular = null;
  if (ui.moduleOn('flows')) try { openRegular = (await import('/modules/flows/ui-regular.js')).openRegular; } catch { openRegular = null; }
  /** What the card is handed: the owner's own turn before this reply (the rule Next up uses, never past a forwarded or desk-made
   *  turn: that text is not his), the agent that answered, a short title. */
  const regularOf = (m) => { const i = messages.findIndex(x => x.id === m.id); const prior = i < 0 ? [] : messages.slice(0, i); const ask = i < 0 ? null : lastAsk(prior.slice(prior.findLastIndex(x => x.role === 'user' && x.meta?.who) + 1)); return ask ? { text: ask, agentId: m.agentId || undefined, title: cutAtWord(ask, 48), chatId: chat?.id ?? null } : null; };
  // a built-in role (or a hired one of the same role) is its rounded square with the role icon; an agent the owner gave a
  // picture to, or one of his own with no such role, keeps the Agents page's own avatar
  const roleAv = (id) => { const a = ui.agent(id); if (a?.avatar && typeof a.avatar === 'object' && a.avatar.look) return null; return ROLE_AV[a?.id || id] || ROLE_AV[a?.meta?.roleId] || null; };
  const avatarOf = (id, size = 's', label = null) => { const r = roleAv(id); if (r) return ui.agentAv(r, { size: 'sm', label }); const el = drawAvatar ? drawAvatar(ui.agent(id) || { id, name: agentName(id) }, size) : h('span', { class: 'av' }, initials(agentName(id))); if (label) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', label); el.removeAttribute('aria-hidden'); el.title = label; } return el; };
  const chatTitle = (c) => c.title || (c.members.length === 1 ? agentName(c.members[0]) : 'Chat');

  // ---------- rail
  // a chat's one status: waiting for the owner (an approval of this chat waits), else when it last spoke (a short time)
  const shortWhen = (iso) => { const t = fmt.when(iso); return t.includes(',') ? t.split(',')[0] : t; };
  const rowStatus = (c) => {
    if (c?.id && ui.state.pendingApprovals.some(a => a.chatId === c.id)) return ui.chip('Waiting', { kind: 'slow', dot: true });
    return c?.last && c.updated ? h('span', { class: 'st' }, shortWhen(c.updated)) : null;
  };
  const paintRail = () => {
    // a row is the avatar, the name and one status; what the chat holds or last said is its hover text
    const row = (c, name, sub, cls = '') => h('button', { class: 'who-t' + (cls ? ' ' + cls : ''), type: 'button', title: sub ? `${name} · ${sub}` : name, 'aria-label': name, 'aria-current': c && chat && c.id === chat.id ? 'true' : null, 'data-c': c?.id, 'data-agent-id': c.members?.length === 1 ? c.members[0] : null, onclick: () => open(c.id) },
      c.members?.length === 1 ? avatarOf(c.members[0]) : ui.agentAv('grp', { size: 'sm' }),
      h('span', { class: 'nm' }, name), rowStatus(c));
    // the starting rooms, then every group the owner made; a chat with one agent he made is under Recent
    const groups = [...chats.filter(c => PRESETS.some(p => p[0] === c.id)), ...chats.filter(c => !c.seeded && c.members.length > 1)];
    const agents = ui.state.agents.map(a => chats.find(c => c.id === 'dm-' + a.id) || { id: 'dm-' + a.id, members: [a.id], kind: 'direct', last: '' });
    const recent = chats.filter(c => !c.seeded && c.members.length <= 1).slice(0, 8);
    const head = h('div', { class: 'rhead' }, h('h3', null, 'Chats'), ui.iconBtn('search', 'Search past chats', { kind: 'sm quiet rfind-btn', onClick: findDialog }), ui.iconBtn('add', 'New chat', { kind: 'sm', onClick: newChat, 'data-new-chat': '' }));
    // while he searches, the hits stand where the list was; an empty field brings the list back
    if (findIn.value.trim()) return rail.replaceChildren(head, findIn, findOut);
    rail.replaceChildren(...[
      head, findIn,
      h('h6', null, 'Groups'), ...groups.map(c => row(c, chatTitle(c), previewText(c.last) || ui.plural(c.members.length, 'agent'))),
      h('h6', null, 'Agents'), ...agents.map(c => row(c, agentName(c.members[0]), railLine(c.last, ui.agent(c.members[0])?.role || ''))),
      recent.length ? h('h6', { class: 'rc' }, 'Recent') : null, ...recent.map(c => row(c, chatTitle(c), previewText(c.last) || null, 'rc')),
      h('span', { class: 'grow' }),
      h('button', { class: 'who-t rset', type: 'button', title: 'Settings', 'aria-label': 'Settings', onclick: () => ui.go('settings') }, h('span', { class: 'ti' }, ui.icon('settings')), h('span', { class: 'nm' }, 'Settings'))].filter(Boolean));
  };
  // ---------- search over past chats (the Chat module's own route: this person's chats in this space, never Incognito's)
  const findBox = (pop = false) => {
    const inp = h('input', { type: 'search', class: 'rfind', placeholder: 'Search chats', 'aria-label': 'Search past chats', autocomplete: 'off', maxlength: 200 });
    const out = h('div', { class: 'rhits', role: 'list', 'aria-label': 'Found in past chats' });
    let timer = null; let seq = 0;
    const run = async (after) => {
      const q = inp.value.trim(); const mine = ++seq;
      if (!q) { out.replaceChildren(); after?.(); return; }
      let hits = [];
      try { hits = (await api(API + 'chats/search?q=' + encodeURIComponent(q))).hits || []; } catch (e) { hits = null; }
      if (!alive || mine !== seq) return;
      out.replaceChildren(...(hits === null ? [h('p', { class: 'sub rnone' }, 'The search did not run. Try again.')] : hits.length ? hits.map(x => pop
        ? h('button', { class: 'btn ghost hit', type: 'button', role: 'listitem', 'data-hit': x.chatId, style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px', width: '100%', height: 'auto', textAlign: 'left', whiteSpace: 'normal' }, onclick: () => { findPick(); open(x.chatId); } }, h('span', null, `${x.title || 'Chat'} · ${shortWhen(x.at)}`), h('small', { class: 'sub' }, x.snippet || ''))
        : h('button', { class: 'who-t hit', type: 'button', role: 'listitem', 'data-hit': x.chatId, title: x.snippet, onclick: () => open(x.chatId) },
          h('span', { class: 'nm' }, h('span', { class: 'ht' }, x.title || 'Chat'), h('small', null, x.snippet || '')), h('span', { class: 'st' }, shortWhen(x.at)))) : [h('p', { class: 'sub rnone' }, 'No chat has these words.')]));
      after?.();
    };
    inp.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => run(inp.after), 250); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape' && inp.value) { e.preventDefault(); e.stopPropagation(); inp.value = ''; run(inp.after); } });
    return { inp, out };
  };
  const { inp: findIn, out: findOut } = findBox();
  findIn.after = () => { const had = document.activeElement === findIn; paintRail(); if (had) findIn.focus(); };
  let findModal = null;
  const findPick = () => { const m = findModal; findModal = null; m?.close(); };
  // a narrow window: the list is pictures only, so the search opens as a small dialog
  function findDialog() {
    if (!narrow()) { findIn.focus(); return; }
    const { inp, out } = findBox(true);
    findModal = ui.modal({ title: 'Search past chats', body: h('div', { class: 'stack rfind-pop' }, inp, out), actions: [{ label: 'Close' }], onClose: () => { findModal = null; } });
    setTimeout(() => inp.focus(), 50);
  }
  let deskStarted = null;   // has one exchange finished on this desk (any chat)? Before it, the row above the box shows the two starters
  async function loadChats() {
    try { const r = await api(API + 'chats'); chats = r.chats; const was = deskStarted; deskStarted = r.started !== false; if (alive && was !== deskStarted) { paintChips(); if (was !== null) paintUnder(); } } catch (e) { toast(e.message, 'err'); }
    if (alive) paintRail();
  }
  async function newChat() {
    try { const c = await api(API + 'chats', { body: { title: 'New chat', members: ['coordinator'] } }); await loadChats(); open(c.id); input.focus(); } catch (e) { toast(e.message, 'err'); }
  }

  // ---------- header switcher: the group or agent inside this chat
  const paintHeader = () => {
    if (!chat) return;
    const opts = [];
    const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
    let sel = null;
    // a group the owner made keeps its own name even when its members are a starting room's ("New chat · Sales room" came from that)
    const made = !chat.seeded;
    for (const [id, name] of PRESETS) { if (!chats.some(c => c.id === id) && chat.id !== id) continue;   // a starting room left out (no such chat) is not offered
      opts.push(['g:' + id, name]); if (!sel && !made && (id === 'everyone' ? chat.everyone : sameSet(chat.members, PRESET_MEMBERS[id]))) sel = 'g:' + id; }
    for (const a of ui.state.agents) { opts.push(['a:' + a.id, agentName(a.id)]); if (!sel && chat.members.length === 1 && chat.members[0] === a.id) sel = 'a:' + a.id; }
    if (!sel) { sel = 'cur'; opts.unshift(['cur', chatTitle(chat)]); }
    // a chat's own title is shown beside the group it holds, never twice ("Everyone · Everyone" came from an Everyone chat that
    // had lost its Everyone mark; the store now keeps it, and a title equal to the name is shown once)
    const label = (v, n) => v === sel && chat.title && chat.title !== n && !PRESETS.some(p => 'g:' + p[0] === v && p[1] === chat.title) && chat.members.length > 1 ? `${chat.title} · ${n}` : n;
    grp.replaceChildren(...opts.map(([v, n]) => h('option', { value: v, selected: v === sel }, label(v, n))));
    // Everyone is never edited: no switcher there, only its name
    const locked = chat.id === 'everyone'; grp.hidden = locked; hdTitle.hidden = !locked; hdTitle.textContent = chatTitle(chat); hdTitle.title = EVERYONE_LINE;
    // the count only where it adds something: a one-agent chat's title already says who is in it
    grpN.textContent = chat.members.length === 1 ? '1 agent' : `${chat.members.length} agents`; grpN.hidden = chat.members.length === 1;
    hdAv.replaceChildren(chat.members.length === 1 ? avatarOf(chat.members[0]) : ui.agentAv('grp', { size: 'sm' }));
  };
  grp.onchange = async () => {
    const v = grp.value; if (!chat || v === 'cur') return;
    const body = v === 'g:everyone' ? { everyone: true } : v.startsWith('g:') ? { members: PRESET_MEMBERS[v.slice(2)] } : { members: [v.slice(2)] };
    try { chat = await api(API + `chats/${chat.id}/members`, { method: 'PUT', body }); paintHeader(); paintChips(); paintUnder(); paintDrawer(); loadChats(); } catch (e) { toast(e.message, 'err'); }
  };

  // ---------- conversation
  const nearBottom = () => chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 120;
  const toBottom = () => { chatEl.scrollTop = chatEl.scrollHeight; };
  // the conversation keeps its last line in sight when the panel opens or folds beside it (the column changes width)
  let atEnd = true;
  chatEl.addEventListener('scroll', () => { atEnd = nearBottom(); }, { passive: true });
  try { const ro = new ResizeObserver(() => { if (atEnd) toBottom(); }); ro.observe(chatEl); ui.onLeave(() => ro.disconnect()); } catch {}
  // the empty chat: one icon and one line; in a group, who answers is behind its "i"
  const emptyChat = () => {
    const one = chat?.members.length === 1;
    const e = empty(one ? `Ask ${agentName(chat.members[0])} anything.` : 'Ask anything.', 'chat');
    if (!one) e.querySelector('p')?.append(' ', ui.hint('The Manager answers and hands work to the right agent.', { title: 'Who answers' }));
    return e;
  };
  const paintMessages = () => {
    msgEls.clear(); offerEl = null;
    const els = messages.map(m => { const e = msgEl(m); msgEls.set(m.id, e); return e; });
    chatEl.replaceChildren(...(els.length ? els : [emptyChat()]), approvalsEl());
    if (queued) paintQueue();
    paintChips(); refreshNext();
    toBottom();
  };
  const upsert = (m) => {
    const i = messages.findIndex(x => x.id === m.id);
    if (i >= 0) messages[i] = m; else messages.push(m);
    if (m.status !== 'streaming') streaming.delete(m.id);
    if (i < 0 && m.role === 'user') paintChips();
    const stick = nearBottom();
    const e = msgEl(m); const old = msgEls.get(m.id);
    // a repaint of a bubble already on screen does not pop in again, so a streaming reply stays visible
    if (old) { e.style.animation = 'none'; old.replaceWith(e); } else { chatEl.querySelector(':scope > .empty')?.remove(); chatEl.insertBefore(e, queueEl || chatEl.querySelector(':scope > .approvals')); }
    msgEls.set(m.id, e);
    if (m.status !== 'streaming' || i < 0) refreshNext();
    if (stick || i < 0) toBottom();
  };
  const RATE_REASONS = [['wrong facts', 'Wrong facts'], ['weak sources', 'Weak sources'], ['missed the point', 'Missed the point'], ['too long', 'Too long'], ['too short', 'Too short'], ['outdated', 'Outdated'], ['other', 'Other']];
  /** Rating under an answer: two dim thumbs beside the time ("Good answer", "Poor answer"), the chosen one marked, a tick that
   *  says "Saved". After a thumb the research pair (strong, weak) shows as its own small pair; after "poor" the reasons and
   *  "Add a note" too. Stored by Chat, owner-only: thumb, research, reasons, comment. */
  function answerRating(m) {
    const wrap = h('span', { class: 'rate' });
    let r = ratingCache.get(m.id) || { thumb: null, research: null, reasons: [], comment: '' };
    const mark = typeof ui.savedMark === 'function' ? ui.savedMark() : null;
    const thumb = (name, on, down, onClick) => h('button', { class: 'th' + (down ? ' dn' : ''), type: 'button', title: name, 'aria-label': name, 'aria-pressed': String(!!on), html: THUMB, onclick: onClick });
    const save = async (patch) => {
      r = { ...r, ...patch }; paint();
      const run = async () => { const res = await api('m/chat/ratings', { body: { messageId: m.id, thumb: r.thumb, research: r.research, reasons: r.reasons, comment: r.comment } }); r = { thumb: null, research: null, reasons: [], comment: '', ...(res.rating || {}) }; ratingCache.set(m.id, r); return true; };
      try { if (mark) await mark.run(run); else await run(); } catch (e) { toast(e.message, 'err'); }
      paint();
    };
    function paint() {
      const kids = [thumb('Good answer', r.thumb === 'up', false, () => save({ thumb: r.thumb === 'up' ? null : 'up' })), thumb('Poor answer', r.thumb === 'down', true, () => save({ thumb: r.thumb === 'down' ? null : 'down' }))];
      if (mark) kids.push(mark);
      if ((r.thumb || r.research) && usedResearch(m)) kids.push(h('span', { class: 'sep', 'aria-hidden': 'true' }, '|'), h('span', { class: 'lab' }, 'Research'),
        thumb('Strong research', r.research === 'good', false, () => save({ research: r.research === 'good' ? null : 'good' })), thumb('Weak research', r.research === 'bad', true, () => save({ research: r.research === 'bad' ? null : 'bad' })));
      const open = r.thumb === 'down' || r.research === 'bad' || (r.reasons && r.reasons.length) || r.comment;
      if (open) kids.push(h('span', { class: 'why' },
        ...RATE_REASONS.map(([val, lbl]) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String((r.reasons || []).includes(val)), onclick: () => { const set = new Set(r.reasons || []); set.has(val) ? set.delete(val) : set.add(val); save({ reasons: [...set] }); } }, lbl)),
        h('button', { class: 'note', type: 'button', onclick: async () => { const t = await ui.ask('What was off? (optional)', { value: r.comment || '', multiline: true }); if (t != null) save({ comment: t }); } }, r.comment ? 'Edit note' : 'Add a note')));
      wrap.replaceChildren(...kids);
    }
    paint();
    if (!ratingCache.has(m.id)) { ratingCache.set(m.id, r); api(`m/chat/ratings/${m.id}`).then((res) => { if (res.rating) { r = { thumb: null, research: null, reasons: [], comment: '', ...res.rating }; ratingCache.set(m.id, r); paint(); } }).catch(() => {}); }
    return wrap;
  }
  function msgEl(m) {
    if (m.role === 'system') return h('div', { class: 'msg sys' + (m.meta?.groupLine ? ' quiet' : ''), 'data-role': m.meta?.groupLine ? 'writing' : 'system' }, m.text);
    // an agent that passed, or did not answer in time, in a group: one quiet line
    if (m.meta?.passed || m.meta?.late) return h('div', { class: 'msg sys quiet', 'data-role': m.meta.passed ? 'pass' : 'late', 'data-agent-id': m.agentId || '', dataset: { id: m.id } }, m.text);
    if (m.role === 'user') {
      return h('div', { class: 'msg me' + (m.cards?.length ? ' wide' : ''), 'data-role': 'user', dataset: { id: m.id } }, m.text ? mdc(m.text) : null, ...(m.cards || []).map(c => cardEl(c, m)));
    }
    const live = m.status === 'streaming';
    // a stopped reply says so once, in its chip: the desk's closing "Stopped." is left off the text shown here
    const text = live ? liveText(cleanReply(streaming.get(m.id) ?? m.text), m.meta?.steps) : m.status === 'stopped' ? String(m.text || '').replace(/\s*Stopped\.\s*$/, '') : m.text;
    const wide = (m.cards || []).some(c => ['table', 'report', 'draft', 'progress', 'sources', 'answer-length'].includes(c.kind) || String(c.kind).includes('.'));
    // who wrote it (and who chose the searches, when another model did), from the record of the turn
    const searched = m.meta?.searcher && m.meta.searcher !== m.label ? m.meta.searcher : null;
    const whoText = agentName(m.agentId) + (m.label ? ' · ' + m.label : '') + (searched ? ' · searched with ' + searched : '') + (m.meta?.note ? ' · ' + m.meta.note : '');
    const who = h('span', { class: 'who', title: whoText }, avatarOf(m.agentId), h('span', { class: 'nm2' }, agentName(m.agentId), m.label ? [' · ', h('span', { class: 'mdl' }, searched ? 'written by ' + m.label : m.label)] : null, searched ? [' · ', h('span', { class: 'mdl' }, 'searched with ' + searched)] : null, m.meta?.note ? ' · ' + m.meta.note : null));
    const steps = (m.meta?.steps || []).filter(s => s.tool);
    const rec0 = live ? null : recordLine(m, agentName);
    const rec = m.status === 'stopped' && rec0 === `${agentName(m.agentId)} was stopped` ? null : rec0;   // the chip already says it
    const stepsEl = live ? (steps.length ? h('div', { class: 'steps' }, stepChips(steps, agentName, m.status).map(t => h('span', null, t))) : null) : rec ? h('div', { class: 'rec', 'data-record': '' }, rec) : null;
    const waitEl = live && m.meta?.wait ? h('span', { class: 'wait', 'data-wait': JSON.stringify(m.meta.wait) }, waitLine(m.meta.wait)) : null;
    // one quiet line: no plan, answered directly. The long "written without any of the desk's tools" note is a short chip with
    // the desk's whole sentence behind its "i"
    const noTools = /without any of the desk's tools/.test(m.meta?.planNote || '');
    const note = m.meta?.planNote ? h('div', { class: 'rec' + (noTools ? ' pnote' : ''), 'data-plan-note': '' }, noTools ? [ui.chip('Answered without tools', { kind: 'idle', icon: 'wrench' }), ui.hint(m.meta.planNote, { title: 'Answered without tools' })] : m.meta.planNote) : null;
    const notice = !live && m.meta?.notice ? h('div', { class: 'rec', 'data-model-notice': '' }, m.meta.notice) : null;   // one plain line: the door handed the ask to another model
    const missed = !live && m.meta?.missedNote ? h('div', { class: 'rec', 'data-missed-note': '' }, m.meta.missedNote) : null;   // the desk's own line: what was asked for and not made, and why
    const body = text ? mdc(text) : live ? h('div', { class: 'waiting' }, h('span', { class: 'typing' }, h('span'), h('span'), h('span')), waitEl) : null;
    const tagText = footTag(m);
    const foot = tagText ? pill(tagText, tagText === 'Offline' ? 'wait' : 'stop') : null;
    const speak = !live && text && window.apdVoice?.speak ? ui.iconBtn('speaker', 'Read aloud', { kind: 'sm quiet', onClick: () => window.apdVoice.speak(text) }) : null;
    const rate = !live && m.status === 'done' && !m.meta?.posted ? answerRating(m) : null;   // a welcome note or a module's own line is not rated
    // how long the whole turn took, from the chat server's record (meta.ms); when the first words came is its hover text
    const tookText = !live && m.status === 'done' ? takenLine(m.meta?.ms) : null;
    const took = tookText ? h('span', { class: 'took', 'data-took': '', title: firstWordLine(m.meta?.firstMs) || tookText, 'aria-label': tookText }, ui.icon('clock'), tookText.replace(/^Done in /, '')) : null;   // on screen: the clock and the number
    const keep = !live && m.status === 'done' && !m.meta?.posted && !m.meta?.command && text && !skillDraftOff && !ui.state.me?.incognito && ui.moduleOn('agents') ? ui.iconBtn('cap', 'Keep as a skill', { kind: 'sm quiet keep-skill', 'data-keep-skill': '', onClick: (ev) => keepAsSkill(m, ev.currentTarget) }) : null;
    const regular = !live && m.status === 'done' && !m.meta?.posted && !m.meta?.command && !m.meta?.note && !m.meta?.jobOf && !m.meta?.unfinished && !m.meta?.blocked && !m.meta?.groupOf && !ui.state.me?.incognito && typeof openRegular === 'function' && ui.moduleOn('flows') ? regularOf(m) : null;
    const every = regular ? btn([ui.icon('calendar'), 'Every…'], { kind: 'quiet sm', title: 'Run this on a schedule', 'data-regular': '', onClick: () => openRegular(ui, regular) }) : null;
    return h('div', { class: 'msg it' + (wide ? ' wide' : '') + (hasTable(text) ? ' tbl' : ''), 'data-role': 'assistant', 'data-agent-id': m.agentId || '', 'data-status': m.status, dataset: { id: m.id } }, who, note, body, notice, missed, stepsEl, ...(m.cards || []).map(c => cardEl(c, m)), fixRow(m), foot || speak || rate || took || every ? h('div', { class: 'foot' }, foot, h('span', { class: 'sub time', style: { fontSize: '11px' } }, fmt.time(m.at)), took, rate, keep, every, speak) : null);
  }

  // ---------- Next up: up to three one-press asks under the newest finished reply (ui-next.js); a press fills the box
  function nextRow(m) {
    const waiting = !!chat && ui.state.pendingApprovals.some(a => a.chatId === chat.id);
    const asks = nextAsks(m, { running: !!chat?.running, waiting, newest: true });
    if (!asks.length) return null;
    return h('div', { class: 'next', 'data-next': '', role: 'group', 'aria-label': 'Next up' }, asks.map(a => h('button', { class: 'chip nx', type: 'button', onclick: () => prefill(a) }, ui.icon('forward'), h('span', null, a))));
  }
  /** The Next up row stands under the newest reply only, and only while nothing runs or waits for him. */
  function refreshNext() {
    for (const e of chatEl.querySelectorAll('.msg [data-next]')) e.remove();
    const last = [...messages].reverse().find(x => x.role === 'assistant' && !x.meta?.passed && !x.meta?.late);
    if (!last || messages.at(-1)?.role === 'user') return;
    const row = nextRow(last); const el = msgEls.get(last.id);
    if (row && el) el.append(row);
  }
  // ---------- fix-it under a reply that did not finish: Try again, Use another model, Open log, Copy details
  const failures = new Map();   // reply id -> the failure route's answer (one read per reply)
  const failureOf = (m) => { if (!failures.has(m.id)) failures.set(m.id, api(API + `chats/${chat.id}/messages/${m.id}/failure`).catch(() => null)); return failures.get(m.id); };
  function fixRow(m) {
    if (m.status !== 'error' || m.meta?.command || !chat) return null;
    // the desk's own Try again card already stands under most failed replies: it is not drawn twice
    const hasRetry = (m.cards || []).some(c => c?.kind === 'actions' && (c.actions || []).some(a => a?.retry));
    const fx = (icon, label, onClick, more = {}) => h('button', { class: 'fx', type: 'button', onclick: onClick, ...more }, ui.icon(icon), h('span', null, label));
    const other = fx('models', 'Use another model', () => { location.hash = '#/models?tab=' + encodeURIComponent('Per agent'); }, { title: 'Pick the model for this chat in Models' });
    failureOf(m).then((f) => { if (f?.otherFree?.label) other.title = `Pick the model for this chat in Models. ${f.otherFree.label} is free and in this agent's list.`; });
    return h('div', { class: 'fix', 'data-fix': '', role: 'group', 'aria-label': 'Fix it' },
      hasRetry ? null : fx('retry', 'Try again', (ev) => { ev.currentTarget.disabled = true; runAction({ retry: true }, null, m.id); }),
      other,
      fx('bars', 'Open log', () => { location.hash = '#/models?tab=Usage'; }, { title: 'Model calls today, with the failed ones' }),
      fx('copy', 'Copy details', async () => {
        const f = await failureOf(m);
        if (!f?.details) return toast('The details could not be read.', 'err');
        try { await navigator.clipboard.writeText(f.details); toast('Copied. Keys and folder paths are left out.', 'ok'); }
        catch { ui.modal({ title: 'Details', body: h('textarea', { readonly: true, rows: 10, style: { width: '100%' } }, f.details), actions: [{ label: 'Close' }] }); }
      }, { title: 'Without keys, tokens or folder paths' }));
  }
  // ---------- Keep as a skill: a draft from this reply (the Agents module writes it; nothing is saved there), shown in an
  // editable card; it is saved only when he presses Save, through his own skills. Hidden when the draft route is missing.
  let skillDraftOff = false;
  async function keepAsSkill(m, b) {
    if (skillDraftOff || !chat) return;
    if (b) b.disabled = true;
    const draft = () => api('m/agents/skills/draft', { body: { chatId: chat.id, messageId: m.id } });
    let d = null;
    try { d = await draft(); }
    catch (e) {
      if (e.status === 404 && !e.data?.code && /Request failed|not found|no such route/i.test(e.message)) { skillDraftOff = true; repaintSoon(); return; }
      if (e.status === 409 && e.data?.code === 'needs_yes') {
        // the ask and the reply go to an online model only after he saw what is sent and to which service, and said yes
        const ok = await new Promise((resolve) => ui.modal({ title: 'Send to write the skill?', body: h('div', { class: 'stack', style: { gap: '8px' } },
          // the server's line names each service and its hosts; the short line only when it is missing
          e.data.sent ? h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap', maxHeight: '200px', overflow: 'auto' } }, String(e.data.sent))
            : h('p', { class: 'sub', style: { margin: 0 } }, 'Goes to ' + ((e.data.to || []).join(', ') || 'an online model') + '.')),
          actions: [{ label: 'Cancel', onClick: () => resolve(false) }, { label: 'Send', kind: '', onClick: () => resolve(true) }], onClose: () => resolve(false) }));
        if (!ok) { if (b) b.disabled = false; return; }
        try {
          const hosts = Object.fromEntries((e.data.hosts || []).map(x => [x.provider, x.hosts || []]));
          await api('m/agents/skill-draft-yes', { body: { providers: e.data.providers || [], hosts } });
          d = await draft();
        } catch (e2) { toast(e2.message, 'err'); if (b) b.disabled = false; return; }
      } else { toast(e.message, 'err'); if (b) b.disabled = false; return; }
    }
    if (b) b.disabled = false;
    if (!d || !d.text) return toast('No skill came back. Try again.', 'err');
    const tIn = h('input', { type: 'text', value: d.title || '', maxlength: 80, 'aria-label': 'Name' });
    const dIn = h('input', { type: 'text', value: d.description || '', maxlength: 160, 'aria-label': 'When to use it' });
    const xIn = h('textarea', { rows: 8, maxlength: 4000, 'aria-label': 'Steps' }, d.text);
    ui.modal({ title: 'Keep as a skill', body: h('div', { class: 'stack skill-card', style: { gap: '8px' } },
      h('label', { class: 'f' }, 'Name', tIn), h('label', { class: 'f' }, 'When to use it', dIn), h('label', { class: 'f' }, 'Steps', xIn),
      (d.notes || []).length ? h('div', { class: 'sub' }, d.notes.join(' ')) : null),
      actions: [{ label: 'Cancel' }, { label: 'Save skill', kind: '', onClick: async () => {
        try { await api('m/agents/skills', { body: { title: tIn.value.trim(), description: dIn.value.trim(), body: xIn.value.trim() } }); toast('Saved in your skills.', 'ok'); return true; }
        catch (e) { toast(e.message, 'err'); return false; } } }] });
  }

  // ---------- cards
  const runAction = async (a, extra = null, replyId = null) => {
    if (a.go) { if (String(a.go).startsWith('#')) location.hash = a.go; else ui.go(...String(a.go).split('/')); return; }
    if (a.stopAsk) { try { await api(API + `chats/${chat.id}/stop`, { method: 'POST' }); toast('Fine. Ask again when you want it.'); } catch (e) { toast(e.message, 'err'); } return; }
    if (a.nameAgent) { await nameAgent(a.nameAgent); return; }
    if (a.retry || a.direct) { try { await api(API + `chats/${chat.id}/retry`, { method: 'POST', body: { ...(a.direct ? { direct: true } : {}), ...(replyId != null ? { replyId } : {}) } }); setRunning(true); } catch (e) { toast(e.message, 'err'); } return; }
    if (!a.tool) return;
    // row actions: '$row' in the args stands for that row's id (rowIds beside rows); without it the row itself rides along
    let args = a.args && typeof a.args === 'object' ? a.args : {};
    if (extra) args = hasRow(args) ? fillRow(args, extra.rowId ?? extra.rowIndex) : { ...args, ...(extra.rowId != null ? { rowId: extra.rowId } : { row: extra.row }) };
    try { await api(API + `chats/${chat.id}/action`, { body: { tool: a.tool, args, label: a.label } }); } catch (e) { toast(e.message, 'err'); }
  };
  /** "Give me a name" under a new agent's hello note: the owner types a name; it is saved on the agent, and the desk says so. */
  async function nameAgent(id) {
    const role = roleNameOf(id);
    const t = await ui.ask(`A name for your ${role}`, { value: '' });
    const name = String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) { repaintSoon(); return; }
    try { const a = await api(`agents/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } }); const i = ui.state.agents.findIndex(x => x.id === id); if (i >= 0 && a?.id) ui.state.agents[i] = a; toast(`Your ${role} is now called ${name}.`, 'ok'); paintRail(); paintHeader(); paintDrawer(); }
    catch (e) { toast(e.message, 'err'); }
    repaintSoon();
  }
  // a "Give me a name" button shows only while that agent has no own name
  const actionBtns = (actions, extra, replyId = null) => (actions || []).filter(a => a && a.label && (a.tool || a.go || a.retry || a.stopAsk || a.direct || (a.nameAgent && !ownNameOf(a.nameAgent)))).map(a => btn(a.label, { kind: 'ghost sm', onClick: (ev) => { ev.currentTarget.disabled = true; runAction(a, extra, replyId); } }));
  function cardEl(c, m) {
    const el = cardInner(c, m);
    if (el instanceof Element) el.setAttribute('data-card', String(c.kind || 'text'));
    return el;
  }
  function cardInner(c, m) {
    try {
      const own = moduleCard(c);
      if (own) return own;
      switch (c.kind) {
        case 'text': return h('div', { class: 'card' }, mdc(c.text || ''));
        case 'table': {
          const cols = c.columns || []; const rows = c.rows || [];
          const asObj = (r) => Object.fromEntries(cols.map((k, i) => [k, Array.isArray(r) ? r[i] : r?.[k]]));
          const cell = (v) => { const s = v == null ? '' : typeof v === 'object' ? (v.url && (v.label || v.title) ? `[${v.label || v.title}](${v.url})` : v.label || v.text || v.title || v.url || '') : String(v); return chat?.settings?.plain === true ? s : mdInline(ui, s); };
          return h('div', { class: 'card', style: { padding: '8px 10px' } },
            c.title ? h('div', { class: 'row', style: { marginBottom: '4px' } }, h('b', null, c.title), h('span', { class: 'sub' }, `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`)) : null,
            h('div', { class: 'scroll', style: { maxHeight: '420px', overflow: 'auto' } }, h('table', null,
              h('thead', null, h('tr', null, cols.map(k => h('th', null, k)), c.rowActions?.length ? h('th') : null)),
              h('tbody', null, rows.map((r, i) => h('tr', null, (Array.isArray(r) ? r : cols.map(k => r?.[k])).map(v => h('td', null, cell(v))), c.rowActions?.length ? h('td', { style: { whiteSpace: 'nowrap' } }, actionBtns(c.rowActions, { row: asObj(r), rowIndex: i, rowId: Array.isArray(c.rowIds) ? c.rowIds[i] : undefined })) : null))))),
            c.actions?.length ? h('div', { class: 'act' }, actionBtns(c.actions)) : null);
        }
        case 'progress': {
          const [word, cls] = STATUS[c.status || 'running'] || STATUS.running;
          const running = c.status === 'running' || c.status === 'waiting' || !c.status;
          return h('div', { class: 'card', style: { padding: '4px 12px' } }, h('div', { class: 'line' },
            h('div', null, h('b', null, c.title || 'Working'), h('span', { class: 'd' }, [agentName(c.agentId || m.agentId), c.detail].filter(Boolean).join(' · '))),
            ui.meter(c.status === 'done' ? 1 : Number(c.progress) || 0, { live: running, style: { maxWidth: '180px' } }),
            pill(word, cls),
            ...actionBtns(c.actions),
            running && c.jobId ? btn('Stop', { kind: 'ghost sm', onClick: async () => { try { await api(`jobs/${c.jobId}/stop`, { method: 'POST' }); } catch (e) { toast(e.message, 'err'); } } }) : null));
        }
        case 'business.site': {
          // the three lines read from the owner's website: he edits them, and only what he saves becomes his answer
          const boxes = (c.items || []).map(it => ({ it, box: h('input', { type: 'text', value: it.line || '', maxlength: 120, placeholder: 'Not found on the pages. Type it, or leave it empty.', 'aria-label': it.label }) }));
          return h('div', { class: 'card stack', style: { gap: '8px' } }, h('b', null, 'From ' + (c.site || 'your site')),
            ...boxes.map(({ it, box }) => h('label', { class: 'f' }, it.label[0].toUpperCase() + it.label.slice(1), box, it.quote ? h('span', { class: 'sub' }, 'The page says: "' + it.quote + '"') : null)),
            h('div', { class: 'act' }, btn('Save these', { kind: 'sm', onClick: (ev) => { const v = Object.fromEntries(boxes.map(({ it, box }) => [it.key, box.value])); const t = siteAboutText(v); if (!t) return toast('Type at least one line, or press Not now.', 'err'); ev.currentTarget.disabled = true; send(t); } }), ...actionBtns(c.actions)));
        }
        case 'file': return h('div', { class: 'card', style: { padding: '4px 12px' } }, h('div', { class: 'line' },
          h('div', null, h('b', null, c.name || baseName(c.path)), h('span', { class: 'd' }, [c.note, c.size != null ? fmt.bytes(c.size) : null].filter(Boolean).join(' · '))),
          btn('Open', { kind: 'ghost sm', onClick: () => { openFile(c.path); } })));
        case 'draft': {
          const pending = c.approvalId && ui.state.pendingApprovals.some(a => a.id === c.approvalId);
          const state = pill(pending ? 'Waiting for you' : c.status ? DRAFT_WORDS[c.status] || c.status : c.approvalId ? 'Checking…' : 'Draft', pending ? 'wait' : /sent|approved/i.test(c.status || '') ? 'ok' : '');
          const note = c.note || c.result ? h('div', { class: 'sub', style: { marginTop: '6px' } }, c.note || c.result) : null;
          const closed = h('div', { class: 'sub', style: { marginTop: '6px', display: 'none' } }, 'This approval is no longer open here. Open Sales to send it; it asks you again there. ', btn('Open Sales', { kind: 'ghost sm', onClick: () => ui.go('sales') }));
          if (!pending && c.approvalId && !c.status) api(API + 'approvals/' + encodeURIComponent(c.approvalId)).then(r => { state.textContent = DRAFT_WORDS[r.status] || r.status; if (['timeout', 'halted', 'aborted'].includes(r.status)) closed.style.display = ''; }).catch(() => { state.textContent = 'Closed'; closed.style.display = ''; });
          return h('div', { class: 'card' },
            h('div', { class: 'row' }, h('b', null, c.title || 'Draft'), state),
            c.to || c.subject ? h('div', { class: 'sub', style: { marginTop: '4px' } }, [c.to && 'To ' + c.to, c.subject].filter(Boolean).join(' · ')) : null,
            h('div', { class: 'draft', style: { marginTop: '8px', whiteSpace: 'pre-wrap' } }, c.body || ''),
            h('div', { class: 'act' },
              pending ? btn('Approve and send', { kind: 'sm', onClick: async () => { try { await ui.decide(c.approvalId, 'approve'); toast('Approved', 'ok'); repaintSoon(); } catch (e) { toast(e.message, 'err'); } } }) : null,
              pending ? btn('Deny', { kind: 'ghost sm', onClick: async () => { try { await ui.decide(c.approvalId, 'deny'); repaintSoon(); } catch (e) { toast(e.message, 'err'); } } }) : null,
              ...actionBtns(c.actions)), note, closed);
        }
        // the sources as numbered chips (the number is the marker after a figure); the page's title is the hover text
        case 'sources': return h('div', { class: 'card srcs' }, h('h6', null, 'Sources'), h('ol', { class: 'srcl' }, (c.items || []).map((s, i) => h('li', null, s.url ? h('a', { class: 'chip plain', href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.title || s.url }, h('span', { class: 'k', 'aria-hidden': 'true' }, String(i + 1)), s.title && !/^https?:/i.test(s.title) && s.title.length <= 40 ? s.title : hostOf(s.url)) : h('span', { class: 'chip plain' }, h('span', { class: 'k', 'aria-hidden': 'true' }, String(i + 1)), s.title)))));
        case 'report': return h('div', { class: 'card' },
          h('div', { class: 'row' }, h('b', null, c.title || 'Report'), (c.sources || []).length ? pill(`${c.sources.length} ${c.sources.length === 1 ? 'source' : 'sources'}`) : null, h('span', { class: 'grow' }),
            c.go || c.path ? btn('Open', { kind: 'sm', onClick: () => { if (c.go) location.hash = c.go; else openFile(c.path); } }) : null),
          c.summary ? h('div', { style: { marginTop: '6px' } }, mdc(c.summary)) : null);
        case 'actions': return h('div', { class: 'act' }, actionBtns(c.actions, null, m?.id ?? null));
        case 'answer-length': return lengthCard(c);
        default: return h('div', { class: 'card' }, mdc(c.text || c.summary || c.title || ''));
      }
    } catch (e) { console.error(e); return h('div', { class: 'card sub' }, c.title || 'A card that could not be shown.'); }
  }
  // "How do you like your answers?": asked once by the desk, the same question answered short (A) and in full (B)
  function lengthCard(c) {
    if (c.state === 'saved') return h('div', { class: 'sub', style: { marginTop: '8px' } }, LENGTH_ASK.saved);
    if (c.state !== 'ask') return h('span');
    const pick = (value) => async (ev) => { for (const b of ev.currentTarget.parentElement.querySelectorAll('button')) b.disabled = true; try { await api(API + 'answer-length', { method: 'PUT', body: { value } }); } catch (e) { toast(e.message, 'err'); repaintSoon(); } };
    const later = async () => { try { await api(API + 'answer-length/later', { method: 'POST', body: {} }); } catch (e) { toast(e.message, 'err'); } };
    return h('div', { class: 'card alen' }, h('b', null, LENGTH_ASK.title), h('div', { class: 'q' }, LENGTH_ASK.question),
      h('div', { class: 'ab' },
        h('div', { 'data-sample': 'a' }, h('b', { class: 'k' }, 'A'), h('ul', null, LENGTH_ASK.a.map(x => h('li', null, x)))),
        h('div', { 'data-sample': 'b' }, h('b', { class: 'k' }, 'B'), mdc(LENGTH_ASK.b))),
      h('div', { class: 'act' }, btn('A: short', { kind: 'sm', onClick: pick('short') }), btn('B: detailed', { kind: 'sm', onClick: pick('detailed') }), h('button', { class: 'mini', type: 'button', onclick: later }, 'Ask me later')));
  }
  const renderers = new Map();   // kind -> fn from another module's chatCards
  function moduleCard(c) {
    const fn = renderers.get(c.kind);
    if (fn) { const out = fn(c, ui); if (out instanceof Node) return out; }
    return null;
  }
  async function loadRenderers() {
    const kinds = new Set(messages.flatMap(m => (m.cards || []).map(c => c.kind)).filter(k => String(k).includes('.') && !renderers.has(k)));
    const mods = [...new Set([...kinds].map(k => k.split('.')[0]))].filter(id => ui.moduleOn(id));
    let added = false;
    for (const id of mods) { try { const mod = await ui.moduleUi(id); for (const [k, fn] of Object.entries(mod.chatCards || {})) if (typeof fn === 'function' && !renderers.has(k) && k.includes('.')) { renderers.set(k, fn); added = true; } } catch {} }
    return added;
  }

  // ---------- approvals for this chat, inline
  function approvalsEl() {
    const mine = chat ? ui.state.pendingApprovals.filter(a => a.chatId === chat.id) : [];
    return h('div', { class: 'approvals', style: { display: mine.length ? 'flex' : 'none', flexDirection: 'column', gap: '8px' } }, mine.map(approvalRow));
  }
  // what an approval does that leaves this PC, reaches a person or costs money: said on the row, short, with its icon
  // (a file delete moves the file to the Bin, where it can be put back: it gets no cannot-be-undone line)
  const APPR_SAFE = { 'send.person': ['Sends to a person', 'mail'], 'net.post': ['Sends data off this PC', 'globe'], login: ['Signs in to a site', 'key'], 'browser.act': ['Acts on a site for you', 'globe'], 'shell.run': ['Runs a command on this PC', 'code'], 'code.run': ['Runs a program on this PC', 'code'] };
  /** One waiting approval as the orange row: who asks (its avatar, named for screen readers), what it is, its safety line,
   *  Details, Deny and the orange Approve. Under it, open from the start, everything the shell's own card shows
   *  (ui.approvalCard): its detail line, every field of what is approved, and the "Scroll to read all of it" line of a long
   *  one. Only a plain "open a site" starts folded. Deny and Approve go through ui.decide exactly as the card's own buttons do. */
  function approvalRow(a) {
    const full = ui.approvalCard(a);
    const body = full.querySelector('.draft');
    // the card's own line under the fields: "Scroll to read all of it: N characters. What you approve is exactly this."
    const longLine = body?.nextElementSibling?.classList.contains('sub') ? body.nextElementSibling : null;
    const word = (a.action === 'install' || a.action === 'custom') && typeof a.payload?.doing === 'string' ? a.payload.doing : (ui.ACTION_WORDS?.[a.action] || 'Action');
    const [safeText, safeIcon] = APPR_SAFE[a.action] || [];
    const money = a.amount ? 'Costs ' + fmt.money(a.amount, a.currency) : a.action === 'spend' ? 'Spends money' : null;
    // a download says how big it is when the desk gave the size (a number of bytes, or the desk's own size words)
    const size = a.action === 'install' && a.payload?.size != null ? (/^\d+$/.test(String(a.payload.size)) ? fmt.bytes(Number(a.payload.size)) : String(a.payload.size)) : null;
    const id = 'apr-' + String(a.id).replace(/[^\w-]/g, '');
    const who = agentName(a.agentId);
    const openAtOnce = a.action !== 'browser.open';
    const more = body || a.detail ? h('div', { class: 'apr-more', id, hidden: !openAtOnce }, a.detail ? h('div', { class: 'apr-d' }, a.detail) : null, body, longLine) : null;
    const det = more ? h('button', { class: 'ib sm quiet apr-det', type: 'button', 'aria-label': 'Details', title: 'Details', 'aria-expanded': String(openAtOnce), 'aria-controls': id, onclick: (e) => { more.hidden = !more.hidden; e.currentTarget.setAttribute('aria-expanded', String(!more.hidden)); e.currentTarget.replaceChildren(ui.icon(more.hidden ? 'expand' : 'collapse')); } }, ui.icon(openAtOnce ? 'collapse' : 'expand')) : null;
    const send = a.action === 'send.person';
    return h('div', { class: 'apr', role: 'group', 'aria-label': `${who} asks: ${a.title}`, 'data-approval': a.id, 'data-agent-id': a.agentId || '' },
      h('span', { class: 'apr-av' }, avatarOf(a.agentId, 's', `${who} asks you`)),
      h('div', { class: 'appr warm apr-row' },
        h('div', { class: 'apr-top' },
          h('span', { class: 'appr-t', title: a.title }, ui.icon('wait'), h('span', { class: 'apr-tt' }, a.title)),
          safeText ? null : h('span', { class: 'chip slow apr-what' }, word),   // the safety line already says what it does
          safeText ? ui.safety(safeText, 'slow', safeIcon) : null,
          money ? ui.safety(money, 'slow', 'coins') : null,
          size ? ui.safety('Downloads ' + size, 'slow', 'download') : null,
          h('span', { class: 'apr-acts' }, det,
            ui.typedUnseen?.(a) ? h('span', { class: 'sub', 'data-apd': 'appr-unseen' }, ui.TYPED_UNSEEN_LINE) : null,
            btn([ui.icon('close'), 'Deny'], { kind: 'ghost sm', onClick: () => ui.decide(a.id, 'deny').catch(e => toast(e.message, 'err')) }),
            ui.typedUnseen?.(a) ? null : btn([ui.icon(send ? 'send' : 'check'), send ? 'Approve and send' : 'Approve'], { kind: 'go sm', onClick: () => ui.decide(a.id, 'approve').catch(e => toast(e.message, 'err')) }))),
        more));
  }
  let repaintTimer = null;
  const repaintSoon = () => { clearTimeout(repaintTimer); repaintTimer = setTimeout(() => { if (alive && chat) { const st = chatEl.scrollTop; paintMessages(); chatEl.scrollTop = st; toBottom(); } }, 150); };

  // ---------- compose and controls
  // a chip press is told to the desk as such: a chip that means the owner's own business waits for what he sells
  // Before the desk's first exchange: "Say hello" (a first real answer) and "Select model / Add API" as the main button.
  // From then on, three starters that fit this chat's agent or group, only until the owner writes in it. (The cause of the same
  // three sales chips in every chat, all the time: they came from the owner's job role, never from the chat.)
  function paintChips() {
    if (deskStarted === false) return chips.replaceChildren(
      h('button', { class: 'chip', type: 'button', 'data-start': 'hello', onclick: () => send('Hello') }, ui.icon('chat'), 'Say hello'),
      h('button', { class: 'chip main', type: 'button', 'data-start': 'models', onclick: () => ui.go('models') }, ui.icon('models'), 'Select model / Add API'));
    chips.replaceChildren(...startersFor(chat, messages, { roleStarters }).map(c => h('button', { class: 'chip', type: 'button', onclick: () => send(chipText(c), { chip: true, needsBusiness: chipNeedsBusiness(c) }) }, ui.icon('spark'), h('span', null, chipText(c)))));
  }
  paintChips();
  let prefillChip = null;   // a chip pressed on Home arrives as text in the box; sent unchanged, it is still that chip
  // Enter never stops a reply. While a reply is coming, Enter with text queues one message ("Waiting to send") that goes out by
  // itself the moment the turn ends, finished or stopped. Only a click on the visible Stop button stops a turn.
  let busy = false; let queued = null; let queueEl = null;
  // the words stay the button's name and hover text; the icon says it at a glance (a square while Stop is what it does)
  let sendShown = '';
  const paintBtn = () => {
    const stopMode = !!chat?.running && !input.value.trim(); const word = stopMode ? 'Stop' : queued && chat?.running ? 'Replace waiting' : chat?.running ? 'Send after' : 'Send';
    sendWord.textContent = word; sendBtn.setAttribute('aria-label', word); sendBtn.title = word; sendBtn.classList.toggle('stop', stopMode);
    if (sendShown !== (stopMode ? 'stop' : 'send')) { sendShown = stopMode ? 'stop' : 'send'; sendIcon.replaceChildren(ui.icon(sendShown)); }
  };
  const setRunning = (on) => { const was = !!chat?.running; if (chat) chat.running = on; paintBtn(); if (was !== !!on) refreshNext(); if (!on && queued) setTimeout(flushQueue, 60); };
  input.addEventListener('input', paintBtn);
  // ---------- kept words: his unsent text is kept per chat in this browser and comes back after a reload or a visit
  // elsewhere, with a small "Kept" sign that goes at his first key. Never kept in Incognito; dropped when it is sent.
  const keptOff = () => !!ui.state.me?.incognito;
  const keptAt = (id) => keptKey(`${ui.state.me?.id || ''}/${id}`);
  function keepWords() {
    if (!chat || keptOff()) return;
    try { const v = input.value; if (v.trim()) localStorage.setItem(keptAt(chat.id), v.slice(0, KEPT_MAX)); else localStorage.removeItem(keptAt(chat.id)); } catch {}
  }
  function dropKept(id) { try { localStorage.removeItem(keptAt(id)); } catch {} keptSign.hidden = true; }
  function restoreWords() {
    keptSign.hidden = true;
    if (!chat || keptOff() || input.value.trim()) return;
    let v = null; try { v = localStorage.getItem(keptAt(chat.id)); } catch {}
    if (v && v.trim()) { input.value = v; keptSign.hidden = false; paintBtn(); }
  }
  input.addEventListener('input', keepWords);
  input.addEventListener('keydown', () => { keptSign.hidden = true; });
  let commands = null;   // read once the owner first types "/", and again when modules change
  const paintCmds = async () => {
    const v = input.value;
    if (!v.startsWith('/')) { cmdBox.hidden = true; return; }
    if (commands === null) { commands = []; try { commands = (await api(API + 'commands')).commands || []; } catch { commands = null; } }
    const fit = commandsFor(input.value, commands || []);
    cmdBox.replaceChildren(...fit.map(c => h('button', { type: 'button', class: 'cmd', role: 'option', onclick: () => { input.value = '/' + c.name + ' '; cmdBox.hidden = true; input.focus(); paintBtn(); } }, h('span', { class: 'cn' }, '/' + c.name), c.hint ? h('span', { class: 'ch' }, c.hint) : null)));
    cmdBox.hidden = !fit.length;
  };
  input.addEventListener('input', paintCmds);
  input.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !cmdBox.hidden && !e.shiftKey) { const first = cmdBox.querySelector('.cmd'); if (first) { e.preventDefault(); first.click(); } } else if (e.key === 'Escape' && !cmdBox.hidden) cmdBox.hidden = true; });
  ui.on('modules', () => { commands = null; });
  const paintQueue = () => {
    queueEl?.remove(); queueEl = null;
    if (!queued) return;
    queueEl = h('div', { class: 'msg me', 'data-role': 'queued', style: { opacity: '.75' } }, mdc(queued),
      h('div', { class: 'foot', style: { justifyContent: 'flex-end' } }, h('span', { style: { fontSize: '11px' }, title: 'It goes out when the reply above ends.' }, 'Waiting to send'),
        h('button', { type: 'button', class: 'mini', style: { color: 'inherit' }, title: 'Remove the waiting message', onclick: () => { input.value = input.value || queued; queued = null; paintQueue(); paintBtn(); } }, 'Remove')));
    chatEl.insertBefore(queueEl, chatEl.querySelector(':scope > .approvals')); toBottom();
  };
  function queue(text) {
    if (queued) toast('The waiting message is replaced by the new one.');
    queued = text; input.value = ''; if (chat) dropKept(chat.id); paintQueue(); paintBtn();
  }
  async function flushQueue() {
    if (!queued || chat?.running || busy) return;
    const t = queued; queued = null; paintQueue(); await send(t);
  }
  /** A side-panel prefix with nothing after it is never sent: it stays in the box with one line saying what is missing. */
  const bare = (t) => { const b = bareStart(t); if (!b) return false; prefill(PANEL_PREFIXES[b]); toast(BARE_LINES[b]); return true; };
  form.onsubmit = (e) => { e.preventDefault(); const t = input.value.trim(); if (!t || bare(t)) return; if (chat?.running) queue(t); else send(t); };
  sendBtn.type = 'button';
  sendBtn.onclick = () => { const t = input.value.trim(); if (!t) { if (chat?.running) stop(); return; } if (bare(t)) return; if (chat?.running) queue(t); else send(t); };
  async function send(text, chipOf = null) {
    text = String(text || '').trim(); if (!text || !chat || bare(text)) return;
    if (!chipOf && prefillChip && prefillChip.text === text) chipOf = { chip: true, needsBusiness: !!prefillChip.needsBusiness };
    prefillChip = null;
    if (busy) { queue(text); return; }
    if (ui.state.panic?.halted) { input.value = input.value || text; return toast('Everything is stopped. Press Resume first.', 'err'); }
    busy = true; input.value = ''; dropKept(chat.id);
    try { setRunning(true); await api(API + `chats/${chat.id}/send`, { body: { text, ...(chipOf || {}) } }); }
    catch (e) { if (e.status === 409) { busy = false; chat.running = true; queue(text); return; } setRunning(false); input.value = text; keepWords(); toast(e.message, 'err'); }
    finally { busy = false; paintBtn(); }
  }
  // ---------- My asks above the box: his own saved asks from the Chat module (hidden when none, or when the route is missing)
  async function paintMyAsks() {
    let asks = [];
    try { const r = await api(API + 'my-asks'); asks = Array.isArray(r?.asks) ? r.asks.filter(a => typeof a === 'string' && a.trim()).slice(0, 12) : []; } catch { asks = []; }
    if (!alive) return;
    myAsksEl.replaceChildren(...asks.map(a => h('button', { class: 'chip ma', type: 'button', title: a, onclick: () => prefill(a) }, ui.icon('star'), h('span', null, cutAtWord(a, 48)))));
    myAsksEl.hidden = !asks.length;
  }
  async function stop() { try { await api(API + `chats/${chat.id}/stop`, { method: 'POST' }); } catch (e) { toast(e.message, 'err'); } }
  const speaker = () => chat ? (chat.members.length === 1 ? chat.members[0] : 'coordinator') : 'coordinator';
  async function paintUnder() {
    const online = ui.state.settings.online !== false;
    const sec = ui.state.security || {};
    const until = sec.autoApproveUntil && new Date(sec.autoApproveUntil) > new Date() ? sec.autoApproveUntil : null;
    const mins = until ? Math.max(1, Math.round((new Date(until) - Date.now()) / 60000)) : 0;
    // what tells him where a message goes (online or this PC only), which model answers and whether auto-approve is on stays
    // in words; the security level is its icon, its name in the hover text and for screen readers
    const net = h('button', { class: 'mini uc' + (online ? ' on' : ''), id: 'net', type: 'button', title: 'Online or offline. Offline uses only models on this PC.', onclick: async () => { try { await ui.setOnline(!online); paintUnder(); } catch (e) { toast(e.message, 'err'); } } }, ui.icon(online ? 'online' : 'offline'), h('span', null, online ? 'Online' : 'Offline'));
    const mdlName = h('span', { class: 'mn' }, '…');
    const mdl = h('button', { class: 'mini uc', id: 'mdl-pick', type: 'button', title: 'The model that will answer. Change it in Models.', onclick: () => ui.go('models') }, ui.icon('models'), mdlName);
    const lvlName = `Security level: ${cap(sec.level || 'open')}. Change it in Settings › Security.`;
    const lvl = h('button', { class: 'mini uc ico', id: 'lvl-chip', type: 'button', title: lvlName, 'aria-label': lvlName, onclick: () => ui.go('settings', 'security') }, ui.icon('shield'));
    // Off: one small dialog says what is approved without asking and for how long, with Cancel in focus. On: one press ends it.
    const auto = h('button', { class: 'mini uc' + (until ? ' warn' : ''), id: 'auto', type: 'button', 'aria-pressed': String(!!until), title: until ? 'Auto-approve is on. Press to switch it off.' : 'Approve asks by itself for a while (never sending to a person, never spending over your limits)', onclick: async () => {
      const next = until ? 0 : await askAutoApprove();
      if (next == null) return;
      try { await ui.setAutoApprove(next); paintUnder(); toast(next ? AUTO_ON[next] : 'Auto-approve is off. The desk asks you again.', 'ok'); } catch (e) { toast(e.message, 'err'); }
    } }, ui.icon('approve'), h('span', null, until ? (mins > 60 ? 'Auto-approve · today' : `Auto-approve · ${mins} min`) : 'Auto-approve off'));
    const add = h('a', { class: 'mini uc', id: 'mdl-add', href: '#/models', hidden: true, title: 'Pick a model, or add an API key, in Models' }, ui.icon('add'), h('span', null, 'Select model / Add API'));
    under.replaceChildren(net, mdl, add, auto, lvl);
    try {
      const a = await api(`agents/${speaker()}`);
      const first = online ? (a.resolved?.chain || [])[0] : (a.resolved?.chain || []).find(c => c.provider === 'ollama' || String(c.provider).startsWith('lan:'));
      const pname = first ? (first.provider === 'router' ? first.name : PROVIDER_NAMES[first.provider]) || (String(first.provider).startsWith('lan:') ? 'LAN node' : first.provider) : null;
      const lastLabel = [...messages].reverse().find(m => m.role === 'assistant' && m.agentId === speaker() && m.label && m.status === 'done')?.label;
      mdlName.textContent = !first ? 'No model set up' : first.model ? `${pname} · ${first.model}` : `${pname} · auto${lastLabel ? ' (last: ' + lastLabel.replace(/^.*? · /, '') + ')' : ''}`;
      // no keyed or local model: the way to one stays in reach (before the first exchange it is the main button above the box)
      const own = (a.resolved?.whenOnline || a.resolved?.chain || []).some(c => !['router', 'ollama'].includes(c.provider) || (c.provider === 'ollama' && c.model)) || !!ui.state.settings['ollama.model'];
      add.hidden = own || deskStarted === false;
    } catch { mdlName.textContent = 'Models'; }
  }
  /** How long auto-approve runs, asked once when it is switched on: 15, 60, 'today', or null when he cancels. */
  function askAutoApprove() {
    return new Promise((resolve) => {
      let picked = null;
      ui.modal({ title: 'Approve by itself for a while?', body: h('div', { class: 'stack', style: { gap: '8px' } },
        h('p', { class: 'sub', style: { margin: 0 } }, AUTO_WHAT),
        h('p', { class: 'sub', style: { margin: 0 } }, AUTO_NEVER)),
      actions: [{ label: 'Cancel' }, ...AUTO_FOR.map(([v, label], i) => ({ label, kind: i ? 'ghost' : '', onClick: () => { picked = v; } }))],
      onClose: () => resolve(picked) });
    });
  }
  fileIn.onchange = async () => {
    for (const f of [...fileIn.files]) {
      try {
        const r = await fetch(`/api/m/chat/chats/${encodeURIComponent(chat.id)}/upload?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-apd-session': document.querySelector('meta[name="apd-session"]').content }, body: f });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Upload failed');
        toast(j.read ? `${j.name} is in the chat.` : `${j.name} is saved in your inbox.`, 'ok');
      } catch (e) { toast(e.message, 'err'); }
    }
    fileIn.value = '';
  };
  if (ui.moduleOn('voice')) {
    ui.moduleUi('voice').then(() => {
      if (!alive || !window.apdVoice?.listen) return;
      micBtn.hidden = false;
      micBtn.onclick = () => { try { window.apdVoice.listen((t) => { if (t) { input.value = (input.value ? input.value + ' ' : '') + t; input.focus(); } }); } catch (e) { toast(e.message, 'err'); } };
    }).catch(() => {});
  }

  // ---------- panel
  const seenOutputs = new Map();   // chat id -> output files already shown, so only a new one calls for attention
  const jobSeen = new Map();       // job id -> last status
  async function paintDrawer() {
    if (!chat) return;
    const name = chatTitle(chat);
    const memberChips = chat.members.map(id => h('span', { class: 'chip plain' }, agentName(id)));
    const tasks = h('div', { class: 'nrows' }); const outputs = h('div', { class: 'nrows' });
    const files = uniqueOutputs(messages).slice(0, 8);
    const seen = seenOutputs.get(chat.id); const keys = files.map(f => f.path || f.name);
    seenOutputs.set(chat.id, new Set(keys)); if (seen && keys.some(k => !seen.has(k))) panelNews('files');
    outputs.replaceChildren(...(files.length ? files.map(f => ui.row({ name: f.name || baseName(f.path), lead: 'file', title: `${m_name(f.by)} · ${fmt.when(f.at)}`, status: btn([ui.icon('open'), 'Open'], { kind: 'ghost sm', onClick: () => { openFile(f.path); } }) })) : [empty('No files yet', 'files')]));
    drawerMark = typeof ui.savedMark === 'function' ? ui.savedMark() : null;   // the tick with "Saved" for this chat's own options
    const swarm = ui.seg(['1', '5', '20', '50'], Math.max(0, ['1', '5', '20', '50'].indexOf(String(chat.settings.swarm || 5))), (v) => saveSettings({ swarm: Number(v) }));
    // how many parts are read at once is Research's own setting: said only as Research reports it
    const swarmWhy = h('span', null, 'Parts a big research job is split into.');
    api('m/research/swarm-size').then((r) => { if (Number(r?.atOnce) > 0) swarmWhy.textContent = `Parts a big research job is split into. Up to ${r.atOnce} are read at once.`; }).catch(() => {});
    // one group per rail icon: an icon and a title, then the same controls as before; explanations behind their "i"
    // ic: an icon name, or an element (a one-agent chat leads with that agent's own avatar: the team icon is never one agent)
    const group = (key, ic, title, ...kids) => h('section', { class: 'dgrp', 'data-group': key, 'aria-label': title }, h('div', { class: 'dh' }, typeof ic === 'string' ? h('span', { class: 'ti brand' }, ui.icon(ic)) : ic, h('h3', null, title)), ...kids.filter(Boolean));
    const opt = (label, more, ...right) => h('div', { class: 'dopt' }, h('span', { class: 'dl' }, label, more ? ui.hint(more, { title: label }) : null), ...right);
    const solo = chat.members.length === 1;
    drawerBody.replaceChildren(
      group('team', solo ? h('span', { class: 'dh-av' }, avatarOf(chat.members[0])) : 'users', name,
        solo ? null : h('div', { class: 'chips dmem' }, memberChips),
        chat.id === 'everyone' ? h('p', { class: 'sub', 'data-everyone': '', title: EVERYONE_LINE }, 'Holds all your agents ', ui.hint(EVERYONE_LINE, { title: 'Everyone' })) : opt('Add an agent', 'Or change who is in this chat.', btn([ui.icon('add'), 'Add'], { kind: 'ghost sm', onClick: editMembers })),
        chat.members.length > 1 ? h('div', { class: 'who-answers' }, opt('Who answers', 'Everyone answering takes more model calls and is slower on free models.'), whoPick(), ui.safety('Everyone: more model calls, slower', 'slow', 'coins')) : null),
      group('schedule', 'calendar', 'Schedule',
        opt('Create a schedule', 'Run this on a timetable.', btn([ui.icon('add'), 'Add'], { kind: 'ghost sm', onClick: () => panelPrefix('routine') }))),
      group('task', 'tasks', 'Tasks',
        opt('Turn into a task', 'Keeps working after you leave.', btn([ui.icon('add'), 'Add'], { kind: 'ghost sm', onClick: panelTask })),
        h('h6', null, 'Background tasks'), tasks),
      group('files', 'files', 'Outputs', outputs),
      group('research', 'research', 'Deep research',
        opt('Deep research in chat', 'A question that needs facts is searched and read here, part by part.', sw(chat.settings.deepResearch !== false, 'Deep research in chat', (v) => saveSettings({ deepResearch: v }))),
        h('div', { class: 'dopt col' }, h('span', { class: 'dl' }, 'Swarm size', ui.hint(swarmWhy, { title: 'Swarm size' })), swarm)),
      group('settings', 'settings', 'This chat',
        drawerMark ? h('div', { class: 'dmark' }, drawerMark) : null,
        opt('Remember this chat', null, sw(chat.settings.remember !== false, 'Remember this chat', (v) => saveSettings({ remember: v }))),
        h('p', { class: 'dnote' }, 'Agents may learn from it'),
        h('div', { class: 'row dbtns' }, btn([ui.icon('edit'), 'Rename'], { kind: 'ghost sm', onClick: rename }), btn([ui.icon('delete'), chat.seeded ? 'Clear messages' : 'Delete chat'], { kind: 'danger sm', onClick: remove }))));
    paintPanel();
    try {
      const j = await api('jobs?limit=60');
      const mine = j.jobs.filter(x => x.chatId === chat.id && ['running', 'waiting'].includes(x.status)).concat(j.jobs.filter(x => x.chatId === chat.id && !['running', 'waiting'].includes(x.status)).slice(0, 3));
      tasks.replaceChildren(...(mine.length ? mine.map(x => ui.row({ name: x.title, lead: 'tasks', title: `${m_name(x.agentId)}${x.detail ? ' · ' + x.detail : ''}`, status: pill(x.status === 'running' ? fmt.pct(x.progress) : (STATUS[x.status] || [x.status])[0], (STATUS[x.status] || [])[1] || '') })) : [empty('Nothing running', 'tasks')]));
    } catch { tasks.replaceChildren(); }
  }
  const m_name = (id) => agentName(id);
  /** "Who answers" in a group: everyone, then the Coordinator's summary (the default), or the Coordinator alone. */
  function whoPick() {
    const cur = chat.settings.whoAnswers === 'coordinator' ? 'coordinator' : 'everyone';
    return h('select', { 'aria-label': 'Who answers', 'data-who-answers': '', onchange: (e) => saveSettings({ whoAnswers: e.target.value }) }, WHO_ANSWERS.map(([v, n]) => h('option', { value: v, selected: v === cur }, n)));
  }
  let drawerMark = null;
  /** One of this chat's options: Saving…, then the tick with "Saved"; a save that fails says why and puts the control back. */
  async function saveSettings(p) {
    drawerMark?.saving();
    try { chat = { ...chat, ...(await api(API + `chats/${chat.id}`, { method: 'PATCH', body: { settings: p } })) }; drawerMark?.ok(); return true; }
    catch (e) { toast(e.message, 'err'); paintDrawer(); return false; }
  }
  function prefill(t) { input.value = t; input.focus(); paintBtn(); keepWords(); keptSign.hidden = true; }
  // The side panel's prefixes: with text in the box the prefix goes in front of it; with an empty box the prefix waits there
  // for him to type. Nothing is sent from here.
  function panelPrefix(kind) {
    const p = PANEL_PREFIXES[kind]; const typed = input.value.trim();
    if (narrow()) setPanel(false);
    prefill(!typed || bareStart(typed) ? p : typed.toLowerCase().startsWith(p.trim().toLowerCase()) ? typed : p + typed);
  }
  // "Turn into a task" with an empty box offers the chat's last ask, as it was, with Run and Cancel
  let offerEl = null;
  function panelTask() {
    const ask = input.value.trim() && !bareStart(input.value) ? null : lastAsk(messages);
    if (!ask) return panelPrefix('task');
    if (narrow()) setPanel(false);
    offerEl?.remove();
    const close = () => { offerEl?.remove(); offerEl = null; };
    offerEl = h('div', { class: 'msg it', 'data-role': 'offer' }, h('div', null, 'Run this again in the background: ' + cutAtWord(ask, 90)),
      h('div', { class: 'act' }, btn('Run', { kind: 'sm', onClick: () => { close(); send(PANEL_PREFIXES.task + ask); } }), btn('Cancel', { kind: 'ghost sm', onClick: () => { close(); input.focus(); } })));
    chatEl.insertBefore(offerEl, queueEl || chatEl.querySelector(':scope > .approvals')); toBottom();
  }
  async function rename() { const t = await ui.ask('Name this chat', { value: chat.title || '' }); if (t == null || !t.trim()) return; try { chat = { ...chat, ...(await api(API + `chats/${chat.id}`, { method: 'PATCH', body: { title: t.trim() } })) }; paintHeader(); paintDrawer(); loadChats(); } catch (e) { toast(e.message, 'err'); } }
  async function remove() {
    if (!await ui.confirm(chat.seeded ? 'Clear every message in this chat?' : 'Delete this chat and its messages? Files it made stay in Files.', { ok: chat.seeded ? 'Clear' : 'Delete', kind: 'stop' })) return;
    try { await api(API + `chats/${chat.id}`, { method: 'DELETE' }); await loadChats(); open(chat.seeded ? chat.id : 'everyone'); } catch (e) { toast(e.message, 'err'); }
  }
  function editMembers() {
    const picked = new Set(chat.members);
    // the Coordinator sums up a group, so it is in every group: its tick is shown, locked, with the reason
    const lock = (a) => a.id === 'coordinator' && ui.state.agents.length > 1;
    if (ui.state.agents.some(lock)) picked.add('coordinator');
    const box = h('div', { class: 'stack', style: { gap: '4px' } }, ui.state.agents.map(a => h('label', { class: 'row', style: { gap: '8px' }, 'data-member': a.id }, h('input', { type: 'checkbox', checked: picked.has(a.id), disabled: lock(a), onchange: (e) => e.target.checked ? picked.add(a.id) : picked.delete(a.id) }), h('span', null, agentName(a.id)), h('span', { class: 'sub' }, lock(a) ? COORDINATOR_LINE : a.role))));
    ui.modal({ title: 'Who is in this chat', body: box, actions: [{ label: 'Cancel' }, { label: 'Save', kind: '', onClick: async () => { if (!picked.size) { toast('Pick at least one agent.', 'err'); return false; } try { chat = await api(API + `chats/${chat.id}/members`, { method: 'PUT', body: { members: [...picked] } }); paintHeader(); paintUnder(); paintDrawer(); loadChats(); } catch (e) { toast(e.message, 'err'); return false; } } }] });
  }

  // ---------- open a chat
  async function open(id) {
    if (!id) return;
    let r;
    try { r = await api(API + `chats/${encodeURIComponent(id)}/messages`); }
    catch (e) { if (id !== 'everyone') return open('everyone'); toast(e.message, 'err'); return; }
    if (!alive) return;
    const before = chat?.id; if (before && before !== r.chat.id) { keepWords(); input.value = ''; }   // each chat keeps its own words
    chat = r.chat; messages = r.messages; streaming.clear();
    try { localStorage.setItem('apd-chat', chat.id); } catch {}
    if (location.hash !== '#/chat/' + encodeURIComponent(chat.id)) history.replaceState(null, '', '#/chat/' + encodeURIComponent(chat.id));
    setRunning(!!chat.running);
    paintRail(); paintHeader(); paintMessages(); paintDrawer(); paintUnder(); restoreWords();
    if (!narrow() && !panelOpen && store.get('apd-chat-panel') !== 'closed') { if (!pinned) shown = 'team'; setPanel(true, { keep: false }); }
    if (await loadRenderers()) paintMessages();
  }

  // ---------- live events
  let chatsTimer = null; let groupLive = false;
  ui.on('chat', (d) => {
    if (!d || !alive) return;
    if (d.type === 'chats') { clearTimeout(chatsTimer); chatsTimer = setTimeout(loadChats, 300); return; }
    if (d.type === 'my-asks') { paintMyAsks(); return; }
    if (d.type === 'running' && chat && d.chatId === chat.id) { groupLive = !!(d.on && d.group); setRunning(!!d.on); return; }
    if (d.type === 'removed' && chat && d.chatId === chat.id) { messages = messages.filter(x => x.id !== d.messageId); msgEls.get(d.messageId)?.remove(); msgEls.delete(d.messageId); return; }
    if (!chat || d.chatId !== chat.id) { if (d.type === 'message') { clearTimeout(chatsTimer); chatsTimer = setTimeout(loadChats, 600); } return; }
    if (d.type === 'delta') {
      streaming.set(d.messageId, (streaming.get(d.messageId) || '') + d.text);
      const m = messages.find(x => x.id === d.messageId); if (m) scheduleStream(m);
    } else if (d.type === 'reset') { streaming.set(d.messageId, ''); }
    else if (d.type === 'message' && d.message) {
      upsert(d.message);
      // in a group run the chat is busy until the run says it ended (several replies come and go meanwhile)
      if (!groupLive && d.message.role === 'assistant' && d.message.status !== 'streaming' && d.message.id === Math.max(...messages.filter(x => x.role === 'assistant').map(x => x.id))) { setRunning(false); if (d.message.label) paintUnder(); }
      if (d.message.status === 'streaming') setRunning(true);
      if ((d.message.cards || []).some(c => c.kind === 'file' || String(c.kind).includes('.'))) { paintDrawer(); loadRenderers().then(a => a && repaintSoon()); }
    }
  });
  const pendingPaint = new Set(); let raf = 0;
  function scheduleStream(m) { pendingPaint.add(m.id); if (raf) return; raf = requestAnimationFrame(() => { raf = 0; for (const id of pendingPaint) { const mm = messages.find(x => x.id === id); if (mm) upsert(mm); } pendingPaint.clear(); }); }
  ui.on('approval', () => setTimeout(() => { if (!alive) return; paintRail(); const old = chatEl.querySelector(':scope > .approvals'); if (old) old.replaceWith(approvalsEl()); refreshNext(); if (messages.some(m => (m.cards || []).some(c => c.kind === 'draft'))) repaintSoon(); }, 250));
  let jobTimer = null;
  ui.on('job', (j) => { if (chat && j?.chatId === chat.id) { if (j.id != null && jobSeen.get(j.id) !== j.status) { jobSeen.set(j.id, j.status); panelNews('task'); } clearTimeout(jobTimer); jobTimer = setTimeout(paintDrawer, 400); } });
  ui.on('agents', () => setTimeout(() => { if (alive) { paintRail(); paintHeader(); paintUnder(); } }, 300));
  ui.on('security', () => setTimeout(paintUnder, 50));
  ui.on('settings', () => setTimeout(paintUnder, 50));
  ui.on('panic', (st) => { if (st?.halted) setRunning(false); });

  await loadChats();
  await open(curId);
  paintMyAsks();
  let pre = null; try { pre = sessionStorage.getItem('apd-prefill'); sessionStorage.removeItem('apd-prefill'); prefillChip = JSON.parse(sessionStorage.getItem('apd-prefill-chip') || 'null'); sessionStorage.removeItem('apd-prefill-chip'); } catch {}
  if (pre) prefill(pre); else input.focus();
}

function initials(name) { return String(name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); }
function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
function baseName(p) { return String(p || '').split(/[\\/]/).pop(); }
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } }
/** Did this reply use a search or a page (or run as research)? Only then is there research to rate. */
function usedResearch(m) { return !!m?.meta?.research || (m?.meta?.steps || []).some(st => st && st.status === 'done' && /^(?:web_search|web_read|find|knowledge_search|research_\w+|browser_\w+)$/.test(st.tool || '')); }
