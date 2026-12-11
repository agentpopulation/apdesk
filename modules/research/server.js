// Research (module 4): deep research with checked citations, and the swarm. Owns the Research page and workspace/reports.
import fs from 'node:fs';
import path from 'node:path';
import { runDeep } from './deep.js';
import { companyBrief, briefMarkdown } from './company.js';
import { runSwarm, distinctiveWords, mentionsTopic } from './swarm.js';
import { verifyQuote } from './util.js';
import { stopped, shortTitle, slug } from './util.js';
import { FORMATS } from './cite.js';

const now = () => new Date().toISOString();
const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const J = (x, f) => { try { return x ? JSON.parse(x) : f; } catch { return f; } };

export async function activate(ctx) {
  ctx.db.migrate(1, `
    CREATE TABLE IF NOT EXISTS m_research_reports (id TEXT PRIMARY KEY, job_id TEXT, question TEXT, title TEXT, status TEXT, step TEXT, progress REAL,
      summary TEXT, markdown TEXT, data TEXT, files TEXT, error TEXT, chat_id TEXT, agent_id TEXT, created TEXT, updated TEXT);
    CREATE TABLE IF NOT EXISTS m_research_swarms (id TEXT PRIMARY KEY, job_id TEXT, task TEXT, size INTEGER, status TEXT, tiles TEXT, answer TEXT,
      sources TEXT, label TEXT, data TEXT, error TEXT, chat_id TEXT, created TEXT, updated TEXT);`);
  // anything left running by a previous start is not resumed
  ctx.db.run("UPDATE m_research_reports SET status = 'interrupted', step = 'Stopped when the desk closed' WHERE status = 'running'");
  ctx.db.run("UPDATE m_research_swarms SET status = 'interrupted' WHERE status = 'running'");

  const table = (t, cols) => ({
    get(id) { const r = ctx.db.get(`SELECT * FROM ${t} WHERE id = ?`, id); if (!r) return null; const o = { ...r }; for (const c of cols) o[c] = J(r[c], null); return o; },
    update(id, patch) {
      const sets = []; const vals = [];
      for (const [k, v] of Object.entries(patch)) { sets.push(`${k} = ?`); vals.push(cols.includes(k) ? JSON.stringify(v ?? null) : v); }
      ctx.db.run(`UPDATE ${t} SET ${sets.join(', ')}, updated = ? WHERE id = ?`, ...vals, now(), id);
      if (t === 'm_research_reports') { const r = ctx.db.get(`SELECT id, title, status, step, progress FROM ${t} WHERE id = ?`, id); ctx.events.emit('research', { kind: 'report', ...r }); }
    },
  });
  const reports = table('m_research_reports', ['data', 'files']);
  const swarms = table('m_research_swarms', ['tiles', 'sources', 'data']);

  const OFFLINE_LINE = 'The desk is offline. Research needs the internet.';
  const refuseOffline = () => { if (ctx.settings.get('online') === false) throw Object.assign(new Error(OFFLINE_LINE), { code: 'offline' }); };
  async function deep({ question, chatId = null, agentId = 'scout', quiet = false } = {}) {
    refuseOffline();                                         // no job and no fetch while Offline
    question = String(question || '').trim();
    if (!question) throw new Error('Say what to research.');
    if (!ctx.agents.get(agentId)) agentId = 'scout';
    const id = rid('rep_');
    ctx.db.run('INSERT INTO m_research_reports (id, question, title, status, step, progress, chat_id, agent_id, created, updated) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)', id, question, shortTitle(question, 120), 'running', 'Starting', chatId, agentId, now(), now());
    const job = await ctx.jobs.start({ kind: 'research.deep', title: 'Research: ' + shortTitle(question, 80), agentId, chatId, quiet, input: { question, reportId: id },
      async run(j) {
        try { return await runDeep(ctx, j, { rid: id, question, agentId, chatId, store: reports }); }
        catch (e) {
          const st = stopped(e, j.signal) ? 'stopped' : 'failed';
          const why = ctx.plainFailure(e).line; if (st === 'failed') ctx.log('research failed', e?.message || e);   // the raw text in the log only
          reports.update(id, { status: st, step: st === 'stopped' ? 'Stopped' : 'Failed', error: why });
          j.card({ kind: 'progress', id: 'research-' + id, title: 'Deep research', detail: st === 'stopped' ? 'Stopped' : 'Failed', progress: reports.get(id)?.progress || 0, status: st });
          if (st === 'failed') {                             // never end without a report or this message, in full, with a way to try again
            j.card({ kind: 'text', text: `**The research did not finish.** ${why}` });
            j.card({ kind: 'actions', actions: [{ label: 'Try again', tool: 'research_deep', args: { question } }] });
          }
          throw e;
        }
      } });
    ctx.db.run('UPDATE m_research_reports SET job_id = ? WHERE id = ?', job.id, id);
    return { ...job, reportId: id };
  }
  /** A company brief (company.js) as a report: a job, stored with the other reports; nothing is written to any record. */
  async function company({ name, site, chatId = null, agentId = 'scout', quiet = false } = {}) {
    refuseOffline();
    name = String(name || '').trim().slice(0, 120); site = String(site || '').trim().slice(0, 300);
    if (!name && !site) throw new Error('Say which company: its name, and its site if you know it.');
    if (!ctx.agents.get(agentId)) agentId = 'scout';
    const id = rid('rep_'); const what = name || site; const title = 'Company brief: ' + shortTitle(what, 80);
    ctx.db.run('INSERT INTO m_research_reports (id, question, title, status, step, progress, chat_id, agent_id, created, updated) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)', id, title, title, 'running', 'Starting', chatId, agentId, now(), now());
    const cardId = 'research-' + id;
    const job = await ctx.jobs.start({ kind: 'research.company', title, agentId, chatId, quiet, input: { name, site, reportId: id },
      async run(j) {
        try {
          const onStep = (p, detail) => { j.throwIfStopped(); j.progress(p, detail); reports.update(id, { step: detail, progress: p }); j.card({ kind: 'progress', id: cardId, title, detail, progress: p, status: 'running' }); };
          const brief = await companyBrief(ctx, { name, site, signal: j.signal, agentId, onStep });
          const kept = (brief.lines || []).filter((l) => l.key !== 'sources' && l.items.length).length;
          const summary = brief.status === 'needs_site' ? brief.note : `${kept} of 6 lines found on its pages; the rest say "not checked".`;
          const step = brief.status === 'needs_site' ? 'Its site is needed' : 'Brief ready';
          reports.update(id, { title: brief.status === 'done' ? 'Company brief: ' + shortTitle(brief.name, 80) : title, markdown: briefMarkdown(brief), summary, data: { kind: 'company', brief }, status: 'done', progress: 1, step });
          j.card({ kind: 'progress', id: cardId, title, detail: step, progress: 1, status: 'done' });
          return { reportId: id, status: brief.status, candidates: brief.candidates || null };
        } catch (e) {
          const st = stopped(e, j.signal) ? 'stopped' : 'failed';
          const why = ctx.plainFailure(e).line; if (st === 'failed') ctx.log('company brief failed', e?.message || e);
          reports.update(id, { status: st, step: st === 'stopped' ? 'Stopped' : 'Failed', error: why });
          j.card({ kind: 'progress', id: cardId, title, detail: st === 'stopped' ? 'Stopped' : 'Failed', progress: reports.get(id)?.progress || 0, status: st });
          if (st === 'failed') { j.card({ kind: 'text', text: `**The company brief did not finish.** ${why}` }); j.card({ kind: 'actions', actions: [{ label: 'Try again', tool: 'research_company_brief', args: { name, site } }] }); }
          throw e;
        }
      } });
    ctx.db.run('UPDATE m_research_reports SET job_id = ? WHERE id = ?', job.id, id);
    return { ...job, reportId: id };
  }
  /** How many of a swarm's parts are read at the same time (kv 'swarmConcurrency'); the rest wait their turn. */
  const atOnce = () => Math.max(1, Math.min(10, Number(ctx.kv.get('swarmConcurrency', 4)) || 4));
  async function swarm({ task, agents = 5, chatId = null, agentId = 'scout' } = {}) {
    refuseOffline();
    task = String(task || '').trim(); if (!task) throw new Error('Say what the swarm should do.');
    agents = Math.max(1, Math.min(50, Math.round(Number(agents) || 5)));
    if (!ctx.agents.get(agentId)) agentId = 'scout';
    const id = rid('swm_');
    ctx.db.run('INSERT INTO m_research_swarms (id, task, size, status, chat_id, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)', id, task, agents, 'running', chatId, now(), now());
    const concurrency = atOnce();
    const job = await ctx.jobs.start({ kind: 'research.swarm', title: `Swarm of ${agents}: ${shortTitle(task, 70)}`, agentId, chatId, input: { task, agents, swarmId: id },
      async run(j) {
        try { return await runSwarm(ctx, j, { sid: id, task, agents, agentId, chatId, store: swarms, concurrency }); }
        catch (e) {
          const st = stopped(e, j.signal) ? 'stopped' : 'failed';
          const s = swarms.get(id); const tiles = (s?.tiles || []).map((t) => (['done', 'failed'].includes(t.status) ? t : { ...t, status: st === 'stopped' ? 'stopped' : 'failed', detail: st === 'stopped' ? 'Stopped' : 'Failed' }));
          const why = ctx.plainFailure(e).line; if (st === 'failed') ctx.log('swarm failed', e?.message || e);
          swarms.update(id, { status: st, error: why, tiles }); ctx.events.emit('research', { kind: 'swarm', id, tiles, done: true });
          j.card({ kind: 'progress', id: 'swarm-' + id, title: 'Swarm', detail: st === 'stopped' ? 'Stopped' : 'Failed', progress: 0, status: st });
          if (st === 'failed') { j.card({ kind: 'text', text: `**The swarm did not finish.** ${why}` }); j.card({ kind: 'actions', actions: [{ label: 'Try again', tool: 'research_swarm', args: { task, agents } }] }); }
          throw e;
        }
      } });
    ctx.db.run('UPDATE m_research_swarms SET job_id = ? WHERE id = ?', job.id, id);
    return { ...job, swarmId: id };
  }

  const listRow = (r) => { const d = J(r.data, {}); return { id: r.id, question: r.question, title: r.title, status: r.status, step: r.step, progress: r.progress, summary: r.summary, counts: d?.counts || null, created: r.created, updated: r.updated, jobId: r.job_id }; };
  ctx.route('GET', '/reports', async (req, res) => ctx.json(res, { reports: ctx.db.all('SELECT id, question, title, status, step, progress, summary, data, created, updated, job_id FROM m_research_reports ORDER BY created DESC LIMIT 100').map(listRow) }));
  ctx.route('GET', '/reports/:id', async (req, res, { params }) => { const r = reports.get(params.id); if (!r) return ctx.json(res, { error: 'No such report.' }, 404); ctx.json(res, { id: r.id, question: r.question, title: r.title, status: r.status, step: r.step, progress: r.progress, summary: r.summary, markdown: r.markdown, sources: r.data?.sources || [], uncited: r.data?.uncited || [], offTopic: r.data?.offTopic || [], topic: r.data?.topic || null, counts: r.data?.counts || null, labels: r.data?.labels || [], providers: r.data?.providers || null, claims: (r.data?.claims || []).map((c) => ({ text: c.text, section: c.section, ok: !!c.ok?.length })), files: r.files || {}, brief: r.data?.kind === 'company' ? r.data.brief : null, error: r.error, created: r.created, updated: r.updated, jobId: r.job_id }); });
  ctx.route('GET', '/reports/:id/file/:fmt', async (req, res, { params, owner }) => {
    if (!owner) return ctx.json(res, { error: 'Only the owner at this desk can download reports.' }, 403);
    const r = reports.get(params.id); const rel = r?.files?.[params.fmt];
    if (!rel) return ctx.json(res, { error: 'That file was not made.' }, 404);
    let abs; try { abs = ctx.workspacePath(...String(rel).split('/')); } catch { return ctx.json(res, { error: 'Bad path.' }, 400); }
    if (!fs.existsSync(abs)) return ctx.json(res, { error: 'The file is no longer in the workspace.' }, 404);
    const type = { md: 'text/markdown; charset=utf-8', pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }[params.fmt] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'content-disposition': `attachment; filename="${path.basename(abs).replace(/"/g, '')}"`, 'cache-control': 'no-store' });
    fs.createReadStream(abs).pipe(res);
  });
  // citations of a report's sources (bib, ris, apa), made on the fly from the stored sources: no workspace file, no card
  ctx.route('GET', '/reports/:id/cite/:fmt', async (req, res, { params, owner }) => {
    if (!owner) return ctx.json(res, { error: 'Only the owner at this desk can download citations.' }, 403);
    const f = Object.hasOwn(FORMATS, params.fmt) ? FORMATS[params.fmt] : null; const r = reports.get(params.id);
    if (!f || !r) return ctx.json(res, { error: f ? 'No such report.' : 'No such citation format.' }, 404);
    const sources = Array.isArray(r.data?.sources) ? r.data.sources : [];
    if (!sources.length) return ctx.json(res, { error: 'This report has no sources to cite.' }, 404);
    const text = f.make(sources, { timeZone: ctx.settings.get('timeZone'), locale: ctx.settings.get('locale'), accessed: r.created });
    res.writeHead(200, { 'content-type': f.type, 'content-disposition': `attachment; filename="${slug(r.title || r.question)}.${f.ext}"`, 'cache-control': 'no-store' });
    res.end(text);
  });
  ctx.route('POST', '/deep', async (req, res, { body, owner }) => {
    if (!owner) return ctx.json(res, { error: 'Only the owner at this desk can start research here.' }, 403);
    try { ctx.json(res, await deep({ question: body?.question, chatId: body?.chatId || null })); } catch (e) { ctx.json(res, { error: e.message, code: e.code }, ['halted', 'offline'].includes(e.code) ? 409 : 400); }
  });
  ctx.route('POST', '/company', async (req, res, { body, owner }) => {
    if (!owner) return ctx.json(res, { error: 'Only the owner at this desk can start a company brief here.' }, 403);
    try { ctx.json(res, await company({ name: body?.name, site: body?.site, chatId: body?.chatId || null })); } catch (e) { ctx.json(res, { error: e.message, code: e.code }, ['halted', 'offline'].includes(e.code) ? 409 : 400); }
  });
  ctx.route('GET', '/swarm-size', async (req, res) => ctx.json(res, { atOnce: atOnce() }));   // what the chat panel says
  ctx.route('GET', '/swarms', async (req, res) => ctx.json(res, { swarms: ctx.db.all('SELECT id, task, size AS agentCount, status, label, created, updated, job_id FROM m_research_swarms ORDER BY created DESC LIMIT 50') }));
  ctx.route('GET', '/swarms/:id', async (req, res, { params }) => { const s = swarms.get(params.id); if (!s) return ctx.json(res, { error: 'No such swarm.' }, 404); ctx.json(res, { id: s.id, task: s.task, agents: s.size, status: s.status, tiles: s.tiles || [], answer: s.answer, sources: s.sources || [], label: s.label, error: s.error, created: s.created, jobId: s.job_id, oneModel: s.data?.oneModel ?? null, findings: s.data?.findings ?? null, scouts: s.data?.scouts ?? null }); });
  ctx.route('POST', '/swarm', async (req, res, { body, owner }) => {
    if (!owner) return ctx.json(res, { error: 'Only the owner at this desk can start a swarm here.' }, 403);
    try { ctx.json(res, await swarm({ task: body?.task, agents: body?.agents, chatId: body?.chatId || null })); } catch (e) { ctx.json(res, { error: e.message, code: e.code }, ['halted', 'offline'].includes(e.code) ? 409 : 400); }
  });
  ctx.route('POST', '/stop/:jobId', async (req, res, { params, owner }) => { if (!owner) return ctx.json(res, { error: 'Only the owner can stop this.' }, 403); ctx.json(res, ctx.jobs.stop(params.jobId)); });

  ctx.tool({
    name: 'research_deep', description: 'Research a question in depth: plans, searches, reads many web pages and writes a report where every claim has a numbered source that was checked. Runs as a background job; progress and the report appear in this chat.',
    parameters: { type: 'object', properties: { question: { type: 'string', description: 'What to research, in the owner\'s words' } }, required: ['question'] },
    async run(args, call) { if (ctx.settings.get('online') === false) return { started: false, error: OFFLINE_LINE }; const j = await deep({ question: args.question, chatId: call.chatId, agentId: call.agentId === 'coordinator' ? 'scout' : call.agentId || 'scout' }); return { started: true, jobId: j.id, reportId: j.reportId, note: 'Deep research has started. Progress shows in this chat; the report opens on the Research page when it is ready.', go: '#/research/' + j.reportId }; },
  });
  ctx.tool({
    name: 'research_swarm', description: `Split a research job into parts (agents: 1 to 50), read by agents up to ${atOnce()} at a time while the rest wait their turn, then merge their findings into one answer with sources. Runs as a background job.`,
    parameters: { type: 'object', properties: { task: { type: 'string' }, agents: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['task'] },
    async run(args, call) { if (ctx.settings.get('online') === false) return { started: false, error: OFFLINE_LINE }; const j = await swarm({ task: args.task, agents: args.agents || 5, chatId: call.chatId, agentId: call.agentId === 'coordinator' ? 'scout' : call.agentId || 'scout' }); return { started: true, jobId: j.id, swarmId: j.swarmId, note: 'The swarm has started. Each agent shows as a tile on the Research page, Swarm tab.', go: '#/research/swarm/' + j.swarmId }; },
  });
  ctx.tool({
    name: 'research_company_brief', agents: ['scout'],
    description: 'Make a brief about one company from its own site and recent news: what it does, size, places, people named on its own pages, news of the last 90 days, kind hints and the pages read. Every line carries its page, read day and quote; anything no page said is "not checked". Give its site, or the brief asks for it. A report only: it saves nothing to the CRM. Runs as a background job.',
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'The company name as the owner wrote it' }, site: { type: 'string', description: 'Its own web site, for example example.com' } }, required: ['name'] },
    async run(args, call) { if (ctx.settings.get('online') === false) return { started: false, error: OFFLINE_LINE }; const j = await company({ name: args.name, site: args.site, chatId: call.chatId, agentId: call.agentId || 'scout' }); return { started: true, jobId: j.id, reportId: j.reportId, note: 'The company brief has started. It opens on the Research page when it is ready; nothing is saved to your records.', go: '#/research/' + j.reportId }; },
  });
  ctx.expose({ deep, swarm, company, companyBrief: (args) => companyBrief(ctx, args), report: (id) => reports.get(id), swarmState: (id) => swarms.get(id),
    // the report's own checks, for a later look: the quote is on its page word for word and carries the claim; the passage names the topic
    checkQuote: (quote, pageText, claim) => verifyQuote(quote, pageText, claim), aboutTopic: (text, question) => mentionsTopic(text, distinctiveWords(question)) });
  return { async deactivate() {} };
}
