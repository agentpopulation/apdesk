// The media door (contracts/MEDIA-DOOR.md): the desk's own local gateway for pictures, picture edits, video, speech and
// music. One call for modules, make(), and one small adapter per provider under core/media/. Free paths first: a picture
// program on the person's own PC or LAN device (ComfyUI), Cloudflare's daily allowance, Gemini's free speech. A call that
// may cost money is made only while Paid model calls is on, inside the spend limits, and above the per-item limit only
// after a per-item yes. Files are saved in the person's own folder, workspace/make/<yyyy-mm>/, and nothing is posted.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { keyDoor } from './seal.js';
import comfy, { COMFY_DEFAULT } from './media/comfy.js';
import cloudflare from './media/cloudflare.js';
import gemini, { FREE_TIER_WORDS } from './media/gemini.js';
import openrouter from './media/openrouter.js';
import elevenlabs from './media/elevenlabs.js';
import { checkEntry, addedAdapter } from './media/added.js';
import { fail, mimeOf } from './media/util.js';
import { isLocalAddress, allowLocalEngine } from './offline.js';
import { GATEWAY_PORT } from './model-door.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PRICES = JSON.parse(fs.readFileSync(path.join(here, 'media', 'prices.json'), 'utf8')).prices;
const RATES = JSON.parse(fs.readFileSync(path.join(here, 'providers.json'), 'utf8')).usdRates;
/** The five kinds of work, and "listen" (a recording turned into words, for Voice). */
export const KINDS = Object.freeze(['picture', 'edit', 'video', 'speech', 'music']);
const ALL_KINDS = new Set([...KINDS, 'listen']);
const WORD = { picture: 'A picture', edit: 'A picture edit', video: 'A video', speech: 'Speech', music: 'Music', listen: 'A recording into words' };
const BUILT = [comfy, cloudflare, gemini, openrouter, elevenlabs];
const MAX_JOBS = 200;
const LOOP = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const POLL_MS = { comfy: 1500, gemini: 10000 };
const UNCOUNTED = 'The cost is not known, so it cannot be counted in your spend limits.';

/** Money in the person's currency and number style. A currency whose sign is "$" is named by its code instead. */
export function moneyLine(minor, currency, locale) {
  const n = (Number(minor) || 0) / 100;
  const f = (display) => { try { return new Intl.NumberFormat(locale || undefined, { style: 'currency', currency, currencyDisplay: display, minimumFractionDigits: n < 100 ? 2 : 0, maximumFractionDigits: n < 100 ? 2 : 0 }).format(n); } catch { return `${currency} ${n.toFixed(2)}`; } };
  const s = f('symbol');
  return s.includes('$') ? f('code') : s;
}
const refuse = (message, code, status = 409, extra = {}) => fail(message, code, { status, ...extra });

export class MediaDoor {
  /** deps: see mediaForCore and mediaForModule below; tests build it with fakes. */
  constructor(deps) {
    this.d = deps; this.running = new Map(); this.usedAsks = new Set(); this.engines = new Map();
    this.offStop = deps.panic?.onStop?.(() => ({ media: this.stopAll('Stopped by Panic') }));
    this.recover();
  }
  close() { try { this.offStop?.(); } catch {} for (const id of [...this.running.keys()]) this.stop(id, 'Stopped'); }
  get s() { return this.d.settings; }
  kvGet(k, f) { try { return this.d.kv.get(k, f) ?? f; } catch { return f; } }
  kvSet(k, v) { this.d.kv.set(k, v); }

  // ---------- providers
  added() { return (this.kvGet('added', []) || []).map(e => addedAdapter(e)); }
  adapters() { return [...BUILT, ...this.added()]; }
  adapter(id) { return this.adapters().find(a => a.id === id) || null; }
  comfyConf() { return { on: false, baseUrl: COMFY_DEFAULT, graphs: {}, ...(this.kvGet('comfy', {}) || {}) }; }
  /** A LAN address only when it is one of the person's own nodes (Models › Nodes, Network): compared by host. */
  ownAddress(url) {
    let u; try { u = new URL(String(url)); } catch { return false; }
    if (LOOP.has(u.hostname)) return true;
    if (!isLocalAddress(u.href)) return false;
    return (this.s.get('network.lanNodes') || []).some(n => { try { return n && n.enabled !== false && new URL(n.baseUrl).hostname === u.hostname; } catch { return false; } });
  }
  /** An added API is on the person's own PC or network only when its address is one of his own (ownAddress); a private
   *  address that is not one of his nodes counts as online: Offline refuses it and its price holds. The model gateway's
   *  port, on this PC or a LAN node, is online too: the gateway may call a paid key, so its cost is not known. */
  where(a) {
    if (a.id === 'comfy') return LOOP.has(safeHost(this.comfyConf().baseUrl)) ? 'pc' : 'lan';
    if (a.added && gatewayPort(a.base())) return 'online';
    if (a.added) return this.ownAddress(a.base()) ? (LOOP.has(safeHost(a.base())) ? 'pc' : 'lan') : 'online';
    return a.where;
  }
  base(a, key) { return this.d.bases?.[a.id] || (a.id === 'comfy' ? this.comfyConf().baseUrl.replace(/\/$/, '') : a.base?.(key?.meta)); }
  /** The key for a call. A model key comes in the owner's rotation order: o.fresh takes this job's turn (once per job, in
   *  start()); without it the order is only read (lists and estimates move no turn). o.keyId: the key a job started with. */
  key(a, o = {}) {
    if (!a.key) return { none: true };
    if (a.key.from === 'added') { const v = this.d.addedKeys?.get(a.key.id); return v ? { value: v } : null; }
    return this.d.key?.(a.key.from, a.key.id, o) || null;
  }

  // ---------- cost
  priceOf(a, kind, model) {
    if (a.added) { const e = (this.kvGet('added', []) || []).find(x => 'added:' + x.id === a.id); return e?.price ? { ...e.price, provider: a.id } : null; }
    return PRICES.find(p => p.provider === a.id && (p.kind === kind || p.kind === '*') && String(model || '').toLowerCase().includes(p.match)) || null;
  }
  /** estimate({ kind, provider, model?, prompt?, seconds?, count? }) -> { free: true, ... } | { amount, currency, line, ... } | { unknown: true, line } */
  estimate(o = {}, given = undefined) {
    const a = this.adapter(o.provider); if (!a) return { unknown: true, line: 'cost not known' };
    const model = o.model || a.defaults?.[o.kind] || '';
    if (a.id === 'comfy') return { free: true, line: 'free', said: 'runs on your own PC or device' };
    // the person's own node is free unless he entered a price for it
    if (a.added && this.where(a) !== 'online' && !(this.priceOf(a, o.kind, model)?.each > 0)) return { free: true, line: 'free', said: 'on your own network' };
    const p = this.priceOf(a, o.kind, model);
    const k = given !== undefined ? given : this.key(a);   // given: the key this job goes out on
    const tier = k?.id && this.d.keyTier ? this.d.keyTier(a.key.id, k.id) : null;
    if ((this.kvGet('plans', {}) || {})[a.id] === 'free' && PRICES.some(x => x.provider === a.id && x.planFree)) return { free: true, line: 'free', said: 'your free plan' };
    if (p?.allowance) return tier === 'free' ? { free: true, line: 'free', said: p.said, read: p.read } : { unknown: true, line: 'cost not known', why: `Mark your ${a.name} key Free tier in Models to use its daily allowance.` };
    if (p?.freeTier && tier === 'free') return { free: true, line: 'free', said: 'free tier', trains: FREE_TIER_WORDS };
    if (!p || p.each == null) return { unknown: true, line: 'cost not known' };
    const units = p.per === 'second' ? Number(o.seconds) || (o.kind === 'speech' ? Math.max(1, Math.ceil(String(o.prompt || '').length / 15)) : 8)
      : p.per === '1000 characters' ? Math.max(1, String(o.prompt || '').length) / 1000 : Math.max(1, Number(o.count) || 1);
    const mine = this.s.get('currency'); const from = p.currency || 'USD';
    if (!RATES[mine] || !RATES[from]) return { unknown: true, line: 'cost not known', why: 'No exchange rate for your currency.' };
    const amount = Math.max(1, Math.ceil(p.each * units / RATES[from] * RATES[mine] * 100));
    return { amount, currency: mine, line: 'about ' + moneyLine(amount, mine, this.s.get('locale')), each: p.each, per: p.per, providerCurrency: from, read: p.read || null, source: p.source || null };
  }
  /** One line above the Make button: what leaves the PC and where it goes. */
  uploadLine(o = {}) {
    const a = this.adapter(o.provider); if (!a) return '';
    const w = this.where(a);
    if (w === 'pc') return 'Stays on this PC';
    if (w === 'lan') return 'Stays on your own network';
    const n = (o.inputs || []).length; const pics = (o.inputs || []).filter(x => x.kind === 'picture').length; const voices = n - pics;
    const parts = [o.kind === 'listen' ? null : 'Words', pics ? `${pics} picture${pics > 1 ? 's' : ''}` : null, voices ? (o.kind === 'listen' ? 'The recording' : `${voices} voice recording${voices > 1 ? 's' : ''}`) : null].filter(Boolean);
    return `${parts.join(' and ')} go${parts.length === 1 && !/s$/.test(parts[0]) ? 'es' : ''} to ${a.sendsTo}`;
  }

  // ---------- what is usable now
  /** list() -> [{ id, name, where, sends, note?, kinds: { <kind>: { state, why, cost, model } } }]. state: Ready, Needs a key, Off, Held, Not on this PC. */
  async list() {
    const out = [];
    const online = this.s.get('online') !== false;
    for (const a of this.adapters()) {
      const where = this.where(a); const k = this.key(a);
      let common = null;
      if (a.id === 'comfy') {
        const c = this.comfyConf();
        if (!c.on) common = { state: 'Off', why: 'Say yes to use ComfyUI on this PC.' };
        else if (!this.ownAddress(c.baseUrl)) common = { state: 'Off', why: 'That address is not this PC or one of your own devices.' };
        else if (!(await this.answers(a))) common = { state: 'Not on this PC', why: 'ComfyUI did not answer at its address.' };
      } else if (!k) common = { state: 'Needs a key', why: a.key?.from === 'service' ? `Add your ${a.name} key on the Models page under service keys.` : `Add your ${a.name} key on the Models page.` };
      if (!common && !online && where === 'online') common = { state: 'Off', why: 'The desk is offline.' };
      const kinds = {};
      for (const kind of a.kinds) {
        const model = a.defaults?.[kind] || null; const cost = this.estimate({ kind, provider: a.id, model });
        let st = common;
        if (!st && a.id === 'comfy' && !comfy.graphFor(kind, this.comfyConf().graphs)) st = { state: 'Off', why: `Save a ComfyUI graph for ${kind}.` };
        if (!st && !cost.free && !this.d.paidOn()) st = { state: 'Held', why: cost.unknown ? 'The cost is not known and paid calls are off.' : 'Paid calls are off.' };
        if (!st && cost.unknown && !this.d.record) st = { state: 'Held', why: UNCOUNTED };
        kinds[kind] = { ...(st || { state: 'Ready', why: '' }), cost: cost.line, model };
      }
      const note = a.id === 'gemini' ? FREE_TIER_WORDS.line : null;
      out.push({ id: a.id, name: a.name, where, sends: where === 'online' ? a.sendsTo : null, note, kinds });
    }
    return out;
  }
  async answers(a) {
    const base = this.base(a);
    try { return await this.withEngine(base, async () => { const r = await this.d.fetch(base + '/system_stats', { signal: AbortSignal.timeout(1500) }); return r.ok; }); } catch { return false; }
  }
  /** While Offline the process guard lets only listed addresses through: ComfyUI on loopback is listed while a call runs. */
  async withEngine(base, fn) {
    let off = null;
    try { const u = new URL(base); if (u.protocol === 'http:' && LOOP.has(u.hostname) && u.port) { off = allowLocalEngine(base); this.engines.set(base, (this.engines.get(base) || 0) + 1); } } catch {}
    try { return await fn(); } finally {
      if (off) { const n = (this.engines.get(base) || 1) - 1; if (n <= 0) { this.engines.delete(base); off(); } else this.engines.set(base, n); }
    }
  }

  // ---------- jobs
  jobs() { return (this.kvGet('jobs', []) || []).map(({ remote, out, keyId, ...j }) => ({ ...j, resumable: !!remote && j.state === 'making' })); }
  job(id) { return this.jobs().find(j => j.id === id) || null; }
  save(job) {
    const list = (this.kvGet('jobs', []) || []).filter(j => j.id !== job.id);
    this.kvSet('jobs', [{ ...job, updated: new Date().toISOString() }, ...list].slice(0, MAX_JOBS));
    try { this.d.events?.emit?.('media', { id: job.id, state: job.state }); } catch {}
  }
  raw(id) { return (this.kvGet('jobs', []) || []).find(j => j.id === id) || null; }
  /** After a restart: a job that waits on a provider (ComfyUI's prompt, a Gemini video) is polled again; anything else stopped. */
  recover() {
    for (const j of this.kvGet('jobs', []) || []) {
      if (j.state !== 'making') continue;
      const a = this.adapter(j.provider);
      if (!(j.remote && a?.poll)) this.save({ ...j, state: 'stopped', line: 'Stopped when the desk closed.' });
    }
    if (this.d.autoResume !== false) setImmediate(() => { this.resume().catch(e => this.d.log?.('media resume', e.message)); });
  }
  /** Poll again every job that waits on a provider (or one by id). Returns the ids resumed. */
  async resume(id = null) {
    if (this.d.panic?.halted) return [];
    const ids = [];
    for (const j of this.kvGet('jobs', []) || []) {
      if (j.state !== 'making' || !j.remote || this.running.has(j.id) || (id && j.id !== id)) continue;
      const a = this.adapter(j.provider); if (!a?.poll) continue;
      ids.push(j.id);
      this.track(j.id, (signal) => this.follow(a, j, { signal, cost: j.cost?.minor ?? null, approved: !!j.cost?.approved }));
    }
    return ids;
  }
  /** also: the caller's own stop signal; it stops this job as Stop does (a module's Panic child takes one parent only). */
  track(id, fn, also = null) {
    const ac = new AbortController();
    const stopIt = () => ac.abort('stopped');
    if (also?.aborted) stopIt(); else also?.addEventListener?.('abort', stopIt, { once: true });
    const signal = this.d.panic?.child ? this.d.panic.child(ac.signal) : ac.signal;
    const p = fn(signal).catch(() => {}).finally(() => { this.running.delete(id); signal.release?.(); also?.removeEventListener?.('abort', stopIt); });
    this.running.set(id, { ac, p });
    return p;
  }
  stop(id, line = 'Stopped') {
    const r = this.running.get(id); r?.ac.abort('stopped');
    const j = this.raw(id);
    if (j && j.state === 'making') {
      const a = this.adapter(j.provider);
      if (j.remote && a?.stop) { const k = this.key(a, { keyId: j.keyId }); a.stop(j.remote, this.io(a, k)).catch(() => {}); }
      this.save({ ...j, state: 'stopped', line, remote: null });
    }
    return this.job(id);
  }
  stopAll(line) { const ids = [...this.running.keys()]; for (const id of ids) this.stop(id, line); return ids.length; }
  io(a, k, signal) {
    return { fetch: (u, i) => this.d.fetch(u, i), key: k?.value || null, meta: k?.meta || null, base: this.base(a, k), signal, graphs: this.comfyConf().graphs, refused: (status) => this.d.keyRefused?.(a, status, k?.id) };
  }

  // ---------- make
  /** make(o) -> the finished job: { id, kind, state, provider, model, cost: { line, minor? }, files, text? }. */
  async make(o = {}) { const { job, done } = await this.start(o); await done; const j = this.job(job.id) || job; if (j.state === 'failed') throw refuse(j.line || 'It could not be made.', j.code || 'provider', 502, { job: j }); if (j.state === 'stopped') throw refuse('Stopped.', 'aborted', 409, { job: j }); return { ...j, ...(this.texts?.get(job.id) != null ? { text: this.texts.get(job.id) } : {}) }; }
  /** submit(o) -> the job at once (state making); the work goes on in the background. */
  async submit(o = {}) { const { job } = await this.start(o); return job; }
  async start(o) {
    const kind = String(o.kind || '');
    if (!ALL_KINDS.has(kind)) throw refuse('Choose picture, edit, video, speech or music.', 'bad_kind', 400);
    if (this.d.panic?.halted) throw refuse('Everything is stopped. Press Resume first.', 'halted');
    const prompt = String(o.prompt ?? '').trim().slice(0, 5000);
    if (!prompt && kind !== 'listen') throw refuse('Write what to make first.', 'bad_input', 400);
    const a = this.pickAdapter(kind, o.provider);
    const model = o.model || a.defaults?.[kind] || null;
    const where = this.where(a);
    // trust: a real person's face or voice only with the tick; the files must be the person's own
    const inputs = this.readInputs(o.inputs || []);
    if (inputs.length && kind !== 'listen' && o.rights !== true) throw refuse('Tick that you have the right to use the faces and voices in these files. Without it nothing is sent or made.', 'no_consent', 400);
    const k = this.reach(a, kind, true);   // the key is chosen once per job: priced, sent, polled and stopped on it
    // money
    const est = this.estimate({ kind, provider: a.id, model, prompt, seconds: o.seconds, count: 1 }, k);
    const spend = await this.gate(a, kind, est, o);
    // what leaves the PC, said before it leaves
    if (where === 'online' && inputs.length) await this.uploadAsk(a, kind, inputs, o);
    // where the file goes
    const now = new Date();
    const outs = kind === 'listen' ? null : this.outPath(kind, now, o.saveTo);
    if (outs && !o.saveTo) {
      const d = await this.d.approval.request({ agentId: o.agentId || null, chatId: o.chatId || 'make', action: 'file.write', title: `Save ${outs.rel}`, detail: 'Your folder › make', payload: { path: outs.rel }, signal: o.signal });
      if (!d.ok) throw refuse(d.reason === 'halted' ? 'Stopped.' : 'Saving the file was not allowed.', 'not_approved', 403);
    }
    const job = { id: 'mk_' + crypto.randomBytes(6).toString('hex'), kind, provider: a.id, providerName: a.name, model, prompt: prompt.slice(0, 300), state: 'making', line: 'Making', cost: { line: est.line, minor: spend.cost, approved: !!spend.approved }, files: [], keyId: k?.id || null, created: now.toISOString(), by: o.owner ? 'owner' : (o.agentId || 'module'), out: outs, rights: inputs.length && kind !== 'listen' ? { ticked: true, at: now.toISOString() } : null };
    this.save(job);
    const done = this.track(job.id, (signal) => this.run(a, job, { inputs, prompt, model, signal, o, k, cost: spend.cost, approved: !!spend.approved }), o.signal);
    return { job: this.job(job.id), done };
  }
  /** Where the call may go, before anything is asked: ComfyUI's own checks, Offline, the key. -> the key. */
  reach(a, kind, fresh = false) {
    if (a.id === 'comfy') {
      if (!this.comfyConf().on) throw refuse('ComfyUI is off. Say yes to use it first.', 'off');
      if (!this.ownAddress(this.base(a))) throw refuse('ComfyUI must be on this PC or one of your own devices.', 'not_own');
      if (!comfy.graphFor(kind, this.comfyConf().graphs)) throw refuse(`Save a ComfyUI graph for ${kind} first.`, 'no_graph');
    }
    if (this.s.get('online') === false && this.where(a) === 'online') throw refuse(`The desk is offline, so nothing was sent to ${a.sendsTo}.`, 'offline');
    const k = this.key(a, { fresh });
    if (!k) throw refuse(`Add your ${a.name} key on the Models page first.`, 'no_key');
    return k;
  }
  /** check(o) -> the estimate, or the refusal make() would give, with nothing asked, sent or spent: a module asks its own
   *  question (Voice's "Send to ElevenLabs") only after this passes. Same inputs as make() without the files. */
  check(o = {}) {
    const kind = String(o.kind || '');
    if (!ALL_KINDS.has(kind)) throw refuse('Choose picture, edit, video, speech or music.', 'bad_kind', 400);
    if (this.d.panic?.halted) throw refuse('Everything is stopped. Press Resume first.', 'halted');
    const a = this.pickAdapter(kind, o.provider);
    this.reach(a, kind);
    const est = this.estimate({ kind, provider: a.id, model: o.model || a.defaults?.[kind] || null, prompt: String(o.prompt ?? ''), seconds: o.seconds, count: 1 });
    this.hold(est);
    return { provider: a.id, ...est };
  }
  /** The money switch and the limits: a refusal (Held) or nothing. */
  hold(est) {
    if (est.free) return;
    if (!this.d.paidOn()) throw refuse(est.unknown ? `Held: the cost is not known and paid calls are off.${est.why ? ' ' + est.why : ''}` : `Held: this costs ${est.line} and paid calls are off.`, 'paid_off', 409, { held: true });
    // a cost not known reaches the day and month limits only through the calls table; without it, the call is held
    if (est.unknown && !this.d.record) throw refuse('Held: ' + UNCOUNTED.charAt(0).toLowerCase() + UNCOUNTED.slice(1), 'unknown_cost', 409, { held: true });
    const lim = this.d.overLimit?.(); if (lim) throw refuse(`Held: ${lim === 'no limits' ? 'no paid call is made without spend limits. Set them in Settings › Payments.' : 'the ' + lim + ' is reached.'}`, 'limit', 409, { held: true });
  }
  pickAdapter(kind, provider) {
    if (provider) { const a = this.adapter(provider); if (!a || !a.kinds.includes(kind)) throw refuse(`${a?.name || 'That provider'} does not make ${kind}.`, 'bad_provider', 400); return a; }
    // free first: the person's own PC or device, then a free route he has; else the first he has a key for
    const all = this.adapters().filter(x => x.kinds.includes(kind) && (x.id !== 'comfy' || this.comfyConf().on) && this.key(x));
    const pick = all.find(x => this.estimate({ kind, provider: x.id }).free) || all[0];
    if (!pick) throw refuse(`To make ${kind}, add a key on the Models page, or say yes to ComfyUI on this PC.`, 'no_provider');
    return pick;
  }
  readInputs(list) {
    const root = path.resolve(this.d.workspace);
    return list.slice(0, 14).map((x) => {
      const kindOf = x.kind === 'voice' ? 'voice' : 'picture';
      let data = x.data; let name = x.name || null;
      if (!data) {
        const abs = path.isAbsolute(String(x.path || '')) ? path.resolve(x.path) : this.d.workspacePath(String(x.path || ''));
        if (!abs.startsWith(root + path.sep) || !fs.existsSync(abs)) throw refuse('That file is not in your folder.', 'bad_input', 404);
        data = fs.readFileSync(abs); name = path.basename(abs);
      }
      if (!Buffer.isBuffer(data) || data.length > 25 * 1024 * 1024) throw refuse('A file to send is too large.', 'bad_input', 413);
      const ext = String(x.ext || /\.(\w+)$/.exec(name || '')?.[1] || (kindOf === 'voice' ? 'wav' : 'png')).toLowerCase();
      return { kind: kindOf, data, ext, mime: x.mime || mimeOf(ext), name };
    });
  }
  /** The money gate. Free: on. Priced or not known: only while Paid model calls is on, inside the limits; above the
   *  per-item limit, with an unknown cost, or where the door cannot record the cost itself: one spend approval for this item. */
  async gate(a, kind, est, o) {
    if (est.free) return { cost: 0 };
    this.hold(est);
    const perItem = Number(this.s.get('spend.perItem'));
    if (!est.unknown && this.d.record && Number.isFinite(perItem) && est.amount <= perItem) return { cost: est.amount };
    const r = await this.d.approval.request({ agentId: o.agentId || null, chatId: o.chatId || 'make', action: 'spend', title: `${WORD[kind]} with ${a.name}: ${est.line}`, detail: est.unknown ? 'The cost is not known.' : `${est.per ? 'Priced per ' + est.per : ''}${est.read ? ', as read on ' + est.read : ''}`, amount: est.unknown ? undefined : est.amount, currency: est.unknown ? undefined : est.currency, payload: { provider: a.id, kind }, signal: o.signal });
    if (!r.ok) throw refuse(r.reason === 'halted' ? 'Stopped.' : 'The spend was not approved.', 'not_approved', 403);
    return { cost: est.unknown ? null : est.amount, approved: true };
  }
  /** Files leave the PC only after a line that names where they go: one net.post approval, or the one the caller already
   *  got for this send (Voice asks first in its own words), checked here: approved, a send, naming this provider, unused. */
  async uploadAsk(a, kind, inputs, o) {
    if (o.asked) {
      const row = this.d.approval.get?.(o.asked);
      const fresh = row && Date.now() - new Date(row.decided || row.created || 0).getTime() < 10 * 60000;
      if (row && row.status === 'approved' && row.action === 'net.post' && String(row.title || '').includes(a.sendsTo) && fresh && !this.usedAsks.has(o.asked)) { this.usedAsks.add(o.asked); return; }
    }
    const title = `Send to ${a.sendsTo}: ${this.uploadLine({ provider: a.id, kind, inputs })}`;
    const d = await this.d.approval.request({ agentId: o.agentId || null, chatId: o.chatId || 'make', action: 'net.post', title, detail: `${WORD[kind]} · ${a.name}`, payload: { provider: a.id, files: inputs.map(x => x.name || x.kind) }, signal: o.signal });
    if (!d.ok) throw refuse(d.reason === 'halted' ? 'Stopped.' : `Sending to ${a.sendsTo} was not allowed.`, 'not_approved', 403);
  }
  outPath(kind, now, saveTo) {
    if (saveTo) {
      const abs = path.resolve(String(saveTo));
      if (!abs.startsWith(path.resolve(this.d.workspace) + path.sep)) throw refuse('A file is saved only in your own folder.', 'bad_input', 400);
      return { abs, rel: path.relative(this.d.workspace, abs).split(path.sep).join('/'), fixed: true };
    }
    const zone = this.s.get('timeZone') || undefined;
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]));
    const month = `${p.year}-${p.month}`;
    const name = `${kind}-${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}-${crypto.randomBytes(2).toString('hex')}`;
    return { dir: `make/${month}`, name, rel: `make/${month}/${name}.*` };
  }
  async run(a, job, c) {
    const io = this.io(a, c.k, c.signal);
    try {
      const r = await this.withEngine(io.base, () => a.run({ kind: job.kind, prompt: c.prompt, inputs: c.inputs, model: c.model, size: c.o.size, seconds: c.o.seconds, voice: c.o.voice, language: c.o.language }, io));
      if (r.remote) { this.save({ ...this.raw(job.id), remote: r.remote, model: r.model || job.model, line: 'Making' }); return await this.follow(a, this.raw(job.id), { signal: c.signal, cost: c.cost, approved: c.approved }); }
      return this.finish(a, this.raw(job.id), r, c);
    } catch (e) { return this.failed(a, job, e, c); }
  }
  /** Poll a provider's long job until its files are there. */
  async follow(a, job, c) {
    const k = this.key(a, { keyId: job.keyId }); const io = this.io(a, k, c.signal);
    try {
      for (;;) {
        if (c.signal.aborted) throw Object.assign(new Error('Stopped'), { code: 'aborted' });
        const r = await this.withEngine(io.base, () => a.poll(job.remote, io));
        if (r.done) return this.finish(a, this.raw(job.id) || job, r, c);
        await new Promise((ok) => { const t = setTimeout(ok, this.d.pollMs ?? POLL_MS[a.id] ?? 3000); c.signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
      }
    } catch (e) { return this.failed(a, job, e, c); }
  }
  finish(a, job, r, c) {
    if (!job || job.state !== 'making') return job;
    if (c?.signal?.aborted) return this.failed(a, job, Object.assign(new Error('Stopped'), { code: 'aborted' }), c);   // stopped while the answer came: no file
    const files = [];
    if (job.out?.fixed) { const f = r.files?.[0]; if (f) { fs.mkdirSync(path.dirname(job.out.abs), { recursive: true }); fs.writeFileSync(job.out.abs, f.data); files.push(job.out.rel); } }
    else if (job.out) {
      const dir = this.d.workspacePath(...job.out.dir.split('/')); fs.mkdirSync(dir, { recursive: true });
      (r.files || []).forEach((f, i) => {
        const name = `${job.out.name}${i ? '-' + (i + 1) : ''}.${f.ext}`;
        fs.writeFileSync(path.join(dir, name), f.data);
        // the card beside the file: the words, who made it and what it cost; the gallery is this folder
        fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify({ words: job.prompt, kind: job.kind, provider: a.name, model: r.model || job.model, madeWith: `${a.name}${(r.model || job.model) ? ' · ' + (r.model || job.model) : ''}`, cost: job.cost.line, at: new Date().toISOString(), zone: this.s.get('timeZone') || null, rights: job.rights }, null, 2));
        files.push(`${job.out.dir}/${name}`);
      });
    }
    if (r.text != null) { this.texts ??= new Map(); this.texts.set(job.id, r.text); if (this.texts.size > 20) this.texts.delete(this.texts.keys().next().value); }
    this.record(a, job, r.model || job.model, true, c);
    const done = { ...job, model: r.model || job.model, state: 'done', line: 'Done', files, remote: null };
    this.save(done);
    return done;
  }
  failed(a, job, e, c) {
    const cur = this.raw(job.id) || job;
    if (cur.state !== 'making') return cur;
    const stopped = c.signal?.aborted || e?.code === 'aborted' || e?.name === 'AbortError';
    // a model key at its limit or refused rests in the model door, so the next make takes the owner's next key
    if (!stopped && a.key?.from === 'model' && cur.keyId && (e?.code === 'limit' || e?.code === 'key_refused')) this.d.keyRefused?.(a, e.code === 'limit' ? 429 : 401, cur.keyId);
    const out = { ...cur, state: stopped ? 'stopped' : 'failed', line: stopped ? 'Stopped' : (e?.code === 'offline' ? 'The desk is offline.' : String(e?.message || 'It could not be made.').slice(0, 200)), code: e?.code || null, remote: null };
    this.save(out);
    return out;
  }
  /** Every item made is written where the day and month limits read it (the calls table, core only). An item the owner
   *  approved with its amount is counted by the approval door already, so its row carries 0; a cost not known carries null.
   *  A call that failed costs nothing and is not written (a failed picture must not read as a failing chat provider). */
  record(a, job, model, ok, c) {
    if (!this.d.record || !ok) return;
    const cost = c.approved ? (c.cost == null ? null : 0) : c.cost;
    try { this.d.record({ provider: a.id, model: model || '', purpose: job.kind, ok: true, cost, error: null }); } catch (e) { this.d.log?.('media record', e.message); }
    // a sent item counts on its model key as a chat call does, so "Least used today" moves on to the next key
    if (a.key?.from === 'model' && job.keyId) this.d.countKey?.(job.keyId);
  }

  // ---------- the gallery: the folder is the list
  gallery({ kind = null, limit = 200 } = {}) {
    const root = this.d.workspacePath('make'); const out = [];
    let months = []; try { months = fs.readdirSync(root).filter(m => /^\d{4}-\d{2}$/.test(m)).sort().reverse(); } catch { return []; }
    for (const m of months) {
      let names = []; try { names = fs.readdirSync(path.join(root, m)).filter(n => n.endsWith('.json')); } catch {}
      for (const n of names) {
        let card = null; try { card = JSON.parse(fs.readFileSync(path.join(root, m, n), 'utf8')); } catch { continue; }
        const file = n.slice(0, -5);
        if (!fs.existsSync(path.join(root, m, file)) || (kind && card.kind !== kind)) continue;
        out.push({ file: `make/${m}/${file}`, kind: card.kind, words: card.words, madeWith: card.madeWith, cost: card.cost, at: card.at });
      }
    }
    return out.sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, limit);
  }

  // ---------- the person's own choices (module routes call these only for the owner)
  setComfy({ on, baseUrl } = {}) {
    const c = this.comfyConf();
    if (baseUrl !== undefined) { const u = String(baseUrl || COMFY_DEFAULT).trim().replace(/\/$/, ''); if (!this.ownAddress(u)) throw refuse('ComfyUI must be on this PC or one of your own devices added under Network.', 'not_own', 400); c.baseUrl = u; }
    if (on !== undefined) c.on = on === true;
    this.kvSet('comfy', c); return { on: c.on, baseUrl: c.baseUrl, graphs: Object.keys(c.graphs || {}) };
  }
  saveGraph(kind, graph) {
    if (!KINDS.includes(kind)) throw refuse('Choose picture, edit, video, speech or music.', 'bad_kind', 400);
    const g = typeof graph === 'string' ? JSON.parse(graph) : graph;
    if (!g || typeof g !== 'object' || !Object.values(g).every(n => n && typeof n.class_type === 'string')) throw refuse('That is not a ComfyUI graph saved with "Save (API)".', 'bad_graph', 400);
    const c = this.comfyConf(); c.graphs = { ...(c.graphs || {}), [kind]: g }; this.kvSet('comfy', c); return Object.keys(c.graphs);
  }
  /** The person's word that his account with a provider is on its free plan (ElevenLabs): its calls then cost nothing. */
  setPlan(provider, plan) { const p = { ...(this.kvGet('plans', {}) || {}) }; if (plan === 'free') p[provider] = 'free'; else delete p[provider]; this.kvSet('plans', p); return p; }
  addApi(entry, key = null) {
    const e = checkEntry(entry); if (e instanceof Error) throw e;
    if (BUILT.some(b => b.id === e.id)) throw refuse('That name is taken.', 'bad_entry', 400);
    this.kvSet('added', [...(this.kvGet('added', []) || []).filter(x => x.id !== e.id), e]);
    if (key) this.d.addedKeys?.set(e.id, String(key));
    return { ...e, hasKey: !!this.d.addedKeys?.get(e.id) };   // the key is never given back
  }
  removeApi(id) { this.kvSet('added', (this.kvGet('added', []) || []).filter(x => x.id !== id)); this.d.addedKeys?.set(id, null); return true; }

  forModule() {
    return Object.freeze({
      make: (o) => this.make(o), submit: (o) => this.submit(o), estimate: (o) => this.estimate(o), check: (o) => this.check(o), uploadLine: (o) => this.uploadLine(o),
      plan: (p) => (this.kvGet('plans', {}) || {})[p] || null,
      list: () => this.list(), jobs: () => this.jobs(), job: (id) => this.job(id), stop: (id) => this.stop(id), resume: (id) => this.resume(id),
      gallery: (o) => this.gallery(o), kinds: KINDS,
      // the person's own choices: a module calls these only from a route where arg.owner is true
      setComfy: (o) => this.setComfy(o), saveGraph: (k, g) => this.saveGraph(k, g), setPlan: (p, v) => this.setPlan(p, v), addApi: (e, k) => this.addApi(e, k), removeApi: (id) => this.removeApi(id),
    });
  }
}
function safeHost(u) { try { return new URL(String(u)).hostname; } catch { return ''; } }
/** An address on the model gateway's port on this PC or the home network (as the model door's viaGateway reads a key). */
function gatewayPort(u) { try { const x = new URL(String(u)); return isLocalAddress(x.href) && Number(x.port) === GATEWAY_PORT; } catch { return false; } }

/** The door for a space, from its core: model keys from the model door (values stay in the core), service keys from the
 *  key store, costs written to the calls table so the day and month limits see them. */
export function mediaForCore(core, extra = {}) {
  const st = core.storage;
  const kd = keyDoor(st); const secret = (id) => { const r = st.get("SELECT id, value FROM secrets WHERE kind = 'media-key' AND label = ?", id); return r ? kd.take(r.id, r.value) : null; };
  return new MediaDoor({
    settings: core.settings, kv: st.kvScope('core.media'), events: core.events, panic: core.panic, approval: core.approval.forModule(),
    workspace: st.workspace, workspacePath: (...p) => st.workspacePath(...p), log: (...a) => core.log?.('media', ...a),
    fetch: (u, i = {}) => fetch(u, { ...i, signal: core.panic.child(i.signal) }),
    key: (from, id, o = {}) => {
      if (from === 'service') { const v = core.services?.get(id); return v ? { value: v } : null; }
      // the owner's rotation (keyOrder); a job's own key by its id, even while it rests, so its poll and stop stay on it
      const k = o.keyId ? core.model.keysFor(id, true).find(x => x.id === o.keyId && x.enabled) : core.model.keyOrder(id, core.model.liveKeys(id), { fresh: o.fresh === true })[0];
      return k ? { value: k.value, id: k.id, meta: k.meta } : null;
    },
    keyTier: (pid, keyId) => core.model.keyTier(pid, keyId),
    countKey: (keyId) => core.model.countKeyCall(keyId),
    keyRefused: (a, status, keyId) => {
      if (a.key?.from === 'service' && [401, 402, 403, 429].includes(status)) core.services?.report?.(a.key.id, status === 401 || status === 403 ? 'refused' : 'allowance');
      // a model key rests as in the chat path: a refused key 10 minutes; at a limit a minute, unless the owner chose
      // "One key only", where the provider waits and no other key stands in
      if (a.key?.from === 'model' && keyId) {
        if (status === 401 || status === 403) core.model.cool(a.key.id, keyId, 10 * 60000);
        else if (status === 429 && core.model.pools(a.key.id)) core.model.cool(a.key.id, keyId, 60000);
      }
    },
    paidOn: () => core.model.paidOn(), overLimit: () => core.model.overLimit(),
    record: (r) => st.run('INSERT INTO calls (at, agent_id, purpose, provider, model, ok, ms, input_tokens, output_tokens, cost_minor, currency, error) VALUES (?, NULL, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?)', new Date().toISOString(), r.purpose, r.provider, r.model, r.ok ? 1 : 0, r.cost, core.settings.get('currency'), r.error),
    addedKeys: { get: secret, set: (id, v) => { st.run("DELETE FROM secrets WHERE kind = 'media-key' AND label = ?", id); if (v) { const sid = 'sec_media_' + id + '_' + Date.now().toString(36); st.run("INSERT INTO secrets (id, kind, provider, label, value, created, enabled) VALUES (?, 'media-key', 'media', ?, ?, ?, 1)", sid, id, kd.put(sid, v), new Date().toISOString()); } } },
    ...extra,
  });
}

/** The same door built from a module's own context, until the core hands every module ctx.media: service keys and added
 *  APIs only (the model keys stay in the core), and every priced call asks one spend approval, which the limits count. */
export function mediaForModule(ctx, extra = {}) {
  return new MediaDoor({
    settings: ctx.settings, kv: { get: (k, f) => ctx.kv.get('media.' + k, f), set: (k, v) => ctx.kv.set('media.' + k, v) }, events: null, panic: ctx.panic, approval: ctx.approval,
    workspace: ctx.workspace, workspacePath: (...p) => ctx.workspacePath(...p), log: (...a) => ctx.log?.(...a),
    fetch: (u, i) => ctx.fetch(u, i),
    key: (from, id) => { if (from !== 'service') return null; const v = typeof ctx.serviceKey === 'function' ? ctx.serviceKey(id) : null; return v ? { value: v } : null; },
    keyRefused: (a, status) => { if (a.key?.from === 'service' && [401, 402, 403, 429].includes(status)) ctx.serviceKeyRefused?.(a.key.id, status === 401 || status === 403 ? 'refused' : 'allowance'); },
    paidOn: () => ctx.settings.get('spend.paidModels') === true,
    addedKeys: { get: (id) => ctx.secrets?.get('media:' + id) ?? null, set: (id, v) => ctx.secrets?.set('media:' + id, v) },
    ...extra,
  });
}
/** What a module uses: the core's door when the space hands it over (ctx.media), else one built from its context.
 *  -> { media, close }: close() on the module's deactivate lets go of its Panic hook. */
export function mediaFor(ctx) {
  if (ctx.media) return { media: ctx.media, close() {} };
  const own = mediaForModule(ctx);
  return { media: own.forModule(), close: () => own.close() };
}
