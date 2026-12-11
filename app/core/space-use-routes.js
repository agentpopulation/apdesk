// AI space on this PC (Settings, above "Where your files are saved") and the folder line of the first-start greeting.
// Registered from app/server.js inside routesOf, so each person's window is answered from their own space:
//   GET  /api/space-use                 the last count (counted now if none, or older than FRESH_MS): kinds, total, drives,
//                                       folder, limit and the hardware line. The Admin sees the whole desk; another person
//                                       sees their own space.
//   POST /api/space-use/count           count again now (the "Count again" button)
//   POST /api/space-use/limit { gb }    "Warn me when AP Desk uses more than __ GB"; gb null or '' clears it. Admin only.
//   GET  /api/ai-folder                 the folder agents keep their files in: { folder, usual, usualFolder, chosen, missing, files, empty,
//                                       readme } (files and empty leave out the README.txt the Files layout writes; readme: it is there)
//   POST /api/ai-folder/check { path, confirmNetwork }   the same checks as Settings, Where your files are saved
//   POST /api/ai-folder { path, confirmNetwork }         use that folder from now on. Only while the folder in use holds no
//                                       files (first start): nothing is moved or deleted. With files in it, the owner uses
//                                       Settings, Where your files are saved, which offers to copy them. The desk restarts.
// No key and no path goes into a log, an event or an error text; the owner's own screen is given the folder in full.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { sendJson } from './modules.js';
import { countSpace, drives, KINDS, checkLimit, limitLine, downloadLine, hardwareLine, GiB } from './space-use.js';
import { SETTING as FOLDER_SETTING, defaultWorkspace, checkFolder, switchFolder, otherSpaceFolders, listFiles } from './workspace-folder.js';
import { README as LAYOUT_README } from '../../modules/files/layout.js';

export const LIMIT_SETTING = 'space.warnGb';
export const FRESH_MS = 5 * 60000;
const BUDGET_MS = 4000;
const counts = new WeakMap();   // storage -> { whole: {at, r}, own: {at, r}, running: { whole, own } }

/** The folders of one count: the whole desk (every space, every backups folder) or one person's own space. */
export function areasOf(c, whole) {
  const D = c.houseDataDir || c.storage.dataDir;
  if (whole) {
    const ws = [c.storage.workspace, defaultWorkspace(c.storage.dataDir), ...otherSpaceFolders(D, c.storage.dataDir)];
    const bk = [c.houseBackupsDir || c.storage.backupsDir, c.storage.backupsDir];
    try { for (const p of fs.readdirSync(path.join(D, 'people'))) for (const n of ['backups', 'personal-backups']) bk.push(path.join(D, 'people', p, n)); } catch {}
    return { dataDir: D, workspaces: ws, backups: bk, modelsDir: path.join(D, 'llama', 'models') };
  }
  return { dataDir: c.storage.dataDir, workspaces: [c.storage.workspace, defaultWorkspace(c.storage.dataDir)], backups: [c.storage.backupsDir], modelsDir: path.join(D, 'llama', 'models') };
}

/** Count (or reuse a count younger than FRESH_MS); two asks at once share one walk. */
export async function spaceCount(c, whole, { force = false, budgetMs = BUDGET_MS } = {}) {
  let slot = counts.get(c.storage); if (!slot) counts.set(c.storage, slot = { running: {} });
  const k = whole ? 'whole' : 'own';
  if (!force && slot[k] && Date.now() - slot[k].at < FRESH_MS) return slot[k];
  if (slot.running[k]) return slot.running[k];
  const a = areasOf(c, whole);
  slot.running[k] = (async () => {
    try {
      const r = await countSpace({ dataDir: a.dataDir, workspaces: a.workspaces, backups: a.backups, budgetMs });
      const places = [{ label: 'the desk\'s data folder', dir: a.dataDir }, { label: 'your files', dir: c.storage.workspace }, { label: 'backups', dir: whole ? (c.houseBackupsDir || c.storage.backupsDir) : c.storage.backupsDir }];
      const d = await drives(places);
      const md = (await drives([{ label: 'models', dir: a.modelsDir }])).rows[0] || null;
      slot[k] = { at: Date.now(), r, drives: d, modelsDrive: md };
      return slot[k];
    } finally { slot.running[k] = null; }
  })();
  return slot.running[k];
}

// the warning is the whole desk's: kept in the main space's settings (the Admin's Work space), read from there by every space
const limitOf = (c) => { let raw = null; try { raw = (c.settings.house || c.settings).get(LIMIT_SETTING); } catch {} const v = checkLimit(raw); return v.ok ? v.value : null; };

/** The answer for the card. */
function answer(c, whole, x) {
  const { r } = x; const gb = limitOf(c);
  return {
    whole, at: new Date(x.at).toISOString(),
    kinds: KINDS.filter(k => whole || !k.whole).map(k => ({ id: k.id, label: k.label, bytes: r.kinds[k.id].bytes, files: r.kinds[k.id].files, more: r.kinds[k.id].more, unreadable: r.kinds[k.id].unreadable })),
    total: r.total, cut: r.cut, unreadable: r.unreadable, links: r.links,
    drives: x.drives.rows, drivesMissed: x.drives.missed,
    limit: { gb, over: !!gb && r.total.bytes > gb * GiB, line: limitLine(gb, r.total), canSet: whole },
    hardwareLine: hardwareLine(x.modelsDrive, r.total, whole),
  };
}

/** The sentence for a download's approval card, from the whole desk's count, counted now (briefly): a count from a few
 *  minutes ago may miss a model that arrived since. Only when a warning is set; a walk already running is shared. */
export async function downloadNote(c, size) {
  const gb = limitOf(c); if (!gb) return null;
  try { const x = await spaceCount(c, true, { force: true, budgetMs: 2000 }); return downloadLine(gb, x.r.total.bytes, size); } catch { return null; }
}

/**
 * routes(c, { sessionOk, whole }) — whole(req): true when this window's person is the Admin (the whole desk's figures).
 */
export function spaceUseRoutes(c, { sessionOk, whole = () => false }) {
  const owner = (req, res) => { if (sessionOk(req)) return true; sendJson(res, { error: 'Only the owner at this desk can do this, from the desk window.' }, 403); return false; };
  const deskData = () => c.houseDataDir || c.storage.dataDir;
  const folderChecks = () => ({ root: c.root, deskDataDir: deskData(), backupsDirs: [c.storage.backupsDir, c.houseBackupsDir].filter(Boolean), others: otherSpaceFolders(deskData(), c.storage.dataDir) });
  const chosenNow = () => { const v = c.settings.get(FOLDER_SETTING); return typeof v === 'string' && v ? v : null; };
  const folderState = () => {
    const usualFolder = defaultWorkspace(c.storage.dataDir); const chosen = chosenNow();
    // the README.txt the Files layout writes is the desk's own, not a file of his; one he changed counts
    const own = (f) => { if (f.rel !== 'README.txt') return false; try { return fs.readFileSync(f.abs, 'utf8') === LAYOUT_README; } catch { return false; } };
    let files = 0; let readme = false;
    try { const all = listFiles(c.storage.workspace).files; readme = all.some(own); files = all.filter(f => !own(f)).length; } catch { files = null; }
    return { folder: c.storage.workspace, usual: path.resolve(c.storage.workspace) === path.resolve(usualFolder), usualFolder, chosen: !!chosen,
      missing: !!(chosen && path.resolve(chosen) !== path.resolve(c.storage.workspace)), files, empty: files === 0, readme, suggest: path.join(os.homedir(), 'Documents', 'AP Desk files') };
  };
  return {
    'GET /api/space-use': async (req, res) => { if (!owner(req, res)) return; const w = whole(req); sendJson(res, answer(c, w, await spaceCount(c, w))); },
    'POST /api/space-use/count': async (req, res) => { if (!owner(req, res)) return; const w = whole(req); sendJson(res, answer(c, w, await spaceCount(c, w, { force: true }))); },
    'POST /api/space-use/limit': async (req, res, { body }) => {
      if (!owner(req, res)) return;
      if (!whole(req) || c.settings.house) return sendJson(res, { error: 'The Admin of this PC sets this warning, from their Work space, for the whole desk. Nothing was saved.' }, 403);
      const v = checkLimit(body?.gb);
      if (!v.ok) return sendJson(res, { error: v.reason }, 400);
      if (c.settings.get(LIMIT_SETTING) !== v.value) {
        c.settings.set(LIMIT_SETTING, v.value);
        c.approval.activity({ action: 'space.limit', title: v.value ? `Warn when AP Desk uses more than ${v.value} GB` : 'No warning about the space AP Desk uses', how: 'owner' });
      }
      sendJson(res, answer(c, true, await spaceCount(c, true)));
    },
    'GET /api/ai-folder': (req, res) => { if (!owner(req, res)) return; sendJson(res, folderState()); },
    'POST /api/ai-folder/check': (req, res, { body }) => {
      if (!owner(req, res)) return;
      sendJson(res, checkFolder(body?.path, { ...folderChecks(), current: c.storage.workspace, dataDir: c.storage.dataDir, confirmNetwork: body?.confirmNetwork === true }));
    },
    'POST /api/ai-folder': async (req, res, { body }) => {
      if (!owner(req, res)) return;
      if (c.incognito) return sendJson(res, { error: 'The folder is not changed in Incognito: it keeps nothing.', code: 'incognito' }, 403);
      const st = folderState();
      if (st.files !== 0) return sendJson(res, { error: 'Your folder already holds files. Change it in Settings › Files folder: there you choose whether your files are copied. Nothing was changed.', code: 'not_empty' }, 409);
      let r;
      try {
        r = await switchFolder({ storage: { workspace: c.storage.workspace, dataDir: c.storage.dataDir }, settings: { set: (k, v) => c.settings.set(k, v) }, panic: c.panic,
          stopJobs: () => { let n = 0; for (const status of ['running', 'waiting']) for (const j of c.jobs.list({ status, limit: 1000 })) { try { c.jobs.stop(j.id, 'The folder for files is changing'); n++; } catch {} } return n; },
          target: body?.path, copy: false, confirmNetwork: body?.confirmNetwork === true, check: folderChecks() });
      } catch (e) { return sendJson(res, { error: e.message, code: e.code, network: !!e.network }, e.status || 400); }
      if (r.unchanged) return sendJson(res, { ...folderState(), ok: true, unchanged: true, restarting: false });
      c.approval.activity({ action: 'backup.folder', title: 'The folder for your files was changed', how: 'owner', detail: 'At first start, before any file was saved; nothing was moved or deleted' });
      c.events.emit('backup', { folder: true });
      c.log('files folder changed', 'no copy (the folder in use was empty)');
      c.restart?.('folder');
      sendJson(res, { ok: true, folder: r.folder, usual: path.resolve(r.folder) === path.resolve(defaultWorkspace(c.storage.dataDir)), restarting: !!c.restart });
    },
  };
}
