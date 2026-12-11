// The owner's model and service keys, sealed at rest. A key is kept in the secrets table as 'pc:v1:' + AES-256-GCM (the
// same sealing as Vault's logins, modules/vault/crypto.js, with the row id as additional data). The 32-byte secret that
// opens them is never in the data file: it comes from the computer's own protected store where one is there with no
// install (Windows: the user-bound data protection through PowerShell; macOS: the login keychain through `security`;
// Linux: `secret-tool`), else from a key file in the data folder that only this user can read (mode 0600). That file
// (<data>/apd.keyseal) says which: the store's wrapped secret, or the secret itself. It sits inside the data folder so
// the installer keeps it with the data, an uninstall that deletes the data deletes it, and git and the zip leave it out.
// Every read of a key goes through take(); every write through put(). A value without the prefix (a desk from before, a
// restore) is read as it is and sealed at the next start. Nothing here writes a key or the secret to a log or an error.
import crypto from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { seal as gcmSeal, open as gcmOpen } from '../../modules/vault/crypto.js';

export const PREFIX = 'pc:v1:';
const GCM = 'enc:v1:';                          // Vault's own prefix, swapped for ours so the two are never mixed up
export const SEALED_KINDS = ['provider-key', 'service-key', 'media-key'];
export const SEALED_SETTINGS = ['router.apiKey'];   // a key kept in the settings table (JSON text), sealed the same way
const settingId = (k) => 'setting:' + k;
const KINDS_SQL = SEALED_KINDS.map(k => `'${k}'`).join(', ');
const LABEL = 'AP Desk keys', ACCOUNT = 'pc-key';
const WAIT_MS = 8000;                            // a store that does not answer in time is left; start is never held longer
const AAD = (id) => 'apd-key:' + String(id);

/** The key file of one data folder: <data>/apd.keyseal */
export const markerFile = (dataDir) => path.join(path.resolve(dataDir), 'apd.keyseal');

/** One program run, its input on stdin (never on the command line where it can be), its errors dropped. */
function runProgram(cmd, args, input = '') {
  return execFileSync(cmd, args, { input, timeout: WAIT_MS, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }).toString('utf8');
}
const hkdf = (ikm, salt) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, 'apd keys v1', 32));
const ps = (script) => ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
const dpapi = (fn) => `Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${fn}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))`;
const hex = (s) => { const v = String(s || '').trim(); if (!/^[0-9a-f]{64}$/.test(v)) throw new Error('no secret'); return Buffer.from(v, 'hex'); };
/** macOS: one secret per user of this PC in the login keychain, added once and never replaced (no -U), so a desk that
 *  cannot read it now never overwrites what another data folder uses; each data folder gets its own key from it. */
const keychainRead = (run) => hex(run('security', ['find-generic-password', '-a', ACCOUNT, '-s', LABEL, '-w']));
/** Linux: one secret per data folder (its own random account name), so storing it never replaces another folder's. */
const toolRead = (run, account) => hex(run('secret-tool', ['lookup', 'service', 'apdesk', 'account', account]));

/** The protected stores, by name. create(run) -> { marker, key }; key(marker, run) -> the 32-byte key. Each throws on failure. */
export const STORES = {
  windows: {
    create(run) {
      const key = crypto.randomBytes(32);
      const blob = run('powershell.exe', ps(dpapi('Protect')), key.toString('base64')).trim();
      if (!Buffer.from(run('powershell.exe', ps(dpapi('Unprotect')), blob).trim(), 'base64').equals(key)) throw new Error('no store');
      return { marker: { blob }, key };
    },
    key(m, run) { const k = Buffer.from(run('powershell.exe', ps(dpapi('Unprotect')), m.blob).trim(), 'base64'); if (k.length !== 32) throw new Error('no store'); return k; },
  },
  keychain: {
    create(run) {
      let s; try { s = keychainRead(run); } catch { run('security', ['-i'], `add-generic-password -a ${ACCOUNT} -s "${LABEL}" -w ${crypto.randomBytes(32).toString('hex')}\n`); s = keychainRead(run); }
      const salt = crypto.randomBytes(16);
      return { marker: { salt: salt.toString('base64') }, key: hkdf(s, salt) };
    },
    key: (m, run) => hkdf(keychainRead(run), Buffer.from(m.salt, 'base64')),
  },
  'secret-tool': {
    create(run) {
      const account = 'folder-' + crypto.randomBytes(8).toString('hex'); const s = crypto.randomBytes(32).toString('hex');
      run('secret-tool', ['store', '--label=' + LABEL, 'service', 'apdesk', 'account', account], s);
      const key = toolRead(run, account); if (key.toString('hex') !== s) throw new Error('no store');
      return { marker: { account }, key };
    },
    key: (m, run) => toolRead(run, m.account),
  },
};
const STORE_OF = { win32: 'windows', darwin: 'keychain', linux: 'secret-tool' };

function readMarker(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return e.code === 'ENOENT' ? null : { bad: true, unread: true }; }
  try { const m = JSON.parse(text); return m && typeof m.store === 'string' ? m : { bad: true }; } catch { return { bad: true }; }
}
function writeMarker(file, m) {
  const part = file + '.part';
  fs.writeFileSync(part, JSON.stringify(m), { mode: 0o600 }); try { fs.chmodSync(part, 0o600); } catch {}
  fs.renameSync(part, file);
}

/** The key of one data folder: { where, key } where is 'windows' | 'keychain' | 'secret-tool' | 'file' | 'data' (not sealed)
 *  | 'closed' (set up, but it does not open now: saved keys wait, and no new key is stored). */
export function keyringFor(dataDir, { platform = process.platform, run = runProgram, log = () => {} } = {}) {
  const file = markerFile(dataDir);
  const m = readMarker(file);
  if (m?.bad) { log('keys: the key file in the data folder does not read; saved keys wait'); return { where: 'closed', key: null, closed: true }; }
  if (m) {
    try {
      const key = m.store === 'file' ? Buffer.from(m.key, 'base64') : STORES[m.store].key(m, run);
      if (key.length !== 32) throw new Error('short');
      return { where: m.store, key };
    } catch { log(`keys: the ${m.store === 'file' ? 'key file' : 'key store'} did not open; saved keys wait until it does`); return { where: 'closed', key: null, closed: true }; }
  }
  // first start: the computer's own store, else the file; a store that fails or does not answer is left for the file
  let made = null; const store = STORE_OF[platform];
  if (store) { try { const r = STORES[store].create(run); made = { marker: { v: 1, store, ...r.marker }, key: r.key }; } catch {} }
  if (!made) { const key = crypto.randomBytes(32); made = { marker: { v: 1, store: 'file', key: key.toString('base64') }, key }; }
  try { writeMarker(file, made.marker); } catch { log('keys: no key file could be written in the data folder; keys stay as they are'); return { where: 'data', key: null }; }
  return { where: made.marker.store, key: made.key };
}

/** One opened key per data folder in this process, while its key file reads the same: a space that opens again does not
 *  run the store's program again (each run holds the server for up to WAIT_MS). A store that did not open is not kept. */
const rings = new Map();
function ringOf(dataDir, opts) {
  const d = path.resolve(dataDir); const text = () => { try { return fs.readFileSync(markerFile(d), 'utf8'); } catch { return null; } };
  const now = text(); const had = rings.get(d);
  if (had && now != null && had.text === now) return had.ring;
  const ring = keyringFor(d, opts);
  if (ring.key) rings.set(d, { text: text(), ring }); else rings.delete(d);
  return ring;
}
const CLOSED = 'Your key store did not open this time, so the key was not saved. Restart the desk to try again.';

const doors = new WeakMap();
const restarts = new WeakMap();                  // storage -> sets the door on a new key (startFresh only)
/** The one door for keys at rest, made once per space's storage: put(id, value) -> what is stored; take(id, stored) -> the
 *  value (null when a sealed value cannot be opened here). At its making, keys still stored open are sealed in place. */
export function keyDoor(storage, opts = {}) {
  if (doors.has(storage)) return doors.get(storage);
  const memory = !storage.file || storage.file === ':memory:';
  let ring = memory ? { where: 'memory', key: null } : ringOf(storage.dataDir, opts);
  const door = {
    where: ring.where,
    put: (id, value) => {
      if (ring.closed && value != null) throw Object.assign(new Error(CLOSED), { status: 503, code: 'key_store_closed' });
      return ring.key && value != null ? PREFIX + gcmSeal(ring.key, AAD(id), value).slice(GCM.length) : value;
    },
    take: (id, stored) => openValue(ring.key, id, stored),
    /** A key kept in the settings table (SEALED_SETTINGS): put and take by the setting's name. */
    putSetting: (k, value) => (value ? door.put(settingId(k), String(value)) : value),
    takeSetting: (k, stored) => openValue(ring.key, settingId(k), stored),
  };
  doors.set(storage, door);
  restarts.set(storage, (r) => { ring = r; door.where = r.where; if (r.key) sealInPlace(storage, door, opts.log); });
  if (ring.key) sealInPlace(storage, door, opts.log);
  return door;
}

/** "Start fresh" (Settings › Security, from the desk window only): in a data folder whose key store does not open on this
 *  PC (a folder copied from another PC), the saved keys that cannot be opened and the key file are removed, and a new key
 *  file or store is made for the next key. Everything else stays. While the store opens, or opens when asked again now, it
 *  throws (status 409) and removes nothing; so it does when the store did not answer (out of time or stopped: a locked
 *  store on this PC may still hold his keys) or the key file could not be read (only one that reads wrong or names a
 *  store this PC answers "no" for counts as from elsewhere). -> { removed, where } */
export function startFresh(storage, opts = {}) {
  const door = keyDoor(storage, opts);
  const OPEN = (words, code = 'key_store_open') => Object.assign(new Error(words), { status: 409, code });
  if (door.where !== 'closed') throw OPEN('Your key store opens on this PC, so nothing was removed.');
  const dir = path.resolve(storage.dataDir); const m = readMarker(markerFile(dir));
  if (m?.unread) throw OPEN('The key file in your data folder could not be read. Restart the desk and try again. Nothing was removed.', 'key_store_busy');
  let opens = false, quiet = false;
  if (m && !m.bad) { try { opens = (m.store === 'file' ? Buffer.from(m.key, 'base64') : STORES[m.store].key(m, opts.run || runProgram)).length === 32; } catch (e) { quiet = e?.code === 'ETIMEDOUT' || !!e?.signal; } }
  if (opens) throw OPEN('Your key store opens now. Restart the desk to use your saved keys. Nothing was removed.');
  if (quiet) throw OPEN('Your key store did not answer. Unlock it, or restart the desk, then try again. Nothing was removed.', 'key_store_busy');
  let removed = 0;
  storage.transaction(() => {
    removed += Number(storage.run(`DELETE FROM secrets WHERE kind IN (${KINDS_SQL}) AND value LIKE '${PREFIX}%'`).changes || 0);
    for (const x of openSettings((sql, ...a) => storage.all(sql, ...a))) if (typeof x.v === 'string' && x.v.startsWith(PREFIX)) { storage.run('DELETE FROM settings WHERE key = ?', x.key); removed++; }
  });
  fs.rmSync(markerFile(dir), { force: true }); rings.delete(dir);
  restarts.get(storage)(ringOf(dir, opts));
  return { removed, where: door.where };
}
function openValue(key, id, stored) {
  if (typeof stored !== 'string' || !stored.startsWith(PREFIX)) return stored;
  if (!key) return null;
  try { return gcmOpen(key, AAD(id), GCM + stored.slice(PREFIX.length)); } catch { return null; }
}

/** A desk from before (or a restore): its open keys are sealed, and the old readable bytes are overwritten (secure delete,
 *  then VACUUM and a checkpoint that empties the write-ahead file). */
function sealInPlace(storage, door, log = () => {}) {
  let rows; try { rows = storage.all(`SELECT id, value FROM secrets WHERE kind IN (${KINDS_SQL}) AND value NOT LIKE '${PREFIX}%'`); } catch { return; }
  const sets = openSettings((sql, ...a) => storage.all(sql, ...a)).filter(x => typeof x.v === 'string' && x.v && !x.v.startsWith(PREFIX));
  if (!rows.length && !sets.length) return;
  let was = 0; try { was = Object.values(storage.get('PRAGMA secure_delete') || {})[0] || 0; storage.exec('PRAGMA secure_delete = ON'); } catch {}
  try {
    storage.transaction(() => {
      for (const r of rows) storage.run('UPDATE secrets SET value = ? WHERE id = ?', door.put(r.id, r.value), r.id);
      for (const x of sets) storage.run('UPDATE settings SET value = ? WHERE key = ?', JSON.stringify(door.putSetting(x.key, x.v)), x.key);
    });
    try { storage.exec('VACUUM'); } catch {}
    try { storage.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}
    const n = rows.length + sets.length; log(`keys: ${n} saved key${n === 1 ? '' : 's'} sealed`);
  } catch { log('keys: sealing the saved keys did not finish; they stay as they were'); }
  finally { try { storage.exec(`PRAGMA secure_delete = ${was ? 'ON' : 'OFF'}`); } catch {} }
}

/** A copy of the database (VACUUM INTO: the backup) carries the keys open, so that a backup with keys, which the backup
 *  module seals as a whole under the owner's backup password, restores them on another PC. A backup without keys deletes
 *  them from the copy as before. The copy is made in the backup's own temp folder. */
export function openCopy(file, key) {
  const db = new DatabaseSync(file);
  try {
    const rows = db.prepare(`SELECT id, value FROM secrets WHERE kind IN (${KINDS_SQL}) AND value LIKE '${PREFIX}%'`).all();
    const upd = db.prepare('UPDATE secrets SET value = ? WHERE id = ?');
    for (const r of rows) { const v = openValue(key, r.id, r.value); if (v != null) upd.run(v, r.id); }
    const setUpd = db.prepare('UPDATE settings SET value = ? WHERE key = ?');
    for (const x of openSettings((sql, ...a) => db.prepare(sql).all(...a))) { const v = openValue(key, settingId(x.key), x.v); if (v != null && v !== x.v) setUpd.run(JSON.stringify(v), x.key); }
  } finally { db.close(); }
}
/** The SEALED_SETTINGS rows: [{ key, v }] with v the parsed value. */
function openSettings(all) {
  let rows = []; try { rows = all(`SELECT key, value FROM settings WHERE key IN (${SEALED_SETTINGS.map(() => '?').join(', ')})`, ...SEALED_SETTINGS); } catch { return []; }
  return rows.map(r => { let v; try { v = JSON.parse(r.value); } catch { v = null; } return { key: r.key, v }; });
}

/** For the backup: opens the keys in its copy of the database of the data folder dataDir, only for a backup that carries
 *  keys. */
export function openKeysInCopy(file, dataDir) {
  const m = readMarker(markerFile(dataDir)); const key = !m || m.bad ? null : ringOf(dataDir, {}).key;
  if (key) openCopy(file, key);
}

/** For a reader of another data file (the Store's scan before an export): the value of one stored key of that folder. */
export function openStored(dataDir, id, stored) {
  if (typeof stored !== 'string' || !stored.startsWith(PREFIX)) return stored;
  const m = readMarker(markerFile(dataDir));
  return openValue(!m || m.bad ? null : ringOf(dataDir, {}).key, id, stored);
}

/** The one plain line for Settings: where this space's keys are kept. */
export const KEPT_LINE = {
  windows: 'Your keys are locked with your Windows sign-in on this PC.',
  keychain: 'Your keys are locked with your login keychain on this Mac.',
  'secret-tool': 'Your keys are locked with your system key store on this PC.',
  file: 'Your keys are locked with a key file in your data folder that only you can open.',
  data: 'Your keys are kept in the desk\'s data file on this PC.',
  closed: 'Your keys are locked in your system key store, which did not open this time.',
  memory: 'Keys in this private session stay in memory only.',
};
