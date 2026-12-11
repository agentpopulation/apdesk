// Your kit (SIGNALS.md section 7): for each need of the owner's work, what covers it now, and a Minimum and a Recommended
// pick for THIS PC by the desk's own rule (categories.js joinFit, hardware.js fitsGb and answerWait, the engine's own plan
// for Chat). No new number: every size, fit and wait comes from those files. The role changes the order, which needs are
// shown first and what is pre-ticked; it never hides a need. A state is only what the desk has checked.
import { loadCategories, joinFit, BANNED, needGbOf } from './categories.js';
import { answerWait, cpuRoomGb, workingGb, CPU_SPEED } from './hardware.js';
import { LocalEngine } from './local-engine.js';
import KIT from './kit.json' with { type: 'json' };
import PINS from './local-engine.json' with { type: 'json' };
import PROVIDERS from '../../app/core/providers.json' with { type: 'json' };
import { inRegions, planOffered } from '../../app/core/provider-plans.js';

export { KIT };
const GiB = 1024 ** 3;
const WEEK = 7 * 864e5;
/** Words the desk never prints in the kit: categories.js BANNED and the pair's own list. */
export const KIT_BANNED = /\b(best|fastest|verified|leading|guaranteed|sota)\b|under your control/i;
export const NEED_IDS = KIT.needs.map(n => n.id);

/** The engine's own plan for a PC, from the engine's own rules (pickBuild, pickModel, modelOut), for a hardware record
 *  that is not this PC's (tests, and the shape the server passes from LocalEngine.plan()). */
export function enginePlan(hw, { pins = PINS, platform = process.platform, arch = process.arch } = {}) {
  const e = Object.assign(Object.create(LocalEngine.prototype), { pins, platform, arch, s: { kvGet: (ns, k, d) => d } });
  const build = e.pickBuild(hw); const rec = build ? e.pickModel(hw, build) : null;
  return { recommended: rec?.id || null, engine: build ? { id: build.id, gpu: build.gpu, size: build.size, here: false } : null,
    choices: pins.models.list.map(m => ({ ...e.modelOut(m, hw, build, false), auto: m.auto !== false })) };
}

/** Room for a model on this PC: the same rule as hardware.js recommend (the Downloads list joins with it). */
export function roomOf(hw) {
  const ram = Number(hw?.ramGb) || 0;
  const g = hw?.gpu && !hw?.unified ? Number(hw.gpu.vramGb) * 0.9 : hw?.unified ? ram * 0.75 : cpuRoomGb(ram);
  return Math.round(g * 10) / 10;
}
const onGpu = (hw) => !!hw?.gpu || !!hw?.unified;
/** The largest download still quick enough here (answerWait at usableS), for the tick on the fit bar; none on a graphics card. */
export function fastGbOf(hw) {
  if (onGpu(hw)) return null;
  const t = Number(hw?.cpu?.cores) || Number(hw?.cpu?.threads); if (!t) return null;
  const C = CPU_SPEED; return Math.round(C.usableS / (C.askTokens / (C.readPerGbThread * t) + C.answerTokens / (C.writePerGbThread * t)) * 10) / 10;
}
const sizeOfGb = (gb) => gb < 1 ? `${Math.round(gb * 1000)} MB` : `${Math.round(gb * 10) / 10} GB`;
const sizeOfBytes = (b) => b < GiB ? `${Math.round(b / 1024 ** 2)} MB` : `${Math.round(b / GiB * 10) / 10} GB`;
const fitOf = (fits, usable) => fits === true ? (usable === false ? 'slow' : 'fits') : fits === false ? 'big' : 'unknown';

/** A region code list with "EEA" opened out (app/core/provider-plans.js). */
export const regionHas = inRegions;

/** The kit rows for this PC and role.
 *  hw: the hardware scan; role: settings.role (null: kit.json "none").
 *  plan: LocalEngine.plan() (recommended, engine, choices); without one, enginePlan(hw).
 *  data: categories.json as checked (loadCategories); ollama: { ok, models: [names] }; ocrDoor: the files module reads scans.
 *  calls: the model door's last call per provider ({ at, ok }); keys: [{ id, keys: [{ enabled, ok, at, held }] }] (a key's last Test;
 *  held: the door would not call it now, Paid model calls being off: such a key is never Ready and covers nothing).
 *  doctor: { at, ok } of the Doctor's last internet and search check, or null (never run). freeBytes: free disk, or null.
 *  routerOn, online: settings. now: for the 7-day rule. filesOn: the Files module is on (true), off (false) or not known (null):
 *  "Text and PDF" is Ready only while it is on. */
export function kitFor(hw, role, { country = null, plan = null, data = null, ollama = { ok: false, models: [] }, ocrDoor = false, calls = {}, keys = [], doctor = null,
  freeBytes = null, routerOn = true, online = true, now = Date.now(), platform, arch, engineOn = true, filesOn = null } = {}) {
  const R = KIT.roles[role] ? role : 'none'; const rd = KIT.roles[R];
  const p = plan || enginePlan(hw, { platform, arch });
  const room = roomOf(hw); const fastGb = fastGbOf(hw);
  const src = data || loadCategories();   // the Store's build-only picks stay behind the Build chip: Your kit reads the kind's own picks
  const cats = joinFit({ ...src, categories: src.categories.map(c => ({ ...c, local: c.local.filter(p => !p.buildOnly), online: c.online.filter(p => !p.buildOnly) })) }, { budgetGb: room, ocrDoor, installed: ollama?.models || [], rate: 1, wait: (gb, moe) => answerWait(gb, hw, moe ? { moe } : undefined) });
  const cat = (id) => cats.categories.find(c => c.id === id);
  const engineHere = !!p.engine?.here;

  // ----- the picks of a kind: what the desk can fetch itself (an Ollama tag, or a pin of its own engine) and what it cannot
  const pickOf = (x, kindId) => {
    const timed = cat(kindId)?.timed !== false; const fit = fitOf(x.fits, x.usable);
    const pin = x.engineId ? PINS.models.list.find(m => m.id === x.engineId) : null;
    const hand = x.byHand === true || (x.kind !== 'ollama' && !x.engineId);
    const wait = fit === 'fits' || fit === 'slow' ? answerWait(pin ? workingGb(pin) : x.gb, hw, pin?.activeB && pin?.totalB ? { moe: { activeB: pin.activeB, totalB: pin.totalB } } : undefined) : null;
    const key = hand ? null : pin ? 'engine:' + pin.id : 'ollama:' + x.tag;
    const why = hand ? 'by-hand' : pin ? (engineOn ? null : 'engine-off') : !ollama?.ok ? 'ollama-first' : null;
    // a pick named only by its file gets a display name (categories.json "name"); the file stays in its title, never as the name
    const name = pin ? pin.name : x.tag || x.name || x.title || (x.file ? String(x.file).split('/').pop().replace(/\.[a-z0-9]+$/i, '') : x.repo);
    return { key, name, file: x.file || null, gb: x.gb, bytes: pin ? pin.size : Math.round((Number(x.gb) || 0) * GiB), size: pin ? sizeOfBytes(pin.size) : sizeOfGb(x.gb),
      fit, seconds: timed ? wait?.seconds ?? null : null, timed, needGb: needGbOf(x, pin),
      engine: !!pin, hand, installed: !!x.installed, why, licence: `${name}: ${x.licence || 'licence not checked'}${x.maker ? ', by ' + x.maker : ''}`,
      source: x.source || null, read: x.checked || null };
  };
  const picksOf = (kinds) => (kinds || []).flatMap(k => (cat(k)?.local || []).filter(x => x.use === 'works').map(x => pickOf(x, k)));
  /** Minimum = the smallest that fits and is quick enough, Recommended = the largest; one = "Only one fits"; none = the smallest, Slow or Too big. */
  const choose = (all) => {
    const ok = all.filter(x => x.fit === 'fits').sort((a, b) => a.gb - b.gb);
    if (ok.length > 1) return { min: ok[0], rec: ok[ok.length - 1] };
    if (ok.length === 1) return { only: ok[0] };
    const rest = [...all.filter(x => x.fit === 'slow'), ...all.filter(x => x.fit === 'big')];
    const smallest = rest.filter(x => x.fit === 'slow').sort((a, b) => a.gb - b.gb)[0] || rest.sort((a, b) => a.gb - b.gb)[0] || null;
    return smallest ? { none: true, smallest } : { empty: true };
  };
  // a tick only where the desk can fetch it now, it is quick enough and it is not here already
  const tickable = (x) => !!x && !!x.key && x.fit === 'fits' && !x.installed && !x.why && online;
  const engineBytes = p.engine && !p.engine.here ? p.engine.size : 0;
  /** The footer's disk rule (diskNeed): does free disk hold x with what is already pre-ticked? Unknown free disk: yes. */
  const roomFor = (x, keys) => {
    if (freeBytes == null) return true;
    const all = [...keys.map(k => rows.flatMap(r => [r.pick, ...(r.parts || []).map(pt => pt.pick)]).flatMap(pk => [pk?.min, pk?.rec, pk?.only]).find(y => y?.key === k)).filter(Boolean), x];
    return diskNeed(all, engineBytes) <= freeBytes;
  };

  // ----- what answers now
  const recent = (at) => at && now - Date.parse(at) <= WEEK && now - Date.parse(at) >= -60000;
  // a provider whose every saved key the door holds now: its earlier answers do not make a need Ready
  const heldOnly = new Set((keys || []).filter(k => (k.keys || []).some(x => x.enabled) && (k.keys || []).filter(x => x.enabled).every(x => x.held === true)).map(k => k.id));
  const callsIn = Object.entries(calls || {}).filter(([pid, c]) => c && recent(c.at) && !heldOnly.has(pid)).map(([, c]) => c);
  const okCall = callsIn.filter(c => c.ok).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  const badCall = callsIn.filter(c => !c.ok).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  const answers = okCall ? { word: 'Ready', at: okCall.at, said: 'last answer' } : badCall ? { word: 'Failed', at: badCall.at, said: 'last call failed' } : { word: 'Not checked', at: null };
  const anyKey = (keys || []).some(k => (k.keys || []).some(x => x.enabled && x.held !== true));
  const coverOf = (c) => c === 'free-api' ? (routerOn && online ? 'free-api' : anyKey ? 'key' : null) : c || null;

  // a provider whose free plan is not offered in the owner's country (providers.json plans.free.notOfferedIn)
  const offered = (id) => { const free = PROVIDERS.providers[id]?.plans?.free; return !free || planOffered(free, country); };
  const rows = []; const ticked = [];
  const order = [...rd.on, ...rd.optional];
  for (const id of order) {
    const n = KIT.needs.find(x => x.id === id); const optional = rd.optional.includes(id);
    const row = { id, name: n.name, icon: n.icon, optional, covered: null, mark: n.mark || null, state: null, parts: null, pick: null, providers: null };
    if (n.engine) {
      // Chat: the engine's own pins, Recommended = the engine's own pick for this PC (at most noGpuMax without a graphics card)
      const pins = (p.choices || []).filter(c => c.auto !== false);
      const asPick = (c) => ({ key: 'engine:' + c.id, name: c.name, gb: c.size / GiB, bytes: c.size, size: sizeOfBytes(c.size), fit: fitOf(c.fits, c.usable), seconds: c.waitSeconds ?? null, timed: true,
        needGb: c.needsGb, engine: true, hand: false, installed: !!(c.here && engineHere), why: engineOn ? null : 'engine-off', licence: `${c.name}: ${c.licence}, by ${c.publisher}; llama.cpp ${PINS.engine.release}: ${PINS.engine.licence}`,
        source: `https://huggingface.co/${PINS.models.list.find(m => m.id === c.id)?.repo || ''}`, read: null });
      const rec = p.recommended ? pins.find(c => c.id === p.recommended) : null;
      const min = pins.filter(c => c.fits && c.usable !== false).sort((a, b) => a.size - b.size)[0] || null;
      row.pick = rec && min && min.id !== rec.id ? { min: asPick(min), rec: asPick(rec) } : rec ? { only: asPick(rec) }
        : pins.length ? { none: true, smallest: asPick([...pins].sort((a, b) => a.size - b.size)[0]) } : { empty: true };
      row.covered = coverOf(n.covers);
      row.state = answers;
    } else if (n.parts) {
      row.parts = n.parts.map(pt => {
        const all = picksOf(pt.kinds); const here = all.find(x => x.installed);
        // "Text and PDF" is Ready only while the Files module that reads them is on; File search draws no state (not checked)
        const state = pt.readyWith ? (filesOn === true ? { word: 'Ready', at: null, said: 'built in' } : filesOn === false ? { word: 'Off', at: null, said: 'the Files module is off' } : null)
          : id === 'documents' && pt.id === 'scans' ? (here && ollama?.ok && ocrDoor ? { word: 'Ready', at: null, said: here.name + ' on this PC' } : null)
          : null;
        return { id: pt.id, name: pt.name, short: pt.short || pt.name, covered: pt.covers, mark: pt.mark || null, state, pick: pt.kinds ? choose(all) : null };
      });
      row.covered = n.covers || null;
      row.state = id === 'voice' ? { word: 'Not checked', at: null } : null;
    } else if (n.providers) {
      row.providers = n.providers.map(pid => {
        const def = PROVIDERS.providers[pid] || {}; const k = (keys || []).find(x => x.id === pid);
        const saved = (k?.keys || []).filter(x => x.enabled); const usable = saved.filter(x => x.held !== true);
        const good = usable.filter(x => x.ok).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
        // no key passed: the latest Test that FAILED is said as Failed with its day; "Not checked" only when no Test exists
        const bad = good ? null : usable.filter(x => !x.ok && x.at).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
        // held: every saved key is one the door holds while Paid model calls is off (the page says Off, never Ready)
        return { id: pid, name: def.name || pid, offered: offered(pid), mark: KIT.providers[pid]?.mark || null, keys: saved.length, ready: good ? good.at : null, failed: bad ? bad.at : null, held: saved.length > 0 && !usable.length };
      });
      const off = row.providers.filter(x => x.offered); const good = off.filter(x => x.ready).sort((a, b) => (a.ready < b.ready ? 1 : -1))[0];
      row.count = { have: off.filter(x => x.keys > 0).length, of: off.length };
      row.state = good ? { word: 'Ready', at: good.ready, said: 'key tested' } : null;   // none passed: no word; the row's action moves it on
    } else if (id === 'research') {
      row.covered = n.covers;
      row.state = doctor?.at ? { word: doctor.ok ? 'Ready' : 'Failed', at: doctor.at, said: doctor.ok ? 'checked' : 'check failed' } : { word: 'Not checked', at: null };
    } else {
      row.pick = choose(picksOf(n.kinds));
      row.covered = coverOf(n.covers);
      row.state = answers;
    }
    // an Optional need is Off until switched on; stateOn is what it says once the owner switches it on (never "Off" then)
    if (optional) { row.stateOn = row.state; row.state = { word: 'Off', at: null }; }
    rows.push(row);
    // pre-ticked: the Recommended (or the only) pick of the needs the role ticks, where it can be ticked AND the drive can hold
    // it by the footer's rule; else the Minimum when that fits; else nothing
    if (rd.tick.includes(id) && row.pick) {
      const x = [row.pick.rec || row.pick.only, row.pick.min].find(y => tickable(y) && roomFor(y, ticked));
      if (x) ticked.push(x.key);
    }
  }
  const read = data?.checked || loadCategories().checked;
  return { role: R, for: rd.for, rows, ticked, room, fastGb, onGpu: onGpu(hw), read, freeBytes, online, engineHere,
    engineBytes, ollama: !!ollama?.ok };
}

/** The desk's own disk rule for a set of picks (the footer and the pre-tick): their bytes, the engine once with any engine
 *  pick, then 5% spare and at least 512 MB. 0 for nothing. */
export function diskNeed(picks, engineBytes = 0) {
  const total = (picks || []).reduce((n, x) => n + (x.bytes || 0), 0) + ((picks || []).some(x => x.engine) ? engineBytes || 0 : 0);
  return total ? total + Math.max(512 * 1024 ** 2, Math.round(total * 0.05)) : 0;
}

/** Every pick of the kit that can be ticked, by key (for the download action and the tests). */
export function tickables(kit) {
  const out = new Map();
  const add = (pk, title) => { for (const x of [pk?.min, pk?.rec, pk?.only]) if (x?.key && x.fit === 'fits' && !x.installed && !x.why && kit.online) out.set(x.key, { ...x, title }); };
  for (const r of kit.rows) { add(r.pick, r.name); for (const pt of r.parts || []) add(pt.pick, pt.name); }
  return out;
}

/** The words of a kit as the page shows them, for the banned-word check (names of models are data, kept apart). */
export const kitWords = (kit) => JSON.stringify(kit, (k, v) => (['name', 'licence', 'source', 'key'].includes(k) ? undefined : v));
export { BANNED };
