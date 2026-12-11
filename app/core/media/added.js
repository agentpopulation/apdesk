// "An added API": one more provider the person adds as data, no code. It speaks the common OpenAI-style media shape:
// pictures POST <address>/images/generations, edits POST <address>/images/edits, speech POST <address>/audio/speech.
// Its entry: { id, name, baseUrl, kinds: ['picture'|'edit'|'speech'], model, keyHow: 'bearer'|'header:<name>'|'none',
//              price: { each, per: 'picture'|'second'|'1000 characters'|'clip', currency } | null (cost not known) }.
import { fail, httpFail, fromDataUrl, sizeOf } from './util.js';
import { isLocalAddress } from '../offline.js';

export const ADDED_KINDS = ['picture', 'edit', 'speech'];
const ID = /^[a-z0-9][a-z0-9-]{0,30}$/;

/** A checked entry, or an Error with a plain line. The key itself is never part of the entry. */
export function checkEntry(e = {}) {
  const bad = (m) => fail(m, 'bad_entry', { status: 400 });
  const id = String(e.id || '').toLowerCase();
  if (!ID.test(id)) return bad('Give it a short name of letters, numbers and dashes.');
  let u; try { u = new URL(String(e.baseUrl || '')); } catch { return bad('Enter the full address, starting with https://.'); }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLocalAddress(u.href))) return bad('An online address must start with https://.');
  const kinds = (Array.isArray(e.kinds) ? e.kinds : [e.kind]).filter(k => ADDED_KINDS.includes(k));
  if (!kinds.length) return bad('Choose what it makes: picture, edit or speech.');
  const keyHow = String(e.keyHow || 'bearer');
  if (!/^(bearer|none|header:[A-Za-z0-9-]{1,40})$/.test(keyHow)) return bad('The key goes as Bearer, in a named header, or not at all.');
  let price = null;
  if (e.price && e.price.each != null) {
    const each = Number(e.price.each);
    if (!(each >= 0) || !['picture', 'second', '1000 characters', 'clip'].includes(e.price.per) || !/^[A-Z]{3}$/.test(String(e.price.currency || ''))) return bad('A price needs an amount, what it is per, and a three-letter currency.');
    price = { each, per: e.price.per, currency: e.price.currency };
  }
  return { id, name: String(e.name || id).slice(0, 40), baseUrl: u.href.replace(/\/$/, ''), kinds, model: String(e.model || '').slice(0, 120), keyHow, price, at: e.at || new Date().toISOString() };
}

/** The adapter for one entry. */
export function addedAdapter(entry) {
  const local = isLocalAddress(entry.baseUrl);
  return {
    id: 'added:' + entry.id, name: entry.name, sendsTo: entry.name, where: local ? 'lan' : 'online', added: true,
    kinds: entry.kinds, defaults: Object.fromEntries(entry.kinds.map(k => [k, entry.model])),
    key: entry.keyHow === 'none' ? null : { from: 'added', id: entry.id },
    base() { return entry.baseUrl; },
    headers(key) { return entry.keyHow === 'bearer' ? { authorization: 'Bearer ' + key } : entry.keyHow.startsWith('header:') ? { [entry.keyHow.slice(7)]: key } : {}; },
    async run(req, io) {
      const model = req.model || entry.model || undefined;
      const h = this.headers(io.key || '');
      let r;
      if (req.kind === 'speech') {
        r = await io.fetch(io.base + '/audio/speech', { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ model, input: req.prompt, voice: req.voice || 'alloy' }), signal: io.signal });
        if (!r.ok) throw await httpFail(r, entry.name);
        return { model, files: [{ data: Buffer.from(await r.arrayBuffer()), ext: 'mp3' }] };
      }
      const { width, height } = sizeOf(req.size);
      if (req.kind === 'edit') {
        const pic = (req.inputs || []).find(x => x.kind === 'picture');
        if (!pic) throw fail('An edit needs a picture.', 'bad_input', { status: 400 });
        const form = new FormData();
        if (model) form.append('model', model);
        form.append('prompt', req.prompt); form.append('response_format', 'b64_json');
        form.append('image', new Blob([pic.data], { type: pic.mime }), 'input.' + pic.ext);
        r = await io.fetch(io.base + '/images/edits', { method: 'POST', headers: h, body: form, signal: io.signal });
      } else {
        r = await io.fetch(io.base + '/images/generations', { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ model, prompt: req.prompt, size: `${width}x${height}`, n: 1, response_format: 'b64_json' }), signal: io.signal });
      }
      if (!r.ok) throw await httpFail(r, entry.name);
      const j = await r.json().catch(() => ({}));
      const files = [];
      for (const d of j.data || []) {
        if (d.b64_json) files.push({ data: Buffer.from(d.b64_json, 'base64'), ext: 'png' });
        else if (d.url?.startsWith('data:')) { const f = fromDataUrl(d.url); if (f) files.push(f); }
      }
      if (!files.length) throw fail(`${entry.name} sent no picture back.`, 'provider', { status: 502 });
      return { model, files };
    },
  };
}
