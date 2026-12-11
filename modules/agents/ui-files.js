// Save a skill as a SKILL.md file: the whole file as it would be saved, and the Store's scan for saved keys and the
// owner's details, before the browser saves it. Adding it back is the Store's "From a file", through the Admin.
export async function skillFile(ui, skill) {
  const { h } = ui;
  let f; try { f = await ui.api(`m/agents/skills/${encodeURIComponent(skill.id)}/file`); } catch (e) { ui.toast(e.message, 'err'); return; }
  let hits = null;
  if (ui.moduleOn?.('store')) { try { hits = (await ui.api('m/store/export-scan', { body: { text: f.text } })).hits; } catch { hits = null; } }
  const { scanView, saveBlob } = await import('/modules/store/ui-export.js').catch(() => ({}));
  let saveBtn = null;
  const scan = scanView ? scanView(ui, hits, () => { if (saveBtn) saveBtn.disabled = !scan.ready(); }) : { el: h('p', { class: 'sub' }, 'The Store is off, so the text was not scanned for your saved keys.'), ready: () => true };
  const name = f.name.replace('/', '-');
  const body = h('div', { class: 'stack mst-dlg', 'data-skill-file': '', style: { maxHeight: 'min(58vh, 600px)', overflowY: 'auto', paddingRight: '4px' } },
    h('p', { class: 'sub' }, `${name}. Anyone you give it to can read the whole text.`),
    h('pre', { style: { whiteSpace: 'pre-wrap', margin: 0, padding: '8px', background: 'var(--well)', borderRadius: '8px', fontSize: '12.5px' } }, f.text),
    scan.el);
  const dlg = ui.modal({ title: `Save ${skill.title} as a file`, wide: true, body, actions: [{ label: 'Cancel', kind: 'quiet' }, { label: 'Save the file', kind: '', onClick: () => {
    if (!scan.ready()) return false;
    const blob = new Blob([f.text], { type: 'text/markdown' });
    if (saveBlob) saveBlob(ui, blob, name); else { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); }
    ui.toast(`Saved ${name}`, 'ok');
  } }] });
  saveBtn = [...dlg.box.querySelectorAll('.row button')].pop();
  if (saveBtn) saveBtn.disabled = !scan.ready();
}

// Share an agent as a file: the whole file as it would be saved (no keys, chats, memory, logins or contacts; its schedules
// paused), what was left out, and the Store's scan, before the browser saves it.
export async function agentFile(ui, agent) {
  const { h } = ui;
  let f; try { f = await ui.api(`m/agents/agents/${encodeURIComponent(agent.id)}/file`); } catch (e) { ui.toast(e.message, 'err'); return; }
  let hits = null;
  if (ui.moduleOn?.('store')) { try { hits = (await ui.api('m/store/export-scan', { body: { text: f.text } })).hits; } catch { hits = null; } }
  const { scanView, saveBlob } = await import('/modules/store/ui-export.js').catch(() => ({}));
  let saveBtn = null;
  const scan = scanView ? scanView(ui, hits, () => { if (saveBtn) saveBtn.disabled = !scan.ready(); }) : { el: null, ready: () => true };
  const body = h('div', { class: 'stack mst-dlg', 'data-agent-file': '', style: { maxHeight: 'min(58vh, 600px)', overflowY: 'auto', paddingRight: '4px' } },
    h('p', { class: 'sub' }, `${f.name}. No keys, chats or memory. Schedules paused.`),
    ...(f.left || []).map(l => ui.safety(l, 'live')),
    h('pre', { style: { whiteSpace: 'pre-wrap', margin: 0, padding: '8px', background: 'var(--well)', borderRadius: '8px', fontSize: '12.5px' } }, f.text),
    scan.el);
  const dlg = ui.modal({ title: 'Share as a file', wide: true, body, actions: [{ label: 'Cancel', kind: 'quiet' }, { label: 'Save the file', kind: '', onClick: () => {
    if (!scan.ready()) return false;
    const blob = new Blob([f.text], { type: 'application/json' });
    if (saveBlob) saveBlob(ui, blob, f.name); else { const a = h('a', { href: URL.createObjectURL(blob), download: f.name }); document.body.append(a); a.click(); a.remove(); }
    ui.toast(`Saved ${f.name}`, 'ok');
  } }] });
  saveBtn = [...dlg.box.querySelectorAll('.row button')].pop();
  if (saveBtn) saveBtn.disabled = !scan.ready();
}

/** Add an agent from a file: pick it, then the desk asks on a card that shows the whole file. A name already on the team:
 *  the owner picks "Add beside it" or "Replace it" (a second card asks before anything is replaced). */
export function importAgentFile(ui, done) {
  const { h } = ui;
  const input = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
  document.body.append(input);
  input.addEventListener('change', async () => {
    const file = input.files?.[0]; input.remove(); if (!file) return;
    const text = await file.text().catch(() => '');
    let name = ''; try { name = String(JSON.parse(text)?.name || ''); } catch {}
    // what the file's words ask the agent to do, before any card: the owner reads it and decides (it never blocks)
    let chk = null; try { chk = await ui.api('m/agents/agents/file-check', { body: { text } }); } catch (e) { ui.toast(e.message, 'err'); return; }
    if (chk?.findings?.length && !(await ui.confirm(h('div', { class: 'stack', 'data-agent-findings': '' }, ...chk.findings.map(f => h('p', { class: 'sub', style: { color: 'var(--warn)' } }, f))),
      { title: `${chk.findings.length} finding${chk.findings.length === 1 ? '' : 's'} in ${chk.name}`, ok: 'Ask on the card', cancel: 'Cancel' }))) return;
    const same = name && (ui.state.agents || []).some(a => String(a.name).toLowerCase() === name.toLowerCase());
    let replace = false;
    if (same) replace = await ui.confirm(`${name} is on your team. Replace it, or add the file's agent beside it?`, { ok: 'Replace it', cancel: 'Add beside it' });
    ui.toast('Waiting for your yes on the card', '');
    try {
      const r = await ui.api('m/agents/agents/import', { body: { text, replace } });
      if (!r.ok) { ui.toast(r.reason || 'Nothing was added.', ''); return; }
      ui.toast(`${r.line} added, switched off`, 'ok');
      for (const n of r.notes || []) ui.toast(n, '');
      done?.(r.agent);
    } catch (e) { ui.toast(e.message, 'err'); }
  });
  input.click();
}
