# Contract: the media door

`app/core/media-door.js` is the desk's own local gateway for media: pictures, picture edits, video, speech and music (and "listen", a recording turned into words, for Voice). Modules call it; only the door talks to a media provider. One small adapter per provider lives in `app/core/media/`. Prices are data (`app/core/media/prices.json`).

## Getting it

```js
import { mediaFor } from '../../app/core/media-door.js';
const { media, close } = mediaFor(ctx);   // ctx.media when the space hands it over; else a door built from the module's context
// close() in the module's deactivate
```

The core builds one door per space with `mediaForCore(core)`: model keys (Gemini, Cloudflare, OpenRouter) come from the model door and stay in the core; ElevenLabs from the service key store; costs go into the `calls` table so the day and month limits see them. Until a space hands `ctx.media` to modules, `mediaForModule(ctx)` gives the same door with service keys and added APIs only (model-key providers show Needs a key), and every priced call asks one spend approval, which the approval door counts in the limits. Such a door cannot write to `calls`, so a cost not known is held there (`unknown_cost`) until the space hands over `ctx.media`. Each module's door keeps its own jobs, plans and added APIs (Studio's and Voice's are apart) until then. With the shared door, Studio lists and stops only the jobs of its own presses. A module the person made gets `make`/`submit` without `saveTo`, `asked` and `owner` (core/modules.js `mediaFacade`), so its files go under `make/` after the door's own ask and every send asks.

## Calls

```js
const job = await media.make({
  kind: 'picture'|'edit'|'video'|'speech'|'music'|'listen',
  prompt,                       // the words (not for listen)
  inputs?: [{ path | data, kind: 'picture'|'voice', name?, mime? }],   // files in the person's own folder only, up to 14
  rights?: true,                // the tick: "I have the right to use the faces and voices in these files"; required with any input
  provider?, model?, size?: '1024x1024', seconds?, voice?, language?,
  owner?: true, agentId?, chatId?, signal?,   // signal: the caller's stop; it stops the job as stop(id) does, and no file is written
  saveTo?,                      // an absolute path inside the workspace the caller already had approved (Voice); else make/<yyyy-mm>/
  asked?,                       // an approval id the caller already got for this send (net.post naming the provider)
});
// job = { id, kind, state: 'making'|'done'|'failed'|'stopped', line, provider, providerName, model,
//         cost: { line, minor, approved }, files: ['make/2026-12/picture-20261210-091500-ab12.png'], text? (listen), created, updated }
const j = await media.submit(sameArgs);   // the job at once; the work goes on in the background
media.estimate({ kind, provider, model?, prompt?, seconds? })
// -> { free: true, line: 'free', said?, trains? } | { amount, currency, line: 'about €2.96', each, per, providerCurrency, read, source } | { unknown: true, line: 'cost not known', why? }
media.check({ kind, provider?, model?, prompt?, seconds? })   // the estimate, or the refusal make() would give (offline, no_key, paid_off, unknown_cost, limit), with nothing asked or sent
media.plan(provider)   // 'free' when the person marked his free plan, else null
media.uploadLine({ kind, provider, inputs? })   // "Stays on this PC" | "Stays on your own network" | "Words and 1 picture go to Google"
await media.list()   // [{ id, name, where: 'pc'|'lan'|'online', sends, note, kinds: { picture: { state, why, cost, model } } }]
                     // state: Ready, Needs a key, Off, Held, Not on this PC
media.jobs(); media.job(id); media.stop(id); await media.resume(id?); media.gallery({ kind? })
// the person's own choices; a module calls these only from a route where arg.owner is true:
media.setComfy({ on, baseUrl }); media.saveGraph(kind, graphJson); media.setPlan('elevenlabs', 'free'|null);
media.addApi({ id, name, baseUrl, kinds, model, keyHow: 'bearer'|'header:<name>'|'none', price: { each, per, currency } | null }, key); media.removeApi(id)
```

`make()` throws `aborted` when the job was stopped. Errors carry `code` and `status`, and the message is one plain line: `bad_kind`, `bad_input`, `halted`, `no_consent`, `off`, `not_own`, `no_graph`, `offline`, `no_key`, `no_provider`, `paid_off` (`held: true`), `unknown_cost` (`held: true`), `limit` (`held: true`), `not_approved`, plus the provider's `key_refused`, `no_credit`, `limit`, `provider`.

## Order of checks in make()

1. Kind, Panic (`halted`), words.
2. Inputs: read only from the person's own folder; any picture or voice needs `rights: true` (`no_consent`, nothing sent). The tick and its time go into the item's card.
3. Where: ComfyUI only when the person said yes (`setComfy({ on: true })`) and its address is this PC or the host of one of his own LAN nodes (`network.lanNodes`). Offline: an online provider is refused before any call; ComfyUI on loopback is let through the process guard only while its call runs (`allowLocalEngine`).
4. Key. A model key (Gemini, Cloudflare, OpenRouter) comes in the owner's rotation order (`keyOrder` of the model door): lists, estimates and `check()` only read the order; `make()`/`submit()` take one turn and keep that key for the job's price, send, poll and stop. Each item sent counts on its key (`countKeyCall`), as a chat call does, so "Least used today" moves on. A 429 or a refused key (401/403) on a model key rests it in the model door (`cool`: a minute at a limit, unless "One key only"; ten minutes when refused), so the next make takes the next key.
5. Money (below).
6. Upload line: an online provider that gets files asks one `net.post` approval titled with the provider and what goes ("Send to Google: Words and 1 picture go to Google"), unless `asked` names an approved, unused, recent `net.post` that names the provider.
7. Saving: one `file.write` approval for `make/<yyyy-mm>/<name>` (month in the owner's zone), unless `saveTo`.

## Money

- Free: ComfyUI; an added API whose address is this PC or the host of one of the person's own LAN nodes and that has no price entered (a private address that is not his node counts as online, and so does the model gateway's port `GATEWAY_PORT` on this PC or a LAN node: the gateway may call a paid key, so its cost is not known unless he entered a price); Cloudflare when its key is marked Free tier (daily allowance); Gemini speech when its key is on the free tier; ElevenLabs when the person marked his free plan.
- Priced: a price in `prices.json` (per picture, second, 1000 characters or clip) in the provider's own currency with the day read, turned into the owner's currency with `usdRates` in `providers.json`. Lines never show "$": a currency whose sign is "$" shows its code.
- Not known: no price, or no rate for the owner's currency.
- Paid model calls off: a priced or not-known call is not made (`paid_off`). A limit reached (`overLimit()` of the model door, which reads the approval door's totals too): `limit`.
- Under the per-item limit with a known price: made, and its cost written to `calls` (purpose = kind). Above it, a cost not known, or a door built from a module's context: one `spend` approval for that item (with the amount when known). An item approved with its amount is counted by the approval door, so its `calls` row carries 0; a not-known one carries null, and the limits (`overLimit()`, `usage().atList`) count it at the highest list price of one item of its kind in `prices.json` (`media/ceiling.js`; a kind with no price at the highest item on the list), in the owner's currency, rounded up: an estimate, never written as its cost. A failed call costs nothing and writes no row.

## Jobs

Kept in kv (`core.media` / the module's `media.jobs`), newest 200. A job that waits on a provider (ComfyUI prompt id, Gemini video operation) is polled again after a restart; any other job left making is marked stopped. Panic stops every job (and asks ComfyUI to drop the prompt) and refuses new ones.

## Files

`workspace/make/<yyyy-mm>/<kind>-<date>-<time>-<4 hex>.<ext>` and a card `<file>.json` beside it: words, kind, provider, model, `madeWith`, cost line, time and zone, the rights tick. The folder is the gallery. Nothing is posted anywhere.

## Providers (`app/core/media/`)

| file | kinds | key | where |
|---|---|---|---|
| `comfy.js` | picture, edit (built-in graphs); video, music, speech with a graph the person saved | none | this PC or his LAN node |
| `cloudflare.js` | picture (Flux), speech (MeloTTS) | model key `cloudflare` (base URL holds the account id) | online |
| `gemini.js` | picture, edit, video (long job; the key goes only to the API's own origin), speech, music | model key `gemini` | online; free-tier line `FREE_TIER_WORDS` on its card |
| `openrouter.js` | picture, edit | model key `openrouter` | online, paid |
| `elevenlabs.js` | speech, listen | service key `elevenlabs` | online |
| `added.js` | picture, edit, speech, as data (Studio: POST `/api/m/studio/make/api`, `/make/api/remove`) | the person's key in `secrets` (kind `media-key`), never given back | online, or this PC / his own LAN node |

An adapter is `{ id, name, sendsTo, where, kinds, defaults, key, base(meta), run(req, io), poll?(remote, io), stop?(remote, io) }`. `run` returns `{ model, files: [{ data, ext }], text? }` or `{ model, remote }` for a long job.
