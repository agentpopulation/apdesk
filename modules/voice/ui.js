// Voice in the browser: a floating mic button (dictation into the message box) and a read-aloud button, plus
// window.apdVoice = { listen(onText), speak(text), stop(), state() } for the chat. Edge and Chrome need no install.
// Dictation uses the Web Speech API (the browser sends the audio to Microsoft or Google to recognise it) or, when the owner
// chose it and whisper.cpp was found, records a 16 kHz WAV here and transcribes it on this PC. Read aloud uses
// speechSynthesis or Piper. Panic and switching Voice off stop everything and remove the buttons.
const API = '/api/m/voice';
// Dictation languages: the browser's own choice first, then the common ones by name (the code is what the engine is given).
const LANGS = [['auto', 'Same as the browser'], ['ar', 'Arabic'], ['bn', 'Bengali'], ['zh', 'Chinese'], ['nl', 'Dutch'], ['en', 'English'], ['fr', 'French'], ['de', 'German'], ['el', 'Greek'], ['he', 'Hebrew'], ['hi', 'Hindi'], ['id', 'Indonesian'], ['it', 'Italian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['ms', 'Malay'], ['mr', 'Marathi'], ['fa', 'Persian'], ['pl', 'Polish'], ['pt', 'Portuguese'], ['ru', 'Russian'], ['es', 'Spanish'], ['sw', 'Swahili'], ['sv', 'Swedish'], ['ta', 'Tamil'], ['te', 'Telugu'], ['th', 'Thai'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['ur', 'Urdu'], ['vi', 'Vietnamese']];
const session = () => { try { return window.apd?.session?.() || document.querySelector('meta[name="apd-session"]')?.content || ''; } catch { return ''; } };
const call = async (p, { method = 'GET', body, raw } = {}) => {
  const r = await fetch(API + p, { method, headers: { 'x-apd-session': session(), ...(raw ? { 'content-type': 'audio/wav' } : body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || `Request failed (${r.status})`), { status: r.status, data: d });
  return d;
};
const Rec = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;
const say = (t, k) => { try { window.apd?.toast?.(t, k); } catch {} };

let status = null; let el = null; let lastField = null;
const live = { rec: null, recorder: null, audio: null, listening: false };

async function loadStatus() { try { status = await call('/status'); } catch { status = null; } return status; }
const elevenKey = () => !!status?.hosted?.find(x => x.id === 'elevenlabs')?.hasKey;
// "local" or "elevenlabs": the browser records or sends text to this desk and the server engine does the work
const useLocalDictation = () => (status?.prefs?.dictation === 'local' && status?.whisper?.found && status?.whisper?.model) || (status?.prefs?.dictation === 'elevenlabs' && elevenKey());
// "Speak on the desk" is greyed out only when no engine on the desk can speak: Piper, Pocket TTS or an ElevenLabs key
export const speakOnDeskOff = (s) => !s?.piper?.found && !(s?.hosted || []).find(x => x.id === 'elevenlabs')?.hasKey && !(s?.engines?.speak || []).includes('Pocket TTS on this PC');
const useLocalVoice = () => (status?.prefs?.readAloud === 'local' && status?.piper?.found && status?.piper?.voice) || (status?.prefs?.readAloud === 'elevenlabs' && elevenKey()) || (status?.prefs?.readAloud === 'pocket' && (status?.engines?.speak || []).includes('Pocket TTS on this PC'));

// ---------- dictation
function listen(onText, { onEnd, lang } = {}) {
  stopListening();
  if (useLocalDictation()) return listenLocal(onText, onEnd);
  const R = Rec();
  if (!R) { say('This browser has no dictation. Use Edge or Chrome, or pick local dictation in Settings › Voice.', 'err'); onEnd?.(); return false; }
  const rec = new R();
  rec.lang = lang || (status?.prefs?.language && status.prefs.language !== 'auto' ? status.prefs.language : (window.apd?.state?.settings?.locale || navigator.language));
  rec.interimResults = false; rec.continuous = true;
  rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onText?.(e.results[i][0].transcript.trim()); };
  rec.onerror = (e) => { if (e.error === 'not-allowed') say('The browser was not allowed to use the microphone.', 'err'); else if (e.error !== 'aborted' && e.error !== 'no-speech') say('Dictation stopped: ' + e.error, 'err'); };
  rec.onend = () => { live.rec = null; live.listening = false; paint(); onEnd?.(); };
  live.rec = rec; live.listening = true; paint();
  try { rec.start(); } catch { live.listening = false; paint(); return false; }
  return true;
}
async function listenLocal(onText, onEnd) {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } }); }
  catch { say('The browser was not allowed to use the microphone.', 'err'); onEnd?.(); return false; }
  const ac = new AudioContext({ sampleRate: 16000 });
  const src = ac.createMediaStreamSource(stream); const proc = ac.createScriptProcessor(4096, 1, 1); const chunks = [];
  proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  src.connect(proc); proc.connect(ac.destination);
  live.listening = true; paint();
  live.recorder = { stop: async (send = true) => {
    live.recorder = null; live.listening = false; paint();
    proc.disconnect(); src.disconnect(); stream.getTracks().forEach(t => t.stop()); const rate = ac.sampleRate; await ac.close().catch(() => {});
    if (!send || !chunks.length) { onEnd?.(); return; }
    try { el?.classList.add('busy'); const r = await call('/dictate', { method: 'POST', raw: wav(chunks, rate) }); if (r.text) onText?.(r.text); }
    catch (e) { say(e, 'err'); } finally { el?.classList.remove('busy'); onEnd?.(); }
  } };
  return true;
}
function wav(chunks, rate) {
  const n = chunks.reduce((a, c) => a + c.length, 0); const b = new DataView(new ArrayBuffer(44 + n * 2));
  const s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 2, true);
  let o = 44; for (const c of chunks) for (const v of c) { b.setInt16(o, Math.max(-1, Math.min(1, v)) * 0x7fff, true); o += 2; }
  return new Blob([b.buffer], { type: 'audio/wav' });
}
function stopListening(send = true) { if (live.rec) { try { live.rec.stop(); } catch {} } if (live.recorder) live.recorder.stop(send); live.listening = false; paint(); }

// ---------- read aloud
async function speak(text) {
  const t = String(text || '').replace(/[*_`#>|]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  stopSpeaking();
  if (useLocalVoice()) {
    try { const r = await call('/speak', { method: 'POST', body: { text: t } }); live.audio = new Audio(r.url); live.audio.onended = () => { live.audio = null; paint(); }; await live.audio.play(); paint(); return true; }
    catch (e) { say((window.apd?.plainError?.(e) || 'The voice on this PC did not answer.') + ' Using the browser voice.', 'err'); }
  }
  if (!window.speechSynthesis) { say('This browser cannot read aloud.', 'err'); return false; }
  const u = new SpeechSynthesisUtterance(t.slice(0, 8000));
  const want = status?.prefs?.voiceName; const v = want && speechSynthesis.getVoices().find(x => x.name === want);
  if (v) u.voice = v;
  u.onend = u.onerror = () => paint();
  speechSynthesis.speak(u); paint();
  return true;
}
function stopSpeaking() { try { window.speechSynthesis?.cancel(); } catch {} if (live.audio) { live.audio.pause(); live.audio = null; } paint(); }
const speaking = () => !!live.audio || !!window.speechSynthesis?.speaking;
function stop() { stopListening(false); stopSpeaking(); }

// ---------- the floating buttons
const isField = (n) => n && (n.tagName === 'TEXTAREA' || (n.tagName === 'INPUT' && /^(text|search|)$/.test(n.type))) && !n.closest('#apd-voice');
const onFocus = (e) => { if (isField(e.target)) lastField = e.target; };
function target() { return [lastField, document.querySelector('.compose textarea'), document.querySelector('#view textarea')].find(n => n && n.isConnected) || null; }
function insert(field, text) {
  if (!field || !text) return;
  const a = field.selectionStart ?? field.value.length, b = field.selectionEnd ?? field.value.length;
  const pre = field.value.slice(0, a); const sep = pre && !/\s$/.test(pre) ? ' ' : '';
  field.value = pre + sep + text + field.value.slice(b);
  const pos = (pre + sep + text).length; try { field.setSelectionRange(pos, pos); } catch {}
  field.dispatchEvent(new Event('input', { bubbles: true })); field.focus();
}
function lastReply() { const m = [...document.querySelectorAll('.msg.it')].pop(); if (!m) return ''; const c = m.cloneNode(true); c.querySelectorAll('.who, button, .card').forEach(x => x.remove()); return c.textContent.trim(); }
function paint() {
  if (!el) return;
  el.querySelector('.mic').setAttribute('aria-pressed', String(live.listening));
  el.querySelector('.mic').title = live.listening ? 'Stop dictation' : 'Dictate into the message box';
  el.querySelector('.read').setAttribute('aria-pressed', String(speaking()));
  el.querySelector('.read').title = speaking() ? 'Stop reading' : 'Read aloud the selected text or the last reply';
}
const CSS = `#apd-voice{position:fixed;right:18px;bottom:40px;z-index:40;display:flex;gap:6px;padding:4px;border-radius:24px;background:var(--card);border:1px solid var(--line);box-shadow:0 2px 12px rgba(0,0,0,.14)}
#apd-voice button{width:34px;height:34px;border-radius:50%;color:inherit;display:grid;place-items:center}#apd-voice button:hover{background:var(--line)}
#apd-voice button svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
#apd-voice button[aria-pressed=true]{background:var(--accent);color:#fff;border-color:var(--accent)}
#apd-voice.busy .mic{opacity:.6;cursor:progress}
body.halted #apd-voice{display:none}
.view:not(.chatv){padding-bottom:68px}
@media (max-width:860px){#apd-voice{bottom:38px;right:12px}#apd-voice button{width:36px;height:36px}.onb .card{padding-bottom:84px}}`;
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const SPK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>';
let unsub = [];
function subscribe() {
  for (const f of unsub.splice(0)) { try { f(); } catch {} }
  const apd = window.apd; if (!apd?.on || !el) return;
  unsub.push(apd.on('panic', (s) => { if (s?.halted) stop(); }));
  unsub.push(apd.on('modules', (m) => { if (m?.id === 'voice' && m.on === false) uninstall(); }));
}
const onHash = () => setTimeout(subscribe, 0);     // the shell clears page listeners on every page change
const onPanicClick = () => stop();

export function install() {
  if (el?.isConnected) return el;
  const style = document.createElement('style'); style.id = 'apd-voice-css'; style.textContent = CSS;
  el = document.createElement('div'); el.id = 'apd-voice';
  el.innerHTML = `<button type="button" class="mic" aria-label="Dictate" aria-pressed="false">${MIC}</button><button type="button" class="read" aria-label="Read aloud" aria-pressed="false">${SPK}</button>`;
  el.querySelector('.mic').addEventListener('mousedown', (e) => e.preventDefault());           // keep the caret in the message box
  el.querySelector('.mic').onclick = () => { if (live.listening) return stopListening(true); const f = target(); if (!f) return say('Click into the message box first.'); listen((t) => insert(f, t)); };
  el.querySelector('.read').onclick = () => { if (speaking()) return stopSpeaking(); const sel = String(window.getSelection?.() || '').trim(); const t = sel || lastReply(); if (!t) return say('Select some text, or open a chat with a reply.'); speak(t); };
  document.head.append(style); document.body.append(el);
  document.addEventListener('focusin', onFocus); window.addEventListener('hashchange', onHash);
  document.getElementById('panic')?.addEventListener('click', onPanicClick);
  window.apdVoice = { listen, speak, stop, stopListening, state: () => ({ listening: live.listening, speaking: speaking(), dictation: useLocalDictation() ? status.prefs.dictation : Rec() ? 'browser' : 'none', readAloud: useLocalVoice() ? status.prefs.readAloud : window.speechSynthesis ? 'browser' : 'none' }) };
  subscribe(); loadStatus();
  return el;
}
export function uninstall() {
  stop();
  for (const f of unsub.splice(0)) { try { f(); } catch {} }
  document.removeEventListener('focusin', onFocus); window.removeEventListener('hashchange', onHash);
  document.getElementById('panic')?.removeEventListener('click', onPanicClick);
  el?.remove(); document.getElementById('apd-voice-css')?.remove(); el = null;
  delete window.apdVoice;
}
// The shell imports this file when Voice is on (Settings, or a page that uses voice): put the buttons up at once.
if (typeof document !== 'undefined') install();
export const boot = install;
export const unload = uninstall;

// ---------- Settings › Voice
const SECTIONS_CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];
export const settings = {
  voice: { title: 'Voice', async render(host, ui) {
    install();
    const { h, card, btn, toast, seg } = ui;
    ui.linkCss(...SECTIONS_CSS);
    const row = ui.formRow; const field = (...k) => h('span', { class: 'field' }, ...k.filter(Boolean));
    const body = h('div', { class: 'stack' }); host.append(body);
    // A change saves by itself and answers beside its control: Saving, then a tick, or the reason. The marks live outside
    // paintAll, so the page can be drawn again after a save and the answer stays in view.
    const marks = {}; const mk = (k) => (marks[k] ??= ui.savedMark());
    const save = async (patch, key) => {
      const m = mk(key || Object.keys(patch)[0]); m.saving();
      try { status = await call('/settings', { method: 'POST', body: patch }); m.ok(); } catch (e) { m.fail(e); }
      paintAll();
    };
    const chip = (ok, yes, no) => ui.chip(ok ? yes : no, { kind: ok ? 'live' : 'idle' });
    // read aloud has one more choice than dictation: Pocket TTS on this PC
    const CHOICES = { listen: [['Browser', 'On this PC', 'ElevenLabs'], ['browser', 'local', 'elevenlabs']], speak: [['Browser', 'On this PC', 'Pocket TTS', 'ElevenLabs'], ['browser', 'local', 'pocket', 'elevenlabs']] };
    // where the sound or the text goes for the engine in use: said in sight, short, under its row
    const GOES = {
      listen: { browser: ['Your voice goes to Microsoft or Google', 'slow', 'eye'], local: ['Nothing leaves this PC', 'live', 'lock'], elevenlabs: ['Your key; the sound goes to ElevenLabs', 'slow', 'eye'] },
      speak: { local: ['Nothing leaves this PC', 'live', 'lock'], pocket: ['Nothing leaves this PC', 'live', 'lock'], elevenlabs: ['Your key; the text goes to ElevenLabs', 'slow', 'eye'] },
    };
    const paintAll = () => {
      const s = status || { prefs: {}, whisper: {}, piper: {}, hosted: [], engines: { listen: [], speak: [] } }; const p = s.prefs;
      const voices = (window.speechSynthesis?.getVoices() || []);
      const hasEleven = !!(s.hosted || []).find(x => x.id === 'elevenlabs')?.hasKey;
      const folder = h('input', { type: 'text', value: p.folder || '', 'aria-label': 'Folder', placeholder: s.exampleFolder ? 'For example ' + s.exampleFolder : 'The full path of the folder', onchange: (e) => save({ folder: e.target.value }) });
      const wsel = h('select', { 'aria-label': 'whisper.cpp model', onchange: (e) => save({ whisperModel: e.target.value }), disabled: !s.whisper.models?.length }, (s.whisper.models || []).map(m => h('option', { value: m, selected: m === s.whisper.model }, m)));
      const psel = h('select', { 'aria-label': 'Piper voice', onchange: (e) => save({ piperVoice: e.target.value }), disabled: !s.piper.voices?.length }, (s.piper.voices || []).map(m => h('option', { value: m, selected: m === s.piper.voice }, m.replace(/\.onnx$/, ''))));
      const vsel = h('select', { 'aria-label': 'Browser voice', onchange: (e) => save({ voiceName: e.target.value }) }, h('option', { value: '' }, voices.length ? 'Browser default' : 'No browser voices found'), voices.map(v => h('option', { value: v.name, selected: v.name === p.voiceName }, `${v.name} (${v.lang})`)));
      const lang = h('select', { 'aria-label': 'Dictation language', onchange: (e) => save({ language: e.target.value }) }, LANGS.map(([v, l]) => h('option', { value: v, selected: v === (p.language || 'auto') }, l)));
      const testOut = h('span', { class: 'ss-status', role: 'status' });
      // An engine that is not added yet is greyed and named with its next step, in calm words: on a fresh desk nothing is
      // broken. Pressing it saves nothing, so the choice shown is the choice the desk uses. Red is kept for a choice the
      // owner made that cannot work now (its folder or key went away).
      const why = {
        listen: { local: s.whisper.found && s.whisper.model ? '' : (s.whisper.found ? 'whisper.cpp is there; add a ggml model file to its folder under On this PC below.' : 'Put whisper.cpp and a model file in one folder and name it under On this PC below.'), elevenlabs: hasEleven ? '' : 'Add an ElevenLabs key on the Models page.' },
        speak: { local: s.piper.found && s.piper.voice ? '' : (s.piper.found ? 'Piper is there; add a voice (.onnx and .onnx.json) to its folder under On this PC below.' : 'Put Piper and a voice (.onnx and .onnx.json) in one folder and name it under On this PC below.'), elevenlabs: hasEleven ? '' : 'Add an ElevenLabs key on the Models page.',
          pocket: (s.engines?.speak || []).includes('Pocket TTS on this PC') ? '' : 'Get its program and a reading model under Pocket TTS.' },
      };
      const WHAT = { listen: { local: 'On this PC (whisper.cpp)' }, speak: { local: 'On this PC (Piper)' } };
      const goPocket = () => btn([ui.icon('arrow-down'), 'Go to Pocket TTS'], { kind: 'ghost sm', 'data-apd': 'voice-go-pocket', onClick: () => document.querySelector('[data-apd=voice-pocket]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) });
      const engineLine = (kind, title, more, prefKey) => {
        const [ENG, ENG_ID] = CHOICES[kind];
        const nameOf = (id) => WHAT[kind][id] || ENG[ENG_ID.indexOf(id)];
        const cur = p[prefKey] || 'browser'; const note = h('div', { class: 'ss-note', role: 'status' });
        // what is not added yet: one short line naming the engines, each next step behind its "i"
        const missing = ENG_ID.filter(id => why[kind][id]);
        const paintNote = () => note.replaceChildren(...[
          why[kind][cur] ? h('span', { class: 'saved err' }, `${nameOf(cur)} is chosen but cannot be used now. ${why[kind][cur]}`) : null,
          missing.length ? h('span', { 'data-not-added': missing.join(' ') }, `Not added yet: ${missing.map(nameOf).join(', ')}`) : null,
          missing.length ? ui.hint(missing.map(id => `${nameOf(id)}: ${why[kind][id]}`).join(' '), { title: 'Not added yet' }) : null,
          why[kind].pocket ? goPocket() : null].filter(Boolean));
        const el = seg(ENG, ENG_ID.indexOf(cur), (_, i) => {
          if (why[kind][ENG_ID[i]]) { el.set(ENG_ID.indexOf(p[prefKey] || 'browser')); note.scrollIntoView({ block: 'nearest' }); return; }
          save({ [prefKey]: ENG_ID[i] });
        });
        ENG_ID.forEach((id, i) => { if (why[kind][id]) { el.children[i].dataset.unavailable = '1'; el.children[i].title = `Not added yet. ${why[kind][id]}`; } });
        paintNote();
        const goes = GOES[kind][cur];
        return h('div', null, row(title, more, field(el, mk(prefKey))), goes ? ui.keep(ui.safety(...goes)) : null, note.childNodes.length ? note : null);
      };
      const file = h('input', { type: 'text', 'aria-label': 'A file in the workspace', placeholder: 'inbox/meeting.wav' });
      body.replaceChildren(
        card({ class: 'ss ss-voice' }, ui.formHead('mic', 'In the browser', { more: 'The mic and speaker buttons sit at the bottom right of every screen while Voice is on. Edge and Chrome need no install.' }),
          engineLine('listen', 'Dictation', 'Browser: Edge or Chrome send the sound to Microsoft or Google. On this PC: whisper.cpp, nothing leaves the PC. ElevenLabs: your key, sent to ElevenLabs.', 'dictation'),
          engineLine('speak', 'Read aloud', 'Browser voices, Piper on this PC, Pocket TTS on this PC, or ElevenLabs voices with your key.', 'readAloud'),
          row('Browser voice', 'Used when reading aloud in the browser.', field(vsel, mk('voiceName'))),
          row('Dictation language', null, field(lang, mk('language'))),
          h('div', { class: 'ss-foot' }, testOut, h('span', { class: 'grow' }), btn([ui.icon('speaker'), 'Read a test'], { kind: 'ghost sm', title: 'Read a test sentence', onClick: () => speak('Hello. This is your desk reading aloud.') }), btn([ui.icon('stop'), 'Stop'], { kind: 'ghost sm', onClick: stop }))),
        card({ class: 'ss ss-voice' }, ui.formHead('check', 'Engines ready', { tone: 'live' }),
          row('Speech to text', null, h('span', { class: 'val' }, (s.engines?.listen || []).join(' · ') || 'Browser')),
          row('Read aloud', null, h('span', { class: 'val' }, (s.engines?.speak || []).join(' · ') || 'Browser voices')),
          ...(s.hosted || []).filter(x => x.built).map(x => row(x.name, x.hasKey ? 'Key added on the Models page.' : 'Add a key on the Models page to use it.', field(chip(x.hasKey, 'Ready', 'No key'),
            // the owner's word that his plan is free: its calls then pass while Paid model calls is off
            x.id === 'elevenlabs' && x.hasKey ? h('label', { class: 'row', title: 'Calls on a free plan cost nothing' }, h('input', { type: 'checkbox', checked: s.elevenPlan === 'free', 'data-apd': 'eleven-plan', onchange: (e) => save({ elevenPlan: e.target.checked ? 'free' : 'paid' }) }), h('span', null, 'Free plan')) : null,
            x.id === 'elevenlabs' ? mk('elevenPlan') : null)))),
        card({ class: 'ss ss-voice' }, ui.formHead('drive', 'On this PC', { tone: 'info', more: `Optional. Put ${s.names?.whisper || 'whisper-cli'} with a ggml model file, and ${s.names?.piper || 'piper'} with a voice (.onnx and .onnx.json), in one folder. The desk looks there.` }),
          row('Folder', null, field(chip(s.folderExists, 'Found', p.folder ? 'Does not exist' : 'Not chosen'), folder, mk('folder'), ui.iconBtn('refresh', 'Look again', { kind: 'sm', onClick: async () => { status = await call('/status?fresh=1'); paintAll(); } }))),
          row('whisper.cpp', s.whisper.found ? `Speech to text. ${s.whisper.file} · ${s.whisper.models.length} model file${s.whisper.models.length === 1 ? '' : 's'}` : 'Speech to text. Not found in the folder.', field(chip(s.whisper.found && s.whisper.model, 'Ready', 'Not found'), wsel, mk('whisperModel'))),
          row('Piper', s.piper.found ? `Text to speech. ${s.piper.file} · ${s.piper.voices.length} voice${s.piper.voices.length === 1 ? '' : 's'}` : 'Text to speech. Not found in the folder.', field(chip(s.piper.found && s.piper.voice, 'Ready', 'Not found'), psel, mk('piperVoice'))),
          h('div', { class: 'line wrap' }, h('div', { class: 'lk' }, h('b', null, 'Try a file')), field(file, btn([ui.icon('file'), 'Transcribe'], { kind: 'ghost sm', disabled: !s.whisper.found && !elevenKey(), onClick: async () => { testOut.textContent = 'Listening to the file…'; try { const r = await call('/transcribe', { method: 'POST', body: { path: file.value } }); testOut.textContent = `${r.engine} · ${r.model}: ${r.text}`; } catch (e) { testOut.textContent = ui.plainError(e); } } }),
            btn([ui.icon('speaker'), 'Speak on the desk'], { kind: 'ghost sm', disabled: speakOnDeskOff(s), onClick: async () => { try { const r = await call('/speak', { method: 'POST', body: { text: 'This sentence was spoken by the desk.' } }); testOut.textContent = `Saved ${r.path}${r.seconds ? ', ' + r.seconds.toFixed(1) + ' seconds' : ''} · ${r.engine}`; live.audio = new Audio(r.url); live.audio.play().catch(() => {}); } catch (e) { testOut.textContent = ui.plainError(e); } } })))),
        pocketCard(s.pocket)
      );
    };
    // ---------- Pocket TTS: the program and the voice model, each fetched only when the owner asks (a card asks again)
    let clip = null; let rec = null;
    const pocketCard = (pk) => {
      if (!pk) return h('div');
      const said = h('span', { class: 'ss-status', role: 'status' });
      const tell = (t) => { said.textContent = t; };
      const ask = async (p, body, doing) => {
        tell(doing);
        try { const r = await call(p, { method: 'POST', body }); tell(r.started ? 'Asked. Answer the approval card; the download then runs under Downloads.' : 'Done.'); status = await call('/status'); paintAll(); }
        catch (e) { tell(ui.plainError(e)); }
      };
      const prog = pk.program; const read = (iso) => ui.fmt.date(iso + 'T12:00:00Z');
      // each download: its size and where it comes from in sight; the release, licence and what AP Desk tried behind the "i"
      const progLine = prog.forThisPc
        ? h('div', null, row('Program', `${prog.forThisPc.label}. Release ${prog.release}, licence ${prog.licence}.${prog.triedHere ? ' Tried on Linux, 8 Dec 2026.' : ''}${prog.forThisPc.avx2Unknown && !prog.here ? ' The program needs a processor with AVX2. The desk cannot check that before the download; it tries the program once afterwards and tells you.' : ''}`,
            field(h('span', { class: 'val' }, `${prog.forThisPc.sizeText} from ${prog.source}`), chip(prog.here && !prog.cannotRun, 'On this PC', 'Not here'), prog.here || !pk.canDownload ? null : btn([ui.icon('download'), 'Get the program'], { kind: 'ghost sm', onClick: () => ask('/pocket/program', {}, 'Asking you first…') }))),
          prog.cannotRun ? ui.keep(ui.safety(prog.cannotRun, 'slow', 'warning')) : null)
        : row('Program', prog.why, chip(false, '', 'Not for this PC'));
      const models = pk.models.map(m => row(m.name, `Licence ${pk.weights.licence}.${m.id === 'english-2m-2026-10' ? ' Tried on Linux, 8 Dec 2026.' : ''}`,
        field(h('span', { class: 'val' }, m.sizeText), m.here || !(prog.forThisPc && pk.canDownload) ? chip(m.here, 'On this PC', 'Not here') : null, // a Get button already says it is not here
          m.here ? (pk.model === m.id ? ui.chip('In use', { kind: 'brand' }) : btn([ui.icon('check'), 'Use this one'], { kind: 'ghost sm', onClick: () => ask('/pocket/choose', { model: m.id }, 'Saving…') }))
            : (prog.forThisPc && pk.canDownload ? btn([ui.icon('download'), 'Get'], { kind: 'ghost sm', onClick: () => ask('/pocket/model', { model: m.id }, 'Asking you first…') }) : null))));
      const dls = pk.downloads.map(d => ui.formItem({ icon: 'download', name: d.title, fact: `${d.doneText} of ${d.totalText}`, status: ui.chip(d.state === 'waiting' ? 'Waiting for your approval' : d.state === 'paused' ? (d.reason || 'Paused') : 'Downloading', { kind: d.state === 'waiting' ? 'slow' : d.state === 'paused' ? 'idle' : 'info' }) }));
      const cur = pk.models.find(m => m.id === pk.model);
      // a cloned voice: Kyutai's sentence with its source and date, and one tick; without the tick nothing is made
      const tick = h('input', { type: 'checkbox', id: 'apd-pocket-consent', onchange: () => paintMake() });
      const name = h('input', { type: 'text', placeholder: 'A name for this voice', 'aria-label': 'A name for this voice', maxlength: 60 });
      const pick = h('input', { type: 'file', accept: '.wav,audio/wav', hidden: true, onchange: (e) => { clip = e.target.files?.[0] || null; tell(clip ? 'Clip chosen.' : ''); paintMake(); } });
      const recBtn = btn([ui.icon('mic'), rec ? 'Stop recording' : 'Record a clip'], { kind: 'ghost sm', onClick: () => record() });
      const make = btn([ui.icon('add'), 'Make the voice'], { kind: 'sm', disabled: true, onClick: async () => {
        if (!tick.checked || !clip) return;
        tell('Making the voice on this PC…');
        try { const r = await call(`/pocket/voices?consent=1&name=${encodeURIComponent(name.value || '')}`, { method: 'POST', raw: clip }); clip = null; tell(`Added the voice ${r.name}. It stays on this PC.`); status = await call('/status'); paintAll(); }
        catch (e) { tell(ui.plainError(e)); }
      } });
      const paintMake = () => { make.disabled = !(tick.checked && clip); };
      const record = async () => {
        if (rec) { const r = rec; rec = null; clip = await r.stop(); tell(clip ? 'Recorded. Tick the box to make the voice.' : 'Nothing was recorded.'); recBtn.lastChild.textContent = 'Record a clip'; paintMake(); return; }
        let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } }); } catch { return tell('The browser was not allowed to use the microphone.'); }
        const ac = new AudioContext({ sampleRate: 24000 }); const src = ac.createMediaStreamSource(stream); const proc = ac.createScriptProcessor(4096, 1, 1); const chunks = [];
        proc.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); src.connect(proc); proc.connect(ac.destination);
        rec = { stop: async () => { proc.disconnect(); src.disconnect(); stream.getTracks().forEach(t => t.stop()); const rate = ac.sampleRate; await ac.close().catch(() => {}); return chunks.length ? wav(chunks, rate) : null; } };
        recBtn.lastChild.textContent = 'Stop recording'; tell('Recording. Read a few sentences, then press Stop recording.');
      };
      const voiceSel = h('select', { 'aria-label': 'Voice for reading', onchange: (e) => ask('/pocket/choose', { voice: e.target.value }, 'Saving…') },
        h('option', { value: '' }, 'The model\'s own voice'), pk.voices.map(v => h('option', { value: v.id, selected: v.id === pk.voice }, v.name)));
      const voices = pk.voices.map(v => ui.formItem({ icon: 'speaker', name: v.name, time: ui.fmt.when(v.added), title: 'Added',
        actions: [ui.iconBtn('delete', `Remove the voice ${v.name}`, { kind: 'sm', onClick: async () => { if (!(await ui.confirm(`Remove the voice ${v.name} and its clip from this PC?`, { ok: 'Remove' }))) return; await ask(`/pocket/voices/${encodeURIComponent(v.id)}/remove`, {}, 'Removing…'); } })] }));
      const cloneHere = !!cur?.cloneHere;
      return card({ class: 'ss ss-voice', 'data-apd': 'voice-pocket' }, ui.formHead('speaker', 'Pocket TTS', { tone: 'info', more: 'Kyutai\'s Pocket TTS reads text aloud on this PC with no Python. The program comes from Kyutai\'s GitHub release, the voice model from Hugging Face.',
          end: ui.iconBtn('refresh', 'Look again', { kind: 'sm', onClick: async () => { tell('Looking…'); try { await call('/pocket'); status = await call('/status'); paintAll(); } catch (e) { tell(ui.plainError(e)); } } }) }),
        ui.keep(ui.safety('Each download asks you first', 'slow', 'download')),
        row('Languages', null, h('span', { class: 'val' }, pk.weights.languages.join(', '))),
        // where the voice models come from, said once; each model row below keeps its own download size
        row('Models from', null, h('span', { class: 'val ss-mono' }, pk.weights.source)),
        progLine, ...models, ...dls, said,
        h('h4', null, 'A cloned voice', ui.hint(`A cloned voice needs Kyutai's voice-cloning weights, which are gated. First accept Kyutai's conditions on their page (${pk.clone.page.replace(/^https:\/\//, '')}) with your own Hugging Face account. Then save your Hugging Face token in Keys on the Models page.`, { title: 'A cloned voice' })),
        ui.keep(ui.safety('The desk never accepts conditions for you', 'live', 'shield')),
        row('Hugging Face token', null, chip(pk.clone.tokenSaved, 'Saved in Keys', 'Not saved yet')),
        cur ? row(`Cloning weights, ${cur.name}`, `Licence ${pk.clone.licence}, with your own account.`, field(h('span', { class: 'val' }, `From huggingface.co/${pk.clone.repo}`), chip(cloneHere, 'On this PC', 'Not here'),
          cloneHere || !pk.canDownload ? null : btn([ui.icon('download'), 'Get'], { kind: 'ghost sm', onClick: () => ask('/pocket/clone', { model: cur.id }, 'Asking Hugging Face with your token…') }))) : null,
        cloneHere ? h('div', { class: 'stack' },
          h('p', { class: 'ss-sub' }, `Kyutai says: "${pk.clone.sentence}." Source: ${pk.clone.sentenceSource}, read ${read(pk.clone.sentenceRead)}.`),
          h('div', { class: 'row' }, name, pick, btn([ui.icon('upload'), 'Choose a clip'], { kind: 'ghost sm', onClick: () => pick.click() }), recBtn),
          h('label', { class: 'ss-consent' }, tick, pk.clone.consent),
          h('div', { class: 'row' }, make)) : null,
        row('Voice for reading', 'Used when Read aloud is set to Pocket TTS.', field(voiceSel)),
        voices.length ? ui.keep(ui.safety('Clips and voices stay on this PC', 'live', 'lock')) : null,
        ...voices);
    };
    await loadStatus(); paintAll();
    if (window.speechSynthesis) { speechSynthesis.onvoiceschanged = () => paintAll(); ui.onLeave?.(() => { speechSynthesis.onvoiceschanged = null; }); }
  } },
};
