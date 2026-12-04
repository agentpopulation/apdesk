// Chat page: rail of chats, the conversation at full width, the folding panel. Matches the Chat section of the approved preview.
import { chipText, chipNeedsBusiness } from '/ui/pages/home.js';
import { cleanReply, uniqueOutputs, previewText, stepChips, footTag, waitLine, hasTable, shortCell, railLine, liveText, PANEL_PREFIXES, BARE_LINES, bareStart, lastAsk, cutAtWord, LENGTH_ASK, siteAboutText, startersFor, recordLine } from '/modules/chat/ui-text.js';
import { commandsFor } from '/modules/chat/ui-commands.js';
import { parts as nameParts } from '/modules/chat/ui-names.js';
import { guardOutside, bindPictures, LINK_CSS } from '/modules/chat/ui-links.js';

/** The Everyone chat holds every agent and is never edited (the same line as the server's). */
const EVERYONE_LINE = 'Everyone always holds all your agents. To talk to fewer, make a new group.';
const COORDINATOR_LINE = 'The Manager is in every group: it sums up';
const WHO_ANSWERS = [['everyone', 'Everyone, then a summary'], ['coordinator', 'The Manager']];
// auto-approve, in plain words: what it approves (every ask but these), what it never does, and for how long
const AUTO_WHAT = 'While it is on, the desk says yes for you whenever an agent would ask you first: to save or delete a file, run a command, use the browser, post to a site, log in, change your calendar, or spend within your limits.';
const AUTO_NEVER = 'It never sends anything to a person, never adds or removes a module, never changes your customer records, never makes a repeating schedule or a standing instruction for your agents, and never spends more than your limits. Press the chip again to switch it off.';
const AUTO_FOR = [[15, '15 minutes'], [60, '1 hour'], ['today', 'Until midnight']];
const AUTO_ON = { 15: 'Auto-approve is on for 15 minutes.', 60: 'Auto-approve is on for 1 hour.', today: 'Auto-approve is on until midnight.' };
// the rating thumbs: outlines drawn here, dim at rest (one path, turned over for "poor")
const THUMB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 11v9H4v-9z"/><path d="M7 11l4-7c1.5 0 2.5 1.2 2.2 2.7L12.7 9H19a2 2 0 0 1 2 2.4l-1.3 6.5A2 2 0 0 1 17.7 20H7"/></svg>';

const API = 'm/chat/';
const PRESETS = [['everyone', 'Everyone'], ['sales-room', 'Sales room'], ['build-room', 'Build room']];
const PRESET_MEMBERS = { 'sales-room': ['coordinator', 'closer', 'scout'], 'build-room': ['coordinator', 'coder', 'operator'] };
const PROVIDER_NAMES = { ollama: 'Ollama', gemini: 'Gemini', openai: 'OpenAI', anthropic: 'Anthropic', openrouter: 'OpenRouter', groq: 'Groq', mistral: 'Mistral', deepseek: 'DeepSeek', together: 'Together', fireworks: 'Fireworks', cerebras: 'Cerebras', xai: 'xAI', custom: 'Custom' };
const STATUS = { running: ['Running', 'run'], waiting: ['Waiting for you', 'wait'], done: ['Done', 'ok'], failed: ['Did not finish', 'stop'], stopped: ['Stopped', 'stop'], interrupted: ['Stopped', 'stop'] };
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
  if (!mdLib) return guardOutside(ui.md(text));
  const el = safeHtml('div', 'md', mdLib(text));
  for (const t of el.querySelectorAll('table')) { const w = document.createElement('div'); w.className = 'scroll'; t.replaceWith(w); w.append(t); }
  for (const c of el.querySelectorAll('th, td')) if (shortCell(c.textContent)) c.classList.add('nw');   // "Day 1" stays on one line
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
.chatv .panel-show{position:absolute;top:8px;right:max(10px,env(safe-area-inset-right,0px));z-index:2;width:30px;height:30px;padding:0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;color:var(--dim);background:transparent;border:1px solid transparent}
.chatv .panel-show:hover,.chatv .panel-show:focus-visible{color:var(--fg);background:var(--bubble)}
.chatv .panel-show[hidden]{display:none}
.chatv .panel-show svg,.chatv .panel-pin svg{width:17px;height:17px;display:block}
.chatv .panel-show .new{position:absolute;top:3px;right:3px;width:8px;height:8px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 2px var(--bg,transparent)}
.chatv .panel-show .new[hidden]{display:none}
/* the one-time tip sits in the header row, clear of the messages, just left of the button it names */
.chatv .panel-tip{margin:0 34px 0 auto;max-width:min(300px,50%);padding:3px 10px;border-radius:8px;background:var(--bubble,var(--card));color:var(--dim);border:1px solid var(--line);font-size:12px;line-height:1.35;flex-shrink:1;min-width:0}
.chatv .panel-tip[hidden]{display:none}
.chatv .panel-pin{position:sticky;top:0;float:right;z-index:1;width:28px;height:28px;padding:0;margin:-6px -6px 0 0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;color:var(--dim);background:transparent}
.chatv .panel-pin:hover,.chatv .panel-pin:focus-visible{color:var(--fg);background:var(--bubble)}.chatv .panel-pin[aria-pressed="true"]{color:var(--accent)}
@media (max-width:860px){.chatv .panel-show,.chatv .panel-tip,.chatv .panel-pin{display:none}}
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
.chatv .msg.me .md a{color:#fff}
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
  const grpN = h('span', { class: 'pill ok' });
  const panelBtn = h('button', { class: 'mini', type: 'button', 'aria-pressed': 'true' }, 'Panel');
  const chatEl = h('div', { class: 'chat', id: 'chat', 'aria-live': 'polite' });
  const chips = h('div', { class: 'chips', id: 'chips' });
  const input = h('input', { type: 'text', id: 'ask', placeholder: 'Message', autocomplete: 'off', 'aria-label': 'Message' });
  const sendBtn = h('button', { class: 'btn', type: 'submit' }, 'Send');
  const micBtn = h('button', { class: 'btn ghost', type: 'button', hidden: true, title: 'Speak instead of typing' }, 'Mic');
  const form = h('form', { class: 'compose', id: 'form' }, input, micBtn, sendBtn);
  const under = h('div', { class: 'under' });
  const drawerBody = h('div');
  const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON_PANEL = SVG('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M14.5 4.5v15"/>');
  const ICON_PIN = SVG('<path d="M9 4h6l-1 5 3 3v1.5H7V12l3-3z"/><path d="M12 13.5V20"/>');
  const pinBtn = h('button', { class: 'panel-pin', type: 'button', 'aria-pressed': 'false', html: ICON_PIN });
  const closeBtn = h('button', { class: 'mini panel-close', type: 'button', 'aria-label': 'Close the panel' }, 'Close');
  const drawer = h('aside', { class: 'drawer', id: 'drawer', 'aria-label': 'Chat panel' }, h('div', null, pinBtn, closeBtn, drawerBody));
  const hdTitle = h('b', { class: 'hd-title', hidden: true }, 'Everyone');
  const showBtn = h('button', { class: 'panel-show', type: 'button', title: 'Show the panel', 'aria-label': 'Show the panel', hidden: true, html: ICON_PANEL }, h('span', { class: 'new', hidden: true }));
  const tip = h('div', { class: 'panel-tip', role: 'status', hidden: true }, 'The panel folded away. The button on the right opens it.');
  const fileIn = h('input', { type: 'file', hidden: true, multiple: true });
  // the commands modules offer, shown as the owner types "/" at the start of the box (a module's own hint beside each)
  const cmdBox = h('div', { class: 'cmds', id: 'cmds', role: 'listbox', 'aria-label': 'Commands', hidden: true });
  el.append(rail, h('div', { class: 'talk' }, h('div', { class: 'row hd' }, grp, hdTitle, grpN, panelBtn, tip), showBtn, chatEl, chips, cmdBox, form, under, fileIn), drawer);

  // The panel shows when a chat opens and folds away 3 seconds later, unless it is pinned, the pointer is over it, focus is in it
  // or one of its pop-ups is open. On a narrow screen it stays a drawer that opens only from its button (nothing folds by itself, nothing is remembered).
  const narrow = () => { try { return matchMedia('(max-width: 860px)').matches; } catch { return false; } };
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };
  const FOLD_MS = 3000;
  let pinned = store.get('apd-chat-pin') === '1';
  let panelOpen = !narrow() && (pinned || store.get('apd-chat-panel') !== 'closed');
  let foldTimer = null; let tipTimer = null; let tipShown = false; let hasNew = false;
  const newDot = showBtn.querySelector('.new');
  const inUse = () => drawer.matches(':hover') || drawer.contains(document.activeElement) || !!document.querySelector('#modal:not([hidden])');
  const paintPanel = () => {
    drawer.classList.toggle('open', panelOpen); panelBtn.setAttribute('aria-pressed', String(panelOpen));
    showBtn.hidden = panelOpen || narrow(); if (panelOpen) { hasNew = false; tip.hidden = true; clearTimeout(tipTimer); }
    newDot.hidden = !hasNew;
    pinBtn.setAttribute('aria-pressed', String(pinned));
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
  // something new for the owner here: show the panel for a moment, or only mark the icon while he is typing
  const panelNews = () => {
    if (narrow() || !alive) return;
    if (panelOpen) { armFold(); return; }
    if (input.value.trim() && document.activeElement === input) { hasNew = true; paintPanel(); return; }
    setPanel(true, { keep: false });
  };
  setPanel(panelOpen, { keep: false });
  panelBtn.onclick = () => setPanel(!panelOpen);
  closeBtn.onclick = () => { setPanel(false); try { panelBtn.focus({ preventScroll: true }); } catch {} };
  showBtn.onclick = () => { setPanel(true); try { pinBtn.focus({ preventScroll: true }); } catch {} };
  pinBtn.onclick = () => { pinned = !pinned; store.set('apd-chat-pin', pinned ? '1' : '0'); if (pinned) { clearTimeout(foldTimer); store.set('apd-chat-panel', 'open'); } else armFold(); paintPanel(); };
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
  const avatarOf = (id, size = 's') => drawAvatar ? drawAvatar(ui.agent(id) || { id, name: agentName(id) }, size) : h('span', { class: 'av' }, initials(agentName(id)));
  const chatTitle = (c) => c.title || (c.members.length === 1 ? agentName(c.members[0]) : 'Chat');

  // ---------- rail
  const paintRail = () => {
    const row = (c, name, sub, cls = '') => h('button', { class: 'who-t' + (cls ? ' ' + cls : ''), type: 'button', title: name, 'aria-label': name, 'aria-current': c && chat && c.id === chat.id ? 'true' : null, 'data-c': c?.id, 'data-agent-id': c.members?.length === 1 ? c.members[0] : null, onclick: () => open(c.id) },
      cls.includes('rc') ? null : c.members?.length === 1 ? avatarOf(c.members[0]) : h('span', { class: 'av' + (c.kind === 'group' || c.everyone ? ' g' : '') }, initials(name)),
      h('span', { class: 'nm' }, name, sub ? h('small', null, sub) : null));
    // the starting rooms, then every group the owner made; a chat with one agent he made is under Recent
    const groups = [...chats.filter(c => PRESETS.some(p => p[0] === c.id)), ...chats.filter(c => !c.seeded && c.members.length > 1)];
    const agents = ui.state.agents.map(a => chats.find(c => c.id === 'dm-' + a.id) || { id: 'dm-' + a.id, members: [a.id], kind: 'direct', last: '' });
    const recent = chats.filter(c => !c.seeded && c.members.length <= 1).slice(0, 8);
    rail.replaceChildren(...[
      h('button', { class: 'who-t', type: 'button', title: 'New chat', 'aria-label': 'New chat', onclick: newChat }, h('span', { class: 'av g' }, '+'), h('span', { class: 'nm' }, 'New chat')),
      h('h6', null, 'Groups'), ...groups.map(c => row(c, chatTitle(c), previewText(c.last) || ui.plural(c.members.length, 'agent'))),
      h('h6', null, 'Agents'), ...agents.map(c => row(c, agentName(c.members[0]), railLine(c.last, ui.agent(c.members[0])?.role || ''))),
      recent.length ? h('h6', { class: 'rc' }, 'Recent') : null, ...recent.map(c => row(c, chatTitle(c), null, 'rc')),
      h('span', { class: 'grow' }),
      h('button', { class: 'who-t', type: 'button', title: 'Settings', 'aria-label': 'Settings', onclick: () => ui.go('settings') }, h('span', { class: 'av g' }, 'S'), h('span', { class: 'nm' }, 'Settings'))].filter(Boolean));
  };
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
    grpN.textContent = chat.members.length === 1 ? '1 agent' : `${chat.members.length} agents`;
  };
  grp.onchange = async () => {
    const v = grp.value; if (!chat || v === 'cur') return;
    const body = v === 'g:everyone' ? { everyone: true } : v.startsWith('g:') ? { members: PRESET_MEMBERS[v.slice(2)] } : { members: [v.slice(2)] };
    try { chat = await api(API + `chats/${chat.id}/members`, { method: 'PUT', body }); paintHeader(); paintChips(); paintUnder(); paintDrawer(); loadChats(); } catch (e) { toast(e.message, 'err'); }
  };

  // ---------- conversation
  const nearBottom = () => chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 120;
  const toBottom = () => { chatEl.scrollTop = chatEl.scrollHeight; };
  const paintMessages = () => {
    msgEls.clear(); offerEl = null;
    const els = messages.map(m => { const e = msgEl(m); msgEls.set(m.id, e); return e; });
    chatEl.replaceChildren(...(els.length ? els : [empty(chat?.members.length === 1 ? `Ask ${agentName(chat.members[0])} anything.` : 'Ask anything. The Manager answers and hands work to the right agent.')]), approvalsEl());
    if (queued) paintQueue();
    paintChips();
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
    const text = live ? liveText(cleanReply(streaming.get(m.id) ?? m.text), m.meta?.steps) : m.text;
    const wide = (m.cards || []).some(c => ['table', 'report', 'draft', 'progress', 'sources', 'answer-length'].includes(c.kind) || String(c.kind).includes('.'));
    // who wrote it (and who chose the searches, when another model did), from the record of the turn
    const searched = m.meta?.searcher && m.meta.searcher !== m.label ? m.meta.searcher : null;
    const whoText = agentName(m.agentId) + (m.label ? ' · ' + m.label : '') + (searched ? ' · searched with ' + searched : '') + (m.meta?.note ? ' · ' + m.meta.note : '');
    const who = h('span', { class: 'who', title: whoText }, avatarOf(m.agentId), h('span', { class: 'nm2' }, agentName(m.agentId), m.label ? [' · ', h('span', { class: 'mdl' }, searched ? 'written by ' + m.label : m.label)] : null, searched ? [' · ', h('span', { class: 'mdl' }, 'searched with ' + searched)] : null, m.meta?.note ? ' · ' + m.meta.note : null));
    const steps = (m.meta?.steps || []).filter(s => s.tool);
    const rec = live ? null : recordLine(m, agentName);
    const stepsEl = live ? (steps.length ? h('div', { class: 'steps' }, stepChips(steps, agentName, m.status).map(t => h('span', null, t))) : null) : rec ? h('div', { class: 'rec', 'data-record': '' }, rec) : null;
    const waitEl = live && m.meta?.wait ? h('span', { class: 'wait', 'data-wait': JSON.stringify(m.meta.wait) }, waitLine(m.meta.wait)) : null;
    const note = m.meta?.planNote ? h('div', { class: 'rec', 'data-plan-note': '' }, m.meta.planNote) : null;   // one quiet line: no plan, answered directly
    const notice = !live && m.meta?.notice ? h('div', { class: 'rec', 'data-model-notice': '' }, m.meta.notice) : null;   // one plain line: the door handed the ask to another model
    const missed = !live && m.meta?.missedNote ? h('div', { class: 'rec', 'data-missed-note': '' }, m.meta.missedNote) : null;   // the desk's own line: what was asked for and not made, and why
    const body = text ? mdc(text) : live ? h('div', { class: 'waiting' }, h('span', { class: 'typing' }, h('span'), h('span'), h('span')), waitEl) : null;
    const tagText = footTag(m);
    const foot = tagText ? pill(tagText, tagText === 'Offline' ? 'wait' : 'stop') : null;
    const speak = !live && text && window.apdVoice?.speak ? btn('Read aloud', { kind: 'ghost sm', onClick: () => window.apdVoice.speak(text) }) : null;
    const rate = !live && m.status === 'done' && !m.meta?.posted ? answerRating(m) : null;   // a welcome note or a module's own line is not rated
    return h('div', { class: 'msg it' + (wide ? ' wide' : '') + (hasTable(text) ? ' tbl' : ''), 'data-role': 'assistant', 'data-agent-id': m.agentId || '', 'data-status': m.status, dataset: { id: m.id } }, who, note, body, notice, missed, stepsEl, ...(m.cards || []).map(c => cardEl(c, m)), foot || speak || rate ? h('div', { class: 'foot' }, foot, h('span', { class: 'sub time', style: { fontSize: '11px' } }, fmt.time(m.at)), rate, speak) : null);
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
        case 'sources': return h('div', { class: 'card' }, h('h6', { style: { margin: '0 0 4px' } }, 'Sources'), h('ol', { style: { margin: 0, paddingLeft: '20px' } }, (c.items || []).map(s => h('li', null, s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title || hostOf(s.url)) : s.title))));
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
    return h('div', { class: 'approvals', style: { display: mine.length ? 'flex' : 'none', flexDirection: 'column', gap: '8px' } }, mine.map(a => h('div', { class: 'msg it wide' }, h('span', { class: 'who' }, `${agentName(a.agentId)} asks you`), ui.approvalCard(a))));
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
      h('button', { class: 'chip', type: 'button', 'data-start': 'hello', onclick: () => send('Hello') }, 'Say hello'),
      h('button', { class: 'chip main', type: 'button', 'data-start': 'models', onclick: () => ui.go('models') }, 'Select model / Add API'));
    chips.replaceChildren(...startersFor(chat, messages, { roleStarters }).map(c => h('button', { class: 'chip', type: 'button', onclick: () => send(chipText(c), { chip: true, needsBusiness: chipNeedsBusiness(c) }) }, chipText(c))));
  }
  paintChips();
  let prefillChip = null;   // a chip pressed on Home arrives as text in the box; sent unchanged, it is still that chip
  // Enter never stops a reply. While a reply is coming, Enter with text queues one message ("Waiting to send") that goes out by
  // itself the moment the turn ends, finished or stopped. Only a click on the visible Stop button stops a turn.
  let busy = false; let queued = null; let queueEl = null;
  const paintBtn = () => { const stopMode = !!chat?.running && !input.value.trim(); sendBtn.textContent = stopMode ? 'Stop' : queued && chat?.running ? 'Replace waiting' : chat?.running ? 'Send after' : 'Send'; sendBtn.classList.toggle('stop', stopMode); };
  const setRunning = (on) => { if (chat) chat.running = on; paintBtn(); if (!on && queued) setTimeout(flushQueue, 60); };
  input.addEventListener('input', paintBtn);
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
      h('div', { class: 'foot', style: { justifyContent: 'flex-end' } }, h('span', { style: { fontSize: '11px' } }, 'Waiting to send. It goes out when the reply above ends.'),
        h('button', { type: 'button', class: 'mini', style: { color: 'inherit' }, title: 'Remove the waiting message', onclick: () => { input.value = input.value || queued; queued = null; paintQueue(); paintBtn(); } }, 'Remove')));
    chatEl.insertBefore(queueEl, chatEl.querySelector(':scope > .approvals')); toBottom();
  };
  function queue(text) {
    if (queued) toast('The waiting message is replaced by the new one.');
    queued = text; input.value = ''; paintQueue(); paintBtn();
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
    busy = true; input.value = '';
    try { setRunning(true); await api(API + `chats/${chat.id}/send`, { body: { text, ...(chipOf || {}) } }); }
    catch (e) { if (e.status === 409) { busy = false; chat.running = true; queue(text); return; } setRunning(false); input.value = text; toast(e.message, 'err'); }
    finally { busy = false; paintBtn(); }
  }
  async function stop() { try { await api(API + `chats/${chat.id}/stop`, { method: 'POST' }); } catch (e) { toast(e.message, 'err'); } }
  const speaker = () => chat ? (chat.members.length === 1 ? chat.members[0] : 'coordinator') : 'coordinator';
  async function paintUnder() {
    const online = ui.state.settings.online !== false;
    const sec = ui.state.security || {};
    const until = sec.autoApproveUntil && new Date(sec.autoApproveUntil) > new Date() ? sec.autoApproveUntil : null;
    const mins = until ? Math.max(1, Math.round((new Date(until) - Date.now()) / 60000)) : 0;
    const net = h('button', { class: 'mini', id: 'net', type: 'button', title: 'Online or offline. Offline uses only models on this PC.', onclick: async () => { try { await ui.setOnline(!online); paintUnder(); } catch (e) { toast(e.message, 'err'); } } }, h('i', { class: 'dot' + (online ? ' on' : '') }), h('span', null, online ? 'Online' : 'Offline'));
    const mdl = h('button', { class: 'mini', id: 'mdl-pick', type: 'button', title: 'The model that will answer. Change it in Models.', onclick: () => ui.go('models') }, '…');
    const lvl = h('button', { class: 'mini', id: 'lvl-chip', type: 'button', title: 'Security level. Change it in Settings › Security.', onclick: () => ui.go('settings', 'security') }, cap(sec.level || 'open'));
    // Off: one small dialog says what is approved without asking and for how long, with Cancel in focus. On: one press ends it.
    const auto = h('button', { class: 'mini', id: 'auto', type: 'button', 'aria-pressed': String(!!until), title: until ? 'Auto-approve is on. Press to switch it off.' : 'Approve asks by itself for a while (never sending to a person, never spending over your limits)', onclick: async () => {
      const next = until ? 0 : await askAutoApprove();
      if (next == null) return;
      try { await ui.setAutoApprove(next); paintUnder(); toast(next ? AUTO_ON[next] : 'Auto-approve is off. The desk asks you again.', 'ok'); } catch (e) { toast(e.message, 'err'); }
    } }, until ? (mins > 60 ? 'Auto-approve · today' : `Auto-approve · ${mins} min`) : 'Auto-approve off');
    const attach = h('button', { class: 'mini', type: 'button', title: 'Add a file to this chat', onclick: () => fileIn.click() }, 'Attach');
    const add = h('a', { class: 'mini', id: 'mdl-add', href: '#/models', hidden: true, title: 'Pick a model, or add an API key, in Models' }, 'Select model / Add API');
    under.replaceChildren(net, mdl, add, lvl, auto, attach);
    try {
      const a = await api(`agents/${speaker()}`);
      const first = online ? (a.resolved?.chain || [])[0] : (a.resolved?.chain || []).find(c => c.provider === 'ollama' || String(c.provider).startsWith('lan:'));
      const pname = first ? (first.provider === 'router' ? first.name : PROVIDER_NAMES[first.provider]) || (String(first.provider).startsWith('lan:') ? 'LAN node' : first.provider) : null;
      const lastLabel = [...messages].reverse().find(m => m.role === 'assistant' && m.agentId === speaker() && m.label && m.status === 'done')?.label;
      mdl.textContent = !first ? 'No model set up' : first.model ? `${pname} · ${first.model}` : `${pname} · auto${lastLabel ? ' (last: ' + lastLabel.replace(/^.*? · /, '') + ')' : ''}`;
      // no keyed or local model: the way to one stays in reach (before the first exchange it is the main button above the box)
      const own = (a.resolved?.whenOnline || a.resolved?.chain || []).some(c => !['router', 'ollama'].includes(c.provider) || (c.provider === 'ollama' && c.model)) || !!ui.state.settings['ollama.model'];
      add.hidden = own || deskStarted === false;
    } catch { mdl.textContent = 'Models'; }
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
    const memberPills = chat.members.map(id => h('span', { class: 'pill' }, agentName(id)));
    const tasks = h('div'); const outputs = h('div');
    const files = uniqueOutputs(messages).slice(0, 8);
    const seen = seenOutputs.get(chat.id); const keys = files.map(f => f.path || f.name);
    seenOutputs.set(chat.id, new Set(keys)); if (seen && keys.some(k => !seen.has(k))) panelNews();
    outputs.replaceChildren(...(files.length ? files.map(f => line(f.name || baseName(f.path), `${m_name(f.by)} · ${fmt.when(f.at)}`, btn('Open', { kind: 'ghost sm', onClick: () => { openFile(f.path); } }))) : [h('p', { class: 'sub' }, 'Files made in this chat show here.')]));
    drawerMark = typeof ui.savedMark === 'function' ? ui.savedMark() : null;   // the tick with "Saved" for this chat's own options
    const swarm = ui.seg(['1', '5', '20', '50'], Math.max(0, ['1', '5', '20', '50'].indexOf(String(chat.settings.swarm || 5))), (v) => saveSettings({ swarm: Number(v) }));
    // how many parts are read at once is Research's own setting: said only as Research reports it
    const swarmWhy = h('span', null, 'Parts a big research job is split into.');
    api('m/research/swarm-size').then((r) => { if (Number(r?.atOnce) > 0) swarmWhy.textContent = `Parts a big research job is split into. Up to ${r.atOnce} are read at once.`; }).catch(() => {});
    drawerBody.replaceChildren(...[
      h('div', { style: { textAlign: 'center', padding: '6px 0' } }, h('span', { class: 'av big', style: { margin: '0 auto 6px' } }, initials(name)), h('b', null, name)),
      h('div', { class: 'chips', style: { justifyContent: 'center', margin: '4px 0' } }, memberPills),
      h('h6', { style: { marginLeft: 0 } }, 'Suggested'),
      line('Create a schedule', 'Run this on a timetable', btn('Add', { kind: 'ghost sm', onClick: () => panelPrefix('routine') })),
      line('Turn into a task', 'Keeps working after you leave', btn('Add', { kind: 'ghost sm', onClick: panelTask })),
      chat.id === 'everyone' ? h('p', { class: 'sub', 'data-everyone': '' }, EVERYONE_LINE) : line('Add an agent', 'Or change who is in this chat', btn('Add', { kind: 'ghost sm', onClick: editMembers })),
      h('h6', { style: { marginLeft: 0 } }, 'Background tasks'), tasks,
      h('h6', { style: { marginLeft: 0 } }, 'Outputs'), outputs,
      h('h6', { style: { marginLeft: 0 } }, 'This chat', drawerMark ? [' ', drawerMark] : null),
      line('Deep research in chat', 'A question that needs facts is searched and read here, part by part', sw(chat.settings.deepResearch !== false, 'Deep research in chat', (v) => saveSettings({ deepResearch: v }))),
      chat.members.length > 1 ? h('div', { class: 'who-answers' }, line('Who answers', 'Everyone answering takes more model calls and is slower on free models.'), whoPick()) : null,
      line('Swarm size', swarmWhy, swarm),
      line('Remember this chat', 'Agents may learn from it', sw(chat.settings.remember !== false, 'Remember this chat', (v) => saveSettings({ remember: v }))),
      h('div', { class: 'row', style: { marginTop: '8px' } }, btn('Rename', { kind: 'ghost sm', onClick: rename }), btn(chat.seeded ? 'Clear messages' : 'Delete chat', { kind: 'ghost sm', onClick: remove }))].filter(Boolean));
    try {
      const j = await api('jobs?limit=60');
      const mine = j.jobs.filter(x => x.chatId === chat.id && ['running', 'waiting'].includes(x.status)).concat(j.jobs.filter(x => x.chatId === chat.id && !['running', 'waiting'].includes(x.status)).slice(0, 3));
      tasks.replaceChildren(...(mine.length ? mine.map(x => line(x.title, `${m_name(x.agentId)}${x.detail ? ' · ' + x.detail : ''}`, pill(x.status === 'running' ? fmt.pct(x.progress) : (STATUS[x.status] || [x.status])[0], (STATUS[x.status] || [])[1] || ''))) : [h('p', { class: 'sub' }, 'Nothing running for this chat.')]));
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
  function prefill(t) { input.value = t; input.focus(); paintBtn(); }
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
    chat = r.chat; messages = r.messages; streaming.clear();
    try { localStorage.setItem('apd-chat', chat.id); } catch {}
    if (location.hash !== '#/chat/' + encodeURIComponent(chat.id)) history.replaceState(null, '', '#/chat/' + encodeURIComponent(chat.id));
    setRunning(!!chat.running);
    paintRail(); paintHeader(); paintMessages(); paintDrawer(); paintUnder();
    if (!narrow() && !panelOpen && store.get('apd-chat-panel') !== 'closed') setPanel(true, { keep: false });
    if (await loadRenderers()) paintMessages();
  }

  // ---------- live events
  let chatsTimer = null; let groupLive = false;
  ui.on('chat', (d) => {
    if (!d || !alive) return;
    if (d.type === 'chats') { clearTimeout(chatsTimer); chatsTimer = setTimeout(loadChats, 300); return; }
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
  ui.on('approval', () => setTimeout(() => { if (!alive) return; const old = chatEl.querySelector(':scope > .approvals'); if (old) old.replaceWith(approvalsEl()); if (messages.some(m => (m.cards || []).some(c => c.kind === 'draft'))) repaintSoon(); }, 250));
  let jobTimer = null;
  ui.on('job', (j) => { if (chat && j?.chatId === chat.id) { if (j.id != null && jobSeen.get(j.id) !== j.status) { jobSeen.set(j.id, j.status); panelNews(); } clearTimeout(jobTimer); jobTimer = setTimeout(paintDrawer, 400); } });
  ui.on('agents', () => setTimeout(() => { if (alive) { paintRail(); paintHeader(); paintUnder(); } }, 300));
  ui.on('security', () => setTimeout(paintUnder, 50));
  ui.on('settings', () => setTimeout(paintUnder, 50));
  ui.on('panic', (st) => { if (st?.halted) setRunning(false); });

  await loadChats();
  await open(curId);
  let pre = null; try { pre = sessionStorage.getItem('apd-prefill'); sessionStorage.removeItem('apd-prefill'); prefillChip = JSON.parse(sessionStorage.getItem('apd-prefill-chip') || 'null'); sessionStorage.removeItem('apd-prefill-chip'); } catch {}
  if (pre) prefill(pre); else input.focus();
}

function initials(name) { return String(name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); }
function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
function baseName(p) { return String(p || '').split(/[\\/]/).pop(); }
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } }
/** Did this reply use a search or a page (or run as research)? Only then is there research to rate. */
function usedResearch(m) { return !!m?.meta?.research || (m?.meta?.steps || []).some(st => st && st.status === 'done' && /^(?:web_search|web_read|find|knowledge_search|research_\w+|browser_\w+)$/.test(st.tool || '')); }
