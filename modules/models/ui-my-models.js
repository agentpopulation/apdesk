// "My own models" on the Models page (Local models): the folder for the owner's own .gguf files, what is in it, and
// "Use this model". The rows come from GET /api/m/models/my-models (local-engine.js myModels); nothing here reads a file.
const API = 'm/models/my-models';
/** The labels of a file the page draws (the desk's own facts about it); any other label the route sends is left out. */
const SHOWN_LABELS = new Set(['Added by you from a file']);

/** The section. data: the route's answer; onChange: draw the engine card and this section again after an action. */
export function myModelsCard(ui, data, { onChange = () => {} } = {}) {
  const h = ui.h;
  const act = (p, body, after) => async () => {
    try { const r = await ui.api(`${API}/${p}`, { body: body || {} }); ui.toast(r.line || after || 'Done.', 'ok'); await onChange(); }
    catch (e) { ui.toast(e.message, 'err'); }
  };
  const copy = ui.btn([ui.icon('copy'), 'Copy'], { kind: 'ghost sm', 'data-apd': 'mine-copy', title: 'Copy the folder', onClick: async () => {
    try { await navigator.clipboard.writeText(data.folder); ui.toast('Folder copied.', 'ok'); } catch { ui.toast('Could not copy. Select the folder and copy it yourself.', 'err'); }
  } });
  const folder = h('div', { class: 'mdl-folder', 'data-apd': 'mine-folder' }, ui.icon('folder'), h('span', { class: 'mdl-nm mdl-path', title: data.folder }, ...(ui.pathText ? ui.pathText(data.folder) : [data.folder])), copy);
  // the engine program is not on this PC: the action that gets it, with its size (its download asks first); why, behind the "i"
  const engineWhy = ui.hint(`Your own model runs on the engine program (${data.engineName || 'llama.cpp'}). Its download asks you first.`, { title: 'Engine' });
  const noEngine = !data.engineHere ? h('div', { class: 'row', 'data-apd': 'mine-no-engine' },
    data.engineSizeText ? ui.btn([ui.icon('download'), `Get engine (${data.engineSizeText})`], { kind: 'ghost sm', 'data-apd': 'mine-engine', onClick: act('engine', {}, 'The engine program download asks you first.') }) : h('span', { class: 'sub mdl-wl' }, ui.icon('chip'), 'Engine program'),
    engineWhy) : null;
  // the desk's own labels of a file; a readiness word is not drawn (a Try it on the engine card is the next step)
  const labels = (r) => (r.labels || []).filter(l => SHOWN_LABELS.has(l));
  const back = data.inUse ? h('div', { class: 'row', 'data-apd': 'mine-back' },
    h('span', { class: data.inUseGone ? 'mdl-warn' : 'sub' }, data.inUseGone ? `${data.inUse} is not in your models folder any more. Put it back, or choose another model.`
      : `${data.inUse} is in use.${data.downloaded ? ` ${data.downloaded.name} stays on this PC.` : ''}`),
    ui.btn(data.downloaded ? `Use the downloaded model (${data.downloaded.name})` : 'Stop using my own model', { kind: 'ghost sm', 'data-apd': 'mine-use-downloaded', onClick: act('back') })) : null;
  const row = (r) => {
    const facts = [r.sizeText, r.parts > 1 ? `${r.parts} parts` : null, r.changedAt ? `changed ${ui.fmt.date(r.changedAt)}` : null, r.usable ? r.fitWord : null].filter(Boolean).join(' · ');
    const use = r.usable && !r.inUse ? ui.btn([ui.icon('check'), 'Use this model'], { kind: 'ghost sm', 'data-apd': 'mine-use', onClick: async () => {
      const ok = await ui.confirm(`The desk starts its own engine (llama.cpp) with ${r.name}, where it lies in your models folder. Nothing is copied or downloaded.${data.downloaded ? ` ${data.downloaded.name} stays on this PC and you can go back to it here.` : ''}`, { title: `Use ${r.name}?`, ok: 'Use this model' });
      if (ok) await act('use', { file: r.name })();
    } }) : null;
    return h('div', { class: 'line', 'data-apd': 'mine-row', 'data-usable': String(!!r.usable) },
      h('div', null,
        h('span', { class: 'mdl-nm' }, r.name),
        h('span', { class: 'd' }, facts),
        r.usable && r.fitLine ? h('span', { class: 'd' }, r.fitLine) : null,
        h('span', { class: 'd' }, [...labels(r), r.hashNote].filter(Boolean).join(' · ')),
        r.problem ? h('span', { class: 'mdl-warn' }, r.problem) : null),
      r.inUse ? ui.chip('In use', { kind: 'live', dot: true }) : use);
  };
  // the section: its title with what it is behind the "i", the folder, then one row per file (or one empty line)
  return ui.card({ class: 'mdl-eng', 'data-apd': 'my-models' },
    h('div', { class: 'mdl-ehead' }, h('span', { class: 'ti brand' }, ui.icon('folder')), h('h3', null, 'My own models'), data.line ? h('span', { 'data-apd': 'mine-line' }, ui.hint(data.line, { title: 'My own models' })) : null),
    folder,
    noEngine, back,
    ...(data.rows?.length ? data.rows.map(row) : [h('div', { class: 'mdl-empty', 'data-apd': 'mine-empty' }, ui.icon('file'), 'Put a .gguf file in this folder to use it here.')]));
}

/** Draw the section into el (Local models tab). */
export async function drawMyModels(ui, el, onChange) {
  if (!el) return;
  try { el.replaceChildren(myModelsCard(ui, await ui.api(API), { onChange })); }
  catch (e) { el.replaceChildren(ui.card({ class: 'mdl-eng' }, ui.h('h3', null, 'My own models'), ui.h('p', { class: 'mdl-warn' }, e.message))); }
}
