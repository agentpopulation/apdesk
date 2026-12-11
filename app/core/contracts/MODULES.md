# Contract 1: how a module plugs in

A module is a folder `modules/<id>/` with a `module.json`, and usually a `server.js` and a `ui.js`. Other files (helpers, fixtures, tests) may sit beside them. Nothing else in the app knows about a module except through this contract.

```
modules/<id>/
  module.json     the manifest
  server.js       export async function activate(ctx) -> { deactivate() }   (optional)
  ui.js           ES module loaded by the browser when the module is on     (optional)
  *.test.js       node:test files, run by `npm test`
```

## module.json

```json
{
  "id": "mail",
  "number": 17,
  "name": "Mail",
  "description": "Inbox, drafts and allowed senders. Nothing is sent without you.",
  "kind": "switch-on",          "core" = always on, cannot be switched off from the store; "switch-on" = the owner switches it on and off (it may still ship on, see defaultOn); "parked" = never started, and not listed in the Store or Settings
  "defaultOn": false,           what a fresh install does for a "switch-on" module (Check-up ships on)
  "menu": [{ "id": "mail", "label": "Mail", "order": 90 }],   extra places in the top menu while on (official eight never move)
  "pages": ["mail"],            page ids this module's ui.js renders
  "settings": [{ "id": "mail", "label": "Channels and mail" }],   sections it adds to Settings
  "agentTabs": [],              tabs it adds to the agent page, e.g. "computer"
  "tools": ["mail_draft", "mail_send"],   Coordinator tools it registers (names only; registration is in server.js)
  "requires": [],               other module ids that must be on
  "platforms": ["win32", "darwin"],   the module is listed only on these systems (Node's process.platform names); leaving it out means every system
  "npm": { "nodemailer": "^6.9.16" },  npm dependencies this module needs; they are listed in the root package.json
  "attribution": ["nodemailer (MIT) https://github.com/nodemailer/nodemailer"],
  "boot": true,                 only for a module that adds something to every screen (a mic button, a lock overlay): the shell loads its ui.js at start and calls its exported boot(ui)
  "status": "works" | "partial" | "stub"   how far the module works, kept as data: the Store says Ready only for a built-in "works", draws no chip for "partial" and does not list a built-in "stub"
}
```

There is no version field: a module has the version of the desk it ships in.

**Commands.** A module may declare `"commands": [{ "name": "advisor", "hint": "Hand this work to your advisor" }]` in module.json (name: lower case letters, digits and `-`, up to 24 characters; hint: plain text, up to 80 characters) and expose `command(name, { text, chatId, agentId, signal })` on its API. When the owner types `/name` and text at the very start of the message box, Chat hands the text to that module (only while the module is on and exposes `command`) and shows what comes back: a string, or `{ text, card, cards }`. No model sees it. `ctx.modules.list()` and `/api/modules` carry each module's `commands` (an empty list when it declares none), so a custom module's commands are found wherever its folder is.

The official menu is fixed: Chat, Research, Tasks, Sales, Files, Agents, Models, Settings. A core module owns each: `chat` -> Chat, `research` -> Research, `tasks` -> Tasks, `sales` -> Sales, `files` -> Files, `agents` -> Agents, `models` -> Models, and Settings is the shell's. A switch-on module may add a menu place after the eight (Mail, Calendar, Social, Everyday, ...) which appears only while the module is on.

## server.js

```js
export async function activate(ctx) {
  ctx.route('GET', '/inbox', async (req, res, { query, params, body }) => ctx.json(res, { items: [] }));
  ctx.tool({ name: 'mail_draft', description: '...', parameters: {...json schema...}, async run(args, call) { ... } });
  ctx.expose({ listDrafts() {...} });            // other modules reach it with ctx.modules.api('mail')
  const timer = setInterval(..., 60_000);
  return { async deactivate() { clearInterval(timer); } };
}
```

`ctx` holds, and only holds:

| field | what |
|---|---|
| `ctx.id`, `ctx.manifest`, `ctx.dir`, `ctx.port` | this module; the desk's own port |
| `ctx.route(method, path, handler)` | registers `/api/m/<id><path>`; removed on deactivate. Handler gets `(req, res, { query, params, body })`; `body` is parsed JSON. Use `ctx.json(res, data, status?)` to answer. Throwing answers 500 with `{ error }`. Paths may have `:param`. |
| `ctx.db` | the storage door, see STORAGE.md. Tables are prefixed `m_<id>_`, each dash in the id written as an underscore (`hello-notes` owns `m_hello_notes_...`); the SQL guard refuses another module's tables. `ctx.db.migrate(version, sql)` runs once per version. |
| `ctx.kv.get(key, fallback)`, `ctx.kv.set(key, value)` | settings that belong to this module, namespaced |
| `ctx.workspace` | absolute path of the workspace folder; `ctx.workspacePath(...parts)` resolves inside it and refuses to escape |
| `ctx.model` | the model door, see MODEL-DOOR.md. `ctx.model.keys` is `{ list }` for every module; only the Models and Vault modules that ship with the desk (`KEY_MODULES` in model-door.js, named in the core) get `add`, `toggle`, `remove` and `tier`. An added module never does, whatever its folder is called. |
| `ctx.approval` | the approval door, see APPROVAL-DOOR.md |
| `ctx.media` | the media door, see MEDIA-DOOR.md: makes pictures, edits, clips, speech or music through the person's media providers. A module the person added gets `make` and `submit` without `saveTo` or `asked`, and none of the person's own choices (`setComfy`, `saveGraph`, `setPlan`, `addApi`, `removeApi`) |
| `ctx.panic` | `ctx.panic.signal` (aborted on Panic), `ctx.panic.onStop(fn)` to kill child processes and browsers, `ctx.panic.halted`, `ctx.panic.child(signal)` (a signal that aborts on Panic or when the one you pass aborts) |
| `ctx.jobs` | background jobs that outlive the browser: `ctx.jobs.start({ kind, title, agentId, chatId, input, run, quiet })`, `ctx.jobs.list()`, `ctx.jobs.get(id)`. See below. `quiet: true` marks a job the desk starts for its own upkeep (the nightly memory tidy): no finish notice, no menu count, not on Home or in the brief, listed under Housekeeping in Tasks; a quiet job that fails is still shown. A quiet job's `input` must be an object. Never mark work the owner asked for as quiet. |
| `ctx.events.emit(type, data)` | pushes to every open browser over SSE (`/api/events`). Types a module may emit: `chat`, `toast`, and its own names. The core alone emits `panic`, `security`, `approval`, `modules`, `settings`, `agents`, `job` and `restart`; a module that emits one of these gets a `reserved_event` error. |
| `ctx.events.on(fn)` | `fn(type, data)` for every event the desk emits, run in this module's space |
| `ctx.agents` | `list()`, `get(id)`, `update(id, patch)`, `create(agent)`, `remove(id)`, `systemPrompt(id, extra)`: the roster (name, role, personality, instructions, model main and fallback, tools) |
| `ctx.settings.get(key)` | read-only view of app settings (theme, role, online, level, limits). Writing goes through the shell's Settings routes only, with one exception: `ctx.settings.setOwnerText('business.about', text)` stores what the owner typed about his business when he answers the desk's question in a chat. It accepts that one key only, plain text, at most 600 characters, and may be called only from a route where `owner` is true. No other setting can be written by a module. |
| `ctx.secrets.get(name)`, `.set(name, value)`, `.has(name)`, `.list()` | credentials that belong to this module (SMTP password, bot token). Stored in the `secrets` table; never put them in `kv`, logs, events or route answers. |
| `ctx.serviceKey(id)` | the owner's key for a dedicated service that is not a chat model: search (`serper`, `tavily`, `brave`, `exa`, `jina`) or audio (`elevenlabs`, `deepgram`, `cartesia`, `assemblyai`). Null when he has not added one. Added on the Models page or in Keys and logins through `/api/keys/services`; also picked up from the environment (`SERPER_API_KEY` ...) for that run. `ctx.services.list()` gives the masked list. |
| `ctx.serviceKeyRefused(id, why)` | tell the desk the service refused the key it was given (`why` is `'refused'`) or its allowance ran out (`'allowance'`): that key rests and the next one is used |
| route arg `owner` | `true` when the request carries the shell's session token (the owner clicked it in the desk). Routes that delete, reveal a secret, restore, or change what agents may do must refuse when `owner` is false. |
| `ctx.tool({ name, description, parameters, run, agents? })` | registers a Coordinator tool. `run(args, call)` where `call = { agentId, chatId, signal, emitCard(card) }`. Return a plain object; the Coordinator shows it. Tool names use letters, digits and underscores only (`research_deep`), because some providers refuse dots. `agents: ['closer']` makes it a tool for those agents only: `ctx.modules.tools()` lists it with its `agents`, Chat offers it only to them, and `runTool` refuses it for any other agent (`not_for_agent`; a run with no agent is the owner's own). |
| `ctx.untool(name)` | removes one of this module's own tools while it stays on |
| `ctx.chatCard(chatId, card)` | posts a card into a chat (`{ kind: 'table'|'progress'|'file'|'draft'|'actions'|'text', ... }`). The Chat module renders kinds it knows; unknown kinds render as text. |
| `ctx.expose(api)` | the object other modules reach with `ctx.modules.api(id)`; it runs in this module's space |
| `ctx.modules.api(id)` | the object another module exposed, or `null` if that module is off |
| `ctx.modules.isOn(id)` | |
| `ctx.modules.list()`, `ctx.modules.tools()`, `ctx.modules.runTool(name, args, call)` | every module with its state; every registered Coordinator tool; run one by name (refused while Panic holds) |
| `ctx.readBody(req, limit?)` | the raw request body, up to `limit` bytes (default 64 MB), for a route that takes a file |
| `ctx.log(...)` | prefixed console log |
| `ctx.plainFailure(e)` | a failure as `{ code, line }`: one plain line for the screen and a short code, the same as the model door says it. Never a path, a system code or program text; put the raw message in `ctx.log`. |
| `ctx.activity(title, detail?)` | one line in the owner's activity log, in plain words |
| `ctx.requestRestart(reason)` | stop cleanly and start again (the launcher restarts the desk). For the Backup module after a restore; call only from a route where `owner` is true. In tests it only sets `desk.restartRequested`. |
| `ctx.dataDir`, `ctx.backupsDir`, `ctx.root` | built in: the data folder, the backups folder (outside data), the install folder. An added module (below): `ctx.dataDir` is a folder of its own, `<data>/module-data/<id>`, made in each space when it starts; `ctx.backupsDir` and `ctx.root` are `undefined` |
| `ctx.deskDataDir` | built in: the desk's whole data folder, which holds every person's space (`PEOPLE.md`); for keeping it closed, never for reading. `undefined` for an added module |
| `ctx.houseBackupsDir` | built in: in another person's space, the Admin's backups folder (outside the data folder), so Files keeps it closed too; `null` in the Admin's own space. `undefined` for an added module |
| `ctx.fetch(url, init)` | `fetch` that respects online/offline (throws `offline` when the desk is offline) and is aborted by Panic. A custom module (below) reaches only the hosts its `module.json` names under `hosts` (`host_not_listed` otherwise) |
| `ctx.incognito` | read-only: `true` in an Incognito space (PEOPLE.md), so a module can refuse what Incognito cannot keep, in plain words |
| `ctx.moduleFolder` | the built-in Module Store only (never another module, never a custom one): the house-wide door to the modules folder. See "Custom modules" |

### What waits for the owner: `waiting()`

A module with items that wait for the owner (drafts, findings, questions) exposes `waiting()` beside its other functions. Home reads it through `ctx.modules.api(id)` and shows one feed.

```js
waiting() -> [{ id, kind: 'draft'|'finding'|'question', title, place, at,
               actions: [{ label, icon, call, needsShow }] }]
```

- `id` is the module's own id for the item; the screen never shows it. `title` is one plain line. `place` is the page address that opens the item (`#/mail/drafts/…`). `at` is a time in milliseconds; the screen shows it in the owner's zone.
- `call` is the module's own route for the action (`{ method, path }`); the feed posts to it as the owner's window would. It gives no new right: the route keeps its own checks and its own approval.
- `needsShow: true` on every action that sends to a person: the full text is opened first, and the item shown is the item sent. An action never sends without it.
- Sent, posted and dropped items are not returned. At most 20 items, newest first.
- An item with an open approval is not returned: Home shows it as that approval.

### A check for saved keys and names in files: `scan`

`ctx.modules.api('store').scan({ files: [{ path, text }] })` answers `{ hits: [{ file, kind, line, text }], limits }`. A hit says which file and line hold something that looks like one of the desk's saved keys or a person's details; `text` is plain words for the owner, never the value found. A caller that shares or exports files asks for the owner's second tick when there is a hit, and for every share when the Store is off. The scan is for built-in modules only: a custom module gets no Store api (`ctx.modules.api('store')` is `null`).

### A page read by the browser: `readPage`

`ctx.modules.api('browser').readPage(url, { agentId, signal })` answers `{ url, title, text }`. When the page shows a real human check it answers `{ url, blocked: 'human-check', hint }` with no `text` field: `hint` is one plain line for the owner, the page is handed to the person, and nothing from that page reaches a model. A caller that offers a one-press read keeps it held until `readPage` reports this shape.

### Jobs
```js
const job = await ctx.jobs.start({
  kind: 'research.deep', title: 'Research edge data centres', agentId: 'scout', chatId,
  input: { question },
  async run(job) {                       // runs now, keeps running when the browser closes
    job.progress(0.1, 'Planning');       // 0..1 and a line of detail
    job.signal;                          // aborted by Panic or by the owner's Stop
    job.card({ kind: 'progress', ... }); // live card in the chat this job came from
    return { reportPath };               // stored as the job's output; shown in Tasks and in the chat
  }
});
```
Statuses: `running`, `waiting` (needs the owner: an approval), `done`, `failed`, `stopped` (Panic or Stop), `interrupted` (the server restarted under it; never silently resumed).

## ui.js

Loaded by the shell from `/modules/<id>/ui.js` when the module is on. It exports:

```js
export const pages = {
  mail: { title: 'Mail', async render(el, ui) { ... }, unmount() {} }
};
export const settings = { mail: { title: 'Channels and mail', async render(el, ui) {} } };
export const agentTabs = { computer: { title: 'Computer', async render(el, ui, agent) {} } };
export const chatCards = { 'mail.draft': (card, ui) => HTMLElement };   // optional renderers for cards this module posts
```

`ui` is the shell kit (`app/ui/kit.js`): `ui.api(path, opts)` (JSON fetch to `/api/...`), `ui.h(tag, attrs, ...children)`, `ui.card`, `ui.pill`, `ui.meter`, `ui.sw`, `ui.seg`, `ui.table`, `ui.toast`, `ui.confirm`, `ui.go(page, params)`, `ui.on(eventType, fn)` (SSE), `ui.placeName(id)` (the owner's name for a menu place: his own, else the default; null when it is not a place), `ui.label(id, fallback)` (the owner's own name for a place, else the role's label, else the fallback — use it for a title that must follow a menu rename), `ui.state` (theme, role, online, level, modules on). Pages are rendered into one `.view` element inside the rounded pane; they must fill it (flex column) and never scroll the whole window. Use the CSS classes in `app/ui/shell.css` and the CSS classes in `app/ui/shell.css`. No frameworks, no build step.

## On and off

`POST /api/modules/<id>/on` and `/off` activate or deactivate at run time: routes, tools, exposed API, menu places and settings sections appear and disappear, and the shell reloads its module list (`modules` SSE event). A core module cannot be switched off from the store. A module whose `requires` are off cannot be switched on. State persists in storage.

## Rules for module authors

- A module writes only inside its own folder, `app/vendor/<name>/` for copied open-source code, and its lines in `ATTRIBUTION.md`. It does not change `app/core/`, `app/ui/shell*` or `app/server.js`; a module that needs something from the core asks for it in an issue.
- A module may be switched on in more than one space in one process (contracts/PEOPLE.md). Keep what it holds inside `activate` (closures, `ctx.db`, `ctx.kv`), never in module-level variables, and reach the core only through `ctx`.
- Every model call goes through `ctx.model`. Every action with a side effect goes through `ctx.approval`. Every long piece of work is a job. Every child process or browser registers `ctx.panic.onStop`.
- Code copied from an open-source project gets a comment at the top of the copied file naming the project and a line in `ATTRIBUTION.md`.
- Tests with `node:test` in `*.test.js` beside the code. Model-dependent behaviour is tested against a scripted fake model for plumbing only; that is never evidence that the feature works. Say "not checked" where you could not run a real model.

## Custom modules (built in or custom)

`modules/shipped.json` (`{ version, entries }`) is the one list of the module folders that ship with the desk. It is written when a release is built (and again into every zip), read by the update step (`UPDATES.md`, "Module folders the owner added stay"), and kept true by the desk's own tests: a new built-in module folder fails them until the list is written again. Every other module folder is **custom**. A folder with no record (a test folder) has nothing custom unless it carries the Store's mark.

A custom module lives under stricter rules, set in `app/core/modules.js`, not in its manifest: its id must be its folder name and never a built-in id (a built-in module is found first, so a custom folder cannot shadow one); it is never `core`, never `boot`, never on by itself (`defaultOn` is ignored); `ctx.tool` refuses a tool name its `module.json` does not list (`tool_not_listed`); `ctx.fetch` refuses a host its `hosts` does not name (`host_not_listed`; `"*"` for addresses the owner types in, `"*.example.org"` for subdomains). The module check (`app/core/module-check/`) reads its files before it is added; nothing runs it to check it.

`GET /api/modules` carries `custom: true|false` for every module and, for a custom one, `added: { from: 'file' | 'folder' | 'built here' | 'built with a model' | 'by hand', at, signedBy, label: { can, hosts, tools, signed, red, yellow }, findings, changed }` (never a path), `hosts`, and `restart: true` while a replaced copy waits for a restart. `findings` (how many the Admin accepted) and `changed` (the files that differ from the ones he added, sorted; `null` when the Store has no record) come from the Store's own record, not from `.apd-added.json`.

**The Module Store** (`modules/store`, Settings › Modules) adds them. Anyone at the desk may ask; the keeper (the Admin on screen) approves, as an `install` approval in the keeper's own space (the main space's door: another person's space has no card to decide), at every level, with no standing yes. The work happens in `<house data folder>/module-store/`: a zip is unpacked only into `module-store/tmp/apd-check-*` (5 MB at most; entries that climb out, absolute names, links, twins and odd packing are refused), checked, kept as a request (`module-store/requests/<rid>/`), and on the keeper's yes copied to `modules/<id>/` with the Store's record (`.apd-added.json`) only if every file still has the hash the check took. The module is then found in every space without a restart (`ctx.moduleFolder.rediscover()`, which is safe while the desk runs: a module that is on keeps running the code it started with) and stays off until someone with the right switches it on. Replacing a custom module keeps the old one beside it as `<id>.old-<date>` with `module.json` and its tests renamed `.old`, and says a restart is needed when the old one was on. Removing one (keeper approves) switches it off everywhere, moves its folder to `module-store/removed/`, and keeps its data unless "also remove its data" was ticked (then its `m_<id>_` tables, kv, migrations, module secrets and its folder of its own, `<data>/module-data/<id>`, go in every space open now; a link inside that folder is removed, never followed, and a folder whose real place is not under `module-data` is refused). An added module's id is small letters, digits and hyphens (`^[a-z0-9-]+$`); another id does not start. Its folder of its own keeps its files apart from the desk's database, but its code still runs in the desk process: a module with fs findings can reach other folders, so the Store's line about the desk's own powers stays. Files an added module wrote into the old place (the space's data folder) stay there. Incognito adds, builds and removes nothing.

**The check shows, the Admin decides.** Only the hard lines (`modules/store/findings.js` `hardOf`: no module.json or no usable id; a link or a file that is not plain; an id, menu place or name the desk already has; menu, pages, requires or tools not a list; a Browse skill too large to read; and, before the check, any zip refusal and any file changed between check, ask and copy) refuse a module. Every other red line is a **finding**: the request is kept, the page lists every finding under two headings ("The check did not read these files. They can do anything." for the check's own did-not-read wordings, "The check also found" for the rest, then the yellow lines), cleaned (hidden, control and direction characters become `<U+XXXX>`, a quoted name is cut to 60 characters, a line to 300). `POST /api/m/store/requests/:rid/ask` with findings needs `{ acceptFindings: <their number> }` (else 409 `code: 'findings'`); the Admin's card is titled "Add the module X (N findings)", its payload's `findings` holds every one of them (the grant binds exactly that text), and the detail says "It runs inside the desk with the desk's own powers: your files, your saved keys, the network." on every add, with or without findings. An install whose card holds findings is decided at the desk, never on the phone. Skills follow the same rule (Browse, and a file through `POST /api/m/store/skill-checked/:cid/ask`, which adds through the Agents module's guarded `addSkill(body, { grant, payload })`). `POST /api/m/store/check-folder { path }` checks a workspace folder (no link on the way or inside, not the desk's data folder or one that holds it, 2000 entries and 5 MB at most) and answers like `/check`.

**The Store's record** of each module it added is in its own kv, key `added:<id>`: `{ id, hashes: { '<relative path>': '<sha256 hex>' }, findings: [text], from, at }` (`at` in ms). The storage guard keeps it from other modules' `ctx.kv`; `.apd-added.json` in the module's folder stays for load order and the number only. Honest limit: a module with findings that opens the database itself (node:sqlite, or node:fs on the database file) can still change this record. That is what "it can act as you on this desk" means. The record belongs in the house's space: the Store writes it through the house door's `record(id, rec)` when the door has it, else in the space where the request was asked; `GET /api/modules` reads the house's record first, then the space's own.

**Skills from other modules.** `ctx.modules.api('agents').addSkill(body, { grant, payload })` adds nothing without the Admin's own yes (`how: 'owner'`, action `install`) on a card whose payload holds this very `skill` (name), `whenToUseIt` (the skill's description, `null` when it has none) and `text`; the grant is used once. This holds whatever `source` the caller names. The owner's own typed skill goes only through the Agents page's `POST /api/m/agents/skills`. The Store's Browse and From a file ask only in the Admin's own space (409 in a person's space, before any card). `GET /api/m/agents/skills/:id/file` is for the owner's window; its header has `description:` only when the skill has words of its own for it.

**Export** (`POST /api/m/store/export/:id`) is the Admin's, in the main space only (403 in a person's space). A hard link (a file with a second name) is never a plain file: it is left out and listed. Sizes are checked before any file is read. The scan (export and `POST /api/m/store/export-scan`) checks the house's saved keys only in the main space, finds a Vault login's password (not a locked one) and always answers with `limits`, the line of what it cannot see.

**A card too large.** With findings, a card whose payload would pass 250 KB has its finding lines of the same wording joined into one line that names every file; still too large, the ask answers 413 at once and nothing waits.

**Write it with a model** (`GET /api/m/store/draft/models`): an online free entry is `free` only as the model door counts it (an OpenRouter `:free` model, or a key marked Free tier); otherwise it carries `costNote` and, while paid calls are off, cannot be picked. The answer has `noPick: { text, warn }`, the line for "nothing picked", from the desk's own online and paid state. `POST /api/m/store/draft` cuts `current` to the field sizes before it goes to a model; a skill's check lines name lines of its steps box.

`ctx.moduleFolder`: `dir`, `builtIn()`, `present()`, `isMainSpace()`, `askKeeper(req)` (an `install` request in the keeper's door), `assertKeeperGranted(id, payload)` (the keeper's own yes, for that payload, once), `rediscover()`, `stopEverywhere(id)` and `dropData(id)` (custom modules only).

The check's one copy is `app/core/module-check/` (plain ESM, no dependencies; the module kit's `tools/lib` is made from it: see the README there). Its hostile samples and the words each must produce are one list, which the module kit carries for its own tests.
