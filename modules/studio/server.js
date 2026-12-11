// Studio (module 29): a model writes a small static site (index.html + style.css), or a page that does things (one
// index.html with its own script), into workspace/sites/<name> through the approval door; a workspace folder is shown
// joined into one document in a sandboxed frame; and eval replay: one saved ask, two models, side by side.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { slugifyTitle, parseSite, joinSite, siteFolder } from './site.js';
import { handSvg, handName, handCannotLine, HAND_MAX } from './hand-svg.js';
import { makeRoutes } from './make.js';
import { homeShare, adapters } from './home-share.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon' };
// The old preview (no page uses it now) runs nothing and loads nothing from outside: only its own files, inline styles and pictures.
const PREVIEW_CSP = "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; sandbox; frame-ancestors 'self'";

export async function activate(ctx) {
  ctx.db.migrate(1, `CREATE TABLE IF NOT EXISTS m_studio_sites (name TEXT PRIMARY KEY, at TEXT, brief TEXT, label TEXT, ms INTEGER, files TEXT);
    CREATE TABLE IF NOT EXISTS m_studio_asks (id TEXT PRIMARY KEY, at TEXT, text TEXT);
    CREATE TABLE IF NOT EXISTS m_studio_replays (id TEXT PRIMARY KEY, at TEXT, ask TEXT, results TEXT)`);
  const jobIds = new Set();
  const siteDir = (name) => ctx.workspacePath('sites', name);
  const folderAt = { workspace: ctx.workspace, protect: [ctx.dataDir, ctx.deskDataDir, ctx.houseBackupsDir] };

  async function buildSite({ brief, name, kind, agentId = null, chatId = null }, job) {
    const app = kind === 'app';
    brief = String(brief || '').trim().slice(0, 2000);
    if (!brief) throw Object.assign(new Error('Write a short brief first.'), { status: 400 });
    let slug = slugifyTitle(name || brief.split(/[.,\n]/)[0].split(/\s+/).slice(0, 5).join(' '));
    if (!name) { let n = 2; const base = slug; while (fs.existsSync(siteDir(slug))) slug = `${base}-${n++}`; }
    job?.progress(0.1, 'Writing the page');
    const t0 = Date.now();
    const r = await ctx.model.chat({ agentId: agentId || undefined, purpose: 'code', maxTokens: app ? 8000 : 6000, signal: job?.signal, messages: [
      { role: 'system', content: app
        ? 'You write one small page that does things (a game, a quiz, a tool) and works on its own. Reply with exactly one fenced block: ```html (a complete index.html with its style in one <style> tag and its script in one inline <script> tag). No other files, no external scripts, fonts or pictures, no network calls; draw pictures with CSS or SVG. Keep everything in variables: no localStorage, sessionStorage, cookies, alert, confirm or prompt. Responsive, accessible, large controls. Use only facts given in the brief.'
        : 'You write small, clean, static websites. Reply with exactly two fenced blocks: ```html (a complete index.html that links style.css, no JavaScript, no external scripts) then ```css (style.css). Responsive, accessible, readable in light colours. Use only facts given in the brief; mark placeholders clearly.' },
      { role: 'user', content: `Brief: ${brief}` }] });
    const site = parseSite(r.text, { app });
    if (!site) throw new Error(`The model (${r.label}) did not return a page. Try again or pick another model.`);
    job?.progress(0.7, 'Saving the files');
    const files = [['index.html', site.html], ['style.css', site.css]].filter(([, c]) => c != null);
    for (const [file, content] of files) {
      const rel = path.join('sites', slug, file);
      const d = await ctx.approval.request({ agentId: agentId || undefined, chatId: chatId || undefined, jobId: job?.id, action: 'file.write', title: `Write ${file} for the site ${slug}`, detail: 'Workspace › sites › ' + slug, payload: { path: rel, bytes: Buffer.byteLength(content) }, signal: job?.signal });
      if (!d.ok) throw new Error(d.reason === 'denied' ? 'You did not allow the files to be written.' : `Not written (${d.reason}).`);
      fs.mkdirSync(siteDir(slug), { recursive: true });
      fs.writeFileSync(path.join(siteDir(slug), file), content);
    }
    const meta = files.map(([f, c]) => ({ name: f, size: Buffer.byteLength(c) }));
    ctx.db.run('INSERT INTO m_studio_sites (name, at, brief, label, ms, files) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET at = excluded.at, brief = excluded.brief, label = excluded.label, ms = excluded.ms, files = excluded.files', slug, new Date().toISOString(), brief, r.label, Date.now() - t0, JSON.stringify(meta));
    if (chatId) ctx.chatCard(chatId, { kind: 'file', path: `sites/${slug}/index.html`, name: `${slug}/index.html`, size: meta[0].size, note: `${app ? 'A page that does things' : 'A one-page site'}, written by ${r.label}. Preview it in Studio.` });
    await share.stop(slug, 'The site was built again.');   // a rebuilt site is looked at and shared again
    ctx.events.emit('studio', { site: slug });
    return { name: slug, folder: `sites/${slug}`, files: meta, label: r.label };
  }
  const siteOut = (r) => r && ({ name: r.name, at: r.at, brief: r.brief, label: r.label, ms: r.ms, files: JSON.parse(r.files || '[]'), folder: `sites/${r.name}`, exists: fs.existsSync(path.join(siteDir(r.name), 'index.html')) });
  async function startBuild(args) {
    return ctx.jobs.start({ kind: 'studio.site', title: 'Build a site: ' + String(args.brief || '').slice(0, 50), agentId: args.agentId, chatId: args.chatId, input: { brief: args.brief, kind: args.kind === 'app' ? 'app' : 'site' }, run: async (j) => { jobIds.add(j.id); return buildSite(args, j); } });
  }

  async function replay({ ask, a, b }, job) {
    ask = String(ask || '').trim(); if (!ask) throw Object.assign(new Error('Pick or write an ask.'), { status: 400 });
    const one = async (pick) => {
      const t0 = Date.now();
      try { const r = await ctx.model.chat({ model: pick, purpose: 'chat', maxTokens: 1200, signal: job?.signal, messages: [{ role: 'user', content: ask }] }); return { ok: true, label: r.label, text: r.text, ms: Date.now() - t0, asked: pick }; }
      catch (e) { return { ok: false, label: [pick?.provider, pick?.model].filter(Boolean).join(' · '), error: e.message, ms: Date.now() - t0, asked: pick }; }
    };
    const results = await Promise.all([one(a), one(b)]);
    const id = crypto.randomBytes(5).toString('hex');
    ctx.db.run('INSERT INTO m_studio_replays (id, at, ask, results) VALUES (?, ?, ?, ?)', id, new Date().toISOString(), ask, JSON.stringify(results));
    return { id, ask, results };
  }

  ctx.route('GET', '/sites', (req, res) => ctx.json(res, { sites: ctx.db.all('SELECT * FROM m_studio_sites ORDER BY at DESC LIMIT 50').map(siteOut) }));
  ctx.route('POST', '/sites', async (req, res, { body }) => { try { const j = await startBuild({ brief: body?.brief, name: body?.name, kind: body?.kind }); ctx.json(res, { jobId: j.id }); } catch (e) { ctx.json(res, { error: e.status < 500 ? e.message : ctx.plainFailure(e).line }, e.status || 500); } });
  ctx.route('GET', '/preview/:name/*', (req, res, { params }) => {
    const rel = params.rest || 'index.html';
    let file; try { file = siteFolder(folderAt, ['sites', params.name, rel].join('/')); } catch { file = null; }   // no link on the path, inside the workspace
    if (!file || !fs.statSync(file).isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'content-security-policy': PREVIEW_CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  // The preview: a workspace folder (or one .html file in it) joined into one document for the page's sandboxed frame.
  // "May go online" is the owner's yes for one preview, kept in Studio's kv by its real path (online:<path>). Only the
  // POST below sets it; ?online=1 asks for it and gets it only while it is stored, the desk is online and not halted.
  // Every other open clears it, so each preview starts off; Panic clears them all.
  const ONLINE = 'online:';
  const OFFLINE_LINE = 'The desk is offline.';
  const HALTED_LINE = 'Everything is stopped. Press Resume first.';
  const offline = () => ctx.settings.get('online') === false;
  const viewAt = (rel) => {
    let dir = siteFolder(folderAt, rel); let file = 'index.html';
    if (fs.statSync(dir).isFile()) { if (!/\.html?$/i.test(dir)) throw Object.assign(new Error('Pick a folder or an .html page.'), { status: 400 }); file = path.basename(dir); dir = path.dirname(dir); }
    return { dir, file, key: ONLINE + path.join(dir, file) };
  };
  const clearOnline = () => { for (const k of Object.keys(ctx.kv.all() || {})) if (k.startsWith(ONLINE)) ctx.kv.del(k); };
  ctx.route('GET', '/view', (req, res, { query, owner }) => {
    if (!owner) return ctx.json(res, { error: 'Only the owner at this desk can preview pages.' }, 403);
    try {
      const { dir, file, key } = viewAt(query.path);
      const online = query.online === '1' && ctx.kv.get(key, false) === true && !offline() && !ctx.panic.halted;
      if (!online) ctx.kv.del(key);
      ctx.json(res, { name: path.basename(dir), path: String(query.path || ''), online, html: joinSite(dir, { file, online }).html });
    } catch (e) { ctx.json(res, { error: e.status ? e.message : ctx.plainFailure(e).line }, e.status || 500); }
  });
  ctx.route('POST', '/view/online', (req, res, { body, owner }) => {
    if (!owner) return ctx.json(res, { error: 'Only the owner at this desk can let a page go online.' }, 403);
    try {
      const { key } = viewAt(body?.path);
      if (body?.on !== true) { ctx.kv.del(key); return ctx.json(res, { online: false }); }
      if (offline()) return ctx.json(res, { error: OFFLINE_LINE, code: 'offline' }, 409);
      if (ctx.panic.halted) return ctx.json(res, { error: HALTED_LINE, code: 'halted' }, 409);
      ctx.kv.set(key, true); ctx.json(res, { online: true });
    } catch (e) { ctx.json(res, { error: e.status ? e.message : ctx.plainFailure(e).line }, e.status || 500); }
  });
  const offPanic = ctx.panic.onStop(() => clearOnline());
  // Share at home (home-share.js): the owner's routes only, the Admin's own space, never Incognito; no tool or api reaches it.
  const share = homeShare(ctx, { siteDir: (name) => siteFolder(folderAt, 'sites/' + name) });
  const shareGuard = (res, owner, name) => {
    const no = (s, m) => (ctx.json(res, { error: m }, s), false);
    if (!owner) return no(403, 'Only the owner at this desk can share a site.');
    if (ctx.incognito) return no(403, 'Sites are not shared from Incognito.');
    if (path.resolve(ctx.deskDataDir) !== path.resolve(ctx.dataDir)) return no(403, 'The Admin shares sites at home.');
    if (name != null && !/^[a-z0-9][a-z0-9-]{0,80}$/i.test(name)) return no(404, 'There is no such site.');
    return true;
  };
  const shareFail = (res, e) => ctx.json(res, { error: e.status ? e.message : ctx.plainFailure(e).line, code: e.code, hits: e.hits }, e.status || 500);
  ctx.route('GET', '/share', (req, res, { owner }) => { if (shareGuard(res, owner)) ctx.json(res, { shared: share.view(), adapters: adapters() }); });
  ctx.route('GET', '/share/:name', async (req, res, { owner, params }) => { if (!shareGuard(res, owner, params.name)) return; try { ctx.json(res, await share.look(params.name)); } catch (e) { shareFail(res, e); } });
  ctx.route('POST', '/share/:name', async (req, res, { owner, params, body }) => {
    if (!shareGuard(res, owner, params.name)) return;
    try {
      if (body?.on !== true) return ctx.json(res, { stopped: await share.stop(params.name, 'You stopped it.') });
      if (ctx.panic.halted) return ctx.json(res, { error: HALTED_LINE, code: 'halted' }, 409);
      ctx.json(res, await share.start(params.name, { adapter: body.adapter, address: body.address, look: body.look, tick: body.tick === true }));
    } catch (e) { shareFail(res, e); }
  });
  clearOnline();   // a desk that starts, or Studio switched on again, starts with every preview off
  ctx.route('GET', '/models', async (req, res) => {
    const active = (await ctx.model.active()).filter(x => x.ok);
    ctx.json(res, { models: active.flatMap(x => [...new Set([x.model, ...(x.models || [])].filter(m => m && m !== 'auto'))].slice(0, 8).map(m => ({ provider: x.provider, model: m, label: `${x.label} · ${m}` }))) });
  });
  ctx.route('GET', '/asks', (req, res) => {
    const saved = ctx.db.all('SELECT * FROM m_studio_asks ORDER BY at DESC LIMIT 30').map(r => ({ id: r.id, at: r.at, text: r.text }));
    let recent = []; try { recent = (ctx.modules.api('chat')?.recent?.(10) || []).map(c => c?.lastAsk || c?.text || c?.title).filter(x => typeof x === 'string').slice(0, 10); } catch {}
    ctx.json(res, { saved, recent });
  });
  ctx.route('POST', '/asks', (req, res, { body }) => { const text = String(body?.text || '').trim().slice(0, 4000); if (!text) return ctx.json(res, { error: 'Write the ask.' }, 400); const id = crypto.randomBytes(4).toString('hex'); ctx.db.run('INSERT INTO m_studio_asks (id, at, text) VALUES (?, ?, ?)', id, new Date().toISOString(), text); ctx.json(res, { id, text }); });
  ctx.route('DELETE', '/asks/:id', (req, res, { params }) => { ctx.db.run('DELETE FROM m_studio_asks WHERE id = ?', params.id); ctx.json(res, { ok: true }); });
  ctx.route('POST', '/replay', async (req, res, { body }) => {
    try { const j = await ctx.jobs.start({ kind: 'studio.replay', title: 'Replay an ask on two models', input: { ask: String(body?.ask || '').slice(0, 200) }, run: async (job) => { jobIds.add(job.id); return replay(body || {}, job); } }); ctx.json(res, { jobId: j.id }); }
    catch (e) { ctx.json(res, { error: e.status < 500 ? e.message : ctx.plainFailure(e).line }, e.status || 500); }
  });
  ctx.route('GET', '/replays', (req, res) => ctx.json(res, { replays: ctx.db.all('SELECT * FROM m_studio_replays ORDER BY at DESC LIMIT 20').map(r => ({ id: r.id, at: r.at, ask: r.ask, results: JSON.parse(r.results) })) }));

  // Write by hand: the page sends the note and the pen points its sandboxed frame made; the desk checks the numbers, draws
  // the picture itself and saves it through the Files door (its approval), never over an earlier note.
  ctx.route('POST', '/hand/draw', (req, res, { body }) => {
    try { const text = String(body?.text ?? '').trim().slice(0, HAND_MAX); const cannot = handCannotLine(text); if (cannot) return ctx.json(res, { error: cannot }, 400); ctx.json(res, { svg: handSvg(body?.words, { title: text }) }); }
    catch (e) { ctx.json(res, { error: e.status < 500 ? e.message : ctx.plainFailure(e).line }, e.status || 500); }
  });
  ctx.route('POST', '/hand/save', async (req, res, { body }) => {
    try {
      const text = String(body?.text ?? '').trim();
      if (!text) return ctx.json(res, { error: 'Type a short note first.' }, 400);
      if (text.length > HAND_MAX) return ctx.json(res, { error: `A note can be up to ${HAND_MAX} characters.` }, 400);
      const cannot = handCannotLine(text); if (cannot) return ctx.json(res, { error: cannot }, 400);
      const svg = handSvg(body?.words, { title: text });
      const files = ctx.modules.api('files');
      if (!files?.write) return ctx.json(res, { error: 'Files is switched off, so the picture cannot be saved.' }, 409);
      const base = handName(text); let name = base + '.svg';
      for (let n = 2; fs.existsSync(ctx.workspacePath('handwriting', name)); n++) name = `${base}-${n}.svg`;
      const r = await files.write(`handwriting/${name}`, svg);
      ctx.json(res, { path: r.path, name: r.name, size: r.size });
    } catch (e) { ctx.json(res, { error: e.status < 500 ? e.message : ctx.plainFailure(e).line }, e.status || 500); }
  });

  ctx.tool({ name: 'site_build', description: 'Build a small one-page static website (index.html and style.css) in the workspace from a short brief.',
    parameters: { type: 'object', properties: { brief: { type: 'string' }, name: { type: 'string', description: 'Folder name (optional)' } }, required: ['brief'] },
    async run(a, c) { const j = await startBuild({ brief: a.brief, name: a.name, agentId: c.agentId, chatId: c.chatId }); const done = await ctx.jobs.wait(j.id, 10 * 60_000); return done.status === 'done' ? { ok: true, ...done.output, go: '#/studio' } : { ok: false, status: done.status, error: done.error }; } });
  ctx.expose({ buildSite: startBuild, replay });
  const make = makeRoutes(ctx);   // Picture, Video, Speech, Music and Gallery (make.js), through the media door
  return { async deactivate() { offPanic?.(); clearOnline(); await share.close(); make.close(); for (const j of jobIds) { const x = ctx.jobs.get(j); if (x && ['running', 'waiting'].includes(x.status)) ctx.jobs.stop(j); } } };
}
