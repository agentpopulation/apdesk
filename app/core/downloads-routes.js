// Routes for the downloads service and the local engine. Registered from app/server.js with one line:
//   ...(await import('./core/downloads-routes.js')).downloadRoutes(core, sessionOk),
// It makes core.downloads (the service) and core.localEngine (llama-server and its model, modules/models/local-engine.js),
// hands the engine to the model door as its local provider, and answers:
//   GET  /api/downloads                       every download with its state, and { active, total } for the top bar
//   POST /api/downloads/:id/pause|resume|cancel   owner only
//   GET  /api/local-engine                    the engine card: state, model, sizes, licence
//   GET  /api/local-engine/plan[?model=id][&fresh=1]   what would be downloaded for this PC (the first-start box shows this); fresh=1 scans the memory again
//   POST /api/local-engine/get { model? }     start both downloads; each asks the owner first. Owner only.
//   POST /api/local-engine/choose { model }   pick another model from the list. Owner only.
//   POST /api/local-engine/stop | remove      owner only; remove deletes <data>/llama and frees its space
//   POST /api/local-engine/switch { on }      Local engine: on / off. Owner only.
//   POST /api/local-engine/keep-loaded { on } start at desk start and never stop for being idle. Owner only.
import { sendJson } from './modules.js';
import { Downloads } from './downloads.js';
import { LocalEngine } from '../../modules/models/local-engine.js';
import { hubLine } from '../../modules/models/hub.js';
const HUB_CODES = new Set(['offline', 'halted', 'rate', 'refused', 'unreachable', 'http']);

export function downloadRoutes(core, sessionOk) {
  if (!core.downloads) core.downloads = new Downloads({ storage: core.storage, settings: core.settings, panic: core.panic, events: core.events, approval: core.approval, roots: [core.storage.dataDir], log: core.log });
  if (!core.localEngine) {
    core.localEngine = new LocalEngine({ storage: core.storage, panic: core.panic, events: core.events, downloads: core.downloads, dataDir: core.storage.dataDir, log: core.log });
    core.model.localEngine = core.localEngine;   // desk.stop runs Panic's stop hooks with 'Shutting down': both close then
  }
  // the owner's optional Hugging Face token (Providers and keys): read when a call is made, sent to huggingface.co only
  const hfToken = () => core.services?.get?.('huggingface') ?? null;
  core.downloads.authFor = (name) => name === 'huggingface' ? hfToken() : null;
  core.localEngine.hubToken = hfToken;
  const models = () => core.modules?.api?.('models') || null;
  const hubAnswer = async (res, fn) => { try { sendJson(res, await fn()); } catch (e) { sendJson(res, { error: HUB_CODES.has(e?.code) ? hubLine(e) : String(e?.message || e), code: e?.code || undefined, wait: e?.wait || undefined }, (e?.code === 'http' ? 502 : e?.status) || (e?.code === 'rate' ? 429 : e?.code === 'offline' || e?.code === 'halted' ? 409 : 502)); } };
  const dl = core.downloads; const eng = new Proxy({}, { get: (_, k) => { const e = core.localEngine; const v = e[k]; return typeof v === 'function' ? v.bind(e) : v; } });   // read per call: tests swap in an engine with stand-in pins
  const owner = (req, res) => { if (sessionOk(req)) return true; sendJson(res, { error: 'Only the owner can do this, from the desk window.' }, 403); return false; };
  const answer = async (res, fn) => { try { sendJson(res, await fn()); } catch (e) { sendJson(res, { error: String(e?.message || e), code: e?.code || undefined }, e?.status || 400); } };
  return {
    'GET /api/downloads': (req, res) => sendJson(res, dl.list()),
    'POST /api/downloads/:id/pause': (req, res, { params }) => owner(req, res) && answer(res, () => dl.pause(params.id)),
    'POST /api/downloads/:id/resume': (req, res, { params }) => owner(req, res) && answer(res, () => dl.resume(params.id)),
    'POST /api/downloads/:id/cancel': (req, res, { params }) => owner(req, res) && answer(res, () => dl.cancel(params.id)),
    'GET /api/local-engine': (req, res) => sendJson(res, eng.status()),
    'GET /api/local-engine/plan': (req, res, { query }) => answer(res, () => eng.plan(query.model ? String(query.model) : null, { fresh: query.fresh === '1' })),
    'POST /api/local-engine/get': (req, res, { body }) => owner(req, res) && answer(res, () => eng.get({ owner: true, modelId: body?.model ? String(body.model) : null })),
    'POST /api/local-engine/choose': (req, res, { body }) => owner(req, res) && answer(res, () => eng.choose(String(body?.model || ''), true)),
    'POST /api/local-engine/stop': (req, res) => owner(req, res) && answer(res, async () => { await eng.stop('owner'); return eng.status(); }),
    'POST /api/local-engine/remove': (req, res) => owner(req, res) && answer(res, () => eng.remove(true)),
    'POST /api/local-engine/switch': (req, res, { body }) => owner(req, res) && answer(res, () => eng.setOn(body?.on !== false, true)),
    'POST /api/local-engine/keep-loaded': (req, res, { body }) => owner(req, res) && answer(res, () => eng.setKeepLoaded(body?.on === true, true)),
    // Find more models (Hugging Face) and the starter set for this PC (modules/models/hub.js, local-engine.js)
    'GET /api/local-engine/hub/search': (req, res, { query }) => hubAnswer(res, () => eng.hubSearch({ q: String(query.q || ''), kind: query.kind ? String(query.kind) : null })),
    'GET /api/local-engine/hub/files': (req, res, { query }) => hubAnswer(res, () => eng.hubFiles(String(query.repo || ''))),
    'GET /api/local-engine/hub/new': (req, res) => hubAnswer(res, () => eng.hubNew({ online: core.settings.get('online') !== false })),
    'POST /api/local-engine/hub/add': (req, res, { body }) => owner(req, res) && answer(res, () => eng.hubAdd({ owner: true, repo: String(body?.repo || ''), path: String(body?.path || '') })),
    'GET /api/local-engine/starter': (req, res) => answer(res, async () => eng.starter(await models()?.categories?.())),
    'POST /api/local-engine/starter': (req, res, { body }) => owner(req, res) && answer(res, async () => {
      const r = await eng.starterGet({ owner: true, keys: body?.keys, cats: await models()?.categories?.(), approval: core.approval, pullFromSet: (tag, id) => models()?.pullFromSet?.(tag, id) });
      const { done, ...out } = r; return out;
    }),
    // Your kit (modules/models/kit.js): read only; its download is the starter set's one approval (askForSet)
    'GET /api/local-engine/kit': (req, res) => answer(res, async () => eng.kit(await kitFacts())),
    'POST /api/local-engine/kit': (req, res, { body }) => owner(req, res) && answer(res, async () => {
      const r = await eng.kitGet({ owner: true, keys: body?.keys, facts: await kitFacts(), approval: core.approval, pullFromSet: (tag, id) => models()?.pullFromSet?.(tag, id) });
      const { done, ...out } = r; return out;
    }),
  };
  /** What the kit reads: the owner's role and country, the scan reader and Ollama, the last answers and the keys' last tests. */
  async function kitFacts() {
    const S = (k) => core.settings.get(k);
    // a key the model door holds now: the same test as its own hold (model-door.js chat), Paid model calls off and a call that
    // is not known to cost nothing; OpenRouter is not held (its free models are called while the switch is off)
    const held = (pid, keyId) => core.model.keyHeld(pid, keyId);
    return { role: S('role') || null, country: S('country') || null, routerOn: S('router.enabled') !== false, online: S('online') !== false,
      cats: await models()?.categories?.(), calls: core.model.lastCalls?.() || {}, keys: models()?.kitKeys?.(held) || [],
      filesOn: typeof core.modules?.isOn === 'function' ? core.modules.isOn('files') : null };
  }
}
