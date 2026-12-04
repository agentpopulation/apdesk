// What the installers show in the console, in the owner's look: the name AP DESK in block letters (top two rows
// saffron, middle two white, bottom two green), short lines on what the desk is, a ruled line, INSTALLING AP DESK, a
// 30-block tricolour bar for each step as it really finishes, a closing panel, and the choices [1] [2] [Q].
// Every line on what the desk is, is read from the program itself (deskFacts): nothing is claimed that the code does
// not say. Colours use the console's own colour codes; without them the same screen shows without colour. The block
// letters need UTF-8; without it the name is drawn in plain ASCII letters. No emoji.
import fs from 'node:fs'; import path from 'node:path';

// The name in plain ASCII, for a console that cannot show the block letters.
export const BANNER = [
  '     _    ____    ____            _    ',
  '    / \\  |  _ \\  |  _ \\  ___  ___| | __',
  '   / _ \\ | |_) | | | | |/ _ \\/ __| |/ /',
  '  / ___ \\|  __/  | |_| |  __/\\__ \\   < ',
  ' /_/   \\_\\_|     |____/ \\___||___/_|\\_\\',
];
// The owner's block letters: rows 1-2 saffron, 3-4 white, 5-6 green.
export const BLOCK = [
  '  \u2588\u2588\u2588\u2588\u2588\u2557 \u2588\u2588\u2588\u2588\u2588\u2588\u2557     \u2588\u2588\u2588\u2588\u2588\u2588\u2557 \u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2557\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2557\u2588\u2588\u2557  \u2588\u2588\u2557',
  ' \u2588\u2588\u2554\u2550\u2550\u2588\u2588\u2557\u2588\u2588\u2554\u2550\u2550\u2588\u2588\u2557    \u2588\u2588\u2554\u2550\u2550\u2588\u2588\u2557\u2588\u2588\u2554\u2550\u2550\u2550\u2550\u255d\u2588\u2588\u2554\u2550\u2550\u2550\u2550\u255d\u2588\u2588\u2551 \u2588\u2588\u2554\u255d',
  ' \u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2551\u2588\u2588\u2588\u2588\u2588\u2588\u2554\u255d    \u2588\u2588\u2551  \u2588\u2588\u2551\u2588\u2588\u2588\u2588\u2588\u2557  \u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2557\u2588\u2588\u2588\u2588\u2588\u2554\u255d ',
  ' \u2588\u2588\u2554\u2550\u2550\u2588\u2588\u2551\u2588\u2588\u2554\u2550\u2550\u2550\u255d     \u2588\u2588\u2551  \u2588\u2588\u2551\u2588\u2588\u2554\u2550\u2550\u255d  \u255a\u2550\u2550\u2550\u2550\u2588\u2588\u2551\u2588\u2588\u2554\u2550\u2588\u2588\u2557 ',
  ' \u2588\u2588\u2551  \u2588\u2588\u2551\u2588\u2588\u2551         \u2588\u2588\u2588\u2588\u2588\u2588\u2554\u255d\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2557\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2551\u2588\u2588\u2551  \u2588\u2588\u2557',
  ' \u255a\u2550\u255d  \u255a\u2550\u255d\u255a\u2550\u255d         \u255a\u2550\u2550\u2550\u2550\u2550\u255d \u255a\u2550\u2550\u2550\u2550\u2550\u2550\u255d\u255a\u2550\u2550\u2550\u2550\u2550\u2550\u255d\u255a\u2550\u255d  \u255a\u2550\u255d',
];
const WIDTH = 78;

// The console's colour codes: saffron, white, green, a dim grey for rules, blue for the address, bold, and reset.
const TRUE = { S: '\x1b[38;2;255;153;51m', W: '\x1b[38;2;255;255;255m', G: '\x1b[38;2;19;136;8m', D: '\x1b[38;2;128;128;128m', A: '\x1b[38;2;80;140;255m', X: '\x1b[38;2;230;70;70m' };
const C256 = { S: '\x1b[38;5;208m', W: '\x1b[38;5;231m', G: '\x1b[38;5;28m', D: '\x1b[38;5;244m', A: '\x1b[38;5;69m', X: '\x1b[38;5;167m' };
const NONE = { S: '', W: '', G: '', D: '', A: '', X: '', B: '', R: '' };

// What this console can show. color: 'true' (24-bit), '256', or false. utf8: the block letters and bar blocks.
// On Windows install.bat sets the UTF-8 code page and says so in APD_UTF8=1; elsewhere the locale names UTF-8. Output
// that is not a console (a test, a log) gets the plain screen.
export function detect({ stream = process.stdout, env = process.env, platform = process.platform } = {}) {
  let color = false;
  if (stream && stream.isTTY && typeof stream.hasColors === 'function' && !env.NO_COLOR) color = stream.hasColors(2 ** 24) ? 'true' : stream.hasColors(256) ? '256' : false;
  const utf8 = !!(stream && stream.isTTY) && (platform === 'win32' ? env.APD_UTF8 === '1' : /utf-?8/i.test(env.LC_ALL || env.LC_CTYPE || env.LANG || ''));
  return { color, utf8 };
}

// The look for one console: colour codes (empty without colour) and the characters it can show.
export function look({ color = false, utf8 = false } = {}) {
  const c = color === 'true' ? { ...TRUE, B: '\x1b[1m', R: '\x1b[0m' } : color === '256' ? { ...C256, B: '\x1b[1m', R: '\x1b[0m' } : NONE;
  return { ...c, utf8, full: utf8 ? '\u2588' : '#', empty: utf8 ? '\u2591' : '.', rule: utf8 ? '\u2500' : '-' };
}

// What the desk is, read from the program: version (package.json), modules (modules/shipped.json and each
// module.json), the team (app/core/agents.js), and the address from the port it is set to use.
export function deskFacts(root, { port = 3445 } = {}) {
  const json = (rel) => { try { return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')); } catch { return null; } };
  const version = ['package.json', 'app/version.json', 'setup/package.json'].map(f => (json(f) || {}).version).find(Boolean) || '';
  const ids = ((json('modules/shipped.json') || {}).entries || []).filter(n => n !== 'shipped.json');
  const modules = { all: 0, on: 0, optional: 0, parked: 0 };
  for (const id of ids) {
    const m = json(`modules/${id}/module.json`); if (!m) continue;
    modules.all++; if (m.kind === 'parked') modules.parked++; else if (m.defaultOn) modules.on++; else modules.optional++;
  }
  let team = []; let hire = 0;
  try {
    const src = fs.readFileSync(path.join(root, 'app', 'core', 'agents.js'), 'utf8');
    const obj = (name) => { const m = new RegExp(`const ${name} = \\{([^}]*)\\}`).exec(src); return m ? [...m[1].matchAll(/:\s*'([^']+)'/g)].map(x => x[1]) : []; };
    const seed = (/export const SEED = \[([\s\S]*?)\n\];/.exec(src) || [, ''])[1].match(/\{ id: '/g) || [];
    team = obj('BUILT_IN').slice(0, seed.length); hire = obj('HIRED').length;
  } catch {}
  return { version, modules, team, hire, port, url: `http://127.0.0.1:${port}/` };
}

const list = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

// The top of every installer: the name, then short true lines on what the desk is. where: 'PC' or 'computer'.
export function intro(facts, st = look(), { where = 'PC' } = {}) {
  const f = facts || {}; const m = f.modules || {};
  const name = st.utf8 ? BLOCK.map((l, i) => `  ${[st.S, st.S, st.W, st.W, st.G, st.G][i]}${l}${st.R}`) : BANNER;
  // a line too long for the console goes on under it, indented, as in the owner's sample
  const addr = (f.url || '').replace(/^http:\/\/|\/$/g, '');
  const item = (mark, label, text) => wrap(text, WIDTH - 4 - label.length).flatMap((p, i) => i === 0 ? [`  ${mark}-${st.R} ${st.W}${label}${st.R} ${p}`] : wrap(p, WIDTH - 4).map(q => `    ${q}`));
  const out = ['', ...name, '',
    `  ${st.W}${st.B}AP Desk${f.version ? ' ' + f.version : ''} is a local-first office of AI agents that runs on your own ${where}.${st.R}`,
    // the address is coloured after the line is broken, so its colour codes do not count as width
    ...item(st.S, 'Runs locally:', `one folder on this ${where}, answering only at ${addr}.`).map(l => st.A ? l.replace(addr, st.A + addr + st.R) : l)];
  if (f.team && f.team.length > 1) out.push(...item(st.S, 'Team of agents:', `${f.team[0]} hands work to ${list(f.team.slice(1))}${f.hire ? `, plus ${f.hire} roles you can hire.` : '.'}`));
  out.push(...item(st.W, 'Free first:', 'the built-in Free API needs no key or sign-in. It can be busy at times.'));
  out.push(...item(st.G, 'You stay in charge:', 'nothing is sent without your yes. The Panic button on every screen stops all agents, jobs and browsers.'));
  if (m.all) out.push(...item(st.G, `${m.all} modules:`, `${m.on} on at first start, ${m.optional} to switch on in the Module Store${m.parked ? `, ${m.parked} parked` : ''}.`));
  out.push('');
  return out;
}

export const rule = (st = look()) => `  ${st.D}${st.rule.repeat(WIDTH)}${st.R}`;
export const heading = (st = look()) => [rule(st), `  ${st.S}${st.B}INSTALLING AP DESK${st.R}`, ''];

// The bar: 30 blocks, 10 saffron, 10 white, 10 green; as many filled as the percent says.
export function bar(pct, st = look()) {
  const n = Math.max(0, Math.min(30, Math.round(pct * 30 / 100)));
  let s = '';
  for (let i = 0; i < 30; i++) s += i < n ? `${[st.S, st.W, st.G][Math.floor(i / 10)]}${st.full}` : `${st.D}${st.empty}`;
  return s + st.R;
}
// One finished step: its bar, its percent and its label.
export const stepLine = (pct, label, st = look()) => `  ${bar(pct, st)} ${String(pct).padStart(3)}%  ${label}`;
// A step that failed: the bar stops where it was, and the line says it did not finish.
export const stopLine = (pct, label, st = look()) => `  ${bar(pct, st)} ${st.X}stopped${st.R}  ${label} did not finish.`;

export const ok = (t) => `  [ OK ]  ${t}`;
export const bad = (t) => `  [ !! ]  ${t}`;

// Breaks a line into pieces no wider than w, at spaces where it can, anywhere when a word (a folder) is too long.
function wrap(text, w) {
  const out = []; let rest = String(text);
  while (rest.length > w) {
    let cut = rest.lastIndexOf(' ', w);
    if (cut < w / 2) cut = w;
    out.push(rest.slice(0, cut).trimEnd()); rest = rest.slice(cut).replace(/^ /, '');
  }
  out.push(rest);
  return out;
}

// A box with a title. Rows are "Label   text"; a row that is too long goes on under its own text.
export function panel(title, rows, width = WIDTH) {
  const inner = width - 4;
  const line = (t) => `  \u2502 ${t.padEnd(inner - 2)} \u2502`;
  const out = [`  \u250c\u2500 ${title} ${'\u2500'.repeat(Math.max(0, inner - title.length - 3))}\u2510`];
  for (const r of rows) {
    if (r === '') { out.push(line('')); continue; }
    const m = /^(\S.*?\s{2,})(.*)$/.exec(r); const pad = m ? m[1].length : 0;
    const parts = wrap(m ? m[2] : r, inner - 2 - pad);
    parts.forEach((p, i) => out.push(line((i === 0 ? (m ? m[1] : '') : ' '.repeat(pad)) + p)));
  }
  out.push(`  \u2514${'\u2500'.repeat(inner)}\u2518`);
  return out;
}
// The same box in plain ASCII, for a console without UTF-8.
const ascii = (lines) => lines.map(l => l.replace(/[\u250c\u2510\u2514\u2518]/g, '+').replace(/\u2500/g, '-').replace(/\u2502/g, '|'));

// The closing panel: where it is, how to open and stop it, where the data and saved files are, and the promise
// the desk keeps (approvals: nothing is sent or installed without the owner's yes).
export function endPanel({ dir, open, stop, icon = '', data, where = 'PC', sep = where === 'PC' ? '\\' : '/', st = null }) {
  const d = data || `${dir}${sep}data`;
  const p = panel('AP Desk is ready', [
    `Installed in   ${dir}`,
    `Open it        ${open}`,
    `Stop it        ${stop}`,
    ...(icon ? [`While it runs  ${icon}`] : []),
    `Your data      ${d}`,
    `Saved files    ${d}${sep}workspace`,
    '',
    `Your chats and files are kept on this ${where}. Nothing is sent to anyone, and nothing is installed, without your yes.`,
  ]);
  return st && !st.utf8 ? ascii(p) : p;
}

// The end of every installer: a ruled line and the three choices.
export const choices = (st = look()) => ['', rule(st), `  ${st.S}[1]${st.R} Launch AP Desk   ${st.W}[2]${st.R} Open Web UI   ${st.G}[Q]${st.R} Exit`, ''];

// Waits at the three choices until Q. launch() starts the desk (or opens it when it runs); running() says whether it
// answers; openUi() opens its address in the browser. The window closes only when the owner picks Q.
export async function endMenu({ ask, say, launch, running, openUi, url, st = look() }) {
  for (const l of choices(st)) say(l);
  for (;;) {
    const a = String(await ask('  Your choice (1, 2 or Q): ')).trim().toLowerCase();
    if (a === 'q') return;
    if (a === '1') { await launch(); say(`  AP Desk is starting. It opens in its own window in a moment, at ${url}`); continue; }
    if (a === '2') {
      if (await running()) { const done = await openUi(); say(done ? `  Opened ${url} in your browser.` : `  The browser did not open. Go to ${url} yourself.`); }
      else say('  AP Desk is not running yet, so there is nothing to open. Press 1 to start it.');
      continue;
    }
    say('  Press 1, 2 or Q, then Enter.');
  }
}
