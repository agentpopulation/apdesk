// Contract 2: the single model door. See contracts/MODEL-DOOR.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { id as makeId, now } from './storage.js';
import { SETTINGS_TOKEN } from './approval-door.js';

const CATALOG = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'providers.json'), 'utf8'));
export const PROVIDERS = CATALOG.providers;
export const FREE_ROUTER = CATALOG.freeRouter;
/** The one place that names the built-in free models: full on the Models page, short on reply labels, pills and notices. */
export const ROUTER_NAME = Object.freeze({ full: FREE_ROUTER.name, short: FREE_ROUTER.shortName });
/** Names of models that are not chat models. Used only when a provider's own list says nothing about what a model is for. */
export const NOT_CHAT_NAME = /embed|tts|audio|image|imagen|veo|aqa|whisper|moderation|guard|rerank|transcri|speech|dall-e|learnlm|computer-use/i;
/** Can this listed model chat? true or false from what the provider's list says about it (methods, kind, endpoints,
 *  output types); null when the list says nothing. */
export function chatKind(m) {
  if (!m || typeof m !== 'object') return null;
  if (Array.isArray(m.supportedGenerationMethods)) return m.supportedGenerationMethods.some(x => /^(generateContent|streamGenerateContent)$/.test(x));
  if (typeof m.capabilities?.completion_chat === 'boolean') return m.capabilities.completion_chat;
  if (Array.isArray(m.endpoints)) return m.endpoints.some(x => /chat/i.test(String(x)));
  if (typeof m.type === 'string' && m.type !== 'model') return /^(chat|language|text|llm)$/i.test(m.type);
  const out = m.architecture?.output_modalities || m.output_modalities;
  if (Array.isArray(out)) return out.includes('text');
  return null;
}
/** Keep the models that can chat. If the provider reports kinds for any model, those decide; otherwise the name check. */
export function chatOnly(list) {
  const kinds = list.some(m => m.chat === true || m.chat === false);
  return list.filter(m => kinds ? m.chat === true : !NOT_CHAT_NAME.test(m.id));
}
const isFreeOpenRouter = (m) => /:free$/.test(String(m || '')) || m === 'openrouter/free';
/** The ids a provider's maker allows only inside its own app (OpenCode's free models): never listed, never called. */
const appOnlyOf = (def) => def?.appOnlyModels ? new RegExp(def.appOnlyModels) : null;
/** How long a free host-and-model is skipped after it said no (per door: this.backoff; tests use short ones).
 *  busy: a 429 or a "retry after" notice that names no time (the anonymous limits are per minute);
 *  unavailable: the host says the model is unavailable or unknown; timeout: no answer in time; other: any other failure. */
export const BACKOFF = Object.freeze({ busyMs: 35000, unavailableMs: 30 * 60000, timeoutMs: 2 * 60000, otherMs: 20000, maxMs: 2 * 3600000 });
/** A local model's first call loads it into memory, which on a laptop can take minutes: its first-byte wait. */
export const LOCAL_FIRST_MS = 150000;
/** The wait for a local model's first word (firstWait). A model on this PC reads the whole prompt before it writes a word,
 *  41 to 69 tokens a second on a 4-processor PC without a graphics card (measured with Granite 4.2 3B, 4 Dec 2026), so the
 *  wait is sized from the request's characters at a careful 3 characters a token and 25 tokens a second, plus 30 seconds
 *  to load the model; never under minMs (the wait a hosted model gets) and never over maxMs. */
export const LOCAL_WAIT = Object.freeze({ minMs: 150000, maxMs: 600000, startMs: 30000, charsPerToken: 3, tokensPerS: 25 });
/** The characters a request sends: every message's text and the tools' descriptions. */
export function requestChars(o = {}) {
  const text = (c) => typeof c === 'string' ? c.length : Array.isArray(c) ? c.reduce((n, p) => n + (p?.type === 'text' ? String(p.text ?? '').length : 0), 0) : 0;
  let n = 0; for (const m of Array.isArray(o.messages) ? o.messages : []) n += text(m?.content) + (m?.tool_calls ? JSON.stringify(m.tool_calls).length : 0);
  return n + (Array.isArray(o.tools) && o.tools.length ? JSON.stringify(o.tools).length : 0);
}
/** How long a local model may read a request of this many characters before its first word. */
export function localWaitMs(chars) {
  const W = LOCAL_WAIT; const ms = W.startMs + (Math.max(0, Number(chars) || 0) / W.charsPerToken / W.tokensPerS) * 1000;
  return Math.round(Math.min(W.maxMs, Math.max(W.minMs, ms)));
}
// A free host that has not started answering by now is skipped, so several can be tried inside one chat turn's wait.
export const FREE_FIRST_MS = 25000;
/** A model list is read again after this long (the provider's /models; OpenRouter's is public). */
const CATALOG_TTL_MS = 5 * 60000;
// Attempts per call. The built-in router alone gives up to 4 targets, so 6 lets a call that the free router cannot answer
// still reach Ollama and the first keyed model (MODEL-DOOR.md, Choosing).
const MAX_ATTEMPTS = 6;
/** A streamed reply that sends nothing for this long is dropped and the next target is tried (per call: opts.streamGapMs). */
export const STREAM_GAP_MS = 45000;
/** No new hop starts after this long from the start of a call (per call: opts.deadlineMs). At least the chat's own wait. */
export const CHAT_DEADLINE_MS = 170000;
/** A wait a free host names that is this short or shorter is waited out inside the call, once, when nothing else answers. */
export const SHORT_WAIT_MS = 60000;
/** Wait `ms`, or less when the signal stops it first. */
const pause = (ms, signal) => new Promise((done) => {
  if (signal?.aborted) return done();
  const stop = () => { clearTimeout(tm); done(); };
  const tm = setTimeout(() => { signal?.removeEventListener?.('abort', stop); done(); }, Math.max(0, ms));
  signal?.addEventListener?.('abort', stop, { once: true });
});
// Free upstreams sometimes return their own notice as an ordinary reply (seen from Pollinations on 13 Nov 2026).
const NOTICE = /reached its budget|raise the key budget|enter\.pollinations\.ai|rate limit exceeded|quota exceeded|please sign in|model is (currently )?(unavailable|overloaded)/i;
/** Learning from the call log (MODEL-DOOR.md, Learning): the last `days` of calls, per kind of ask, provider and model.
 *  A candidate with fewer than `minCalls` calls there is not ranked; the table is read again after `ttlMs`. */
export const LEARN = Object.freeze({ days: 7, minCalls: 5, ttlMs: 60000 });
const DEFAULT_CHAIN = ['router', 'ollama', 'keyed'];
/** The context size a local model gets when the owner has set none, from this PC's memory (bytes): 4K under 8 GB, 8K under
 *  16 GB, 16K under 32 GB, else 32K. The model's own window caps it (contextTokens). */
export function localContextTokens(totalBytes) {
  const gb = Number(totalBytes) / 1024 ** 3;
  return !(gb >= 8) ? 4096 : gb < 16 ? 8192 : gb < 32 ? 16384 : 32768;
}
/** A local model at or under this many billion parameters is small: for research and tool turns it goes behind the keys. */
export const SMALL_PARAMS_B = 4;
/** The kinds of call a small local model goes behind the keys for: a research answer and the plan of a research turn. */
const SMALL_LAST = new Set(['research', 'plan']);
/** Is a local model small? By the size Ollama reports ("1.2B"), else the engine's own file size, else a size in its name (":1b"). */
export function smallModel({ params, bytes, name } = {}) {
  const p = String(params || '').match(/^\s*(\d+(?:\.\d+)?)\s*([BM])\b/i);
  if (p) return (p[2].toUpperCase() === 'M' ? Number(p[1]) / 1000 : Number(p[1])) <= SMALL_PARAMS_B;
  if (Number(bytes) > 0) return Number(bytes) < 3e9;   // a 4B model in 4-bit is about 2.5 GB
  const n = String(name || '').match(/[:\-_ ](\d+(?:\.\d+)?)b\b/i);
  return n ? Number(n[1]) <= SMALL_PARAMS_B : false;
}
const ENV_KEYS = ['OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GROQ_API_KEY', 'GEMINI_API_KEY', 'MISTRAL_API_KEY', 'DEEPSEEK_API_KEY', 'TOGETHER_API_KEY', 'FIREWORKS_API_KEY', 'CEREBRAS_API_KEY', 'XAI_API_KEY'];

const BIG = { input: 1e6, output: 1e6 };
// A day or month spend limit of 0: the owner has set no limits (a currency with no usual amounts, or a new currency).
// A payment then asks every time (approval door); a model call cannot be asked about before its cost is known, so a paid
// one is not made. The same words are on first start, after a currency change and in Payments.
export const NO_LIMITS = 'no limits';
export const PAID_OFF = 'paid model calls are off until you set limits in Settings › Payments and spend. Free and local models work.';
export const zeroLimit = (v) => v != null && v !== '' && Number(v) === 0;
const KV_NS = 'core.model';
// The modules that may add, switch and remove the owner's model keys. Named here, in the core, so a manifest cannot claim it.
// Models manages them; Vault shows and removes them and already holds the plain database door (modules.js PRIVILEGED_DB),
// so leaving it out would close nothing. core/modules.js names the module when it builds ctx.model (forModule(id)).
export const KEY_MODULES = new Set(['models', 'vault']);
/** Midnight at the start of the day (or of the month) that holds `ms`, in the owner's zone, as a Date. A zone this
 *  computer does not know falls back to the computer's own midnight. */
export function dayStart(ms, timeZone, month = false) {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: timeZone || undefined, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    const parts = (t) => Object.fromEntries(f.formatToParts(new Date(t)).filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]));
    const offset = (t) => { const p = parts(t); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000; };
    const p = parts(ms); const wall = Date.UTC(p.year, p.month - 1, month ? 1 : p.day);
    return new Date(wall - offset(wall - offset(ms)));   // the offset at midnight itself, so a day the clocks change starts right
  } catch { const d = new Date(ms); if (month) d.setDate(1); d.setHours(0, 0, 0, 0); return d; }
}   // a stand-in token count: does this route charge at all?
export class ModelError extends Error { constructor(code, message, extra = {}) { super(message); this.code = code; Object.assign(this, extra); } }

// ---------- a failure, as a person reads it
// Network codes that mean the request never left this PC (no network, no name lookup): the PC is not online.
const NOT_ONLINE = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH', 'EHOSTDOWN']);
/** The one plain line per kind of failure. The raw text goes to the desk's log only. */
export const FAILURE_LINES = Object.freeze({
  not_online: 'This PC is not online. Local models still work.',
  refused: 'The provider refused the request. Check the key in Models.',
  busy: 'The provider is busy right now. Try again in a minute.',
  no_credit: 'The provider wants payment: the key is out of credit. Check the key and its credit in Models.',
  timeout: 'No answer in time. Try again in a minute.',
  not_found: 'The provider does not have that. Pick another model in Models.',
  no_answer: 'Nothing answers at that address. Check that the program there is running.',
  broke: 'The connection broke. Try again.',
  provider_fault: 'The provider had a problem on its side. Try again later.',
  halted: 'Everything is stopped. Press Resume first.',
  stopped: 'Stopped.',
  offline: 'The desk is offline. Go online, or use a local model.',
  failed: 'Something went wrong on this PC. The details are in the desk\'s log.',
  too_long: 'This ask holds more text than the model can take at once. Start a new chat, or ask about a shorter part.',
});
/** What kind of failure this is: one of the keys of FAILURE_LINES. Read from codes and statuses, never from the words. */
export function failureKind(e) {
  if (!e || typeof e !== 'object') return 'failed';
  if (e.why && Object.hasOwn(FAILURE_LINES, e.why)) return e.why;
  if (e.code === 'halted') return 'halted';
  if (e.code === 'aborted' || e.name === 'AbortError') return 'stopped';
  if (e.code === 'offline') return 'offline';
  if (e.tooLong === true) return 'too_long';   // set from the provider's own answer (tooLongAnswer), at the one place it is read
  const codes = [e.code, e.cause?.code, e.cause?.cause?.code, ...(Array.isArray(e.cause?.errors) ? e.cause.errors.map(x => x?.code) : [])].filter(Boolean).map(String);
  if (codes.some(c => NOT_ONLINE.has(c))) return 'not_online';
  if (codes.includes('ECONNREFUSED')) return 'no_answer';
  if (e.name === 'TimeoutError' || e.code === 'timeout' || e.code === 'stalled' || codes.some(c => /^(ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT)$/.test(c))) return 'timeout';
  if (codes.some(c => /^(ECONNRESET|EPIPE|UND_ERR_SOCKET|UND_ERR_CLOSED)$/.test(c))) return 'broke';
  const s = Number(e.status);
  if (s === 401 || s === 403) return 'refused';
  if (s === 402) return 'no_credit';
  if (s === 429 || s === 503 || s === 529) return 'busy';
  if (s === 404) return 'not_found';
  if (s >= 500) return 'provider_fault';
  return 'failed';
}
/** A failure as one plain line plus a short code: { code, line }. The door's own errors and the desk's own plain
 *  sentences keep their words; anything else (a raw Node, fetch or database message) gets the line for its kind. */
export function plainFailure(e) {
  const code = failureKind(e);
  if (e instanceof ModelError) return { code: e.why || code, line: String(e.message) };
  if (code !== 'failed') return { code, line: FAILURE_LINES[code] };
  return { code, line: ownWords(e) ? String(e.message) : FAILURE_LINES.failed };
}
/** Is this the desk's own hand-written sentence? A plain Error with no cause, no system code (ENOENT, ERR_...) and no
 *  file-system fields, whose message holds no path or program text. Anything else is not shown. */
function ownWords(e) {
  if (!(e instanceof Error) || e.constructor !== Error || e.cause || !e.message) return false;
  if (e.code != null && !/^[a-z_]+$/.test(String(e.code))) return false;
  if (e.errno != null || e.syscall != null || e.path != null) return false;
  const m = String(e.message);
  return !/[\\/][\w.-]+[\\/]|[A-Za-z]:\\|\b(undefined|null|NaN)\b|[{}<>`]|\bE[A-Z]{3,}\b|\n/.test(m);
}
/** Why a whole call failed, from the kinds of its real tries (skipped steps are not tries). */
function callWhy(attempts, { late, busy }) {
  const real = attempts.filter(a => !a.skipped); const kinds = real.map(a => a.kind);
  const all = (k) => kinds.length > 0 && kinds.every(x => x === k);
  if (late) return 'timeout';
  if (all('not_online')) return 'not_online';
  if (busy || kinds.includes('busy')) return 'busy';
  if (all('no_credit')) return 'no_credit';
  for (const k of ['refused', 'timeout', 'not_found']) if (all(k)) return k;
  if (kinds.includes('too_long')) return 'too_long';
  if (!real.length && attempts.some(a => a.kind === 'spend_limit')) return 'spend_limit';
  if (!real.length && attempts.some(a => a.kind === 'no_vision')) return 'no_vision';
  if (!real.length && attempts.some(a => a.kind === 'no_tools')) return 'no_tools';
  return real.length ? 'failed' : 'not_available';
}
/** The door's own reason for skipping a local model on a turn with tools. */
const NO_TOOLS = 'this local model cannot use tools';
/** The door's own reason for skipping a model on a call that carries a picture. */
const NO_VISION = 'this model cannot read pictures';
/** The owner's sentence when a call asked for this PC only and no model here can see (Files' OCR shows it as it is). */
export const NO_LOCAL_VISION = 'No model on this PC can read pictures. Get one under Models, Downloads, OCR, or choose an online one for this file.';
/** Does this call need a model that can see? purpose 'vision', or any message part that is a picture. */
export function wantsVision(opts = {}) {
  return opts.purpose === 'vision' || (opts.messages || []).some(m => Array.isArray(m?.content) && m.content.some(p => p && (p.type === 'image_url' || p.type === 'image')));
}
/** The text of a message's content, whether a string or parts (a picture part adds nothing). */
export function textOf(c) { return Array.isArray(c) ? c.map(p => typeof p === 'string' ? p : p?.type === 'text' ? String(p.text ?? '') : '').filter(Boolean).join('\n') : String(c ?? ''); }
/** A message's content for Anthropic's Messages API: a string stays a string; parts become text and image blocks. */
export function anthropicContent(c) {
  if (!Array.isArray(c)) return String(c ?? '');
  const out = [];
  for (const p of c) {
    if (typeof p === 'string') { out.push({ type: 'text', text: p }); continue; }
    if (p?.type === 'text') { out.push({ type: 'text', text: String(p.text ?? '') }); continue; }
    if (p?.type === 'image_url') {
      const url = String(typeof p.image_url === 'string' ? p.image_url : p.image_url?.url || '');
      const d = /^data:(image\/(?:png|jpeg|jpg|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(url);
      if (d) out.push({ type: 'image', source: { type: 'base64', media_type: d[1].toLowerCase().replace('jpg', 'jpeg'), data: d[2].replace(/\s/g, '') } });
      else if (/^https:\/\//i.test(url)) out.push({ type: 'image', source: { type: 'url', url } });
      else throw new Error('A picture in this ask is not in a form this provider takes (PNG, JPEG, GIF or WebP).');
    }
  }
  return out;
}
const CALL_LINES = {
  not_online: FAILURE_LINES.not_online,
  busy: 'No model answered: the providers are busy. Try again in a minute, or add a free key or a local model in Models.',
  refused: 'No model answered: the provider refused the key. Check your keys in Models.',
  no_credit: 'No model answered: the key is out of credit or needs payment. Check the key and its credit in Models.',
  timeout: 'No model answered in time. Try again in a minute.',
  not_found: 'No model answered: the model was not found. Pick another one in Models.',
  no_tools: 'No model answered: this local model cannot use tools, and this needs them. Add a free key, or pick a local model that can use tools in Models.',
  no_vision: 'No model answered: none of your models can read pictures. Get one under Models, Downloads, OCR, or add a key for a model that can.',
  not_available: 'No model is available right now. Add a free key or start a local model in Models.',
  failed: 'No model answered. Try again in a minute, or check your keys in Models.',
  too_long: 'No model answered: this ask holds more text than your models can take at once. Start a new chat, or ask about a shorter part.',
};
/** The door's line for a request no model could take, naming the part that was too big: the desk's own instructions and
 *  tools, what this turn's steps found, the earlier messages of the chat, or the ask itself. */
/** The shape of a tool's result that the chat sends as a user message (modules/chat/coordinator.js, JSON and text-call paths). */
const TOOL_RESULT_MSG = /^Result of [a-z0-9_]+:\n/;
export function tooLongLine(o = {}) {
  const msgs = Array.isArray(o.messages) ? o.messages : [];
  const size = (list) => requestChars({ messages: list });
  // the owner's ask is the last user message that is not a tool's result: on the JSON and text-call paths the chat sends each
  // result as a user message in its own fixed shape ("Result of <tool>:" and a new line), never typed by the owner
  const lastUser = msgs.findLastIndex(m => m?.role === 'user' && !(typeof m.content === 'string' && TOOL_RESULT_MSG.test(m.content)));
  const desk = size(msgs.filter(m => m?.role === 'system')) + (Array.isArray(o.tools) && o.tools.length ? JSON.stringify(o.tools).length : 0);
  const ask = lastUser >= 0 ? size([msgs[lastUser]]) : 0;
  const found = lastUser >= 0 ? size(msgs.slice(lastUser + 1).filter(m => m?.role !== 'system')) : 0;
  const before = size(msgs.slice(0, Math.max(0, lastUser)).filter(m => m?.role !== 'system'));
  const top = Math.max(desk, ask, found, before);
  if (desk === top) return o.tools?.length
    ? 'No model answered: this model takes less text than the desk sends with its tools. Pick another model in Models.'
    : "No model answered: this model takes less text than the desk's own instructions for this ask. Pick another model in Models.";
  if (found === top) return 'No model answered: what the steps of this ask found holds more text than your models can take at once. Ask about a smaller part, or pick a model in Models that takes more text.';
  if (before === top) return 'No model answered: the earlier messages in this chat hold more text than your models can take at once. Start a new chat for this ask.';
  return CALL_LINES.too_long;
}
/** An abort that is a wait running out (the chat's own timer, a job's time limit), not the owner or Panic stopping it. */
const waitRanOut = (reason) => reason?.name === 'TimeoutError' || /^(no answer in time|late|timeout)$/i.test(String(reason ?? ''));

export class ModelDoor {
  constructor({ storage, settings, panic, agents, events, log = () => {}, fetchImpl = null }) {
    // no fetch given: the global one at the time of each call, so the Offline guard and its data-use count installed after
    // this door was made still see every call
    this.s = storage; this.settings = settings; this.panic = panic; this.agents = agents; this.events = events; this.log = log; this.fetch = fetchImpl || ((url, init) => globalThis.fetch(url, init));
    this.envKeys = [];            // { id, provider, label, value, baseUrl? } not persisted
    this.cooldown = new Map();    // provider|keyId -> until ms
    this.coolWhy = new Map();     // builtin router keyId -> { why: 'busy'|'unavailable'|'timeout'|'other', until }
    this.lastPick = new Map();    // builtin router keyId -> when it was last tried (spreads calls over the free models)
    this.backoff = { ...BACKOFF };
    this.cache = new Map();       // probe results
    this.last = new Map();        // provider -> the last real call's result, shown in Active now
    this.localEngine = null;      // the desk's own llama-server (core/downloads-routes.js sets it): provider 'llama'
    this.clock = () => Date.now(); // what "the last 7 days" counts from (tests use a fixed one)
    this.learnCache = null;       // { at, v } the learned table, read again after LEARN.ttlMs
    // key ids the provider itself said are on its free tier (a Gemini free-tier quota notice), kept across restarts
    this.reportedFree = new Set(); try { for (const k of this.s.kvGet(KV_NS, 'freeTierKeys', []) || []) this.reportedFree.add(k); } catch {}
    this.loadEnvKeys();
  }
  loadEnvKeys(env = process.env) {
    this.envKeys = [];
    for (const [pid, p] of Object.entries(PROVIDERS)) {
      if (pid === 'custom') continue;
      const v = env[p.env]; if (v) this.envKeys.push({ id: 'env:' + pid, provider: pid, label: 'from environment', value: v, enabled: true, created: now(), fromEnv: true });
    }
    if (env.LLM_BASE_URL && env.LLM_API_KEY) this.envKeys.push({ id: 'env:custom', provider: 'custom', label: 'from environment', value: env.LLM_API_KEY, enabled: true, created: now(), fromEnv: true, meta: { baseUrl: env.LLM_BASE_URL, model: env.LLM_MODEL || '' } });
    void ENV_KEYS;
  }

  // ---------- keys (secrets table, kind 'provider-key')
  keysFor(provider, includeValue = false) {
    const rows = this.s.all("SELECT * FROM secrets WHERE kind = 'provider-key' AND provider = ? ORDER BY created", provider).map(r => ({ id: r.id, provider: r.provider, label: r.label, value: r.value, enabled: !!r.enabled, created: r.created, meta: safeJson(r.meta) }));
    const all = [...rows, ...this.envKeys.filter(k => k.provider === provider)];
    return includeValue ? all : all.map(k => ({ ...k, value: mask(k.value) }));
  }
  listKeys() { const out = {}; for (const pid of Object.keys(PROVIDERS)) out[pid] = this.keysFor(pid); return out; }
  addKey(provider, value, label = '', meta = {}) {
    if (!PROVIDERS[provider]) throw new ModelError('bad_provider', 'Unknown provider');
    if (!value || typeof value !== 'string' || value.length < 8) throw new ModelError('bad_key', 'That key looks too short');
    const id = makeId('key_');
    this.s.run("INSERT INTO secrets (id, kind, provider, label, value, created, enabled, meta) VALUES (?, 'provider-key', ?, ?, ?, ?, 1, ?)", id, provider, label || `Key ${this.keysFor(provider).length + 1}`, value.trim(), now(), JSON.stringify(meta || {}));
    this.cache.clear(); this.events.emit('models', { change: 'key' });
    return { id, provider, label, value: mask(value), enabled: true };
  }
  /** The owner's word on a key: 'free' (its calls cost nothing), 'paid' (priced at the list price), or null (not known). */
  setKeyTier(id, tier) {
    if (tier !== 'free' && tier !== 'paid' && tier != null) throw new ModelError('bad_tier', 'A key is free, paid or not known.');
    const env = this.envKeys.find(k => k.id === id);
    if (env) env.meta = { ...(env.meta || {}), tier: tier || null };
    else { const r = this.s.get("SELECT meta FROM secrets WHERE kind = 'provider-key' AND id = ?", id); if (!r) throw new ModelError('no_key', 'That key is gone.'); this.s.run('UPDATE secrets SET meta = ? WHERE id = ?', JSON.stringify({ ...safeJson(r.meta), tier: tier || null }), id); }
    this.reported(id, false); this.events.emit('models', { change: 'key' });
  }
  /** Keep or drop a provider's free-tier report for a key, in the data folder so it holds after a restart. */
  reported(id, free) {
    if (free === this.reportedFree.has(id)) return;
    if (free) this.reportedFree.add(id); else this.reportedFree.delete(id);
    try { this.s.kvSet(KV_NS, 'freeTierKeys', [...this.reportedFree]); } catch (e) { this.log('free-tier note not saved', e.message); }
  }
  toggleKey(id, enabled) { this.s.run('UPDATE secrets SET enabled = ? WHERE id = ?', enabled ? 1 : 0, id); this.cache.clear(); this.events.emit('models', { change: 'key' }); }
  removeKey(id) { this.s.run('DELETE FROM secrets WHERE id = ?', id); this.reported(id, false); this.cache.clear(); this.events.emit('models', { change: 'key' }); }
  liveKeys(provider) { return this.keysFor(provider, true).filter(k => k.enabled && !this.onCooldown(provider, k.id)); }
  onCooldown(provider, keyId) { const u = this.cooldown.get(provider + '|' + keyId); return u && u > Date.now(); }
  cool(provider, keyId, ms) { this.cooldown.set(provider + '|' + keyId, Date.now() + ms); }

  // ---------- what is live
  get online() { return this.settings.get('online') !== false; }
  async probe(kind, fn, ttl = 30000) {
    const c = this.cache.get(kind); if (c && c.at > Date.now() - ttl) return c.v;
    let v; try { v = await fn(); } catch (e) { v = { ok: false, error: e.message }; }
    this.cache.set(kind, { at: Date.now(), v }); return v;
  }
  async routerModels() {
    if (!this.settings.get('router.enabled')) return { ok: false, error: 'off', models: [] };
    return this.probe('router', async () => {
      const r = await this.http(this.settings.get('router.baseUrl') + '/models', { headers: this.routerHeaders() }, 4000);
      if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, models: [] };
      const j = await r.json(); const list = (j.data || j.models || []).map(m => typeof m === 'string' ? m : m.id).filter(Boolean);
      return { ok: true, models: list };
    });
  }
  routerHeaders() { const k = this.liveKeys('custom').find(k => k.meta?.router); const key = this.settings.get('router.apiKey'); const h = {}; if (key) h.authorization = 'Bearer ' + key; else if (k) h.authorization = 'Bearer ' + k.value; return h; }
  async ollamaModels() {
    return this.probe('ollama', async () => {
      const r = await this.http(this.settings.get('ollama.baseUrl') + '/api/tags', {}, 2500);
      if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, models: [] };
      const j = await r.json(); return { ok: true, models: (j.models || []).map(m => ({ name: m.name, size: m.size, family: m.details?.family, parameters: m.details?.parameter_size, quant: m.details?.quantization_level })) };
    });
  }
  async lanNodes() { return (this.settings.get('network.lanNodes') || []).filter(n => n && n.baseUrl && n.enabled !== false); }
  /** The "Active now" list. */
  async active() {
    const out = [];
    const online = this.online;
    const [router, ollama] = await Promise.all([this.routerModels(), this.ollamaModels()]);
    if (this.settings.get('router.enabled')) {
      const builtin = !router.ok && this.settings.get('router.builtin') !== false;
      const ups = builtin ? this.upstreams().filter(u => u.enabled !== false).map(u => ({ ...u, models: this.upModels(u) })) : [];
      out.push({ provider: 'router', kind: 'router', label: ROUTER_NAME.full, shortLabel: ROUTER_NAME.short, ok: online && (router.ok || builtin), builtin, upstreams: ups.map(u => ({ id: u.id, name: u.name, models: u.models, limit: u.limit })), models: router.ok ? router.models : ups.flatMap(u => u.models), error: !online ? 'offline' : (router.ok || builtin ? null : router.error), model: router.ok ? this.routerDefault(router.models) : 'auto' });
    }
    out.push({ provider: 'ollama', kind: 'local', label: 'Ollama', ok: ollama.ok, models: (ollama.models || []).map(m => m.name), detail: ollama.models || [], error: ollama.error, model: this.ollamaDefault(ollama.models) });
    for (const [pid, p] of Object.entries(PROVIDERS)) {
      const keys = this.keysFor(pid).filter(k => k.enabled);
      if (!keys.length) continue;
      out.push({ provider: pid, kind: 'keyed', label: p.name, ok: online, keys: keys.length, models: [this.keyedDefault(pid)], model: this.keyedDefault(pid), error: online ? null : 'offline', last: this.last.get(pid) || null });
    }
    const le = this.localEngine?.brief?.(); if (le) out.push(le);
    for (const n of await this.lanNodes()) out.push({ provider: 'lan:' + n.id, kind: 'lan', label: n.name || n.baseUrl, ok: true, models: n.models || [], model: n.model || (n.models || [])[0] });
    return out;
  }
  routerDefault(list = []) { const want = this.settings.get('router.model'); if (want && want !== 'auto') return want; return list[0] || 'auto'; }
  ollamaDefault(list = []) { const want = this.settings.get('ollama.model'); const names = (list || []).map(m => m.name || m); if (want && names.includes(want)) return want; return names.find(n => !/embed|bge|minilm|nomic/i.test(n)) || names[0] || null; }
  keyedDefault(pid) { const want = this.settings.get(`provider.${pid}.model`); if (want) return want; const k = this.keysFor(pid, true).find(k => k.meta?.model); return k?.meta?.model || PROVIDERS[pid].defaultModel; }

  // ---------- choosing
  resolve(agentId) {
    const a = agentId ? this.agents.get(agentId) : null;
    const chain = [];
    if (a?.model?.main?.provider) chain.push({ ...a.model.main, why: 'agent main' });
    if (a?.model?.fallback?.provider) chain.push({ ...a.model.fallback, why: 'agent fallback' });
    const steps = this.settings.get('model.defaultChain') || ['router', 'ollama', 'keyed'];
    // the desk's own local model stands where Ollama stands in the chain, right after it, unless the chain names it
    const llama = this.localEngine?.usable?.() ? { provider: 'llama', model: null, why: 'default' } : null;
    for (const step of steps) {
      if (step === 'router') { if (this.settings.get('router.enabled')) chain.push({ provider: 'router', model: null, why: 'default' }); }
      else if (step === 'ollama') { chain.push({ provider: 'ollama', model: null, why: 'default' }); if (llama && !steps.includes('llama')) chain.push(llama); }
      else if (step === 'llama') { if (llama) chain.push(llama); }
      else if (PROVIDERS[step]) { if (this.keysFor(step).some(k => k.enabled)) chain.push({ provider: step, model: null, why: 'default key' }); }
      else if (step === 'keyed') { for (const pid of Object.keys(PROVIDERS)) if (this.keysFor(pid).some(k => k.enabled)) chain.push({ provider: pid, model: null, why: 'default key' }); for (const n of this.settings.get('network.lanNodes') || []) if (n?.enabled !== false && n?.baseUrl) chain.push({ provider: 'lan:' + n.id, model: n.model || null, why: 'lan' }); }
    }
    // the Free API on "auto" is the same step as the Free API with no model named: it is tried once
    const stepKey = (c) => c.provider + '|' + (c.provider === 'router' && c.model === 'auto' ? '' : c.model || '');
    const seen = new Set(); const uniq = chain.filter(c => { const k = stepKey(c); if (seen.has(k)) return false; seen.add(k); return true; }).map(c => ({ ...c, name: this.label(c.provider) }));
    // Offline: the chain that will really be used holds only local models. The full list is kept for the screen.
    const online = this.online;
    return { main: a?.model?.main || null, fallback: a?.model?.fallback || null, online, chain: online ? uniq : uniq.filter(c => this.isLocal(c.provider)), whenOnline: uniq };
  }
  isLocal(provider) { return provider === 'ollama' || provider === 'llama' || String(provider).startsWith('lan:'); }
  /** The steps a call walks, in order. For research, and for any call with tools, a small local model (Ollama's reported size,
   *  the engine's file size, or a size in its name) goes behind the keyed models, so a free key writes before a 1B model does.
   *  The plan of a research turn (purpose 'plan') is treated the same way.
   *  A plain chat keeps the owner's order. The owner turns the rule off with model.smallLocalLast = false. */
  async chainFor(agentId, opts = {}) {
    const chain = await this.walkFor(agentId, opts);
    // the owner's small helper model (model.small) goes first for small jobs, and only there; nothing is added without it
    const pick = opts.purpose === 'small' ? this.settings.get('model.small') : null;
    if (!pick || typeof pick !== 'object' || !pick.provider || !pick.model) return chain;
    return [{ provider: pick.provider, model: pick.model, why: 'small pick', name: this.label(pick.provider) }, ...chain.filter(c => !(c.provider === pick.provider && c.model === pick.model))];
  }
  async walkFor(agentId, opts = {}) {
    let chain = this.learnedChain(this.resolve(agentId).chain, opts.purpose);
    // the Ollama default step that is the same model as a step named before it is that step again: tried once
    const ol = chain.some(c => c.provider === 'ollama') ? await this.ollamaModels() : null;
    const olName = (c) => c.model || (ol?.ok ? this.ollamaDefault(ol.models) : null);
    const seen = new Set(); chain = chain.filter(c => { if (c.provider !== 'ollama') return true; const n = olName(c); if (n && seen.has(n)) return false; if (n) seen.add(n); return true; });
    if (!(SMALL_LAST.has(opts.purpose) || opts.tools?.length) || this.settings.get('model.smallLocalLast') === false) return chain;
    const small = [];
    for (const c of chain) if (await this.isSmallStep(c)) small.push(c);
    return small.length ? [...chain.filter(c => !small.includes(c)), ...small] : chain;
  }
  /** Is this chain step a small local model? Unknown is not small. */
  async isSmallStep(c) {
    try {
      if (c.provider === 'ollama') {
        const r = await this.ollamaModels(); if (!r.ok) return false;
        const name = c.model || this.ollamaDefault(r.models); const m = (r.models || []).find(x => x.name === name);
        return !!name && smallModel({ params: m?.parameters, name });
      }
      if (c.provider === 'llama') {
        const e = this.localEngine; if (!e?.usable?.()) return false;
        const st = e.status?.(); return smallModel({ bytes: st?.model?.size, name: e.modelId?.() });
      }
    } catch {}
    return false;
  }
  /** What an Ollama model says it can do (/api/show "capabilities"), or null when this Ollama does not say. */
  async ollamaCaps(model) { return (await this.ollamaShow(model))?.caps || null; }
  /** The model's own context window as Ollama reports it (model_info "<arch>.context_length"), or null when it does not say. */
  async ollamaWindow(model) { return (await this.ollamaShow(model))?.window || null; }
  async ollamaShow(model) {
    return this.probe('ollama-show:' + model, async () => {
      const r = await this.http(this.settings.get('ollama.baseUrl') + '/api/show', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model }) }, 2500);
      if (!r.ok) return { caps: null, window: null };
      const j = await r.json(); const info = j.model_info && typeof j.model_info === 'object' ? j.model_info : {};
      const w = Number(Object.entries(info).find(([k]) => /\.context_length$/.test(k))?.[1]);
      return { caps: Array.isArray(j.capabilities) ? j.capabilities : null, window: Number.isInteger(w) && w > 0 ? w : null };
    }, 300000);
  }
  /** The context size a local Ollama model is given: the owner's setting, else this PC's memory; never above the model's own window. */
  contextTokens(window) {
    const set = Number(this.settings.get('ollama.contextTokens'));
    const want = Number.isInteger(set) && set >= 2048 ? set : localContextTokens(os.totalmem());
    return window ? Math.min(want, window) : want;
  }

  // ---------- the call
  /** The wait for the first word of this request (the same object chat takes): { ms, local }. local: the first model the
   *  door would try is the desk's own engine or a local Ollama; ms is then sized from the request (localWaitMs), else the
   *  wait a hosted model gets. Read from what the door already knows, so it answers at once. */
  firstWait(o = {}) {
    const local = this.firstIsLocal(o);
    return { ms: local ? localWaitMs(requestChars(o)) : LOCAL_WAIT.minMs, local };
  }
  firstIsLocal(o = {}) {
    let chain = o.model?.provider ? [o.model] : this.learnedChain(this.resolve(o.agentId).chain, o.purpose);
    if (!this.online) chain = chain.filter(c => this.isLocal(c.provider));
    if (o.localOnly) return true;
    const tools = !!o.tools?.length; const vision = wantsVision(o);
    const smallLast = !o.model?.provider && (SMALL_LAST.has(o.purpose) || tools) && this.settings.get('model.smallLocalLast') !== false;
    const ol = this.cache.get('ollama')?.v;   // what Ollama last said, when it was asked
    let laterLocal = false;
    for (const c of chain) {
      if (c.provider === 'llama') {
        const e = this.localEngine; if (!e?.usable?.() || (tools && !e.toolsOk?.()) || (vision && e.visionOk?.() !== true)) continue;
        if (smallLast && smallModel({ bytes: e.status?.()?.model?.size, name: e.modelId?.() })) { laterLocal = true; continue; }
        return true;
      }
      if (c.provider === 'ollama') {
        if (ol && !ol.ok) continue;
        const name = c.model || (ol ? this.ollamaDefault(ol.models) : null); if (ol && !name) continue;
        const m = (ol?.models || []).find(x => x.name === name);
        if (smallLast && name && smallModel({ params: m?.parameters, name })) { laterLocal = true; continue; }
        return true;
      }
      if (c.provider === 'router') {
        if (!this.settings.get('router.enabled') || !this.online) continue;
        const own = this.cache.get('router')?.v;   // the owner's own router, when it was asked
        if (own?.ok || (!own && this.settings.get('router.builtin') === false)) return false;
        if (this.settings.get('router.builtin') !== false && this.builtinRouterTargets(null, tools, null, vision).length) return false;
        continue;   // every free host is held, or none is set up: the next step answers
      }
      if (PROVIDERS[c.provider] && !this.liveKeys(c.provider).length) continue;
      return false;   // a keyed model or a LAN node
    }
    return laterLocal;
  }
  async chat(opts) {
    if (this.panic.halted) throw new ModelError('halted', 'Everything is stopped. Press Resume first.');
    const signal = this.panic.child(opts.signal);
    try { return await this.chatOn(opts, signal); } finally { signal.release?.(); }   // the call is over: Panic lets go of it
  }
  async chatOn(opts, signal) {
    const online = this.online;
    let chain = opts.model?.provider ? [{ ...opts.model, why: 'explicit' }] : await this.chainFor(opts.agentId, opts);
    if (!online) chain = chain.filter(c => this.isLocal(c.provider));   // an explicit pick of an online model is refused offline too
    const vision = wantsVision(opts);
    // the caller asked for models on this PC only (Files' OCR unless the owner chose an online model for that file):
    // Ollama and the desk's own engine, never a LAN node or anything online, whatever the owner's chain says
    if (opts.localOnly) {
      chain = chain.filter(c => c.provider === 'ollama' || c.provider === 'llama');
      if (!opts.model?.provider) {
        if (!chain.some(c => c.provider === 'ollama')) chain.push({ provider: 'ollama', model: null, why: 'this PC only' });
        if (!chain.some(c => c.provider === 'llama') && this.localEngine?.usable?.()) chain.push({ provider: 'llama', model: null, why: 'this PC only' });
      }
      if (!chain.length) throw vision ? new ModelError('no_local_vision', NO_LOCAL_VISION, { attempts: [] }) : new ModelError('no_provider', 'No model on this PC is running. Start Ollama or get a local model in Models.');
    }
    if (!chain.length) throw new ModelError(online ? 'no_provider' : 'offline', online ? 'No model is set up. Add a key or start Ollama or the router in Models.' : 'The desk is offline and no local model is running. Start Ollama or go online.');
    const attempts = [];
    let busyUntil = 0;   // every free target of the router step was cooling down: the earliest one may answer then
    // a local model reads the whole prompt before its first word: its wait, and the call's deadline, follow the request's size
    const localWait = localWaitMs(requestChars(opts));
    const limit = Number(opts.deadlineMs) > 0 ? Number(opts.deadlineMs) : this.firstIsLocal(opts) ? Math.max(CHAT_DEADLINE_MS, localWait + 20000) : CHAT_DEADLINE_MS;
    let deadline = Date.now() + limit; let late = false;
    const needTools = !!opts.tools?.length;
    let shown = false;   // a target already streamed text: the caller is told to clear it before the next one streams
    const onDelta = opts.onDelta ? (d) => { shown = true; opts.onDelta(d); } : undefined;
    const hopOpts = { ...opts, onDelta, localWaitMs: localWait };
    // only real tries count toward the limit: a step that was not available, or was skipped, costs nothing
    const tried = () => attempts.filter(a => !a.skipped).length;
    /** One try of one target: the result, or null after a failure that was recorded (the next target is tried). */
    const tryOne = async (t) => {
      const t0 = Date.now();
      if (t.via) this.lastPick.set(t.keyId, t0);
      try {
        if (shown) { shown = false; try { opts.onReset?.(); } catch {} }
        const r = await this.callOne(t, hopOpts, signal, deadline - Date.now());
        const ms = Date.now() - t0;
        this.last.set(t.provider, { ok: true, at: now(), model: t.model, ms });
        if (t.provider === 'llama') this.localEngine?.touch?.();
        const rec = this.record({ ...opts, provider: t.provider, model: t.model, keyId: t.keyId, ok: true, ms, usage: r.usage });
        attempts.push({ provider: t.provider, model: t.model, ok: true, ms, callId: rec?.id ?? null, cost: rec?.cost ?? null });
        const label = this.label(t.provider, t.model, t.viaName);
        // a model that said the ask was too long for it is not passed over silently: the result says so in one sentence
        const long = attempts.find(a => a.kind === 'too_long');
        const notice = long ? `${this.label(long.provider, long.model)} could not take this much text at once, so ${label} answered.` : null;
        return { ...r, provider: t.provider, model: t.model, via: t.via || null, label, local: !!t.local, ms, attempts, fallbackUsed: attempts.length > 1, callId: rec?.id ?? null, cost: rec?.cost ?? null, ...(t.small ? { small: true } : {}), ...(notice ? { notice } : {}) };
      } catch (e) {
        const ms = Date.now() - t0;
        if (signal.aborted || e.name === 'AbortError' || e.code === 'aborted') {
          // the caller's wait ran out while this model was working: a failed call like any other, so Usage and the
          // learned order see it. The owner or Panic stopping it is not the model's failure and is not recorded.
          if (waitRanOut(signal.reason)) {
            const error = `No answer within ${Math.round(ms / 1000)} seconds: the wait ran out`;
            const rec = this.record({ ...opts, provider: t.provider, model: t.model, keyId: t.keyId, ok: false, ms, error });
            attempts.push({ provider: t.provider, model: t.model, ok: false, error, kind: 'timeout', ms, callId: rec?.id ?? null, cost: rec?.cost ?? null });
            this.last.set(t.provider, { ok: false, at: now(), model: t.model, error: short(error) });
          }
          throw new ModelError('aborted', 'Stopped.', { attempts });
        }
        const rec = this.record({ ...opts, provider: t.provider, model: t.model, keyId: t.keyId, ok: false, ms, error: e.message });
        attempts.push({ provider: t.provider, model: t.model, ok: false, error: e.message, kind: t.via && e.status === 402 ? 'busy' : failureKind(e), ms, callId: rec?.id ?? null, cost: rec?.cost ?? null });
        if (!this.last.get(t.provider)?.ok || this.last.get(t.provider).model === t.model) this.last.set(t.provider, { ok: false, at: now(), model: t.model, error: short(e.message) });
        if (e.freeTier && t.keyId) this.reported(t.keyId, true);   // the provider said this key is on its free tier
        if (t.via) { const b = this.backoffFor(e); const u = Date.now() + b.ms; this.cooldown.set('router|' + t.keyId, u); this.coolWhy.set(t.keyId, { why: b.why, until: u, named: !!b.named }); }
        else if (e.status === 429) this.cool(t.provider, (t.keyId || '-') + (t.via ? '' : '|' + t.model), /quota|per day|daily/i.test(e.message) ? 15 * 60000 : 60000);   // one model out of quota does not silence the key's other models
        else if (e.status === 401 || e.status === 403) this.cool(t.provider, t.keyId || '-', t.via ? 60000 : 10 * 60000);
        this.log('model', t.provider, t.model, 'failed:', e.message);
      }
      return null;
    };
    for (const step of chain) {
      if (tried() >= MAX_ATTEMPTS) break;
      if (signal.aborted) throw new ModelError('aborted', 'Stopped.', { attempts });
      if (Date.now() >= deadline) { late = true; break; }
      const call = { signal, leftMs: deadline - Date.now(), why: null };
      const targets = await this.targets(step, opts, call);
      // the desk's own engine loading its model is not a model failing to answer: that time is not taken from the call's wait
      if (call.loadMs > 0) deadline += call.loadMs;
      if (signal.aborted) throw new ModelError('aborted', 'Stopped.', { attempts });
      if (!targets.length) {
        // a step skipped because it cannot see the picture is not "busy", even while its text models cool down
        const h = step.provider === 'router' && !call.why ? this.soonestHold(needTools) : { until: 0 };
        // skipped, not tried: no waiting, and not a try; the record still names the held free models and why
        if (h.until) { busyUntil = busyUntil ? Math.min(busyUntil, h.until) : h.until; attempts.push({ provider: 'router', model: null, ok: false, skipped: true, kind: 'busy', error: `held: the next try is in ${waitWords(h.until)}${h.named ? ', the wait their hosts asked for' : ''}${h.plainOnly ? ', by a free model that cannot use tools' : ''}` }); }
        else { const why = call.why || (step.provider === 'llama' && this.llamaWhy) || (step.provider === 'ollama' && this.ollamaWhy) || 'not available'; attempts.push({ provider: step.provider, model: step.model, ok: false, skipped: true, error: why, kind: why === NO_TOOLS ? 'no_tools' : why === NO_VISION ? 'no_vision' : 'not_available' }); }
        continue;
      }
      for (const t of targets) {
        if (tried() >= MAX_ATTEMPTS) break;
        if (Date.now() >= deadline) { late = true; break; }
        // a paid model is not called once today's or this month's spend has reached the owner's limit
        if (t.key && this.estimate(t.provider, t.model, BIG, t.keyId) !== 0) { const over = this.overLimit(); if (over) { attempts.push({ provider: t.provider, model: t.model, ok: false, skipped: true, kind: 'spend_limit', limit: over, error: over === NO_LIMITS ? 'not called: paid model calls are off until you set spend limits' : `not called: your ${over} is reached` }); continue; } }
        const r = await tryOne(t); if (r) return r;
      }
      if (late) break;
    }
    // Nothing answered, and a free host named a short wait (60 seconds or less: "1 reply every 45 seconds"): the call
    // waits that out and tries that host once more, inside the caller's deadline and Stop, so a turn of two calls on
    // such a host ends with its reply. The caller's own waiting note stays on screen meanwhile.
    if (!late && !vision && !opts.model?.provider && tried() < MAX_ATTEMPTS && chain.some(c => c.provider === 'router') && this.settings.get('router.builtin') !== false && !this.builtinRouterTargets(null, needTools).length) {
      const h = this.routerHold(needTools, (w) => w.why === 'busy' && w.named);
      if (h.until && h.until - Date.now() <= SHORT_WAIT_MS && h.until + 3000 < deadline) {
        this.log('model', 'waiting', Math.ceil((h.until - Date.now()) / 1000), 'seconds, the wait a free host asked for, then trying it once more');
        await pause(h.until - Date.now() + 100, signal);
        if (signal.aborted) throw new ModelError('aborted', 'Stopped.', { attempts });
        const t = this.builtinRouterTargets(null, needTools)[0];
        if (t) { const r = await tryOne(t); if (r) return r; }
      }
    }
    // The person gets one plain line; the raw list of what was tried goes to the desk's log (and stays in attempts).
    const raw = attempts.map(a => `${this.label(a.provider, a.model)}: ${a.error}`).join('; ');
    if (raw) this.log('model', 'no model answered:', raw);
    // every free target this call could use is held now (this round's own failures included): the line says until when
    if (!busyUntil && tried() && attempts.some(a => a.provider === 'router' && !a.skipped && a.kind === 'busy') && !this.builtinRouterTargets(null, needTools, null, vision).length) busyUntil = this.soonestHold(needTools).until;
    const retry = busyUntil ? { retryAt: new Date(busyUntil).toISOString() } : {};
    // a free model without tools that is free now: the line names the wait of the ones with tools and says why it did not run
    const busyLine = (until) => { const plainFree = needTools && !vision && this.builtinRouterTargets(null, false).length > 0; const h = plainFree ? this.routerHold(true) : this.soonestHold(needTools); return holdLine(plainFree && h.until ? h.until : until, h, plainFree); };
    // free targets that are only cooling down after this PC could not reach them are not "busy": the PC is not online
    if (busyUntil && !tried()) {
      const whys = this.routerCoolingWhys();
      if (whys.length && whys.every(w => w === 'not_online')) throw new ModelError('all_failed', CALL_LINES.not_online, { why: 'not_online', attempts });
      throw new ModelError('all_failed', busyLine(busyUntil), { why: 'busy', attempts, ...retry });
    }
    const why = callWhy(attempts, { late, busy: false });
    const limitHit = attempts.find(a => a.kind === 'spend_limit')?.limit;
    // this PC only, and no model here was even tried (none can see, or none is running): the owner's one sentence
    if (opts.localOnly && vision && !tried()) throw new ModelError('no_local_vision', NO_LOCAL_VISION, { why: 'no_vision', attempts });
    if (why === 'no_vision') throw opts.localOnly ? new ModelError('no_local_vision', NO_LOCAL_VISION, { why, attempts }) : new ModelError('no_vision', CALL_LINES.no_vision, { why, attempts });
    const line = why === 'spend_limit' && limitHit === NO_LIMITS ? `No model answered: ${PAID_OFF}` : why === 'spend_limit' ? `No model answered: your ${limitHit} is reached, so no paid model was called. Use a free or local model, or change the limit in Settings.` : why === 'timeout' && late ? `No model answered within ${limit / 1000} seconds. Try again in a minute.` : why === 'busy' && busyUntil ? busyLine(busyUntil) : why === 'too_long' ? tooLongLine(opts) : CALL_LINES[why];
    throw new ModelError('all_failed', line, { why, attempts, ...retry });
  }
  /** Why each cooling free target is cooling ('busy', 'not_online', ...): the router's step that was skipped. */
  routerCoolingWhys() { const t = Date.now(); return [...this.coolWhy.values()].filter(v => v.until > t).map(v => v.why); }
  /** How long a free host-and-model is skipped after this failure, and why. */
  backoffFor(e) {
    const B = this.backoff; const m = String(e?.message || '');
    if (failureKind(e) === 'not_online') return { ms: B.otherMs, why: 'not_online' };
    if (e?.hostCode === 'model_unavailable' || /model\b[^.]{0,80}\b(unavailable|not found|does not exist|not available|not supported)/i.test(m) || e?.status === 404) return { ms: B.unavailableMs, why: 'unavailable' };
    const named = Number(e?.retryAfter) > 0 ? Number(e.retryAfter) * 1000 : retryAfterMs(m);
    // only the built-in free hosts get here: no key of the owner's is used and nothing is paid, so a 402 ("Free limit
    // reached: 1 reply every 45 seconds per IP") is the host's busy answer, held for the wait it names
    if (e?.status === 402 || e?.status === 429 || named || /rate limit|quota|budget|limit/i.test(m)) return { ms: Math.min(named || B.busyMs, B.maxMs), why: 'busy', named: !!named };
    if (/No answer within|stopped coming|stalled/i.test(m)) return { ms: B.timeoutMs, why: 'timeout' };
    return { ms: B.otherMs, why: 'other' };
  }
  /** The built-in upstreams: the catalog's definitions, with the owner's on/off choice from the Router tab laid over them,
   *  so a saved copy never keeps stale model names or switches on a host that is off by default. */
  upstreams() {
    const saved = this.settings.get('router.upstreams'); const list = Array.isArray(saved) ? saved.filter(Boolean) : [];
    const byId = new Map(list.map(u => [u.id, u]));
    const known = FREE_ROUTER.upstreams.map(u => { const s = byId.get(u.id); return s && typeof s.enabled === 'boolean' ? { ...u, enabled: s.enabled } : { ...u }; });
    return [...known, ...list.filter(u => !FREE_ROUTER.upstreams.some(k => k.id === u.id))];
  }
  /** A host whose model names change (liveModels): the names it lists itself, read through the door; never guessed. */
  upModels(u) { return u.liveModels ? (this.cache.get('upstream:' + u.id)?.v?.models || []) : (u.models || []); }
  async readLiveUpstreams() {
    for (const u of this.upstreams().filter(x => x.liveModels && x.enabled !== false)) await this.probe('upstream:' + u.id, async () => {
      const r = await this.http(u.baseUrl.replace(/\/$/, '') + '/models', {}, 6000);
      if (!r.ok) return { ok: false, models: [] };
      const j = await r.json();
      // only models the host itself marks as usable without paid usage
      return { ok: true, models: (j.data || []).filter(m => m && m.id && m.usage_based_only === false && (!m.model_type || m.model_type === 'chat')).map(m => m.id) };
    }, CATALOG_TTL_MS);
  }
  /** The earliest time a cooling free target may be tried again; 0 when none is cooling. */
  routerBusyUntil(needTools = false) { return this.routerHold(needTools).until; }
  /** The earliest held free target: until when, and whether that wait is the one its host named (Retry-After). */
  routerHold(needTools = false, only = null) {
    let until = 0; let named = false;
    for (const u of this.upstreams().filter(x => x.enabled !== false)) for (const m of this.upModels(u)) {
      if (needTools && (u.noTools || []).includes(m)) continue;
      const keyId = 'builtin:' + u.id + ':' + m; const t = this.cooldown.get('router|' + keyId) || 0;
      if (only && !only(this.coolWhy.get(keyId) || {})) continue;
      if (t > Date.now() && (!until || t < until)) { until = t; named = !!this.coolWhy.get(keyId)?.named; }
    }
    return { until, named };
  }
  /** The hold a step is told about: until the SOONEST free host may answer. With tools offered, a free model without tools
   *  that may answer sooner than any with tools counts too (plainOnly): the chat goes on without tools when told so. */
  soonestHold(needTools = false) {
    const h = this.routerHold(needTools);
    if (!needTools) return { ...h, plainOnly: false };
    const any = this.routerHold(false);
    return any.until && (!h.until || any.until < h.until) ? { ...any, plainOnly: true } : { ...h, plainOnly: false };
  }
  /** upstream id -> model -> { why, until } for the free targets cooling down now (the Router tab shows them). */
  routerCooling() {
    const out = {};
    for (const [k, v] of this.coolWhy) { if (v.until <= Date.now()) continue; const [, up, ...m] = k.split(':'); (out[up] ||= {})[m.join(':')] = { why: v.why, until: new Date(v.until).toISOString() }; }
    return out;
  }
  /** Concrete (provider, model, baseUrl, key) targets for one chain step. */
  async targets(step, opts = {}, call = {}) {
    const p = step.provider;
    if (p === 'llama') {
      // the desk's own llama-server: started on first need, on loopback, with a fresh key per start
      this.llamaWhy = null;
      const e = this.localEngine; if (!e || !e.usable()) return [];
      // a model whose template cannot call tools is skipped for a turn with tools; the message says so, which is what
      // sends the Coordinator to its JSON decisions (same as a free host's noTools)
      if (opts.tools?.length && !e.toolsOk()) { this.llamaWhy = NO_TOOLS; return []; }
      // a picture goes to the engine only when it says its model can see (a vision projector loaded)
      if (wantsVision(opts) && e.visionOk?.() !== true) { call.why = NO_VISION; return []; }
      try {
        // loading the model is not answering: it gets its own wait, whatever is left of the call's, and the caller's
        // deadline moves on by the time it took (chatOn); the caller's signal (Stop, Panic, its own wait) still ends it
        const t0 = Date.now();
        const t = await e.target({ signal: call.signal, waitMs: LOCAL_FIRST_MS });
        call.loadMs = Date.now() - t0;
        if (!t) return [];
        return [{ provider: 'llama', api: 'openai', baseUrl: t.baseUrl, model: t.model, headers: { authorization: 'Bearer ' + t.key }, local: true, ...(smallModel({ bytes: e.status?.()?.model?.size, name: t.model }) ? { small: true } : {}) }];
      } catch (err) { if (call.signal?.aborted) return []; this.llamaWhy = String(err?.message || err).slice(0, 200); return []; }
    }
    if (p === 'router') {
      if (!this.settings.get('router.enabled') || !this.online) return [];
      const r = await this.routerModels();
      const want = step.model === 'auto' ? null : step.model;   // "auto" is the same as no model named
      // the owner's own router does not say which models see; the built-in hosts do only when marked vision: true
      const vision = wantsVision(opts);
      if (vision && (r.ok || !this.upstreams().some(u => u.enabled !== false && u.vision === true))) { call.why = NO_VISION; return []; }
      if (r.ok) return [{ provider: 'router', api: 'openai', baseUrl: this.settings.get('router.baseUrl'), model: want || this.routerDefault(r.models), headers: this.routerHeaders() }];
      if (this.settings.get('router.builtin') === false) return [];
      await this.readLiveUpstreams();
      const list = this.builtinRouterTargets(want, !!opts.tools?.length, step.via || null, vision);
      // a model picked for this step (agent, explicit, the owner's Test of one host) is used as it is; else the record decides
      if (step.via || want || opts.model?.provider) return list;
      return this.learnedOrder(list, opts.purpose, (t) => 'router|' + t.model);
    }
    if (p === 'ollama') {
      this.ollamaWhy = null;
      const r = await this.ollamaModels(); if (!r.ok) return [];
      let model = step.model || this.ollamaDefault(r.models); if (!model) return [];
      // a picture: the model must say it can see (capabilities include 'vision'; one that does not say is not sent it).
      // With no model named, the first installed one that can see stands in for the default text model.
      if (wantsVision(opts)) {
        const names = step.model ? [model] : [model, ...(r.models || []).map(m => m.name).filter(n => n !== model && !/embed|bge|minilm|nomic/i.test(n))];
        model = null;
        for (const n of names) if ((await this.ollamaCaps(n))?.includes('vision')) { model = n; break; }
        if (!model) { call.why = NO_VISION; return []; }
      }
      // a model Ollama says cannot call tools is skipped for a turn with tools, as the llama step does
      if (opts.tools?.length) { const caps = await this.ollamaCaps(model); if (caps && !caps.includes('tools')) { this.ollamaWhy = NO_TOOLS; return []; } }
      const m = (r.models || []).find(x => x.name === model);
      const sm = smallModel({ params: m?.parameters, name: model }) ? { small: true } : {};
      // Ollama's OpenAI-style path takes no context size, so a model whose window Ollama reports is called on Ollama's
      // own /api/chat with num_ctx (contracts/MODEL-DOOR.md, "Context size on this PC"). One that does not say: as before.
      const window = await this.ollamaWindow(model);
      if (window) return [{ provider: 'ollama', api: 'ollama', baseUrl: this.settings.get('ollama.baseUrl'), model, headers: {}, local: true, numCtx: this.contextTokens(window), ...sm }];
      return [{ provider: 'ollama', api: 'openai', baseUrl: this.settings.get('ollama.baseUrl') + '/v1', model, headers: {}, local: true, ...sm }];
    }
    if (p.startsWith('lan:')) {
      const n = (this.settings.get('network.lanNodes') || []).find(x => 'lan:' + x.id === p); if (!n || !n.baseUrl) return [];
      if (wantsVision(opts) && n.vision !== true) { call.why = NO_VISION; return []; }   // a node gets pictures only when marked so
      return [{ provider: p, api: 'openai', baseUrl: n.baseUrl.replace(/\/$/, ''), model: step.model || n.model || (n.models || [])[0] || 'auto', headers: n.apiKey ? { authorization: 'Bearer ' + n.apiKey } : {} }];
    }
    const def = PROVIDERS[p]; if (!def || !this.online) return [];
    const out = [];
    // The owner's rule: OpenRouter is used with free models only. A paid model id is refused here, at the one door,
    // unless the owner switches paid OpenRouter on in Settings (guarded route; off by default).
    const freeOnly = p === 'openrouter' && this.settings.get('openrouter.allowPaid') !== true;
    const isFree = isFreeOpenRouter;
    // a picture goes only to models the provider's visionModels pattern names; a provider without one gets none
    const vision = wantsVision(opts); const sees = def.visionModels ? new RegExp(def.visionModels, 'i') : null;
    const appOnly = appOnlyOf(def);
    for (const k of this.liveKeys(p)) {
      if (step.keyId && k.id !== step.keyId) continue;            // a Test of one key uses that key only
      const first = step.model || k.meta?.model || this.keyedDefault(p);
      let models = step.model ? [first] : [first, ...(def.altModels || []).filter(m => m !== first).slice(0, 3)];
      if (freeOnly) models = models.filter(isFree);
      if (appOnly) models = models.filter(m => !appOnly.test(m));   // the maker allows these only inside its own app
      if (vision) { const before = models.length; models = models.filter(m => sees?.test(m)); if (before && !models.length) call.why = NO_VISION; }
      for (const model of models) if (!this.onCooldown(p, k.id + '|' + model)) out.push({ provider: p, api: def.api, baseUrl: (k.meta?.baseUrl || def.baseUrl).replace(/\/$/, ''), model, key: k.value, keyId: k.id, headers: {} });
    }
    return out;
  }
  /** The built-in Free API: no-sign-in upstreams. A model that is cooling down is skipped; among the rest, the one tried
   *  longest ago goes first, so one job spreads over a host's models instead of using up one model's allowance. */
  builtinRouterTargets(wantModel, needTools = false, onlyVia = null, needVision = false) {
    const ups = this.upstreams().filter(u => u && u.enabled !== false && (!onlyVia || u.id === onlyVia) && (!needVision || u.vision === true));
    const all = [];
    for (const u of ups) for (const m of this.upModels(u)) if (!(needTools && (u.noTools || []).includes(m))) all.push({ provider: 'router', via: u.id, viaName: u.name, api: 'openai', baseUrl: u.baseUrl.replace(/\/$/, ''), chatPath: u.chatPath, model: m, headers: u.key ? { authorization: 'Bearer ' + u.key } : {}, keyId: 'builtin:' + u.id + ':' + m });
    // a Test of one host (the owner pressed it) calls that host's model even while it cools down, and never another host
    if (onlyVia) return all.filter(t => !wantModel || t.model === wantModel).slice(0, 1);
    let list = all.filter(t => !this.onCooldown('router', t.keyId));
    if (wantModel && wantModel !== 'auto') { const hit = list.filter(t => t.model === wantModel); if (hit.length) return hit; }
    if (!list.length) return [];
    // one model per upstream first (least recently tried), so the chain reaches a second upstream quickly
    const used = (t) => this.lastPick.get(t.keyId) || 0;
    const byUp = new Map(); for (const t of [...list].sort((a, b) => used(a) - used(b))) { if (!byUp.has(t.via)) byUp.set(t.via, []); byUp.get(t.via).push(t); }
    const out = [];
    for (const [, arr] of byUp) out.push(arr[0]);
    for (const [, arr] of byUp) if (arr.length > 1) out.push(arr[1]);
    return out.slice(0, 4);
  }
  label(provider, model, via) {
    if (provider === 'llama') { const n = 'Local model on this PC'; return model ? `${n} · ${this.localEngine?.nameOf?.(model) || model}` : n; }
    const name = provider === 'router' ? ROUTER_NAME.short : provider === 'ollama' ? 'Ollama' : String(provider).startsWith('lan:') ? 'LAN node' : (PROVIDERS[provider]?.name || provider);
    return model ? `${name} · ${model}${via ? ' (' + via + ')' : ''}` : name;
  }
  /** leftMs: time left before the call's deadline; a hop's wait for its first byte never runs past it. */
  async callOne(t, opts, signal, leftMs = Infinity) {
    if (t.api === 'anthropic') return this.callAnthropic(t, opts, signal, leftMs);
    if (t.api === 'ollama') return this.callOllama(t, opts, signal, leftMs);
    return this.callOpenAI(t, opts, signal, leftMs);
  }
  async callOpenAI(t, opts, signal, leftMs = Infinity) {
    const body = { model: t.model, messages: opts.messages, stream: !!opts.onDelta };
    if (body.stream && PROVIDERS[t.provider]?.streamUsage) body.stream_options = { include_usage: true };   // the token count, for the spend record
    if (opts.temperature != null) body.temperature = opts.temperature;
    if (opts.maxTokens) body.max_tokens = opts.maxTokens;
    if (opts.json && !t.via && t.provider !== 'router') body.response_format = { type: 'json_object' };
    if (opts.tools?.length) body.tools = opts.tools.map(f => ({ type: 'function', function: { name: f.name, description: f.description, parameters: f.parameters || { type: 'object', properties: {} } } }));
    if (t.provider === 'openrouter' && this.settings.get('openrouter.allowPaid') !== true && !isFreeOpenRouter(t.model)) throw Object.assign(new Error('Paid OpenRouter models are switched off. Only free models are used.'), { status: 402 });
    const headers = { 'content-type': 'application/json', ...t.headers };
    if (t.key) headers.authorization = 'Bearer ' + t.key;
    if (t.provider === 'openrouter') { headers['http-referer'] = 'http://127.0.0.1:3445'; headers['x-title'] = 'AP Desk'; }
    const r = await this.http(t.baseUrl + (t.chatPath ?? '/chat/completions'), { method: 'POST', headers, body: JSON.stringify(body), signal }, Math.max(1, Math.min(opts.timeoutMs || (t.via ? FREE_FIRST_MS : t.local ? (opts.localWaitMs || LOCAL_FIRST_MS) : 180000), leftMs)));
    if (!r.ok) throw await httpError(r);
    let text = ''; let toolCalls = []; let usage = null;
    let finish = null;
    if (body.stream) {
      const acc = new Map(); let lastSlot = 0;
      for await (const ev of sse(r.body, signal, opts.streamGapMs || STREAM_GAP_MS)) {
        if (ev === '[DONE]') break;
        let j; try { j = JSON.parse(ev); } catch { continue; }
        const ch = j.choices?.[0]; const d = ch?.delta || {};
        if (ch?.finish_reason) finish = ch.finish_reason;
        if (d.content) { text += d.content; try { opts.onDelta(d.content); } catch {} }
        for (const tc of d.tool_calls || []) {
          // Which call does this piece belong to? Its index when the provider sends one. Gemini sends parallel calls
          // with no index: there a piece that carries a new id, or a name after the current call already has its
          // arguments, starts the next call. Without this, two calls were glued into one ("file_writefile_write").
          let slot = tc.index;
          if (slot == null) {
            const cur = acc.get(lastSlot);
            const startsNew = !cur || (tc.id && cur.id && tc.id !== cur.id) || (tc.function?.name && cur.name && (cur.args || tc.id));
            slot = startsNew ? (cur ? lastSlot + 1 : 0) : lastSlot;
          }
          lastSlot = slot;
          const cur = acc.get(slot) || { id: tc.id, name: '', args: '' };
          if (tc.id) cur.id = tc.id; if (tc.function?.name) cur.name += tc.function.name; if (tc.function?.arguments) cur.args += tc.function.arguments; if (tc.extra_content) cur.extra_content = tc.extra_content;
          acc.set(slot, cur);
        }
        if (j.usage) usage = j.usage;
      }
      toolCalls = [...acc.values()];
    } else {
      const j = await r.json();
      const m = j.choices?.[0]?.message || {};
      finish = j.choices?.[0]?.finish_reason || null;
      text = typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map(c => c.text || '').join('') : '';
      toolCalls = (m.tool_calls || []).map(tc => ({ id: tc.id, name: tc.function?.name, args: tc.function?.arguments, extra_content: tc.extra_content }));
      usage = j.usage || null;
    }
    const cutOff = /^(length|max_tokens|MAX_TOKENS)$/.test(String(finish || ''));   // the reply hit its length limit: callers must not treat it as whole
    const out = { text, toolCalls: toolCalls.map(tc => ({ id: tc.id || makeId('call_'), name: tc.name, args: parseArgs(tc.args), ...(tc.extra_content ? { extra_content: tc.extra_content } : {}) })), usage: usage ? { input: usage.prompt_tokens || 0, output: usage.completion_tokens || 0 } : null };
    out.finish = finish || null; out.cutOff = cutOff;
    if (opts.json) out.json = extractJson(text);
    if (!out.text && !out.toolCalls.length) throw new Error('Empty reply');
    if (t.via && NOTICE.test(out.text.slice(0, 400))) throw Object.assign(new Error('The free provider answered with a notice, not a reply: ' + firstSentence(out.text)), { status: 429, retryAfter: retryAfterMs(out.text) / 1000 || null });
    return out;
  }
  /** Ollama's own chat path: the one that takes a context size (options.num_ctx). truncate: false makes an ask longer than
   *  the window an error (shown as "too long") instead of Ollama dropping its start without a word. */
  async callOllama(t, opts, signal, leftMs = Infinity) {
    const names = new Map(); const msgs = [];
    for (const m of opts.messages) {
      const out = { role: m.role, content: textOf(m.content) };
      const pics = Array.isArray(m.content) ? m.content.filter(p => p && (p.type === 'image_url' || p.type === 'image')) : [];
      if (pics.length) out.images = pics.map(p => { const u = String(p.image_url?.url ?? p.image_url ?? p.url ?? ''); const b = u.match(/^data:image\/[\w.+-]+;base64,(.+)$/s); if (!b) throw new Error('A picture in this ask is not in a form this model takes (a picture file).'); return b[1]; });
      if (m.role === 'assistant' && m.tool_calls?.length) out.tool_calls = m.tool_calls.map(tc => { const name = tc.function?.name || tc.name; if (tc.id) names.set(tc.id, name); return { function: { name, arguments: parseArgs(tc.function?.arguments ?? tc.args) } }; });
      if (m.role === 'tool' && names.has(m.tool_call_id)) out.tool_name = names.get(m.tool_call_id);
      msgs.push(out);
    }
    const options = { num_ctx: t.numCtx };
    if (opts.temperature != null) options.temperature = opts.temperature;
    if (opts.maxTokens) options.num_predict = opts.maxTokens;
    const body = { model: t.model, messages: msgs, stream: !!opts.onDelta, options, truncate: false };
    if (opts.json) body.format = 'json';
    if (opts.tools?.length) body.tools = opts.tools.map(f => ({ type: 'function', function: { name: f.name, description: f.description, parameters: f.parameters || { type: 'object', properties: {} } } }));
    const r = await this.http(t.baseUrl + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal }, Math.max(1, Math.min(opts.timeoutMs || opts.localWaitMs || LOCAL_FIRST_MS, leftMs)));
    if (!r.ok) throw await httpError(r);
    let text = ''; const toolCalls = []; let last = {};
    const take = (j) => {
      if (j.error) { const msg = String(typeof j.error === 'string' ? j.error : j.error.message || ''); throw Object.assign(new Error(firstSentence(msg) || 'The model stopped with an error.'), { tooLong: tooLongAnswer(400, msg) }); }
      const c = j.message?.content || ''; if (c) { text += c; if (body.stream) { try { opts.onDelta(c); } catch {} } }
      for (const tc of j.message?.tool_calls || []) toolCalls.push({ id: makeId('call_'), name: tc.function?.name, args: parseArgs(tc.function?.arguments) });
      if (j.done) last = j;
    };
    if (body.stream) { for await (const line of sse(r.body, signal, opts.streamGapMs || STREAM_GAP_MS, true)) { let j; try { j = JSON.parse(line); } catch { continue; } take(j); } }
    else take(await r.json());
    const finish = last.done_reason || null;
    const out = { text, toolCalls, usage: last.prompt_eval_count != null || last.eval_count != null ? { input: last.prompt_eval_count || 0, output: last.eval_count || 0 } : null, finish, cutOff: finish === 'length' };
    if (opts.json) out.json = extractJson(text);
    if (!out.text && !out.toolCalls.length) throw new Error('Empty reply');
    return out;
  }
  async callAnthropic(t, opts, signal, leftMs = Infinity) {
    // content may be a string or OpenAI-style parts: text stays text, a picture becomes an image block, never "[object Object]"
    const sys = opts.messages.filter(m => m.role === 'system').map(m => textOf(m.content)).join('\n');
    const msgs = [];
    for (const m of opts.messages) {
      if (m.role === 'system') continue;
      if (m.role === 'tool') { msgs.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: textOf(m.content) }] }); continue; }
      if (m.role === 'assistant' && m.tool_calls?.length) { const said = textOf(m.content); msgs.push({ role: 'assistant', content: [...(said ? [{ type: 'text', text: said }] : []), ...m.tool_calls.map(tc => ({ type: 'tool_use', id: tc.id, name: tc.function?.name || tc.name, input: parseArgs(tc.function?.arguments ?? tc.args) }))] }); continue; }
      msgs.push({ role: m.role, content: anthropicContent(m.content) });
    }
    const body = { model: t.model, max_tokens: opts.maxTokens || 4096, messages: msgs, stream: !!opts.onDelta };
    if (sys) body.system = sys;
    if (opts.temperature != null) body.temperature = opts.temperature;
    if (opts.tools?.length) body.tools = opts.tools.map(f => ({ name: f.name, description: f.description, input_schema: f.parameters || { type: 'object', properties: {} } }));
    const r = await this.http(t.baseUrl + '/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': t.key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body), signal }, Math.max(1, Math.min(opts.timeoutMs || 180000, leftMs)));
    if (!r.ok) throw await httpError(r);
    let text = ''; const toolCalls = []; let usage = null; let finish = null;
    if (body.stream) {
      let cur = null;
      for await (const ev of sse(r.body, signal, opts.streamGapMs || STREAM_GAP_MS)) {
        let j; try { j = JSON.parse(ev); } catch { continue; }
        if (j.type === 'content_block_start' && j.content_block?.type === 'tool_use') cur = { id: j.content_block.id, name: j.content_block.name, args: '' };
        else if (j.type === 'content_block_delta') { if (j.delta?.type === 'text_delta') { text += j.delta.text; try { opts.onDelta(j.delta.text); } catch {} } else if (j.delta?.type === 'input_json_delta' && cur) cur.args += j.delta.partial_json; }
        else if (j.type === 'content_block_stop' && cur) { toolCalls.push(cur); cur = null; }
        else if (j.type === 'message_delta') { if (j.delta?.stop_reason) finish = j.delta.stop_reason; if (j.usage) usage = { ...(usage || {}), output_tokens: j.usage.output_tokens }; }
        else if (j.type === 'message_start' && j.message?.usage) usage = { ...j.message.usage };
      }
    } else {
      const j = await r.json();
      for (const c of j.content || []) { if (c.type === 'text') text += c.text; else if (c.type === 'tool_use') toolCalls.push({ id: c.id, name: c.name, args: c.input }); }
      usage = j.usage; finish = j.stop_reason || null;
    }
    const out = { text, toolCalls: toolCalls.map(tc => ({ id: tc.id, name: tc.name, args: parseArgs(tc.args) })), usage: usage ? { input: usage.input_tokens || 0, output: usage.output_tokens || 0 } : null };
    out.finish = finish || null; out.cutOff = /^(length|max_tokens|MAX_TOKENS)$/.test(String(finish || ''));
    if (opts.json) out.json = extractJson(text);
    return out;
  }
  /** Embeddings go through the same door as a chat: Panic cuts them, a key that may cost money is not called once the
   *  owner's spend limit is reached, and every call to a provider is written to the call log (purpose 'embed'). */
  async embed({ texts, agentId, model, signal: callerSignal } = {}) {
    if (this.panic.halted) throw new ModelError('halted', 'Everything is stopped.');
    const signal = this.panic.child(callerSignal);
    try { return await this.embedOn({ texts, agentId, model }, signal); } finally { signal.release?.(); }
  }
  async embedOn({ texts, agentId, model }, signal) {
    const list = Array.isArray(texts) ? texts : [texts];
    const o = await this.ollamaModels();
    const emb = model || (o.models || []).map(m => m.name).find(n => /embed|bge|minilm|nomic/i.test(n));
    if (o.ok && emb) {
      const t0 = Date.now();
      try {
        const r = await this.http(this.settings.get('ollama.baseUrl') + '/api/embed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: emb, input: list }), signal }, 60000);
        if (r.ok) { const j = await r.json(); this.record({ agentId, purpose: 'embed', provider: 'ollama', model: emb, ok: true, ms: Date.now() - t0 }); return { vectors: j.embeddings, model: emb, provider: 'ollama' }; }
        this.record({ agentId, purpose: 'embed', provider: 'ollama', model: emb, ok: false, ms: Date.now() - t0, error: `HTTP ${r.status}` });
      } catch (e) { if (signal.aborted) throw new ModelError('aborted', 'Stopped.'); this.record({ agentId, purpose: 'embed', provider: 'ollama', model: emb, ok: false, ms: Date.now() - t0, error: e.message }); }
    }
    if (this.online) for (const pid of ['openai', 'gemini', 'mistral', 'together']) {
      const k = this.liveKeys(pid)[0]; if (!k) continue;
      const m = pid === 'openai' ? 'text-embedding-3-small' : pid === 'gemini' ? 'text-embedding-004' : pid === 'mistral' ? 'mistral-embed' : 'togethercomputer/m2-bert-80M-8k-retrieval';
      // the same gate as a chat: a key that is not known to be free is not called past the owner's limit
      if (this.estimate(pid, m, BIG, k.id) !== 0 && this.overLimit()) continue;
      if (signal.aborted) throw new ModelError('aborted', 'Stopped.');
      const t0 = Date.now();
      try {
        const r = await this.http((k.meta?.baseUrl || PROVIDERS[pid].baseUrl).replace(/\/$/, '') + '/embeddings', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + k.value }, body: JSON.stringify({ model: m, input: list }), signal }, 60000);
        if (!r.ok) { const e = await httpError(r); this.record({ agentId, purpose: 'embed', provider: pid, model: m, keyId: k.id, ok: false, ms: Date.now() - t0, error: e.message }); continue; }
        const j = await r.json();
        const usage = { input: Number(j.usage?.prompt_tokens ?? j.usage?.total_tokens) || 0, output: 0 };
        this.record({ agentId, purpose: 'embed', provider: pid, model: m, keyId: k.id, ok: true, ms: Date.now() - t0, usage });
        return { vectors: (j.data || []).map(d => d.embedding), model: m, provider: pid };
      } catch (e) { if (signal.aborted) throw new ModelError('aborted', 'Stopped.'); this.record({ agentId, purpose: 'embed', provider: pid, model: m, keyId: k.id, ok: false, ms: Date.now() - t0, error: e.message }); }
    }
    throw new ModelError('unavailable', 'No embedding model is available. Pull one in Ollama (for example nomic-embed-text).');
  }
  /** One read of a provider's model list: [{ id, price, chat }], chat from what the list says about the model.
   *  Gemini's OpenAI-style list names no kinds, so its own list (with the methods each model supports) is read as well. */
  async readModels(def, k, ms) {
    const base = (k?.meta?.baseUrl || def.baseUrl).replace(/\/$/, '');
    const headers = !k ? {} : def.api === 'anthropic' ? { 'x-api-key': k.value, 'anthropic-version': '2023-06-01' } : { authorization: 'Bearer ' + k.value };
    const res = await this.http(!k?.meta?.baseUrl && def.modelsUrl ? def.modelsUrl : base + '/models', { headers }, ms);
    if (!res.ok) return { ok: false, models: [], error: `HTTP ${res.status}` };
    const j = await res.json();
    const models = (j.data || j.models || []).map(m => ({ id: String(typeof m === 'string' ? m : m.id || m.name || '').replace(/^models\//, ''), price: priceTag(m?.pricing), chat: chatKind(m) })).filter(m => m.id);
    if (def.nativeModels && k && models.every(m => m.chat === null)) {
      try {
        const nr = await this.http(base.replace(/\/openai$/, '') + '/models?pageSize=1000', { headers: { 'x-goog-api-key': k.value } }, ms);
        if (nr.ok) {
          const kinds = new Map(((await nr.json()).models || []).map(m => [String(m.name || '').replace(/^models\//, ''), chatKind(m)]));
          for (const m of models) m.chat = kinds.has(m.id) ? kinds.get(m.id) : null;
        }
      } catch { /* the names decide, as before */ }
    }
    return { ok: true, models };
  }
  /** The model ids a provider offers, read with the owner's key on the server. Modules never see the key. */
  async listModels(provider) {
    if (provider === 'router') return (await this.active()).find(a => a.provider === 'router')?.models || [];
    if (provider === 'ollama') return ((await this.ollamaModels()).models || []).map(m => m.name);
    if (provider === 'llama') { const id = this.localEngine?.usable?.() ? this.localEngine.modelId() : null; return id ? [id] : []; }
    const def = PROVIDERS[provider]; const k = this.liveKeys(provider)[0];
    if (!def || !k || !this.online) return [];
    const r = await this.probe('models:' + provider, () => this.readModels(def, k, 8000), 300000);
    let list = chatOnly(r.models || []).map(m => m.id);
    const appOnly = appOnlyOf(def); if (appOnly) list = list.filter(m => !appOnly.test(m));
    if (provider === 'openrouter' && this.settings.get('openrouter.allowPaid') !== true) list = list.filter(m => /:free$/.test(m));
    return list;
  }
  /** Every model a provider gives, each marked free or paid where the provider states a price (never guessed: null).
   *  Read through the door: refused Offline, cached for a few minutes. OpenRouter's list is public, so no key is needed;
   *  other providers list models only to a key holder. While paid OpenRouter is off, only free ids are returned.
   *  -> { ok, models: [{ id, price: 'free'|'paid'|null }], at, needsKey, total, hiddenPaid, error } */
  async modelCatalog(provider) {
    const def = PROVIDERS[provider]; if (!def) return { ok: false, models: [], needsKey: false, error: 'Unknown provider' };
    const k = this.liveKeys(provider)[0];
    const needsKey = !def.listsWithoutKey && !k;
    if (needsKey) return { ok: false, models: [], needsKey: true, error: null };
    if (!this.online) return { ok: false, models: [], needsKey: false, error: 'The desk is offline, so the list is not read.' };
    const r = await this.probe('catalog:' + provider + (k ? '|' + k.id : ''), async () => ({ ...(await this.readModels(def, k, 10000)), at: now() }), CATALOG_TTL_MS);
    const appOnly = appOnlyOf(def);
    let models = (r.models || []).filter(m => !appOnly?.test(m.id)); const total = models.length;   // app-only ids are not offered at all
    if (provider === 'openrouter' && this.settings.get('openrouter.allowPaid') !== true) models = models.filter(m => isFreeOpenRouter(m.id));
    return { ok: !!r.ok, models, at: r.at || null, needsKey: false, total, hiddenPaid: total - models.length, error: r.ok ? null : r.error || 'The list did not answer.' };
  }
  /** The paid switch. Only core/settings-routes.js holds the token (the owner, from the desk's own window). */
  setPaid(provider, on, token) {
    if (token !== SETTINGS_TOKEN) throw Object.assign(new Error('Paid models are switched on or off only from the desk window.'), { code: 'forbidden' });
    if (provider !== 'openrouter') throw Object.assign(new Error('Only OpenRouter has a paid switch.'), { status: 400 });
    this.settings.set('openrouter.allowPaid', on === true);
    this.cache.clear(); this.events.emit('models', { change: 'paid' });
    return { provider, on: on === true };
  }
  record(o) {
    try {
      const cost = this.estimate(o.provider, o.model, o.usage, o.keyId, !!o.ok);
      const r = this.s.run('INSERT INTO calls (at, agent_id, purpose, provider, model, ok, ms, input_tokens, output_tokens, cost_minor, currency, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', now(), o.agentId || null, o.purpose || 'chat', o.provider, o.model, o.ok ? 1 : 0, o.ms || 0, o.usage?.input || 0, o.usage?.output || 0, cost, this.settings.get('currency'), o.error || null);
      return { id: Number(r?.lastInsertRowid ?? 0) || null, cost: cost ?? null };   // the row of this call: a caller sums its own calls by id
    } catch (e) { this.log('record failed', e.message); return null; }
  }
  // ---------- learning from the call log
  /** The last LEARN.days of calls by kind of ask, provider and model: how many, how many answered, the median time of
   *  those that answered. Also one line per kind of ask and provider (model '*') for the order of the chain's steps. */
  learned() {
    const at = this.clock();
    if (this.learnCache && this.learnCache.at <= at && at - this.learnCache.at < LEARN.ttlMs) return this.learnCache.v;
    const groups = new Map();
    const add = (k, base, r) => { const g = groups.get(k) || { ...base, calls: 0, ok: 0, times: [] }; g.calls++; if (r.ok) { g.ok++; g.times.push(Number(r.ms) || 0); } groups.set(k, g); };
    let rows = [];
    try { rows = this.s.all('SELECT purpose, provider, model, ok, ms FROM calls WHERE at >= ? AND at <= ?', new Date(at - LEARN.days * 86400000).toISOString(), new Date(at).toISOString()); } catch (e) { this.log('learned read failed', e.message); }
    for (const r of rows) {
      const purpose = r.purpose || 'chat';
      add(`${purpose}|${r.provider}|${r.model || ''}`, { purpose, provider: r.provider, model: r.model || null }, r);
      add(`${purpose}|${r.provider}|*`, { purpose, provider: r.provider, model: '*' }, r);
    }
    const byKey = new Map();
    for (const [k, g] of groups) { const t = g.times.sort((a, b) => a - b); const n = t.length; byKey.set(k, { purpose: g.purpose, provider: g.provider, model: g.model, calls: g.calls, ok: g.ok, share: g.ok / g.calls, medianMs: n ? Math.round(n % 2 ? t[(n - 1) / 2] : (t[n / 2 - 1] + t[n / 2]) / 2) : null }); }
    const v = { at, byKey };
    this.learnCache = { at, v };
    return v;
  }
  /** Better record first: the share that answered, then the median time; fewer than LEARN.minCalls calls is no record. */
  learnedOrder(list, purpose, keyOf) {
    const { byKey } = this.learned(); const p = purpose || 'chat';
    const slots = []; const known = [];
    list.forEach((c, i) => { const k = keyOf(c); const s = k ? byKey.get(p + '|' + k) : null; if (s && s.calls >= LEARN.minCalls) { slots.push(i); known.push({ c, s, i }); } });
    if (known.length < 2) return list;
    known.sort((a, b) => b.s.share - a.s.share || (a.s.medianMs ?? Infinity) - (b.s.medianMs ?? Infinity) || a.i - b.i);
    const out = [...list]; slots.forEach((slot, j) => { out[slot] = known[j].c; });
    return out;
  }
  /** The chain's steps with the learned order laid over them. Only free and local default steps that stand next to each
   *  other trade places, so none moves past another step: an agent's own models, keyed providers, a step with a model
   *  named (a LAN node's model, router.model, ollama.model) and an order set by hand (model.defaultChain) stay put. */
  learnedChain(chain, purpose) {
    const steps = this.settings.get('model.defaultChain') || DEFAULT_CHAIN;
    if (JSON.stringify(steps) !== JSON.stringify(DEFAULT_CHAIN)) return chain;
    const pinned = (c) => (c.provider === 'router' && (this.settings.get('router.model') || 'auto') !== 'auto') || (c.provider === 'ollama' && !!this.settings.get('ollama.model'));
    const movable = (c) => (c.why === 'default' || c.why === 'lan') && !c.model && (c.provider === 'router' || this.isLocal(c.provider)) && !pinned(c);
    const out = []; let run = [];
    const flush = () => { out.push(...this.learnedOrder(run, purpose, (c) => c.provider + '|*')); run = []; };
    for (const c of chain) { if (movable(c)) run.push(c); else { flush(); out.push(c); } }
    flush();
    return out;
  }
  /** The learned table for the screen (the Doctor): one row per kind of ask, provider and model. */
  learnedView() {
    const rows = [...this.learned().byKey.values()].filter(r => r.model !== '*').map(r => ({ purpose: r.purpose, provider: r.provider, model: r.model, label: this.label(r.provider, r.model), calls: r.calls, ok: r.ok, share: Math.round(r.share * 100) / 100, medianMs: r.medianMs, enough: r.calls >= LEARN.minCalls, free: r.provider === 'router' || this.isLocal(r.provider) }));
    rows.sort((a, b) => a.purpose.localeCompare(b.purpose) || b.calls - a.calls);
    return { days: LEARN.days, minCalls: LEARN.minCalls, rule: `Among the free and local models it would try anyway, the desk tries first the one that answered most often for that kind of ask in the last ${LEARN.days} days (at least ${LEARN.minCalls} calls), then the faster one.`, rows };
  }
  /** provider -> its latest call: { at, ok, model, error } (error cut to one short line; no key is ever in it). Embedding
   *  calls are left out: they count for spend, but a failed embed does not say a provider's chat is failing. */
  lastCalls() {
    const out = {};
    try { for (const r of this.s.all('SELECT provider, model, ok, at, error FROM calls WHERE id IN (SELECT MAX(id) FROM calls WHERE purpose IS NOT \'embed\' GROUP BY provider)')) out[r.provider] = { at: r.at, ok: !!r.ok, model: r.model, error: r.error ? short(firstSentence(r.error)) : null }; } catch (e) { this.log('last calls read failed', e.message); }
    return out;
  }
  /** The list price of this model (USD per million tokens), or null when the list has none. */
  priceOf(model) { return CATALOG.prices.find(x => String(model || '').toLowerCase().includes(x.match)) || null; }
  /** 'free' | 'paid' | null (not known) for one key: the owner's mark first, then what the provider reported, then its tier. */
  keyTier(provider, keyId) {
    const k = keyId ? this.keysFor(provider).find(x => x.id === keyId) : null;
    if (k?.meta?.tier === 'free' || k?.meta?.tier === 'paid') return k.meta.tier;
    if (keyId && this.reportedFree.has(keyId)) return 'free';
    return (PROVIDERS[provider]?.tier || 'paid') === 'paid' ? 'paid' : null;   // free-signup and custom: the same key can be billed or not
  }
  /** What a call cost in minor units of the owner's currency, as far as the desk can know it:
   *  0 for a free route (Free API, local, LAN), a model the provider lists as free, a key on a free tier, or a failed call;
   *  a list-price estimate for a paid route; null when the desk cannot know whether the call was charged. */
  estimate(provider, model, usage, keyId = null, ok = true) {
    if (!ok || provider === 'router' || this.isLocal(provider)) return 0;
    if (isFreeOpenRouter(model) || (this.priceOf(model) && !this.priceOf(model).in && !this.priceOf(model).out)) return 0;
    const tier = provider === 'openrouter' ? 'paid' : this.keyTier(provider, keyId);   // OpenRouter bills every model that is not free
    if (tier === 'free') return 0;
    if (tier !== 'paid' || !usage || !this.priceOf(model)) return null;
    return this.atList(provider, model, usage);
  }
  /** The list price of a call, for the spend limit: a model the list does not name counts at the highest price on it.
   *  exact: not rounded, so many small calls are summed first and none is rounded away. */
  atList(provider, model, usage, exact = false) {
    const p = this.priceOf(model) || CATALOG.prices.reduce((a, x) => (x.in + x.out > a.in + a.out ? x : a));
    const usd = (usage?.input || 0) / 1e6 * p.in + (usage?.output || 0) / 1e6 * p.out;
    const rate = CATALOG.usdRates[this.settings.get('currency')] || 1;
    return exact ? usd * rate * 100 : Math.round(usd * rate * 100);
  }
  /** The calls since then whose cost is not known, at their list price (minor units). */
  unknownAtList(sinceIso) {
    let rows = []; try { rows = this.s.all('SELECT provider, model, input_tokens AS input, output_tokens AS output FROM calls WHERE cost_minor IS NULL AND at >= ?', sinceIso); } catch (e) { this.log('spend read failed', e.message); }
    return Math.ceil(rows.reduce((a, r) => a + this.atList(r.provider, r.model, r, true), 0));   // rounded up: the limit stays safe
  }
  /** Today's or this month's limit reached: the owner's guard (approvals and known costs), and the model calls alone with
   *  every unknown cost counted at its list price, so "not known" can never carry spend past a limit. */
  overLimit() {
    const g = this.spendGuard?.(); if (g) return g;
    if (zeroLimit(this.settings.get('spend.perDay')) || zeroLimit(this.settings.get('spend.perMonth'))) return NO_LIMITS;   // 0: no paid calls, not "reached"
    const zone = this.settings.get('timeZone'); const day = dayStart(Date.now(), zone), month = dayStart(Date.now(), zone, true);
    const spent = (d) => (this.s.get('SELECT COALESCE(SUM(cost_minor), 0) AS t FROM calls WHERE at >= ?', d.toISOString())?.t || 0) + this.unknownAtList(d.toISOString());
    const lim = (k) => { const v = this.settings.get(k); return v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v); };
    const perDay = lim('spend.perDay'), perMonth = lim('spend.perMonth');
    if (perDay != null && spent(day) >= perDay) return 'daily spend limit';
    if (perMonth != null && spent(month) >= perMonth) return 'monthly spend limit';
    return null;
  }
  usage() {
    const day = dayStart(Date.now(), this.settings.get('timeZone'));   // today in the owner's zone
    // cost: the known costs only; unknown: calls whose cost is not known; atList: those calls at the list price (counted in the limit)
    const today = this.s.all('SELECT provider, model, COUNT(*) AS calls, SUM(ok) AS ok, SUM(input_tokens) AS input, SUM(output_tokens) AS output, COALESCE(SUM(cost_minor), 0) AS cost, SUM(CASE WHEN cost_minor IS NULL THEN 1 ELSE 0 END) AS unknown, SUM(CASE WHEN cost_minor IS NULL THEN input_tokens ELSE 0 END) AS unknownInput, SUM(CASE WHEN cost_minor IS NULL THEN output_tokens ELSE 0 END) AS unknownOutput FROM calls WHERE at >= ? GROUP BY provider, model ORDER BY calls DESC', day.toISOString())
      .map(({ unknownInput, unknownOutput, ...r }) => ({ ...r, atList: r.unknown ? Math.ceil(this.atList(r.provider, r.model, { input: unknownInput, output: unknownOutput }, true)) : 0 }));
    return { today, recent: this.s.all('SELECT * FROM calls ORDER BY id DESC LIMIT 50') };
  }
  async http(url, init = {}, timeoutMs = 30000) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort('timeout'), timeoutMs);
    const onAbort = () => ac.abort('aborted'); init.signal?.addEventListener('abort', onAbort, { once: true });
    // The caller's signal stays wired to the request for the whole body, so Panic cuts a reply mid-stream.
    // The timeout covers only the wait for the first byte; a streamed body has its own gap timer (sse).
    try { return await this.fetch(url, { ...init, signal: ac.signal }); }
    catch (e) {
      if (init.signal?.aborted) throw Object.assign(new Error('Stopped'), { code: 'aborted', name: 'AbortError' });
      if (ac.signal.reason === 'timeout') throw Object.assign(new Error(`No answer within ${Math.round(timeoutMs / 100) / 10} seconds`), { code: 'timeout' });
      throw e;
    }
    finally { clearTimeout(t); }
  }
  /** What a module gets. Keys are managed only by the Models module (KEY_MODULES) through these calls; values never come
   *  back. Every other module, an added module (core/modules.js passes '' for one) and a caller that names no module get
   *  no way to add, switch or remove the owner's model keys. */
  forModule(moduleId) {
    // the list (labels and masked values, never a value) is for every module, the Doctor's key check among them
    const keys = KEY_MODULES.has(moduleId)
      ? Object.freeze({ list: () => this.listKeys(), add: (p, v, l, m) => this.addKey(p, v, l, m), toggle: (id, on) => this.toggleKey(id, on), remove: (id) => this.removeKey(id), tier: (id, t) => this.setKeyTier(id, t) })
      : Object.freeze({ list: () => this.listKeys() });
    return Object.freeze({
      chat: (o) => this.chat(o), firstWait: (o) => this.firstWait(o), embed: (o) => this.embed(o), active: () => this.active(), listModels: (p) => this.listModels(p), modelCatalog: (p) => this.modelCatalog(p), resolve: (id) => this.resolve(id), label: (p, m) => this.label(p, m),
      providers: () => Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { name: v.name, baseUrl: v.baseUrl, signup: v.signup, defaultModel: v.defaultModel, tier: v.tier || 'paid', freeNote: v.freeNote || null }])),
      freeRouter: () => ({ note: FREE_ROUTER.note, upstreams: this.upstreams().map(u => ({ ...u, models: this.upModels(u) })) }),
      routerCooling: () => this.routerCooling(),
      /** What the door learned from its call log, and the latest call per provider (Doctor page). */
      learned: () => this.learnedView(), lastCalls: () => this.lastCalls(),
      /** The assistant message to send back before the tool results, with everything the provider needs kept (Gemini's signature). */
      toolMessage: (r) => toolMessage(r),
      keys,
      routerModels: () => this.routerModels(), ollamaModels: () => this.ollamaModels(), usage: () => this.usage(), get online() { return undefined; },
    });
  }
}

/** Server-sent events from a streamed body. gapMs: nothing at all arriving for this long drops the stream with an ordinary
 *  provider error (code 'stalled'), so the chain moves on; any bytes, keep-alive lines too, restart the wait. */
async function* sse(body, signal, gapMs = 0, ndjson = false) {
  const reader = body.getReader(); const dec = new TextDecoder(); let buf = '';
  const read = () => {
    if (!gapMs) return reader.read();
    let timer;
    const gap = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error(`The reply stopped coming for ${Math.round(gapMs / 100) / 10} seconds`), { code: 'stalled' })), gapMs); });
    return Promise.race([reader.read(), gap]).finally(() => clearTimeout(timer));
  };
  try {
    while (true) {
      if (signal?.aborted) { try { await reader.cancel(); } catch {} throw Object.assign(new Error('Stopped'), { code: 'aborted', name: 'AbortError' }); }
      let value, done;
      try { ({ value, done } = await read()); } catch (e) {
        if (signal?.aborted) throw Object.assign(new Error('Stopped'), { code: 'aborted', name: 'AbortError' });
        if (e.code === 'stalled') reader.cancel().catch(() => {});   // closes the connection; the pending read settles on its own
        throw e;
      }
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); if (ndjson) { if (line.trim()) yield line; } else if (line.startsWith('data:')) yield line.slice(5).trim(); }
    }
  } finally { try { reader.releaseLock(); } catch {} }
}
export function toolMessage(r) {
  return { role: 'assistant', content: r.text || '', tool_calls: (r.toolCalls || []).map(tc => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) }, ...(tc.extra_content ? { extra_content: tc.extra_content } : {}) })) };
}
export function parseArgs(a) { if (a == null) return {}; if (typeof a === 'object') return a; try { return JSON.parse(a); } catch { return extractJson(a) || { _raw: a }; } }
export function extractJson(text) {
  if (!text) return null;
  const s = String(text).replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  const c = s.indexOf('['), d = s.lastIndexOf(']'); if (c >= 0 && d > c) { try { return JSON.parse(s.slice(c, d + 1)); } catch {} }
  return null;
}
/** 'free' | 'paid' from a provider's own price fields (OpenRouter: prompt/completion; Together: input/output); null when it states none. */
export function priceTag(p) {
  if (!p || typeof p !== 'object') return null;
  const vals = [p.prompt ?? p.input, p.completion ?? p.output].map(v => v == null || v === '' ? NaN : Number(v));
  if (vals.some(v => !Number.isFinite(v) || v < 0)) return null;
  return vals.every(v => v === 0) ? 'free' : 'paid';
}
function mask(v) { if (!v) return ''; return v.length <= 8 ? '••••' : v.slice(0, 4) + '••••' + v.slice(-4); }
/** "about 30 seconds", "about 12 minutes", "about 2 hours": the time left until `until`. */
function waitWords(until) {
  const s = Math.max(1, Math.round((until - Date.now()) / 1000));
  return s < 60 ? `about ${Math.max(5, Math.round(s / 5) * 5)} seconds` : s < 5400 ? `about ${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? '' : 's'}` : `about ${Math.round(s / 3600)} hours`;
}
/** "The free models are busy. The next one may answer in about 30 seconds. …": whose wait it is (the host's, when it named
 *  one), the part that could not run (tools offered while only a free model without tools is free), and what to do now. */
function holdLine(until, { named, plainOnly } = {}, plainFree = false) {
  // the soonest free host cannot use tools, and this step needs them: say which part waits, and for how long
  if (plainOnly && !plainFree) return `The free models that can use the desk's tools are busy. A free model that cannot use tools may answer in ${waitWords(until)}${named ? ', the wait its host asked for' : ''}, but this step needs tools, so it did not run. To go on now, add a free key or a local model in Models.`;
  const who = plainFree ? "The free models that can use the desk's tools are busy." : 'The free models are busy.';
  const wait = named ? `Their hosts asked the desk to wait, so the next one may answer in ${waitWords(until)}.` : `The next one may answer in ${waitWords(until)}.`;
  const part = plainFree ? ' A free model that cannot use tools is free now, but this step needs tools, so it did not run.' : '';
  return `${who} ${wait}${part} To go on now, add a free key or a local model in Models.`;
}
/** A time the host named: "Retry after 28s", "retry in 3600 seconds", "try again in 2 minutes", or the pace of its free
 *  limit, "1 reply every 45 seconds" (the longest it can take before the next reply is allowed). 0 when none. */
export function retryAfterMs(text) {
  const s = String(text || '');
  const m = s.match(/(?:retry|try again)\s*(?:after|in)?\s*(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|seconds?|m|min|mins|minutes?)?\b/i)
    || s.match(/\b(?:1|one)\s+(?:reply|replies|request|requests|call|calls|message|messages)\s+(?:every|per)\s+(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds?|m|min|mins|minutes?)\b/i);
  if (!m) return 0;
  const n = Number(m[1]); const u = (m[2] || 's').toLowerCase();
  return Math.round(u === 'ms' ? n : /^m(in|inutes?)?$|^mins$/.test(u) ? n * 60000 : n * 1000);
}
/** A host's text cut at its first sentence, with links taken out (a notice can carry a link with an id in it). */
export function firstSentence(t) {
  const s = String(t || '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  const m = s.match(/^.*?[.!?](?=\s|$)/);
  return (m ? m[0] : s).replace(/[\s:(,-]+$/, '').slice(0, 160);
}
/** An HTTP error from a provider: the host's own message (first sentence, no links), its code and any retry time kept. */
async function httpError(r) {
  const txt = await r.text().catch(() => '');
  let j = null; try { j = JSON.parse(txt); } catch {}
  const err = j && (typeof j.error === 'object' ? j.error : j);
  const msg = typeof err?.message === 'string' ? err.message : typeof j?.error === 'string' ? j.error : txt;
  const header = Number(r.headers?.get?.('retry-after')) || 0;
  const named = Number(err?.retry_after) || header || retryAfterMs(msg) / 1000 || null;
  // Google names the free-tier quota in its 429 body (generate_content_free_tier_requests, ...-FreeTier): the key is on the free tier
  const freeTier = r.status === 429 && /free_tier_|FreeTier/.test(txt);
  return Object.assign(new Error(`HTTP ${r.status} ${firstSentence(msg)}`), { status: r.status, hostCode: typeof err?.code === 'string' ? err.code : null, retryAfter: named, freeTier, tooLong: tooLongAnswer(r.status, msg, err?.code) });
}
/** Did the provider say the ask is longer than the model's window? Read from its own answer: OpenAI-style
 *  context_length_exceeded, Anthropic "prompt is too long", Gemini "exceeds the maximum number of tokens", Ollama and
 *  llama.cpp "exceeds the context length", or 413. A rate limit (429) never is. */
export function tooLongAnswer(status, text, code = null) {
  if (Number(status) === 429) return false;
  if (code === 'context_length_exceeded' || Number(status) === 413) return true;
  return /maximum context length|context[ _](length|window)[ _]exceeded|exceeds? the (maximum )?context( length| window| size)?|prompt is too long|exceeds the maximum number of (input )?tokens|input is too long|too many (input )?tokens for (the|this) model|context size has been exceeded/i.test(String(text || ''));
}
function short(t) { return String(t || '').replace(/\s+/g, ' ').slice(0, 160); }
function safeJson(x) { try { return x ? JSON.parse(x) : {}; } catch { return {}; } }
