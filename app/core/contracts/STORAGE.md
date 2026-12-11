# Contract 4: storage

One SQLite file and one workspace folder per space (contracts/PEOPLE.md). Nothing else is written outside them, except the browser profiles of agents' computers (inside the space's data folder too). This version opens one space, the main one, in the data folder below.

```
<install>/                   for example C:\apdesk; the repository root
  install.bat  start.sh  README.md   one starter per system: install.bat on Windows, start.sh on Linux and macOS
  app/                       the shell and the four doors: server.js, core/, ui/ (a release zip adds docs/ with the licences)
    vendor/                  open-source browser code copied in, with licences (pages load it from /vendor/...)
  modules/                   the 42 module folders, one each
  node_modules/              installed packages (made by setup; never edited)
  setup/                     start.bat, stop.bat, uninstall.bat (Windows), start.command, stop.command, stop.sh (macOS, Linux), setup.bat, reinstall.bat, the package list
  data/                      everything the owner owns (override: APD_DATA=<path>)
    apd.sqlite               settings, agents, chats, jobs, leads, memory, approvals, activity, secrets
    workspace/               every file an agent makes or the owner gives (the default; the owner may choose another folder, below)
    profiles/<agentId>/      browser profiles for agents' computers (never the owner's Chrome)
    bin/                     deleted files wait here (restore from Files > Bin)
  backups/                   zips and sealed files made by Settings > Backup. Outside data/ on purpose: delete data/, restore, and it is back
```
`ctx.dataDir`, `ctx.workspace`, `ctx.backupsDir` and `ctx.root` give these paths: the first three are those of the space the module was switched on in. Never build them by hand: `ctx.workspace` is the one source for the files folder, wherever the owner put it.

## Where your files are saved

The files folder (`ctx.workspace`) is `<data>/workspace` unless the owner chose another folder on this PC in Settings ›
Where your files are saved. Each space chooses its own. The choice is the space's setting `workspace.folder` (absolute
path, or none for the default); it lives only in that space's `apd.sqlite`, never in the repository, a log, an activity
line or an error text. `app/core/workspace-folder.js` holds the checks and the switch; `openSpace()` reads the choice at
start and sets `storage.workspace`, from which every module's `ctx.workspace` is built. A chosen folder that cannot be
reached at start (a drive not plugged in) is never made: the space uses `<data>/workspace` until it is back, and the
Settings page says so.

- **Who may change it.** Only the owner's own window: `GET /api/m/backup/folder`, `POST /api/m/backup/folder/check`
  `{ path, confirmNetwork }`, `POST /api/m/backup/folder/switch` `{ path, copy, confirmNetwork }`. A request without the
  window's session (an agent, another program) gets 403. No tool, no exposed function and no plain setting reaches it
  (`POST /api/settings` refuses the key). A restore never changes it.
- **Refused folders**, each with a plain reason: a path that is not whole; the top of a drive; the home folder itself; a
  folder the computer uses (Windows, Program Files, ProgramData; /etc, /usr, /var ...); inside the install folder; inside
  the desk's data folder (except the space's own `workspace`, which is the way back); inside a backups folder; a folder
  another space uses, or one holding it; a folder inside the one in use, or holding it; a file of that name; a place where
  no folder can be made or written. A network folder (a `\\server\share` path; on Linux an nfs, cifs, sshfs ... mount) is
  refused unless the owner ticks "I understand". Links are followed first, so a link cannot lead into a refused folder.
- **The switch.** Panic refuses it. Running and waiting jobs are stopped. "Copy my files there and switch" copies every
  file without replacing any (a file of the same name there stops it before it starts), then compares count and sizes;
  any failure, or Panic during the copy, removes what the copy made and leaves the old folder in use. "Switch without
  copying" makes the folder. Then the choice is saved and the desk restarts, so every module opens on the new folder. The
  old folder is never deleted; the answer names it.

## The layout of the files folder

`modules/files/layout.js` exports `LAYOUT` and `ensureLayout(workspace)`: the folders `reports tables drafts inbox
documents mail deals templates meetings knowledge` and one short `README.txt` at the top, made where missing and never
changed once there. Modules keep the names they use (`reports`, `inbox`, `knowledge`, `meetings`, `playbooks`, `sites`,
`voice`, `sandbox`); a module writes into the folder of the layout that fits, through `ctx.workspacePath(...)`.

## The door

```js
ctx.db.exec(sql)                                 // DDL
ctx.db.prepare(sql)                              // node:sqlite statement: .get(...), .all(...), .run(...)
ctx.db.run(sql, ...params) / .get(sql, ...params) / .all(sql, ...params)
ctx.db.transaction(fn)                           // runs fn inside BEGIN/COMMIT
ctx.db.migrate(version, sqlOrFn)                 // once per (module, version); versions are small integers
ctx.kv.get(key, fallback) / ctx.kv.set(key, value) / ctx.kv.del(key)   // JSON values, namespaced by module
ctx.workspace                                    // absolute path
ctx.workspacePath('reports', 'x.pdf')            // joins and refuses '..' and absolute escapes
```

Tables a module makes are named `m_<id>_<thing>`. The door refuses SQL from a module that names another module's table: it may not write it, and may not read it either (`OTHER_MODULE_READS` in `app/core/storage.js` is empty: Memory asks Chat for a chat's options with `settings(chatId)`). A module that needs another's data asks for it through `ctx.modules.api(id)`. Core tables (`settings`, `agents`, `jobs`, `approvals`, `activity`, `secrets`, `calls`, `modules`, `kv`, `migrations`) belong to the core; modules read them through `ctx` helpers, not SQL, so the core can change them.

Rows store times as ISO strings in UTC and the UI shows them in the owner's zone (Settings › General). Money is stored as integer minor units with a currency code.

## Secrets

Provider keys, logins and tokens live only in the `secrets` table (`id, kind, provider, label, value, created, enabled`). The Vault module shows and edits them. `value` never appears in a route response, a log, an SSE event or a backup unless the owner ticks "Include keys" and sets a password for that backup; such a backup is sealed (scrypt + AES-256-GCM) and cannot be read without the password. The zip the owner receives has no data folder at all.

## Backup and restore

Settings › Backup: "Back up now" writes `<install>/backups/apd-<date>.zip` (`ctx.backupsDir`), or `apd-<date>.sealed` when the owner sets a password (the whole zip sealed, so it is not a zip; the password is never kept and is asked again to look into it or restore it), holding `apd.sqlite` (a consistent copy made with `VACUUM INTO`) and `workspace/` (the files folder in use, wherever it is) and `module-data/` (added modules' own folders, restored file by file, never through a link), without `secrets` unless ticked, without `profiles/`. With keys, the keys are opened with the space's own key file (its data folder, not the files folder's parent); a key that stays sealed to this PC refuses the backup with keys (`keys_closed`). "Restore" takes a zip, stops jobs, swaps the file and the files into the folder in use, and restarts the module set. Both answers name that folder (`folder`). Acceptance 17: back up, delete the data folder, restore: chats and leads are back. "Keys" in the backups folder's ledger of backups made here, and on the list, means keys actually in the file (a `secrets` row, `router.apiKey`, or a LAN node's `apiKey`), not that the box was ticked; a sealed file not made here shows "May hold keys" until its password is given.

## Who owns what

| core | settings, agents, jobs, approvals, activity, secrets, calls, modules, kv |
| chat | m_chat_* |
| research | m_research_*, workspace/reports |
| tasks, flows | m_tasks_*, m_flows_* |
| sales | m_sales_*, workspace/drafts |
| memory | m_memory_* |
| files | workspace, bin |
| every other module | m_<id>_* |
