// Gemini with the key the person already added on the Models page: speech (free tier on a free key), and the paid
// picture, edit, video and music models. API: generativelanguage.googleapis.com/v1beta, models/<id>:generateContent, and
// models/<id>:predictLongRunning for video (an operation the door polls, so a video job survives a restart).
import { fail, httpFail, pcmToWav, extOf } from './util.js';

export const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
/** Google's own words, read with the pricing page and the API terms (sources below). Shown on the card of a free key. */
export const FREE_TIER_WORDS = Object.freeze({
  line: 'Free tier: Google says what you send is used to improve its products. Do not send personal or sensitive text.',
  said: ['"Used to improve our products: Yes" (free tier)', '"Do not submit sensitive, confidential, or personal information to the Unpaid Services."'],
  source: ['https://ai.google.dev/gemini-api/docs/pricing', 'https://ai.google.dev/gemini-api/terms'],
  read: '2026-12-10',
});

const pick = (j) => (j?.candidates?.[0]?.content?.parts || []).filter(p => p.inlineData?.data);

export default {
  id: 'gemini', name: 'Google Gemini', sendsTo: 'Google', where: 'online',
  kinds: ['picture', 'edit', 'video', 'speech', 'music'],
  defaults: { picture: 'gemini-3.1-flash-lite-image', edit: 'gemini-3.1-flash-lite-image', video: 'gemini-omni-1.2-flash', speech: 'gemini-3.8-flash-lite-tts', music: 'lyria-3-clip-preview' },
  key: { from: 'model', id: 'gemini' },
  base() { return GEMINI; },
  async run(req, io) {
    const model = req.model || this.defaults[req.kind];
    const h = { 'x-goog-api-key': io.key, 'content-type': 'application/json' };
    if (req.kind === 'video') {
      const instance = { prompt: req.prompt };
      const pic = (req.inputs || []).find(x => x.kind === 'picture');
      if (pic) instance.image = { bytesBase64Encoded: pic.data.toString('base64'), mimeType: pic.mime };
      const r = await io.fetch(`${io.base}/models/${encodeURIComponent(model)}:predictLongRunning`, { method: 'POST', headers: h, body: JSON.stringify({ instances: [instance], parameters: { durationSeconds: req.seconds || 8 } }), signal: io.signal });
      if (!r.ok) throw await httpFail(r, 'Gemini');
      const j = await r.json().catch(() => ({}));
      if (!j.name) throw fail('Gemini did not take the job.', 'provider', { status: 502 });
      return { model, remote: { op: j.name } };
    }
    const parts = [{ text: req.prompt }];
    for (const x of req.inputs || []) if (x.kind === 'picture') parts.push({ inlineData: { mimeType: x.mime, data: x.data.toString('base64') } });
    const gen = req.kind === 'speech'
      ? { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: req.voice || 'Kore' } } } }
      : req.kind === 'music' ? { responseModalities: ['AUDIO'] } : { responseModalities: ['TEXT', 'IMAGE'] };
    const r = await io.fetch(`${io.base}/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: h, body: JSON.stringify({ contents: [{ parts }], generationConfig: gen }), signal: io.signal });
    if (!r.ok) throw await httpFail(r, 'Gemini');
    const got = pick(await r.json().catch(() => ({})));
    if (!got.length) throw fail('Gemini sent nothing back. Its own safety rules may have held it.', 'provider', { status: 502 });
    const files = got.map(p => {
      const mime = p.inlineData.mimeType || '';
      const data = Buffer.from(p.inlineData.data, 'base64');
      // speech comes as raw 16-bit PCM ("audio/L16;codec=pcm;rate=24000"): wrapped as a WAV file
      if (/^audio\/(l16|pcm)/i.test(mime)) return { data: pcmToWav(data, Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000), ext: 'wav' };
      return { data, ext: extOf(mime, req.kind === 'music' ? 'mp3' : 'png') };
    });
    return { model, files };
  },
  async poll(remote, io) {
    const r = await io.fetch(`${io.base}/${remote.op}`, { headers: { 'x-goog-api-key': io.key }, signal: io.signal });
    if (!r.ok) throw await httpFail(r, 'Gemini');
    const j = await r.json().catch(() => ({}));
    if (!j.done) return { done: false };
    if (j.error) throw fail('Gemini could not make the video.', 'provider', { status: 502 });
    const files = [];
    for (const s of j.response?.generateVideoResponse?.generatedSamples || []) {
      if (!s?.video?.uri) continue;
      // the key goes only to Google's own address, never to one the answer names elsewhere
      let same = false; try { same = new URL(s.video.uri).origin === new URL(io.base).origin; } catch {}
      if (!same) throw fail('Gemini named a video address outside Google, so the video was not fetched.', 'provider', { status: 502 });
      const v = await io.fetch(s.video.uri, { headers: { 'x-goog-api-key': io.key }, signal: io.signal });
      if (!v.ok) throw await httpFail(v, 'Gemini');
      files.push({ data: Buffer.from(await v.arrayBuffer()), ext: 'mp4' });
    }
    return { done: true, files };
  },
};
