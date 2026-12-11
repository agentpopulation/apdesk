// Small checks for the start, stop and setup files. Exit code 0 means yes.
//   node check.mjs            Node is new enough and the packages are installed
//   node check.mjs node       Node is 22.13 or newer
//   node check.mjs packages   the packages are installed
//   node check.mjs port       prints the port the desk uses (see choosePort); exit 1 if none is free
//   node check.mjs running    the desk answers on its port (and proves it is this desk: deskAnswer)
//   node check.mjs status     says in one line whether the desk runs, and its address: exit 0 running, 1 not.
//                             The one place the start, stop and tray icon files ask.
//   node check.mjs wait       wait up to 60 seconds for the desk to answer
//   node check.mjs link       prints the address to open: with the desk's one-time link when the desk proved itself
//   node check.mjs stop       ask the desk to stop and wait until it has: exit 0 stopped, 1 was not running,
//                             2 it still answers (it did not stop)
//   node check.mjs layout     prints "repo" for a repository checkout, "zip" for the unzipped app
// The port: APD_PORT when it is set, else the one remembered in data\port.txt, else 3445.
import fs from 'node:fs'; import path from 'node:path'; import net from 'node:net'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
export const DEFAULT_PORT = 3445;
export const SPARE_PORTS = Array.from({ length: 20 }, (_, i) => 3446 + i);   // 3446 to 3465
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = process.env.APD_DATA || path.join(ROOT, 'data');
const PORT_FILE = path.join(DATA, 'port.txt');
const remembered = () => { try { const n = Number(fs.readFileSync(PORT_FILE, 'utf8').trim()); return n > 0 && n < 65536 ? n : null; } catch { return null; } };
const PORT = Number(process.env.APD_PORT) || remembered() || DEFAULT_PORT;
const nodeOk = () => { const [a, b] = process.versions.node.split('.').map(Number); return a > 22 || (a === 22 && b >= 13); };
// the package list is setup/package.json in the zip, and package.json beside install.bat in a repository checkout
const pkgFile = () => [path.join(ROOT, 'package.json'), path.join(ROOT, 'setup', 'package.json')].find(f => fs.existsSync(f));
const packagesOk = () => { try { const want = Object.keys(JSON.parse(fs.readFileSync(pkgFile(), 'utf8')).dependencies || {}); return want.every(n => fs.existsSync(path.join(ROOT, 'node_modules', n, 'package.json'))); } catch { return fs.existsSync(path.join(ROOT, 'node_modules')); } };
// The desk is what proves it holds the key in this data folder (data/desk.id, made at each start, readable by this
// account only): asked with a fresh random value, it answers with a keyed hash of that value, its process id and the
// port it listens on. Another program on the port, a stale key or answers passed on from another port do not match.
// { pid } of the desk that answered, or null.
export async function deskAnswer(port, { data = DATA } = {}) {
  let key; try { key = fs.readFileSync(path.join(data, 'desk.id'), 'utf8').trim(); } catch { return null; }
  if (!key) return null;
  const ask = crypto.randomBytes(16).toString('hex');
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/panic?proof=${ask}`, { signal: AbortSignal.timeout(1500) });
    const b = r.ok ? await r.json() : null;
    if (!b || !('halted' in b) || !Number.isInteger(b.pid) || typeof b.proof !== 'string') return null;
    const want = crypto.createHmac('sha256', key).update(`${ask}:${b.pid}:${port}`).digest('hex');
    return b.proof.length === want.length && crypto.timingSafeEqual(Buffer.from(b.proof), Buffer.from(want)) ? { pid: b.pid } : null;
  } catch { return null; }
}
const isDesk = async (port) => !!(await deskAnswer(port));

// The address the launchers open: with the desk's one-time link (data/first-open.txt) when this desk has proved itself
// on the port, so a program squatting on the port never sees the value; else the plain address, where the pairing page
// says what to do.
export async function deskLink({ port = PORT, data = DATA, answers = (p) => deskAnswer(p, { data }) } = {}) {
  const plain = `http://127.0.0.1:${port}/`;
  let v = ''; try { v = fs.readFileSync(path.join(data, 'first-open.txt'), 'utf8').trim(); } catch {}
  if (!/^[0-9a-f]{48}$/.test(v) || !(await answers(port))) return plain;
  return `${plain}?first=${v}`;
}
const isFree = (port) => new Promise((resolve) => { const s = net.createServer(); s.once('error', () => resolve(false)); s.listen(port, '127.0.0.1', () => s.close(() => resolve(true))); });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// The port to start on. A port set in APD_PORT is used as it is. Otherwise the remembered port (or 3445) is kept
// when the desk already answers there or it is free; when another program holds it, the first free port of
// 3446 to 3465 is taken and remembered, so every later start, stop and shortcut finds the desk at the same address.
export async function choosePort({ envPort = null, saved = null, isDesk: desk = isDesk, isFree: free = isFree } = {}) {
  if (envPort) return { port: envPort };
  const want = saved || DEFAULT_PORT;
  if (await desk(want)) return { port: want, running: true };
  if (await free(want)) return { port: want };
  for (const p of [DEFAULT_PORT, ...SPARE_PORTS]) {
    if (p === want) continue;
    if (await free(p)) return { port: p, remember: true, note: `Port ${want} is used by another program, so AP Desk is on ${p}.` };
  }
  return { port: null, note: `Ports ${DEFAULT_PORT} to ${SPARE_PORTS.at(-1)} are all used by other programs. Close one of them and start AP Desk again.` };
}

async function main(cmd) {
  if (cmd === 'all') return nodeOk() && packagesOk();
  if (cmd === 'node') { const ok = nodeOk(); if (!ok) console.log(`Node ${process.versions.node} is too old. 22.13 or newer is needed.`); return ok; }
  if (cmd === 'packages') return packagesOk();
  if (cmd === 'layout') { const repo = fs.existsSync(path.join(ROOT, 'package.json')); console.log(repo ? 'repo' : 'zip'); return repo; }
  if (cmd === 'port') {
    const r = await choosePort({ envPort: Number(process.env.APD_PORT) || null, saved: remembered() });
    if (r.note) console.error(r.note);           // the console shows it; stdout carries only the port
    if (!r.port) return false;
    if (r.remember) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(PORT_FILE, String(r.port) + '\n'); }
    console.log(r.port); return true;
  }
  if (cmd === 'running') return isDesk(PORT);
  if (cmd === 'link') { console.log(await deskLink()); return true; }
  if (cmd === 'status') { const st = await deskStatus(); console.log(st.line); return st.running; }
  if (cmd === 'wait') { for (let i = 0; i < 120; i++) { if (await isDesk(PORT)) return true; await sleep(500); } return false; }
  if (cmd === 'stop') return STOP_CODE[await stopDesk()];
  return false;
}

// Whether the desk runs, and where: { running, port, url, line } with line in plain words for any window.
export async function deskStatus({ port = PORT, data = DATA, answers = (p) => deskAnswer(p, { data }) } = {}) {
  const url = `http://127.0.0.1:${port}/`; const running = !!(await answers(port));
  return { running, port, url, line: running ? `AP Desk is running at ${url}` : 'AP Desk is not running.' };
}

// Asks the desk to stop and waits until it no longer answers. 'stopped', 'not running', or 'still running' when it
// still answers after the wait and after its process was ended: the caller must not say it stopped.
// The process in desk.pid is ended only when the desk proved it is that process (deskAnswer gives its pid), so a stale
// desk.pid that now names another program never ends it.
export async function stopDesk({ data = DATA, answers = () => deskAnswer(PORT, { data }), wait = sleep, kill = (pid) => process.kill(pid), tries = 40 } = {}) {
  const first = await answers();
  if (!first) return 'not running';
  const proven = Number.isInteger(first?.pid) ? first.pid : null;
  const note = path.join(data, 'stop.request');
  fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(note, new Date().toISOString());
  const gone = async (n) => { for (let i = 0; i < n; i++) { await wait(500); if (!(await answers())) return true; } return false; };
  let ok = await gone(tries);
  if (!ok) { try { const pid = Number(fs.readFileSync(path.join(data, 'desk.pid'), 'utf8')); if (pid && pid === proven) { kill(pid); ok = await gone(10); } } catch {} }
  try { fs.rmSync(note, { force: true }); } catch {}
  return ok ? 'stopped' : 'still running';
}
// exit codes of "node check.mjs stop": 0 stopped, 1 was not running, 2 still running
export const STOP_CODE = { stopped: 0, 'not running': 1, 'still running': 2 };
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await main(process.argv[2] || 'all');
  process.exit(typeof r === 'number' ? r : r ? 0 : 1);
}
