// Hardware scan with systeminformation, and the rules for which local model sizes fit.
import os from 'node:os';
import si from 'systeminformation';
import { OLLAMA_PICKS, UNSAFE_NAME } from './catalog.js';
const GiB = 1024 ** 3;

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
  return { at: new Date().toISOString(), cpu: { name: [cpu.manufacturer, cpu.brand].filter(Boolean).join(' '), cores: cpu.physicalCores || cpu.cores, threads: cpu.cores }, ...m, gpus, gpu: unified ? null : best, unified, os: [osi.distro, osi.release].filter(Boolean).join(' '), ...recommend({ ramGb: m.ramGb, gpu: unified ? null : best, unified }) };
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
/** Whether a model of this download size fits the budget: leave room for the context. */
export const fitsGb = (gb, budgetGb) => Number(gb) * 1.15 <= Number(budgetGb);
/** Which local model sizes fit. Budget: 90% of graphics memory with a GPU; on a Mac with Apple silicon 75% of the shared
 *  memory (macOS lets the graphics use about that much by default); else 60% of RAM (slow on CPU). A rule of thumb, not a test. */
export function recommend({ ramGb, gpu, unified = false }) {
  const onGpu = !!gpu && !unified;
  const budget = onGpu ? gpu.vramGb * 0.9 : ramGb * (unified ? 0.75 : 0.6);
  const fits = (gb) => fitsGb(gb, budget);
  const picks = OLLAMA_PICKS.filter(p => !UNSAFE_NAME.test(p.tag)).map((p, rank) => ({ ...p, rank, fits: fits(p.gb) }));
  const rawB = budget / 1.15 / 0.62;          // a 4-bit model takes about 0.62 GB per billion parameters
  const maxB = [70, 32, 14, 8, 4, 3, 1].find(b => b <= rawB) || 1;
  const line = (unified
    ? `A Mac with Apple silicon and ${ramGb} GB of memory, shared between the processor and graphics: models up to about ${maxB}B parameters (4-bit) run.`
    : onGpu
    ? `${gpu.name} with ${gpu.vramGb} GB of graphics memory: models up to about ${maxB}B parameters (4-bit) run inside the graphics card. For a long task, choose one that leaves room in the card: a download of about ${Math.round(budget * 0.7)} GB or less keeps space for a long conversation; a larger one may spill into the PC's memory and slow down.`
    : `No graphics card the desk can use, so models run on the processor with ${ramGb} GB of RAM. ${maxB >= 8 ? `Small models (3B to 4B) answer at about reading speed, 7B to 8B is usable${maxB > 8 ? `, and up to about ${maxB}B runs slowly` : ''}` : `Small models (up to about ${maxB}B) answer at about reading speed`}. Mixture-of-experts models with few active parameters (about 3B) answer faster than their file size suggests. Long tasks are slow here: the model reads the whole conversation again before each answer.`) + ' This is a rule of thumb, not a test on this PC.';
  return { budgetGb: Math.round(budget * 10) / 10, maxParamsB: maxB, line, picks: [...picks.filter(p => p.fits && !p.embed), ...picks.filter(p => p.embed), ...picks.filter(p => !p.fits && !p.embed)] };
}
