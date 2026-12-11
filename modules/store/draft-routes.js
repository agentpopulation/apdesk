// "Write it with a model": a draft the owner reads, edits and saves himself. Routes are added here.
// The draft is answered inline: no job, nothing kept. It is saved only by the owner's own Save, through today's routes.
import fs from 'node:fs';
import path from 'node:path';
import { checkSkill, SKILL_HONEST } from '../../app/core/module-check/skill.mjs';
import { writerModels, readDraft, draftPrompt, DRAFT_KINDS, DRAFT_LIMITS, PAID_HELD, FREE_UNMARKED } from './writer.js';

const MAX_ASK = 2000;

export function draftRoutes(ctx, { door, tmp, trusted, no }) {
  // the three lists for the one picker
  ctx.route('GET', '/draft/models', async (req, res, { owner }) => {
    if (!owner) return no(res, 403, 'From the desk window only.');
    ctx.json(res, await writerModels(ctx));
  });

  ctx.route('POST', '/draft', async (req, res, { body, owner }) => {
    if (!owner) return no(res, 403, 'Write from the desk window.');
    const what = String(body?.what || '');
    if (!DRAFT_KINDS.includes(what)) return no(res, 400, 'A draft is a skill, a personality or standing instructions.');
    const ask = String(body?.ask || '').trim().slice(0, MAX_ASK);
    if (!ask) return no(res, 400, 'Say in a sentence what it should say.');
    const pick = body?.provider ? { provider: String(body.provider), model: body.model ? String(body.model) : null } : null;
    // a model from the paid list is held here while paid calls are off; the model door holds every paid call as well
    if (pick) {
      const w = await writerModels(ctx);
      if (!w.paidOn && w.paid.some((e) => e.provider === pick.provider && e.model === pick.model)) return no(res, 409, PAID_HELD);
      const held = w.free.find((e) => e.provider === pick.provider && e.model === pick.model && e.why === FREE_UNMARKED); if (held) return no(res, 409, FREE_UNMARKED);
    }
    // the text there is now goes to the model cut to the sizes of the boxes it came from, as the ask is
    const c = body?.current; const cut = (v, n) => String(v ?? '').slice(0, n);
    const current = what === 'skill' ? (c && typeof c === 'object' ? { title: cut(c.title, DRAFT_LIMITS.title), description: cut(c.description, DRAFT_LIMITS.description), body: cut(c.body, DRAFT_LIMITS.body) } : cut(c, DRAFT_LIMITS.body)) : cut(c, DRAFT_LIMITS[what]);
    const stop = new AbortController(); res.on('close', () => { if (!res.writableEnded) stop.abort(); });
    let r;
    try { r = await ctx.model.chat({ ...(pick ? { model: pick } : {}), purpose: 'plan', signal: stop.signal, maxTokens: what === 'skill' ? 2500 : 1500, messages: draftPrompt({ what, ask, current }) }); }
    catch (e) { return no(res, 502, `The model did not answer, so nothing was written. ${ctx.plainFailure(e).line}`); }   // the door's own words
    const d = readDraft(what, r.text);
    let lines = [];
    if (what === 'skill') {
      // the same check a skill from a file gets, on a copy in the Store's temporary folder that is removed at once
      const t = tmp();
      try {
        const f = path.join(t, 'SKILL.md');
        fs.writeFileSync(f, `---\nname: ${d.title}\ndescription: ${d.description}\n---\n${d.body}\n`);
        // the temporary file has 4 lines of header before the steps: a line number is said as a line of the steps box
        lines = checkSkill(f, { trusted: trusted() }).lines.filter((l) => l.level !== 'info')
          .map((l) => ({ ...l, text: String(l.text).replace(/^Line (\d+)\b/, (m, n) => (Number(n) > 4 ? `Line ${Number(n) - 4} of the steps` : 'In the name or when to use it')) }));
      } finally { fs.rmSync(t, { recursive: true, force: true }); }
    }
    if (d.hiddenRemoved) lines.push({ level: 'yellow', text: `${d.hiddenRemoved} hidden character${d.hiddenRemoved === 1 ? ' was' : 's were'} taken out.` });
    if (d.cut) lines.push({ level: 'yellow', text: 'The draft was longer than this field holds, so it was cut.' });
    ctx.json(res, { ...d, lines, red: lines.filter((l) => l.level === 'red').length, by: r.label || null, honest: what === 'skill' ? SKILL_HONEST : null });
  });
}
