# Contract 3: the approval door, and Panic

Every action with a side effect asks `app/core/approval-door.js` first. The door is the only place that knows the security level, the auto-approve window, the spend limits, and the rule that nothing goes to a person without the owner's click.

## Call

```js
const d = await ctx.approval.request({
  agentId, chatId?, jobId?,
  action: 'file.write' | 'file.delete' | 'file.read.outside' | 'shell.run' | 'browser.open' | 'browser.act'
        | 'net.post' | 'send.person' | 'spend' | 'module.toggle' | 'install' | 'login' | 'calendar.write'
        | 'record.change' | 'schedule.repeat' | 'memory.lesson' | 'custom' | 'code.run'
        | 'desktop.session' | 'desktop.hold',
  title: 'Write rack-suppliers.xlsx',        // one line the owner reads
  detail?: 'Workspace › reports',            // one more line
  payload?: { path, to, body, amount, currency, url, command, ... },   // shown on the card; secrets are redacted
  amount?, currency?,                        // for 'spend'
  signal?                                    // Panic cancels a waiting request
});
// d = { ok: true, how: 'level' | 'auto' | 'owner', id }  or  { ok: false, reason: 'denied' | 'timeout' | 'halted' | 'over_limit' | 'aborted', id }
```

A module's `ctx.approval` is the door given to that module (`forModule(id)` in `app/core/modules.js`): each approval it asks for carries `module: <id>` in the rows the door returns while it waits (`listPending`, the SSE `approval` event), so the shell can put the dot on that module's menu place. Nothing in a request sets it. It is kept in memory only (no column): a waiting row from a previous run is already `timeout`.

A request that must ask creates a pending approval (storage table `approvals`), emits SSE `approval`, and resolves when the owner decides from any screen (the top-bar badge, the chat card, Tasks › Waiting for you, Home). A job that is waiting is marked `waiting`. Requests time out after 24 hours as `timeout`.

## Levels

| action | Open | Careful | Strict |
|---|---|---|---|
| `file.write` inside the workspace | allow | **ask once per job or chat turn** | ask |
| `file.delete` (always to the Bin, never erased) | allow | ask | ask |
| `file.read.outside` (a folder outside the workspace) | ask once per folder, then remembered | ask once per folder | ask every time |
| `shell.run` | ask | ask | ask |
| `browser.open` a site | allow | allow for sites already visited, else ask | ask |
| `browser.act` (click, type, submit; never a login or payment form) | allow | ask once per task | ask |
| `net.post` (an API write that is not a message to a person) | allow | ask | ask |
| `calendar.write`, `module.toggle`, `login` | ask | ask | ask |
| **`record.change`** (an agent's tool adds or changes the owner's customer records: contacts, companies, deals, notes) | **ask, always** | **ask, always** | **ask, always** |
| **`schedule.repeat`** (an agent's turn makes a schedule that repeats; a one-time reminder does not ask) | **ask, always** | **ask, always** | **ask, always** |
| **`memory.lesson`** (an agent's turn saves a standing lesson or instruction; an ordinary remembered fact does not ask) | **ask, always** | **ask, always** | **ask, always** |
| **`custom`** (anything with no named action; treated as always-ask until each caller has its own name) | **ask, always** | **ask, always** | **ask, always** |
| **`code.run`** (a program run from the Code module: an agent's `code_run` and Run on the Code page, both in the Code sandbox, and an Aider edit of a workspace folder) | **ask, always** | **ask, always** | **ask, always** |
| **`install`** (a desk update, a module's packages, a local engine or model, any program) | **ask, always** | **ask, always** | **ask, always** |
| **`send.person`** (mail, chat message, post, SMS, call: anything a person receives) | **ask, always** | **ask, always** | **ask, always** |
| **`desktop.session`** (an agent uses one program window on this PC for one goal and one time limit: the Desktop module) | **ask, always** | **ask, always** | **ask, always** |
| **`desktop.hold`** (one step in that window: a control named send, post, pay, buy, delete, submit, install or change password; Enter, Delete, a key with a modifier, typed text with a line break, or typed text that starts a formula or holds a web address) | **ask, always** | **ask, always** | **ask, always** |
| **`spend`** | within limits: allow; over: **ask, always** | within: ask; over: ask | ask |

"Ask once" is keyed by `(action, agentId, jobId or chatId)` and remembered until that job or chat turn ends. The core ends a job's grants when the job ends. A module that runs chat turns calls `ctx.approval.endScope(chatId)` when each turn ends; that call can only make the door ask again. As a backstop a grant never lasts longer than 15 minutes.

The level is **Open on first run**. It changes only in Settings › Security through `POST /api/settings/security` which is served by the shell and requires the browser's session token. Nothing else can change it: `approval-door.js` exports the setter only behind a symbol that `app/core/settings-routes.js` holds. No request body, chat message, URL flag, header or module context can raise or lower the level. There is no skip parameter (such as a `skipGate` on search), and no chat phrase opens auto-approve: the door ignores message text.

## A strict job

A module that starts a job with `ctx.jobs.start({ ..., strictApprovals: true })` makes every action with a side effect in
that job ask the owner, whatever the level and any open auto-approve window, and the job keeps no "ask once" grant. The
request must carry the job's id (`jobId`). A module tells the option is there by `ctx.jobs.takes.includes('strictApprovals')`
(and `ctx.approval.strictJobs === true`). It can only make the door ask more, never less. A repeating schedule and a standing
lesson or instruction ask through `schedule.repeat` and `memory.lesson` (they always ask); a one-time reminder and an
ordinary remembered fact have no door action and are not covered by any level, strict or not.

## Deciding once

`decide(id, decision, how, from)` changes a row only while it is pending. Deciding again returns the row as it is with
`already: true`, writes no activity line and resolves nothing. `from` names a linked phone (PHONE.md); the activity line then
says "Decided on the phone "<name>"".

## Counts for the Scorecard

`ctx.approval.countsBetween(fromIso, toIso)` -> `[{ agentId, asked, denied }]`, read-only: per agent, the approvals created
between the two times (from included, to not) that asked the owner. What the level, auto-approve or Incognito granted
without asking is not counted.

## Auto-approve window

A control beside the level: **15 minutes**, **1 hour**, **today**, or off. While the window is open, actions that Careful or Strict would ask for are allowed with `how: 'auto'`, and a line is written to the activity log. The window never covers the always-ask actions (`ALWAYS_ASK` in approval-door.js: `send.person`, `install`, `code.run`, `record.change`, `schedule.repeat`, `memory.lesson`, `custom`, `desktop.session`, `desktop.hold`) or `spend` over the limit, and "ask once" never covers them either. The one plain line that says so (`WINDOW_NEVER`, also in `state().windowNever` and so in `/api/state` under `security`) is what the auto-approve dialog and Settings › Security show. Outside tools' card for a tool server at a new web address and Playbooks' card when an agent starts a playbook ask as `custom`. Installing or removing a module is an `install` (the Module Store asks the Admin's own door). Every `install` (a desk update, UPDATES.md; a module's packages; the local engine or a model; any program) asks the owner each time, at every level and inside the window. Its card says what will be installed and from where: the title names the thing (and its size for a download), the detail names the host, and the payload carries the address (a download the desk fetches itself, `core/downloads.js`, keeps the address in its own record: its card's payload is the file and its size, so no screen is given the raw address). The door makes sure the detail says where it comes from: the asker passes `from` (a host or registry, for example `registry.npmjs.org`) beside `title` and `detail`, or the host of `payload.url` is used; the door puts "From <it>." in front of the detail unless the detail already names it. When neither is there, the card says "Where it comes from was not stated." `from` is not part of the payload, so it does not change what `assertGranted` checks. A download the owner starts with a button that already names the file is one card per file, never two. The one exception to a card is the standing yes of the downloads service (below). It is set only from the Settings route and the chip under the message box, both served by the shell with the session token.

## The standing yes for update downloads

`downloads.start(spec, { standingYes: 'update.background' })` is the only way a download is queued without a card. It is accepted only for `kind: 'desk-update'` and only while the owner-only setting `update.background` is on (UPDATES.md); the download then carries the marker `owner switch: update.background` in place of an approval id, and the activity log gets one line (`update.download`, how `owner switch`). No approval row is made. Any other name, any other kind, the switch off, or a module (`downloads.forModule(id).start` refuses the option) is refused with `forbidden`. A paused download whose switch has since gone off asks the owner on Resume. Installing a downloaded update still asks every time.

## Spend limits

Settings › Payments: `spend.perItem`, `spend.perDay`, `spend.perMonth`, stored in hundredths of the main unit of the owner's currency (the currency in Settings › General, which a fresh desk takes from the computer, never a fixed one). When the owner has set none, the usual amounts for that currency apply (`SPEND_USUAL` in `app/core/settings.js`, for example 25, 50 and 200 for USD); a currency with no usual amounts has none (all 0), so every spend asks until he sets his own. A day or month limit of 0 means no limit is set, never a limit reached: the model door then makes no paid model call (MODEL-DOOR.md, Spend), because a model call's cost is not known before it is made and cannot be asked about first. A change of currency clears limits the owner set in the old one, the same way. The door sums `spend` approvals granted today and this month plus estimated paid-model cost; today and this month start at midnight in the owner's zone (Settings › General), the same clock as the model door (`dayStart`). Above any limit the request asks, whatever the level or window. The Payments module ships off; while it is off, any `spend` request with `amount > 0` asks.

## Send to a person

Mail, Telegram, WhatsApp, social posts, SMS, calls, calendar invites to others: the module drafts, posts a `draft` card in the chat and a row in Outreach or the module's list, and calls `request({ action: 'send.person' })`. The owner's click on "Approve and send" is what resolves it. A module that sends without a granted `send.person` approval id is a bug the safety reviewer looks for: senders must call `ctx.approval.assertGranted(id, 'send.person', payload)` right before the send, with the exact payload they gave to `request`. The grant is for that one item: a different recipient, subject or body, a missing payload, or a second use is refused (`not_granted`). Grants live in memory: after a restart the item must be approved again.

## A program on this PC

The Desktop module (`modules/desktop/`, listed on Windows and macOS only) asks with two kinds, both always-ask: at every level, inside an auto-approve window, never "once", and decided at the desk only (PHONE.md, `DESK_ONLY`).

- **`desktop.session`**: one agent, one goal, one program window, one time limit. Payload: `{ program, window, goal, minutes, reads, binding }`. `binding` (window handle, process number, path, start time) stays in the payload, so `assertGranted` compares the window the owner allowed, but the card never draws it as rows. The buttons read "Allow this session" and "Not now". The ask carries a signal that ends it after five minutes (the door ends a waiting ask on abort, as `aborted`).
- **`desktop.hold`**: one step in that window. Payload: `{ window, control, verb, chars }`. No typed text and no picture ever goes into a payload: payloads are stored.
- **`shown`** (memory only): the exact text a `type` or `set` step will type. Only the Desktop module's own door may pass it, and only with `desktop.hold`. Only the desk's own window receives it (`listPending({ shown: true })` from `GET /api/approvals` and `GET /api/state` with the window token), and the Desktop module gets it back only in the yes, so it types only the text that was on the card. In the window the shell keeps it in its own map by approval id, never in `ui.state`. A module page runs in that same window: what the window draws (a card, through `ui.approvalCard` or on the page) and the window token are within its reach, which is why the module check reads an added module's page code before it can be switched on and marks one that draws ask cards or calls the desk's own routes. It is never stored, logged, sent as an event, or given to the phone or Home, and it is gone at decide, cancel, timeout, Panic or restart. A typing card without it offers Deny only, with one line saying so. The card's other fields (the window's title and the control's name) are an ordinary payload: stored with the approval and part of the approval event, like any card's fields.
- The module calls `assertGranted(id, 'desktop.session', payload)` once, at the start, and before each step reads `ctx.approval.get(id).status === 'approved'`. A Panic after the grant reads `halted` there, even for a grant already checked (it was given before the last Panic).
- Neither kind is in `USED_LATER`: Panic's activity line does not count them. Panic ends the session itself (the module's `ctx.panic.onStop`).

## Panic

`app/core/panic.js` has one call: `panic.stopAll(reason)`. It aborts the master signal (every job, model call, fetch, browser and child process gets a child of it), runs every `onStop` hook, marks running jobs `stopped`, cancels waiting approvals as `halted`, and sets `halted = true`. While halted, the model door, the job runner and the approval door refuse new work with `halted`. `panic.resume()` clears it. Routes: `POST /api/panic`, `POST /api/panic/resume`, `GET /api/panic`. The Panic button sits at the top right of every screen and works on every page, including during onboarding and inside an agent's computer view.

**Stopped by Panic.** A waiting approval that Panic cancels keeps its row with status `halted` and how `halted` (also when it was waiting inside a job whose signal Panic aborted). Nothing is approved or resumed by itself, and a `halted` row can never be decided or used by `assertGranted`. The owner sees these items (title, agent, action, when) under "Stopped by Panic" in the top-bar Waiting for you list and on Settings › Security, with "Dismiss" and "Dismiss all" and no Approve. Dismissing sets how to `dismissed`; the row and its activity line stay. On Resume one notice says how many waiting items Panic cancelled, if any. Routes (Safety module): `GET /api/m/safety/stopped`, `POST /api/m/safety/stopped/dismiss` with `{ id }` or `{ all: true }`, owner only. `ctx.approval` gains `listStopped()` and `dismissStopped(id | 'all')`, which only take a reminder off the list.

**Grants end at Panic.** Panic also drops every grant that was given but not yet used (by the level, the window or the owner), ends every "ask once" scope and forgets the sites opened at Careful, so nothing approved before Panic runs by itself after Resume, even if a module tries again. `assertGranted` on such an id fails (`not_granted`) with "This approval ended when Panic was pressed. Approve it again to go ahead."; `ctx.approval.get(id)` reports such an id with status `halted`, so a module that checks the status itself is refused too; a grant given after Resume works as usual. The stored row keeps its status `approved`. One activity line says what ended, with counts and no ids ("Panic ended 1 approval not yet used. They need your approval again."): it counts only grants of the actions whose senders check them again before they act (`send.person`, `install`, `login`, `record.change`, `schedule.repeat`, `memory.lesson`, `custom`); a grant such as `browser.open` or `file.write` was acted on when it was given. An approved spend that Panic ended still counts toward the day and month totals, so approving it again counts it twice: the limits are never counted short. The owner's auto-approve window is his setting and is not changed by Panic.

## What a module cannot do
- **Decide.** `ctx.approval` has `request`, `assertGranted`, `state`, `listPending`, `get(id)` (read-only), `listStopped` and `dismissStopped` (a reminder only). Only the owner's routes decide.
- **Reach core tables with SQL.** `ctx.db` refuses SQL that names `secrets`, `settings`, `approvals`, `activity`, `kv`, `migrations` or `modules`, refuses ATTACH, VACUUM and most PRAGMAs, and allows only SELECT on `agents`, `jobs`, `calls`. Backup and Vault are named in the core as the two modules with the plain door.
- **Fake the shell's safety state.** Modules cannot emit the event types `panic`, `security`, `approval`, `modules`, `settings`, `agents`, `job`, `restart`.
- **Write without the owner.** Every non-GET request to `/api` must carry the session of the desk's own page. `POST /api/panic` is the one exception: anything on this PC may stop the desk; only the owner resumes. `/router/v1` is open to local programs and reaches only the free router.
- **Spend by odd amounts.** A `spend` whose amount is missing, not a number, zero, negative, or in another currency always asks. Paid model calls stop once the day's or month's spend limit is reached.
- **Climb out of an allowed folder.** The folder allow-list compares resolved paths.

Also closed:
- **The card shows exactly what runs.** The payload is stored and shown in full; nothing is cut, and a payload over 256 KB is refused (`too_large`). Fields are hidden only for the actions `login` and `file.read.outside`, and only by exact name (`password`, `token`, `otp` ...). For `send.person`, `shell.run`, `net.post`, `spend`, `file.write` and the rest, the owner sees everything he is approving.
- **SQL scripts.** `ctx.db.exec` runs a script one statement at a time and checks each just before it runs; `prepare`, `run`, `get` and `all` take one statement; modules cannot create triggers or views.
- **Cross-site reads.** A request that a browser marks as coming from another site is refused for `/api`, `/router` and `/modules`, reads included.
- **Event types** are one plain word.

- **Paired browsers.** The desk hands its page, its session and its data only to a browser it knows: a browser is remembered by an HttpOnly cookie once it is paired, either by the launcher the owner clicked (the one-time link in `data/first-open.txt`, mode 0600, used once and renewed) or by the code shown in the desk's own window or in Settings (five wrong tries lock for a minute). Asking first for `/` pairs nothing. Every `/api` and `/modules` request needs that cookie; writes also need the session. Open without it: `POST` and `GET /api/panic`, the pairing page, static shell files, and `/router/v1` (free router only). So a program on this PC, or code run in the Code sandbox, cannot read chats or act as the owner. `createDesk({ pairing })` is off by default for tests; `app/server.js` turns it on (set `APD_PAIRING=off` to run without it).

Known and accepted: a module timer that ignores `ctx.panic` keeps ticking after Panic (everything it tries through the doors is refused while halted); a program already running on the owner's PC with access to his files can read the data folder directly (the Python process sandbox is such a program, which its approval card says).

## Activity log

Every decision (`level`, `auto`, `owner approve`, `owner deny`, `timeout`, `halted`) and every Panic is a row in `activity` with time, agent, action, title, and how. Settings › Backup › Activity log shows it.
