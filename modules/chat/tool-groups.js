// Which tools a chat turn is offered. The model chooses: the turn's planning call picks groups of tools from a short catalogue
// built from the desk's own tool registry, and the main call can ask for another group with one small tool (MORE_TOOL).
// Nothing here reads the owner's words. A role with few tools is offered all of them.

/** A role with this many tools or fewer is offered all of them, with no grouping. Measured 4 Dec 2026: the agent's own
 *  instructions are about 3,800 to 4,400 characters and a tool is about 400 to 1,500, so eight tools keep a plain ask near
 *  8,000 characters in all. */
export const SMALL_ROLE = 8;
/** The one tool always offered beside the chosen groups: the model asks for another group with it. */
export const MORE_TOOL = 'more_tools';

/** The groups, in the order the model sees them: the owner's own data first, the web after. Each module's tools fall in one
 *  group; a tool of a module not named here falls in a group named after its module. line: for the planning call;
 *  short: a few words for the main call's line about the other groups; label: how the record names it in plain words. */
export const GROUPS = [
  { name: 'files', modules: ['files', 'office', 'tables', 'finder', 'code', 'studio'], label: 'his files',
    line: 'the owner\'s own files on this PC: open, read, list or write a file or folder (a file name or path he gives, like inbox/note.txt, is his file), his Knowledge files, text in a picture; make a table file (Excel) or a document (Word, PDF)',
    short: 'his files on this PC, table files and documents' },
  { name: 'records', modules: ['sales'], label: 'his customers and contacts',
    line: 'his customers in this desk\'s CRM: find or read his contacts, companies and deals (who, how much, when they close), add or change a contact or a company, a note on one, people at a company, news about a company, follow-up drafts for leads with no reply (nothing is sent without his yes)',
    short: 'his customers, contacts, companies, reading his deals, follow-ups' },
  // the Sales module's tools are too many for one turn (12 tools, 11,063 characters on 4 Dec 2026): this fixed map takes its
  // deal, pipeline, lead and outreach tools into a group of their own
  { name: 'deals', tools: ['crm_deal_save', 'crm_stage_move', 'pipeline_move', 'leads_find', 'lead_add', 'outreach_draft'], label: 'his deals, leads and outreach',
    line: 'his sales work in this desk: add or change a deal, move a deal or a lead to another stage, find new leads, add a lead to the pipeline, write outreach drafts (nothing is sent without his yes)',
    short: 'his deals and their stages, new leads, outreach drafts' },
  { name: 'mail', modules: ['mail', 'channels', 'social'], label: 'his mail and messages',
    line: 'his mail and messages: read his inbox and attachments, write drafts or replies (nothing is sent without his yes)',
    short: 'his mail and message drafts' },
  { name: 'calendar', modules: ['calendar'], label: 'his calendar', line: 'his calendar: see or add events', short: 'his calendar' },
  { name: 'later', modules: ['tasks', 'flows', 'playbooks'], label: 'background work and schedules',
    line: 'work that runs later or in the background: a background task, a run at a time he names, a chain of steps, a saved playbook, and their lists',
    short: 'background tasks, schedules, chains of steps, playbooks' },
  { name: 'memory', modules: ['memory'], label: 'what the desk remembers', line: 'what the desk remembers: recall, or keep a note, a preference or a lesson', short: 'what the desk remembers' },
  { name: 'web', modules: ['search', 'research', 'browser', 'life'], label: 'the web',
    line: 'the web, only for facts from outside his desk: search, read web pages, deep research, research a company, a browser task on a site, a travel plan',
    short: 'web search, web pages, research, a browser' },
  { name: 'desktop', modules: ['desktop'], label: 'a program on this PC',
    line: 'a program already open on this PC (a spreadsheet, an invoicing program): an agent uses its one window for one goal, after the owner allows it at the desk',
    short: 'a program on this PC' },
  { name: 'desk', modules: ['models', 'agents', 'backup', 'council', 'meetings', 'network', 'connect'], label: 'the desk itself',
    line: 'the desk itself: test a model, change an agent, back up, ask the Council of models, notes from a meeting, network checks, outside connections',
    short: 'models, agents, backup, the Council, meeting notes' },
  { name: 'money', modules: ['payments'], label: 'spending', line: 'a request to spend money (always on his yes)', short: 'a request to spend money' },
];
const BY_MODULE = new Map(GROUPS.flatMap(g => (g.modules || []).map(m => [m, g])));
const BY_TOOL = new Map(GROUPS.flatMap(g => (g.tools || []).map(n => [n, g])));

/** The group a tool falls in: its name. A tool named in a group's own list goes there; any other by its module. */
export function groupOf(tool) { const named = BY_TOOL.get(String(tool?.name || '')); if (named) return named.name; const m = String(tool?.module || 'other'); return BY_MODULE.get(m)?.name || m.replace(/[^a-z0-9-]/gi, '').toLowerCase() || 'other'; }

/** The catalogue for this turn's tools: [{ name, line, short, label, tools: [names] }], only groups that hold one of them.
 *  moduleName(id): the plain name of an added module, from the desk's module list. */
export function catalogue(tools = [], moduleName = () => '') {
  const out = new Map();
  for (const t of tools) {
    const name = groupOf(t);
    if (!out.has(name)) {
      const g = GROUPS.find(x => x.name === name);
      const plainName = String(moduleName(t.module) || t.module || name).replace(/\s+/g, ' ').trim().slice(0, 60);
      out.set(name, g ? { name, line: g.line, short: g.short, label: g.label, tools: [] }
        : { name, line: `tools of the ${plainName} module`, short: `the ${plainName} module`, label: `the ${plainName} module`, tools: [] });
    }
    out.get(name).tools.push(t.name);
  }
  const order = (n) => { const i = GROUPS.findIndex(g => g.name === n); return i < 0 ? GROUPS.length : i; };
  return [...out.values()].sort((a, b) => order(a.name) - order(b.name));
}

/** The planning call's lines about the groups (a few hundred characters). */
export function catalogueLines(cat = []) { return cat.map(g => `  ${g.name}: ${g.line}`).join('\n'); }

/** The groups a plan chose, cleaned against the catalogue: an array (maybe empty), or null when the plan said nothing usable. */
export function chosenGroups(plan, cat = []) {
  if (!plan || !Array.isArray(plan.groups)) return null;
  const known = new Set(cat.map(g => g.name));
  const picked = [...new Set(plan.groups.map(g => String(g ?? '').trim().toLowerCase()).filter(Boolean))];
  const ok = picked.filter(g => known.has(g));
  return picked.length && !ok.length ? null : ok;   // only names that are not groups: nothing usable
}

/** The always-offered tool, for the groups not yet open. */
export function moreToolDef(closed = []) {
  return { name: MORE_TOOL, description: 'Ask for another kind of tool for this turn when the ask needs one you do not have. Its tools come in your next step.',
    parameters: { type: 'object', properties: { group: { type: 'string', enum: closed.map(g => g.name), description: 'Which kind of tool.' } }, required: ['group'] } };
}

/** The main call's line about the groups not offered yet, in a few words each. */
export function othersLine(closed = []) {
  if (!closed.length) return '';
  return `Other kinds of tools, not offered yet: ${closed.map(g => `${g.name} (${g.short})`).join('; ')}. When the ask needs one, call ${MORE_TOOL} with its name; the owner's own files and records are in this desk, not on the web.`;
}
