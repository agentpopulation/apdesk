// Get more from your desk (module 36): what the desk holds now, as plain facts for the page (ui-rows.js makes the words).
// Read only. It never takes, shows or logs a key: from every list it keeps only "added" or not, and the date of a real
// answer. It adds, downloads and switches on nothing.
import fs from 'node:fs';
import { PROVIDERS as SEARCH } from '../search/providers.js';
import { NO_LOCAL_VISION, PROVIDERS as MODEL_PROVIDERS } from '../../app/core/model-door.js';
import { FIRST_PROVIDERS } from './ui-rows.js';
import { PLACES, makeLook } from './found.js';

const CATEGORIES = (() => { try { return JSON.parse(fs.readFileSync(new URL('../models/categories.json', import.meta.url), 'utf8')).categories || []; } catch { return []; } })();
const EMBED_NAME = /embed|bge|minilm|nomic/i;          // the model door's own test for an embedding model (embedOn)
const EMBED_KEYS = ['openai', 'gemini', 'mistral', 'together'];   // the providers the door asks for embeddings
const sees = (pid, model) => { const re = MODEL_PROVIDERS[pid]?.visionModels; try { return !!(re && model && new RegExp(re, 'i').test(model)); } catch { return false; } };

/** The keyless search engines, by their own labels in the Search module, and the owner's own SearXNG when found. */
export function keylessSearch() {
  return SEARCH.filter(p => p.kind === 'keyless').map(p => p.label.replace(/\s*\(.*\)$/, '')).concat(SEARCH.some(p => p.kind === 'sidecar') ? ['your own SearXNG when one runs on this PC'] : []);
}

export async function gather(ctx) {
  const S = (k) => ctx.settings.get(k);
  const mods = ctx.modules.list();
  const modState = (id) => { const m = mods.find(x => x.id === id); return !m ? 'absent' : m.on ? 'on' : 'off'; };
  const api = (id) => { try { return ctx.modules.api(id); } catch { return null; } };
  const active = await ctx.model.active().catch(() => []);
  const last = (() => { try { return ctx.model.lastCalls() || {}; } catch { return {}; } })();
  const learned = (() => { try { return ctx.model.learned() || { rows: [], days: 7 }; } catch { return { rows: [], days: 7 }; } })();
  const keys = (() => { try { return ctx.model.keys.list() || {}; } catch { return {}; } })();
  const named = ctx.model.providers();
  const answered = (pid) => last[pid]?.ok ? { at: last[pid].at } : null;
  const missed = (pid) => last[pid] && !last[pid].ok ? { at: last[pid].at } : null;
  // LM Studio on this PC, added through the Custom provider by Found on this PC: a model on this PC, not an online key
  const lm = lmKey(ctx);
  const lmRec = (ok) => { const r = lmCall(keys, last, lm); return r && r.ok === ok ? { at: r.at } : null; };
  const customOthers = (keys.custom || []).some(k => k.enabled && k.id !== lm?.id);

  // ---- online providers: the four named first, then the rest in providers.json order
  const order = [...FIRST_PROVIDERS.filter(id => named[id]), ...Object.keys(named).filter(id => !FIRST_PROVIDERS.includes(id))];
  const providers = order.map(id => {
    const added = (keys[id] || []).some(k => k.enabled && k.id !== lm?.id);
    return { id, name: named[id].name, freeNote: named[id].freeNote || null, added, worked: added ? answered(id) : null, failed: added && !answered(id) ? missed(id) : null };
  });

  // ---- chat now: the first step of the door's own chain that can answer (the door's learned order says if it is local)
  const by = (p) => active.find(a => a.provider === p);
  const router = by('router'); const ollama = by('ollama'); const llama = by('llama');
  const can = (c) => {
    const p = c.provider;
    if (p === 'router') return !!(router?.ok && (router.models || []).length);
    if (p === 'ollama') return !!(ollama?.ok && (ollama.models || []).some(n => !EMBED_NAME.test(n)));
    if (p === 'llama') return !!llama?.ok;
    if (String(p).startsWith('lan:')) return !!by(p);
    return !!by(p);
  };
  const chain = (() => { try { return ctx.model.resolve(null).chain || []; } catch { return []; } })();
  const usable = chain.filter(can);
  const localFirst = (() => { try { return ctx.model.firstWait({ purpose: 'chat', messages: [] }).local; } catch { return false; } })();
  const localStep = usable.find(c => c.provider === 'ollama' || c.provider === 'llama');
  const step = localFirst && localStep ? localStep : usable[0];
  const online = S('online') !== false;
  const chat = !step ? { now: online ? 'none' : 'offline' }
    : step.provider === 'ollama' || step.provider === 'llama' ? { now: 'local' }
    : step.provider === 'router' ? { now: 'free' }
    : step.provider === 'custom' && lm && !customOthers ? { now: 'lmstudio', worked: lmRec(true), failed: lmRec(false) }
    // a step in the network or on a key carries its own record: "runs" only after a real answer, and a last try with no answer is said
    : String(step.provider).startsWith('lan:') ? { now: 'lan', name: by(step.provider)?.label || 'a PC in your network', worked: answered(step.provider), failed: missed(step.provider) }
    : { now: 'key', name: named[step.provider]?.name || step.provider, worked: answered(step.provider), failed: missed(step.provider) };
  // a model on another PC in the network that chat can use (for the local row's "Without it")
  const lanStep = usable.find(c => String(c.provider).startsWith('lan:'));
  chat.lan = lanStep ? (by(lanStep.provider)?.label || 'a PC in your network') : null;
  chat.free = can({ provider: 'router' }) || (S('router.enabled') !== false && S('router.builtin') !== false);

  // the Free API's record on this desk (chat calls in the door's learned days)
  const fr = learned.rows.filter(r => r.provider === 'router' && r.purpose === 'chat');
  const freeApi = fr.length ? { days: learned.days, calls: fr.reduce((n, r) => n + r.calls, 0), ok: fr.reduce((n, r) => n + r.ok, 0), medianMs: fr.length === 1 ? fr[0].medianMs : null } : null;

  // ---- a model on this PC: the desk's own engine (installed) or a chat model in Ollama
  const olChat = ollama?.ok ? (ollama.models || []).filter(n => !EMBED_NAME.test(n)) : [];
  const local = { here: !!llama || olChat.length > 0 || !!lm, name: llama?.name || olChat[0] || (lm ? `${lm.meta?.model || 'a model'} in LM Studio` : null), worked: answered('llama') || answered('ollama') || lmRec(true), lmOnly: !llama && !olChat.length && !!lm, lmKeyId: lm?.id || null };

  // ---- search keys (search services only, the ones a part of the desk uses)
  const services = (ctx.services?.list?.() || []);
  const svcOut = (s) => {
    const on = (s.keys || []).filter(k => k.enabled);
    const ok = on.filter(k => k.test?.ok).sort((a, b) => String(b.test.at).localeCompare(String(a.test.at)))[0];
    const bad = !ok ? on.filter(k => k.test && !k.test.ok && !k.test.skipped).sort((a, b) => String(b.test.at).localeCompare(String(a.test.at)))[0] : null;
    return { id: s.id, name: s.name, free: s.free || null, added: !!(s.hasKey && s.enabled), worked: ok ? { at: ok.test.at } : null, failed: bad ? { at: bad.test.at } : null, testKey: on[0]?.id || null };
  };
  const search = { keyless: keylessSearch(), services: services.filter(s => s.kind === 'search' && s.built !== false).map(svcOut) };
  try { search.guide = api('search')?.health?.().guide || null; } catch {}
  const eleven = services.find(s => s.id === 'elevenlabs');

  // ---- the other modules, each through its own status answer; a module that is off or absent is said so
  const mail = (() => { const m = api('mail'); if (!m) return {}; try { if (typeof m.ready === 'function') return m.ready(); return { added: (m.accounts?.() || []).length > 0 }; } catch { return {}; } })();
  const voiceSt = (() => { try { return api('voice')?.status?.() || null; } catch { return null; } })();
  const voice = { whisper: !!(voiceSt?.whisper?.found && voiceSt.whisper.model), piper: !!(voiceSt?.piper?.found && voiceSt.piper.voice), eleven: eleven ? svcOut(eleven) : null };
  const chSt = (() => { try { return api('channels')?.status?.() || null; } catch { return null; } })();
  const alerts = { telegram: { added: !!chSt?.telegram?.hasToken, listening: chSt?.telegram?.state === 'listening' }, ntfy: { on: !!chSt?.ntfy?.on } };
  const servers = (() => { try { return api('connect')?.servers?.() || []; } catch { return []; } })();
  const connect = { added: servers.length > 0, worked: servers.some(s => (s.tools || []).length > 0) };
  const company = { told: !!(String(S('companyName') || '').trim() || String(S('business.about') || '').trim()) };

  // ---- by what you want to do: what the door knows is here, and the desk's own records of a real call
  const did = (purpose) => learned.rows.some(r => r.purpose === purpose && r.ok > 0) ? { days: learned.days } : null;
  const ocrModel = String(S('ocr.model') || '').trim();
  const kinds = {
    ocr: { here: !!(ocrModel && ollama?.ok && (ollama.models || []).includes(ocrModel)), onlineOnly: active.some(a => a.kind === 'keyed' && a.ok && sees(a.provider, a.model)), worked: did('vision'), noneLine: NO_LOCAL_VISION },
    embeddings: { here: (ollama?.ok && (ollama.models || []).some(n => EMBED_NAME.test(n))) || EMBED_KEYS.some(p => (keys[p] || []).some(k => k.enabled)), worked: did('embed') },
    speech: { here: voice.whisper || !!voice.eleven?.added },
    voices: { here: voice.piper || !!voice.eleven?.added },
  };

  const modules = Object.fromEntries(['mail', 'voice', 'channels', 'connect', 'company', 'memory', 'search', 'files'].map(id => [id, modState(id)]));
  return {
    online, chat, providers, freeApi, local, search, mail: { added: !!mail.added, fetched: !!mail.fetched }, voice, alerts, connect, company, kinds, modules,
    categories: CATEGORIES.filter(c => ['ocr', 'embeddings', 'speech', 'voices'].includes(c.id)).map(c => ({ id: c.id, name: c.name, say: c.say })),
    stayLocal: S('ui.stayLocal') === true,
  };
}

/** LM Studio is used through the Custom (OpenAI-compatible) provider, at its usual address on this PC. */
export const LMSTUDIO_URL = 'http://127.0.0.1:1234/v1';
/** The door's last Custom call when it can only have gone through the LM Studio key: the same model, made on or after
 *  the key was added, and no other Custom key switched on that could call a model of that name. The door's call records
 *  keep no key, so a call that may have gone through another key is not counted. */
export function lmCall(keys, last, lm) {
  const r = last?.custom; const model = lm?.meta?.model;
  if (!lm || !r || !model || r.model !== model || !after(r.at, lm.created)) return null;
  const others = (keys?.custom || []).filter(k => k.enabled && k.id !== lm.id && (!k.meta?.model || k.meta.model === model));
  return others.length ? null : r;
}
/** a on or after b (two ISO times); false when either is not a time */
const after = (a, b) => { const x = Date.parse(a); const y = Date.parse(b); return Number.isFinite(x) && Number.isFinite(y) && x >= y; };
const lmKey = (ctx) => { try { return (ctx.model.keys.list().custom || []).find(k => k.enabled && String(k.meta?.baseUrl || '').replace(/\/$/, '') === LMSTUDIO_URL) || null; } catch { return null; } };

/** What was found, and for each server whether the owner pressed Use these models and what the door's records say since. */
export async function foundState(ctx, look) {
  const v = await look();
  const last = (() => { try { return ctx.model.lastCalls() || {}; } catch { return {}; } })();
  const rec = (r) => r ? (r.ok ? { worked: { at: r.at } } : { failed: { at: r.at } }) : {};
  const places = v.places.map(p => {
    // Ollama: only a call made on or after the owner's press speaks for the row
    if (p.id === 'ollama') { const press = ctx.kv.get('found.ollama', null); const r = press && last.ollama && after(last.ollama.at, press.at) ? last.ollama : null; return { ...p, used: !!press, ...rec(r) }; }
    const k = lmKey(ctx);
    const keys = (() => { try { return ctx.model.keys.list() || {}; } catch { return {}; } })();
    return { ...p, used: !!k, keyId: k?.id || null, ...rec(lmCall(keys, last, k)) };
  });
  return { at: v.at, places };
}

export async function activate(ctx) {
  ctx.route('GET', '/state', async (req, res, { owner }) => {
    if (!owner) return ctx.json(res, { error: 'This page opens only at the desk itself.' }, 403);
    try { ctx.json(res, await gather(ctx)); }
    catch (e) { ctx.log('state failed', e?.message || e); ctx.json(res, { error: ctx.plainFailure(e).line }, 500); }
  });
  // Found on this PC: read only when the greeting or this page asks, at most once a minute
  const look = makeLook({ fetch: (u, i) => ctx.fetch(u, i), halted: () => !!ctx.panic?.halted });
  ctx.route('GET', '/found', async (req, res, { owner }) => {
    if (!owner) return ctx.json(res, { error: 'This page opens only at the desk itself.' }, 403);
    try { ctx.json(res, await foundState(ctx, look)); }
    catch (e) { ctx.log('found failed', e?.message || e); ctx.json(res, { error: ctx.plainFailure(e).line }, 500); }
  });
  // The owner's press of Use these models. Ollama: the door's Ollama provider (it lists Ollama's models while it answers);
  // the press is kept as his choice. LM Studio: the answer names what the page adds as a Custom provider through Models.
  ctx.route('POST', '/found/use', async (req, res, { owner, body }) => {
    if (!owner) return ctx.json(res, { error: 'This is chosen only at the desk itself.' }, 403);
    const p = PLACES.find(x => x.id === body?.which);
    if (!p) return ctx.json(res, { error: 'Choose Ollama or LM Studio.' }, 400);
    try {
      const f = (await look()).places.find(x => x.id === p.id);
      if (!f?.found) return ctx.json(res, { error: `${p.name} does not answer on this PC now. Start it, then try again.` }, 409);
      if (p.id === 'ollama') {
        ctx.kv.set('found.ollama', { at: new Date().toISOString() });
        ctx.activity('Ollama on this PC: you chose to use its models');
        return ctx.json(res, { ok: true, say: `Added. Chat can use the ${f.count === 1 ? 'model' : 'models'} in Ollama. Nothing was downloaded. It says Working after the first real answer.` });
      }
      if (lmKey(ctx)) return ctx.json(res, { ok: true, say: 'LM Studio is already added.' });
      if (!f.chat) return ctx.json(res, { error: 'LM Studio answers, but it lists no model that can chat. Load one in LM Studio, then try again.' }, 409);
      return ctx.json(res, { ok: true, add: { provider: 'custom', label: 'LM Studio on this PC', baseUrl: LMSTUDIO_URL, model: f.chat } });
    } catch (e) { ctx.log('found use failed', e?.message || e); ctx.json(res, { error: ctx.plainFailure(e).line }, 500); }
  });
  return { async deactivate() {} };
}
