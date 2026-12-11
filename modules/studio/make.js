// Studio › Picture, Video, Speech, Music and Gallery: the routes behind the make surface. Every call goes through the
// media door (app/core/media-door.js); this file only turns the person's choices into one door call, keeps the job list
// (a press that waits for a yes, is held, or runs at the door) and reads the person's own folder, workspace/make/.
// Nothing is posted or sent to a person from here.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { mediaFor } from '../../app/core/media-door.js';

const KINDS = ['picture', 'edit', 'video', 'speech', 'music'];
const MAX_TICKETS = 100;
const MAX_UPLOAD = 15 * 1024 * 1024;
const FILE_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const PRESET_FILES = ['style', 'shot', 'light', 'size'];
/** Service keys live under Models › service keys; every other provider's key under its own name there. */
const SERVICE_KEYS = new Set(['elevenlabs']);
/** Providers whose free plan the person can mark: its calls then cost nothing (the door's price list says which). */
const PLAN_FREE = new Set(['elevenlabs']);
/** The door's cost words as the screen says them. */
export const costFace = (line) => { const s = String(line || 'cost not known'); return s.charAt(0).toUpperCase() + s.slice(1); };

/** Presets as data: our own words, read once from presets/*.json. */
export function readPresets(dir) {
  const out = {};
  for (const f of PRESET_FILES) { try { out[f] = JSON.parse(fs.readFileSync(path.join(dir, 'presets', f + '.json'), 'utf8')).items || []; } catch { out[f] = []; } }
  return out;
}
/** The person's words, then the words of the presets he picked (only ids from the data files; unknown ids are left out). */
export function withPresets(prompt, ids, presets) {
  const all = Object.values(presets).flat();
  const words = (Array.isArray(ids) ? ids : []).map((id) => all.find((p) => p.id === id && p.words)?.words).filter(Boolean);
  return [String(prompt || '').trim(), ...words].filter(Boolean).join(', ');
}

/** What to show for one kind: the paths in order (Ready first, free first) and, when none is Ready, what makes one usable. */
export function pathsFor(kind, list) {
  const rows = list.filter((p) => p.kinds?.[kind]).map((p) => ({ id: p.id, name: p.name, where: p.where, sends: p.sends, note: p.note || null, ...p.kinds[kind] }));
  const rank = (r) => (r.state === 'Ready' ? 0 : 1) * 2 + (/^free/i.test(r.cost) ? 0 : 1);
  rows.sort((a, b) => rank(a) - rank(b));
  const ready = rows.find((r) => r.state === 'Ready') || null;
  const actions = [];
  if (!ready) {
    for (const r of rows) {
      let a = null;
      if (r.state === 'Needs a key') a = { do: 'key', label: `Add your ${r.name} key`, href: '#/models?open=' + encodeURIComponent((SERVICE_KEYS.has(r.id) ? 'svc:' : '') + r.id) };
      else if (r.id === 'comfy' && /graph/i.test(r.why)) a = { do: 'graph', label: 'Add a ComfyUI graph for this' };
      else if (r.id === 'comfy') a = { do: 'comfy', label: 'Use a picture program on this PC' };
      else if (r.state === 'Held' && PLAN_FREE.has(r.id)) a = { do: 'plan', provider: r.id, label: `My ${r.name} plan is free` };
      else if (r.state === 'Held') a = { do: 'paid', label: 'Turn on paid calls', href: '#/settings/payments' };
      if (a && !actions.some((x) => x.label === a.label)) actions.push({ ...a, why: r.why || '' });
    }
  }
  return { paths: rows, ready: ready?.id || null, actions };
}

export function makeRoutes(ctx) {
  const { media, close } = mediaFor(ctx);
  const presets = readPresets(ctx.dir);
  const live = new Map();   // ticket id -> AbortController, while it waits for a yes
  const tickets = () => ctx.kv.get('make.tickets', []) || [];
  const keep = (t) => { ctx.kv.set('make.tickets', [t, ...tickets().filter((x) => x.id !== t.id)].slice(0, MAX_TICKETS)); try { ctx.events.emit('studio', { make: t.id }); } catch {} return t; };
  // after a restart a press that was waiting for a yes has nobody waiting for it: it shows as stopped
  for (const t of tickets()) if (t.state === 'waiting') keep({ ...t, state: 'stopped', line: 'Stopped when the desk closed.' });

  const STATE = { making: 'running', done: 'done', failed: 'failed', stopped: 'stopped' };
  const fromJob = (j) => ({ id: j.id, kind: j.kind, words: j.prompt, state: STATE[j.state] || j.state, line: j.state === 'making' ? '' : (j.line || ''), provider: j.providerName, cost: costFace(j.cost?.line), files: j.files || [], at: j.created });
  // Studio's own presses only: the door is shared with Voice, whose read-aloud jobs are not Studio's to show or stop
  function jobList() {
    const byId = new Map(media.jobs().map((j) => [j.id, j]));
    const out = [];
    for (const t of tickets()) {
      const j = t.jobId ? byId.get(t.jobId) : null;
      if (j) out.push({ ...fromJob(j), words: t.words }); else out.push({ id: t.id, kind: t.kind, words: t.words, state: t.state, line: t.line || '', provider: t.provider || '', cost: t.cost || '', files: [], at: t.at });
    }
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 60);
  }

  async function readInputs(list) {
    return (Array.isArray(list) ? list : []).slice(0, 4).map((x) => {
      if (x?.path) return { path: String(x.path), kind: 'picture' };
      const b64 = String(x?.data || '').replace(/^data:[^,]*,/, '');
      const data = Buffer.from(b64, 'base64');
      if (!data.length) throw Object.assign(new Error('That picture could not be read.'), { status: 400 });
      if (data.length > MAX_UPLOAD) throw Object.assign(new Error('A picture can be up to 15 MB.'), { status: 413 });
      const ext = /\.(png|jpe?g|webp|gif)$/i.exec(String(x.name || ''))?.[1]?.toLowerCase() || 'png';
      return { data, kind: 'picture', name: String(x.name || 'picture.' + ext).slice(0, 80), ext: ext === 'jpeg' ? 'jpg' : ext };
    });
  }
  const own = (res, owner) => { if (!owner) { ctx.json(res, { error: 'Only the owner at this desk can make here.' }, 403); return false; } return true; };
  const fail = (res, e) => ctx.json(res, { error: e.status < 500 || e.code ? e.message : ctx.plainFailure(e).line, code: e.code || null, held: !!e.held }, e.status || 500);

  ctx.route('GET', '/make/presets', (req, res) => ctx.json(res, { presets }));
  ctx.route('GET', '/make/paths', async (req, res) => {
    try { const list = await media.list(); ctx.json(res, { kinds: Object.fromEntries(KINDS.map((k) => [k, pathsFor(k, list)])) }); } catch (e) { fail(res, e); }
  });
  // the cost line and the where line, before the press
  ctx.route('GET', '/make/estimate', (req, res, { query }) => {
    const kind = KINDS.includes(query.kind) ? query.kind : 'picture';
    const est = media.estimate({ kind, provider: query.provider, prompt: query.prompt || '', seconds: Number(query.seconds) || undefined });
    const inputs = Array.from({ length: Math.min(4, Number(query.pictures) || 0) }, () => ({ kind: 'picture' }));
    ctx.json(res, { cost: costFace(est.line), free: !!est.free, known: !est.unknown, why: est.why || null, trains: est.trains?.line || null, upload: media.uploadLine({ kind, provider: query.provider, inputs }) });
  });
  ctx.route('POST', '/make', async (req, res, { body, owner }) => {
    if (!own(res, owner)) return;
    try {
      const kind = KINDS.includes(body?.kind) ? body.kind : null;
      if (!kind) return ctx.json(res, { error: 'Choose picture, video, speech or music.' }, 400);
      const prompt = withPresets(body.prompt, body.presets, presets);
      if (!String(body.prompt || '').trim()) return ctx.json(res, { error: 'Write what to make first.' }, 400);
      const inputs = await readInputs(body.inputs);
      // a face or a voice in a file: only with the person's tick, checked here and again at the door; nothing is sent without it
      if (inputs.length && body.rights !== true) return ctx.json(res, { error: 'Tick that you have the right to use the faces in this picture. Without it nothing is sent or made.', code: 'no_consent' }, 400);
      const ac = new AbortController();
      const t = keep({ id: 'mt_' + crypto.randomBytes(5).toString('hex'), kind, words: String(body.prompt).trim().slice(0, 300), state: 'waiting', line: 'Waiting for your yes', provider: body.provider || '', at: new Date().toISOString() });
      live.set(t.id, ac);
      const args = { kind, prompt, inputs, rights: body.rights === true, provider: body.provider || undefined, size: body.size || undefined, seconds: Number(body.seconds) || undefined, owner: true, chatId: 'make', signal: ac.signal };
      media.submit(args).then((j) => keep({ ...t, state: 'running', line: '', jobId: j.id, provider: j.providerName, cost: costFace(j.cost?.line) }))
        .catch((e) => keep({ ...t, state: e.held ? 'held' : ac.signal.aborted ? 'stopped' : 'failed', line: ac.signal.aborted ? 'Stopped' : String(e.message || 'It could not be made.').slice(0, 200) }))
        .finally(() => live.delete(t.id));
      ctx.json(res, { ticket: t.id });
    } catch (e) { fail(res, e); }
  });
  ctx.route('GET', '/make/jobs', (req, res) => ctx.json(res, { jobs: jobList() }));
  ctx.route('POST', '/make/jobs/:id/stop', (req, res, { params, owner }) => {
    if (!own(res, owner)) return;
    const t = tickets().find((x) => x.id === params.id || x.jobId === params.id);
    if (t && !t.jobId) { live.get(t.id)?.abort('stopped'); if (t.state === 'waiting') keep({ ...t, state: 'stopped', line: 'Stopped' }); }
    else if (t) media.stop(t.jobId);
    ctx.json(res, { jobs: jobList() });
  });
  // the gallery: the person's own folder, newest first; the page groups it by month
  ctx.route('GET', '/make/gallery', (req, res, { query }) => ctx.json(res, { items: media.gallery({ kind: KINDS.includes(query.kind) ? query.kind : null }).map((x) => ({ ...x, month: x.file.split('/')[1], cost: costFace(x.cost) })) }));
  ctx.route('GET', '/make/file', (req, res, { query, owner }) => {
    if (!owner) { res.writeHead(403, { 'content-type': 'text/plain' }); return res.end('Only the owner'); }
    let file = null;
    try {
      const rel = String(query.path || '');
      if (!/^make\/\d{4}-\d{2}\/[\w.-]+$/.test(rel)) throw new Error('bad');
      const root = fs.realpathSync(ctx.workspacePath('make')); const abs = ctx.workspacePath(...rel.split('/'));
      if (fs.lstatSync(abs).isSymbolicLink() || !fs.realpathSync(abs).startsWith(root + path.sep) || !fs.statSync(abs).isFile()) throw new Error('bad');
      file = abs;
    } catch { file = null; }
    const type = file && FILE_MIME[path.extname(file).toLowerCase()];
    if (!type) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; sandbox" });
    fs.createReadStream(file).pipe(res);
  });
  // the person's own choice: a picture program on this PC or one of his own devices (ComfyUI), and a graph he saved in it
  ctx.route('POST', '/make/comfy', (req, res, { body, owner }) => {
    if (!own(res, owner)) return;
    try { ctx.json(res, media.setComfy({ on: body?.on !== false, baseUrl: body?.baseUrl || undefined })); } catch (e) { fail(res, e); }
  });
  ctx.route('POST', '/make/comfy/graph', (req, res, { body, owner }) => {
    if (!own(res, owner)) return;
    try { ctx.json(res, { graphs: media.saveGraph(String(body?.kind || ''), body?.graph) }); } catch (e) { fail(res, e.status ? e : Object.assign(e, { status: 400, message: 'That is not a ComfyUI graph saved with "Save (API)".' })); }
  });
  // the person's own word that his plan with a provider is free (its calls then cost nothing), and providers he adds as
  // data: an address, what it makes, a price if he knows it, and a key that is kept and never given back
  ctx.route('POST', '/make/plan', (req, res, { body, owner }) => {
    if (!own(res, owner)) return;
    const provider = String(body?.provider || '');
    if (!PLAN_FREE.has(provider)) return ctx.json(res, { error: 'That provider has no free plan to mark.' }, 400);
    try { ctx.json(res, { plans: media.setPlan(provider, body?.plan === 'free' ? 'free' : null) }); } catch (e) { fail(res, e); }
  });
  ctx.route('POST', '/make/api', (req, res, { body, owner }) => {
    if (!own(res, owner)) return;
    try { ctx.json(res, media.addApi(body?.entry || {}, body?.key ? String(body.key) : null)); } catch (e) { fail(res, e); }
  });
  ctx.route('POST', '/make/api/remove', (req, res, { body, owner }) => {
    if (!own(res, owner)) return;
    try { media.removeApi(String(body?.id || '').replace(/^added:/, '')); ctx.json(res, { ok: true }); } catch (e) { fail(res, e); }
  });
  return { close() { for (const ac of live.values()) ac.abort('stopped'); close(); } };
}
