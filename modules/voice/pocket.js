// Pocket TTS (Kyutai) as one more local read-aloud engine: the maker's standalone program (no Python) from its GitHub
// release, and the weights from Hugging Face. Both come through the desk's downloads service, so each one asks the owner
// first and is checked against its size and SHA-256 (pins in pocket-tts.json). Nothing is fetched or switched on by itself.
// The program is always given a config file and a voice file on this PC, so it never fetches anything itself.
// A cloned voice needs Kyutai's gated weights: the owner accepts Kyutai's conditions on their page with his own account
// and saves his Hugging Face token in Keys; the desk never accepts conditions for him.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import PINS from './pocket-tts.json' with { type: 'json' };
import { unpack } from '../models/unpack.js';
import { sizeText } from '../../app/core/downloads.js';

const fail = (message, status = 400, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
const ILLEGAL_INSTRUCTION = new Set([3221225501, -1073741795]);   // Windows: the processor lacks an instruction (no AVX2)
export const CONSENT = 'This is my own voice, or I have this person\'s clear consent. This is your decision.';

/** Can this processor run the x86 builds (AVX2)? true, false, or null when the desk cannot tell before trying. */
export function hasAvx2({ platform = process.platform, arch = process.arch, cpuinfo = null, sysctl = null } = {}) {
  if (arch !== 'x64') return null;
  try {
    if (platform === 'linux') return /\bavx2\b/.test(cpuinfo ?? fs.readFileSync('/proc/cpuinfo', 'utf8'));
    if (platform === 'darwin') return /\bAVX2\b/.test(sysctl ?? execFileSync('sysctl', ['-n', 'machdep.cpu.leaf7_features'], { encoding: 'utf8', timeout: 3000 }));
  } catch { return null; }
  return null;
}

/** The program for this PC: { build } or { build: null, why } in plain words. */
export function buildFor({ platform = process.platform, arch = process.arch, avx2 = hasAvx2({ platform, arch }), pins = PINS } = {}) {
  if (platform === 'win32' && arch === 'arm64') return { build: null, why: 'Pocket TTS has no program for Windows on ARM in its release ' + pins.program.release + ', so there is nothing to download for this PC.' };
  const build = pins.program.builds.find(b => b.platform === platform && b.arch === arch) || null;
  if (!build) return { build: null, why: `Pocket TTS has no program for this kind of PC (${platform}, ${arch}) in its release ${pins.program.release}, so there is nothing to download.` };
  if (build.needsAvx2 && avx2 === false) return { build: null, why: 'This PC\'s processor does not have AVX2, which this Pocket TTS program needs. The maker\'s older-processor build is not in release ' + pins.program.release + ', so there is nothing to download for this PC.' };
  return { build, avx2Unknown: build.needsAvx2 && avx2 == null };
}

/** The config the program reads: the pinned config of that release with every hf:// address replaced by a file here. */
export function localYaml(yaml, { weights, tokenizer }) {
  const q = (p) => JSON.stringify(p);
  let out = String(yaml).replace(/^weights_path_without_voice_cloning:.*$/m, '');
  out = out.replace(/^weights_path:.*$/m, 'weights_path: ' + q(weights));
  out = out.replace(/^(\s*tokenizer_path:).*$/m, (_, k) => `${k} ${q(tokenizer)}`);
  if (/hf:\/\/|https?:\/\//.test(out.replace(/^\s*#.*$/gm, ''))) throw fail('The Pocket TTS config still names an address.', 500);
  return out;
}

/** A plain name for a voice the owner adds: letters, digits, spaces and a few marks, at most 60 characters. */
export function cleanName(s) { return String(s || '').normalize('NFKC').replace(/[\u0000-\u001f\u007f<>"'`\\/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
const isWav = (b) => b.length > 44 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE';
async function sha256Of(file) { const h = crypto.createHash('sha256'); await new Promise((res, rej) => fs.createReadStream(file).on('data', c => h.update(c)).on('end', res).on('error', rej)); return h.digest('hex'); }
const sizeIs = (f, n) => { try { return fs.statSync(f).size === n; } catch { return false; } };

/**
 * makePocket(ctx, { run, track, pins, platform, arch, avx2 }) -> the Pocket TTS part of Voice.
 * Program and weights live in the desk's own data folder (downloads/voice); voices the owner adds live in this space's
 * data folder (voice-clones) and never leave this PC.
 */
export function makePocket(ctx, { run, track, pins = PINS, platform = process.platform, arch = process.arch, avx2 } = {}) {
  const { kv } = ctx;
  const home = () => path.join(ctx.deskDataDir || ctx.dataDir, 'downloads', 'voice');
  const progDir = () => path.join(home(), 'pocket-tts', 'program');
  const modelDir = (id) => path.join(home(), 'pocket-tts', 'models', id);
  const cloneDir = (id) => path.join(home(), 'pocket-tts', 'clone', id);
  const clonesDir = () => path.join(ctx.dataDir, 'voice-clones');
  const here = () => buildFor({ platform, arch, pins, ...(avx2 !== undefined ? { avx2 } : {}) });
  const model = (id) => pins.models.find(m => m.id === id) || null;
  const tokName = (m) => 'tokenizer' + path.extname(m.files.tokenizer.path);
  const settling = new Map();

  const program = () => {
    const b = here().build; if (!b) return null;
    const f = path.join(progDir(), b.program);
    return fs.existsSync(f) ? f : null;
  };
  const broken = () => kv.get('pocket.cannotRun', null);
  /** Unpack the program archive once it is here and matches its pin (the downloads service checked it; checked again). */
  async function settleProgram() {
    const b = here().build; if (!b || program()) return;
    const archive = path.join(home(), b.file);
    if (!sizeIs(archive, b.size) || (await sha256Of(archive)) !== b.sha256) return;
    const tmp = progDir() + '.unpack-' + process.pid; fs.rmSync(tmp, { recursive: true, force: true });
    unpack(archive, tmp, { kind: /\.zip$/i.test(b.file) ? 'zip' : 'tar.gz' });
    const inner = path.join(tmp, path.basename(b.file).replace(/\.(zip|tar\.gz)$/i, ''));
    const from = fs.existsSync(path.join(inner, b.program)) ? inner : tmp;
    if (!fs.existsSync(path.join(from, b.program))) { fs.rmSync(tmp, { recursive: true, force: true }); throw fail('The Pocket TTS archive did not hold the program.', 422, 'engine_failed'); }
    fs.rmSync(progDir(), { recursive: true, force: true }); fs.mkdirSync(path.dirname(progDir()), { recursive: true });
    fs.renameSync(from, progDir()); fs.rmSync(tmp, { recursive: true, force: true });
    if (platform !== 'win32') fs.chmodSync(path.join(progDir(), b.program), 0o755);
    fs.rmSync(archive, { force: true });
    // one short run says whether this processor can run it (a Windows PC whose AVX2 the desk could not read before)
    const r = await run(path.join(progDir(), b.program), ['--version'], { timeoutMs: 30_000, track });
    if (r.code !== 0) kv.set('pocket.cannotRun', ILLEGAL_INSTRUCTION.has(r.code) ? 'This PC\'s processor cannot run the Pocket TTS program: it needs AVX2. Remove it to free the space.' : 'The Pocket TTS program did not start on this PC.');
    else kv.set('pocket.cannotRun', null);
  }
  /** Write the config once every weights file of a model is here and matches its pin. */
  async function settleModel(m) {
    const dir = modelDir(m.id); const cfg = path.join(dir, 'config.yaml');
    if (fs.existsSync(cfg)) return;
    const files = [[m.files.model, 'model.safetensors'], [m.files.tokenizer, tokName(m)], [m.files.voice, 'voice.safetensors']];
    for (const [f, n] of files) if (!sizeIs(path.join(dir, n), f.size) || (await sha256Of(path.join(dir, n))) !== f.sha256) return;
    fs.writeFileSync(cfg, localYaml(m.yaml, { weights: path.join(dir, 'model.safetensors'), tokenizer: path.join(dir, tokName(m)) }));
  }
  async function settleClone(m) {
    const pin = (kv.get('pocket.clonePins', {}) || {})[m.id]; const dir = cloneDir(m.id); const cfg = path.join(dir, 'config.yaml');
    if (!pin || fs.existsSync(cfg) || !fs.existsSync(path.join(modelDir(m.id), 'config.yaml'))) return;
    const f = path.join(dir, 'model.safetensors');
    if (!sizeIs(f, pin.size) || (await sha256Of(f)) !== pin.sha256) return;
    fs.writeFileSync(cfg, localYaml(m.yaml, { weights: f, tokenizer: path.join(modelDir(m.id), tokName(m)) }));
  }
  /** Install whatever finished downloading (after a restart too). One at a time. */
  function settle() {
    if (settling.has('all')) return settling.get('all');
    const p = (async () => {
      try { await settleProgram(); } catch (e) { ctx.log?.('pocket-tts program not installed', e.code || 'error'); }   // no message: it may hold a folder path
      for (const m of pins.models) { try { await settleModel(m); await settleClone(m); } catch (e) { ctx.log?.('pocket-tts weights not installed', e.code || 'error'); } }
    })().finally(() => settling.delete('all'));
    settling.set('all', p); return p;
  }
  const ready = (id) => fs.existsSync(path.join(modelDir(id), 'config.yaml'));
  const cloneReady = (id) => fs.existsSync(path.join(cloneDir(id), 'config.yaml'));
  const chosen = () => { const id = kv.get('pocket.model', ''); return model(id) && ready(id) ? id : pins.models.find(m => ready(m.id))?.id || null; };
  const voices = () => (kv.get('pocket.voices', []) || []).filter(v => v && /^v[0-9a-f]{12}$/.test(v.id));

  function status() {
    const h = here(); const downloads = ctx.downloads;
    const open = (kv.get('pocket.pending', []) || []).map(id => downloads?.get(id)).filter(d => d && ['waiting', 'queued', 'running', 'paused'].includes(d.state));
    return {
      program: { release: pins.program.release, licence: pins.program.licence, source: pins.program.source, releaseUrl: pins.program.releaseUrl,
        forThisPc: h.build ? { label: h.build.label, size: h.build.size, sizeText: sizeText(h.build.size), avx2Unknown: !!h.avx2Unknown } : null,
        why: h.why || null, here: !!program(), cannotRun: broken(), triedHere: !!h.build && h.build.id === 'linux-x64' },
      weights: { licence: pins.weights.licence, repo: pins.weights.repo, languages: pins.weights.languages, source: 'huggingface.co/' + pins.weights.repo },
      models: pins.models.map(m => { const size = m.files.model.size + m.files.tokenizer.size + m.files.voice.size; return { id: m.id, name: m.name, size, sizeText: sizeText(size), here: ready(m.id), cloneHere: cloneReady(m.id) }; }),
      model: chosen(),
      clone: { repo: pins.clone.repo, page: pins.clone.page, licence: pins.clone.licence, sentence: pins.clone.sentence, sentenceSource: pins.clone.sentenceSource, sentenceRead: pins.clone.sentenceRead, consent: CONSENT, tokenSaved: !!ctx.serviceKey?.('huggingface') },
      voices: voices().map(v => ({ id: v.id, name: v.name, added: v.added, model: v.model })),
      voice: kv.get('pocket.voice', '') || '',
      downloads: open.map(d => ({ id: d.id, title: d.title, state: d.state, reason: d.reason, doneText: d.doneText, totalText: d.totalText })),
      canDownload: !!downloads,
    };
  }
  const remember = (id) => { const l = (kv.get('pocket.pending', []) || []).filter(Boolean).slice(-20); l.push(id); kv.set('pocket.pending', l); };
  const follow = (id) => { ctx.downloads?.whenDone(id).then(() => settle()).catch(() => {}); };
  const needDownloads = () => { if (!ctx.downloads) throw fail('Pocket TTS is downloaded from the Admin\'s space on this PC.', 409); return ctx.downloads; };

  /** Ask to download the program for this PC (one approval card). */
  async function getProgram({ agentId = null } = {}) {
    const dl = needDownloads(); const h = here();
    if (!h.build) throw fail(h.why, 409, 'not_supported');
    if (program()) return status();
    const b = h.build;
    const d = await dl.start({ title: `Download the Pocket TTS program ${pins.program.release} for ${b.label}`, url: b.url, allowHosts: pins.program.allowHosts, size: b.size, sha256: b.sha256, file: b.file,
      note: `Licence ${pins.program.licence}, from ${pins.program.source} (release ${pins.program.release}).` }, { agentId });
    remember(d.id); follow(d.id);
    return { ...status(), started: d.id };
  }
  /** Ask to download the reading weights of one language (one approval card for its three files). */
  async function getModel(id, { agentId = null } = {}) {
    const dl = needDownloads(); const m = model(id); if (!m) throw fail('There is no such Pocket TTS model.', 404);
    if (ready(m.id)) return status();
    const dir = modelDir(m.id); fs.mkdirSync(dir, { recursive: true });
    const files = [[m.files.model, 'model.safetensors'], [m.files.tokenizer, tokName(m)], [m.files.voice, 'voice.safetensors']].map(([f, n]) => ({ url: f.url, size: f.size, sha256: f.sha256, to: path.join(dir, n) }));
    const d = await dl.start({ title: `Download the Pocket TTS reading model, ${m.name}`, files, allowHosts: pins.weights.allowHosts,
      note: `Licence ${pins.weights.licence}, from huggingface.co/${pins.weights.repo}.` }, { agentId });
    remember(d.id); follow(d.id);
    return { ...status(), started: d.id };
  }
  /** The gated voice-cloning weights: their size and SHA-256 are read from Hugging Face with the owner's own token (only
   *  an account that accepted Kyutai's conditions is answered), then downloaded with that token, sent to huggingface.co only. */
  async function getClone(id, { agentId = null } = {}) {
    const dl = needDownloads(); const m = model(id); if (!m) throw fail('There is no such Pocket TTS model.', 404);
    if (!ready(m.id)) throw fail(`Get the ${m.name} reading model first: the cloned voice uses its tokenizer.`, 409);
    if (cloneReady(m.id)) return status();
    const token = ctx.serviceKey?.('huggingface');
    if (!token) throw fail('Save your Hugging Face token in Keys first (Models page, service keys). Before that, accept Kyutai\'s conditions on ' + pins.clone.page + ' with your own Hugging Face account.', 409, 'no_token');
    const r = await ctx.fetch(`https://huggingface.co/api/models/${pins.clone.repo}/paths-info/${m.clone.rev}`, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ paths: [m.clone.path] }) });
    if (r.status === 401 || r.status === 403) throw fail('Hugging Face did not let your account read the voice-cloning weights. Either the saved token is not right, or that account has not accepted Kyutai\'s conditions yet. Accept them on ' + pins.clone.page + ' with the account whose token you saved, then try again.', 409, 'gated');
    if (!r.ok) throw fail(`Hugging Face did not answer as expected (${r.status}).`, 502);
    const [f] = await r.json().catch(() => []);
    if (!f || !Number.isSafeInteger(f.size) || f.size <= 0 || !/^[0-9a-f]{64}$/.test(String(f.lfs?.oid || ''))) throw fail('Hugging Face did not give the size and fingerprint of the voice-cloning weights, so the desk does not download them.', 502);
    const pinsNow = kv.get('pocket.clonePins', {}) || {}; pinsNow[m.id] = { size: f.size, sha256: f.lfs.oid, rev: m.clone.rev, readAt: new Date().toISOString() }; kv.set('pocket.clonePins', pinsNow);
    const dir = cloneDir(m.id); fs.mkdirSync(dir, { recursive: true });
    const d = await dl.start({ title: `Download the Pocket TTS voice-cloning weights, ${m.name}`, files: [{ url: `https://huggingface.co/${pins.clone.repo}/resolve/${m.clone.rev}/${m.clone.path}`, size: f.size, sha256: f.lfs.oid, to: path.join(dir, 'model.safetensors') }],
      allowHosts: pins.weights.allowHosts, auth: 'huggingface', note: `Licence ${pins.clone.licence}, from huggingface.co/${pins.clone.repo}, with your own Hugging Face account. Size and fingerprint as Hugging Face gave them today.` }, { agentId });
    remember(d.id); follow(d.id);
    return { ...status(), started: d.id };
  }

  const env = () => ({ ...process.env, HF_HUB_OFFLINE: '1' });
  /** Read text aloud into `out` (a WAV). voiceId: '' for the model's own voice, or a voice the owner added. */
  async function speak(text, out, { voiceId = kv.get('pocket.voice', '') || '', signal } = {}) {
    const exe = program(); if (!exe) throw fail('The Pocket TTS program is not on this PC yet. Get it in Settings, Voice.', 409, 'no_engine');
    if (broken()) throw fail(broken(), 409, 'no_engine');
    const id = chosen(); if (!id) throw fail('No Pocket TTS reading model is on this PC yet. Get one in Settings, Voice.', 409, 'no_engine');
    const v = voiceId ? voices().find(x => x.id === voiceId) : null;
    if (voiceId && !v) throw fail('That voice is not on this PC any more.', 404);
    const cfg = v ? path.join(cloneDir(v.model), 'config.yaml') : path.join(modelDir(id), 'config.yaml');
    const voiceFile = v ? path.join(clonesDir(), v.id, 'voice.safetensors') : path.join(modelDir(id), 'voice.safetensors');
    if (v && !fs.existsSync(cfg)) throw fail('The voice-cloning weights are not on this PC, so a voice you added cannot be used.', 409);
    const started = Date.now();
    const r = await run(exe, ['generate', '--config', cfg, '--voice', voiceFile, '--text=' + text, '--output-path', out, '-q'], { signal, timeoutMs: 10 * 60_000, track, env: env() });
    if (r.error === 'stopped') { fs.rmSync(out, { force: true }); throw Object.assign(fail('Stopped.', 409), { code: 'halted' }); }
    if (r.code !== 0 || !fs.existsSync(out)) throw fail('Pocket TTS on this PC could not read this text.', 422, 'engine_failed');
    return { engine: 'Pocket TTS', voice: v ? v.name : model(id).voice, cloned: !!v, model: model(v ? v.model : id).name, ms: Date.now() - started };
  }

  /** Add a voice from a WAV clip. Refused without the owner's tick. The clip and the voice made from it stay on this PC. */
  async function addVoice({ wav, name, consent, signal }) {
    if (consent !== true) throw fail('Tick the box first: ' + CONSENT, 400, 'no_consent');
    const exe = program(); if (!exe) throw fail('The Pocket TTS program is not on this PC yet.', 409);
    const id = chosen(); const cfg = id && path.join(cloneDir(id), 'config.yaml');
    if (!id || !fs.existsSync(cfg)) throw fail('The voice-cloning weights are not on this PC yet. Get them first.', 409);
    if (!Buffer.isBuffer(wav) || !isWav(wav)) throw fail('That is not a WAV file.');
    const nm = cleanName(name) || 'My voice';
    const vid = 'v' + crypto.randomBytes(6).toString('hex'); const dir = path.join(clonesDir(), vid);
    fs.mkdirSync(dir, { recursive: true });
    const clip = path.join(dir, 'clip.wav'); fs.writeFileSync(clip, wav);
    const r = await run(exe, ['export-voice', clip, path.join(dir, 'voice.safetensors'), '--config', cfg, '-q'], { signal, timeoutMs: 5 * 60_000, track, env: env() });
    if (r.code !== 0 || !fs.existsSync(path.join(dir, 'voice.safetensors'))) { fs.rmSync(dir, { recursive: true, force: true }); throw fail('Pocket TTS on this PC could not make a voice from that clip. Try a clean WAV recording of a few sentences.', 422, 'engine_failed'); }
    const rec = { id: vid, name: nm, added: new Date().toISOString(), model: id, consent: { text: CONSENT, at: new Date().toISOString(), sentence: pins.clone.sentence, source: pins.clone.sentenceSource, read: pins.clone.sentenceRead } };
    kv.set('pocket.voices', [...voices(), rec]);
    ctx.activity?.(`Added the voice "${nm}" to Pocket TTS`, 'The owner ticked: ' + CONSENT);
    return { id: vid, name: nm, added: rec.added };
  }
  function removeVoice(vid) {
    const l = voices(); const v = l.find(x => x.id === String(vid)); if (!v) throw fail('That voice is not on this PC.', 404);
    fs.rmSync(path.join(clonesDir(), v.id), { recursive: true, force: true });
    kv.set('pocket.voices', l.filter(x => x.id !== v.id));
    if (kv.get('pocket.voice', '') === v.id) kv.set('pocket.voice', '');
    ctx.activity?.(`Removed the voice "${v.name}" and its clip from this PC`);
    return { removed: v.id };
  }
  /** What the desk made with Pocket TTS: one row per file, marked when a cloned voice made it. */
  function record(row) { const l = (kv.get('pocket.made', []) || []).slice(-199); l.push(row); kv.set('pocket.made', l); }
  const made = () => kv.get('pocket.made', []) || [];
  const choose = ({ model: mid, voice }) => {
    if (mid !== undefined) { if (!model(String(mid)) || !ready(String(mid))) throw fail('That Pocket TTS model is not on this PC.', 409); kv.set('pocket.model', String(mid)); }
    if (voice !== undefined) { const v = String(voice || ''); if (v && !voices().some(x => x.id === v)) throw fail('That voice is not on this PC.', 404); kv.set('pocket.voice', v); }
  };
  const usable = () => !!program() && !broken() && !!chosen();
  return { status, settle, getProgram, getModel, getClone, speak, addVoice, removeVoice, record, made, choose, usable, dirs: { home, progDir, modelDir, cloneDir, clonesDir } };
}
