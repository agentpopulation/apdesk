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
import PINS from './local-engine.json' with { type: 'json' };

const NS = 'core.localEngine';
const KIND = 'local-engine';
const NAME = 'Local model on this PC';
const DEFAULTS = Object.freeze({ on: true, keepLoaded: false, idleMinutes: 15, choice: null, engine: null, model: null, downloads: {} });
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
   *  and the whole memory less 8 GB (hardware.js cpuRoomGb; the lead's ruling of 6 Dec 2026: a PC with a lot of memory keeps a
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
  pin(id) { return this.pins.models.list.find(m => m.id === id) || null; }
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
      choices: this.pins.models.list.map(m => this.modelOut(m, hw, build, this.modelHere(m.id, c))),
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
    return { id: m.id, name: m.name, size: m.size, sizeText: sizeText(m.size), files: filesOf(m).length, licence: m.licence, publisher: m.publisher, tools: !!m.tools, auto: m.auto !== false, needsGb: m.needsGb, fits, notFit, usable: fits && w ? w.usable : null, wait: w?.line || null, waitSeconds: w?.seconds ?? null, why: m.why, here };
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
    const same = filesOf(have).find(x => x.sha256 === f.sha256 && x.size === f.size);
    return same ? path.join(this.dir, 'models', same.file) : null;
  }

  // ---------- getting (the owner's click only)
  /** Start the downloads for the engine and the model. Each one asks the owner (install) before a byte is fetched. */
  async get({ owner = false, modelId = null, agentId = null } = {}) {
    if (owner !== true) throw Object.assign(new Error('Only the owner starts this download, from the desk window.'), { status: 403, code: 'forbidden' });
    if (this.panic.halted) throw Object.assign(new Error('Everything is stopped. Press Resume first.'), { status: 503, code: 'halted' });
    if (!this.cfg().on) throw Object.assign(new Error('The local engine is switched off. Switch it on first.'), { status: 409, code: 'off' });
    const p = await this.plan(modelId);
    if (!p.ok) throw Object.assign(new Error(p.reason || 'Nothing to download for this PC.'), { status: 409 });
    if (p.disk?.enough === false) throw Object.assign(new Error(p.disk.line), { status: 409, code: 'disk' });   // before the owner is asked
    const c = this.save({ choice: p.model.id });
    const build = this.pins.engine.builds.find(b => b.id === p.engine.id); const m = this.pin(p.model.id);
    const ids = { ...c.downloads };
    // one model download at a time (review of 6 Dec 2026): a pick whose shared file is linked from the model here when it is
    // done could not be completed once another model had replaced that one first, and its checked first file stayed behind.
    // The owner's newer ask wins; the earlier one is cancelled (its files go with it) and he is told so.
    let stopped = null; const prev = c.downloads?.model; const pd = prev ? this.downloads.get(prev.id) : null;
    if (prev && prev.model !== m.id && pd && OPEN.has(pd.state)) {
      try { this.downloads.cancel(prev.id); stopped = `The download of ${this.nameOf(prev.model)} was stopped: the desk keeps one local model, and you asked for ${m.name}.`; } catch (e) { this.log('local engine', 'could not stop', e.message); }
      delete ids.model;
    }
    if (!p.engine.here) {
      const d = await this.downloads.start({ title: `Download llama.cpp ${this.pins.engine.release} for ${build.label}`, url: build.url, allowHosts: this.pins.engine.allowHosts, size: build.size, sha256: build.sha256, to: path.join(this.dir, 'incoming', build.file), kind: KIND }, { agentId });
      ids.engine = { id: d.id, build: build.id };
    }
    if (!p.model.here) {
      // a model of several files: one download (one approval) for its files; a file the same as one of the model here now
      // is left out and linked under its new name by installed(), after the approved download is done (one copy on disk;
      // a declined or cancelled card changes nothing on disk). A file already here is listed, so its sha256 is checked.
      const fetch = filesOf(m).filter(f => !this.reusable(f, c));
      const to = (f) => path.join(this.dir, 'models', f.file);
      const spec = m.files ? { files: fetch.map(f => ({ url: f.url, size: f.size, sha256: f.sha256, to: to(f) })) } : { url: m.url, size: m.size, sha256: m.sha256, to: to(m) };
      const kept = fetch.filter(f => sizeIs(to(f), f.size)); const still = sizeText(fetch.filter(f => !kept.includes(f)).reduce((n, f) => n + f.size, 0));
      if (fetch.length) {
        // the card adds the size of all the files listed; with a file checked again, it also gives what is fetched, as the row does
        const d = await this.downloads.start({ title: `Download the local model ${m.name}${fetch.length > 1 ? ` (${fetch.length} files${kept.length ? `; ${kept.length} already here, checked again; ${still} to download` : ''})` : ''}`, allowHosts: this.pins.models.allowHosts, kind: KIND, ...spec }, { agentId });
        ids.model = { id: d.id, model: m.id };
      } else await this.installed('model', { model: m.id }, { state: 'done' });   // every file was here already under another name
    }
    this.save({ downloads: ids, failed: null });
    this.rewatch(); this.changed();
    return stopped ? { ...this.status(), stopped } : this.status();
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
   *  (and half files) of a model download still open. Cause of the orphan engram (review of 6 Dec 2026): only the old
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
        if (old) await this.stop('change');
        this.save({ model: { id: m.id, file: m.file, size: m.size, ...(m.files ? { files } : {}), at: new Date().toISOString() }, downloads: ids });
        this.sweep(keep);   // one model kept: the space of the old one, and of any pick left half-way, is freed
      }
      this.log('local engine', part, 'installed');
    } catch (e) { this.save({ downloads: ids, failed: e.message }); this.log('local engine', 'install failed', e.message); }
    this.changed();
    if (this.cfg().keepLoaded && this.usable()) this.ensure().catch(() => {});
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
    this.save({ engine: null, model: null, downloads: {}, failed: null });
    this.changed();
    return { ...this.status(), freed: before, freedText: sizeText(before) };
  }
  inside(p) { const r = path.resolve(p); if (r !== this.dir && !r.startsWith(this.dir + path.sep)) throw new Error('Refused: outside the local engine folder.'); if (!r.startsWith(this.root + path.sep)) throw new Error('Refused: outside the data folder.'); return r; }

  // ---------- what the screen and the door see
  serverPath(e = this.cfg().engine) { return e ? path.join(this.dir, 'engine', e.build, e.server) : null; }
  modelPath(m = this.cfg().model) { return m ? path.join(this.dir, 'models', m.file) : null; }
  installedNow() { const c = this.cfg(); return !!(c.engine && c.model && fs.existsSync(this.serverPath(c.engine)) && modelFiles(c.model).every(f => fs.existsSync(path.join(this.dir, 'models', f.file)))); }
  usable() { return this.cfg().on && !this.closed && this.installedNow(); }
  toolsOk() { return !!this.pin(this.cfg().model?.id)?.tools; }
  /** Pictures need a picture projector (mmproj) loaded with the model. The engine loads none yet, so it never says it can see. */
  visionOk() { return false; }
  modelId() { return this.cfg().model?.id || null; }
  status() {
    const c = this.cfg(); const mine = this.downloads.all().filter(d => d.kind === KIND && ['waiting', 'queued', 'running', 'paused'].includes(d.state)).map(d => this.downloads.out(d));
    const here = this.installedNow();
    const phase = !c.on ? 'off' : mine.length ? 'downloading' : here && this.phase === 'running' ? 'running' : here && this.phase === 'starting' ? 'starting' : here && this.stoppedBy ? 'stopped' : here ? 'ready' : c.failed ? 'failed' : 'none';
    const m = this.pin(c.model?.id) || this.pin(c.choice);
    return {
      name: NAME, phase, on: c.on, keepLoaded: c.keepLoaded, idleMinutes: c.idleMinutes,
      reason: phase === 'stopped' ? (this.stoppedBy === 'panic' ? 'Stopped by Panic. It starts again the next time a local model is needed.' : this.stoppedBy === 'idle' ? `Stopped after ${c.idleMinutes} minutes without use, to free memory. It starts again when needed.` : 'Stopped. It starts again the next time a local model is needed.') : phase === 'failed' ? c.failed : this.lastError,
      model: m ? { id: m.id, name: m.name, size: m.size, sizeText: sizeText(m.size), licence: m.licence, publisher: m.publisher, tools: !!m.tools, here: !!(c.model && c.model.id === m.id) } : null,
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
    if (!this.usable()) throw new Error('The local model is not installed or is switched off.');
    const c = this.cfg(); const m = this.pin(c.model.id);
    const hw = await this.hardware(); const ctx = this.ctxFor(m || {}, hw, this.pickBuild(hw));
    const server = this.serverPath(c.engine); const model = this.modelPath(c.model);
    for (const f of modelFiles(c.model)) if (fs.statSync(path.join(this.dir, 'models', f.file)).size !== f.size) throw new Error('The model file is not the size it was when it was checked. Remove it and get it again.');
    this.stoppedBy = null; this.lastError = null; this.phase = 'starting'; this.changed();
    const port = await freePort(); const key = crypto.randomBytes(24).toString('hex');
    const run = path.join(this.dir, 'run'); fs.mkdirSync(run, { recursive: true });
    const keyFile = path.join(run, 'key-' + process.pid + '.txt');
    fs.writeFileSync(keyFile, key + '\n', { mode: 0o600 });
    const args = ['--model', model, '--host', '127.0.0.1', '--port', String(port), '--ctx-size', String(ctx), '--api-key-file', keyFile,
      '--alias', c.model.id, '--parallel', '1', '--jinja', '--no-webui', '--offline', ...(m?.serverArgs || [])];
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
    this.log('local engine', 'running', c.model.id, 'on 127.0.0.1:' + port);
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
    return { provider: 'llama', kind: 'local', label: NAME, ok: c.on, models: [c.model.id], model: c.model.id, name: this.nameOf(c.model.id), running: this.phase === 'running', tools: this.toolsOk(), error: c.on ? null : 'switched off' };
  }
  async close() { this.closed = true; clearInterval(this.idle); this.offPanic?.(); await this.stop('shutdown'); }
}

export const LOCAL_NAME = NAME;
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
