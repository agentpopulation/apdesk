// "Write the rest with a model": the prompt a chosen model gets (the kit's guide and contract, the form, the starter's
// files) and the reading of what it sends back. The model's files are data: only plain module file names are taken,
// the kit's test host stays the kit's own, and the result goes through the same check and Admin approval as any module.
// "Write it with a model" (a skill, a personality, standing instructions): the prompt, the reading of the draft, and the
// three lists of models the build step suggests (the Coding kind's build picks in models/categories.json), joined with this PC and this desk.
import { HIDDEN_CHARS } from '../../app/core/module-check/files.mjs';
import { loadCategories, joinFit } from '../models/categories.js';
import { answerWait } from '../models/hardware.js';
import { PAID_CALLS_OFF } from '../../app/core/model-door.js';
import providersFile from '../../app/core/providers.json' with { type: 'json' };

export const MAX_FILE = 200 * 1024;
const NAME_OK = /^(module\.json|server\.js|ui\.js|style\.css|README\.md|[a-z0-9-]+\.test\.js|lib\/[a-z0-9-]+\.js)$/;

/** The messages for the model. guide and contract are the kit's own GUIDE.md and CONTRACT.md. */
export function buildPrompt({ form, starter, guide, contract }) {
  const files = Object.entries(starter.files).filter(([n]) => n !== 'testhost.js').map(([n, t]) => `=== FILE: ${n} ===\n${t}\n=== END FILE ===`).join('\n\n');
  const system = [
    'You write a module for AP Desk, a local desktop of agents. Follow the contract and the guide below exactly: they are the rules.',
    'You are given a working starter module. Finish it so that it does what the owner\'s form asks. Keep its id, number, page and table names.',
    'Keep the "short" field in module.json: one plain line of at most 10 words that says what the person gets. If the module sends anything off this PC, keep or write "sendsOut": { "line": at most 6 words, "kind": "leaves" or "asks", "items": what goes where }.',
    'Answer with the complete files you changed or added, each one as:',
    '=== FILE: <name> ===',
    '<the whole file>',
    '=== END FILE ===',
    'Allowed names: module.json, server.js, ui.js, style.css, README.md, <id>.test.js and lib/<name>.js. Do not send testhost.js. Write nothing outside those blocks except at most three short lines saying what you changed.',
    '',
    '# CONTRACT.md', contract, '', '# GUIDE.md', guide,
  ].join('\n');
  const user = [
    'The owner\'s form:',
    `- What it is for: ${form.purpose}`,
    `- The name of its page: ${form.page}`,
    `- What it keeps: ${form.keeps}`,
    `- The tools it gives the agents: ${form.tools.length ? form.tools.join('; ') : 'none'}`,
    `- What leaves the PC: ${form.hosts.length ? form.hosts.join(', ') : 'nothing'}`,
    '',
    'The starter module:',
    files,
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

/** Read the model's answer. -> { files: { name: text }, skipped: [plain reasons], note } */
export function readAnswer(text) {
  const files = {}; const skipped = [];
  const re = /^=== FILE: ([^\n=]+?) ===\n([\s\S]*?)\n=== END FILE ===$/gm; let k;
  const s = String(text || '').replace(/\r\n/g, '\n');
  while ((k = re.exec(s))) {
    const name = k[1].trim(); let body = k[2];
    // a model often wraps a file in a code fence inside the block
    const fence = /^```[a-z]*\n([\s\S]*?)\n```\s*$/.exec(body); if (fence) body = fence[1];
    if (name === 'testhost.js') { skipped.push('testhost.js was left as the kit\'s own copy.'); continue; }
    if (!NAME_OK.test(name)) { skipped.push(`A file named "${name.slice(0, 60)}" was left out: a module holds only plain module files.`); continue; }
    if (body.length > MAX_FILE) { skipped.push(`${name} was left out: it is larger than ${MAX_FILE / 1024} KB.`); continue; }
    files[name] = body.endsWith('\n') ? body : body + '\n';
  }
  const note = s.replace(re, '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3).join(' ').slice(0, 400);
  return { files, skipped, note };
}

/** What changed from the starter, in plain lines: "server.js: changed (120 lines, was 60)", "lib/x.js: added". */
export function changes(before, after) {
  const out = [];
  const lines = (t) => String(t).split('\n').length - (String(t).endsWith('\n') ? 1 : 0);
  for (const [n, t] of Object.entries(after)) {
    if (!(n in before)) out.push(`${n}: added (${lines(t)} lines)`);
    else if (before[n] !== t) out.push(`${n}: changed (${lines(t)} lines, was ${lines(before[n])})`);
  }
  for (const n of Object.keys(before)) if (!(n in after)) out.push(`${n}: as in the starter`);
  return out.length ? out : ['Nothing changed: the model sent back no file the desk could use.'];
}

/** The cost line for a model the owner may pick: free, or not known. Never a guessed amount. */
export function costWords(entry) {
  if (['router', 'ollama', 'llama'].includes(entry.provider) || /^lan:/.test(entry.provider)) return 'free';
  if (entry.provider === 'openrouter' && /(:free$|^openrouter\/free$)/.test(String(entry.model || ''))) return 'free';   // OpenRouter lists these as free
  return 'cost not known: it depends on your account with that provider. Your paid switch and spend limits apply.';
}

// ---------- "Write it with a model": a draft the owner reads, edits and saves himself
/** The most each draft field holds: the same limits as the Agents routes that save it. */
export const DRAFT_LIMITS = Object.freeze({ title: 80, description: 160, body: 4000, personality: 600, instructions: 4000 });
export const DRAFT_KINDS = ['skill', 'personality', 'instructions'];
const HIDDEN_G = new RegExp(HIDDEN_CHARS.source, 'gu');
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
// what HIDDEN_CHARS lets through and can still hide text: variation selectors (bytes after a visible letter), line and
// paragraph separators, the braille blank
const INVISIBLE = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u2028\u2029\u2800]/gu;

const TASK = {
  skill: ['You write a skill for an agent: short steps it follows when an ask fits. The agent only reads it; it never runs.',
    'Plain words. Never ask the agent to send keys, passwords or files anywhere.',
    'Answer in exactly this form and nothing else:', 'Title: <a name, at most 80 characters>', 'When to use it: <one line, at most 160 characters>', 'Steps:', '<numbered steps, at most 4000 characters>'],
  personality: ['You write how an agent talks: its manner and tone, in at most 600 characters, plain words, no list.', 'Answer with that text only.'],
  instructions: ['You write an agent\'s standing instructions: what it always does, in at most 4000 characters, plain words.', 'Answer with that text only.'],
};
const skillText = (c) => c && typeof c === 'object' ? [c.title && `Title: ${c.title}`, c.description && `When to use it: ${c.description}`, c.body && `Steps:\n${c.body}`].filter(Boolean).join('\n') : String(c || '');
/** The messages for a draft: what to write, the owner's ask and the text there is now. */
export function draftPrompt({ what, ask, current }) {
  const now = what === 'skill' ? skillText(current) : String(current || '').trim();
  return [{ role: 'system', content: TASK[what].join('\n') }, { role: 'user', content: `What the owner wants: ${ask}` + (now ? `\n\nThe text now:\n${now}` : '') }];
}

/** Read the model's draft: hidden and control characters out, a wrapping code fence off, each field cut at its limit.
 *  skill -> { title, description, body, hiddenRemoved, cut }; personality, instructions -> { text, hiddenRemoved, cut }. */
export function readDraft(what, answer) {
  if (!DRAFT_KINDS.includes(what)) throw new Error('A draft is a skill, a personality or standing instructions.');
  let hiddenRemoved = 0; const gone = () => { hiddenRemoved++; return ''; };
  let t = String(answer ?? '').replace(/\r\n?/g, '\n').replace(HIDDEN_G, gone).replace(INVISIBLE, gone).replace(CTRL, gone).trim();
  const fence = /^```[\w-]*\n([\s\S]*?)\n```$/.exec(t); if (fence) t = fence[1].trim();
  let cut = false; const cap = (v, n) => { v = String(v || '').trim(); if (v.length > n) { cut = true; v = v.slice(0, n).trimEnd(); } return v; };
  if (what !== 'skill') { const text = cap(t, DRAFT_LIMITS[what]); return { text, hiddenRemoved, cut }; }
  const title = /^\s*(?:#+\s*)?title:\s*(.*)$/im.exec(t)?.[1] || '';
  const description = /^\s*when to use it:\s*(.*)$/im.exec(t)?.[1] || '';
  const steps = /^\s*steps:\s*$/im.exec(t);
  const body = steps ? t.slice(steps.index + steps[0].length) : t.split('\n').filter((l) => !/^\s*(?:#+\s*)?(title|when to use it):/i.test(l)).join('\n');
  return { title: cap(title, DRAFT_LIMITS.title), description: cap(description, DRAFT_LIMITS.description), body: cap(body, DRAFT_LIMITS.body), hiddenRemoved, cut };
}

/** The size class of a model on this PC, from its download (models/hardware.js: 8 GB and 16 GB PCs with no graphics card). */
export const sizeClass = (gb) => (Number(gb) <= 4.17 ? 'small' : Number(gb) <= 8.35 ? 'medium' : 'large');
/** The writer's picks: the Coding kind's build picks, from the same checked file as Downloads (one list, one price per model). */
const buildList = (log) => { const c = loadCategories(log).categories.find((x) => x.id === 'coding');
  return { checked: null, categories: c ? [{ ...c, local: c.local.filter((p) => p.build === true), online: c.online.filter((p) => p.build === true) }] : [] }; };
const norm = (tag) => (String(tag).includes(':') ? String(tag) : tag + ':latest');
const NOT_CHAT = /embed|bge|minilm|nomic/i;
export const NEEDS_KEY = 'Needs a key: add one in Models';
export const NOT_INSTALLED = 'Download it in Models › Downloads › Coding › Build first';
export const FREE_UNMARKED = 'Paid model calls are off. Mark the key Free tier in Models if it is on a free plan.';
export const COST_UNKNOWN = 'Cost not known: it depends on your account';
export const PAID_HELD = `${PAID_CALLS_OFF[0].toUpperCase()}${PAID_CALLS_OFF.slice(1)}. Switch them on in Settings › Payments.`;

/** The three lists for the picker: this PC (each pick with its size class, fit and wait from joinFit, then the installed
 *  models not on the list), online free and online paid (prices in minor units of the owner's currency). Each entry says
 *  whether it can be picked now and, when not, why in plain words. Offline: this PC only. Nothing is downloaded here. */
export async function writerModels(ctx) {
  const online = ctx.settings.get('online') !== false; const paidOn = ctx.settings.get('spend.paidModels') === true;
  let act = []; try { act = await ctx.model.active(); } catch {}
  const oll = act.find((a) => a.provider === 'ollama'); const installed = oll?.ok ? (oll.models || []) : [];
  let hw = null; try { hw = (await ctx.modules.api('models')?.hardware?.()) || null; } catch {}
  const rates = providersFile.usdRates || {}; const want = ctx.settings.get('currency');
  const currency = rates[want] ? want : 'USD'; const rate = rates[currency] || 1;
  const list = joinFit(buildList((...a) => ctx.log?.(...a)), { budgetGb: hw?.budgetGb ?? null, installed, rate, wait: hw ? (gb, moe) => answerWait(gb, hw, moe ? { moe } : undefined) : null });
  const picks = list.categories.flatMap((c) => c.local); const online2 = list.categories.flatMap((c) => c.online);
  const said = (p) => ({ maker: p.maker || null, said: p.said, note: p.note || null, licence: p.licence || null, source: p.source, listed: p.checked });
  const local = picks.map((p) => ({ provider: 'ollama', model: p.tag, size: sizeClass(p.gb), gb: p.gb, ...said(p), fits: p.fits, usable: p.usable, waitS: p.waitS, waitLine: p.waitLine,
    installed: p.installed, pick: p.installed, why: p.installed ? null : NOT_INSTALLED }));
  const listed = new Set(picks.map((p) => norm(p.tag)));
  for (const a of act.filter((x) => (x.provider === 'ollama' || x.provider === 'llama') && x.ok)) {
    for (const m of a.models || []) if (!NOT_CHAT.test(m) && !(a.provider === 'ollama' && listed.has(norm(m)))) local.push({ provider: a.provider, model: m, size: null, listed: null, installed: true, pick: true, why: null });
  }
  const keyed = new Set(act.filter((a) => a.kind === 'keyed' && a.ok).map((a) => a.provider));
  // free as the model door counts it: OpenRouter's own ":free" models, or a free-plan provider whose every key in use the
  // owner marked Free tier in Models; any other key on a free plan may be billed, so its cost is not known
  let keys = {}; try { keys = ctx.model.keys?.list?.() || {}; } catch {}
  const doorFree = (p) => (p.provider === 'openrouter' ? /:free$/.test(p.model) : (() => { const on = (keys[p.provider] || []).filter((k) => k.enabled !== false); return on.length > 0 && on.every((k) => k.meta?.tier === 'free'); })());
  const remote = (p) => {
    const free = !!p.free && doorFree(p); const unknown = !!p.free && !free;
    return { provider: p.provider, providerName: p.providerName || p.provider, model: p.model, free, ...said(p), price: p.price || null, ...(unknown ? { costNote: COST_UNKNOWN } : {}),
      ...(!keyed.has(p.provider) ? { pick: false, why: NEEDS_KEY } : unknown && !paidOn ? { pick: false, why: FREE_UNMARKED } : !p.free && !paidOn ? { pick: false, why: PAID_HELD } : { pick: true, why: null }) };
  };
  // what the desk default may do when nothing is picked, from the desk's own state
  const noPick = !online ? { text: 'No model picked: the desk default on this PC writes it.', warn: false }
    : paidOn ? { text: 'No model picked: the desk default writes it; it may be online and may cost money.', warn: true }
      : { text: 'No model picked: the desk default writes it, and it may be online.', warn: true };
  return { online, paidOn, currency, rate, noPick, hardware: hw ? { budgetGb: hw.budgetGb ?? null, line: hw.line || null } : null, local,
    free: online ? online2.filter((p) => p.free).map(remote) : [], paid: online ? online2.filter((p) => !p.free).map(remote) : [] };
}
