// Studio › Picture, Video, Speech, Music: one make surface whose controls follow the kind (the preset data says which
// chips belong to which kind; the media door's list says which paths there are), and the job list beside it.
// Studio › Gallery: the person's own folder, workspace/make/, by month. Nothing is posted or sent from either screen.
const put = (el, ...xs) => el.replaceChildren(...xs.flat().filter((x) => x != null && x !== false));
export const KIND_SIGN = { picture: 'brush', edit: 'crop', video: 'video', speech: 'speaker', music: 'note' };
const GROUPS = [['style', 'spark'], ['shot', 'eye'], ['light', 'sun'], ['size', 'grid']];
const WORDS = { picture: 'What to draw, for example "A spice market in Zanzibar at dusk"', edit: 'What to change, for example "Make the sky a deep evening blue"', video: 'What happens, for example "Rain on a tram window in Lisbon"', speech: 'The words to speak, for example "Welcome to the Sunday market in Oaxaca."', music: 'The tune, for example "A calm morning piece for a tea house in Kyoto"' };
const MAX_PICTURE = 15 * 1024 * 1024;
const STATE_CHIP = { done: ['Done', 'live', 'check'], held: ['Held', 'slow', 'wait'], stopped: ['Stopped', 'idle', 'minus'] };

async function blobUrl(ui, path) {
  try { const r = await ui.api('m/studio/make/file?path=' + encodeURIComponent(path), { raw: true }); if (!r.ok) return null; const u = URL.createObjectURL(await r.blob()); ui.onLeave(() => URL.revokeObjectURL(u)); return u; } catch { return null; }
}
/** A made file as the screen shows it: a picture, a player for sound, a player for a clip. */
function shown(ui, file, { small = false } = {}) {
  const { h } = ui;
  const ext = String(file).split('.').pop().toLowerCase();
  const pic = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext); const film = ['mp4', 'webm'].includes(ext);
  const el = pic ? h('img', { class: 'mk-thumb' + (small ? ' sm' : ''), alt: '' }) : film ? h('video', { class: 'mk-thumb' + (small ? ' sm' : ''), controls: !small, muted: true, preload: 'metadata' }) : h('audio', { controls: true, preload: 'none', class: 'mk-audio' });
  if (small && !pic) return h('span', { class: 'mk-thumb sm mk-sign' }, ui.icon(film ? 'video' : 'audio'));
  blobUrl(ui, file).then((u) => { if (u) el.src = u; });
  return el;
}
function stateChip(ui, state, line) {
  if (state === 'waiting') return ui.stateSign('Waiting', { title: line || 'Waiting for your yes' });
  if (state === 'running') return ui.stateSign('Running');
  if (state === 'failed') return ui.stateSign('Failed', { title: line });
  const [word, kind, sign] = STATE_CHIP[state] || [state, 'idle', null];
  const c = ui.chip(word, { kind, icon: sign || undefined }); c.dataset.state = state; if (line) c.title = line; return c;
}

/** The job list: waiting, running, done, failed, held (with the reason) and stopped, with Stop. Read again after a reload. */
export function jobList(ui) {
  const { h, api, iconBtn, fmt, empty, toast } = ui;
  const box = h('div', { class: 'stack mk-jobs', 'data-apd': 'jobs' });
  let timer = null;
  async function paint() {
    let jobs = []; try { jobs = (await api('m/studio/make/jobs')).jobs; } catch { return; }
    put(box, jobs.length ? jobs.map((j) => h('div', { class: 'mk-job', 'data-state': j.state },
      j.state === 'done' && j.files[0] ? shown(ui, j.files[0], { small: true }) : h('span', { class: 'mk-thumb sm mk-sign' }, ui.icon(KIND_SIGN[j.kind] || 'image')),
      h('div', { class: 'mk-job-t' }, h('span', { class: 'mk-words', title: j.words }, j.words),
        h('span', { class: 'row mk-job-m' }, stateChip(ui, j.state, j.line), j.cost ? ui.chip(j.cost, { kind: /^Free/.test(j.cost) ? 'plain' : 'slow', icon: 'coins' }) : null, h('span', { class: 'sub' }, fmt.when(j.at))),
        ['held', 'failed'].includes(j.state) && j.line ? h('span', { class: 'sub mk-why' }, j.line) : null),
      ['waiting', 'running'].includes(j.state) ? iconBtn('stop', 'Stop', { kind: 'sm', onClick: async () => { try { await api('m/studio/make/jobs/' + encodeURIComponent(j.id) + '/stop', { method: 'POST' }); paint(); } catch (e) { toast(e.message, 'err'); } } }) : null))
      : [empty('Your jobs show here.', 'list')]);
    clearTimeout(timer);
    if (jobs.some((j) => ['waiting', 'running'].includes(j.state))) timer = setTimeout(paint, 1500);
  }
  ui.onLeave(() => clearTimeout(timer));
  ui.on('studio', (d) => { if (d?.make) paint(); });
  paint();
  return { el: box, paint };
}

/** The make surface for one kind. A picture dropped in on the Picture tab turns the press into an edit. */
export async function makeTab(ui, body, kind0, route) {
  const { h, api, card, btn, toast, safety, chip, icon } = ui;
  let presets = {}; let paths = { kinds: {} };
  try { [{ presets }, paths] = await Promise.all([api('m/studio/make/presets'), api('m/studio/make/paths')]); } catch (e) { body.append(card(h('p', { class: 'sub' }, e.message))); return; }
  const st = { picked: {}, input: null, rights: false, provider: null };
  const kindNow = () => (kind0 === 'picture' && st.input ? 'edit' : kind0);
  const words = h('textarea', { 'aria-label': 'Your words', placeholder: WORDS[kind0], style: { minHeight: '96px' }, 'data-apd': 'words' });
  const chipsBox = h('div', { class: 'stack mk-chips' });
  const dropBox = h('div');
  const pathBox = h('div', { class: 'row mk-path' });
  const costBox = h('span', { 'data-apd': 'cost' });
  const whereBox = h('span', { 'data-apd': 'where', class: 'mk-where' });
  const trainsBox = h('div');
  const tickBox = h('div');
  const fixBox = h('div');
  const apiBox = h('div', { 'data-apd': 'api' });
  const go = btn('Make', { 'data-apd': 'make-go', onClick: () => press() });
  const jobs = jobList(ui);

  // chips: a group shows only when the data has items for this kind
  function paintChips() {
    const k = kindNow();
    put(chipsBox, GROUPS.map(([g, sign]) => {
      const items = (presets[g] || []).filter((p) => p.kinds?.includes(k));
      if (!items.length) return null;
      return h('div', { class: 'mk-chiprow', role: 'group', 'aria-label': g }, h('span', { class: 'mk-gsign', title: g }, icon(sign)),
        items.map((p) => h('button', { type: 'button', class: 'chip plain mk-pre', 'aria-pressed': String(st.picked[g] === p.id), title: p.words || p.size || (p.seconds ? p.seconds + ' s' : ''), onclick: () => { st.picked[g] = st.picked[g] === p.id ? null : p.id; paintChips(); estimate(); } }, p.sign ? icon(p.sign) : null, p.name)));
    }));
  }
  // the drop zone (Picture only): a picture from this PC or from the gallery turns the press into an edit
  async function paintDrop() {
    if (kind0 !== 'picture') return put(dropBox);
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: () => take(file.files?.[0]) });
    const zone = h('label', { class: 'mk-drop', 'data-apd': 'drop' });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('on'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('on'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('on'); take(e.dataTransfer?.files?.[0]); });
    if (st.input) {
      const img = h('img', { class: 'mk-thumb', alt: '' });
      if (st.input.data) img.src = st.input.data; else blobUrl(ui, st.input.path).then((u) => { if (u) img.src = u; });
      put(zone, img, h('span', { class: 'row' }, icon('crop'), h('span', null, 'Edit this picture')), ui.iconBtn('close', 'Take the picture out', { kind: 'sm', onClick: (e) => { e.preventDefault(); st.input = null; st.rights = false; refresh(); } }));
    } else put(zone, icon('upload'), h('span', { class: 'sub' }, 'Drop a picture to edit it'), file);
    put(dropBox, zone);
  }
  function take(f) {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return toast('Drop a PNG, JPEG or WebP picture.', 'err');
    if (f.size > MAX_PICTURE) return toast('A picture can be up to 15 MB.', 'err');
    const r = new FileReader(); r.onload = () => { st.input = { data: String(r.result), name: f.name }; st.rights = false; refresh(); }; r.readAsDataURL(f);
  }
  // the consent tick, asked for every picture that goes in (it may hold a face)
  function paintTick() {
    if (!st.input) return put(tickBox);
    const box = h('input', { type: 'checkbox', checked: st.rights, 'data-apd': 'rights', onchange: () => { st.rights = box.checked; go.disabled = !canPress(); } });
    put(tickBox, h('label', { class: 'row mk-tick' }, box, h('span', null, 'I have the right to use the faces in this picture')));
  }
  // the paths for this kind, from the media door's list; when none is usable, the actions that make one usable
  function paintPaths() {
    const k = kindNow(); const info = paths.kinds?.[k] || { paths: [], actions: [] };
    const ready = info.paths.filter((p) => p.state === 'Ready');
    if (!ready.some((p) => p.id === st.provider)) st.provider = info.ready;
    if (ready.length) {
      const sel = h('select', { 'aria-label': 'Path', 'data-apd': 'path', onchange: () => { st.provider = sel.value; estimate(); } },
        info.paths.map((p) => h('option', { value: p.id, selected: p.id === st.provider, disabled: p.state !== 'Ready' }, p.state === 'Ready' ? p.name : `${p.name} · ${p.state}`)));
      put(pathBox, h('span', { class: 'mk-gsign', title: 'Path' }, icon(ready.find((p) => p.id === st.provider)?.where === 'online' ? 'globe' : 'desktop')), sel);
      put(fixBox);
    } else {
      put(pathBox);
      put(fixBox, h('div', { class: 'stack mk-fix', 'data-apd': 'fix' }, info.actions.map((a) => fixButton(a, k))));
    }
    apiForm(k);
    go.disabled = !canPress();
  }
  function fixButton(a, k) {
    if (a.href) return btn(a.label, { kind: 'ghost', title: a.why || undefined, onClick: () => { location.hash = a.href; } });
    if (a.do === 'plan') return btn(a.label, { kind: 'ghost', title: a.why || undefined, onClick: async () => { try { await api('m/studio/make/plan', { body: { provider: a.provider, plan: 'free' } }); await reload(); } catch (e) { toast(e.message, 'err'); } } });
    if (a.do === 'graph') {
      const f = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => { try { await api('m/studio/make/comfy/graph', { body: { kind: k, graph: await f.files[0].text() } }); await reload(); } catch (e) { toast(e.message, 'err'); } } });
      return h('label', { class: 'btn ghost', title: a.why || undefined }, a.label, f);
    }
    const addr = h('input', { type: 'text', value: 'http://127.0.0.1:8188', 'aria-label': 'Address of the picture program', class: 'mk-addr' });
    const use = btn('Use it', { kind: 'sm', onClick: async () => { try { await api('m/studio/make/comfy', { body: { on: true, baseUrl: addr.value.trim() } }); await reload(); } catch (e) { toast(e.message, 'err'); } } });
    const form = h('div', { class: 'row', hidden: true }, addr, use);
    return h('div', { class: 'stack' }, btn(a.label, { kind: 'ghost', title: a.why || undefined, onClick: () => { form.hidden = !form.hidden; } }), form);
  }
  // one more provider as data: its address, a key if it needs one, a price if the person knows it (in that provider's
  // currency). Pictures, edits and speech, in the common shape most media services speak. The key is never shown again.
  const GROW = { flex: '1 1 9rem', minWidth: '9rem' };
  function apiForm(k) {
    if (!['picture', 'edit', 'speech'].includes(k)) return put(apiBox);
    const name = h('input', { type: 'text', 'aria-label': 'Name', placeholder: 'Name', class: 'mk-addr', style: GROW });
    const addr = h('input', { type: 'url', 'aria-label': 'Address', placeholder: 'https://…/v1', class: 'mk-addr', style: GROW });
    const key = h('input', { type: 'password', 'aria-label': 'Key', placeholder: 'Key', autocomplete: 'off', class: 'mk-addr', style: GROW });
    const each = h('input', { type: 'number', min: '0', step: 'any', 'aria-label': 'Price per item', placeholder: k === 'speech' ? 'Per 1,000 characters' : 'Per picture', class: 'mk-addr', style: GROW });
    const cur = h('input', { type: 'text', maxlength: '3', 'aria-label': 'Currency of the price', placeholder: 'EUR', class: 'mk-addr', style: { flex: '0 0 5em', minWidth: '5em' } });
    const add = btn('Add', { kind: 'sm', onClick: async () => {
      const id = (name.value || 'mine').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'mine';
      const price = each.value !== '' ? { each: Number(each.value), per: k === 'speech' ? '1000 characters' : 'picture', currency: cur.value.trim().toUpperCase() } : null;
      try { await api('m/studio/make/api', { body: { entry: { id, name: name.value.trim() || id, baseUrl: addr.value.trim(), kinds: [k], keyHow: key.value ? 'bearer' : 'none', price }, key: key.value || undefined } }); key.value = ''; await reload(); } catch (e) { toast(e.message, 'err'); }
    } });
    const form = h('div', { class: 'row wrap', hidden: true, 'data-apd': 'api-form' }, name, addr, key, each, cur, add);
    put(apiBox, h('div', { class: 'stack' }, h('div', { class: 'row' }, btn([icon('add'), 'Add a provider'], { kind: 'ghost sm', onClick: () => { form.hidden = !form.hidden; } })), form));
  }
  const canPress = () => !!st.provider && (!st.input || st.rights);
  const chosen = (g) => (presets[g] || []).find((p) => p.id === st.picked[g]);
  // the cost line and where the words and files go, before the press
  let estT = null;
  function estimate() {
    clearTimeout(estT);
    if (!st.provider) { put(costBox); put(whereBox); put(trainsBox); return; }
    estT = setTimeout(async () => {
      const q = new URLSearchParams({ kind: kindNow(), provider: st.provider, prompt: words.value, pictures: st.input ? '1' : '0' });
      if (chosen('size')?.seconds) q.set('seconds', String(chosen('size').seconds));
      let e; try { e = await api('m/studio/make/estimate?' + q); } catch { return; }
      const p = (paths.kinds?.[kindNow()]?.paths || []).find((x) => x.id === st.provider);
      put(costBox, chip(e.cost, { kind: e.free ? 'plain' : 'slow', icon: 'coins' }));
      if (e.why) costBox.firstChild.title = e.why;
      const local = p?.where !== 'online';
      put(whereBox, safety(`${p?.name || ''} · ${e.upload}`, local ? 'live' : 'slow', local ? 'lock' : 'eye'));
      put(trainsBox, e.trains ? h('p', { class: 'sub mk-quiet' }, e.trains) : null);
    }, 250);
  }
  words.addEventListener('input', estimate);
  function refresh() { paintChips(); paintDrop(); paintTick(); paintPaths(); estimate(); }
  async function reload() { try { paths = await api('m/studio/make/paths'); } catch {} refresh(); }

  async function press() {
    go.disabled = true;
    try {
      const k = kindNow();
      const picks = GROUPS.map(([g]) => st.picked[g]).filter(Boolean).filter((id) => !id.startsWith('size-') && !id.startsWith('len-'));
      await api('m/studio/make', { body: { kind: k, prompt: words.value, presets: picks, provider: st.provider, size: chosen('size')?.size, seconds: chosen('size')?.seconds, inputs: st.input ? [st.input.path ? { path: st.input.path } : { data: st.input.data, name: st.input.name }] : [], rights: st.rights } });
      jobs.paint();
    } catch (e) { toast(e.message, 'err'); } finally { go.disabled = !canPress(); }
  }

  // a picture sent here from the gallery
  const from = route?.params?.from;
  if (kind0 === 'picture' && from && /^make\/\d{4}-\d{2}\/[\w.-]+\.(png|jpe?g|webp)$/i.test(from)) st.input = { path: from };
  refresh();
  body.append(h('div', { class: 'cols mk-cols' },
    card({ class: 'mk-make', 'data-apd': 'make' }, words, chipsBox, dropBox, tickBox, fixBox, apiBox, pathBox,
      h('div', { class: 'row mk-press' }, whereBox, h('span', { class: 'grow' }), costBox, go), trainsBox),
    card({ class: 'mk-side' }, h('div', { class: 'row' }, icon('list'), h('h3', { style: { margin: 0 } }, 'Jobs')), jobs.el)));
}

/** The gallery: the person's own folder, newest month first; a picture can go to the edit tab. */
export async function galleryTab(ui, body) {
  const { h, api, card, btn, empty, iconBtn, fmt } = ui;
  let items = []; try { items = (await api('m/studio/make/gallery')).items; } catch (e) { body.append(card(h('p', { class: 'sub' }, e.message))); return; }
  if (!items.length) { body.append(card({ 'data-apd': 'gallery' }, empty('What you make shows here, in your own folder.', 'image'))); return; }
  const months = [...new Set(items.map((x) => x.month))];
  const monthName = (m) => { try { return new Intl.DateTimeFormat(document.documentElement.lang || undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-15T12:00:00Z')); } catch { return m; } };
  body.append(h('div', { class: 'stack', 'data-apd': 'gallery' }, months.map((m) => card(
    h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, monthName(m)), h('span', { class: 'grow' }), btn('Open folder', { kind: 'ghost sm', onClick: () => ui.openFile('make/' + m) })),
    h('div', { class: 'mk-grid' }, items.filter((x) => x.month === m).map((x) => h('figure', { class: 'mk-item', 'data-kind': x.kind },
      shown(ui, x.file),
      h('figcaption', null, h('span', { class: 'mk-words', title: x.words }, h('span', { class: 'mk-ksign', title: x.kind }, ui.icon(KIND_SIGN[x.kind] || 'image')), x.words),
        h('span', { class: 'row mk-item-m' }, h('span', { class: 'sub', title: x.madeWith || '' }, fmt.when(x.at)), h('span', { class: 'grow' }),
          ['picture', 'edit'].includes(x.kind) && /\.(png|jpe?g|webp)$/i.test(x.file) ? iconBtn('crop', 'Edit this picture', { kind: 'sm', onClick: () => { location.hash = '#/studio/picture?from=' + encodeURIComponent(x.file); } }) : null,
          iconBtn('open', 'Show in Files', { kind: 'sm', onClick: () => ui.openFile(x.file) }))))))))));
}
