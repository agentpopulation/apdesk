// Hardware scan with systeminformation, and the rules for which local model sizes fit.
import os from 'node:os';
import si from 'systeminformation';
import { OLLAMA_PICKS, UNSAFE_NAME } from './catalog.js';
const GiB = 1024 ** 3;

/** The version of the fit and speed wording: a scan saved with older wording is taken again (models/server.js). */
export const RULES = 3;
export async function scan() {
  // each part may fail on its own (a processor or graphics query on Windows on ARM, say) without losing the memory figures
  const [cpu, mem, gfx, osi] = await Promise.all([si.cpu().catch(() => ({})), si.mem().catch(() => null), si.graphics().catch(() => ({ controllers: [] })), si.osInfo().catch(() => ({}))]);
  const gpus = (gfx.controllers || []).map(c => {
    // On Windows the WMI figure caps at 4 GB; systeminformation also reads nvidia-smi (memoryTotal, MiB). Take the larger.
    const mib = Math.max(Number(c.vram) || 0, Number(c.memoryTotal) || 0);
    return { name: [c.vendor, c.model].filter(Boolean).join(' ').replace(/^NVIDIA Corporation /, 'NVIDIA ').trim() || c.name || 'Graphics', vramGb: Math.round(mib / 1024 * 10) / 10, dedicated: c.vramDynamic === false || /nvidia|amd|radeon/i.test(c.vendor + c.model) };
  }).filter(g => g.name);
  const best = gpus.filter(g => g.dedicated && g.vramGb >= 2).sort((a, b) => b.vramGb - a.vramGb)[0] || null;
  const m = readMemory(mem);
  const unified = isAppleSilicon(cpu);
  return { at: new Date().toISOString(), rules: RULES, cpu: { name: [cpu.manufacturer, cpu.brand].filter(Boolean).join(' '), cores: cpu.physicalCores || cpu.cores, threads: cpu.cores }, ...m, gpus, gpu: unified ? null : best, unified, os: [osi.distro, osi.release].filter(Boolean).join(' '), ...recommend({ ramGb: m.ramGb, gpu: unified ? null : best, unified, cpu: { cores: cpu.physicalCores, threads: cpu.cores } }) };
}

/** The scan's memory figures (bytes) when they make sense; else the system's own count (os.totalmem, os.freemem), and which was used. */
export function readMemory(mem, sys = os) {
  const total = Number(mem?.total), avail = Number(mem?.available);
  const okTotal = Number.isFinite(total) && total >= GiB / 4 && total < 65536 * GiB;
  const okAvail = Number.isFinite(avail) && avail >= 0 && okTotal && avail <= total;
  const gb = (b) => Math.round(b / GiB * 10) / 10;
  if (okTotal && okAvail) return { ramGb: gb(total), ramFreeGb: gb(avail), memoryFrom: 'scan', memoryLine: null };
  const t = okTotal ? total : sys.totalmem(); const f = Math.min(sys.freemem(), t);
  return { ramGb: gb(t), ramFreeGb: gb(f), memoryFrom: 'system', memoryLine: 'Memory was read from the system\'s own count, because the hardware scan gave no usable figure.' };
}

/** A Mac with Apple silicon: its processor and graphics share one memory. A Node built for Intel runs there under Rosetta and
 *  says x64, so the processor's maker counts too. */
export function isAppleSilicon(cpu = {}, sys = process) {
  return sys.platform === 'darwin' && (sys.arch === 'arm64' || /^apple/i.test(String(cpu.manufacturer || '')));
}
/** One desk answer on the processor alone, from a measurement on this desk (4 Dec 2026): Granite 4.2 3B, a 2.2 GB file, on
 *  4 processor threads read the prompt at 41 to 69 tokens a second and wrote 3.6 to 6.9 tokens a second. The slower ends,
 *  per GB of model file and per thread, scale it to another model and PC. An ask with the desk's tools sends about 6,000
 *  tokens (its instructions and tools) before the model writes a word; an answer is about 150 tokens. A model that takes
 *  longer than usableS for one such answer fits in memory but is too slow to use here. A rule of thumb, not a test. */
export const CPU_SPEED = Object.freeze({ readPerGbThread: 23, writePerGbThread: 2, askTokens: 6000, answerTokens: 150, usableS: 300 });
/** "under a minute", "about 3 minutes", "about 11 minutes". */
export const minutesWords = (s) => s < 60 ? 'under a minute' : `about ${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? '' : 's'}`;
/** The expected wait for one answer with the desk's tools, for a model file of `gb` GB on this PC: { seconds, usable, line }.
 *  Only for a model that runs on the processor; with a graphics card or Apple silicon the desk has measured nothing, so
 *  seconds and usable are null, and the line names the card only when the caller says the build uses it. */
export function answerWait(gb, hw = {}, { onGpu, moe = null } = {}) {
  // the card is named only where the caller knows the engine build uses it (local-engine passes it); a guess says nothing
  if (onGpu ?? (!!hw?.gpu || !!hw?.unified)) return { seconds: null, usable: null, line: onGpu ? 'Runs on the graphics card.' : null };
  const threads = Math.max(1, Number(hw?.cpu?.cores) || Number(hw?.cpu?.threads) || os.availableParallelism?.() || os.cpus().length || 1);
  const file = Math.max(0.1, Number(gb) || 0); const C = CPU_SPEED;
  const seconds = Math.round(C.askTokens / (C.readPerGbThread * threads / file) + C.answerTokens / (C.writePerGbThread * threads / file));
  const usable = seconds <= C.usableS;
  // a mixture-of-experts model: gb is the share of it that works for each word (workingGb), and the line says so
  const share = moe ? ` This is the desk's estimate: only about ${moe.activeB}B of its ${moe.totalB}B parameters work for each word, so it is counted as about ${Math.round(file * 10) / 10} GB.` : '';
  const line = (usable
    ? `On this PC's processor (${threads} cores) an ask with the desk's tools takes ${minutesWords(seconds)} per answer: the model first reads the desk's instructions and tools. A short chat is faster.`
    : `Fits in memory, but too slow to use on this PC's processor (${threads} cores): an ask with the desk's tools would take ${minutesWords(seconds)} per answer.`) + share;
  return { seconds, usable, line };
}
/** The largest model file (GB, to a tenth, rounded down) that answerWait finds quick enough on this processor (usableS): the tick on the
 *  fit sign. None with a graphics card or Apple silicon, where the desk has measured nothing; none without a core count. */
export function quickGb(hw = {}) {
  if (hw?.gpu || hw?.unified) return null;
  const t = Number(hw?.cpu?.cores) || Number(hw?.cpu?.threads); if (!t) return null;
  // rounded down to a tenth, so a file at the tick is quick enough, never just over the line
  const C = CPU_SPEED; return Math.floor(C.usableS / (C.askTokens / (C.readPerGbThread * t) + C.answerTokens / (C.writePerGbThread * t)) * 10) / 10;
}
/** The no-graphics line's waits: a 3B model (about 2.2 GB) and an 8B model (about 5.3 GB) on this processor. */
function cpuWaits(cpu) {
  const three = answerWait(2.2, { cpu }, { onGpu: false }); const eight = answerWait(5.3, { cpu }, { onGpu: false });
  return `with the desk's tools, a 3B model takes ${minutesWords(three.seconds)} per answer here and an 8B model ${minutesWords(eight.seconds)}, because the model reads the desk's instructions and tools before its first word`;
}
/** The GB of a pinned model held in memory while it runs (files marked onDisk, such as an engram table, are read from the disk). */
export const residentGb = (m) => (Array.isArray(m?.files) ? m.files.filter(f => !f.onDisk).reduce((n, f) => n + Number(f.size), 0) : Number(m?.size) || 0) / 1e9;
/** The GB that work for each word: for a mixture-of-experts pin (activeB and totalB from its card) only that share; else all of it. */
export const workingGb = (m) => m?.activeB && m?.totalB ? residentGb(m) * m.activeB / m.totalB : residentGb(m);
/** Memory for a model on the processor: 60% of RAM, but on a PC with a lot of RAM a fixed 8 GB is kept for the system and
 *  programs instead of 40% (16 GB: 9.6 GB; 32 GB: 24 GB). */
export const cpuRoomGb = (ramGb) => Math.max(Number(ramGb) * 0.6, Number(ramGb) - 8);
/** Whether a model of this download size fits the budget: leave room for the context. */
export const fitsGb = (gb, budgetGb) => Number(gb) * 1.15 <= Number(budgetGb);
/** Which local model sizes fit. Budget: 90% of graphics memory with a GPU; on a Mac with Apple silicon 75% of the shared
 *  memory (macOS lets the graphics use about that much by default); else cpuRoomGb (slow on CPU). A rule of thumb, not a test. */
export function recommend({ ramGb, gpu, unified = false, cpu = null }) {
  const onGpu = !!gpu && !unified;
  const budget = onGpu ? gpu.vramGb * 0.9 : unified ? ramGb * 0.75 : cpuRoomGb(ramGb);
  const fits = (gb) => fitsGb(gb, budget);
  const picks = OLLAMA_PICKS.filter(p => !UNSAFE_NAME.test(p.tag)).map((p, rank) => ({ ...p, rank, fits: fits(p.gb) }));
  const rawB = budget / 1.15 / 0.62;          // a 4-bit model takes about 0.62 GB per billion parameters
  const maxB = [70, 32, 14, 8, 4, 3, 1].find(b => b <= rawB) || 1;
  const line = (unified
    ? `A Mac with Apple silicon and ${ramGb} GB of memory, shared between the processor and graphics: models up to about ${maxB}B parameters (4-bit) run.`
    : onGpu
    ? `${gpu.name} with ${gpu.vramGb} GB of graphics memory: models up to about ${maxB}B parameters (4-bit) run inside the graphics card. For a long task, choose one that leaves room in the card: a download of about ${Math.round(budget * 0.7)} GB or less keeps space for a long conversation; a larger one may spill into the PC's memory and slow down.`
    : `No graphics card the desk can use, so models run on the processor with ${ramGb} GB of RAM. Fitting in memory is not the same as being quick: ${cpuWaits(cpu)}. Mixture-of-experts models with few active parameters (about 3B) answer faster than their file size suggests. Long tasks are slow here: the model reads the whole conversation again before each answer.`) + ' This is a rule of thumb, not a test on this PC.';
  return { budgetGb: Math.round(budget * 10) / 10, maxParamsB: maxB, line, picks: [...picks.filter(p => p.fits && !p.embed), ...picks.filter(p => p.embed), ...picks.filter(p => !p.fits && !p.embed)] };
}
