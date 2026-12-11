# The module check: one copy

This folder is the only copy of the logic that checks an AP Desk module or skill before it is added. The desk's Module Store (`modules/store/server.js`) uses it, and the module kit (`apdesk-module-kit`, handed out by the Store from `modules/store/kit/`) carries a copy made from it. Plain ESM, no dependencies. It reads files and asks Node to parse them (`node --check`, which runs nothing); it never loads a module's code.

| file | what |
|---|---|
| `check.mjs` | `checkModule(dir, options)` (Shape, What it can do, Signed by, Runs clean, plus a plain `label`), `openTarget(zipOrFolder, { tmpRoot })`, `printReport`, `HONEST` (the kit's closing paragraph) and `HONEST_DESK` (the Store's) |
| `jslex.mjs` | the small JavaScript reader that sets comments and strings apart |
| `files.mjs` | listing without following links, copying, hidden characters |
| `zip.mjs` | the zip reader (stored and deflated only; climbing, absolute, backslash, link, twin and encrypted entries refused) |
| `sig.mjs` | folder signatures (Ed25519, the same key format as the desk's updates) |
| `skill.mjs` | the skill check (text only) and `deskSkill()` for the Agents module's own-skill route |
| `desk-facts.mjs` | the kit's fallback facts about the desk (ids, numbers, places); the desk passes its own lists instead |

Options the kit passes and the desk does not: `keys` (a key file, the kit's `--key`), `runner` (the kit's locked-down run, `tools/lib/sandbox.mjs`, which stays in the kit: the desk never runs a module to check it). The desk passes `trusted` (the keys in `app/core/update-keys.json`), `testhost` (the sha256 of the kit's `tools/testhost.js`, read from the kit zip), `deskModules`, `deskNumbers`, `deskVersion` and `notRun`.

A check that differs between the desk and the kit is a bug: change it here; the kit's copy is made from this folder.
