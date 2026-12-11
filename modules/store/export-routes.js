// Export a module as a zip: a custom one with only the files the Admin added (the Store's own record of their hashes, key
// 'added:<id>'); one that comes with the desk as its folder is now, without its tests. Never in Incognito. Before anything
// is saved the owner sees the file list, what is left out, and a scan for his saved keys and his details in every file.
// The scan is also given to other modules (ctx.expose in server.js): scan({ files: [{ path, text }] }).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import AdmZip from 'adm-zip';
import { verifyFolder, SIG_FILE } from '../../app/core/module-check/sig.mjs';
import { listAll } from '../../app/core/module-check/files.mjs';
import { ADDED_FILE } from '../../app/core/modules.js';
import { clean } from './findings.js';
import { openStored } from '../../app/core/seal.js';

/** Said with every export of a module that comes with the desk: no built-in or trusted mark goes with the files. */
export const BUILT_IN_LINE = 'This is the desk\'s own module, and its code reaches the desk\'s own code. Another desk adds it only under a new id, through the full module check and the Admin\'s yes.';
// what a module that comes with the desk keeps for its own tests: test files, fixtures, check scripts and their stand-ins
const TEST_PART = /(^|\/)[^/]*\.test\.[cm]?js$|(^|\/)(fixtures|tests?)\/|(^|\/)([^/]*-)?check[^/]*\.mjs$/;
const OLD = 'Added before the desk kept its file list: exported as it is now.';
const MAX_BYTES = 5 * 1024 * 1024; const MAX_FILES = 2000;
/** What the scan cannot see, said with every scan, found or not. */
export const SCAN_LIMITS = 'The scan looks for each saved key and password exactly as saved. It does not see one split up, in other capitals or encoded, or a Vault password while the Vault is locked.';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
/** A plain relative name inside the folder, or null: no climbing, no absolute path, no drive, no backslash. */
const safeRel = (r) => (typeof r === 'string' && r.length < 400 && !/^[\\/]|^[A-Za-z]:|\\|\0/.test(r) && r.split('/').every((p) => p && p !== '.' && p !== '..') ? r : null);
const leftAlways = (r) => r === ADDED_FILE || /\.old$/.test(r);

export function exportRoutes(ctx, { door, tmp, trusted, no }) {
  /** What the desk holds that must not leave in a file by mistake: saved key values, and the owner's name and mail addresses. */
  function secretsToFind() {
    const out = []; const seen = new Set();
    // a person's name or address is matched by a pattern built once per scan; `plain` is the hit's line for other modules, without the value
    const add = (value, kind, text, plain = text) => { const v = String(value || '').trim(); if (v.length < (kind === 'key' ? 8 : 3) || seen.has(v)) return; seen.add(v); out.push({ value: v, kind, text, plain, re: kind === 'key' ? null : new RegExp(`(^|[^\\p{L}\\p{N}])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu') }); };
    const read = (file, fn) => { if (!fs.existsSync(file)) return; let db; try { db = new DatabaseSync(file, { readOnly: true }); fn(db); } catch {} finally { try { db?.close(); } catch {} } };
    const modName = (id) => ctx.modules.list().find((m) => m.id === id)?.name || 'a module';
    // a person's own scan checks only their own keys: the house's saved keys are the Admin's, never a person's to test
    for (const dir of new Set([ctx.dataDir, ...(door.isMainSpace() ? [ctx.deskDataDir] : [])])) read(path.join(dir, 'apd.sqlite'), (db) => {
      for (const r of db.prepare('SELECT id, kind, provider, label, value FROM secrets').all()) {
        // a Vault login is kept as {"username","password"}: its password is what would be written in a file; a locked one cannot be read
        if (r.kind === 'module:vault' && String(r.label || '').startsWith('login:')) { if (!String(r.value).startsWith('enc:v1:')) { try { add(JSON.parse(r.value)?.password, 'key', 'This holds a password you saved in Vault.'); } catch {} } continue; }
        const of = r.kind === 'provider-key' ? (ctx.model.label?.(r.provider) || r.provider) : r.kind === 'service-key' ? (r.label || r.provider) : null;
        add(openStored(dir, r.id, r.value), 'key', of ? `This holds your saved key for ${of}.` : String(r.kind).startsWith('module:') ? `This holds a value saved by ${modName(r.kind.slice(7))}.` : 'This holds one of your saved keys.');
      }
      // the router's key is kept in settings, sealed under its own id
      try { const r = db.prepare("SELECT value FROM settings WHERE key = 'router.apiKey'").get(); if (r) add(openStored(dir, 'setting:router.apiKey', JSON.parse(r.value)), 'key', 'This holds your saved router key.'); } catch {}
      try { for (const r of db.prepare('SELECT email FROM m_mail_accounts').all()) add(r.email, 'person', `This holds the e-mail address ${r.email}, a mail account on this desk.`, 'This holds a mail address of this desk.'); } catch {}
    });
    const own = ctx.settings.get('ownerName'); if (own) add(own, 'person', `This holds your name, ${String(own).trim()}.`, 'This holds the name of a person on this desk.');
    read(path.join(ctx.deskDataDir, 'desk.sqlite'), (db) => { for (const r of db.prepare('SELECT name FROM people').all()) add(r.name, 'person', `This holds the name ${r.name}, a person on this desk.`, 'This holds the name of a person on this desk.'); });
    return out;
  }
  /** Every hit in one text, in plain words; never the value of a key. `plain`: lines without a person's name or address. */
  const scan = (text, file, find, plain = false) => find.filter((f) => (f.kind === 'key' ? text.includes(f.value) : f.re.test(text))).map((f) => ({ file, kind: f.kind, text: plain ? f.plain : f.text }));

  /** The files to export, from the Store's record (or, with no record, the folder as it is now), and what is left out. */
  function gather(id, folder, builtIn = false) {
    const rec = builtIn ? null : ctx.kv.get('added:' + id, null);
    const listed = rec && rec.hashes && typeof rec.hashes === 'object' ? (Array.isArray(rec.hashes) ? Object.fromEntries(rec.hashes.map((x) => [x?.path, x?.sha256])) : rec.hashes) : null;
    const real = fs.realpathSync(folder);
    const onDisk = listAll(folder);
    const files = []; const changed = []; const written = []; const notPlain = []; const tests = [];
    /** A plain file inside the folder with no link on its way and no second name (a hard link), or null. */
    const plain = (rel) => {
      let p = folder;
      for (const part of rel.split('/')) { p = path.join(p, part); let st; try { st = fs.lstatSync(p); } catch { return null; } if (st.isSymbolicLink()) return null; }
      const abs = fs.realpathSync(p); const st = fs.statSync(abs);
      return abs.startsWith(real + path.sep) && st.isFile() && st.nlink === 1 ? { abs, size: st.size } : null;
    };
    // names and sizes first; a file is read only once the whole export fits the limits
    const take = [];
    if (listed) {
      for (const [rel, want] of Object.entries(listed).sort(([a], [b]) => a.localeCompare(b))) {
        if (leftAlways(rel)) continue;
        if (!safeRel(rel)) { changed.push(clean(rel)); continue; }
        const f = plain(rel); if (f) take.push({ path: rel, ...f, want }); else changed.push(rel);
      }
      for (const x of onDisk) if (x.kind !== 'dir' && x.rel !== ADDED_FILE && !Object.hasOwn(listed, x.rel)) written.push(x.rel);
    } else {
      for (const x of onDisk) {
        if (x.kind === 'dir' || leftAlways(x.rel)) continue;
        if (builtIn && (TEST_PART.test(x.rel) || x.rel === SIG_FILE)) { tests.push(x.rel); continue; }
        if (x.kind !== 'file' || fs.lstatSync(x.abs).nlink > 1) { notPlain.push(x.rel); continue; }
        take.push({ path: x.rel, abs: x.abs, size: x.size });
      }
    }
    if (take.reduce((n, f) => n + f.size, 0) > MAX_BYTES || take.length > MAX_FILES) return { tooLarge: true };
    for (const f of take) { const data = fs.readFileSync(f.abs); if (f.want && sha(data) !== f.want) changed.push(f.path); else files.push({ path: f.path, data }); }
    // a signature goes out only while it still matches the files that go out
    let sigOut = false;
    if (files.some((f) => f.path === SIG_FILE)) {
      const t = tmp();
      try {
        for (const f of files) { const to = path.join(t, ...f.path.split('/')); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, f.data); }
        const v = verifyFolder(t, trusted()).state;
        if (v !== 'signed' && v !== 'untrusted') { files.splice(files.findIndex((f) => f.path === SIG_FILE), 1); sigOut = true; }
      } finally { fs.rmSync(t, { recursive: true, force: true }); }
    }
    const find = secretsToFind();
    const hits = files.flatMap((f) => scan(f.data.toString('utf8'), f.path, find));
    return { files, changed, written, notPlain, sigOut, old: listed || builtIn ? null : OLD, hits, tests };
  }

  /** The module to export, or a refusal already sent. */
  function which(req, res, id, owner) {
    if (!owner) return no(res, 403, 'Modules are exported from the desk window.'), null;
    if (ctx.incognito) return no(res, 403, 'Modules are not exported in Incognito.'), null;
    // a module is the house's and its files may hold the Admin's keys: a person's own space does not export it
    if (!door.isMainSpace()) return no(res, 403, 'Modules are exported by the Admin.'), null;
    const m = ctx.modules.list().find((x) => x.id === id);
    const p = door.present().find((x) => x.id === id);
    if (!m || !p) return no(res, 404, 'There is no such module.'), null;
    const builtIn = !m.custom || !p.custom || door.builtIn().includes(p.folder) || door.builtIn().includes(id);
    return { m, folder: path.join(door.dir, p.folder), builtIn };
  }

  // Look first (no save): the list, what is left out and the scan. With save: the zip, files under <id>/.
  ctx.route('POST', '/export/:id', (req, res, { params, body, owner }) => {
    const w = which(req, res, String(params.id || ''), owner); if (!w) return;
    const id = w.m.id;
    const g = gather(id, w.folder, w.builtIn);
    if (g.tooLarge) return no(res, 413, `Too large to export here (limit ${MAX_BYTES / 1048576} MB and ${MAX_FILES} files).`);
    const size = g.files.reduce((n, f) => n + f.data.length, 0);
    const keys = g.hits.filter((x) => x.kind === 'key').length;
    if (body?.save !== true) {
      return ctx.json(res, { id, name: w.m.name, builtIn: w.builtIn, tests: g.tests, files: g.files.map((f) => ({ path: f.path, size: f.data.length })), size, changed: g.changed, written: g.written, notPlain: g.notPlain, old: g.old, hits: g.hits, keys,
        words: { written: g.written.length ? `Left out: written by the module after it was added (${g.written.length} file${g.written.length === 1 ? '' : 's'})` : null, changed: g.changed.map((f) => `Changed since it was added: ${f}`),
          notPlain: g.notPlain.length ? `Left out: links and files that are not plain files (${g.notPlain.length})` : null,
          builtIn: w.builtIn ? BUILT_IN_LINE : null, tests: g.tests.length ? `Left out: its tests (${g.tests.length} file${g.tests.length === 1 ? '' : 's'})` : null, sig: g.sigOut ? 'Left out: its signature, which no longer matches the files.' : null, limits: SCAN_LIMITS } });
    }
    if (keys && body?.keys !== true) return ctx.json(res, { error: 'It holds a saved key. Tick the second box to export it with the key in it.', code: 'keys' }, 409);
    const zip = new AdmZip();
    for (const f of g.files) zip.addFile(`${id}/${f.path}`, f.data);
    const buf = zip.toBuffer();
    ctx.activity(`Exported the module ${w.m.name}`, `${g.files.length} file${g.files.length === 1 ? '' : 's'}${keys ? ', with a saved key in it' : ''}`);
    res.writeHead(200, { 'content-type': 'application/zip', 'content-length': buf.length, 'content-disposition': `attachment; filename="${id}.zip"`, 'cache-control': 'no-store' });
    res.end(buf);
  });

  // The same scan for a text the owner is about to save (a skill file).
  ctx.route('POST', '/export-scan', (req, res, { body, owner }) => {
    if (!owner) return no(res, 403, 'From the desk window only.');
    ctx.json(res, { hits: scan(String(body?.text ?? ''), null, secretsToFind()), limits: SCAN_LIMITS });
  });

  /** For other modules: the same scan over files about to be saved or shared. -> { hits: [{ file, kind, line, text }], limits }.
   *  A hit names the file and the line, in plain words; never the value of a key. At most MAX_FILES files and MAX_BYTES. */
  function scanFiles({ files } = {}) {
    const list = Array.isArray(files) ? files : [];
    if (list.length > MAX_FILES || list.reduce((n, f) => n + String(f?.text ?? '').length, 0) > MAX_BYTES) throw Object.assign(new Error(`Too large to scan (limit ${MAX_BYTES / 1048576} MB and ${MAX_FILES} files).`), { status: 413 });
    const find = secretsToFind(); const hits = [];
    for (const f of list) {
      const file = clean(String(f?.path ?? '')).slice(0, 200) || null;
      String(f?.text ?? '').split('\n').forEach((ln, i) => { for (const x of scan(ln, file, find, true)) hits.push({ file, kind: x.kind, line: i + 1, text: x.text }); });
    }
    return { hits, limits: SCAN_LIMITS };
  }
  return { scan: scanFiles };
}
