// Agents and Skills: hire and retire agents, per-agent skills (short instruction packs) and which Coordinator tools each may use.
// Profile fields (name, personality, instructions) are saved through the core route PATCH /api/agents/:id.
import fs from 'node:fs';
import path from 'node:path';
import { SEED } from '../../app/core/agents.js';
import { ADVISORS, WELCOME, PROFILES, roleWelcome } from './advisors.js';
import { HIRE_ROLES, hireRole, roleOf, ownName, agentLine, storedName } from './ui-roles.js';
import { FORMAT, VERSION, cleanAgentFile, agentFileText, findingsOf } from './agent-file.js';
import { skillDraftRoutes } from './skill-draft.js';

// The desk's own agents besides the Manager (id coordinator). Retiring one keeps its profile here so one click hires it back
// as it was. The advisor roles (ids co-founder, product-lead, ai-officer, sales-lead) are built in too, but start off the
// team: the first three are hired from the hire box by role; "sales-lead" is folded into the Sales expert and offered no
// more, though one already hired or retired keeps working and coming back.
const BUILT_IN = [...SEED.filter(a => a.id !== 'coordinator'), ...ADVISORS];
const STARTING = SEED.map(a => a.id);

export async function activate(ctx) {
  const DATA = JSON.parse(fs.readFileSync(path.join(ctx.dir, 'skills.json'), 'utf8'));
  const custom = () => ctx.kv.get('customSkills', []) || [];
  const allSkills = () => [...DATA.skills, ...custom()];
  const skillIdsOf = (a) => Array.isArray(a?.meta?.skills) ? a.meta.skills : (DATA.defaults[a?.id] || []);
  const toolsOff = (a) => Array.isArray(a?.meta?.toolsOff) ? a.meta.toolsOff : [];
  // an agent from a file keeps an allow list too: a tool registered after the import stays off until the owner ticks it
  // one added from a file before the allow list was kept holds every tool until the owner ticks them on its page
  const toolsToTick = (a) => !!a?.meta?.fromFile && !Array.isArray(a?.meta?.toolsOn);
  const toolsOn = (a) => Array.isArray(a?.meta?.toolsOn) ? new Set(a.meta.toolsOn) : toolsToTick(a) ? new Set() : null;
  const toolAllowed = (a) => { const off = new Set(toolsOff(a)); const on = toolsOn(a); return (n) => !off.has(n) && (!on || on.has(n)); };
  const noAgent = (res) => ctx.json(res, { error: 'There is no such agent.' }, 404);
  const ownerOnly = (res) => ctx.json(res, { error: 'Only the owner at this desk can change what agents may do.' }, 403);
  const moduleName = (id) => ctx.modules.list().find(m => m.id === id)?.name || id;
  /** Why a role cannot be hired now (its module is off), in plain words; null when it can. */
  const blocked = (r) => r.module && !ctx.modules.isOn(r.module) ? `Switch on ${moduleName(r.module)} in Settings › Modules first. The ${r.label} needs it.` : null;

  const api = {
    /** Skills switched on for an agent, read fresh each call. */
    skillsFor(agentId) { const a = ctx.agents.get(agentId); if (!a) return []; const on = new Set(skillIdsOf(a)); return allSkills().filter(s => on.has(s.id)).map(s => ({ id: s.id, title: s.title, body: s.body })); },
    /** Coordinator tool names this agent may use: every registered tool except the ones the owner switched off (an agent from a file: only the ones on its allow list). */
    toolsFor(agentId) { const a = ctx.agents.get(agentId); return ctx.modules.tools().map(t => t.name).filter(toolAllowed(a)); },
    catalog: () => ({ skills: allSkills(), packs: DATA.packs }),
    /** The one display rule for agents everywhere (ctx.modules.api('agents')): with an own name "Kent · Secretary", with none
     *  the role alone ("Secretary"). Built-ins: Manager, Researcher, Sales expert, Operations expert, Coder. A name that is
     *  only the role or an old code name counts as none. displayName(agentOrId), roleOf(agentOrId), ownName(agentOrId) and
     *  display(agentOrId) -> { role, name, line }. The same rule is served to pages as agent.display on GET /api/agents. */
    displayName: (agentOrId) => agentLine(typeof agentOrId === 'string' ? ctx.agents.get(agentOrId) || { id: agentOrId } : agentOrId),
    agentLine: (agentOrId) => agentLine(typeof agentOrId === 'string' ? ctx.agents.get(agentOrId) || { id: agentOrId } : agentOrId),
    roleOf: (agentOrId) => roleOf(typeof agentOrId === 'string' ? ctx.agents.get(agentOrId) : agentOrId),
    ownName: (agentOrId) => ownName(typeof agentOrId === 'string' ? ctx.agents.get(agentOrId) : agentOrId),
    /** { role, name, line } for an agent or id: the role words, the own name ('' when none), and the display line. */
    display: (agentOrId) => { const a = typeof agentOrId === 'string' ? ctx.agents.get(agentOrId) || { id: agentOrId } : agentOrId; return { role: roleOf(a), name: ownName(a), line: agentLine(a) }; },
  };
  ctx.expose(api);

  /** Roles to hire, each with what it is good at (skill titles), its starters, and a note when its module is off. */
  const rolesOut = () => { const titles = Object.fromEntries(allSkills().map(s => [s.id, s.title])); const onTeam = new Set(ctx.agents.list().map(a => a.id));
    return HIRE_ROLES.map(r => ({ id: r.id, label: r.label, line: r.line, goodAt: r.skills.map(s => titles[s]).filter(Boolean), starters: r.starters, tools: r.tools, avatar: r.avatar, module: r.module, moduleName: r.module ? moduleName(r.module) : null, blocked: blocked(r), onTeam: onTeam.has(r.id) })); };
  ctx.route('GET', '/catalog', (req, res) => ctx.json(res, { roles: rolesOut(), skills: allSkills().map(s => ({ id: s.id, title: s.title, category: s.category, description: s.description, custom: !!s.custom })), packs: DATA.packs.map(p => ({ id: p.id, name: p.name, role: p.role, personality: p.personality, skills: p.skills })) }));
  ctx.route('GET', '/skills/:id', (req, res, { params }) => { const s = allSkills().find(x => x.id === params.id); s ? ctx.json(res, s) : ctx.json(res, { error: 'No such skill.' }, 404); });
  ctx.route('GET', '/agents/:id', (req, res, { params }) => {
    const a = ctx.agents.get(params.id); if (!a) return noAgent(res);
    const on = new Set(skillIdsOf(a)); const toolOn = toolAllowed(a);
    const mods = Object.fromEntries(ctx.modules.list().map(m => [m.id, m.name]));
    ctx.json(res, {
      agent: a, toolsToTick: toolsToTick(a),
      skills: allSkills().map(s => ({ id: s.id, title: s.title, category: s.category, description: s.description, on: on.has(s.id), custom: !!s.custom })),
      tools: ctx.modules.tools().map(t => ({ name: t.name, module: t.module, moduleName: mods[t.module] || t.module, description: t.description, on: toolOn(t.name) })),
    });
  });
  ctx.route('PUT', '/agents/:id/skills', (req, res, { params, body, owner }) => {
    if (!owner) return ownerOnly(res);
    const a = ctx.agents.get(params.id); if (!a) return noAgent(res);
    const ids = new Set(allSkills().map(s => s.id));
    const on = (Array.isArray(body?.on) ? body.on : []).map(String).filter(x => ids.has(x));
    ctx.json(res, ctx.agents.update(a.id, { meta: { skills: [...new Set(on)] } }));
  });
  ctx.route('PUT', '/agents/:id/tools', (req, res, { params, body, owner }) => {
    if (!owner) return ownerOnly(res);
    const a = ctx.agents.get(params.id); if (!a) return noAgent(res);
    const off = (Array.isArray(body?.off) ? body.off : []).map(String).filter(x => /^[\w]+$/.test(x));
    // an agent from a file: the ticks on its page become its allow list (a named tool of a module that is off now is kept)
    const now = ctx.modules.tools().map(t => t.name); const was = toolsOn(a);
    const toolsOnNow = was || toolsToTick(a) ? { toolsOn: [...now.filter(n => !off.includes(n)), ...[...was].filter(n => !now.includes(n))] } : {};
    ctx.json(res, ctx.agents.update(a.id, { meta: { toolsOff: [...new Set(off)], ...toolsOnNow } }));
  });
  ctx.route('POST', '/hire', (req, res, { body, owner }) => {
    if (!owner) return ownerOnly(res);
    if (body?.roleId) return hireByRole(res, body);
    const name = String(body?.name || '').trim().slice(0, 40);
    if (!name) return ctx.json(res, { error: 'An agent needs a name, or pick a role.' }, 400);
    const pack = DATA.packs.find(p => p.id === body?.pack) || null;
    let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent';
    if (ctx.agents.get(id)) { let n = 2; while (ctx.agents.get(`${id}-${n}`)) n++; id = `${id}-${n}`; }
    const a = ctx.agents.create({ id, name, role: String(body?.role || pack?.role || '').slice(0, 200), personality: String(body?.personality || pack?.personality || '').slice(0, 600), instructions: String(body?.instructions || pack?.instructions || '').slice(0, 4000), meta: { skills: pack ? pack.skills : [], hired: true, pack: pack?.id || null } });
    const { uses: _u, ...line } = hiredLine(a, `${a.name} is hired`, `${a.name} is hired.`);
    ctx.json(res, { ...a, ...line });
  });
  ctx.route('DELETE', '/agents/:id', (req, res, { params, owner }) => {
    if (!owner) return ownerOnly(res);
    if (params.id === 'coordinator') return ctx.json(res, { error: 'The Manager stays: it sums up every group.' }, 409);
    const a = ctx.agents.get(params.id); if (!a) return noAgent(res);
    if (BUILT_IN.some(b => b.id === a.id)) ctx.kv.set('retired', { ...retired(), [a.id]: a });
    ctx.agents.remove(params.id); ctx.json(res, { ok: true });
  });
  /** A hire by role: the role is its identity, the name the owner's choice (none: it shows as its role). An advisor role
   *  whose built-in agent is off the team comes back with its own id and what it kept; a role already on the team gets a
   *  second agent. The first hire of an id leaves its welcome note, with a "Give me a name" button when it has no name. */
  function hireByRole(res, body) {
    const r = hireRole(body.roleId);
    if (!r) return ctx.json(res, { error: 'That role is not one the desk offers.' }, 400);
    const why = blocked(r); if (why) return ctx.json(res, { error: why }, 409);
    const own = String(body?.name || '').trim().slice(0, 40);
    const advisor = BUILT_IN.find(b => b.id === r.id);
    let id = r.id, base;
    if (advisor && !ctx.agents.get(r.id)) base = { ...advisor, ...(retired()[r.id] || {}) };
    else { if (ctx.agents.get(id)) { let n = 2; while (ctx.agents.get(`${id}-${n}`)) n++; id = `${id}-${n}`; } base = { ...(PROFILES[r.id] || {}), ...(advisor ? { personality: advisor.personality, instructions: advisor.instructions } : {}) }; }
    const back = !!(advisor && id === r.id && retired()[r.id]);
    const keepName = back && ownName({ ...base, id }) ? base.name : null;   // a name he gave before stays unless he gives a new one
    const meta = { ...(base.meta || {}), hired: true, roleId: r.id, skills: Array.isArray(base.meta?.skills) ? base.meta.skills : r.skills, ...(base.meta?.avatar ? {} : { avatar: r.avatar }) };
    const a = ctx.agents.create({ ...base, id, name: storedName(own || keepName, r.label), role: base.role || r.line, personality: base.personality || '', instructions: base.instructions || '', meta, enabled: true });
    if (back) { const { [r.id]: _, ...rest } = retired(); ctx.kv.set('retired', rest); }
    const who = agentLine(a), short = ownName(a) || who;   // the one-line toast cuts near 52 characters: the own name alone there
    const line = hiredLine(a, back ? `${short} is back` : `${short} joined`, back ? `${who} is back on your team.` : `${who} joined your team.`);
    const noted = !back && postWelcome(a.id, line.uses, r.id);
    ctx.json(res, { ...a, line: who, back, noted, model: line.model, message: line.message, detail: [line.detail, noted && 'It left you a note in its chat.'].filter(Boolean).join(' ') });
  }
  /** The hire's answer: who joined, and the first model it will try in plain words (its own main model, else the first step
   *  of the desk default route), so the owner knows it can answer at once. The page shows `message` in the one-line toast,
   *  which cuts after about 56 characters at 390 px: the cause of the model name never showing was a long sentence there.
   *  So `message` is short with the model name early; the full sentence is `detail`, and a first hire's note carries it too. */
  function hiredLine(a, short, first) {
    const c = ctx.model.resolve(a.id)?.chain?.[0];
    if (!c) return { model: null, message: `${short}. Choose a model in Models.`, detail: `${first} Choose a model for it in Models.` };
    const m = c.model || (c.provider === 'router' ? (ctx.settings.get('router.model') || 'auto') : null);
    const model = m ? `${ctx.model.label(c.provider)} (${m})` : ctx.model.label(c.provider);
    const the = c.provider === 'router' ? 'the ' : '';
    return { model, message: `${short}. Model: ${model}.`, detail: `${first} It will answer with ${the}${model} until you choose another model.`, uses: `${the}${model}` };
  }
  /** A first hire's welcome note in its own chat: the role's fixed text (advisors.js), no model call, with the model it will
   *  answer with after the opening line. Chat off: no note. */
  function postWelcome(agentId, uses, roleId = null) {
    const note = WELCOME[agentId] || roleWelcome(roleId, Object.fromEntries(allSkills().map(s => [s.id, s.title])));
    if (!note) return false;
    const [open, ...rest] = note.split('\n\n');
    const text = [open, uses ? `I will answer with ${uses} until you choose another model on my page.` : 'Choose a model for me on my page or in Models, and I answer with it.', ...rest].join('\n\n');
    // welcome: true makes Chat add the small "Give me a name" button when the agent has no own name
    try { return !!ctx.modules.api('chat')?.postMessage?.('dm-' + agentId, { agentId, text, welcome: true }); } catch (e) { ctx.log('welcome note failed', e.message); return false; }
  }
  // built-in agents not on the team: as they were when retired, or as the desk first made them
  const retired = () => ctx.kv.get('retired', {}) || {};
  // the advisor roles are offered in the hire box by role; under "Not on your team" only once they were on it
  const offTeam = () => BUILT_IN.filter(b => !ctx.agents.get(b.id) && (STARTING.includes(b.id) || retired()[b.id])).map(b => ({ ...b, ...(retired()[b.id] || {}) }));
  ctx.route('GET', '/retired', (req, res) => ctx.json(res, { agents: offTeam().map(a => ({ id: a.id, name: a.name, line: agentLine(a), roleName: roleOf(a), role: a.role, avatar: a.avatar || null })) }));
  ctx.route('POST', '/retired/:id/hire', (req, res, { params, owner }) => {
    if (!owner) return ownerOnly(res);
    if (!BUILT_IN.some(b => b.id === params.id)) return noAgent(res);
    if (ctx.agents.get(params.id)) return ctx.json(res, { error: 'That agent is already on your team.' }, 409);
    const back = !!retired()[params.id];   // retired before: it comes back; never on the team before: it joins
    const a = ctx.agents.create({ ...BUILT_IN.find(b => b.id === params.id), ...(retired()[params.id] || {}), enabled: true });   // hired back: on, as before
    const { [a.id]: _, ...rest } = retired(); ctx.kv.set('retired', rest);
    // The cause of a hired agent seeming to have no model: the hire said nothing about one. An agent with no model of its own
    // already answers with the desk default route; the hire now names that route (or the model it kept from before).
    const who = agentLine(a);
    const r = hiredLine(a, back ? `${who} is back` : `${who} joined`, back ? `${who} is back on your team.` : `${who} joined your team.`);
    const noted = !back && postWelcome(a.id, r.uses);
    ctx.json(res, { ...a, line: who, back, noted, model: r.model, message: r.message, detail: [r.detail, noted && 'It left you a note in its chat.'].filter(Boolean).join(' ') });
  });
  /** One of the owner's own skills (text). It is on for no agent until he ticks it on an agent's page. */
  // hidden characters (zero-width, direction marks, control codes) can hide an instruction from the owner who reads the skill
  const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\uFFF9-\uFFFB]|\uDB40[\uDC00-\uDFFF]/g;
  const clean = (v) => String(v ?? '').replace(HIDDEN, '');
  const firstLine = (text) => clean(String(text || '').split('\n')[0]).slice(0, 160);
  /** The owner's own skill, typed on the Agents page (POST /skills only; never reachable from another module). */
  function addOwn(body, source = null) {
    if (ctx.incognito) throw Object.assign(new Error('Skills are not added in Incognito. Leave Incognito first.'), { status: 403 });
    const title = clean(body?.title).trim().slice(0, 80); const text = clean(body?.body).trim().slice(0, 4000);
    if (!title || !text) throw Object.assign(new Error('A skill needs a name and its steps.'), { status: 400 });
    const id = 'own-' + title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + Date.now().toString(36).slice(-4);
    const s = { id, title, category: 'Yours', description: clean(body?.description).trim().slice(0, 160) || firstLine(text), body: text, custom: true, ...(source ? { source } : {}) };
    ctx.kv.set('customSkills', [...custom(), s]); return s;
  }
  /** What every other module calls (the Store's Browse and From a file, anything else): added only with the Admin's own yes
   *  on an install card whose payload holds this very name (skill), when to use it (whenToUseIt) and text (text); the grant
   *  is used once. Any module can call this api, so the check is here, whatever the caller says its source is. */
  function addSkill(body, { grant, payload } = {}) {
    if (ctx.incognito) throw Object.assign(new Error('Skills are not added in Incognito. Leave Incognito first.'), { status: 403 });
    const title = clean(body?.title).trim().slice(0, 80); const text = clean(body?.body).trim().slice(0, 4000);
    const when = clean(body?.description).trim().slice(0, 160);
    const row = grant ? ctx.approval.get(grant) : null;
    if (row?.how !== 'owner' || row.action !== 'install' || payload?.text !== text || payload?.skill !== title || (payload?.whenToUseIt ?? '') !== when)
      throw Object.assign(new Error('A skill from another module is added only when the Admin approves it.'), { status: 403, code: 'not_granted' });
    ctx.approval.assertGranted(grant, 'install', payload);
    return addOwn(body, body?.source === 'file' ? 'file' : 'module');
  }
  api.addSkill = addSkill;
  skillDraftRoutes(ctx);   // Keep as a skill: a draft from one finished reply; nothing saved there (skill-draft.js)
  ctx.route('POST', '/skills', (req, res, { body, owner }) => {
    if (!owner) return ownerOnly(res);
    if (body?.source != null) return ctx.json(res, { error: 'A skill from a file is added through the Store, with the Admin\'s yes.' }, 403);
    try { ctx.json(res, addOwn(body)); } catch (e) { ctx.json(res, { error: e.message }, e.status || 400); }
  });
  /** A skill as a SKILL.md file: its name and when to use it in the header, then its text. Import is the Store's From a file. */
  ctx.route('GET', '/skills/:id/file', (req, res, { params, owner }) => {
    if (!owner) return ownerOnly(res);
    const s = allSkills().find(x => x.id === params.id); if (!s) return ctx.json(res, { error: 'No such skill.' }, 404);
    const one = (v) => clean(v).replace(/\s+/g, ' ').trim();
    const slug = one(s.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'skill';
    // the header says when to use it only when the skill has its own words for that (the card's first-step stand-in is not)
    const when = s.custom && s.description === firstLine(s.body) ? '' : one(s.description);
    ctx.json(res, { name: `${slug}/SKILL.md`, text: `---\nname: ${one(s.title)}\n${when ? `description: ${when}\n` : ''}---\n\n${String(s.body || '').trim()}\n` });
  });
  ctx.route('DELETE', '/skills/:id', (req, res, { params, owner }) => {
    if (!owner) return ownerOnly(res);
    ctx.kv.set('customSkills', custom().filter(s => s.id !== params.id)); ctx.json(res, { ok: true });
  });

  // ---------------- an agent as a file (agent-file.js): out with no keys, chats, memory or contacts; in after the owner's yes
  /** The file for one agent: { name, text, left }. Its schedules come out paused; a schedule's chat note stays behind. */
  function agentFile(a) {
    const on = new Set(skillIdsOf(a));
    const flows = ctx.modules.api('flows');
    const schedules = (typeof flows?.list === 'function' ? flows.list() : []).filter(v => v.agentId === a.id && ['prompt', 'brief'].includes(v.kind) && (v.words || v.cron))
      .map(v => ({ title: v.title, when: v.words || v.cron, prompt: v.work, kind: v.kind, topics: v.topics, paused: true }));
    const raw = { format: FORMAT, version: VERSION, name: ownName(a) || roleOf(a) || a.name, role: a.role, personality: a.personality, instructions: a.instructions,
      skills: allSkills().filter(x => on.has(x.id)).map(x => x.title), tools: [...api.toolsFor(a.id), ...[...(toolsOn(a) || [])].filter(n => !ctx.modules.tools().some(t => t.name === n))],
      models: Object.fromEntries(['main', 'fallback'].filter(p => a.model?.[p]?.provider).map(p => [p, { provider: a.model[p].provider, ...(a.model[p].model ? { model: a.model[p].model } : {}) }])), schedules };
    const { agent, left } = cleanAgentFile(raw);
    const slug = agent.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'agent';
    return { name: `${slug}.agent.json`, text: agentFileText(agent), left };
  }
  ctx.route('GET', '/agents/:id/file', (req, res, { params, owner }) => {
    if (!owner) return ownerOnly(res);
    const a = ctx.agents.get(params.id); if (!a) return noAgent(res);
    ctx.json(res, agentFile(a));
  });
  /** Add an agent from a file. It asks first (install, at every level) with the whole cleaned file on the card; the agent
   *  starts switched off, for every channel, and its schedules paused. An agent of the same name is replaced only with
   *  replace: true and a second yes; otherwise the file's agent is added beside it. */
  // the Admin says yes to a file that steers an agent, as for skill files: in his own space (a person's space has no door to him)
  const FILE_ADMIN = 'Agents from a file are added by the Admin, in the Admin\'s own space.';
  const mainSpace = () => path.resolve(ctx.deskDataDir || ctx.dataDir) === path.resolve(ctx.dataDir);
  async function importAgent(body) {
    if (ctx.incognito) throw Object.assign(new Error('Agents are not added in Incognito. Leave Incognito first.'), { status: 403 });
    if (!mainSpace()) throw Object.assign(new Error(FILE_ADMIN), { status: 403 });
    const { agent, left } = cleanAgentFile(body?.text);
    const text = agentFileText(agent);
    const findings = findingsOf(agent);
    const same = ctx.agents.list().find(x => x.id !== 'coordinator' && [x.name, agentLine(x)].some(n => n.toLowerCase() === agent.name.toLowerCase()));
    const ask = (title, detail, payload) => ctx.approval.request({ agentId: 'coordinator', action: 'install', title, detail, payload, from: 'a file you chose' });
    // the findings key is only there when there is one: the phone leaves such a card to the desk (phone.js atDeskOnly)
    const d = await ask(`Add the agent ${agent.name} from a file${findings.length ? ` (${findings.length} finding${findings.length === 1 ? '' : 's'})` : ''}`, ['It starts switched off, with its schedules paused.', ...findings, ...left].join(' '), { agentFile: text, leftOut: left, ...(findings.length ? { findings } : {}) });
    if (!d.ok) return { ok: false, reason: d.reason === 'denied' ? 'You said no. Nothing was added.' : 'Nothing was added.' };
    const known = new Map(allSkills().map(x => [x.title.toLowerCase(), x.id]));
    const skills = agent.skills.map(t => known.get(t.toLowerCase())).filter(Boolean);
    const missing = agent.skills.filter(t => !known.has(t.toLowerCase()));
    const tools = ctx.modules.tools().map(t => t.name);
    const fields = { role: agent.role, personality: agent.personality, instructions: agent.instructions, model: { main: agent.models.main || null, fallback: agent.models.fallback || null } };
    // only the tools the file names are on: a file with none (every tool was off, or the list is missing) gets none
    const meta = { skills, toolsOff: tools.filter(n => !agent.tools.includes(n)), toolsOn: [...agent.tools], fromFile: true };
    let a;
    if (same && body?.replace === true) {
      const d2 = await ask(`Replace ${agentLine(same)} with the agent from the file`, 'Its chats stay; its name, role, instructions, skills, tools and models become the file\'s. It is switched off until you switch it on.', { replaces: agentLine(same), agentFile: text });
      if (!d2.ok) return { ok: false, reason: `${agentLine(same)} stays as it was.` };
      a = ctx.agents.update(same.id, { name: agent.name, ...fields, enabled: false, meta });
    } else {
      let id = agent.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'agent';
      if (ctx.agents.get(id) || id === 'coordinator') { let n = 2; while (ctx.agents.get(`${id}-${n}`)) n++; id = `${id}-${n}`; }
      a = ctx.agents.create({ id, name: agent.name, ...fields, meta: { ...meta, hired: true }, enabled: false });
    }
    const flows = ctx.modules.api('flows'); const paused = []; const notMade = [];
    for (const sc of agent.schedules) {
      try { if (typeof flows?.schedule !== 'function') throw new Error('off'); paused.push((await flows.schedule({ title: sc.title, when: sc.when, prompt: sc.prompt, kind: sc.kind, topics: sc.topics, agentId: a.id, enabled: false })).id); }
      catch { notMade.push(sc.title || sc.prompt.slice(0, 40)); }
    }
    const notes = [...left, ...(missing.length ? [`Skills to add on this desk for it: ${missing.join(', ')}.`] : []), ...(notMade.length ? [`Schedules to make again in Schedules: ${notMade.join(', ')}.`] : [])];
    return { ok: true, agent: a, line: agentLine(a), replaced: !!(same && body?.replace === true), sameName: !!same && body?.replace !== true, schedules: paused.length, notes };
  }
  // the file's findings and what is left out, before any card: the page shows them first
  ctx.route('POST', '/agents/file-check', (req, res, { body, owner }) => {
    if (!owner) return ownerOnly(res);
    try { const { agent, left } = cleanAgentFile(body?.text); ctx.json(res, { name: agent.name, findings: findingsOf(agent), left }); } catch (e) { ctx.json(res, { error: e.message }, e.status || 400); }
  });
  ctx.route('POST', '/agents/import', async (req, res, { body, owner }) => {
    if (!owner) return ownerOnly(res);
    try { ctx.json(res, await importAgent(body)); } catch (e) { ctx.json(res, { error: e.message }, e.status || 400); }
  });

  // The owner can ask in chat to rename an agent or change its manner. It asks first, at every level.
  ctx.tool({
    name: 'agent_update',
    description: "Change an agent's name, role, personality (tone) or standing instructions when the owner asks for it. The owner approves the change.",
    parameters: { type: 'object', properties: { agent: { type: 'string', description: 'the agent to change, by its name or its role' }, name: { type: 'string' }, role: { type: 'string' }, personality: { type: 'string', description: 'how it talks' }, instructions: { type: 'string' } }, required: ['agent'] },
    async run(args, call) {
      const who = String(args.agent || '').trim().toLowerCase();
      const a = ctx.agents.list().find(x => x.id === who || x.name.toLowerCase() === who || roleOf(x).toLowerCase() === who || agentLine(x).toLowerCase() === who);
      if (!a) return { ok: false, error: `There is no agent called ${args.agent}.` };
      const patch = {}; for (const k of ['name', 'role', 'personality', 'instructions']) if (typeof args[k] === 'string' && args[k].trim()) patch[k] = args[k].trim().slice(0, k === 'instructions' ? 4000 : 600);
      if (!Object.keys(patch).length) return { ok: false, error: 'Nothing to change.' };
      const d = await ctx.approval.request({ agentId: call.agentId || 'coordinator', chatId: call.chatId, jobId: call.jobId || undefined, action: 'custom', title: `Change the profile of ${agentLine(a)}`, detail: Object.keys(patch).join(', '), payload: patch, signal: call.signal });
      if (!d.ok) return { ok: false, error: d.reason === 'denied' ? 'The owner said no.' : 'Not approved.' };
      const n = ctx.agents.update(a.id, patch);
      return { ok: true, text: `${agentLine(a)} is now ${agentLine(n)}${patch.personality ? ', manner: ' + n.personality : ''}.` };
    },
  });
  return { async deactivate() {} };
}
