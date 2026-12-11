// Cloudflare Workers AI with the person's own token (the "cloudflare" key on the Models page, whose base URL holds his
// account id): pictures (Flux) and speech (MeloTTS). Free within Cloudflare's daily allowance; the account's plan says
// what happens past it, so the door treats it as free only when the key is marked Free tier.
// API: POST https://api.cloudflare.com/client/v4/accounts/<account id>/ai/run/<model> (developers.cloudflare.com/workers-ai).
import { fail, httpFail } from './util.js';

/** The account's run address from the key's base URL (".../accounts/<id>/ai/v1" or ".../accounts/<id>"). */
export function runBase(baseUrl) {
  const m = /^(https?:\/\/[^/]+\/client\/v4\/accounts\/[^/]+)/.exec(String(baseUrl || ''));
  return m ? m[1] + '/ai/run/' : null;
}

export default {
  id: 'cloudflare', name: 'Cloudflare', sendsTo: 'Cloudflare', where: 'online',
  kinds: ['picture', 'speech'],
  defaults: { picture: '@cf/black-forest-labs/flux-1-schnell', speech: '@cf/myshell-ai/melotts' },
  key: { from: 'model', id: 'cloudflare' },
  base(meta) { return runBase(meta?.baseUrl); },
  async run(req, io) {
    if (!io.base) throw fail('Your Cloudflare key needs its account address. Add it with the key on the Models page.', 'no_key', { status: 409 });
    const model = req.model || this.defaults[req.kind];
    const body = req.kind === 'speech' ? { prompt: req.prompt, lang: req.voice || 'en' } : { prompt: req.prompt, steps: 4 };
    const r = await io.fetch(io.base + model, { method: 'POST', headers: { authorization: 'Bearer ' + io.key, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: io.signal });
    if (!r.ok) throw await httpFail(r, 'Cloudflare');
    const j = await r.json().catch(() => ({}));
    const b64 = req.kind === 'speech' ? j?.result?.audio : j?.result?.image;
    if (!b64) throw fail('Cloudflare sent nothing back.', 'provider', { status: 502 });
    return { model, files: [{ data: Buffer.from(b64, 'base64'), ext: req.kind === 'speech' ? 'mp3' : 'jpg' }] };
  },
};
