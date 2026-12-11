// The only file that holds SETTINGS_TOKEN. The security level and the auto-approve window change here and nowhere else.
// These routes need the session token that the shell page carries; agents and modules never see it.
import { SETTINGS_TOKEN } from './approval-door.js';
import { sendJson } from './modules.js';
import { checkPlace, SPEND_KEYS, cleanSite } from './settings.js';
import { isLocalAddress, LOCAL_WORDS } from './offline.js';
import { startFresh } from './seal.js';
import { PAID_OFF, PAID_ON_WHERE, PROVIDERS, FREE_ROUTER } from './model-door.js';

const OWNER_ONLY_PREFIX = ['security.', 'spend.', 'openrouter.', 'update.'];
// Only settings something on the desk reads. A key that is not here (or a ui.* or provider.<id>.model key) is refused with
// a plain reason, so nothing is stored that looks like a setting and does nothing.
const PLAIN_KEYS = new Set(['theme', 'role', 'onboarded', 'online', 'ownerName', 'appName', 'companyName', 'business.about', 'business.site', 'notifications', 'country', 'currency', 'timeZone', 'locale', 'router.enabled', 'router.baseUrl', 'router.builtin', 'router.model', 'router.apiKey', 'router.upstreams', 'ollama.baseUrl', 'ollama.model', 'model.defaultChain', 'network.lanNodes', 'city', 'model.small', 'ocr.model', 'ollama.contextTokens']);
const PLACE = new Set(['country', 'currency', 'timeZone', 'locale']);
const MODEL_NAME = /^[\w.:\/@+-]{1,160}$/;   // an Ollama or provider model name: no spaces, no punctuation that means something else
/** The model settings in their one accepted shape: { ok, value } or { ok: false, reason } in plain words. */
function checkModelSetting(k, v) {
  if (k === 'ocr.model') return v === '' || v == null ? { ok: true, value: '' } : typeof v === 'string' && MODEL_NAME.test(v.trim()) ? { ok: true, value: v.trim() } : { ok: false, reason: 'The model that reads scans is the name of an Ollama model, such as glm-ocr. Nothing was saved.' };
  if (k === 'model.small') {
    if (v === '' || v == null) return { ok: true, value: '' };
    const p = v && typeof v === 'object' && !Array.isArray(v) ? String(v.provider || '') : '';
    const known = ['router', 'ollama', 'llama'].includes(p) || Object.hasOwn(PROVIDERS, p) || /^lan:[\w-]{1,64}$/.test(p);
    if (!known || typeof v.model !== 'string' || !MODEL_NAME.test(v.model.trim())) return { ok: false, reason: 'The small helper model is a provider and a model name picked under Models. Nothing was saved.' };
    return { ok: true, value: { provider: p, model: v.model.trim() } };
  }
  if (k === 'ollama.contextTokens') {
    const n = Number(v);
    if (v === '' || v == null || n === 0) return { ok: true, value: 0 };
    if ((typeof v === 'number' || typeof v === 'string') && Number.isInteger(n) && n >= 2048 && n <= 1048576) return { ok: true, value: n };
    return { ok: false, reason: 'The context size for local models is a whole number from 2048 to 1048576, or 0 to let the desk work it out from this PC\'s memory. Nothing was saved.' };
  }
  return { ok: true, value: v };
}

export function settingsRoutes(core, sessionOk) {
  const { settings, approval } = core;
  const setPaid = (provider, on) => {
    const was = settings.get('spend.paidModels') === true;
    const r = core.model.setPaid(provider, on, SETTINGS_TOKEN);
    if (was !== r.on) { approval.activity({ action: 'models.paid', title: r.on ? 'Paid model calls switched on' : 'Paid model calls switched off', how: 'owner' }); core.events.emit('settings', { 'spend.paidModels': r.on, 'openrouter.allowPaid': r.on }); }
    return r;
  };
  // Signed updates (contracts/UPDATES.md): checked and installed only from the owner's window, like the security level.
  // The house makes the one updater (app/server.js) and keeps it in core.updater.
  const updater = () => core.updater;
  return {
    'GET /api/update': (req, res) => { const st = updater().state(); updater().shown(); sendJson(res, st); },
    'POST /api/update/check': async (req, res) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'Updates are checked only from Settings on this desk.' }, 403);
      sendJson(res, await updater().check());
    },
    'POST /api/update/install': (req, res) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'Updates are installed only from Settings on this desk.' }, 403);
      updater().install(SETTINGS_TOKEN).catch((e) => core.log('update', e.message));   // the owner approves the card; the card follows the 'update' events
      sendJson(res, updater().state());
    },
    'POST /api/update/daily': (req, res, { body }) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'This changes only in Settings on this desk.' }, 403);
      if (typeof body?.on !== 'boolean') return sendJson(res, { error: '{ on: true | false }' }, 400);
      settings.set('update.daily', body.on);
      approval.activity({ action: 'update.daily', title: body.on ? 'Check for updates once a day: on' : 'Check for updates once a day: off', how: 'owner' });
      sendJson(res, updater().state());
    },
    'POST /api/update/channel': (req, res, { body }) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'This changes only in Settings on this desk.' }, 403);
      if (!['stable', 'preview'].includes(body?.channel)) return sendJson(res, { error: '{ channel: "stable" | "preview" }' }, 400);
      if (updater().channel !== body.channel) {
        settings.set('update.channel', body.channel); updater().remember(null); updater().dropBackground();
        approval.activity({ action: 'update.channel', title: body.channel === 'preview' ? 'Updates: stable and preview versions' : 'Updates: stable versions only', how: 'owner' });
      }
      sendJson(res, updater().state());
    },
    // The owner's switch is his yes for update downloads only (contracts/UPDATES.md). Installing still asks every time.
    'POST /api/update/background': async (req, res, { body }) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'This changes only in Settings on this desk.' }, 403);
      if (typeof body?.on !== 'boolean') return sendJson(res, { error: '{ on: true | false }' }, 400);
      settings.set('update.background', body.on);
      approval.activity({ action: 'update.background', title: body.on ? 'Download updates in the background: on' : 'Download updates in the background: off', how: 'owner' });
      if (body.on) { try { updater().background(); } catch (e) { core.log('update', e.message); } } else updater().dropBackground();
      sendJson(res, updater().state());
    },
    'GET /api/settings': (req, res) => sendJson(res, publicSettings(settings)),
    'POST /api/settings': (req, res, { body }) => {
      // every key is checked first: one that is refused saves nothing, and the answer says why in plain words
      const take = {};
      for (let [k, v] of Object.entries(body && typeof body === 'object' ? body : {})) {
        if (OWNER_ONLY_PREFIX.some(p => k.startsWith(p))) continue;        // these have their own guarded routes
        if (!(PLAIN_KEYS.has(k) || /^provider\.[a-z]+\.model$/.test(k) || /^ui\.[\w.-]+$/.test(k))) return sendJson(res, { error: `"${String(k).slice(0, 40)}" is not a setting on this desk, so nothing was saved.` }, 400);
        if (settings.isHouseKey?.(k)) return sendJson(res, { error: k === 'online' ? 'Online and offline are set for the whole desk, by the Admin.' : 'The local model addresses are set for the whole PC, on the Admin\'s own desk. Nothing was saved.' }, 403);
        if (k === 'business.about') v = String(v ?? '').trim().slice(0, 600);   // the owner's own words about his business, capped
        if (k === 'business.site') { try { v = cleanSite(v); } catch (e) { return sendJson(res, { error: e.message }, 400); } }
        if (PLACE.has(k)) { const c = checkPlace(k, v); if (!c.ok) return sendJson(res, { error: c.reason }, 400); v = c.value; }
        if (k === 'model.small' || k === 'ocr.model' || k === 'ollama.contextTokens') { const c = checkModelSetting(k, v); if (!c.ok) return sendJson(res, { error: c.reason }, 400); v = c.value; }
        if (k === 'network.lanNodes') v = keepNodeKeys(v, settings.get('network.lanNodes'));
        if (k === 'router.upstreams') { const c = checkUpstreams(v); if (!c.ok) return sendJson(res, { error: c.reason }, 400); v = c.value; }
        take[k] = v;
      }
      // a new currency: limits the owner set in the old one would mean something else now, so they are cleared (a payment
      // asks every time, paid model calls are off) until he sets them again; limits he never set follow the new currency's usual ones
      let notice = null;
      // (limits that are already cleared stay as they are: nothing to change, log or tell)
      if ('currency' in take && take.currency !== settings.get('currency') && SPEND_KEYS.some(k => settings.stored(k) && Number(settings.get(k)) > 0)) {
        for (const k of SPEND_KEYS) settings.set(k, 0);
        approval.activity({ action: 'spend.limits', title: 'Spend limits cleared: the currency changed', how: 'owner' });
        notice = `Your spend limits were set in ${settings.get('currency')}, so they are cleared for ${take.currency}: ${PAID_OFF}`;
      }
      // a model address that is not on this PC or the owner's network is saved, but Offline does not call it: say so now
      const outside = [take['ollama.baseUrl'], ...(Array.isArray(take['network.lanNodes']) ? take['network.lanNodes'].map(n => n && n.baseUrl) : [])]
        .filter(u => typeof u === 'string' && u && !isLocalAddress(u)).map(u => { try { return new URL(u).hostname; } catch { return null; } }).filter(Boolean);
      if (outside.length) notice = [notice, `Saved. While the desk is offline, ${[...new Set(outside)].join(' and ')} is not called, because it is not on this PC or your own network. ${LOCAL_WORDS}`].filter(Boolean).join(' ');
      const changed = {};
      // the reply and the event name every key that changed, but never carry a key's value: the router key shows as
      // true (set) or false (cleared), a node's key as hasKey
      for (const [k, v] of Object.entries(take)) { settings.set(k, k === 'router.apiKey' ? core.model.keyDoor.putSetting(k, v) : v); changed[k] = k === 'router.apiKey' ? !!v : k === 'network.lanNodes' ? publicNodes(v) : v; }
      core.events.emit('settings', changed);
      sendJson(res, { ok: true, changed, settings: publicSettings(settings), ...(notice ? { notice } : {}) });
    },
    'POST /api/settings/security': (req, res, { body }) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'The security level changes only in Settings on this desk.' }, 403);
      sendJson(res, approval.setLevel(String(body?.level || ''), SETTINGS_TOKEN));
    },
    'POST /api/settings/auto-approve': (req, res, { body }) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'Auto-approve changes only from the desk controls.' }, 403);
      const v = body?.window;   // 15 | 60 | 'today' | 0
      sendJson(res, approval.setAutoApprove(v === 'today' ? 'today' : Number(v) || 0, SETTINGS_TOKEN));
    },
    // Spend limits are each person's own. Switching paid model calls on may spend the PC's shared key, so it has its own
    // keeper-gated route (paid-models) and is not flipped here.
    'POST /api/settings/spend': (req, res, { body }) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'Spend limits change only in Settings on this desk.' }, 403);
      const next = {};
      for (const k of ['perItem', 'perDay', 'perMonth']) {
        if (body?.[k] == null) continue;
        const n = Number(body[k]);
        if (!Number.isFinite(n) || n < 0 || (typeof body[k] !== 'number' && typeof body[k] !== 'string')) return sendJson(res, { error: 'A spend limit is an amount of 0 or more. Nothing was changed.' }, 400);
        next[k] = Math.round(n);
      }
      // saved as the owner's own (so a later change of currency knows he set them); logged only when an amount moved
      const moved = Object.entries(next).filter(([k, v]) => settings.get('spend.' + k) !== v);
      for (const [k, v] of Object.entries(next)) settings.set('spend.' + k, v);
      if (moved.length) approval.activity({ action: 'spend.limits', title: 'Spend limits changed', how: 'owner' });
      sendJson(res, approval.state());
    },
    // "Paid model calls", in Settings › Payments and beside the OpenRouter keys (Models): one setting for every
    // provider, one guarded route. Only the keeper may switch it on: a key from the environment is the PC's, shared by every space.
    // provider: none, or 'openrouter' as the Models page sends it (off only). The setting is the house's: one for every person.
    'POST /api/settings/paid-models': (req, res, { body }) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'Paid models are switched on or off only from the desk window.' }, 403);
      if ((body?.provider != null && body.provider !== 'openrouter') || typeof body?.on !== 'boolean') return sendJson(res, { error: 'There is one paid switch for every provider: { on: true|false }.' }, 400);
      // the switch beside the OpenRouter keys asks about OpenRouter only: it may switch paid calls off, not on for every provider
      if (body.provider != null && body.on) return sendJson(res, { error: PAID_ON_WHERE }, 400);
      sendJson(res, setPaid(body.provider ?? null, body.on));
    },
    // "Start fresh" beside Your keys: only from the desk window, only while the key store does not open (core/seal.js)
    'POST /api/security/keys-fresh': (req, res) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'Saved keys are removed only in Settings on this desk.' }, 403);
      let r; try { r = startFresh(core.storage); } catch (e) { return sendJson(res, { error: e.status ? e.message : 'Nothing was removed. Restart the desk and try again.', code: e.code || 'error' }, e.status || 500); }
      approval.activity({ action: 'keys.fresh', title: `Saved keys this PC could not open were removed (${r.removed})`, how: 'owner' });
      sendJson(res, { ok: true, removed: r.removed, keysKept: core.model.keysKept?.().line });
    },
    'GET /api/security': (req, res) => sendJson(res, { ...approval.state(), keysKept: core.model.keysKept?.().line }),
    'GET /api/approvals': (req, res) => sendJson(res, { pending: approval.listPending({ shown: sessionOk(req) }), recent: approval.listRecent(50) }),
    'POST /api/approvals/:id/:decision': (req, res, { params }) => {
      if (!sessionOk(req)) return sendJson(res, { error: 'Only the owner at this desk can decide.' }, 403);
      if (!['approve', 'deny'].includes(params.decision)) return sendJson(res, { error: 'approve or deny' }, 400);
      const row = approval.decide(params.id, params.decision, 'owner');
      if (!row) return sendJson(res, { error: 'Not found' }, 404);
      sendJson(res, row);
    },
    'GET /api/activity': (req, res) => sendJson(res, { items: approval.activityList(300) }),
  };
}
export function publicSettings(settings) {
  const all = settings.all(); delete all['router.apiKey']; delete all['security.browsers'];
  all['network.lanNodes'] = publicNodes(all['network.lanNodes']);
  if (Array.isArray(all['router.upstreams'])) all['router.upstreams'] = all['router.upstreams'].map(u => { if (!u || typeof u !== 'object') return u; const { key, apiKey, ...rest } = u; return rest; });
  return all;
}
/** The model nodes as a page may see them: a node's key is left out, and hasKey: true says it has one. */
function publicNodes(nodes) {
  if (!Array.isArray(nodes)) return nodes;
  return nodes.map(n => { if (!n || typeof n !== 'object') return n; const { apiKey, ...rest } = n; return apiKey ? { ...rest, hasKey: true } : rest; });
}
/** A node list the page sent back. The page never gets a node's key, so a node sent without apiKey keeps the key stored
 *  for that node id; a new apiKey replaces it; apiKey '' or null removes it. hasKey is only for showing, never stored. */
function keepNodeKeys(nodes, stored) {
  if (!Array.isArray(nodes)) return nodes;
  // a stored key stays only with the same id at the same address, and only when that id is named once on each side:
  // a node moved to a new address, or a repeated id, gets no key it was not sent
  const addr = (u) => String(u ?? '').trim().replace(/\/+$/, '').toLowerCase();
  const once = (list) => { const c = new Map(); for (const n of list) if (n && typeof n === 'object' && n.id != null) c.set(String(n.id), (c.get(String(n.id)) || 0) + 1); return c; };
  const old = Array.isArray(stored) ? stored : []; const oldCount = once(old); const newCount = once(nodes);
  const keys = new Map(old.filter(n => n && n.id != null && n.apiKey && oldCount.get(String(n.id)) === 1).map(n => [String(n.id), { key: n.apiKey, at: addr(n.baseUrl) }]));
  return nodes.map(n => {
    if (!n || typeof n !== 'object') return n;
    const { hasKey, apiKey, ...rest } = n;
    if (apiKey === undefined) { const k = keys.get(String(n.id)); return k && newCount.get(String(n.id)) === 1 && k.at === addr(n.baseUrl) ? { ...rest, apiKey: k.key } : rest; }
    return apiKey ? { ...rest, apiKey } : rest;
  });
}
/** The Free API host list as the Router tab sends it back. A built-in host's own fields come from the catalog, so its
 *  copy is saved without a key; a host of the owner's own may not carry a key, because a key saved here would be shown
 *  on every page that reads the settings. */
function checkUpstreams(list) {
  if (!Array.isArray(list)) return { ok: true, value: list };
  const builtin = new Set(FREE_ROUTER.upstreams.map(u => u.id));
  const out = [];
  for (const u of list) {
    if (!u || typeof u !== 'object') { out.push(u); continue; }
    const { key, apiKey, ...rest } = u;
    if (!builtin.has(u.id) && ((key != null && key !== '') || (apiKey != null && apiKey !== ''))) return { ok: false, reason: 'A free host added here cannot carry a key. Add a host that needs a key under Models, Your own keys. Nothing was saved.' };
    out.push(rest);
  }
  return { ok: true, value: out };
}
