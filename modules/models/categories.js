// Downloads by category: loads categories.json, drops any pick that breaks the rules (with a log line), and joins in what
// this PC can hold, whether the desk can fetch it, and prices in the owner's currency. No pick here was tried on this desk.
import fs from 'node:fs';
import { fitsGb, workingGb } from './hardware.js';
import { UNSAFE_NAME } from './catalog.js';
import PINS from './local-engine.json' with { type: 'json' };
import { ICONS } from '../../app/ui/icons.js';
/** The files the desk's own engine (llama.cpp) can fetch: a pick's "engine" names one. A file not pinned there stays link-only. */
const ENGINE_IDS = new Set(PINS.models.list.map(m => m.id));
const PIN = new Map(PINS.models.list.map(m => [m.id, m]));

export const USES = ['works', 'after-build', 'download-only', 'link-only'];
/** Words the desk never prints about a model without a test of its own. */
export const BANNED = /\b(best|fastest|verified|leading|sota|state[- ]of[- ]the[- ]art)\b/i;
/** The same name rule as the Ollama pull: letters, digits and . - _ / : only. */
export const TAG_RULE = /^[\w.\-/:]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The kinds grid's three groups (a category's "group"). */
export const GROUPS = ['words', 'read', 'make'];
/** The closed list of marks a pick may carry in its "flags" field (SIGNALS 4.1, plus the three REWRITE rows 392, 428 and 439
 *  ask for and the under-18 line of a usage policy), each with the statement that must be in the pick's own "said" or "note"
 *  before it may carry it. For showing only: nothing that picks, routes or downloads a model reads them. */
export const MARKS = Object.freeze({
  older: /\ban older model\b|\btwo years old\b/i,
  'strong-gpu': /\bneeds\b.*?\ba strong graphics card\b/i,
  'thinking-always-on': /\bthinking cannot be switched off\b/i,
  'not-multistep': /\bnot for complex multi-step\b/i,
  'reindex-on-change': /\bindexed again\b/i,
  'separate-program': /\bneeds\b.*?\b(?:a separate program|its own program|ComfyUI|Python|the transcribe\.cpp program|a Kokoro program)|\bfor Python \(Transformers\) only\b|\bbuild \S+ own llama\.cpp branch\b/i,
  'personal-use-only': /\bpersonal use only\b/i,
  'apple-silicon-only': /\bneeds a Mac with Apple silicon\b/i,
  'macos-only': /\bruns it on macOS only\b/i,
  'not-used-yet': /\bnot connected to the \w+ module yet|\bnothing on the desk plays it yet|\bdoes not (?:play|show) \w+ from (?:chat models|a model) yet|\bsends no audio to chat models yet|\bno sound-effect step yet|\bcannot show or keep video from a model yet/i,
  'not-run-here': /\bthe desk does not run it\b/i,
  'licence-limits-business': /\bbusinesses need a paid licence\b/i,
  'licence-check': /\bRead (?:its|the) licence before\b/i,
  'licence-not-read': /\blicence not (?:confirmed|read)\b/i,
  'llama-cpp-not-stated': /\bdoes not say the standard llama\.cpp runs it\b/i,
  'adults-only': /\bnot intended for people under 18\b/i,
});
/** A licence field that itself limits business use (a "NC" Creative Commons licence, a non-commercial licence). */
const LICENCE_NC = /\bBY-NC\b|\bnon-?commercial licen[cs]e\b/i;
/** Words just before a match that undo it ("does not need a ...", "never needs", "no longer runs it"). */
const UNDONE = /\b(?:not|no|never|without|cannot)\s+(?:[\w'-]+\s+){0,2}$|n't\s+(?:[\w'-]+\s+){0,2}$/i;
/** Whether a pick's own words state a mark: one of its sentences, not a question, with nothing just before the match that
 *  undoes it. "personal-use-only" may also stand on the pick's own licence (commercial: false, or a non-commercial licence). */
export function marked(p, id) {
  const re = MARKS[id]; if (!re || !p) return false;
  if (id === 'personal-use-only' && (p.commercial === false || LICENCE_NC.test(String(p.licence || '')))) return true;
  const sentences = [p.said, p.note].filter(Boolean).join(' ').split(/(?<=[.!?])\s+/);
  return sentences.some(s => { if (/\?\s*$/.test(s)) return false; const m = re.exec(s); return !!m && !UNDONE.test(s.slice(0, m.index)); });
}
const isDay = (s) => DATE.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const FILE = new URL('./categories.json', import.meta.url);

function problem(p) {
  if (!p || typeof p !== 'object') return 'not a pick';
  if (!/^https:\/\/[^\s]+$/.test(String(p.source || ''))) return 'no source address';
  if (!USES.includes(p.use)) return 'no use (works, after-build, download-only or link-only)';
  if (!DATE.test(String(p.checked || ''))) return 'no date checked';
  if (!p.said) return 'none of the maker\'s words';
  const words = [p.said, p.note, p.maker, p.licence].filter(Boolean).join(' ');
  if (BANNED.test(words)) return `a word the desk does not use ("${words.match(BANNED)[0]}")`;
  if (/\$/.test(words)) return 'a dollar amount in its words';
  if (p.kind === 'ollama' && (!TAG_RULE.test(String(p.tag || '')) || UNSAFE_NAME.test(p.tag))) return 'a tag that fails the download name rule';
  if (p.priceUsd && !Object.values(p.priceUsd).every(v => typeof v === 'string' || (Number.isFinite(v) && v >= 0))) return 'a price that is not a number';
  return null;
}
/** The showing-only fields of a pick (flags, byHand, plan, tried): a wrong one is dropped from the pick and logged; the pick
 *  stays, because nothing that is only shown may decide what the desk offers. Returns the reason per dropped field. */
function fieldFix(p) {
  const out = {};
  if (p.flags !== undefined) {
    if (!Array.isArray(p.flags)) out.flags = 'marks that are not a list';
    else { const bad = p.flags.find(f => !Object.hasOwn(MARKS, f)); const unsaid = p.flags.find(f => Object.hasOwn(MARKS, f) && !marked(p, f));
      if (bad !== undefined) out.flags = `a mark outside the list ("${bad}")`; else if (unsaid !== undefined) out.flags = `a mark its own words do not say ("${unsaid}")`; }
  }
  // by hand: the desk uses it but cannot fetch it; an Ollama tag or a file its own engine pins it fetches itself
  if (p.byHand !== undefined && (p.byHand !== true || p.kind === 'ollama' || p.engine || p.family)) out.byHand = 'by hand, but the desk fetches it';
  if (!p.provider && p.plan !== undefined) out.plan = 'a plan on a pick that runs on this PC';
  else if (p.provider && p.plan !== undefined && p.plan !== (p.free ? 'free' : 'paid')) out.plan = 'a plan that is not its price ("free" or "paid")';
  if (p.tried !== undefined && p.tried !== null && !(isDay(p.tried?.on) && p.tried?.how)) out.tried = 'tried is not null or a dated test';
  // build: one of the picks the writer (Store › Write it with a model) suggests; buildOnly: shown in Downloads behind the Build chip only
  if (p.build !== undefined && p.build !== true) out.build = 'build is not true';
  if (p.buildOnly !== undefined && (p.buildOnly !== true || p.build !== true)) out.buildOnly = 'buildOnly on a pick that is not a build pick';
  return out;
}
/** A category's display fields (short, group, icon, timed), each checked on its own. A wrong one never removes the kind and its
 *  picks: it falls back (short to the name, no group, the spark icon, no minutes shown) and is logged. */
function catFix(c, icons, log) {
  const out = { ...c }; const say = (why) => log(`categories: ${c?.id}: ${why}`);
  if (!c?.short || String(c.short).trim().split(/\s+/).length > 2 || BANNED.test(c.short)) { say(`no short name of 1 or 2 plain words ("${c?.short}"), so its name`); out.short = c?.name ?? null; }
  if (!GROUPS.includes(c?.group)) { say(`no group (${GROUPS.join(', ')}), so none`); out.group = null; }
  if (!c?.icon || !Object.hasOwn(ICONS, c.icon) || icons.has(c.icon)) { say(`an icon that does not exist or another kind has ("${c?.icon}"), so the spark`); out.icon = 'spark'; }
  else icons.add(c.icon);
  if (typeof c?.timed !== 'boolean') { say('timed is not true or false, so no minutes are shown'); out.timed = false; }
  return out;
}
const nameOf = (p) => p?.tag || p?.model || [p?.repo, p?.file].filter(Boolean).join(' ') || '?';

/** Keep the picks that pass; each one dropped is logged with its category and why. */
export function check(data, log = () => {}) {
  const icons = new Set();
  const categories = (data?.categories || []).map(c => catFix(c, icons, log)).map(c => {
    const keep = (side) => (c[side] || []).filter(p => { const why = problem(p); if (why) log(`categories: dropped ${c.id} ${side} pick ${nameOf(p)}: ${why}`); return !why; })
      .map(p => { const bad = fieldFix(p); if (!Object.keys(bad).length) return p; const q = { ...p };
        for (const [k, why] of Object.entries(bad)) { delete q[k]; log(`categories: ${c.id} ${side} pick ${nameOf(p)}: kept without its ${k}: ${why}`); } return q; });
    return { ...c, local: keep('local'), online: keep('online') };
  });
  return { checked: data?.checked || null, categories };
}

let cached = null;
/** The shipped file, checked once per run. */
export function loadCategories(log = () => {}) {
  if (!cached) cached = check(JSON.parse(fs.readFileSync(FILE, 'utf8')), log);
  return cached;
}

const norm = (tag) => String(tag || '').includes(':') ? String(tag) : String(tag) + ':latest';
const minor = (usd, rate) => Math.round(Number(usd) * rate * 100);
function price(p, rate) {
  if (!p.priceUsd) return null;
  const u = p.priceUsd; const out = {};
  if (u.in != null) out.inMinor = minor(u.in, rate);
  if (u.out != null) out.outMinor = minor(u.out, rate);
  if (u.each != null) { out.eachMinor = minor(u.each, rate); out.per = u.per || 'use'; }
  return out;
}

/** The memory a pick needs while it runs, in GB to one decimal: a pin of the desk's own engine says it (needsGb); any other
 *  pick needs its download size and 15% more (the same allowance as hardware.js fitsGb). Your kit shows the same number. */
export const needGbOf = (p, pin = null) => pin?.needsGb != null ? Math.round(pin.needsGb * 10) / 10 : p?.gb == null ? null : Math.round(Number(p.gb) * 1.15 * 10) / 10;
/** What this PC and this desk make of each pick: fits, installed, the use today and whether a Download button is right.
 *  wait: (gb, moe) => { usable, line }, the expected wait per answer on this PC (hardware.js answerWait). A pick from the
 *  built-in engine whose pin is a mixture-of-experts model (activeB, totalB) is timed by the share that works for each word. */
export function joinFit(data, { budgetGb = null, ocrDoor = false, installed = [], rate = 1, wait = null, platform } = {}) {
  // a pick whose own words say it runs on macOS only (its "macos-only" mark) gets no download button on another system; with
  // no system given (Your kit) nothing changes. For showing only: the download route itself is the same.
  const otherSystem = (p) => platform !== undefined && platform !== 'darwin' && (p.flags || []).includes('macos-only');
  const have = new Set([...installed].map(norm));
  const lost = (p) => p.engine && !ENGINE_IDS.has(p.engine);
  const use = (p) => lost(p) && p.kind !== 'ollama' ? 'link-only' : p.needs === 'ocr' && !ocrDoor && p.use === 'works' ? 'after-build' : p.use;
  return {
    checked: data.checked,
    categories: data.categories.map(c => ({
      ...c,
      local: c.local.map(p => {
        // a pick that does not run on this system has no fit and no wait here (it is not "slow": it does not run); one that is
        // too big anyway stays too big
        const away = otherSystem(p); const fits0 = p.gb == null || budgetGb == null ? null : fitsGb(p.gb, budgetGb);
        const fits = away && fits0 ? null : fits0;
        const u = use(p); const isIn = p.kind === 'ollama' && have.has(norm(p.tag));
        const engineId = p.engine && !lost(p) ? p.engine : null;
        // the licence is shown, never a reason to hide or refuse a download: the owner decides
        // fitting in memory is not being usable: the expected wait per answer on this PC (wait(gb), from the hardware scan)
        const pin = engineId ? PIN.get(engineId) : null; const moe = pin?.activeB && pin?.totalB ? { activeB: pin.activeB, totalB: pin.totalB } : null;
        const w = fits && typeof wait === 'function' && p.gb != null ? (moe ? wait(workingGb(pin), moe) : wait(p.gb)) : null;
        // waitS: the seconds per answer, for the minutes on the fit sign; none for a kind whose minutes are not shown (timed: false)
        return { ...p, use: u, fits, installed: isIn, usable: w ? w.usable : null, waitLine: w?.line || null, waitS: c.timed === false ? null : w?.seconds ?? null, needGb: needGbOf(p, pin), canDownload: p.kind === 'ollama' && u !== 'link-only' && fits !== false && !isIn && !away,
          engineId, canEngine: !!engineId && u !== 'link-only' && fits !== false };
      }),
      online: c.online.map(p => ({ ...p, use: use(p), price: price(p, rate) })),
    })),
  };
}
