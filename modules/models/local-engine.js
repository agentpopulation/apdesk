// The local engine: llama.cpp's own server program (llama-server) and one model that fits this PC, fetched in the
// background through the core downloads service, verified, unpacked into the desk's data folder and run on loopback.
// It is a local provider of the model door ("Local model on this PC"): usable while Offline, never forwards anything.
// Nothing is fetched until the owner asks (Get a local model, or the first-start box); every download asks him first.
// Panic stops the program at once and it is not started again by itself; the owner's next ask starts it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { unpack } from './unpack.js';
import { allowLocalEngine } from '../../app/core/offline.js';
import { sizeText } from '../../app/core/downloads.js';
import { answerWait, residentGb, workingGb, cpuRoomGb } from './hardware.js';
import * as hub from './hub.js';
import { MY_FOLDER, listFolder, findRow, refusal } from './my-models.js';
import PINS from './local-engine.json' with { type: 'json' };
import { kitFor, tickables } from './kit.js';

const NS = 'core.localEngine';
const KIND = 'local-engine';
const NAME = 'Local model on this PC';
const DEFAULTS = Object.freeze({ on: true, keepLoaded: false, idleMinutes: 15, choice: null, engine: null, model: null, own: null, downloads: {}, added: [] });
/** The engine of each data folder, so the Models module's routes ("My own models") reach the one the core made. */
const ENGINES = new Map();
export const engineFor = (dataDir) => ENGINES.get(path.resolve(String(dataDir || ''))) || null;
const HEALTH_MS = 150000;

export class LocalEngine {
  constructor({ storage, panic, events, downloads, dataDir, log = () => {}, pins = PINS, hardware = null, platform = process.platform, arch = process.arch, statfs = null }) {
    this.s = storage; this.panic = panic; this.events = events; this.downloads = downloads; this.log = log; this.statfs = statfs;
    this.pins = pins; this.platform = platform; this.arch = arch;
    this.root = path.resolve(dataDir);
    this.dir = path.join(this.root, 'llama');
    this.hardwareFn = hardware; this.hw = null;
    this.proc = null; this.port = null; this.key = null; this.phase = 'stopped'; this.starting = null;
    this.lastUse = 0; this.restarts = []; this.stopping = false; this.lastError = null; this.stoppedBy = null; this.unallow = null; this.logTail = [];
    this.offPanic = panic.onStop((reason) => /shutting down/i.test(String(reason || '')) ? this.close() : this.onPanic());
    this.idle = setInterval(() => this.idleCheck(), 30000); this.idle.unref?.();
    if (!this.cfg().on) downloads.block(KIND, 'The local engine is switched off on the Models page.');
    this.rewatch();
    ENGINES.set(this.root, this);
    if (this.cfg().keepLoaded && this.usable()) setTimeout(() => { if (!this.closed) this.ensure().catch(e => this.log('local engine', 'start failed', e.message)); }, 50).unref?.();
  }

  // ---------- saved state (core kv: no module can write it)
  cfg() { return { ...DEFAULTS, ...(this.s.kvGet(NS, 'state', {}) || {}) }; }
  save(p) { const n = { ...this.cfg(), ...p }; this.s.kvSet(NS, 'state', n); return n; }
  changed() { try { this.events.emit('models', { change: 'local-engine' }); } catch {} }

  // ---------- picking for this PC
  async hardware() {
    if (this.hw && Date.now() - this.hw.t < 10 * 60000) return this.hw.v;
    let v = null;
    try { v = this.hardwareFn ? await this.hardwareFn() : await (await import('./hardware.js')).scan(); } catch (e) { v = { gpu: null, line: 'The hardware scan did not work: ' + e.message }; }
    v = withMemory(v);
    this.hw = { t: Date.now(), v }; return v;
  }
  /** The plain processor build, or a graphics build only where the scan is sure: Windows with a dedicated card of 4 GB or more. */
  pickBuild(hw) {
    const mine = this.pins.engine.builds.filter(b => b.platform === this.platform && b.arch === this.arch);
    const gpuSure = this.platform === 'win32' && hw?.gpu && hw.gpu.dedicated !== false && Number(hw.gpu.vramGb) >= 4;
    return (gpuSure && mine.find(b => b.gpu === 'vulkan')) || mine.find(b => b.gpu === 'cpu' || b.gpu === 'metal') || null;
  }
  /** Memory the model may use: 90% of graphics memory for a graphics build, else the larger of 60% of the PC's whole memory
   *  and the whole memory less 8 GB (hardware.js cpuRoomGb: a PC with a lot of memory keeps a
   *  fixed 8 GB for the system and programs, not 40%).
   *  Cause of the empty first-start box (Windows on ARM, 22 Nov 2026): this was the smaller of 60% of all memory and 85% of
   *  the memory free at that very moment. At first start the installer has just run and a browser is open, so free memory
   *  is low and a PC with plenty of memory was told nothing fits, with nothing to choose. The model is fetched to disk and
   *  used later, so memory free now is only a note (freeNote in plan), never a reason to refuse. */
  budget(hw, build) {
    if (build?.gpu === 'vulkan' && hw?.gpu) return Number(hw.gpu.vramGb) * 0.9;
    const ram = Number(hw?.ramGb) || 0;
    return hw?.unified ? ram * 0.75 : cpuRoomGb(ram);   // a Mac with Apple silicon: shared memory, as in hardware.js
  }
  /** The context the engine starts the model with, from the memory left after its file: in steps of 8192 tokens, from the
   *  model's own ctx up to CTX_CEILING, never above the context its page or file gives (ctxMax). The memory per 8192 tokens
   *  is the pin's own estimate (needsGb less the file), so a model without room keeps its 8192. A rule of thumb, not a test. */
  ctxFor(m, hw, build) {
    const floor = Number(m?.ctx) || 8192; const fileGb = residentGb(m);   // the part held in memory (an engram stays on disk)
    const per8k = Math.max(0.25, (Number(m?.needsGb) || fileGb) - fileGb);
    const room = this.budget(hw, build) - fileGb;
    const top = Math.min(CTX_CEILING, Number(m?.ctxMax) || CTX_CEILING);
    const want = Math.floor(room / per8k) * 8192;
    return Math.max(Math.min(floor, top), [65536, 32768, 16384, 8192].find(n => n <= want && n <= top) || 0);
  }
  fits(m, hw, build) { return m.needsGb <= this.budget(hw, build); }
  /** The largest model that fits. With no graphics card the engine can use (a processor build), at most noGpuMax. */
  pickModel(hw, build, { capped = true } = {}) {
    const cap = capped ? this.noGpuCap(build) : null;
    // a model from the Downloads list (auto false) is never picked by itself, only when the owner asks for it
    return [...this.pins.models.list].filter(m => m.auto !== false).sort((a, b) => b.size - a.size).find(m => (!cap || m.size <= cap.size) && this.fits(m, hw, build)) || null;
  }
  noGpuCap(build) { return build?.gpu === 'cpu' ? this.pin(this.pins.models.noGpuMax) : null; }
  /** The pinned list, then the models the owner added from Hugging Face (never picked by themselves: auto false). */
  allPins(c = null) { if (!c) { try { c = this.cfg(); } catch { c = {}; } } return [...this.pins.models.list, ...(Array.isArray(c.added) ? c.added : [])]; }
  pin(id) { const own = this.ownNow(); return this.allPins().find(m => m.id === id) || (own && own.id === id ? own : null); }
  nameOf(id) { return this.pin(id)?.name || id; }

  /** What would be downloaded for this PC: the answer the first-start box and the Get button show.
   *  fresh: scan again now. Free memory changes from minute to minute, and the scan is kept for ten minutes,
   *  so without it a "Check again" after closing programs would read the same low figure. */
  async plan(modelId = null, { fresh = false } = {}) {
    if (fresh) this.hw = null;
    const hw = await this.hardware(); const build = this.pickBuild(hw); const c = this.cfg();
    const rec = build ? this.pickModel(hw, build) : null;
    const cap = this.noGpuCap(build); const uncapped = build ? this.pickModel(hw, build, { capped: false }) : null;
    const note = cap && rec && uncapped && uncapped.id !== rec.id ? `No graphics card was found that the engine can use, so the largest model offered is ${cap.name}. A larger model can still be chosen by hand under "Choose another".` : null;
    this.keepAdded();
    const want = modelId ? this.pin(modelId) : (this.pin(c.choice) || rec);
    if (modelId && !want) throw Object.assign(new Error('That model is not on the list.'), { status: 400 });
    const engineHere = !!(c.engine && build && c.engine.build === build.id && fs.existsSync(this.serverPath(c.engine)));
    const modelHere = !!(want && this.modelHere(want.id, c));
    const engineBytes = build && !engineHere ? build.size : 0; const modelBytes = want && !modelHere ? this.toFetch(want, c).reduce((n, f) => n + f.size, 0) : 0;
    const smallest = Math.min(...this.pins.models.list.map(m => m.needsGb)); const room = build ? round1(this.budget(hw, build)) : null;
    const reason = !build ? `There is no ready-made llama.cpp build for this PC (${this.platform} ${this.arch}).`
      : !rec && !want ? (build.gpu === 'vulkan' ? `The graphics card has too little memory for the smallest model (it needs about ${smallest} GB, about ${room} GB can go to a model), so none is recommended.`
        : `This PC has ${round1(Number(hw.ramGb) || 0)} GB of memory, too little for the smallest model (it needs about ${smallest} GB, about ${room} GB can go to a model), so none is recommended.`) : null;
    // memory free right now: a note, never a refusal (a graphics build runs in the card's own memory)
    const free = Number(hw?.ramFreeGb);
    const freeNote = build && want && build.gpu !== 'vulkan' && Number.isFinite(free) && want.needsGb > free ? `Close some programs before you use it: it needs about ${want.needsGb} GB and about ${round1(free)} GB is free right now.` : null;
    return {
      ok: !reason && !!want, reason,
      warning: build && want && !this.fits(want, hw, build) ? TOO_BIG : null, freeNote,
      engine: build ? { id: build.id, name: `llama.cpp ${this.pins.engine.release}`, label: build.label, gpu: build.gpu, size: build.size, sizeText: sizeText(build.size), here: engineHere, licence: this.pins.engine.licence } : null,
      model: want ? this.modelOut(want, hw, build, modelHere) : null,
      recommended: rec?.id || null, note, lowMemory: !!freeNote,
      choices: this.allPins(c).map(m => this.modelOut(m, hw, build, this.modelHere(m.id, c))),
      families: (this.pins.models.families || []).map(f => this.familyOut(f, hw, build, c)),
      engineBytes, modelBytes, totalBytes: engineBytes + modelBytes, totalText: sizeText(engineBytes + modelBytes),
      disk: this.disk(engineBytes + modelBytes),
      licences: [`llama.cpp ${this.pins.engine.release} (${this.pins.engine.licence}) from github.com/ggml-org/llama.cpp`, ...(want ? [`${want.name} by ${want.publisher} (${want.licence}) from huggingface.co/${want.repo}`] : [])],
      hardware: { line: hw?.line || null, ramGb: hw?.ramGb ?? null, ramFreeGb: hw?.ramFreeGb ?? null, gpu: hw?.gpu ? { name: hw.gpu.name, vramGb: hw.gpu.vramGb } : null, budgetGb: room, memoryFrom: hw?.memoryFrom || null, memoryLine: hw?.memoryLine || null },
    };
  }
  modelOut(m, hw, build, here) {
    const fits = !!build && this.fits(m, hw, build);
    const notFit = build && !fits ? `Needs about ${m.needsGb} GB, more than this PC has for a model (about ${round1(this.budget(hw, build))} GB${build.gpu === 'vulkan' ? ' of graphics memory' : ''}).` : null;
    // fitting in memory is not being usable: the expected wait per answer, from the hardware the desk scanned
    // a mixture-of-experts model is timed by the share of it that works for each word (its card's activeB of totalB)
    const w = build ? answerWait(workingGb(m), hw, { onGpu: build.gpu !== 'cpu', moe: m.activeB && m.totalB ? { activeB: m.activeB, totalB: m.totalB } : null }) : null;
    const fit = fitWord({ fits, usable: fits && w ? w.usable : null, needsGb: m.needsGb }, hw, build);
    return { id: m.id, name: m.name, size: m.size, sizeText: sizeText(m.size), files: filesOf(m).length, licence: m.licence, publisher: m.publisher, tools: !!m.tools, auto: m.auto !== false, needsGb: m.needsGb, fits, notFit, usable: fits && w ? w.usable : null, wait: w?.line || null, waitSeconds: w?.seconds ?? null, why: m.why, here,
      fitWord: fit.word, fitLine: fit.line,
      ...(m.from === 'hf' ? { from: 'hf', repo: m.repo, addedAt: m.addedAt || null, hashChecked: m.hashed !== false, gated: m.gated || null } : {}) };
  }
  /** One family (Qwen4 35B-A3B): its picks from lightest to closest to the full model, each in plain words, and ONE suggested
   *  for this PC: the largest that fits. Never picked by itself; nothing here was run on this desk (notRun says so). */
  familyOut(f, hw, build, c = this.cfg()) {
    const picks = this.pins.models.list.filter(m => m.family === f.id).sort((a, b) => a.size - b.size);
    const rows = picks.map(m => {
      const o = this.modelOut(m, hw, build, this.modelHere(m.id, c)); const files = filesOf(m); const disk = files.filter(x => x.onDisk).reduce((n, x) => n + x.size, 0);
      // the same figure as the approval card: only the files still to fetch (a file shared with the model here is kept once;
      // a file already here from an earlier try is checked again, not fetched)
      const fetch = o.here ? [] : this.toFetch(m, c); const left = files.length - fetch.length;
      const why = !left ? '' : files.some(f => this.reusable(f, c)) ? `; the other file is already here and is kept once` : `; the other file is already here and is checked again before use`;
      // the approval card adds the size of every file it lists, a file checked again included: the row gives that figure too
      const listed = o.here ? 0 : files.filter(f => !this.reusable(f, c)).reduce((n, f) => n + f.size, 0); const fetchBytes = fetch.reduce((n, f) => n + f.size, 0);
      const inAll = listed > fetchBytes ? `, ${sizeText(listed)} in all` : '';
      return { ...o, label: m.step, short: m.quant,
        downloadText: o.here ? `${sizeText(m.size)} on this PC (${files.length} files)` : !fetch.length ? `Nothing to download: its ${files.length} files are already here` : `${sizeText(fetchBytes)} to download (${left ? `${fetch.length} of ${files.length} files${inAll}${why}` : `${files.length} files`})`,
        memoryText: `About ${m.needsGb} GB of memory while it runs (the desk's estimate${m.publisherMemory ? `; its publisher says ${m.publisherMemory}` : ''}).`,
        diskText: disk ? `The other ${sizeText(disk)} stays on the disk (an SSD, as its publisher advises) and is read from there while it runs.` : null,
        speedSaid: m.publisherSpeed || null, said: m.publisherSaid || null };
    });
    const top = [...rows].reverse().find(r => r.fits) || null;
    for (const r of rows) r.suggested = !!top && r.id === top.id;
    return { id: f.id, name: f.name, maker: f.maker, filesBy: f.filesBy, licence: f.licence, repo: f.repo, about: f.about, trade: f.trade, notRun: f.notRun, suggested: top?.id || null, picks: rows };
  }
  /** Free space on the drive that holds the desk's data, against what a download needs plus room to spare. null: not checked. */
  disk(bytes) {
    if (!bytes) return null;
    let free = null;
    try { const st = (this.statfs || fs.statfsSync)(this.root); free = Number(st.bavail) * Number(st.bsize); } catch {}
    if (!Number.isFinite(free)) return { enough: null, needBytes: null, freeBytes: null, line: 'The free disk space was not checked.' };
    const need = bytes + Math.max(512 * 1024 ** 2, Math.round(bytes * 0.05));   // room to spare: 5%, at least 512 MB
    const enough = free >= need;
    return { enough, needBytes: need, freeBytes: free, line: enough ? null : `Not enough free disk space: this download needs about ${sizeText(need)} (its files and some room to spare) and about ${sizeText(free)} is free on the drive that holds the desk's data. Free some space, then try again.` };
  }
  /** Is this model here: every one of its files, at the size it had when it was checked. */
  modelHere(id, c = this.cfg()) {
    if (!c.model || c.model.id !== id) return false;
    return modelFiles(c.model).every(f => { try { return fs.statSync(path.join(this.dir, 'models', f.file)).size === f.size; } catch { return false; } });
  }
  /** The files of a model still to fetch, for the plan, the row and the disk check: a file byte-for-byte the same (same
   *  sha256) as one of the model here already is reused, not fetched (installed() links it under the new name once the
   *  approved download is done), and a file already at its own path with its pinned size (the checked first file of a try
   *  whose second file failed) is not fetched again. The download itself still lists that file, so its sha256 is checked. */
  toFetch(m, c = this.cfg()) { return filesOf(m).filter(f => !this.reusable(f, c) && !sizeIs(path.join(this.dir, 'models', f.file), f.size)); }
  reusable(f, c = this.cfg()) {
    const have = c.model ? this.pin(c.model.id) : null; if (!have || !this.modelHere(have.id, c)) return null;
    const same = filesOf(have).find(x => x.sha256 && x.sha256 === f.sha256 && x.size === f.size);   // no listed hash on either: never taken as the same file
    return same ? path.join(this.dir, 'models', same.file) : null;
  }

  // ---------- getting (the owner's click only)
  /** Start the downloads for the engine and the model. Each one asks the owner (install) before a byte is fetched. */
  async get({ owner = false, modelId = null, agentId = null, setApproval = null } = {}) {
    if (owner !== true) throw Object.assign(new Error('Only the owner starts this download, from the desk window.'), { status: 403, code: 'forbidden' });
    if (this.panic.halted) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { status: 503, code: 'halted' });
    if (!this.cfg().on) throw Object.assign(new Error('The local engine is switched off. Switch it on first.'), { status: 409, code: 'off' });
    const p = await this.plan(modelId);
    if (!p.ok) throw Object.assign(new Error(p.reason || 'Nothing to download for this PC.'), { status: 409 });
    if (p.disk?.enough === false) throw Object.assign(new Error(p.disk.line), { status: 409, code: 'disk' });   // before the owner is asked
    const c = this.save({ choice: p.model.id });
    const build = this.pins.engine.builds.find(b => b.id === p.engine.id); const m = this.pin(p.model.id);
    const ids = { ...c.downloads };
    // one model download at a time: a pick whose shared file is linked from the model here when it is
    // done could not be completed once another model had replaced that one first, and its checked first file stayed behind.
    // The owner's newer ask wins; the earlier one is cancelled (its files go with it) and he is told so.
    let stopped = null; const prev = c.downloads?.model; const pd = prev ? this.downloads.get(prev.id) : null;
    if (prev && prev.model !== m.id && pd && OPEN.has(pd.state)) {
      try { this.downloads.cancel(prev.id); stopped = `The download of ${this.nameOf(prev.model)} was stopped: the desk keeps one local model, and you asked for ${m.name}.`; } catch (e) { this.log('local engine', 'could not stop', e.message); }
      delete ids.model;
    }
    if (!p.engine.here) {
      const d = await this.downloads.start({ title: `Download llama.cpp ${this.pins.engine.release} for ${build.label}`, url: build.url, allowHosts: this.pins.engine.allowHosts, size: build.size, sha256: build.sha256, to: path.join(this.dir, 'incoming', build.file), kind: KIND, ...(setApproval ? { setKey: 'engine:' + build.id } : {}) }, { agentId, ...(setApproval ? { setApproval } : {}) });
      ids.engine = { id: d.id, build: build.id };
    }
    if (!p.model.here) {
      // a model of several files: one download (one approval) for its files; a file the same as one of the model here now
      // is left out and linked under its new name by installed(), after the approved download is done (one copy on disk;
      // a declined or cancelled card changes nothing on disk). A file already here is listed, so its sha256 is checked.
      const fetch = filesOf(m).filter(f => !this.reusable(f, c));
      const to = (f) => path.join(this.dir, 'models', f.file);
      const spec = { ...(m.files ? { files: fetch.map(f => ({ url: f.url, size: f.size, sha256: f.sha256, to: to(f) })) } : { url: m.url, size: m.size, sha256: m.sha256, to: to(m) }),
        // a model added from Hugging Face: the card carries its licence line and "Not tried by AP Desk"; a file listed without a
        // SHA-256 is checked by its size only and the card says so; a model behind its maker's conditions sends the owner's token
        ...(m.from === 'hf' ? { note: `Licence: ${m.licence || 'no licence stated'}.`, ...(m.hashed === false ? { noHash: true } : {}), ...(m.gated ? { auth: 'huggingface' } : {}) } : {}) };
      const kept = fetch.filter(f => sizeIs(to(f), f.size)); const still = sizeText(fetch.filter(f => !kept.includes(f)).reduce((n, f) => n + f.size, 0));
      if (fetch.length) {
        // the card adds the size of all the files listed; with a file checked again, it also gives what is fetched, as the row does
        const d = await this.downloads.start({ title: `Download the local model ${m.name}${m.from === 'hf' ? ' from Hugging Face' : ''}${fetch.length > 1 ? ` (${fetch.length} files${kept.length ? `; ${kept.length} already here, checked again; ${still} to download` : ''})` : ''}`, allowHosts: this.pins.models.allowHosts, kind: KIND, ...spec, ...(setApproval ? { setKey: 'model:' + m.id } : {}) }, { agentId, ...(setApproval ? { setApproval } : {}) });
        ids.model = { id: d.id, model: m.id };
      } else await this.installed('model', { model: m.id }, { state: 'done' });   // every file was here already under another name
    }
    this.save({ downloads: ids, failed: null });
    this.rewatch(); this.changed();
    const own = this.ownNow();   // the owner's own model stays in use; the answer says so
    const ownNote = own ? `Your own model ${own.name} stays in use. When ${m.name} is here, choose "Use the downloaded model" under My own models to switch to it.` : null;
    return { ...this.status(), ...(stopped ? { stopped } : {}), ...(ownNote ? { ownNote } : {}) };
  }
  /** Put a reusable file under the new model's name as a hard link (no second copy); a copy when the drive cannot link.
   *  Called by installed() only, once the owner approved and the other files are done. */
  reuse(f, c = this.cfg()) {
    const src = this.reusable(f, c); if (!src) return false;
    const dst = path.join(this.dir, 'models', f.file); if (src === dst) return true;
    try { fs.rmSync(dst, { force: true }); fs.linkSync(src, dst); return true; }
    catch (e) { this.log('local engine', 'could not link, copying', f.file, e.message); try { fs.copyFileSync(src, dst); return true; } catch (e2) { this.log('local engine', 'could not reuse', f.file, e2.message); return false; } }
  }
  /** One model is kept: every name in the models folder that is not a file of the model now installed goes, except the files
   *  (and half files) of a model download still open. Cause of the orphan engram: only the old
   *  record's own files were deleted, so a link or a checked first file left by a declined, failed or cancelled pick stayed. */
  sweep(keep) {
    const open = new Set(this.downloads.all().filter(x => x.kind === KIND && OPEN.has(x.state)).flatMap(x => (x.files || [x]).map(f => path.basename(f.to))));
    const dir = path.join(this.dir, 'models');
    for (const n of safeList(dir)) if (!keep.has(n) && !open.has(n.replace(/\.part$/, ''))) { this.inside(path.join(dir, n)); fs.rmSync(path.join(dir, n), { force: true }); this.log('local engine', 'removed', n); }
  }
  /** Follow the downloads this engine started (again after a restart), and install each when it is verified. */
  rewatch() {
    const c = this.cfg();
    for (const part of ['engine', 'model']) {
      const w = c.downloads?.[part]; if (!w || this.watching?.has(w.id)) continue;
      (this.watching ||= new Set()).add(w.id);
      this.downloads.whenDone(w.id).then((d) => { this.watching.delete(w.id); if (!this.closed) return this.installed(part, w, d); }).catch(e => { this.log('local engine', e.message); });
    }
  }
  async installed(part, w, d) {
    // only this download's own entry goes: a download cancelled by a newer ask must not drop the newer one's
    const c = this.cfg(); const ids = { ...c.downloads }; if (!ids[part] || ids[part].id === w.id) delete ids[part];
    if (!d || d.state !== 'done') { this.save({ downloads: ids, failed: d?.state === 'failed' ? d.reason : c.failed }); this.changed(); return; }
    try {
      if (part === 'engine') {
        const build = this.pins.engine.builds.find(b => b.id === w.build);
        const archive = path.join(this.dir, 'incoming', build.file);
        const dest = path.join(this.dir, 'engine', build.id);
        const tmp = dest + '.unpack-' + process.pid;
        this.inside(tmp); fs.rmSync(tmp, { recursive: true, force: true });
        unpack(archive, tmp);
        const server = path.join(tmp, build.server);
        if (!fs.existsSync(server)) { fs.rmSync(tmp, { recursive: true, force: true }); throw new Error(`The archive has no ${path.basename(build.server)}.`); }
        if (this.platform !== 'win32') fs.chmodSync(server, 0o755);
        await this.stop('update');
        fs.rmSync(dest, { recursive: true, force: true }); fs.renameSync(tmp, dest);
        fs.rmSync(archive, { force: true });
        for (const old of safeList(path.join(this.dir, 'engine'))) if (old !== build.id) fs.rmSync(path.join(this.dir, 'engine', old), { recursive: true, force: true });
        this.save({ engine: { build: build.id, server: build.server, release: this.pins.engine.release, at: new Date().toISOString() }, downloads: ids });
      } else {
        const m = this.pin(w.model); const files = filesOf(m).map(f => ({ file: f.file, size: f.size }));
        for (const f of filesOf(m)) if (!sizeIs(path.join(this.dir, 'models', f.file), f.size)) this.reuse(f, c);   // the shared file, now that the owner said yes
        const missing = files.find(f => { try { return fs.statSync(path.join(this.dir, 'models', f.file)).size !== f.size; } catch { return true; } });
        if (missing) throw new Error(`${m.name} is not complete: ${missing.file} is missing. Press Get again to fetch it.`);
        const old = c.model && c.model.id !== m.id ? c.model : null;
        const keep = new Set(files.map(f => f.file));
        if (old && !this.cfg().own) await this.stop('change');   // the owner's own model in use keeps running (status says so)
        this.save({ model: { id: m.id, file: m.file, size: m.size, ...(m.files ? { files } : {}), at: new Date().toISOString(), ...(m.from === 'hf' ? { from: 'hf', hashChecked: m.hashed !== false } : {}) }, downloads: ids });
        this.sweep(keep);   // one model kept: the space of the old one, and of any pick left half-way, is freed
      }
      this.log('local engine', part, 'installed');
    } catch (e) { this.save({ downloads: ids, failed: e.message }); this.log('local engine', 'install failed', e.message); }
    this.changed();
    if (this.cfg().keepLoaded && this.usable()) this.ensure().catch(() => {});
  }

  // ---------- Find more models (Hugging Face): search, a repository's files with this PC's fit, adding one for this engine
  /** The models added from Hugging Face that still matter: the one here, the one chosen, one being fetched, or one added in
   *  the last hour (its card may still wait for the owner). The rest are dropped from the list, never from the disk here. */
  keepAdded(c = this.cfg()) {
    const list = Array.isArray(c.added) ? c.added : []; if (!list.length) return list;
    const keep = new Set([c.model?.id, c.choice, c.downloads?.model?.model].filter(Boolean));
    const kept = list.filter(m => keep.has(m.id) || Date.now() - new Date(m.addedAt || 0).getTime() < 3600e3);
    if (kept.length !== list.length) this.save({ added: kept });
    return kept;
  }
  hubOpts() { return { fetch: (u, i) => (this.hubFetch || globalThis.fetch)(u, i), token: this.hubToken?.() || null, halted: () => !!this.panic.halted }; }
  async hubSearch({ q = '', kind = null } = {}) {
    const r = await hub.search({ q, kind, ...this.hubOpts() });
    const ours = new Set(this.pins.models.list.map(m => m.repo.toLowerCase()));
    return { ...r, at: new Date().toISOString(), results: r.results.map(x => ({ ...x, onList: ours.has(x.repo.toLowerCase()) })) };
  }
  /** A repository's GGUF files, each with this PC's fit by the engine's own rule (modelOut: fits, usable, fitWord). */
  async hubFiles(repo) {
    const info = await hub.repoFiles(String(repo || ''), this.hubOpts());
    const hw = await this.hardware(); const build = this.pickBuild(hw); const c = this.cfg();
    const pinned = new Map(this.pins.models.list.map(m => [m.repo.toLowerCase() + '|' + m.file, m]));
    const models = info.models.map(f => {
      const p = this.hubPin(info, f); const o = this.modelOut(p, hw, build, this.modelHere(p.id, c));
      const own = pinned.get(info.repo.toLowerCase() + '|' + f.path.split('/').pop());
      return { path: f.path, name: f.name, parts: f.parts.length, size: f.size, sizeText: sizeText(f.size), hashed: f.hashed, id: p.id, needsGb: p.needsGb, fits: o.fits, usable: o.usable, fitWord: o.fitWord, fitLine: o.fitLine, here: o.here, onList: own ? own.id : null };
    });
    return { ...info, at: new Date().toISOString(), tokenSaved: !!this.hubToken?.(), engine: `llama.cpp ${this.pins.engine.release}`, models };
  }
  /** The pin for one GGUF model of a repository read just now: its parts at that commit, saved under names the desk makes
   *  (hf-<id>.gguf), never under the name Hugging Face gives. needsGb is the desk's estimate: the file plus about 1 GB. */
  hubPin(info, f, c = this.cfg()) {
    // the model in use, when this is the same path of the same repository and every part's listed SHA-256 and size are the
    // ones it was checked against: a newer commit that left the file alone (a README edit) keeps its id, so it stays here
    // and its try record (kept under the id) still belongs to it
    const have = c.model ? this.pin(c.model.id) : null; const hf = filesOf(have);
    if (have?.from === 'hf' && have.repo.toLowerCase() === info.repo.toLowerCase() && have.path === f.path && hf.length === f.parts.length
      && f.parts.every((p, i) => p.sha256 && p.sha256 === hf[i].sha256 && p.size === hf[i].size) && this.modelHere(have.id, c)) return have;
    // otherwise the commit is part of the id: the same path at a newer commit is another file, never taken as here by its size
    const id ='hf-' + crypto.createHash('sha256').update(info.repo.toLowerCase() + '|' + f.path + '|' + info.sha).digest('hex').slice(0, 12);
    const n = f.parts.length; const local = (i) => n > 1 ? `${id}-${String(i + 1).padStart(5, '0')}-of-${String(n).padStart(5, '0')}.gguf` : `${id}.gguf`;
    const url = (p) => `${hub.HF}/${info.repo}/resolve/${info.sha}/${p.split('/').map(encodeURIComponent).join('/')}`;
    const files = f.parts.map((p, i) => ({ file: local(i), size: p.size, sha256: p.sha256, url: url(p.path) }));
    const needsGb = Math.ceil((f.size / 1e9 + 1) * 10) / 10;
    return { id, name: `${info.name} (${f.name})`, from: 'hf', repo: info.repo, commit: info.sha, path: f.path, file: files[0].file, size: f.size, sha256: files[0].sha256, url: files[0].url, ...(n > 1 ? { files } : {}),
      hashed: files.every(x => x.sha256), licence: info.licence, publisher: info.maker, gated: info.gated, tools: info.tools === true, needsGb, ctx: 8192, ctxMax: info.ctxMax || 8192, serverArgs: [], auto: false,
      why: 'added by you from Hugging Face', addedAt: new Date().toISOString() };
  }
  /** The owner's Download on a file found on Hugging Face: read the repository again (nothing from the screen is trusted but
   *  the repository's name and the file's path, both checked), add it to this engine's list, and start the download, which
   *  asks him first like every other. */
  async hubAdd({ owner = false, repo, path: file } = {}) {
    if (owner !== true) throw Object.assign(new Error('Only the owner starts this download, from the desk window.'), { status: 403, code: 'forbidden' });
    if (this.panic.halted) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { status: 503, code: 'halted' });
    if (!hub.okRepo(repo) || !hub.okPath(file)) throw Object.assign(new Error('Only a .gguf model file from a Hugging Face model page can be downloaded here.'), { status: 400 });
    let info; try { info = await hub.repoFiles(repo, this.hubOpts()); } catch (e) { throw Object.assign(new Error(hub.hubLine(e)), { status: e.code === 'offline' ? 409 : 502, code: e.code }); }
    const f = info.models.find(x => x.path === file); if (!f) throw Object.assign(new Error('That file is not in this model\'s list on Hugging Face now.'), { status: 404 });
    if (info.gated && !this.hubToken?.()) throw Object.assign(new Error(`Its maker asks you to accept their conditions on its Hugging Face page first (https://huggingface.co/${info.repo}). Accept them there, then save your Hugging Face token under Providers and keys, and press Download again.`), { status: 409, code: 'gated' });
    const p = this.hubPin(info, f); const c = this.cfg();
    this.save({ added: [...(c.added || []).filter(m => m.id !== p.id), p] });
    return this.get({ owner: true, modelId: p.id });
  }
  /** The day (YYYY-MM-DD) of a moment in the owner's zone from Settings; the computer's zone when none is set. */
  dayOf(ms) {
    const zone = this.downloads?.settings?.get?.('timeZone') || undefined;
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
    catch { return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
  }
  /** "New from the makers you already use": the newest GGUF models of the makers on the desk's own list. Read at most once a
   *  day (the screen asks only while the Models page is open), only online; a list, nothing is fetched or switched on. */
  async hubNew({ online = true } = {}) {
    const saved = this.s.kvGet(NS, 'hubNew', null);
    const today = this.dayOf(Date.now());   // the owner's day (his zone from Settings), not the UTC day
    if (saved?.day === today && saved.results) return { ...saved, fresh: false };
    if (!online) return { ...(saved || {}), results: saved?.results || [], line: 'The desk is offline, so Hugging Face was not asked today.' };
    if (this.panic.halted) return { ...(saved || {}), results: saved?.results || [], line: 'Everything is stopped, so Hugging Face was not asked. Press Resume first.' };
    const authors = [...new Set([...this.pins.models.list.map(m => m.repo.split('/')[0]), ...(MAKER_EXTRA || [])])];
    try {
      const all = await hub.newFrom(authors, { per: 2, ...this.hubOpts() });
      const ours = new Set(this.pins.models.list.map(m => m.repo.toLowerCase()));
      const out = { day: today, at: new Date().toISOString(), makers: authors, results: all.filter(x => !ours.has(x.repo.toLowerCase())).slice(0, 8), line: null };
      this.s.kvSet(NS, 'hubNew', out); return { ...out, fresh: true };
    } catch (e) {
      // any failed read (a wait, a refusal, no answer, an answer it could not read) is remembered for today, so the page
      // does not ask again on every open; offline and Panic never reach here (nothing was asked)
      const out = { day: today, at: new Date().toISOString(), makers: authors, results: saved?.results || [], line: hub.hubLine(e), code: e.code || null };
      this.s.kvSet(NS, 'hubNew', out);
      return out;
    }
  }

  // ---------- the starter set for this PC: one model per kind, from the desk's own dated list, by its own fit rule
  /** cats: the Downloads list joined with this PC (models module, categories()). Nothing here comes from a search. */
  async starter(cats) {
    const p = await this.plan(); const c = this.cfg();
    const out = [];
    // everyday chat: the engine's own pick for this PC (pickModel: the largest that fits, at most noGpuMax without a card)
    const rec = p.recommended ? this.pin(p.recommended) : null;
    if (!rec) out.push({ kind: 'chat', title: 'Everyday chat', none: p.reason || 'No model on the desk\'s list fits this PC.' });
    else {
      const o = p.choices.find(x => x.id === rec.id); const here = o.here && p.engine?.here;
      const bytes = (p.engine && !p.engine.here ? p.engine.size : 0) + (o.here ? 0 : this.toFetch(rec, c).reduce((n, f) => n + f.size, 0));
      out.push({ kind: 'chat', title: 'Everyday chat', key: 'engine:' + rec.id, name: rec.name, what: rec.why, bytes, sizeText: sizeText(bytes), here,
        licence: `${rec.name}: ${rec.licence}, by ${rec.publisher}; llama.cpp ${this.pins.engine.release}: ${this.pins.engine.licence}`, source: `https://huggingface.co/${rec.repo}`, fitWord: o.fitWord, fitLine: o.fitLine,
        includes: p.engine && !p.engine.here ? `the desk's engine (llama.cpp ${this.pins.engine.release}, ${p.engine.sizeText}) and the model` : null });
    }
    out.push(this.starterFromList(cats, 'ocr', 'Reading scans (OCR)'));
    out.push(this.starterFromList(cats, 'voices', 'Reading aloud'));
    const take = out.filter(x => x.key && !x.here);
    const total = take.reduce((n, x) => n + x.bytes, 0);
    return { items: out, totalBytes: total, totalText: sizeText(total), disk: this.disk(total) || { enough: null, freeBytes: null, line: null }, checked: cats?.checked || null, ollama: !!cats?.ollama?.ok };
  }
  /** One kind from the Downloads list: the largest pick that fits this PC and that the desk can fetch itself (with Ollama),
   *  by the same joinFit rule as the list (fits, usable). A kind with none says why and offers nothing. */
  starterFromList(cats, id, title) {
    const cat = (cats?.categories || []).find(x => x.id === id);
    const picks = (cat?.local || []).filter(x => x.use === 'works' && x.kind === 'ollama');
    const here = picks.find(x => x.installed);
    const fit = picks.filter(x => x.fits === true && x.usable !== false).sort((a, b) => b.gb - a.gb);
    const lic = (x) => `${x.tag}: ${x.licence || 'licence not checked'}${x.maker ? ', by ' + x.maker : ''}`;
    const item = (x, extra = {}) => ({ kind: id, title, key: 'ollama:' + x.tag, name: x.tag, what: `${x.maker ? x.maker + ': ' : ''}${x.said}`, bytes: Math.round((Number(x.gb) || 0) * 1024 ** 3), sizeText: x.gb < 1 ? `about ${Math.round(x.gb * 1000)} MB` : `about ${x.gb} GB`, licence: lic(x), source: x.source, note: x.note || null, ...extra });
    if (here) return item(here, { here: true });
    if (!picks.length) return { kind: id, title, none: id === 'voices' ? 'The browser\'s own read-aloud works now without a download.' : 'Nothing on the desk\'s own list for this can be fetched by the desk.' };
    if (!fit.length) return { kind: id, title, none: `This PC is too small for the models on the desk's list for this (the smallest is ${Math.min(...picks.map(x => x.gb))} GB).` };
    if (!cats?.ollama?.ok) return { kind: id, title, none: `The desk's pick for this, ${fit[0].tag}, comes through Ollama, a free program that does not answer on this PC. Install and start Ollama (Local models), then this offers it.` };
    return item(fit[0]);
  }
  /** The owner's yes on one card for the ticked items, then each download starts under that yes. */
  async starterGet({ owner = false, keys = [], cats, approval, pullFromSet } = {}) {
    if (owner !== true) throw Object.assign(new Error('Only the owner starts this download, from the desk window.'), { status: 403, code: 'forbidden' });
    if (this.panic.halted) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { status: 503, code: 'halted' });
    const s = await this.starter(cats); const want = new Set((Array.isArray(keys) ? keys : []).map(String));
    const items = s.items.filter(x => x.key && !x.here && want.has(x.key));
    if (!items.length) throw Object.assign(new Error('Nothing is ticked that is not already here.'), { status: 400 });
    if (items.some(x => x.key.startsWith('engine:')) && !this.cfg().on) throw Object.assign(new Error('The local engine is switched off. Switch it on first.'), { status: 409, code: 'off' });
    return this.askForSet(items, { approval, pullFromSet, what: 'a starter set', said: 'The starter set', keep: 'lastStarter' });
  }
  /** One card for the ticked items (the starter set, or Your kit), then each download starts under that yes. */
  async askForSet(items, { approval, pullFromSet, what, said, keep }) {
    const total = items.reduce((n, x) => n + x.bytes, 0); const disk = this.disk(total);
    if (disk?.enough === false) throw Object.assign(new Error(disk.line), { status: 409, code: 'disk' });
    const p = await this.plan(); const build = p.engine;
    const keyList = items.flatMap(x => x.key.startsWith('engine:') ? [...(build && !build.here ? ['engine:' + build.id] : []), 'model:' + x.key.slice(7)] : [x.key]);
    const ask = async () => {
    let over = null; if (this.downloads.spaceNote) try { over = await this.downloads.spaceNote(total); } catch {}
    const free = disk?.freeBytes != null ? ` About ${sizeText(disk.freeBytes)} is free on the drive that holds the desk's data.` : '';
    const detail = items.map(x => `${x.title}: ${x.name}, ${x.sizeText}. Licence: ${x.licence}.`).join(' ') + free + ' Each file is checked against its published fingerprint before use where the desk fetches it itself.' + (over ? ' ' + over : '');
    const r = await approval.request({ action: 'install', title: `Download ${what} for this PC: ${items.length} item${items.length > 1 ? 's' : ''} (${sizeText(total)})`, detail, from: [...new Set(items.map(x => x.key.startsWith('engine:') ? 'github.com and huggingface.co' : 'Ollama on this PC'))].join(', '),
      payload: { set: true, keys: keyList, items: items.map(x => `${x.title}: ${x.name} (${x.sizeText})`) } });
    if (!r.ok) return { ok: false, line: r.reason === 'denied' ? 'You said no, so nothing was downloaded.' : 'Not allowed, so nothing was downloaded.' };
    const started = [];
    for (const x of items) {
      try {
        if (x.key.startsWith('engine:')) { await this.get({ owner: true, modelId: x.key.slice(7), setApproval: r.id }); started.push(x.name); }
        else if (typeof pullFromSet === 'function') { await pullFromSet(x.key.slice(7), r.id); started.push(x.name); }
      } catch (e) { this.log('local engine', 'starter item not started', x.key, e.message); }
    }
    return { ok: true, started, line: started.length ? `Started: ${started.join(', ')}. You can keep working meanwhile.` : 'Nothing could be started.' };
    };
    // the card waits for the owner; the screen is answered at once and told the outcome by an event
    const done = ask().then((r) => { this[keep] = { ...r, at: new Date().toISOString() }; this.changed(); return r; }, (e) => { this.log('local engine', 'starter', e.message); this[keep] = { ok: false, line: e.message, at: new Date().toISOString() }; this.changed(); return this[keep]; });
    return { asked: true, done, line: `${said} (${items.length} item${items.length > 1 ? 's' : ''}, ${sizeText(total)}) is waiting for your approval. You can keep working meanwhile.` };
  }

  // ---------- Your kit (kit.js kitFor): the needs of the owner's work with a Minimum and a Recommended pick for this PC.
  /** facts: { role, country, cats (the models module's categories(): ollama and the scan reader), calls, keys, routerOn, online }. Read only. */
  async kit(facts = {}) {
    const p = await this.plan(); const hw = await this.hardware();
    const free = this.disk(1)?.freeBytes ?? null;
    const k = kitFor(hw, facts.role || null, { country: facts.country, plan: p, ollama: facts.cats?.ollama, ocrDoor: !!facts.cats?.ocr?.door, calls: facts.calls, keys: facts.keys,
      doctor: facts.doctor || null, freeBytes: free, routerOn: facts.routerOn !== false, online: facts.online !== false, engineOn: this.cfg().on, filesOn: typeof facts.filesOn === 'boolean' ? facts.filesOn : null });
    const st = this.status();
    return { ...k, engineDownloading: st.phase === 'downloading', last: this.lastKit || null };
  }
  /** The ticked picks of the kit under ONE approval, the same card and path as the starter set (askForSet). */
  async kitGet({ owner = false, keys = [], facts = {}, approval, pullFromSet } = {}) {
    if (owner !== true) throw Object.assign(new Error('Only the owner starts this download, from the desk window.'), { status: 403, code: 'forbidden' });
    if (this.panic.halted) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { status: 503, code: 'halted' });
    const k = await this.kit(facts); const can = tickables(k); const want = [...new Set((Array.isArray(keys) ? keys : []).map(String))];
    const picks = want.map(x => can.get(x)).filter(Boolean);
    if (!picks.length) throw Object.assign(new Error('Nothing is ticked that the desk can download.'), { status: 400 });
    if (picks.filter(x => x.key.startsWith('engine:')).length > 1) throw Object.assign(new Error('The built-in engine keeps one model: tick one of them.'), { status: 400 });
    if (picks.some(x => x.key.startsWith('engine:')) && !this.cfg().on) throw Object.assign(new Error('The local engine is switched off. Switch it on first.'), { status: 409, code: 'off' });
    const items = picks.map(x => ({ title: x.title, key: x.key, name: x.name, bytes: x.bytes + (x.key.startsWith('engine:') ? k.engineBytes : 0), sizeText: x.key.startsWith('engine:') && k.engineBytes ? sizeText(x.bytes + k.engineBytes) + ' with the desk\'s engine' : x.size, licence: x.licence }));
    return this.askForSet(items, { approval, pullFromSet, what: 'your kit', said: 'Your kit', keep: 'lastKit' });
  }

  // ---------- My own models: the owner's .gguf files in <data>/my-models, run where they lie (my-models.js reads the folder)
  /** The folder; it lies beside <data>/llama, so neither the sweep of llama/models nor Remove (which deletes llama) reaches it. */
  myDir() { return path.join(this.root, MY_FOLDER); }
  /** The pin of the owner's own model in use, or null. Its name is the file's; nothing about it was checked but its first bytes. */
  ownNow(c = null) { if (!c) { try { c = this.cfg(); } catch { return null; } } return c.own ? this.ownPin(c.own) : null; }
  /** Is the owner's own file in use but no longer in the folder (deleted or moved outside the desk)? The choice stays his. */
  ownGone(c = this.cfg()) { return !!c.own && !(c.own.parts || [c.own.name]).every(f => fs.existsSync(path.join(this.myDir(), f))); }
  goneLine(c = this.cfg()) { return `${c.own.name} is not in your models folder any more, so the local engine cannot start with it. Put it back in the folder, or choose another model.`; }
  ownPin(r) {
    const parts = r.parts || [r.file || r.name]; const name = r.name || r.file; const size = Number(r.size) || 0;
    return { id: 'own-' + crypto.createHash('sha256').update(name).digest('hex').slice(0, 12), name, from: 'own', file: parts[0], size,
      parts,
      needsGb: Math.ceil((size / 1e9 + 1) * 10) / 10, ctx: 8192, ctxMax: 8192, serverArgs: [], tools: true, auto: false, licence: null, publisher: null, why: 'added by you from a file' };
  }
  /** The Models page's list: the folder (made on the first ask), each .gguf in it with this PC's fit by the engine's own rule. */
  async myModels() {
    const dir = this.myDir(); const rows = listFolder(dir);
    const hw = await this.hardware(); const build = this.pickBuild(hw); const c = this.cfg();
    const engineHere = !!(c.engine && fs.existsSync(this.serverPath(c.engine)));
    return {
      folder: dir, line: 'Put a .gguf model file in this folder and it shows here. The desk runs it where it lies: nothing is copied, moved or deleted.',
      engineHere, engineSizeText: build ? sizeText(build.size) : null, engineName: `llama.cpp ${this.pins.engine.release}`, on: c.on,
      inUse: c.own?.name || null, inUseGone: this.ownGone(c), downloaded: c.model ? { name: this.nameOf(c.model.id), here: this.modelHere(c.model.id, c) } : null,
      rows: rows.map(r => {
        const p = this.ownPin(r); const o = r.usable ? this.modelOut(p, hw, build, true) : null;
        return { name: r.name, parts: r.parts.length, size: r.size, sizeText: sizeText(r.size), changedAt: r.mtimeMs ? new Date(r.mtimeMs).toISOString() : null,
          usable: r.usable, kind: r.kind, problem: r.problem, inUse: c.own?.name === r.name,
          needsGb: p.needsGb, fits: o ? o.fits : null, fitWord: o ? o.fitWord : null, fitLine: o ? (o.fitLine || o.notFit) : null,
          labels: ['Added by you from a file'], hashNote: 'not checked against a hash' };
      }),
    };
  }
  /** The owner's "Use this model": the engine runs this file where it lies from now on. The model downloaded before stays. */
  async useOwn(name, owner = false) {
    if (owner !== true) throw Object.assign(new Error('Only the Admin of this PC can do that.'), { status: 403 });
    if (this.panic.halted) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { status: 503, code: 'halted' });
    const why = refusal(this.myDir(), name); if (why) throw Object.assign(new Error(why), { status: 400 });
    const c = this.cfg();
    if (!c.on) throw Object.assign(new Error('The local engine is switched off. Switch it on first.'), { status: 409, code: 'off' });
    if (!c.engine || !fs.existsSync(this.serverPath(c.engine))) throw Object.assign(new Error(`The engine program (llama.cpp) is not on this PC yet. Get the engine program first: the download asks you first. Then press Use this model again.`), { status: 409, code: 'no_engine' });
    const r = findRow(this.myDir(), name);
    await this.stop('change');
    this.save({ own: { name: r.name, parts: r.parts, size: r.size, at: new Date().toISOString() } });
    this.changed();
    this.ensure().catch(e => this.log('local engine', 'own model did not start', e.message));   // its errors show on the card
    const kept = c.model ? ` ${this.nameOf(c.model.id)} stays on this PC; you can go back to it here.` : '';
    return { ...this.status(), line: `The desk starts its own engine with ${r.name} from your models folder.${kept}` };
  }
  /** Back to the downloaded model: the owner's file stays where it is. */
  async useDownloaded(owner = false) {
    if (owner !== true) throw Object.assign(new Error('Only the Admin of this PC can do that.'), { status: 403 });
    const c = this.cfg(); const was = c.own?.name;
    await this.stop('change');
    this.save({ own: null }); this.changed();
    const back = c.model ? this.nameOf(c.model.id) : null;
    return { ...this.status(), line: back ? `The desk uses ${back} again.${was ? ` ${was} stays in your models folder.` : ''}` : `No downloaded model is on this PC. ${was ? `${was} stays in your models folder.` : ''}`.trim() };
  }
  /** Only the engine program, for a PC that runs the owner's own file: one download, which asks the owner first. */
  async getEngine(owner = false) {
    if (owner !== true) throw Object.assign(new Error('Only the Admin of this PC can do that.'), { status: 403 });
    if (this.panic.halted) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { status: 503, code: 'halted' });
    const c = this.cfg(); if (!c.on) throw Object.assign(new Error('The local engine is switched off. Switch it on first.'), { status: 409, code: 'off' });
    const build = this.pickBuild(await this.hardware());
    if (!build) throw Object.assign(new Error(`There is no ready-made llama.cpp build for this PC (${this.platform} ${this.arch}).`), { status: 409 });
    if (c.engine?.build === build.id && fs.existsSync(this.serverPath(c.engine))) return { ...this.status(), line: 'The engine program is already on this PC.' };
    if (c.downloads?.engine) return { ...this.status(), line: 'The engine program is already being downloaded.' };
    const disk = this.disk(build.size); if (disk?.enough === false) throw Object.assign(new Error(disk.line), { status: 409, code: 'disk' });
    const d = await this.downloads.start({ title: `Download llama.cpp ${this.pins.engine.release} for ${build.label}`, url: build.url, allowHosts: this.pins.engine.allowHosts, size: build.size, sha256: build.sha256, to: path.join(this.dir, 'incoming', build.file), kind: KIND }, {});
    this.save({ downloads: { ...c.downloads, engine: { id: d.id, build: build.id } }, failed: null });
    this.rewatch(); this.changed();
    return { ...this.status(), line: 'The engine program download asks you first. You can keep working meanwhile.' };
  }

  // ---------- the owner's other buttons
  async setOn(on, owner) {
    if (owner !== true) throw Object.assign(new Error('Only the owner switches the local engine.'), { status: 403 });
    this.save({ on: !!on });
    if (!on) { this.downloads.block(KIND, 'The local engine is switched off on the Models page.'); await this.stop('off'); }
    else this.downloads.block(KIND, null);
    this.changed(); return this.status();
  }
  async setKeepLoaded(on, owner) {
    if (owner !== true) throw Object.assign(new Error('Only the owner changes this.'), { status: 403 });
    this.save({ keepLoaded: !!on }); this.changed(); return this.status();
  }
  async choose(modelId, owner) {
    if (owner !== true) throw Object.assign(new Error('Only the owner picks the model.'), { status: 403 });
    const m = this.pin(modelId); if (!m) throw Object.assign(new Error('That model is not on the list.'), { status: 400 });
    this.save({ choice: m.id }); this.changed(); return this.status();
  }
  /** Stop the program, cancel its downloads and delete the folder it lives in: <data>/llama, nothing else. */
  async remove(owner) {
    if (owner !== true) throw Object.assign(new Error('Only the owner removes the local model.'), { status: 403 });
    await this.stop('remove');
    const c = this.cfg();
    for (const w of Object.values(c.downloads || {})) { try { this.downloads.cancel(w.id); } catch {} }
    for (const d of this.downloads.all().filter(x => x.kind === KIND && ['waiting', 'queued', 'running', 'paused'].includes(x.state))) { try { this.downloads.cancel(d.id); } catch {} }
    const before = dirSize(this.dir);
    this.inside(this.dir); fs.rmSync(this.dir, { recursive: true, force: true });
    this.save({ engine: null, model: null, own: null, downloads: {}, failed: null });   // the files in my-models stay: only the choice goes
    this.changed();
    return { ...this.status(), freed: before, freedText: sizeText(before) };
  }
  inside(p) { const r = path.resolve(p); if (r !== this.dir && !r.startsWith(this.dir + path.sep)) throw new Error('Refused: outside the local engine folder.'); if (!r.startsWith(this.root + path.sep)) throw new Error('Refused: outside the data folder.'); return r; }

  // ---------- what the screen and the door see
  serverPath(e = this.cfg().engine) { return e ? path.join(this.dir, 'engine', e.build, e.server) : null; }
  modelPath(m = this.cfg().model) { return m ? path.join(this.dir, 'models', m.file) : null; }
  installedNow() {
    const c = this.cfg(); if (!c.engine || !fs.existsSync(this.serverPath(c.engine))) return false;
    if (c.own) return !this.ownGone(c);   // the owner's own file, where it lies
    return !!(c.model && modelFiles(c.model).every(f => fs.existsSync(path.join(this.dir, 'models', f.file))));
  }
  usable() { return this.cfg().on && !this.closed && this.installedNow(); }
  toolsOk() { return !!this.pin(this.modelId())?.tools; }   // the owner's own file: let him try it with tools (not checked)
  /** Pictures need a picture projector (mmproj) loaded with the model. The engine loads none yet, so it never says it can see. */
  visionOk() { return false; }
  modelId() { const c = this.cfg(); return c.own ? this.ownPin(c.own).id : c.model?.id || null; }
  status() {
    const c = this.cfg(); const mine = this.downloads.all().filter(d => d.kind === KIND && ['waiting', 'queued', 'running', 'paused'].includes(d.state)).map(d => this.downloads.out(d));
    const here = this.installedNow();
    const phase = !c.on ? 'off' : mine.length ? 'downloading' : here && this.phase === 'running' ? 'running' : here && this.phase === 'starting' ? 'starting' : here && this.stoppedBy ? 'stopped' : here ? 'ready' : c.failed ? 'failed' : 'none';
    const own = this.ownNow(c); const m = own || this.pin(c.model?.id) || this.pin(c.choice);
    // the owner's own model in use while a downloaded one is here (or a download runs): said on the card, never done silently
    const dl = c.model ? this.nameOf(c.model.id) : c.downloads?.model ? this.nameOf(c.downloads.model.model) : null;
    const gone = this.ownGone(c);   // deleted or moved outside the desk: said, never "in use"
    const ownNote = own ? (gone ? `Your own model ${own.name} is not in your models folder any more. Put it back, or ${dl ? `choose "Use the downloaded model" to use ${dl} again` : 'choose "Stop using my own model"'}.`
      : `Your own model ${own.name} is in use.${dl ? ` ${dl} stays on this PC; choose "Use the downloaded model" to switch back.` : ''}`) : null;
    return {
      name: NAME, phase, on: c.on, keepLoaded: c.keepLoaded, idleMinutes: c.idleMinutes,
      reason: gone && phase !== 'off' && phase !== 'downloading' ? this.goneLine(c) : phase === 'stopped' ? (this.stoppedBy === 'panic' ? 'Stopped by Panic. It starts again the next time a local model is needed.' : this.stoppedBy === 'idle' ? `Stopped after ${c.idleMinutes} minutes without use, to free memory. It starts again when needed.` : 'Stopped. It starts again the next time a local model is needed.') : phase === 'failed' ? c.failed : this.lastError,
      own: own ? { name: own.name, at: c.own.at || null } : null, ownNote, downloaded: c.model ? { id: c.model.id, name: this.nameOf(c.model.id) } : null,
      model: own ? { id: own.id, name: own.name, size: own.size, sizeText: sizeText(own.size), licence: null, publisher: null, tools: null, here: !gone, from: 'own', addedAt: c.own.at || null, hashChecked: false }
        : m ? { id: m.id, name: m.name, size: m.size, sizeText: sizeText(m.size), licence: m.licence, publisher: m.publisher, tools: !!m.tools, here: !!(c.model && c.model.id === m.id),
        ...(m.from === 'hf' ? { from: 'hf', repo: m.repo, addedAt: (c.model?.id === m.id && c.model.at) || m.addedAt || null, hashChecked: m.hashed !== false } : {}) } : null,
      engine: c.engine ? { release: c.engine.release, build: c.engine.build, label: this.pins.engine.builds.find(b => b.id === c.engine.build)?.label || c.engine.build, licence: this.pins.engine.licence } : null,
      choice: c.choice, downloads: mine, folder: this.dir, used: here ? dirSize(this.dir) : 0,
    };
  }

  // ---------- running
  /** The door's target: starts the program if needed and waits until it is ready. null when it cannot answer. */
  async target({ signal, waitMs = HEALTH_MS } = {}) {
    if (!this.usable() || this.panic.halted) return null;
    await this.ensure({ signal, waitMs });
    this.touch();
    return { baseUrl: `http://127.0.0.1:${this.port}/v1`, key: this.key, model: this.modelId(), tools: this.toolsOk(), name: this.nameOf(this.modelId()) };
  }
  touch() { this.lastUse = Date.now(); }
  async ensure({ signal, waitMs = HEALTH_MS } = {}) {
    if (this.proc && this.phase === 'running') return;
    if (!this.starting) this.starting = this.start(waitMs).finally(() => { this.starting = null; });
    if (!signal) return this.starting;
    return Promise.race([this.starting, new Promise((_, no) => { if (signal.aborted) no(Object.assign(new Error('Stopped'), { code: 'aborted' })); signal.addEventListener('abort', () => no(Object.assign(new Error('Stopped'), { code: 'aborted' })), { once: true }); })]);
  }
  async start(waitMs = HEALTH_MS) {
    if (this.panic.halted) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { code: 'halted' });
    const c0 = this.cfg(); if (c0.on && !this.closed && c0.engine && fs.existsSync(this.serverPath(c0.engine)) && this.ownGone(c0)) throw new Error(this.goneLine(c0));   // says which file is gone
    if (!this.usable()) throw new Error('The local model is not installed or is switched off.');
    const c = this.cfg(); const id = this.modelId(); const m = this.pin(id);
    const hw = await this.hardware(); const ctx = this.ctxFor(m || {}, hw, this.pickBuild(hw));
    const server = this.serverPath(c.engine); let model;
    if (c.own) {
      // the owner's own file, read again now: still a model file, still directly in the folder, never followed out of it
      const r = findRow(this.myDir(), c.own.name);
      if (!r?.usable) throw new Error(r ? `${c.own.name} cannot be used now: ${r.problem}` : `${c.own.name} is not in your models folder any more.`);
      model = path.join(this.myDir(), r.parts[0]);
    } else {
      model = this.modelPath(c.model);
      for (const f of modelFiles(c.model)) if (fs.statSync(path.join(this.dir, 'models', f.file)).size !== f.size) throw new Error('The model file is not the size it was when it was checked. Remove it and get it again.');
    }
    this.stoppedBy = null; this.lastError = null; this.phase = 'starting'; this.changed();
    const port = await freePort(); const key = crypto.randomBytes(24).toString('hex');
    const run = path.join(this.dir, 'run'); fs.mkdirSync(run, { recursive: true });
    const keyFile = path.join(run, 'key-' + process.pid + '.txt');
    fs.writeFileSync(keyFile, key + '\n', { mode: 0o600 });
    const args = ['--model', model, '--host', '127.0.0.1', '--port', String(port), '--ctx-size', String(ctx), '--api-key-file', keyFile,
      '--alias', id, '--parallel', '1', '--jinja', '--no-webui', '--offline', ...(m?.serverArgs || [])];
    const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(LLAMA|HF|GGML|HUGGING)_/i.test(k)) delete env[k];   // no outside setting may switch on its tools, tunnels or downloads
    const child = spawn(server, args, { cwd: path.dirname(server), env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    this.proc = child; this.port = port; this.key = key; this.logTail = [];
    const tail = (b) => { for (const l of String(b).split(/\r?\n/)) if (l.trim()) { this.logTail.push(l.slice(0, 300)); if (this.logTail.length > 30) this.logTail.shift(); } };
    child.stdout.on('data', tail); child.stderr.on('data', tail);
    let exited = null; child.once('exit', (code, sig) => { exited = { code, sig }; this.onExit(child, code, sig); });
    child.once('error', (e) => { exited = { code: -1, error: e.message }; this.onExit(child, -1, null, e); });
    this.unallow?.(); this.unallow = allowLocalEngine(`http://127.0.0.1:${port}`);
    const t0 = Date.now();
    try {
      while (true) {
        if (exited) throw new Error(`The local engine could not start: ${exited.error || this.why()}`);
        if (this.panic.halted || this.stopping) throw Object.assign(new Error('Stopped'), { code: 'aborted' });
        if (Date.now() - t0 > waitMs) throw new Error(`The local model did not get ready within ${Math.round(waitMs / 1000)} seconds.`);
        try { const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) }); if (r.ok) { await r.body?.cancel(); break; } await r.body?.cancel(); } catch {}
        await sleep(300);
      }
    } catch (e) { this.lastError = e.message; await this.stop('failed'); this.lastError = e.message; this.changed(); throw e; }
    finally { fs.rmSync(keyFile, { force: true }); }   // the program has read it; the key lives only in memory now
    this.phase = 'running'; this.touch(); this.changed();
    this.log('local engine', 'running', id, 'on 127.0.0.1:' + port);
  }
  why() { const l = this.logTail.filter(x => /error|fail|cannot|unable|invalid/i.test(x)).slice(-1)[0] || this.logTail.slice(-1)[0] || 'it stopped at once'; return l.replace(/^.*?(error|failed?)[:\s]*/i, '').slice(0, 200); }
  onExit(child, code, sig, err) {
    if (this.proc !== child) return;
    const wasRunning = this.phase === 'running';
    this.proc = null; this.phase = 'stopped'; this.unallow?.(); this.unallow = null;
    if (this.stopping || this.panic.halted || this.closed) return;
    this.lastError = err ? `The local engine could not run: ${err.message}` : `The local engine stopped unexpectedly (${sig || 'code ' + code}).`;
    this.changed();
    if (!wasRunning || !this.cfg().on) return;
    // restarted when it exits by itself, at most three times in ten minutes
    this.restarts = this.restarts.filter(t => Date.now() - t < 600000);
    if (this.restarts.length >= 3) { this.lastError += ' It stopped three times, so it is not started again until it is needed.'; return; }
    this.restarts.push(Date.now());
    setTimeout(() => { if (!this.proc && !this.panic.halted && !this.closed && this.usable()) this.ensure().catch(e => this.log('local engine', 'restart failed', e.message)); }, 1500).unref?.();
  }
  async stop(why = 'owner') {
    const child = this.proc;
    if (why === 'panic' || why === 'idle' || why === 'owner') this.stoppedBy = why;
    if (!child) { this.phase = 'stopped'; return; }
    this.stopping = true;
    try {
      const gone = new Promise((res) => { if (child.exitCode != null || child.signalCode) res(); else child.once('exit', res); });
      try { child.kill('SIGTERM'); } catch {}
      await Promise.race([gone, sleep(4000)]);
      if (child.exitCode == null && !child.signalCode) { try { child.kill('SIGKILL'); } catch {} await Promise.race([gone, sleep(2000)]); }
    } finally {
      if (this.proc === child) this.proc = null;
      this.phase = 'stopped'; this.unallow?.(); this.unallow = null; this.stopping = false;
      this.changed();
    }
  }
  onPanic() { this.stoppedBy = 'panic'; return this.stop('panic'); }
  idleCheck() {
    const c = this.cfg();
    if (this.proc && this.phase === 'running' && !c.keepLoaded && Date.now() - this.lastUse > (Number(c.idleMinutes) || 15) * 60000) this.stop('idle').catch(() => {});
  }
  /** The door's view, for Active now. */
  brief() {
    const c = this.cfg(); if (!this.installedNow()) return null;
    const id = this.modelId();
    return { provider: 'llama', kind: 'local', label: NAME, ok: c.on, models: [id], model: id, name: this.nameOf(id), running: this.phase === 'running', tools: this.toolsOk(), error: c.on ? null : 'switched off' };
  }
  async close() { this.closed = true; if (ENGINES.get(this.root) === this) ENGINES.delete(this.root); clearInterval(this.idle); this.offPanic?.(); await this.stop('shutdown'); }
}

export const LOCAL_NAME = NAME;
/** Makers read for "New from the makers you already use" besides the publishers of the pinned files: none yet. */
const MAKER_EXTRA = [];
/** Fits / Tight / Too big for this PC, from the engine's own rule (fits: needsGb within the budget; usable: the expected
 *  wait per answer; and, on the processor, the memory free right now, the same note the plan gives). No second rule. */
export function fitWord({ fits, usable, needsGb }, hw, build) {
  if (!build) return { word: 'Fit not known', line: 'There is no ready-made engine build for this PC.' };
  if (!fits) return { word: 'Too big for this PC', line: `Needs about ${needsGb} GB, more than this PC has for a model.` };
  if (usable === false) return { word: 'Tight on this PC', line: 'Fits in memory, but answers too slowly on this PC\'s processor.' };
  const free = Number(hw?.ramFreeGb);
  if (build.gpu !== 'vulkan' && Number.isFinite(free) && needsGb > free) return { word: 'Tight on this PC', line: `Needs about ${needsGb} GB and about ${round1(free)} GB is free right now: close some programs before you use it.` };
  return { word: 'Fits this PC', line: null };
}
const CTX_CEILING = 65536;   // the desk's own ceiling: room for a long task without filling the memory
const TOO_BIG = 'This model needs more memory than this PC has. It may be very slow or not start.';
const GiB = 1024 ** 3;
/** The scan's memory figures when they are usable; else the system's own count (os.totalmem, os.freemem), and the plan says so.
 *  On Windows the scan reads the same count, but a scan that fails or answers 0 there would otherwise leave nothing that fits. */
function withMemory(v) {
  v = v || {}; const ram = Number(v.ramGb), free = Number(v.ramFreeGb);
  const okRam = Number.isFinite(ram) && ram >= 0.25 && ram < 65536; const okFree = Number.isFinite(free) && free >= 0 && (!okRam || free <= ram);
  if (okRam && okFree) return { ...v, memoryFrom: v.memoryFrom || 'scan', memoryLine: v.memoryLine || null };
  return { ...v, ramGb: okRam ? ram : round1(os.totalmem() / GiB), ramFreeGb: okRam && okFree ? free : round1(os.freemem() / GiB), memoryFrom: 'system',
    memoryLine: 'Memory was read from the system\'s own count, because the hardware scan gave no usable figure.' };
}
function freePort() { return new Promise((res, rej) => { const s = net.createServer(); s.unref(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
/** A pin's files: its files list (a model in several parts; the first is the one the engine opens), or its one file. */
export const filesOf = (m) => m?.files || (m ? [{ file: m.file, size: m.size, sha256: m.sha256, url: m.url }] : []);
/** The files of the model saved as installed (a record from before files were listed has its one file). */
const modelFiles = (rec) => rec?.files || (rec ? [{ file: rec.file, size: rec.size }] : []);
const round1 = (x) => Math.round(x * 10) / 10;
const OPEN = new Set(['waiting', 'queued', 'running', 'paused']);
function sizeIs(p, n) { try { return fs.statSync(p).size === n; } catch { return false; } }
function safeList(d) { try { return fs.readdirSync(d); } catch { return []; } }
function dirSize(d) { let n = 0; const walk = (p) => { let st; try { st = fs.lstatSync(p); } catch { return; } if (st.isDirectory()) for (const e of safeList(p)) walk(path.join(p, e)); else n += st.size; }; walk(d); return n; }
