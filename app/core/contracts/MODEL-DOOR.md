# Contract 2: the model door

Every model call in the app goes through `app/core/model-door.js`. No module imports an SDK, opens a socket to a provider, or reads a key. The door picks the provider and model, rotates keys, falls back, respects Online/Offline, is stopped by Panic, and always names the model that answered.

## Call

```js
const r = await ctx.model.chat({
  agentId: 'scout',             // whose model settings to use (main, then fallback); omit for the default chain
  messages: [{ role: 'system'|'user'|'assistant'|'tool', content, name?, tool_call_id?, tool_calls? }],
  tools?: [{ name, description, parameters }],   // OpenAI function shape; the door adapts per provider
  json?: true,                  // ask for a JSON object; the door also repairs/parses: r.json
  temperature?, maxTokens?,
  purpose: 'chat'|'plan'|'research'|'draft'|'council'|'embed'|'vision'|'code'|'small',  // for logs, spend and model picks
  model?: { provider, model },  // explicit pick (Models page "test this", Council seats). Still goes through the door.
  localOnly?: true,             // models on this PC only (Ollama, the desk's own engine); never a LAN node or anything online
  signal?: AbortSignal,         // chained with Panic
  onDelta?: (text) => void,     // streaming; the final r.text is complete either way
  onReset?: () => void,         // a target streamed some text and then failed: clear it, the next target streams afresh
  streamGapMs?, deadlineMs?, timeoutMs?   // per-call limits, see Time limits
});
// r = { text, json?, toolCalls: [{ id, name, args }], model: 'qwen2.5:14b', provider: 'ollama',
//       label: 'Ollama · qwen2.5:14b', local: true, usage: { input, output }, ms, attempts: [{ provider, model, ok, error? }] }
// r.local: the call stayed on this PC (Ollama or the desk's own engine).
// r.notice: one plain sentence when a model said the ask was too long for it and a later one answered.
```

`ctx.model.embed({ texts, agentId? })` -> `{ vectors, model, provider }` (Ollama embedding model or a keyed provider; the door says `unavailable` cleanly when none can).

`ctx.model.active()` -> the "Active now" list: `[{ provider, model, label, kind: 'router'|'local'|'keyed'|'lan', online: bool }]`.

`ctx.model.toolMessage(r)` -> the assistant message to send back before the tool results. Use it instead of building `tool_calls` by hand: it keeps what the provider needs on a replayed call (Gemini's `extra_content` signature).

`ctx.model.listModels(provider)` -> the model ids a provider offers, read server-side with the owner's key (OpenRouter: free ids only while paid is off). An explicit pick may carry `keyId` to use one saved key only (`model: { provider, model, keyId }`), which is how a per-key Test works. For `router`, `via: '<host id>'` calls that one built-in host only (the Router tab's Test), even while it cools down.

`ctx.model.modelCatalog(provider)` -> every model the provider gives, for the Models page's Default model box: `{ ok, models: [{ id, price: 'free'|'paid'|null }], at, needsKey, total, hiddenPaid, error }`. `price` comes only from the provider's own price fields, never guessed. Read through the door (refused Offline, cached 5 minutes). OpenRouter's list is public (`listsWithoutKey` in `providers.json`), so it is read before any key; other providers list models only to a key holder (`needsKey: true` before a key). While Paid model calls (`spend.paidModels`) is off, only OpenRouter's free ids come back.

`ctx.model.resolve(agentId)` -> `{ main: { provider, model }, fallback: { provider, model } | null, chain: [...] }`.

Errors: the door throws `ModelError` with `code` in `offline`, `halted` (Panic), `no_provider`, `all_failed`, `aborted`, `no_vision` (a picture call and no model the owner has can see), `no_local_vision` (the same with `localOnly`). A call that ends because the ask was longer than every model could take has `why: 'too_long'` and says so in one sentence. The message is a plain sentence for the owner. `r.attempts` lists everything tried.

## Providers

| id | kind | how | default |
|---|---|---|---|
| `router` | router | The built-in free models, shown as **Free API by Agent Population Desk** on the Models page and **Free API** wherever space is tight (reply labels, the line under the message box, pills, notices). Both forms live in one place: `freeRouter.name` and `freeRouter.shortName` in `providers.json`, exported as `ROUTER_NAME`. Internal ids stay `router` (`router.*` settings, `/router/v1`). The owner may also run his own OpenAI-compatible router ("Your own router"); base URL setting `router.baseUrl`, default `http://127.0.0.1:8787/v1`. Free no-sign-in models **on by default**; switch `router.enabled`. Optional key. | on |
| `ollama` | local | `http://127.0.0.1:11434` (`ollama.baseUrl`). Lists installed models. Used when Offline. | on |
| `llama` | local | "Local model on this PC": llama.cpp's own server, fetched and run by the desk on loopback, files under `<data>/llama`. After `ollama` in the chain once installed. Used when Offline. Gets `LOCAL_FIRST_MS` for its first call. | on once the owner gets a local model |
| `openai`, `anthropic`, `openrouter`, `groq`, `gemini`, `mistral`, `deepseek`, `together`, `fireworks`, `cerebras`, `xai`, `nvidia`, `zai`, `cohere`, `cloudflare`, `opencode`, `custom` | keyed | Several keys per provider, each with its own switch and label. OpenAI-compatible chat for all but `anthropic` (native Messages API) and `gemini` (OpenAI-compatible endpoint). `custom` is any OpenAI-compatible base URL. | off until a key is added |
| `lan:<node>` | lan | Another PC on the LAN running Ollama or the router (Models › Nodes) | off |

Keys live in the `secrets` table of the SQLite file (STORAGE.md), never in code, config files, logs or the zip. Keys found in the environment at start (`OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `LLM_BASE_URL` + `LLM_API_KEY`) are registered in memory for that run, labelled "from environment", and not written to disk.

## What the owner sees: four groups of keys

Models shows every way to get a model or a service, grouped, so the owner can start free and add keys when he wants:
1. **Free, no sign-in**: the Free API (his own router, or the built-in free hosts from `ctx.model.freeRouter()`). On by default.
2. **Free with sign-up**: providers whose `tier` is `free-signup` in `ctx.model.providers()` (Gemini, Groq, OpenRouter free models, Cerebras, Mistral, NVIDIA, Z.ai, Cohere, Cloudflare), each with its sign-up link and `freeNote`.
3. **Paid**: `tier: 'paid'` (OpenAI, Anthropic, DeepSeek, Together, Fireworks, xAI, OpenCode) and `custom`.
4. **Search, voice and audio**: dedicated services from `GET /api/keys/services` (Serper, Tavily, Brave, Exa, Jina; ElevenLabs, Deepgram, Cartesia, AssemblyAI), one key each, read by modules with `ctx.serviceKey(id)`.

## Choosing

1. `halted` if Panic is active. `offline` if the desk is Offline and the pick is not local.
2. Explicit `model` if given.
3. The agent's `main`, then `fallback` (both `{ provider, model }`, set on the Agents and Models pages).
4. The default chain (setting `model.defaultChain`; entries are `router`, `ollama`, `keyed`, or a provider id such as `gemini`): router (free models) -> ollama (first chat model) -> every keyed provider with a live key, in the owner's order.
5. Each provider is tried with its keys in the order the owner's way to rotate gives (below); a key on cooldown (429, 401) is skipped; after `attempts.length >= 6` real tries the door stops and throws `all_failed`. Six, not four: the built-in router alone gives up to four targets, so four would never reach Ollama or a keyed provider. A step that was not available (Ollama not running, no target), a model skipped because it cannot use tools, and a paid model not called because a spend limit is reached are listed in `attempts` with `skipped: true` and are not counted.
   Key rotation. When a provider has two or more keys the owner chooses one of five ways, saved per provider with its time as `{ mode, at }` in kv `core.model`/`poolChoice` (`setPool(pid, mode)`; `poolChoice(pid)` gives `{ mode, on, at }` or null; `rotation(pid)` the way that holds now; `pools(pid)` is true for every way but `one`): `one` "One key only" (only the first key in his order; a failure that is not a broken key, such as a 500 or no answer, does not pass the ask to another key of it; a 429 also rests that model on every key of the provider, `<pid>|*|<model>`, for the same 1 or 15 minutes, and no other key of it is tried for the rest of the ask; the door moves on in his order, as with one key), `next` "Next key at a limit" (his order; a 429 cools that key's model and the next key answers), `turns` "Take turns" (each ask starts at the next key in his order, round robin; on a limit the next key answers), `least` "Least used today" (each ask starts at the key with the fewest calls today, the day being his zone's day, from the door's own count per key in kv `core.model`/`keyCalls`; ties keep his order), `free` "Free keys first" (keys the door knows cost nothing, `keyTier` `free`, first; the others after, and only while Paid model calls is on). With nothing saved the way is `turns` (`ROTATE_DEFAULT`), whatever the provider's terms say. A choice saved in the older form `{ on: true }` reads as `next` and `{ on: false }` as `one`, so a desk that chose keeps its choice. A way only gives the ORDER of keys for one ask (`keyOrder`): rests, failover and the paid switch stay where they were; a key the door holds (`keyHeld`) goes last and takes no turn; a way that throws gives his listed order. A 401 or 403 is a broken key, not a limit: in every way the next key may answer, `one` included. One ask's tool round-trips stay on the key that started the ask unless it fails: the ask is the caller's `askId` or the messages up to the person's last message (`askOf`), and a call that carries tool results after that message is a round-trip, which starts at the remembered key and does not move the turn on. With one key nothing changes. The provider's terms only warn: each provider in `providers.json` has `pool: { rule, said, source, read }`, read from the provider's own page (`poolRule(pid)`; a provider with no entry is `not-read`), and for every provider whose rule is not `allowed` the Models page shows its read sentence with the date read (or "terms on several keys: not checked" for `not-read`) and a link to the page that was read, as a quiet line beside the choice (`pool: { mode, name, chosen, warn, source }` on `GET /api/m/models/providers`). There is no extra confirmation: `POST /api/m/models/pool` takes `{ provider, mode }` (and `{ provider, on }` from an older page), only from the desk itself. Choosing a way that rotates ends a rest already started. The choice and its time (owner's zone) show on the page, and the activity log has a line. A Test of one key pressed by the owner (pick `{ provider, keyId, pressed: true }`) may call that key once while it or its provider rests on a limit (a key refused as wrong stays out), and says what the provider answered (a quota answer: the provider's own words, clipped to about 100 characters, and the 15-minute wait the door then keeps; a plain rate limit: "Try again in a minute."). Only the Models module may pass `pressed`: `forModule(id).chat` sets it to false for every other module, and the Models module sets it only on its page's own `POST /api/m/models/test`, not in the `test()` it exposes to other modules. The automatic test after saving a key does not pass a rest either, and says the provider rests (`POOL_REST`), not that the key was refused.
6. One router step. The Free API on `model: 'auto'` and the Free API with no model named are the same step: an agent whose main is the Free API on auto and the default chain's `router` step give one router step, tried once per call.
7. Small local models go behind the keys for research and tool calls. For `purpose: 'research'` and `purpose: 'plan'` (the short plan of a research turn), and for any call with `tools`, a local step whose model is small (`smallModel()`: at most `SMALL_PARAMS_B` = 4 billion parameters by Ollama's reported `parameter_size`; for the desk's own engine, a model file under 3 GB; else a size in the name such as `:1b`, `:1.5b`, `:3b`) moves to the end of the chain, behind every keyed provider. A plain chat keeps the owner's order, so his chosen fallback still answers a hello. A result from a small local model carries `small: true`; the chat says so on a research answer ("Written by a small local model; check the facts."). The owner turns the rule off with the setting `model.smallLocalLast = false`. `door.chainFor(agentId, opts)` gives the order a call would walk. In it, an Ollama default step that resolves to the same model as an Ollama step named before it (an agent's fallback) is dropped, so one local model is tried once per call.
8. Tools. For a call with `tools`, a local model that cannot call tools is skipped: the desk's own engine when its model has no tool template (`llamaWhy`), and an Ollama model whose `/api/show` capabilities do not include `tools` (`ollamaWhy`, "this local model cannot use tools"; an Ollama that does not report capabilities is tried).
9. The small helper model. For `purpose: 'small'` with no explicit `model`, the owner's pick in the setting `model.small` (`{ provider, model }`, or `''` for none) goes first, then the usual chain. It is tried once and is not moved behind the keys on a call with tools. Nothing is added when there is no pick, so no paid model is put first unless the owner picked it (and a paid model is still refused while Paid model calls is off). Every other purpose is unchanged. The setting `ocr.model` (an Ollama model name, or `''`) names the model that reads scans; the door itself does not read it.

## Context size on this PC

A local Ollama model gets a known context window instead of whatever its server defaults to (4K tokens on a PC with under 24 GB of graphics memory, by Ollama's docs read 4 Dec 2026; a long tool turn overflowed it and Ollama dropped the start of the ask without a word).
- How: Ollama's OpenAI-style `/v1/chat/completions` cannot take a context size (Ollama's own docs say so, and its source maps no `num_ctx` there). Its server-wide `OLLAMA_CONTEXT_LENGTH` works only when the desk starts Ollama itself, and a model made with `PARAMETER num_ctx` adds a copy to the owner's model list. So the door calls Ollama's own `/api/chat` with `options.num_ctx`, the one per-call way, and with `truncate: false`, so an ask that is still too long comes back as an error instead of being cut silently.
- Size: the setting `ollama.contextTokens` (2048 to 1048576; `0`, the default, means worked out from this PC's memory by `localContextTokens()`: 4K under 8 GB, 8K under 16 GB, 16K under 32 GB, else 32K). Never above the model's own window, read from `/api/show` (`model_info` `<arch>.context_length`).
- An Ollama that does not report the model's window is called on `/v1` as before, with no size sent.
- On `/api/chat` the door turns OpenAI-style parts into Ollama's: text parts become the message text, a picture's base64 goes in `images` (a picture that is not a data URL fails that hop in plain words), tool calls carry their arguments as an object and a tool result carries `tool_name`. A streamed reply is read line by line with the same stall limit.
- Too long, from any target: the provider's own answer (`context_length_exceeded`, "maximum context length", "prompt is too long", "exceeds the context length", "exceeds the maximum number of tokens", HTTP 413; never a 429) makes the hop's kind `too_long` (`tooLongAnswer()`). The door still tries the next model, which may hold more. If one answers, `r.notice` says which model could not take it. If none does, the call ends `why: 'too_long'` with the sentence in `FAILURE_LINES.too_long` / the call line, never a raw provider message.
- turnPromptChars (default 48000): within one chat reply, older tool results are shortened before a model call once the messages pass this many characters; the last two results stay whole.

## Pictures (vision) and this PC only

A call needs a model that can see when `purpose` is `'vision'` or any message's `content` is a list of parts holding a picture: `[{ type: 'text', text }, { type: 'image_url', image_url: { url: 'data:image/png;base64,...' } }]` (`wantsVision(opts)`). Such a call goes only to targets that say they can see. Every other target is skipped (in `attempts` with `skipped: true`, `kind: 'no_vision'`, "this model cannot read pictures") and is never sent the picture parts:

| step | can see when |
|---|---|
| `ollama` | `/api/show` capabilities include `vision`. An Ollama that does not report capabilities is not sent a picture (unlike tools: a text model would make up an answer). With no model named, the default model is checked first, then each other installed model in Ollama's order; the first that can see is used. |
| `llama` (the desk's own engine) | the engine's `visionOk()` returns true. |
| `router`, built-in free hosts | the host is marked `vision: true` in `providers.json` `freeRouter.upstreams`. None is today. The owner's own router is never sent a picture (it does not say which models see). |
| keyed providers | the model id matches the provider's `visionModels` pattern in `providers.json`. A provider without the pattern (Groq, DeepSeek, `custom`, ...) gets no pictures. |
| `lan:<node>` | the node is marked `vision: true`. |

The OpenAI-compatible path sends the parts as they are. The Anthropic path turns text parts into text blocks and an `image_url` data URL (PNG, JPEG, GIF, WebP) into `{ type: 'image', source: { type: 'base64', media_type, data } }` (an `https:` address into `source.type: 'url'`); system and tool messages keep their text parts only. Any other picture fails that hop with a plain reason. A message with parts never reaches a provider as `[object Object]`.

With no target left, the call fails with code `no_vision`: "No model answered: none of your models can read pictures. Get one under Models, Downloads, OCR, or add a key for a model that can." It never returns a made-up answer.

`localOnly: true` keeps only `ollama` and `llama` steps (the owner's chain need not name Ollama: the door adds the Ollama step, and the desk's own engine when it is usable). An explicit online `model` is refused. With a picture and no local model that can see, or none running, the call fails with code `no_local_vision` and the sentence `NO_LOCAL_VISION` (exported): "No model on this PC can read pictures. Get one under Models, Downloads, OCR, or choose an online one for this file." No online host is contacted. `r.local` says whether the answer stayed on this PC.

Files' `ocr()` calls the door with `localOnly: true` unless the owner himself chose an online model for that one file; it then names that model with `model: { provider, model }` and leaves `localOnly` off. No agent tool sets either.

The Desktop module's session loop calls the door with `localOnly: true`. It names an online model with `model: { provider, model }` only for a session in which the owner said yes, once, to reading that program's window with that service: the yes is given on the desk's own page through the module's owner-only route (`POST /api/m/desktop/sessions/:id/online`), after the card showed the window text that would be sent and named the service. It is kept in memory and ends with the session, Panic or Offline; no request flag, tool argument or window text sets it, and every later read in that session is listed as sent.

## Providers whose maker limits their models

`appOnlyModels` (a pattern) names ids the maker allows only inside its own app. OpenCode's free models (Seaglass Alpha among them) are such ids: read 4 Dec 2026, the maker's docs say other programs get HTTP 403 for them even with a key. The door never lists them (`listModels`, `modelCatalog`) and never calls them; only OpenCode's paid models are used, with the owner's key and credit (`tier: 'paid'`). `modelsUrl` is where a provider's model list is read when it is not `baseUrl/models` (OpenCode's public list: `https://opencode.ai/inference/v1/models`).

## Learning from the call log

Every call is written to the `calls` table (`purpose`, `provider`, `model`, `ok`, `ms`). From the last 7 days of it (`LEARN.days`), counted from `door.clock()`, the door keeps per kind of ask (`purpose`), provider and model: how many calls, how many answered, and the median time of those that answered. It is read again after 60 s (`LEARN.ttlMs`).

The rule: a candidate with at least 5 calls for that purpose (`LEARN.minCalls`) has a record; among candidates with a record, the higher share answered goes first, then the shorter median time; a tie keeps today's order. Candidates without a record keep their place. Fewer than two candidates with a record: today's order.

Where it applies, and only there:
- The built-in Free API's targets for one call (the up to four the door would try anyway), ranked per model.
- The chain's free and local default steps (`router`, `ollama`, `llama`, `lan:<node>` with no model named), ranked per provider. Only steps that stand next to each other trade places: none moves past another step, so a free step never goes behind a keyed or paid provider, and LAN nodes (listed after the keyed providers) trade only among themselves.

It never adds or drops a candidate, never moves a keyed provider (paid or free-with-sign-up), never switches paid models on, and never overrides a pick: an explicit `model`, an agent's `main` and `fallback`, a step with a model named (a LAN node's `model` too), the Router tab's Test of one host, `router.model` or `ollama.model` set by the owner (that step stays put), or a `model.defaultChain` the owner changed from the default (the whole chain keeps his order).

`ctx.model.learned()` -> `{ days, minCalls, rule, rows: [{ purpose, provider, model, label, calls, ok, share, medianMs, enough, free }] }` for the Check-up page. `ctx.model.lastCalls()` -> `{ <provider>: { at, ok, model, error } }`, the latest call per provider (its error as one short sentence; never a key). Embedding calls are in the call log and count for spend, but are left out here: a failed embed does not say a provider's chat is failing. A 402 (out of credit, payment needed) is its own kind, `no_credit`, never "busy".

## Time limits

- First byte: a hop waits at most `timeoutMs` for the provider's first byte (default 25 s on the built-in free hosts, `FREE_FIRST_MS`, so several can be tried inside one chat turn's 150 s wait; 180 s elsewhere).
- Stream gap: a streamed reply that sends nothing for 45 s (`STREAM_GAP_MS`, per call `streamGapMs`) is dropped as an ordinary failed hop and the next target is tried. A stream that keeps sending is never cut.
- Total: no new hop starts 170 s after the call began (`CHAT_DEADLINE_MS`, per call `deadlineMs`), and a hop's first-byte wait never runs past that; the call then ends `all_failed` with its attempts. A hop that is already streaming is not cut.
- Stop and Panic always end the call as `aborted`, never as a failed hop.
- A local model (Ollama) waits up to 150 s for its first byte (`LOCAL_FIRST_MS`): its first call loads it into memory. It is never longer than what is left of the call's deadline.

## Free hosts that said no

Each built-in free host-and-model that fails is skipped for a while (`BACKOFF`, per door `this.backoff`): after a 429 or a notice, for the time the host named ("Retry after 28s", `retry_after`, a `Retry-After` header), else 35 s (the anonymous limits are per minute); after "model … unavailable / not found" (`model_unavailable`, 404), 30 minutes, shown as "Unavailable at the host" on the Router tab; after no answer in time, 2 minutes; after a 402 (no credit), 35 s, shown as its own reason, not as busy; after anything else, 20 s. A skipped target is not an attempt and costs no waiting. When every free target is cooling down and nothing else could be tried, the call ends at once: "The free models are busy. The next one may answer in about N seconds. A free key or a local model in Models avoids this." (`retryAt` on the error). Among the free models not cooling down, the one tried longest ago goes first; a call with tools goes only to models that make tool calls.

The built-in hosts come from `providers.json`; the owner's Router tab choice (`router.upstreams`) only lays its on/off over them, so a saved copy never keeps stale model names or switches on a host that is off by default. A host marked `liveModels` (LLM7) is called only with the model names it lists itself without a key, read through the door and cached. A host's notice is cut at its first sentence and links are taken out before it reaches a log or the screen.

Offline: the chain is reduced to `ollama`, `llama` and `lan` entries (not a `lan` node that answers as a model gateway, below). Online/Offline is a setting (`online`), changed from the chip under the message box or Settings › Network. It is not a per-call flag.

## Paid model calls: one switch

The owner's rule, one setting for every key: `spend.paidModels` ("Paid model calls", off by default). While it is off the door calls no key whose call it prices above zero or cannot price (`estimate()` not 0): a `tier: 'paid'` key, a `free-signup` key the owner did not mark Free tier, an OpenRouter model id that does not end in `:free` (or is not `openrouter/free`), an unknown-cost `custom` key, and the owner's own router or a LAN node that is called with a key at an address outside this PC and his network (`isLocalAddress`). Such a key is skipped as `paid_off` (and `callOne` refuses it with 402 as a backstop); the first time a key of his is held he gets one notice ("Your OpenAI key "x" was not used: paid model calls are off. ..."), then never again for that key. Still called while off: the Free API, Ollama and the local model, LAN nodes and the owner's own router, a key marked Free tier, OpenRouter's free models, and a `custom` key whose address is on this PC or the home network (LM Studio, llama.cpp, vLLM): those count as free. A local model gateway is not: a program some people run on this PC (on `127.0.0.1:3425`, `GATEWAY_PORT`) that pools their keys and plans and says who it is at `/api/hello` (`{ name, version }`). A `custom` key added from its card on the Models page (`meta.gateway`), or any `custom` key at a local address on that port (`viaGateway`), is "cost not known", so it is held while Paid model calls is off unless the owner marks it Free tier. An address saved as Ollama that answers `/api/hello` as such a gateway is refused as Ollama (`GATEWAY_AS_OLLAMA`), so it never passes as local and free or runs while Offline; every Ollama probe asks once, cached with the probe. A LAN node whose address answers `/api/hello` at its root as such a gateway (asked once per node probe, cached with the probe, when a call walks to it or Active now lists it), or that sits on `GATEWAY_PORT`, is "cost not known" too: `estimate()` gives null from the cached answer (no request), so it is held while Paid model calls is off, it is not `isLocal`, and it is not called while Offline (`GATEWAY_LAN_OFFLINE`). Each clear answer is also given to the Offline guard (`gatewayFound` in `offline.js`): an Ollama or LAN node address that answered as a gateway leaves the Offline allow list, so no other caller reaches it while Offline, and a LAN node on `GATEWAY_PORT` is never on it. Only a clear answer changes what is known: a 2xx that is not a gateway's hello, or a 404, brings the address back; no answer in time or any other status (a busy 503, a refusal) keeps it a gateway, for the door's own probe and estimate too, also after the probe cache is cleared. Active now asks its nodes side by side. A gateway LAN node held while Paid model calls is off is named as a node, not as a key: "Your LAN node "Box" answers as a model gateway, so it is held while paid model calls are off." The desk ships nothing for such a program, downloads nothing and signs in to nothing inside it; the Models page finds it (`GET /api/m/models/gateway`) and names it as it names itself. While it is off, OpenRouter's model lists show free models only.

The switch is the Admin's, for the whole PC: `spend.paidModels` is a house key (PEOPLE.md), read by every person's space and written only in the Admin's. It is changed only from the desk's own window: the "Paid model calls" switch in Settings › Payments, and the same switch beside the OpenRouter keys in Models. Both call `POST /api/settings/paid-models { on }`, which needs the session of the desk's own page and writes an activity line ("Paid model calls switched on/off"). `{ provider: 'openrouter', on: false }` is still taken (off only); a yes that names a provider is refused with 400, so a yes given beside one provider's keys never switches on every provider. The setting is written only by `door.setPaid(provider, on, SETTINGS_TOKEN)`, and only `core/settings-routes.js` holds that token, as for the security level. The plain settings route skips every `spend.` and `openrouter.` key, modules get read-only settings and no `setPaid`, and no tool, chat message or request flag reaches it. The older `openrouter.allowPaid` is kept in step for one release and is no longer read as the switch; a desk that had it on gets `spend.paidModels` on once, at its first start after the update.

Providers that are always paid (`tier: 'paid'`) show a "Paid API" tag and no switch: a key there is called only while Paid model calls is on. Providers with a free tier on the same key (`tier: 'free-signup'` other than OpenRouter) show that billing depends on the owner's own account with that provider; a key there not marked Free tier is called only while Paid model calls is on.

## Naming the model

Every reply in chat shows `r.label` ("Free API · Qwen3.8-27B (OVHcloud AI Endpoints)", "Ollama · qwen2.5:14b", "OpenAI · gpt-4.1-mini"). Modules must surface `label`, not a hardcoded name. A reply that reached the owner without a label is a bug.

## Spend

Every call is written to the `calls` table with its tokens and `cost_minor` (minor units of the owner's currency), which holds one of three things:

- `0`: known free. The Free API, Ollama, the local model, and the owner's own router and LAN nodes when they are on this PC or his network or are called with no key (not a LAN node that answers as a model gateway); a model the provider lists as free (OpenRouter ids ending `:free`, `openrouter/free`, or a price-list entry with in and out 0); a key on a free tier; a call that failed.
- a number: a paid route, estimated at the list price in `providers.json` (`prices`, USD per million tokens, converted with `usdRates`). Rough: the provider's bill is the truth.
- `NULL`: not known whether the call was charged. Never written as 0 or as a guessed number.

What the desk can and cannot know, per provider:

| provider | what the door records |
|---|---|
| Free API, Ollama, local model, LAN | 0; not known for his own router or a LAN node called with a key at an address outside this PC and his network |
| OpenRouter | 0 for free models; any other model is billed, so the list price (not known when the model is not on the list) |
| OpenAI, Anthropic, DeepSeek, Together, Fireworks, xAI, OpenCode (`tier: 'paid'`) | the list price; not known when the model is not on the list or no token count came back |
| Gemini, Groq, Mistral, Cerebras, NVIDIA, Z.ai, Cohere, Cloudflare (`tier: 'free-signup'`), and `custom` | not known: the same key can be on a free tier or billed and the replies do not say which. 0 once the owner marks the key free tier, or once Google answers a Gemini key with its free-tier quota notice (a 429 naming `free_tier` or `FreeTier`; kept in the data folder, so it holds after a restart, until the owner marks the key or removes it). The list price once the owner marks the key paid. |

Token counts: a streamed call to a provider with `streamUsage: true` in `providers.json` asks for the count (`stream_options.include_usage`); other providers send it only on calls that are not streamed. A call with no count is recorded with 0 tokens.

Only the modules named in the core (`KEY_MODULES` in `model-door.js`: Models, and Vault, which already holds the plain database door) get `ctx.model.keys.add`, `toggle`, `remove` and `tier`; every other module gets `keys.list()` only (labels and masked values). This holds once `core/modules.js` names the module when it builds `ctx.model` (`forModule(id)`); a caller that names no module still gets them all, as before.

The owner's mark lives in the key's `meta.tier` (`'free'`, `'paid'` or none): `ctx.model.keys.add(provider, value, label, { tier })` or `ctx.model.keys.tier(keyId, 'free'|'paid'|null)`.

Limits. Before any keyed call that may cost money (anything but a known-free route), the door checks the owner's guard (approvals and known costs, APPROVAL-DOOR.md) and its own count of today's and this month's model calls (the day and the month start at midnight in the owner's zone, setting `timeZone`) in which every unknown cost counts at its list price (a model not on the list at the highest price there). So a limit is never passed by "not known". A day or month limit of 0 is no limit set (a currency with no usual amounts, or limits cleared by a change of currency): `overLimit()` returns `'no limits'`, no paid model is called, and the call fails with "No model answered: no paid model is called without spend limits. Set them in Settings › Payments. Free and local models work." Free routes, local models and a key known to be free (cost 0) are called as usual.

`ctx.model.usage().today` rows (today in the owner's zone): `cost` is the known costs only, `unknown` the number of calls whose cost is not known, `atList` those calls at the list price (minor units), with `input` and `output` tokens. Wherever spend is listed, a row with `unknown > 0` shows "not known" with its tokens and the line "counted in your limit at the list price: about <atList>", never a number of its own.

## Testing

The desk's own tests use a scripted OpenAI-compatible server on a free loopback port that answers from a script. It exists to test plumbing (fallback, Panic, streaming, JSON repair, tool calls). It is never proof that a feature works: anything proven only against it is reported as "not checked: no model key".

## A daily limit of model calls per agent

Off until the owner sets one. `setAgentCap(agentId, n)` keeps `{ agentId: n }` in kv `core.model`/`agentCaps` (a whole number from 1 to 100000; `null` or 0 clears it); `agentCallsToday(agentId)` counts the calls the door recorded for that agent today (every call but embeddings), the day being the owner's zone day (`timeZone`). A call past the limit is held before any model is tried: `chat()` throws `ModelError('held', "Held: this agent reached today's limit of N calls", { why: 'agent_cap' })`, never a silent drop. `forModule(id).agentCalls()` gives `[{ agentId, calls, cap }]` to every module; only Models and the Scorecard get `setAgentCap`. The Scorecard shows today's calls and the limit beside each agent, with a small box to set it (`POST /api/m/scorecard/cap { agentId, cap }`, from the desk itself only).
