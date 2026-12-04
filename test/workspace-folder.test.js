// Where your files are saved (contracts/STORAGE.md): the checks on a chosen folder, copy then switch, a failed copy, the
// owner-only route, and backups that follow the chosen folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import AdmZip from 'adm-zip';
import { createDesk } from '../app/server.js';
import { refuseByPath, checkFolder, switchFolder, SETTING, otherSpaceFolders } from '../app/core/workspace-folder.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const put = (dir, rel, text) => { const f = path.join(dir, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

test('folder: each kind of folder that cannot hold your files is refused, with the reason in plain words', () => {
  const data = tmp('apd-wf-data-');
  const base = { root: ROOT, dataDir: data, deskDataDir: data, home: '/home/owner', mounts: [] };
  const cases = [
    ['reports', 'not_absolute'],
    ['/', 'drive_root'],
    ['/media/usb', 'drive_root'],
    ['/home/owner', 'home'],
    ['/etc/apd', 'system'],
    ['/usr/local/files', 'system'],
    [path.join(ROOT, 'my files'), 'program'],
    [path.join(data, 'people', 'p2', 'work', 'workspace'), 'data'],
    [path.join(data, '..', 'shared-backups', 'x'), 'backups', { backupsDirs: [path.join(data, '..', 'shared-backups')] }],
    ['/srv/files/asha', 'other_person', { others: ['/srv/files/asha'] }],
    ['/srv/files/current/inner', 'nested', { current: '/srv/files/current' }],
    ['/srv/nas/desk', 'network', { mounts: [{ dir: '/srv/nas', type: 'cifs' }, { dir: '/', type: 'ext4' }] }],
  ];
  for (const [p, code, extra] of cases) assert.equal(refuseByPath(p, { ...base, ...extra }), code, p);
  // Windows paths, judged by their words
  const win = { platform: 'win32', root: 'C:\\apdesk', dataDir: 'C:\\apdesk\\data', deskDataDir: 'C:\\apdesk\\data', home: 'C:\\Users\\owner' };
  assert.equal(refuseByPath('D:\\', win), 'drive_root');
  assert.equal(refuseByPath('c:\\windows\\files', win), 'system');
  assert.equal(refuseByPath('C:\\Program Files\\x', win), 'system');
  assert.equal(refuseByPath('C:\\apdesk\\app\\x', win), 'program');
  assert.equal(refuseByPath('\\\\nas\\share\\desk', win), 'network');
  assert.equal(refuseByPath('D:\\My files', win), null);
  // the desk's own folder is always fine: it is the way back
  assert.equal(refuseByPath(path.join(data, 'workspace'), base), null);
  // on the disk: a file of that name, a place where no folder can be made, a network folder without the owner's yes
  const scratch = tmp('apd-wf-disk-');
  fs.writeFileSync(path.join(scratch, 'a-file'), 'x');
  const disk = { root: ROOT, dataDir: data, deskDataDir: data, mounts: [] };
  assert.equal(checkFolder(path.join(scratch, 'a-file'), disk).code, 'not_folder');
  assert.equal(checkFolder(path.join(scratch, 'a-file', 'below'), disk).code, 'cannot_make');
  const ok = checkFolder(path.join(scratch, 'new folder'), disk);
  assert.equal(ok.ok, true); assert.equal(ok.exists, false);
  const net = checkFolder(path.join(scratch, 'x'), { ...disk, mounts: [{ dir: scratch, type: 'nfs4' }] });
  assert.equal(net.code, 'network'); assert.match(net.reason, /network/);
  assert.equal(checkFolder(path.join(scratch, 'x'), { ...disk, mounts: [{ dir: scratch, type: 'nfs4' }], confirmNetwork: true }).ok, true, 'the owner may confirm a network folder');
  // a link cannot lead into a refused folder
  fs.symlinkSync(path.join(data), path.join(scratch, 'link-to-data'));
  assert.equal(checkFolder(path.join(scratch, 'link-to-data', 'x'), disk).code, 'data');
  for (const c of [net, checkFolder(path.join(scratch, 'a-file'), disk)]) assert.ok(!c.reason.includes(scratch), 'no path in the reason');
  fs.rmSync(scratch, { recursive: true, force: true }); fs.rmSync(data, { recursive: true, force: true });
});

test('folder: copy then switch keeps every file; a failed copy, or Panic, keeps the old folder', async () => {
  const data = tmp('apd-wf-data-'); const ws = path.join(data, 'workspace');
  put(ws, 'reports/a.md', 'report A'); put(ws, 'drafts/deep/b.txt', 'x'.repeat(5000)); put(ws, 'top.csv', 'a,b'); fs.mkdirSync(path.join(ws, 'empty'), { recursive: true });
  const store = () => { const m = new Map(); return { m, set: (k, v) => m.set(k, v) }; };
  const check = { root: ROOT, deskDataDir: data, mounts: [] };

  // a failed copy: the second file fails; nothing is switched and nothing is left behind
  const failTo = path.join(tmp('apd-wf-'), 'files');
  const s1 = store(); const st1 = { workspace: ws, dataDir: data };
  let n = 0;
  await assert.rejects(switchFolder({ storage: st1, settings: s1, target: failTo, copy: true, check, copyFile: (a, b, f) => { if (++n === 2) throw Object.assign(new Error('disk'), { code: 'ENOSPC' }); fs.copyFileSync(a, b, f); } }),
    (e) => e.code === 'copy_failed' && /stay in the folder in use/.test(e.message) && /full/.test(e.message));
  assert.equal(st1.workspace, ws); assert.equal(s1.m.size, 0, 'the choice is not saved');
  assert.ok(!fs.existsSync(failTo), 'what the copy made is gone again');

  // Panic: refused before anything moves
  await assert.rejects(switchFolder({ storage: st1, settings: s1, target: failTo, copy: true, check, panic: { halted: true } }), (e) => e.code === 'halted');
  // Panic during the copy
  const ac = new AbortController();
  const panic = { get halted() { return ac.signal.aborted; }, signal: ac.signal };
  await assert.rejects(switchFolder({ storage: st1, settings: s1, target: failTo, copy: true, check, panic, copyFile: (a, b, f) => { ac.abort(); fs.copyFileSync(a, b, f); } }), (e) => e.code === 'halted');
  assert.equal(st1.workspace, ws); assert.equal(s1.m.size, 0); assert.ok(!fs.existsSync(failTo));

  // a folder that already holds a file of the same name: nothing is copied over it
  const clashTo = tmp('apd-wf-clash-'); put(clashTo, 'top.csv', 'mine');
  await assert.rejects(switchFolder({ storage: st1, settings: s1, target: clashTo, copy: true, check }), (e) => e.code === 'clash');
  assert.equal(fs.readFileSync(path.join(clashTo, 'top.csv'), 'utf8'), 'mine');

  // copy then switch
  const to = path.join(tmp('apd-wf-'), 'My files');
  let stopped = 0;
  const s2 = store(); const st2 = { workspace: ws, dataDir: data };
  const r = await switchFolder({ storage: st2, settings: s2, target: to, copy: true, check, stopJobs: () => ++stopped });
  assert.equal(r.ok, true); assert.equal(r.copied.files, 3); assert.equal(stopped, 1, 'jobs are stopped before the switch');
  assert.equal(st2.workspace, to); assert.equal(s2.m.get(SETTING), to); assert.equal(r.old, ws);
  for (const rel of ['reports/a.md', 'drafts/deep/b.txt', 'top.csv']) assert.equal(fs.readFileSync(path.join(to, rel), 'utf8'), fs.readFileSync(path.join(ws, rel), 'utf8'), rel);
  assert.ok(fs.existsSync(path.join(to, 'empty')), 'empty folders come along');
  assert.ok(fs.existsSync(path.join(ws, 'reports/a.md')), 'the old folder is left in place');
  // back to the desk's own folder: the choice is cleared
  const back = await switchFolder({ storage: st2, settings: s2, target: ws, copy: false, check });
  assert.equal(back.folder, ws); assert.equal(s2.m.get(SETTING), null);
});

const call = (desk) => async (p, { body, session = true } = {}) => {
  const r = await fetch(desk.url() + p, { method: body !== undefined ? 'POST' : 'GET', headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(session ? { 'x-apd-session': desk.session } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
};

test('folder: only the owner\'s window changes it; backup and restore follow the chosen folder', async () => {
  const dataDir = tmp('apd-wf-desk-');
  const target = path.join(tmp('apd-wf-chosen-'), 'Desk files');
  let desk = await createDesk({ dataDir, port: 0, quiet: true, env: {}, modules: ['backup'] });
  await desk.start();
  try {
    let c = call(desk);
    put(path.join(dataDir, 'workspace'), 'reports/a.md', 'report A');
    // an agent's tool or another program: no tool, no exposed door, and the route answers 403
    const tools = desk.core.modules.tools ? [...desk.core.modules.tools.keys()] : [];
    assert.ok(!tools.some((t) => /folder|workspace/.test(t)), tools.join(','));
    assert.ok(!Object.keys(desk.core.modules.api('backup') || {}).some((k) => /folder|switch/i.test(k)));
    for (const [p, body] of [['/api/m/backup/folder', undefined], ['/api/m/backup/folder/check', { path: target }], ['/api/m/backup/folder/switch', { path: target, copy: true }]]) {
      assert.equal((await c(p, { body, session: false })).status, 403, p);
    }
    assert.equal((await c('/api/settings', { body: { [SETTING]: target } })).status, 400, 'the plain settings route does not take it');
    assert.ok(!fs.existsSync(target));

    const before = (await c('/api/m/backup/folder')).json;
    assert.equal(before.folder, path.join(dataDir, 'workspace')); assert.equal(before.chosen, false); assert.equal(before.files, 1);
    assert.equal((await c('/api/m/backup/folder/check', { body: { path: path.join(dataDir, 'people', 'x') } })).json.code, 'data');
    assert.equal((await c('/api/m/backup/folder/check', { body: { path: target } })).json.ok, true);
    const sw = await c('/api/m/backup/folder/switch', { body: { path: target, copy: true } });
    assert.equal(sw.status, 200, JSON.stringify(sw.json)); assert.equal(sw.json.copied.files, 1); assert.equal(sw.json.restarting, true);
    assert.equal(desk.restartRequested, 'folder');
    assert.equal(fs.readFileSync(path.join(target, 'reports', 'a.md'), 'utf8'), 'report A');
    const act = desk.core.storage.get("SELECT title, detail FROM activity WHERE action = 'backup.folder'");
    assert.ok(act && !String(act.title + act.detail).includes(target), 'the activity line names no path');
    await desk.stop();

    // the desk starts again: every module's ctx.workspace is the chosen folder, and a backup holds its files
    desk = await createDesk({ dataDir, port: 0, quiet: true, env: {}, modules: ['backup'] });
    await desk.start(); c = call(desk);
    assert.equal(desk.core.storage.workspace, target);
    const st = (await c('/api/m/backup/folder')).json;
    assert.equal(st.folder, target); assert.equal(st.chosen, true); assert.equal(st.missing, false);
    put(target, 'deals/nda.txt', 'NDA');
    const made = (await c('/api/m/backup/now', { body: {} })).json;
    assert.equal(made.folder, target);
    const names = new AdmZip(path.join(desk.core.storage.backupsDir, made.name)).getEntries().map((e) => e.entryName);
    assert.ok(names.includes('workspace/reports/a.md') && names.includes('workspace/deals/nda.txt'), names.join(','));
    // a restore puts the files back into the chosen folder, and keeps the choice
    fs.rmSync(path.join(target, 'deals', 'nda.txt'));
    const prev = (await c(`/api/m/backup/preview/${made.name}`)).json;
    const r = (await c(`/api/m/backup/restore/${made.name}`, { body: { previewId: prev.previewId } })).json;
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.folder, target);
    assert.equal(fs.readFileSync(path.join(target, 'deals', 'nda.txt'), 'utf8'), 'NDA');
    assert.equal(desk.core.settings.get(SETTING), target);
    // another space on this PC sees this folder as taken
    assert.ok(otherSpaceFolders(dataDir, path.join(dataDir, 'people', 'p2', 'work')).includes(target));
  } finally {
    await desk.stop();
    fs.rmSync(dataDir, { recursive: true, force: true }); fs.rmSync(path.dirname(target), { recursive: true, force: true });
    fs.rmSync(dataDir + '-backups', { recursive: true, force: true });
  }
});

test('folder: a chosen folder that cannot be reached leaves the desk on its own folder, and says so', async () => {
  const dataDir = tmp('apd-wf-desk-');
  const scratch = tmp('apd-wf-gone-'); fs.writeFileSync(path.join(scratch, 'blocker'), 'x');
  let desk = await createDesk({ dataDir, port: 0, quiet: true, env: {}, modules: ['backup'] });
  desk.core.settings.set(SETTING, path.join(scratch, 'blocker', 'files'));   // a folder that cannot exist
  await desk.stop();
  desk = await createDesk({ dataDir, port: 0, quiet: true, env: {}, modules: ['backup'] });
  await desk.start();
  try {
    assert.equal(desk.core.storage.workspace, path.join(dataDir, 'workspace'));
    assert.deepEqual(desk.core.workspaceFolder, { chosen: true, missing: true });
    const st = (await call(desk)('/api/m/backup/folder')).json;
    assert.equal(st.missing, true);
  } finally { await desk.stop(); fs.rmSync(dataDir, { recursive: true, force: true }); fs.rmSync(scratch, { recursive: true, force: true }); fs.rmSync(dataDir + '-backups', { recursive: true, force: true }); }
});

test('folder: links are never followed; a link out of the folder is not copied, a loop of links cannot hang the desk', async () => {
  const { listFiles, copyAndCompare } = await import('../app/core/workspace-folder.js');
  const data = tmp('apd-wf-links-'); const ws = path.join(data, 'workspace'); const outside = path.join(data, 'outside');
  put(ws, 'note.txt', 'mine'); put(outside, 'id_rsa', 'PRIVATE KEY\n');
  fs.mkdirSync(path.join(ws, 'sandbox', 'r', 'run'), { recursive: true }); fs.mkdirSync(path.join(ws, 'sandbox', 'l'), { recursive: true });
  fs.symlinkSync(outside, path.join(ws, 'sandbox', 'r', 'run', 'out'), 'dir');            // a link out of the folder
  fs.symlinkSync(path.join(outside, 'id_rsa'), path.join(ws, 'key'), 'file');             // a linked file
  fs.symlinkSync('.', path.join(ws, 'sandbox', 'l', 'a'), 'dir'); fs.symlinkSync('.', path.join(ws, 'sandbox', 'l', 'b'), 'dir');   // a loop
  const t0 = Date.now(); const l = listFiles(ws);
  assert.ok(Date.now() - t0 < 2000, 'a loop of links returns at once');
  assert.deepEqual(l.files.map(f => f.rel), ['note.txt']);
  assert.equal(l.links, 4, 'the links are counted, so the owner can be told');
  const dest = path.join(data, 'new', 'files');
  const r = await copyAndCompare(ws, dest);
  assert.equal(r.files, 1); assert.equal(r.links, 4);
  assert.ok(!fs.existsSync(path.join(dest, 'sandbox', 'r', 'run', 'out', 'id_rsa')), 'the file behind the link is not copied in');
  assert.ok(!fs.existsSync(path.join(dest, 'key')));
  // the folder being copied into: a link where a folder of the copy goes is not written through
  const dest2 = path.join(data, 'new2'); const away = path.join(data, 'away'); fs.mkdirSync(away); put(ws, 'reports/a.md', 'A');
  fs.mkdirSync(dest2); fs.symlinkSync(away, path.join(dest2, 'reports'), 'dir');
  await assert.rejects(copyAndCompare(ws, dest2), (e) => e.status === 409);
  assert.deepEqual(fs.readdirSync(away), [], 'nothing written through the link');
  fs.rmSync(data, { recursive: true, force: true });
});
