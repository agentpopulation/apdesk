// The desktop guard: pure checks on one step before the helper acts. check(step, state, session) returns
// { ok: true }, { hold, words } (a desktop.hold card) or { stop, reason } (the session ends and the window goes back
// to the owner). It reads refuse.json once and nothing else; it checks, holds and refuses, and never changes a step.
// A hold depends only on the control's name as the system reports it, the verb and the key: never on what the model says.
//
// step:    { verb: 'look'|'end'|'click'|'set'|'type'|'key'|'scroll', control?: { name, role, isPassword?, secure? }, text?, key? }
// state:   the helper's reply state: { handle, pid, exe, orig? (the file name the program was built with), started, class?,
//          title?, focused?: { name, role, isPassword?, secure? }, isPassword?, secure? (system-wide: stops typing only),
//          locked?, unreadable?, treeText? (the names of the latest tree, for the human-check words) }
// session: { binding: { handle, pid, exe, started }, window?, strict? }
import { readFileSync } from 'node:fs';

const R = JSON.parse(readFileSync(new URL('./refuse.json', import.meta.url), 'utf8'));

const ACTS = new Set(['click', 'set', 'type', 'key', 'scroll']);
const VERBS = new Set(['look', 'end', ...ACTS]);
const SIGN_IN = 'Your turn: sign in, then press Continue.';
const LINES = {
  moved: 'The window changed. Back to you.',
  human: 'Your turn: a human check is on screen.',
  locked: 'The screen locked. The session ended.',
  unreadable: 'This window can\'t be read. Back to you.',
  key: 'That key stays with you.',
  clipboard: 'The clipboard stays with you.',
  verb: 'Back to you.',
};

const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[‘’ʼ]/g, '\'').replace(/\s+/g, ' ').trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Scripts written without spaces match inside a name; the others match as whole words.
const NOSPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const matcher = (list) => {
  const parts = list.map((w) => norm(w)).filter(Boolean)
    .map((w) => NOSPACE.test(w) ? esc(w) : `(?<![\\p{L}\\p{N}\\p{M}])${esc(w)}(?![\\p{L}\\p{N}\\p{M}])`);
  return parts.length ? new RegExp(parts.join('|'), 'u') : /(?!)/;
};

const FIELD = matcher(R.fieldWords);
const HUMAN = matcher(R.humanWords);
const HOLD = matcher(Object.values(R.holdNames).flat());
const CLIPBOARD = matcher(R.clipboard);
const GROUPS = R.groups.map((g) => ({
  ...g,
  exe: new Set((g.exe || []).map(norm)),
  // a name under appWords also matches as a whole word inside a macOS app name ("Firefox Nightly" for firefox); a name
  // under apps is a macOS app name only ("dia" is a browser there and a diagram editor on Windows)
  appWords: matcher(g.appWords || []),
  apps: new Set((g.apps || []).map(norm)),
  exeContains: (g.exeContains || []).map(norm),
  titles: (g.titles || []).map((t) => new RegExp(`^${esc(norm(t))}(?![\\p{L}\\p{N}])`, 'u')),
  rules: (g.rules || []).map((r) => ({ exe: r.exe && new Set(r.exe.map(norm)), cls: r.class && new Set(r.class.map(norm)), title: r.titleWords && matcher(r.titleWords) })),
}));
const K = R.keys;
const PASS = new Set(K.pass);
const NEVER = new Set([...K.paste, ...K.never]);   // the clipboard keys and the keys that open a launcher or switch programs
const NAMED = new Set([...K.pass, 'enter', 'delete', 'insert', 'space']);

// The program's names: its file name without .exe, the file name it was built with (orig, so a renamed copy is still
// known), and on macOS each .app name in its path.
function names(exe, orig) {
  const segs = String(exe || '').split(/[\\/]/).filter(Boolean);
  const out = new Set();
  if (orig) out.add(norm(orig).replace(/\.exe$/, ''));
  if (segs.length) out.add(norm(segs.at(-1)).replace(/\.exe$/, ''));
  for (const s of segs) if (/\.app$/i.test(s)) out.add(norm(s.slice(0, -4)));
  return out;
}
const appNames = (exe) => String(exe || '').split(/[\\/]/).filter((s) => /\.app$/i.test(s)).map((s) => norm(s.slice(0, -4)));

// The refused group a window belongs to, or null. check() uses it before any step.
export function refusedProgram(state) {
  if (!state) return null;
  const progs = names(state.exe, state.orig);   // Windows: a Store app's window belongs to ApplicationFrameHost (refused)
  const apps = appNames(state.exe);
  const cls = norm(state.class);
  const title = norm(state.title);
  // a name in any group first, so a program keeps its own group's line when a class rule of another group also fits
  for (const g of GROUPS) {
    if ([...progs].some((p) => g.exe.has(p) || g.exeContains.some((c) => p.includes(c))) || apps.some((a) => g.apps.has(a) || g.appWords.test(a))) return g;
  }
  for (const g of GROUPS) {
    if (title && g.titles.some((t) => t.test(title))) return g;
    if (g.ownPid && state.pid != null && Number(state.pid) === process.pid) return g;
    for (const r of g.rules) {
      if (r.exe && ![...progs].some((p) => r.exe.has(p))) continue;
      if (r.cls && !r.cls.has(cls)) continue;
      if (r.title && !r.title.test(title)) continue;
      return g;
    }
  }
  return null;
}

const secret = (el) => !!el && (el.isPassword === true || el.secure === true || norm(el.role) === 'axsecuretextfield');
const stop = (code, reason = LINES[code]) => ({ stop: code, reason });
const cap = (s) => (s.length === 1 ? s.toUpperCase() : s[0].toUpperCase() + s.slice(1));

// A key name such as "Ctrl+S", "Enter" or "Cmd+V": { mods: Set, key, label } or null when it is no key the desk knows.
function parseKey(raw) {
  const parts = norm(raw).replace(/\s*\+\s*/g, '+').split('+').filter(Boolean);
  if (!parts.length) return null;
  const mods = new Set();
  let key = '';
  for (const [i, p] of parts.entries()) {
    const m = K.modifiers[p];
    if (m && (i < parts.length - 1 || m === 'win')) mods.add(m);
    else if (i < parts.length - 1) return null;   // only modifiers come before the key: "Enter+Tab" is no key
    else key = K.names[p] || p;
  }
  if (key && !(NAMED.has(key) || /^f([1-9]|1[0-9]|2[0-4])$/.test(key) || [...key].length === 1)) return null;
  return { mods, key, label: [...mods, key].filter(Boolean).map(cap).join('+') };
}
/** A key's label for step records and cards ("Tab", "Ctrl+S"), or '' when it is no key the desk knows. */
export const keyLabel = (raw) => parseKey(raw)?.label || '';

export function check(step, state, session) {
  const verb = step?.verb;
  if (!VERBS.has(verb)) return stop('verb');
  if (!state || state.unreadable) return stop('unreadable');
  if (state.locked) return stop('locked');

  const b = session?.binding;
  if (!b || ['handle', 'pid', 'exe', 'started'].some((k) => b[k] == null || String(b[k]) !== String(state[k]))) return stop('moved');

  const g = refusedProgram(state);
  if (g) return { stop: 'refused', reason: g.words, group: g.id };

  const control = step.control;
  if (HUMAN.test(norm(state.title)) || HUMAN.test(norm(state.treeText)) || HUMAN.test(norm(control?.name))) return stop('human');

  const typing = verb === 'type' || verb === 'set';
  // secure input is system-wide on a Mac (another app can turn it on), so it stops typing only
  if (state.isPassword === true || norm(state.role) === 'axsecuretextfield' || (typing && state.secure === true) || secret(state.focused) || secret(control)
    || (typing && FIELD.test(norm(control?.name)))) return stop('password', SIGN_IN);

  if (!ACTS.has(verb)) return { ok: true };
  if (verb !== 'key' && !control) return stop('unreadable');

  const name = String(control?.name ?? '');
  const text = typing ? String(step.text ?? '') : '';
  const chars = [...text].length;
  const hold = (words) => ({ hold: { window: String(session.window ?? [...names(b.exe)][0] ?? ''), control: name, verb, chars }, words });

  if (verb === 'key') {
    const k = parseKey(step.key ?? step.text);
    if (!k || !k.key && !k.mods.has('win')) return stop('key');
    if (k.mods.has('win') || k.mods.size > 1 || NEVER.has([...k.mods, k.key].join('+'))) return stop('key');
    // a single character is typed text, not a key; with a modifier the helpers press letters and digits only
    if ([...k.key].length === 1 && (!k.mods.size || !/^[a-z0-9]$/.test(k.key))) return stop('key');
    if (k.mods.size || !PASS.has(k.key) || session.strict) return hold(name ? `Press ${k.label} in ${name}` : `Press ${k.label}`);
    return { ok: true };
  }

  if (verb === 'click' && CLIPBOARD.test(norm(name))) return stop('clipboard');   // a click on paste, copy or cut reaches the clipboard
  const words = verb === 'click' ? `Click ${name}` : verb === 'scroll' ? `Scroll ${name}` : `Type ${chars} characters in ${name}`;
  if (verb !== 'scroll' && HOLD.test(norm(name))) return hold(words);
  // A line break, a tab or another control character in typed text can press a button or move to another field.
  if (typing && /[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(text)) return hold(words);
  // text that can send data out by itself once it is in a cell: a formula or a web address
  if (typing && (/^\s*[=@]/.test(text) || (/^\s*[+-]/.test(text) && !/^\s*[+-][\d\s.,]*$/.test(text)) || text.includes('://'))) return hold(words);
  if (session.strict) return hold(words);
  return { ok: true };
}
