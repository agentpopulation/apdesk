// Browse skills: the Module Store's routes for lists of skills from public sources (hub.js reads them).
// The makers' own repositories are listed from the start; community sources stay off until the owner says yes to the
// warning. A skill is read only when the owner presses "Read and check", goes through the desk's skill check
// (app/core/module-check/skill.mjs), and is added only when the Admin approves it, with its source and the date.
// Nothing is added, run or updated by itself. Lists are kept for a day: GitHub answers 60 calls an hour without a token.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { checkSkill, deskSkill, SKILL_LIMIT, SKILL_HONEST } from '../../app/core/module-check/skill.mjs';
import { HIDDEN_CHARS } from '../../app/core/module-check/files.mjs';
import { hardOf, groups, cardText, SKILL_MAIN_ONLY } from './findings.js';
import { TRUSTED, COMMUNITY_WARNING, NOT_TRIED, DAY, makeReader, followMoves, MAX_NAMES, parseAddress, sourceLabel, safeRel, blobSha, plainDiff, cleanText } from './hub.js';

const LIMIT_LINE = 'GitHub answers 60 look-ups an hour from one internet address without a GitHub token, and that allowance is used up.';
const TOKEN_LIMIT_LINE = 'GitHub\'s allowance for your GitHub token is used up.';
const HALTED_LINE = 'Everything is stopped. Press Resume, then read the lists again.';
const KEEP_CHECKED = 20;

export function hubRoutes(ctx, { door, tmp, trusted, no }) {
  const kv = ctx.kv;
  const token = () => { try { return ctx.serviceKey('github') || null; } catch { return null; } };
  // GitHub's own hosts through the desk's fetch; an address the owner typed only to a public address (never this PC or the LAN)
  const gitReader = makeReader({ get: (u, i) => ctx.fetch(u, i), token });
  const webReader = makeReader({ get: followMoves((u, i) => ctx.fetch(u, { ...i, publicOnly: true })), token: () => null });
  const readerFor = (src) => (src.kind === 'github' && src.trusted ? gitReader : src.kind === 'github' ? makeReader({ get: (u, i) => ctx.fetch(u, i), token }) : webReader);

  const communityOn = () => kv.get('hub.community', null)?.on === true;
  const ownSources = () => (kv.get('hub.sources', []) || []).filter((s) => s && /^c[a-f0-9]{8}$/.test(s.id));
  const sources = () => [...TRUSTED, ...(communityOn() ? ownSources() : [])];
  const lists = () => kv.get('hub.lists', {}) || {};
  const added = () => kv.get('hub.added', []) || [];
  const checked = () => kv.get('hub.checked', {}) || {};
  const limitLine = () => (token() ? TOKEN_LIMIT_LINE : LIMIT_LINE);
  const stale = (src) => { const l = lists()[src.id]; return !l?.readAt || Date.now() - Date.parse(l.readAt) > DAY; };

  const view = (src) => {
    const l = lists()[src.id] || {};
    const lab = sourceLabel(src);
    return { id: src.id, kind: src.kind, trusted: !!src.trusted, name: lab.name, where: lab.where, url: lab.url, licence: l.licence || null, words: l.words || null, archived: !!l.archived,
      readAt: l.readAt || null, truncated: !!l.truncated, capped: !!l.capped, error: l.error || null, limitedUntil: l.limitedUntil || null,
      skills: (l.skills || []).map((s) => ({ key: s.key, title: s.title || s.name, description: s.description || '', licence: s.licence || null, files: s.fileCount || (s.files || []).length })) };
  };
  const state = () => ({ incognito: !!ctx.incognito, notTried: NOT_TRIED, token: !!token(), limitLine: limitLine(),
    community: { on: communityOn(), warning: COMMUNITY_WARNING, sources: communityOn() ? ownSources().map((s) => ({ id: s.id, name: sourceLabel(s).name })) : [] },
    sources: sources().map(view),
    added: added().map((a) => ({ aid: a.aid, title: a.title, source: a.sourceName, addedAt: a.addedAt, updatedAt: a.updatedAt || null, state: a.state || null, diff: a.diff || null })) });

  /** Read one source's list; a refused read keeps the list read before and says why. */
  async function read(src) {
    const all = lists(); const old = all[src.id] || {};
    try {
      const l = await readerFor(src).list(src);
      all[src.id] = { ...l, error: null, limitedUntil: null };
    } catch (e) {
      if (e.code !== 'limit' && e.code !== 'missing' && e.code !== 'halted' && !e.line) ctx.log('skills list', src.id, e?.code || e?.name || 'failed');
      const line = e.code === 'limit' ? limitLine() : e.code === 'halted' ? HALTED_LINE : e.code === 'private' ? 'That address is on this computer or the home network, so the desk did not read it.' : e.code === 'offline' ? 'The desk is offline, so the list was not read.' : e.line || 'The list could not be read just now (no answer from the source).';
      all[src.id] = { ...old, error: line, limitedUntil: e.code === 'limit' ? e.resetAt || null : null, triedAt: new Date().toISOString() };
    }
    kv.set('hub.lists', { ...lists(), [src.id]: all[src.id] });
  }

  ctx.route('GET', '/hub', (req, res) => ctx.json(res, state()));

  // Read the lists: those older than a day (or all of them when the owner asks). Listing only: nothing is fetched to add.
  ctx.route('POST', '/hub/read', async (req, res, { body }) => {
    const force = body?.force === true;
    const want = sources().filter((s) => force || stale(s)).filter((s) => !(lists()[s.id]?.limitedUntil && Date.parse(lists()[s.id].limitedUntil) > Date.now() && s.kind === 'github'));
    for (const s of want) await read(s);
    ctx.json(res, state());
  });

  // The community switch: off from the start; on is the owner's own yes after the warning, with its source and date.
  ctx.route('POST', '/hub/community', (req, res, { body, owner }) => {
    if (!owner) return no(res, 403, 'From the desk window only.');
    const on = body?.on === true;
    kv.set('hub.community', { on, at: new Date().toISOString() });
    ctx.activity(on ? 'Community skill sources switched on' : 'Community skill sources switched off', on ? `${COMMUNITY_WARNING.text} ${COMMUNITY_WARNING.decision}` : null);
    ctx.json(res, { ...state(), message: on ? 'Community sources are on. Add one below; every skill still goes through the check and the Admin.' : 'Community sources are off. Only the makers\' own sources are listed.' });
  });

  ctx.route('POST', '/hub/sources', async (req, res, { body, owner }) => {
    if (!owner) return no(res, 403, 'From the desk window only.');
    if (!communityOn()) return no(res, 409, 'Switch on community sources first.');
    const a = parseAddress(body?.address);
    if (a.error) return no(res, 400, a.error);
    const same = [...TRUSTED, ...ownSources()].find((s) => (s.repo && s.repo.toLowerCase() === a.repo?.toLowerCase()) || (s.url && s.url === a.url) || (s.base && s.base === a.base));
    if (same) return no(res, 409, `${sourceLabel(same).name} is on the list already.`);
    if (ownSources().length >= 20) return no(res, 409, 'There are 20 community sources already. Take one off first.');
    const src = { id: 'c' + crypto.randomBytes(4).toString('hex'), ...a, addedAt: new Date().toISOString() };
    kv.set('hub.sources', [...ownSources(), src]);
    await read(src);
    const l = lists()[src.id];
    ctx.json(res, { ...state(), message: l?.error ? `Added to the list, but its skills could not be read: ${l.error}` : `Added. ${l?.skills?.length || 0} skill${l?.skills?.length === 1 ? '' : 's'} listed from ${src.label}.` });
  });
  ctx.route('POST', '/hub/sources/:id/drop', (req, res, { params, owner }) => {
    if (!owner) return no(res, 403, 'From the desk window only.');
    const keep = ownSources().filter((s) => s.id !== params.id);
    if (keep.length === ownSources().length) return no(res, 404, 'That source is not on the list.');
    kv.set('hub.sources', keep); const l = lists(); delete l[params.id]; kv.set('hub.lists', l);
    ctx.json(res, { ...state(), message: 'Taken off the list. Skills added from it stay until you remove them on the Agents page.' });
  });

  /** Read a listed skill and run the desk's check on it. The path comes from the list, never from the page. */
  async function checkOne(src, key) {
    const l = lists()[src.id];
    const sk = (l?.skills || []).find((s) => s.key === key);
    if (!sk) throw Object.assign(new Error('That skill is not on the list. Read the lists again.'), { status: 404 });
    const got = await readerFor(src).files(src, l, sk);
    const t = tmp();
    try {
      const root = path.join(t, 'skill'); fs.mkdirSync(root);
      const notRead = [];
      for (const f of got.files) {
        const rel = safeRel(f.rel); if (!rel) continue;
        const to = path.join(root, ...rel.split('/'));
        if (!to.startsWith(root + path.sep)) continue;
        fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, f.text || '');
        if (f.rel !== 'SKILL.md' && /\.(md|txt|json|ya?ml|csv)$/i.test(f.rel) && !f.read) notRead.push(f.rel);
      }
      const r = checkSkill(root, { trusted: trusted() });
      for (const n of notRead) r.lines.push({ level: 'yellow', text: `${n} was not read by the check (too large, or the source did not send it). It is left out.` });
      if (notRead.length) r.yellow += notRead.length;
      if (sk.fileCount) { r.lines.push({ level: 'red', text: `This skill has ${sk.fileCount} files; the desk named only ${MAX_NAMES}, so it cannot be checked.` }); r.red += 1; }
      const skill = deskSkill(r);
      const lab = sourceLabel(src);
      const rec = { cid: 'k' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), sourceId: src.id, sourceName: lab.name, sourceWhere: lab.where, trusted: !!src.trusted, key, sha: got.sha,
        title: cleanText(skill.title, 80) || cleanText(sk.title || sk.name, 80), description: skill.description, body: skill.body, red: r.red, yellow: r.yellow, lines: r.lines.map((x) => ({ level: x.level, text: cleanText(x.text, 400) })),
        hiddenRemoved: [...got.raw.matchAll(new RegExp(HIDDEN_CHARS.source, 'gu'))].length, leftOut: (r.files || []).map((x) => cleanText(x, 200)), cut: (r.body || '').length > skill.body.length,
        licence: l.licence || null, skillLicence: sk.licence || null, created: new Date().toISOString() };
      return rec;
    } finally { fs.rmSync(t, { recursive: true, force: true }); }
  }
  const keepChecked = (rec) => { const all = Object.values(checked()).sort((a, b) => b.created.localeCompare(a.created)).slice(0, KEEP_CHECKED - 1); kv.set('hub.checked', Object.fromEntries([rec, ...all].map((x) => [x.cid, x]))); return rec; };
  const out = (rec) => ({ cid: rec.cid, title: rec.title, description: rec.description, body: rec.body, lines: rec.lines, red: rec.red, yellow: rec.yellow, hiddenRemoved: rec.hiddenRemoved, leftOut: rec.leftOut, cut: rec.cut,
    findings: groups(rec.lines), source: rec.sourceName, where: rec.sourceWhere, trusted: rec.trusted, licence: rec.licence, skillLicence: rec.skillLicence, notTried: NOT_TRIED, diff: rec.diff || null, updates: !!rec.updates, limit: SKILL_LIMIT, honest: SKILL_HONEST });
  const refuse = (res, e) => (e.status ? no(res, e.status, e.message) : no(res, e.code === 'halted' ? 409 : 502, e.code === 'limit' ? limitLine() : e.code === 'halted' ? 'Everything is stopped. Press Resume, then try again.' : e.line || 'The skill could not be read just now (no answer from the source).'));

  ctx.route('POST', '/hub/check', async (req, res, { body, owner }) => {
    if (!owner) return no(res, 403, 'From the desk window only.');
    if (ctx.incognito) return no(res, 403, 'Skills are not added in Incognito: it keeps nothing.');
    const src = sources().find((s) => s.id === String(body?.source || ''));
    if (!src) return no(res, 404, 'That source is not on the list.');
    try { ctx.json(res, out(keepChecked(await checkOne(src, String(body?.key ?? ''))))); } catch (e) { refuse(res, e); }
  });

  // Ask the Admin. He sees the whole text that would be added, where it is from and what was left out.
  ctx.route('POST', '/hub/checked/:cid/ask', (req, res, { params, body, owner }) => {
    if (!owner) return no(res, 403, 'From the desk window only.');
    if (ctx.incognito) return no(res, 403, 'Skills are not added in Incognito: it keeps nothing.');
    const rec = checked()[params.cid];
    if (!rec) return no(res, 404, 'That check is not here any more. Read and check the skill again.');
    // the check shows, the Admin decides: only a skill the desk could not read stays out; the owner names the findings' number
    const hard = hardOf(rec.lines);
    if (hard.length) return no(res, 409, `${hard[0].why} ${hard[0].text}`);
    if (rec.red && body?.acceptFindings !== rec.red) return ctx.json(res, { error: `It has ${rec.red} finding${rec.red === 1 ? '' : 's'}. Read them, then choose to add it anyway or not.`, code: 'findings' }, 409);
    if (rec.state === 'waiting' || Object.values(checked()).some((c) => c.state === 'waiting' && c.sourceId === rec.sourceId && c.key === rec.key)) return no(res, 409, 'It is already waiting for the Admin.');
    if (!ctx.modules.isOn('agents') || !ctx.modules.api('agents')?.addSkill) return no(res, 409, 'Switch on Agents first.');
    // added already, and still on the Agents page (a skill removed there may be added again)
    const have = new Set((ctx.modules.api('agents').catalog?.().skills || []).map((s) => s.id));
    if (!rec.updates && added().some((a) => a.sourceId === rec.sourceId && a.key === rec.key && have.has(a.skillId))) return no(res, 409, 'It is added already; use Check for changes.');
    if (!door.isMainSpace()) return no(res, 409, SKILL_MAIN_ONLY);
    const when = String(rec.description || '').trim().slice(0, 160);
    const payload = { doing: rec.updates ? 'Update a skill' : 'Add a skill', skill: rec.title, whenToUseIt: when || null, source: `${rec.sourceName}, ${rec.sourceWhere}${rec.trusted ? ' (the maker\'s own source)' : ' (a community source)'}`,
      leftOut: rec.leftOut.length ? `${rec.leftOut.length} file${rec.leftOut.length === 1 ? '' : 's'} that came with it, never run` : 'Nothing', ...(rec.diff ? { change: rec.diff.words } : {}), ...(rec.red ? { findings: cardText(groups(rec.lines)) } : {}), text: rec.body };
    kv.set('hub.checked', { ...checked(), [rec.cid]: { ...rec, state: 'waiting' } });
    const detail = `${rec.yellow} yellow line${rec.yellow === 1 ? '' : 's'} in its check. ${NOT_TRIED}. A skill is text an agent reads; it starts on for no agent.`;
    door.askKeeper({ title: `${payload.doing}: ${rec.title}${rec.red ? ` (${rec.red} finding${rec.red === 1 ? '' : 's'})` : ''}`, detail, from: rec.sourceName, payload }).then((d) => {
      const now = checked()[rec.cid];
      const set = (patch) => kv.set('hub.checked', { ...checked(), [rec.cid]: { ...now, ...patch } });
      const tell = (state, words) => { try { ctx.events.emit('store', { hub: true, state }); ctx.events.emit('toast', { text: words, kind: state === 'added' ? 'ok' : state === 'failed' ? 'err' : '' }); } catch {} };
      if (!d.ok) { set({ state: d.reason === 'denied' ? 'denied' : 'ended' }); return tell('denied', d.reason === 'denied' ? `The Admin said no to the skill ${rec.title}. Nothing was added.` : `The request to add the skill ${rec.title} ended. Ask again.`); }
      try {
        // the Agents module checks the Admin's own yes for exactly this payload and uses it once
        const s = ctx.modules.api('agents').addSkill({ title: rec.title, body: rec.body, description: when }, { grant: d.id, payload });
        const at = new Date().toISOString();
        const old = rec.updates ? added().find((a) => a.aid === rec.updates) : null;
        const entry = { aid: old?.aid || 'a' + crypto.randomBytes(4).toString('hex'), skillId: s.id, title: rec.title, sourceId: rec.sourceId, sourceName: rec.sourceName, key: rec.key, sha: rec.sha, body: rec.body, addedAt: old?.addedAt || at, updatedAt: old ? at : null, state: null, diff: null };
        kv.set('hub.added', [...added().filter((a) => a.aid !== entry.aid), entry]);
        set({ state: 'added' });
        ctx.activity(`${old ? 'Updated' : 'Added'} the skill ${rec.title} from ${rec.sourceName}`);
        tell('added', old ? `The Admin approved the new version of ${rec.title}. It is added beside the old one; remove the old one on the Agents page when you are ready.` : `The Admin added the skill ${rec.title}. Tick it on an agent's page to use it.`);
      } catch (e) { ctx.log('skill add failed', e?.code || 'failed'); set({ state: 'failed' }); tell('failed', `The skill ${rec.title} could not be added.`); }
    }).catch(() => ctx.log('skill ask failed'));
    ctx.json(res, { message: 'Asked. It is added once the Admin approves it under Waiting for you.' });
  });

  // Check for changes: what was added, against the source as it is now. Listed only; nothing is updated by itself.
  ctx.route('POST', '/hub/changes', async (req, res, { owner }) => {
    if (!owner) return no(res, 403, 'From the desk window only.');
    const list = added();
    for (const s of sources().filter((x) => list.some((a) => a.sourceId === x.id) && stale(x))) await read(s);
    for (const a of list) {
      const src = sources().find((s) => s.id === a.sourceId);
      const sk = (lists()[a.sourceId]?.skills || []).find((s) => s.key === a.key);
      if (!src) { a.state = 'off'; continue; }
      if (stale(src)) { a.state = 'unread'; continue; }   // its list could not be read again just now: nothing was compared
      if (!sk) { a.state = lists()[a.sourceId]?.error ? 'unread' : 'gone'; continue; }
      let sha = sk.sha || null;
      if (!sha) { try { sha = blobSha((await readerFor(src).raw(readerFor(src).fileUrl(src, lists()[a.sourceId], sk, 'SKILL.md'))).bytes); } catch { a.state = 'unread'; continue; } }
      a.state = sha === a.sha ? 'same' : 'changed';
    }
    kv.set('hub.added', list);
    const count = (st) => list.filter((a) => a.state === st).length;
    const n = count('changed'); const g = count('gone'); const same = count('same');
    const u = count('unread'); const o = count('off'); const nc = u + o;   // nothing was compared for these
    const why = !o ? (nc === 1 ? 'its source was not read just now' : 'their sources were not read just now') : !u ? (nc === 1 ? 'its source is switched off' : 'their sources are switched off') : 'their sources are switched off or were not read just now';
    const notCompared = nc ? `${nc} skill${nc === 1 ? '' : 's'} could not be compared: ${why}.` : '';
    const gone = g ? `${g} skill${g === 1 ? ' is' : 's are'} no longer at ${g === 1 ? 'its source' : 'their sources'}.` : '';
    const sameLine = n || g || !same ? null : same === list.length ? 'No added skill has changed at its source.' : 'No other added skill has changed at its source.';
    ctx.json(res, { ...state(), message: !list.length ? 'No skill was added from these sources yet.' : [n ? `${n} skill${n === 1 ? ' has' : 's have'} changed at the source. Nothing was updated: open one to see the difference.` : null, gone, sameLine, notCompared].filter(Boolean).join(' ') });
  });

  // An update: the new text, the difference in plain words, the check again; then the Admin is asked like an add.
  ctx.route('POST', '/hub/added/:aid/update', async (req, res, { params, owner }) => {
    if (!owner) return no(res, 403, 'From the desk window only.');
    if (ctx.incognito) return no(res, 403, 'Skills are not added in Incognito: it keeps nothing.');
    const a = added().find((x) => x.aid === params.aid);
    if (!a) return no(res, 404, 'That skill was not added from a source here.');
    const src = sources().find((s) => s.id === a.sourceId);
    if (!src) return no(res, 409, 'Its source is not on the list now.');
    try {
      const rec = await checkOne(src, a.key);
      rec.updates = a.aid; rec.diff = plainDiff(a.body, rec.body);
      ctx.json(res, out(keepChecked(rec)));
    } catch (e) { refuse(res, e); }
  });
}
