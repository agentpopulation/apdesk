// An agent as a file to share: its name, role, manner, instructions, the skills it uses (by name), the tools it may use, its
// model preference by purpose and its schedules (always paused). Never a key, a chat, a memory, a login, a phone number or a
// mail address. The same cleaning runs on the way out (export) and on the way in (import), so a file made by hand or changed
// after it left is held to the same rule. Pure: no desk state here.
import { RULES } from '../../app/core/module-check/skill.mjs';

export const FORMAT = 'apdesk-agent';
export const VERSION = 1;
const FIELDS = ['format', 'version', 'name', 'role', 'personality', 'instructions', 'skills', 'tools', 'models', 'schedules'];
const PURPOSES = ['main', 'fallback'];
const MAX_FILE = 64 * 1024;

// what a field name says it holds: a key, a login or a way to reach a person
const SECRET_FIELD = /key|token|secret|pass(word|wd|code)?|auth|cookie|session|login|credential|bearer|otp|pin\b|phone|mobile|whatsapp|e-?mail|mail\b|address|chat|memor|history/i;
// what a value looks like: a key, a password said out loud, a mail address, a phone number
const IN_TEXT = [
  ['a key', /\b(?:sk|pk|rk|ghp|gho|github_pat|xox[bpas]|AIza|AKIA|ya29|hf)[-_A-Za-z0-9]{8,}/g],
  ['a key', /\bBearer\s+\S{10,}/gi],
  ['a key', /\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}\b/g],
  ['a password', /\b(?:password|passwd|passcode|api[ -]?key|secret|token|login code|otp)\b\s*(?:is|:|=)\s*\S+/gi],
  // a short password word with a value that holds a digit or a sign ("pw hunter2", "pin 4821"); "pin the note" stays
  ['a password', /\b(?:pw|pwd|pin|password|passwd|passcode)\b\s*(?:is\s+|[:=]\s*)?(?=[^\s.,;]*[\d!@#$%^&*])[^\s,;]+/gi],
  // a login with a user and a password: "login bob / hunter2"
  ['a password', /\blog-?in\s+\S+\s*\/\s*\S+/gi],
  ['a mail address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  // nine digits or more (a date or an amount has fewer)
  ['a phone number', /(?<![\w.])\+?\d[\d ()-]{7,}\d(?!\w|\.\d)/g, (m) => (m.match(/\d/g) || []).length >= 9],
];
const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­؜᠎​-‏‪-‮⁠-⁯﻿]/g;

/** A text value with keys, passwords, mail addresses and phone numbers taken out; `left` gets one line per kind found. */
function cleanText(v, max, where, left) {
  let s = String(v ?? '').replace(HIDDEN, '').slice(0, max);
  for (const [what, re, is] of IN_TEXT) s = s.replace(re, (m) => { if (is && !is(m)) return m; left.add(`${what} in ${where}`); return '(left out)'; });
  return s.trim();
}
const word = (v, max = 80) => String(v ?? '').replace(HIDDEN, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** The cleaned agent and the plain lines for what was left out: { agent, left: [lines] }. Throws a plain sentence when the
 *  file is not an agent file at all. */
export function cleanAgentFile(input) {
  let o = input;
  if (typeof input === 'string') {
    if (input.length > MAX_FILE) throw Object.assign(new Error('That file is too big for an agent file.'), { status: 400 });
    try { o = JSON.parse(input); } catch { throw Object.assign(new Error('That is not an agent file: it could not be read.'), { status: 400 }); }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.format !== FORMAT) throw Object.assign(new Error('That is not an agent file.'), { status: 400 });
  const left = new Set();
  for (const k of Object.keys(o)) if (!FIELDS.includes(k)) left.add(SECRET_FIELD.test(k) ? `the field "${word(k, 40)}", which looked like a key, a login or a contact` : `the field "${word(k, 40)}", which an agent file does not hold`);
  const name = cleanText(o.name, 40, 'the name', left).replace(/\s+/g, ' ');
  if (!name) throw Object.assign(new Error('That agent file has no name.'), { status: 400 });
  const models = {};
  for (const [p, m] of Object.entries(o.models && typeof o.models === 'object' && !Array.isArray(o.models) ? o.models : {})) {
    if (!PURPOSES.includes(p)) { left.add(`the model for "${word(p, 30)}"`); continue; }
    if (!m || typeof m !== 'object') continue;
    for (const k of Object.keys(m)) if (!['provider', 'model'].includes(k)) left.add(`"${word(k, 30)}" in the ${p} model, which looked like a key or a login`);
    const provider = word(m.provider, 40), model = word(m.model, 120);
    if (provider && /^[\w.-]+$/.test(provider)) models[p] = { provider, ...(model && cleanText(model, 120, `the ${p} model`, left) === model ? { model } : {}) };
  }
  const schedules = (Array.isArray(o.schedules) ? o.schedules : []).slice(0, 20).map((s, i) => {
    if (!s || typeof s !== 'object') return null;
    for (const k of Object.keys(s)) if (!['title', 'when', 'prompt', 'kind', 'topics', 'paused'].includes(k)) left.add(`"${word(k, 30)}" in a schedule`);
    const when = word(s.when, 120), prompt = cleanText(s.prompt, 4000, `schedule ${i + 1}`, left);
    if (!when || !prompt) return null;
    return { title: cleanText(s.title, 120, `schedule ${i + 1}`, left), when, prompt, kind: s.kind === 'brief' ? 'brief' : 'prompt', topics: (Array.isArray(s.topics) ? s.topics : []).slice(0, 5).map(t => word(t, 60)).filter(Boolean), paused: true };
  }).filter(Boolean);
  const agent = {
    format: FORMAT, version: VERSION, name,
    role: cleanText(o.role, 200, 'the role', left), personality: cleanText(o.personality, 600, 'the manner', left), instructions: cleanText(o.instructions, 4000, 'the instructions', left),
    skills: [...new Set((Array.isArray(o.skills) ? o.skills : []).slice(0, 50).map(s => word(s)).filter(Boolean))],
    tools: [...new Set((Array.isArray(o.tools) ? o.tools : []).slice(0, 200).map(String).filter(t => /^\w{1,60}$/.test(t)))],
    models, schedules,
  };
  return { agent, left: [...left].map(l => `Left out ${l}.`) };
}

/** The file's text, as it is saved and as the card shows it. */
export const agentFileText = (agent) => JSON.stringify(agent, null, 2) + '\n';

/** What the file's own words ask the agent to do, by the skill check's rules (read-only; the line rule for text spoken to the
 *  agent is left out, because instructions speak to it by design). One plain line per hit. Never blocks, never rewrites. */
export function findingsOf(agent) {
  const out = [];
  const read = (text, where) => {
    const lines = String(text || '').split('\n');
    const hit = new Set();
    lines.forEach((ln, i) => { for (const [what, re] of RULES) if (re.test(ln)) { hit.add(what); out.push(`${where}, line ${i + 1}: ${what}.`); } });
    // a sentence split over lines is read whole too
    const joined = lines.map((l) => l.trim()).join(' ');
    if (lines.length > 1) for (const [what, re] of RULES) if (!hit.has(what) && re.test(joined)) out.push(`${where}, read whole: ${what}.`);
  };
  read(agent?.name, 'The name'); read(agent?.role, 'The role'); read(agent?.instructions, 'The instructions'); read(agent?.personality, 'The manner');
  (agent?.schedules || []).forEach((s, i) => { read(s.title, `Schedule ${i + 1} title`); read(s.prompt, `Schedule ${i + 1}`); });
  return out;
}
