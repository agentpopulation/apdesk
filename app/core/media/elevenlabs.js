// ElevenLabs speech with the person's ElevenLabs service key (the one Voice already uses). Text to speech makes an MP3;
// "listen" (speech to text) is Voice's recording turned into words. API: elevenlabs.io/docs/api-reference.
import { fail, httpFail } from './util.js';

export const ELEVEN_VOICE = 'JBFqnCBsd6RMkjVDRZzb';      // a premade voice from the ElevenLabs docs

export default {
  id: 'elevenlabs', name: 'ElevenLabs', sendsTo: 'ElevenLabs', where: 'online',
  kinds: ['speech', 'listen'],
  defaults: { speech: 'eleven_multilingual_v2', listen: 'scribe_v1' },
  key: { from: 'service', id: 'elevenlabs' },
  base() { return 'https://api.elevenlabs.io'; },
  async run(req, io) {
    const model = req.model || this.defaults[req.kind];
    if (req.kind === 'listen') {
      const sound = (req.inputs || []).find(x => x.kind === 'voice');
      if (!sound) throw fail('No recording to send.', 'bad_input', { status: 400 });
      const form = new FormData();
      form.append('model_id', model);
      if (req.language && req.language !== 'auto') form.append('language_code', req.language);
      form.append('file', new Blob([sound.data]), sound.name || 'recording.' + (sound.ext || 'wav'));
      const r = await io.fetch(io.base + '/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': io.key }, body: form, signal: io.signal });
      if (!r.ok) { io.refused?.(r.status); throw await httpFail(r, 'ElevenLabs'); }
      return { model, text: String((await r.json().catch(() => ({}))).text || '').trim(), files: [] };
    }
    const r = await io.fetch(`${io.base}/v1/text-to-speech/${encodeURIComponent(req.voice || ELEVEN_VOICE)}?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': io.key, 'content-type': 'application/json', accept: 'audio/mpeg' }, body: JSON.stringify({ text: req.prompt, model_id: model }), signal: io.signal });
    if (!r.ok) { io.refused?.(r.status); throw await httpFail(r, 'ElevenLabs'); }
    return { model, files: [{ data: Buffer.from(await r.arrayBuffer()), ext: 'mp3' }] };
  },
};
