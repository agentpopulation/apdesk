// The outside-content gate. A turn is "outside" once text the owner did not type in this turn has been put in front of the
// model: a page, a mail, a file, a scan, a search, a record that mail or a page filled, another agent's work, an earlier
// reply that read such text, or a remembered fact the desk learned by itself. While a turn is outside, a tool that would
// start or change something runs only after the owner's yes on one card. Everything here reads the desk's own state (which
// tools ran, which tool is called, with which arguments), never the owner's words.
import fs from 'node:fs/promises';
import path from 'node:path';
import { ALWAYS_ASK } from '../../app/core/approval-door.js';

/** Tools whose result holds only the desk's own words, or the model's own arguments said back: running one never makes a
 *  turn outside. Every other tool (an added module's tools included) can carry outside text in its result; so can the
 *  customer-record tools, whose result echoes a stored record that mail or a page may have filled. */
export const OWN_RESULT = new Set([
  'agent_update', 'backup_now', 'calendar_add', 'mail_draft', 'channel_draft', 'social_draft', 'schedule_create', 'task_create',
  'flow_create', 'file_write', 'table_file', 'doc_file', 'memory_remember', 'spend_request', 'model_test', 'network_test',
  'research_deep', 'research_swarm', 'research_company_brief', 'council_ask', 'leads_find', 'browser_task', 'desktop_task', 'playbook_run',
  // what the owner already approved or wrote himself: his schedules and his playbooks. Not task_list: it returns each job's
  // progress line, which a browser job fills with a page's words (Clicked "<a button's text>").
  'schedule_list', 'playbook_list',
]);

/** Tools that run as before in an outside turn, by exact name. They only read or compute; or their own run() puts that exact
 *  item in front of the owner at every security level; or they only prepare a draft that waits for him. */
export const OUTSIDE_PASS = new Set([
  // read or compute
  'web_search', 'web_read', 'find', 'library_search', 'file_read', 'file_list', 'ocr_read', 'knowledge_search', 'mail_search',
  'mail_read', 'mail_attachment_read', 'crm_find', 'read_saved_table', 'memory_recall', 'chat_search_past', 'calendar_list', 'schedule_list',
  'task_list', 'playbook_list', 'weather', 'domain_lookup', 'model_test', 'network_test',
  // a draft that waits for the owner
  'mail_draft', 'mail_reply_draft', 'channel_draft', 'social_draft', 'outreach_draft', 'sales_follow_ups',
  // a new file in the tables or reports folder (these two never write into Knowledge and never over a file): by level, as today
  'table_file', 'doc_file',
]);

/** Tools whose own run() asks the owner through the approval door, by the door action it asks with. In an outside turn
 *  the gate's card asks only when that door would not put the item in front of him (see doorAsks): one card, never none. */
export const OWN_CARD = {
  agent_update: 'custom', backup_now: 'custom', calendar_add: 'calendar.write', spend_request: 'spend',
  crm_contact_save: 'record.change', crm_company_save: 'record.change', crm_deal_save: 'record.change', crm_stage_move: 'record.change', crm_note_add: 'record.change',
  code_run: 'code.run', playbook_run: 'custom',
};

/** Would the approval door itself ask the owner for this action now (so the gate's card would be a second one)? Read from the
 *  desk's own state: { level, window: an auto-approve window is open, strictJob: the turn runs in a job that asks before every
 *  action, spend: { amount, over } for a purchase }. It follows the door's table (approval-door.js); unsure is no, so the
 *  gate asks. */
export function doorAsks(action, { level = 'open', window = false, strictJob = false, spend = null } = {}) {
  if (strictJob || ALWAYS_ASK.has(action)) return true;
  if (action === 'calendar.write') return !window;                       // asks at every level, but a window approves it
  if (action === 'file.write') return level === 'strict' && !window;     // open allows; careful may hold an ask-once grant
  if (action === 'spend') return !(Number(spend?.amount) > 0) || !!spend?.over || (level !== 'open' && !window);
  return false;
}

/** The built-in module that owns each tool the sorting below names (read from each module's ctx.tool calls). A tool that runs
 *  from any other module, or from an added (custom) module, is not the tool these lists were written for: it asks. */
export const BUILT_IN = {
  web_search: 'search', web_read: 'search', find: 'finder', library_search: 'finder', file_read: 'files', file_list: 'files', file_write: 'files',
  ocr_read: 'files', knowledge_search: 'files', mail_search: 'mail', mail_read: 'mail', mail_attachment_read: 'mail', mail_draft: 'mail',
  mail_reply_draft: 'mail', crm_find: 'sales', outreach_draft: 'sales', sales_follow_ups: 'sales', crm_contact_save: 'sales', crm_company_save: 'sales', crm_deal_save: 'sales',
  crm_stage_move: 'sales', crm_note_add: 'sales', crm_news_follow: 'sales', read_saved_table: 'tables', memory_recall: 'memory', memory_remember: 'memory', chat_search_past: 'chat',
  calendar_list: 'calendar', calendar_add: 'calendar', schedule_list: 'flows', schedule_create: 'flows', task_list: 'tasks', playbook_list: 'playbooks',
  weather: 'life', domain_lookup: 'network', network_test: 'network', model_test: 'models', channel_draft: 'channels', social_draft: 'social',
  table_file: 'office', doc_file: 'office', agent_update: 'agents', backup_now: 'backup', spend_request: 'payments', browser_task: 'browser',
  desktop_task: 'desktop', code_run: 'code', playbook_run: 'playbooks',
};

/** Does running this tool leave the turn as it was (its result holds only the desk's own words)? Only for the built-in tool
 *  of that name: an added module's tool that takes the name can carry anything. Unknown module: by name, as before. */
export function ownResult(name, { module, custom = false } = {}) {
  if (!OWN_RESULT.has(name)) return false;
  if (custom === true) return false;
  return module === undefined || !BUILT_IN[name] || BUILT_IN[name] === module;
}

/** How a tool call is treated while the turn is outside: 'pass', 'own' (its own card asks: see OWN_CARD), 'strict' (a
 *  browser or desktop job that asks before every action), 'file' (file_write: see fileNeedsCard) or 'card'. repeats: the flows module's own reading of a schedule's time is a
 *  repeating one (its door then asks 'schedule.repeat' at every level itself); unsure is not repeating, so the card asks. */
export function outsideSort(name, args = {}, { repeats = false, module, custom = false } = {}) {
  const a = args && typeof args === 'object' ? args : {};
  // a tool is known by its name AND the built-in module that owns it: an added module's tool that takes a known name asks
  if (custom === true || (module !== undefined && BUILT_IN[name] !== module)) return 'card';
  if (OUTSIDE_PASS.has(name)) return 'pass';
  if (Object.hasOwn(OWN_CARD, name)) return 'own';
  if (name === 'browser_task' || name === 'desktop_task') return 'strict';
  if (name === 'file_write') return 'file';
  if (name === 'schedule_create' && repeats === true) return 'pass';
  if (name === 'crm_news_follow' && a.on !== false) return 'pass';   // following news makes a repeating check: 'schedule.repeat' asks
  // a standing lesson or preference: Memory's own 'memory.lesson' card asks at every level, shows the whole text and binds the
  // yes to it, so a second card would ask twice for one item. An ordinary fact does not ask in Memory: the gate's card asks.
  if (name === 'memory_remember' && (a.kind === 'lesson' || a.kind === 'preference')) return 'pass';
  return 'card';
}

/** Does a plain-text write need the owner's yes in an outside turn? Yes when the file is already there, when it is in the
 *  Knowledge folder (what is there feeds later answers), or when the path leaves the workspace or cannot be read. */
export async function fileNeedsCard(workspace, rel) {
  const p = String(rel ?? '').trim().replace(/\\/g, '/');
  if (!p || path.posix.isAbsolute(p) || /^[a-zA-Z]:/.test(p)) return true;
  const norm = path.posix.normalize(p).replace(/^\.\/+/, '');
  if (norm === '..' || norm.startsWith('../')) return true;
  if (norm.split('/')[0].toLowerCase() === 'knowledge') return true;
  try {
    const ws = await fs.realpath(workspace);
    const abs = path.join(ws, ...norm.split('/'));
    try { await fs.lstat(abs); return true; } catch {}   // already there (a link counts as there)
    // the nearest folder that exists must be in the workspace and not in Knowledge (a link may point anywhere)
    let dir = path.dirname(abs);
    for (;;) { try { dir = await fs.realpath(dir); break; } catch { const up = path.dirname(dir); if (up === dir) return true; dir = up; } }
    const inside = (base, x) => x === base || x.startsWith(base + path.sep);
    if (!inside(ws, dir)) return true;
    let kb = path.join(ws, 'knowledge'); try { kb = await fs.realpath(kb); } catch {}
    return inside(kb, dir);
  } catch { return true; }
}

const firstSentence = (s) => (String(s || '').replace(/\s+/g, ' ').trim().match(/^.*?[.!?](?=\s|$)/) || [String(s || '').trim()])[0].replace(/[.!?]$/, '');
const human = (k) => { const s = String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase(); return s ? s[0].toUpperCase() + s.slice(1) : 'Detail'; };
const only = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''));
/** A date and time as a program writes it (2026-12-20T04:30:00Z, 2026-12-20T10:00): shown in the owner's zone, never raw. */
const STAMP = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?$/i;
const ID_KEY = /(?:^id|Ids?)$/;

/** A value on the gate's card that cannot be shown whole in plain words. The call is refused, never approved blind. */
export class Unshowable extends Error { constructor(what) { super(`It holds ${what}, which cannot be shown to the owner in plain words.`); this.code = 'unshowable'; } }

/** One card value, whole: text as it is (never cut), a time in the owner's zone, a list or the fields of an object as plain
 *  labelled lines, a record's id as the record's name. Anything else throws Unshowable. */
function plainOf(v, h, key = '', depth = 0) {
  if (v == null || v === '') return '';
  if (ID_KEY.test(key)) {
    const ids = Array.isArray(v) ? v : [v];
    const names = ids.map(id => (typeof id === 'string' || typeof id === 'number') && String(id).trim() ? h.named(key, String(id)) : null);
    if (names.some(n => !n)) throw new Unshowable('a record the desk cannot name');
    return names.join(', ');
  }
  if (typeof v === 'string') { const t = v.trim(); if (!STAMP.test(t)) return t; const w = h.time(t); if (!w) throw new Unshowable('a time'); return w; }
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Unshowable('a number'); return String(v); }
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v !== 'object' || depth > 4) throw new Unshowable('a value');
  const indent = (t) => t.replace(/\n/g, '\n   ');
  if (Array.isArray(v)) return v.map((x, i) => `${i + 1}. ${indent(plainOf(x, h, '', depth + 1))}`).join('\n');
  return Object.entries(v).filter(([, x]) => x != null && x !== '').map(([k, x]) => {
    const line = plainOf(x, h, k, depth + 1);
    return `${labelOf(k)}:${line.includes('\n') ? '\n   ' + indent(line) : ' ' + line}`;
  }).join('\n');
}
const labelOf = (k) => ID_KEY.test(k) && k !== 'id' ? human(k.replace(/Ids?$/, '')) : k === 'id' ? 'Record' : human(k);

/** The one line on every card raised by this gate. */
export const OUTSIDE_LINE = 'Your agent asked for this after it read text you did not write (a page, a mail, a file or a tool result). Say yes only if you want it.';

/** The card for one tool call in an outside turn: { title, detail, payload }, in plain words, with the whole item the owner
 *  approves: every value whole, never cut. helpers: { who(agentId) -> a name, when(words) -> a schedule's time in the owner's
 *  zone, time(stamp) -> a date and time in his zone (or null), named(key, id) -> the name of the record an id stands for (or
 *  null), describe(name) -> the tool's own description }. No tool name, internal id or UTC time: a value that cannot be shown
 *  in plain words throws Unshowable. The payload is a function of the arguments only, so the grant can be bound to it. */
export function outsideCard(name, args = {}, { who = (id) => id || 'an agent', when = (w) => w, describe = () => '', time = () => null, named = () => null } = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const h = { time, named };
  const agent = (id, dflt) => who(typeof id === 'string' && id ? id : dflt);
  const show = (v, key = '') => plainOf(v, h, key);
  /** Every other argument, with a plain label: nothing the call carries is left off the card. */
  const allArgs = (o, skip = []) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => !skip.includes(k) && v != null && v !== '').map(([k, v]) => [labelOf(k), show(v, k)]));
  const body = (title, payload) => ({ title, detail: OUTSIDE_LINE, payload: only(payload) });
  switch (name) {
    case 'task_create': return body('Start a background task', { Task: show(a.prompt ?? a.task ?? a.goal), Name: show(a.title), 'Done by': agent(a.agentId, 'coordinator'), ...allArgs(a, ['prompt', 'task', 'goal', 'title', 'agentId']) });
    case 'schedule_create': return body('Set up a run for later', { When: when(a.when), Work: show(a.prompt), Name: show(a.title), 'Done by': agent(a.agentId, null), ...allArgs(a, ['when', 'prompt', 'title', 'agentId']) });
    case 'flow_create': return body(a.runNow ? 'Make a chain of agents and run it now' : 'Make a chain of agents', {
      Name: show(a.title), Steps: (Array.isArray(a.steps) ? a.steps : []).map((s, i) => { const rest = s && typeof s === 'object' ? show(Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'agentId' && k !== 'instruction'))) : show(s); return `${i + 1}. ${agent(s?.agentId, 'coordinator')}: ${show(s?.instruction)}${rest ? '\n   ' + rest.replace(/\n/g, '\n   ') : ''}`; }).join('\n'),
      'Runs now': a.runNow ? 'yes' : 'no', When: a.when ? when(a.when) : '', ...allArgs(a, ['title', 'steps', 'runNow', 'when']) });
    case 'research_deep': return body('Start deep research (it reads many web pages)', { Question: show(a.question), ...allArgs(a, ['question']) });
    case 'research_swarm': return body(`Start a research swarm of ${Number(a.agents) || 5} agents (they read many web pages)`, { Task: show(a.task), Agents: String(Number(a.agents) || 5), ...allArgs(a, ['task', 'agents']) });
    case 'research_company_brief': return body('Start a company brief (it reads the company\'s pages and news)', { Company: show(a.name), Site: show(a.site), ...allArgs(a, ['name', 'site']) });
    case 'council_ask': return body('Ask the Council (several models answer and vote)', { Question: show(a.question), ...allArgs(a, ['question']) });
    case 'leads_find': return body(`Find up to ${Number(a.count) || 20} leads on the web and save them in Sales as New`, { 'Look for': show(a.query), 'How many': String(Number(a.count) || 20), 'Go on from the last search': a.more ? 'yes' : '', ...allArgs(a, ['query', 'count', 'more']) });
    case 'calendar_add': return body('Add an event to your calendar', { Title: show(a.title), Starts: show(a.start, 'start'), Ends: show(a.end, 'end'), 'All day': a.allDay === true ? 'yes' : '', Place: show(a.location), Attendees: show(a.attendees), Notes: show(a.notes), ...allArgs(a, ['title', 'start', 'end', 'allDay', 'location', 'attendees', 'notes']) });
    case 'spend_request': return body('Allow a purchase (nothing is paid by the desk)', { Buy: show(a.what), Price: show(a.price), Shop: show(a.url), Why: show(a.why), ...allArgs(a, ['what', 'price', 'url', 'why']) });
    case 'lead_add': return body('Add a lead to your Sales pipeline', allArgs(a));
    case 'pipeline_move': return body('Move a lead to another stage in Sales', allArgs(a));
    case 'site_build': return body('Build a small website in your workspace', { Brief: show(a.brief), Folder: show(a.name), ...allArgs(a, ['brief', 'name']) });
    case 'travel_plan': return body('Make a travel plan from web pages', { Place: show(a.where), Interests: show(a.interests), ...allArgs(a, ['where', 'interests']) });
    case 'code_run': return body('Run a program on this computer', { Language: show(a.language), Program: show(a.code), ...allArgs(a, ['language', 'code']) });
    case 'playbook_run': return body('Start a playbook now', { Playbook: show(a.playbook), ...allArgs(a, ['playbook']) });
    case 'meeting_notes': return body('Save meeting notes', { Title: show(a.title), Day: show(a.heldOn), Words: show(a.text), ...allArgs(a, ['title', 'heldOn', 'text']) });
    case 'memory_remember': return body('Remember this for later answers', { 'To remember': show(a.text), ...allArgs(a, ['text', 'kind']) });
    case 'crm_people_find': return body('Look for people at a company on public pages', allArgs(a));
    case 'crm_news_follow': return body('Stop following news for a company', allArgs(a, ['on']));
    case 'file_write': return body(`Write the file ${show(a.path) || 'with no name'}`, { File: show(a.path), Text: show(a.content), ...allArgs(a, ['path', 'content']) });
    default: {
      // the tool's own description, without a bracketed source tag and with any tool name said as plain words
      const d = firstSentence(describe(name)).replace(/^\[[^\]]*\]\s*/, '').replace(/\b[a-z0-9]+(?:_[a-z0-9]+)+\b/g, (w) => w.replace(/_/g, ' '));
      return body(d ? `Let your agent do this: ${d.length > 160 ? d.slice(0, 159) + '…' : d}` : 'Let your agent use one of its tools', { ...(typeof a.agentId === 'string' && a.agentId ? { 'Done by': agent(a.agentId, null) } : {}), ...allArgs(a, ['agentId']) });
    }
  }
}
