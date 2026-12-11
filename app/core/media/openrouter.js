// OpenRouter picture models with the person's OpenRouter key (all paid; the model door's free-only rule for chat stays as
// it is). API: POST https://openrouter.ai/api/v1/chat/completions with modalities ["image", "text"]; pictures come back as
// data URLs in message.images.
import { fail, httpFail, fromDataUrl } from './util.js';

export default {
  id: 'openrouter', name: 'OpenRouter', sendsTo: 'OpenRouter', where: 'online',
  kinds: ['picture', 'edit'],
  defaults: { picture: 'google/gemini-3.1-flash-lite-image', edit: 'google/gemini-nano-banana-2.1' },
  key: { from: 'model', id: 'openrouter' },
  base() { return 'https://openrouter.ai/api/v1'; },
  async run(req, io) {
    const model = req.model || this.defaults[req.kind];
    const content = [{ type: 'text', text: req.prompt }];
    for (const x of req.inputs || []) if (x.kind === 'picture') content.push({ type: 'image_url', image_url: { url: `data:${x.mime};base64,${x.data.toString('base64')}` } });
    const r = await io.fetch(io.base + '/chat/completions', { method: 'POST', headers: { authorization: 'Bearer ' + io.key, 'content-type': 'application/json' }, body: JSON.stringify({ model, modalities: ['image', 'text'], messages: [{ role: 'user', content }] }), signal: io.signal });
    if (!r.ok) throw await httpFail(r, 'OpenRouter');
    const j = await r.json().catch(() => ({}));
    const files = (j?.choices?.[0]?.message?.images || []).map(i => fromDataUrl(i?.image_url?.url)).filter(Boolean);
    if (!files.length) throw fail('OpenRouter sent no picture back.', 'provider', { status: 502 });
    return { model, files };
  },
};
