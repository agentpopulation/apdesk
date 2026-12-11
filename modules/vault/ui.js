// Settings › Keys and logins: model providers, search, voice and audio, module credentials, logins.
const CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];
export const settings = {
  keys: { title: 'Keys and logins', async render(el, ui) {
    const { h, api, card, btn, sw, toast, empty, confirm, fmt, needs } = ui;
    ui.linkCss(...CSS);
    const row = ui.formRow; const field = (...k) => h('span', { class: 'field' }, ...k.filter(Boolean));
    const prov = h('div', { class: 'ss-list' }), search = h('div'), audio = h('div'), creds = h('div', { class: 'ss-list' }), logins = h('div', { class: 'ss-list' }), lockBox = h('div');
    const pw = (ph, attrs = {}) => h('input', { type: 'password', placeholder: ph, 'aria-label': ph, autocomplete: 'new-password', ...attrs });
    const text = (ph, attrs = {}) => h('input', { type: 'text', placeholder: ph, 'aria-label': ph, autocomplete: 'off', ...attrs });
    // an empty field is answered beside it and nothing is sent
    const first = (...pairs) => { for (const [f, words] of pairs) if (!String(f.value || '').trim()) return needs(f, words); return true; };
    const act = async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok, 'ok'); await paint(); return r; } catch (e) { toast(e.message, 'err'); } };
    const remove = (label, ask, fn) => ui.iconBtn('delete', label, { kind: 'sm danger', onClick: async () => { if (await confirm(ask, { ok: 'Remove', kind: 'stop' })) fn(); } });

    const searchHead = (end) => ui.formHead('search', 'Search', { tone: 'info', more: 'Optional keys for search services. Search works without them.', end });
    const audioHead = (end) => ui.formHead('mic', 'Voice and audio', { tone: 'info', end });
    const searchCard = card({ class: 'ss ss-keys' }, searchHead(), search), audioCard = card({ class: 'ss ss-keys' }, audioHead(), audio);
    const paintServices = async () => {
      let s; try { s = (await api('keys/services')).services; } catch (e) { search.replaceChildren(empty(ui.plainError(e), 'warning')); audio.replaceChildren(); return; }
      // a service no part of this version uses (services.json "built": false) gets no box unless a key is already saved
      s = s.filter(x => x.built !== false || x.hasKey);
      const line = (x) => {
        // several labelled keys per service live on the Models page; this card keeps one slot, and Remove here removes them all
        const n = (x.keys || []).length;
        const input = pw(x.hasKey ? 'New key' : 'Key', { 'aria-label': x.hasKey ? `Replace the ${x.name} key` : `${x.name} key` });
        // a row with no key says nothing of it (the card head says it once); a saved key shows masked, in mono
        const state = !x.hasKey ? null : n > 1 ? h('span', { class: 'ss-state' }, `${n} keys on the Models page`) : x.fromEnvironment ? ui.chip('This run only', { kind: 'idle' }) : h('span', { class: 'fi-f ss-mono' }, x.key);
        if (x.fromEnvironment && n <= 1 && state) state.title = 'From the environment, for this run only';
        return h('div', { class: 'line wrap' }, h('div', { class: 'lk' }, h('b', null, x.name), [n > 1 ? `${n} keys, tested and labelled on the Models page.` : null, x.free].filter(Boolean).length ? ui.hint([n > 1 ? `${n} keys, tested and labelled on the Models page.` : null, x.free].filter(Boolean).join(' '), { title: x.name }) : null,
          state),
          field(x.hasKey && !x.fromEnvironment ? sw(x.enabled, `Use ${x.name}`, (on) => act(() => api('keys/services/' + x.id, { body: { enabled: on } }))) : null,
            input, btn([ui.icon('save'), 'Save'], { kind: 'ghost sm', onClick: () => first([input, 'Paste the key first.']) && act(() => api('keys/services/' + x.id, { body: { value: input.value } }), `${x.name} key saved`) }),
            x.hasKey && !x.fromEnvironment ? remove(n > 1 ? `Remove all ${x.name} keys` : `Remove the ${x.name} key`, n > 1 ? `Remove all ${n} ${x.name} keys?` : `Remove the ${x.name} key?`, () => act(() => api('keys/services/' + x.id, { method: 'DELETE' }), 'Key removed')) : null,
            x.signup ? h('a', { href: x.signup, target: '_blank', rel: 'noopener noreferrer', class: 'ib sm', 'aria-label': `Get a ${x.name} key`, title: `Get a ${x.name} key` }, ui.icon('link')) : null));
      };
      // "No key yet" is said once, in the card head, when no service of the card has one
      const fill = (cardEl, box, head, list) => { cardEl.firstChild.replaceWith(head(list.length && !list.some(x => x.hasKey) ? ui.chip('No key yet', { kind: 'idle' }) : null)); box.replaceChildren(...list.map(line)); };
      fill(searchCard, search, searchHead, s.filter(x => x.kind === 'search'));
      fill(audioCard, audio, audioHead, s.filter(x => x.kind !== 'search'));
    };

    const paint = async () => {
      let o; try { o = await api('m/vault/overview'); } catch (e) { prov.replaceChildren(empty(ui.plainError(e), 'warning')); return; }
      // model providers: one slim row per key (masked value, when added), its switch and Remove
      const withKeys = o.providers.filter(p => p.keys.length);
      const pick = h('select', { 'aria-label': 'Provider' }, o.providers.map(p => h('option', { value: p.id }, p.name)));
      const label = text('Label (optional)'); const value = pw('Paste the key');
      prov.replaceChildren(...(withKeys.length ? withKeys.flatMap(p => p.keys.map(k => ui.formItem({ icon: 'key', name: `${p.name} · ${k.label || 'Key'}`, fact: k.via === 'signin' ? ui.chip('Signed in', { kind: 'live', icon: 'user' }) : h('span', { class: 'fi-f ss-mono' }, k.value),
          status: k.fromEnvironment ? ui.chip('This run only', { kind: 'idle' }) : sw(k.enabled, `Use ${p.name} ${k.label}`, (on) => act(() => api('m/vault/keys/' + k.id, { body: { enabled: on } }))),
          time: k.fromEnvironment ? null : k.created ? fmt.date(k.created) : null, title: k.fromEnvironment ? 'From the environment, for this run only' : null,
          actions: [k.fromEnvironment ? null : remove(`Remove the ${p.name} key ${k.label || ''}`.trim(), `Remove the ${p.name} key "${k.label}"?`, () => act(() => api('m/vault/keys/' + k.id, { method: 'DELETE' }), 'Key removed'))] }))) : [empty('No model keys yet', 'key')]),
        h('div', { class: 'line wrap' }, h('div', { class: 'lk' }, h('b', null, 'Add a key'), ui.hint('The free Free API and Ollama need none.', { title: 'Add a key' })),
          field(pick, label, value, btn([ui.icon('add'), 'Add'], { kind: 'sm', onClick: () => first([value, 'Paste the key first.']) && act(() => api('m/vault/keys', { body: { provider: pick.value, label: label.value, value: value.value } }), 'Key added') }))));
      // module credentials: only their names are shown (said once, under the head)
      creds.replaceChildren(...(o.credentials.length ? o.credentials.map(c => ui.formItem({ icon: 'lock', name: c.name, fact: c.moduleName, time: fmt.date(c.created) })) : [empty('No module has saved a credential yet', 'lock')]));
      // the passphrase that seals logins
      const pass = pw('Passphrase', { id: 'vault-pass' }); const cur = pw('Current passphrase'), nw = pw('New passphrase');
      lockBox.replaceChildren(...[
        o.hasMaster
          ? row('Passphrase', o.locked ? 'No module can read a saved password until you unlock.' : 'Passwords are sealed on disk with your passphrase. Lock again when you step away.',
            field(o.locked ? pass : null, o.locked ? btn([ui.icon('lock'), 'Unlock'], { kind: 'ghost sm', id: 'vault-unlock', onClick: () => first([pass, 'Type your passphrase first.']) && act(() => api('m/vault/unlock', { body: { passphrase: pass.value } }), 'Unlocked') }) : btn([ui.icon('lock'), 'Lock now'], { kind: 'ghost sm', onClick: () => act(() => api('m/vault/lock', { method: 'POST' }), 'Locked') }),
              o.locked ? null : btn([ui.icon('close'), 'Remove the passphrase'], { kind: 'ghost sm', onClick: async () => { const p = await ui.ask('Type your passphrase to remove it', { ok: 'Remove' }); if (p == null) return; if (!p.trim()) return toast('Type your passphrase first.', 'err'); act(() => api('m/vault/master/remove', { body: { passphrase: p } }), 'Passphrase removed'); } })))
          : row('Passphrase', 'Optional. Seals saved passwords on disk; while locked, nothing on the desk can read them.', field(pass, btn([ui.icon('lock'), 'Set passphrase'], { kind: 'ghost sm', onClick: () => first([pass, 'Type a passphrase first.']) && act(() => api('m/vault/master', { body: { passphrase: pass.value } }), 'Logins are sealed') }))),
        // the passphrase's state is one sign: locked, or sealed while unlocked
        o.hasMaster ? ui.keep(o.locked ? ui.mark('here', 'Locked: nothing can read them') : ui.mark('safe', 'Sealed with your passphrase')) : ui.keep(ui.safety('Forget it and saved passwords are lost', 'stop')),
        o.hasMaster && !o.locked ? row('Change the passphrase', null, field(cur, nw, btn([ui.icon('edit'), 'Change'], { kind: 'ghost sm', onClick: () => first([cur, 'Type your current passphrase first.'], [nw, 'Type the new passphrase first.']) && act(() => api('m/vault/master', { body: { current: cur.value, passphrase: nw.value } }), 'Passphrase changed') }))) : null].filter(Boolean));
      // logins: one slim row each; Show reveals the password for 20 seconds beside it
      const site = text('Site, e.g. example.com', { id: 'lg-site' }), user = text('Username', { id: 'lg-user' }), pwd = pw('Password', { id: 'lg-pass' });
      logins.replaceChildren(...(o.logins.length ? o.logins.map(l => {
        const shown = h('span', { class: 'fi-f ss-mono ss-reveal' });
        return ui.formItem({ icon: 'globe', name: l.site, fact: h('span', { class: 'fi-f' }, l.user, ' ', shown), status: !l.hasValue ? ui.chip('Password missing', { kind: 'slow' }) : l.fills ? ui.chip('Fills on this site', { kind: 'live' }) : null, time: fmt.date(l.updated || l.created),
          title: l.hasValue ? null : 'Password missing: restored from a backup without keys',
          actions: [l.remembered ? btn('Ask first', { kind: 'ghost sm', 'data-fill-off': l.id, title: `Ask again before filling on ${l.site}`, onClick: () => act(() => api(`m/vault/logins/${l.id}/fill-off`, { method: 'POST' }), 'The desk asks first again') }) : null,
l.hasValue ? ui.iconBtn('eye', `Show the login for ${l.site}`, { kind: 'sm', 'data-reveal': l.id, onClick: async () => { try { const r = await api(`m/vault/logins/${l.id}/reveal`, { method: 'POST' }); shown.textContent = `${r.username} · ${r.password}`; setTimeout(() => { shown.textContent = ''; }, 20000); } catch (e) { toast(e.message, 'err'); } } }) : null,
            remove(`Remove the login for ${l.site}`, `Remove the login for ${l.site}?`, () => act(() => api('m/vault/logins/' + l.id, { method: 'DELETE' }), 'Login removed'))] });
      }) : [empty('No logins saved', 'user')]),
        h('div', { class: 'line wrap' }, h('div', { class: 'lk' }, h('b', null, 'Save a login'), ui.hint('For agents\' own browsers only. An agent may use it only after you approve the sign-in.', { title: 'Save a login' })),
          field(site, user, pwd, btn([ui.icon('save'), 'Save'], { id: 'lg-save', kind: 'ghost sm', disabled: o.locked, onClick: () => first([site, 'Type the site first.'], [user, 'Type the username first.'], [pwd, 'Type the password first.']) && act(() => api('m/vault/logins', { body: { site: site.value, username: user.value, password: pwd.value } }), 'Login saved') }))));
      await paintServices();
    };
    el.append(
      card({ class: 'ss ss-keys' }, ui.formHead('key', 'Model keys', { more: 'The same keys as on the Models page.' }), ui.keep(ui.safety('Stored on this PC, shown only masked', 'live', 'shield')), prov),
      searchCard, audioCard,
      card({ class: 'ss ss-keys' }, ui.formHead('lock', 'Module credentials', { tone: '', more: 'Passwords and tokens modules keep, such as a mail password or a bot token.' }), ui.keep(ui.safety('Only their names are shown', 'live', 'eye')), creds),
      card({ class: 'ss ss-keys' }, ui.formHead('user', 'Agent logins', { tone: '', more: 'Logins for agents\' computers: their own browsers.' }), ui.keep(ui.safety('Never sent to a model', 'live', 'shield')), lockBox, logins));
    await paint();
    ui.on('models', paintServices);
  } },
};
