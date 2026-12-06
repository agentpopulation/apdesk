// Downloads by category: loads categories.json, drops any pick that breaks the rules (with a log line), and joins in what
// this PC can hold, whether the desk can fetch it, and prices in the owner's currency. No pick here was tried on this desk.
import fs from 'node:fs';
import { fitsGb, workingGb } from './hardware.js';
import { UNSAFE_NAME } from './catalog.js';
import PINS from './local-engine.json' with { type: 'json' };
/** The files the desk's own engine (llama.cpp) can fetch: a pick's "engine" names one. A file not pinned there stays link-only. */
const ENGINE_IDS = new Set(PINS.models.list.map(m => m.id));
const PIN = new Map(PINS.models.list.map(m => [m.id, m]));

export const USES = ['works', 'after-build', 'download-only', 'link-only'];
/** Words the desk never prints about a model without a test of its own. */
export const BANNED = /\b(best|fastest|verified|leading|sota|state[- ]of[- ]the[- ]art)\b/i;
/** The same name rule as the Ollama pull: letters, digits and . - _ / : only. */
export const TAG_RULE = /^[\w.\-/:]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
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
const nameOf = (p) => p?.tag || p?.model || [p?.repo, p?.file].filter(Boolean).join(' ') || '?';

/** Keep the picks that pass; each one dropped is logged with its category and why. */
export function check(data, log = () => {}) {
  const categories = (data?.categories || []).map(c => {
    const keep = (side) => (c[side] || []).filter(p => { const why = problem(p); if (why) log(`categories: dropped ${c.id} ${side} pick ${nameOf(p)}: ${why}`); return !why; });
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

/** What this PC and this desk make of each pick: fits, installed, the use today and whether a Download button is right.
 *  wait: (gb, moe) => { usable, line }, the expected wait per answer on this PC (hardware.js answerWait). A pick from the
 *  built-in engine whose pin is a mixture-of-experts model (activeB, totalB) is timed by the share that works for each word. */
export function joinFit(data, { budgetGb = null, ocrDoor = false, installed = [], rate = 1, wait = null } = {}) {
  const have = new Set([...installed].map(norm));
  const lost = (p) => p.engine && !ENGINE_IDS.has(p.engine);
  const use = (p) => lost(p) && p.kind !== 'ollama' ? 'link-only' : p.needs === 'ocr' && !ocrDoor && p.use === 'works' ? 'after-build' : p.use;
  return {
    checked: data.checked,
    categories: data.categories.map(c => ({
      ...c,
      local: c.local.map(p => {
        const fits = p.gb == null || budgetGb == null ? null : fitsGb(p.gb, budgetGb);
        const u = use(p); const isIn = p.kind === 'ollama' && have.has(norm(p.tag));
        const engineId = p.engine && !lost(p) ? p.engine : null;
        // the licence is shown, never a reason to hide or refuse a download: the owner decides
        // fitting in memory is not being usable: the expected wait per answer on this PC (wait(gb), from the hardware scan)
        const pin = engineId ? PIN.get(engineId) : null; const moe = pin?.activeB && pin?.totalB ? { activeB: pin.activeB, totalB: pin.totalB } : null;
        const w = fits && typeof wait === 'function' && p.gb != null ? (moe ? wait(workingGb(pin), moe) : wait(p.gb)) : null;
        return { ...p, use: u, fits, installed: isIn, usable: w ? w.usable : null, waitLine: w?.line || null, canDownload: p.kind === 'ollama' && u !== 'link-only' && fits !== false && !isIn,
          engineId, canEngine: !!engineId && u !== 'link-only' && fits !== false };
      }),
      online: c.online.map(p => ({ ...p, use: use(p), price: price(p, rate) })),
    })),
  };
}
