// Tasks (template t3, list + detail): running, waiting for you, done. A row is a job's title and one status; choosing a row
// opens what it did beside the list. Schedules and chains (from Flows and Schedules) sit behind the second tab.
// The look is ./ui.css, every rule under #view.tasksv.
const ACTIVE = ['running', 'waiting'];
const PILL = { running: ['Running', 'run'], waiting: ['Waiting for you', 'slow'], done: ['Done', 'live'], failed: ['Did not finish', 'fail'], stopped: ['Stopped', 'off'], interrupted: ['Interrupted', 'off'] };
// the built-in team's role avatars (as Home and Chat draw them)
const AV_ROLE = { coordinator: 'mgr', scout: 'res', closer: 'sal', operator: 'ops', coder: 'cod' };
// Mirrors CONTEXT_HEAD in server.js: what was asked is the work part, before the chat's context note.
const CONTEXT_HEAD = 'Context from the chat when this was set up;';

export const pages = {
  tasks: {
    title: 'Tasks',
    async render(el, ui, route) {
      if (!document.getElementById('tasks-look-css')) document.head.append(Object.assign(document.createElement('link'), { id: 'tasks-look-css', rel: 'stylesheet', href: '/modules/tasks/ui.css' }));
      const { h, api, btn, meter, empty, fmt, toast, md, icon } = ui;
      el.classList.add('tasksv');
      const jobs = new Map(); let todos = []; let approvals = []; let showAll = false; let house = null;
      let sel = null;            // the chosen row: { kind: 'job' | 'todo', id }
      let tab = 0;               // 0 jobs, 1 schedules and chains
      let openRegular = null;    // the Schedules card behind "Every…" (Flows' page file); none while it cannot load or Schedules is off
      const list = h('div', { class: 'tk-col tk-list' }); const det = h('div', { class: 'tk-col tk-det', 'aria-live': 'off' });
      const right = h('div', { class: 'tk-col tk-sched', hidden: true });
      const body = h('div', { class: 'tk-two' }, list, det);
      const tiles = h('div', { class: 'tilerow tk-tiles' });   // tile one over the list, tiles two and three over the detail
      const tabbar = ui.tabs([{ label: 'Jobs', icon: 'tasks' }, { label: 'Schedules', icon: 'calendar' }], 0, (_, i) => { tab = i; showTab(); });
      el.append(
        h('div', { class: 'phead tk-head' }, h('div', { class: 't' }, h('h2', { class: 'ptitle' }, ui.label('tasks', 'Tasks')), h('p', { class: 'psub' }, 'Work keeps going when the browser closes')),
          h('div', { class: 'row tk-hr' }, tabbar, btn([icon('add'), h('span', null, 'New task')], { onClick: newTask, 'aria-label': 'New task', title: 'New task', class: 'btn tk-new' }))),
        tiles, body, right);

      // the server names who did each job (its agent, else the module that started it); a live update may come without it
      const moduleOf = (j) => { const m = (ui.state.modules || []).find(x => x.id === String(j.kind || '').split('.')[0]); return m ? (m.menu?.[0]?.label || m.name) : null; };
      const who = (j) => j.by || (j.agentId && ui.agent(j.agentId) ? ui.agentLine(j.agentId) : null) || moduleOf(j) || 'The desk';
      const isRepeatable = (j) => j.kind === 'tasks.run' || String(j.kind).startsWith('flows.');
      const lead = (j, fallback, size = 'sm') => AV_ROLE[j.agentId] ? ui.agentAv(AV_ROLE[j.agentId], { size, label: who(j) }) : h('span', { class: 'ti' }, icon(fallback));
      const kindIcon = (j) => String(j.kind || '').startsWith('flows.') ? 'calendar' : String(j.kind || '').startsWith('research.') ? 'research' : 'tasks';
      /** Where a job's work went: each an action with its words and icon (the same opens as before). */
      function results(j) {
        const o = j.output && typeof j.output === 'object' ? j.output : {};
        const out = [];
        const chatId = o.chatId || j.chatId;
        if (chatId && ui.moduleOn('chat')) out.push({ label: 'Open the chat', icon: 'chat', run: () => ui.go('chat', chatId) });
        const files = [...(Array.isArray(o.files) ? o.files : []), ...(Array.isArray(o.cards) ? o.cards.filter(c => c?.kind === 'file' || c?.kind === 'report') : [])];
        for (const p of [o.path, o.reportPath, o.file?.path].filter(Boolean)) files.push({ kind: 'file', path: p, name: String(p).split(/[\\/]/).pop() });
        const seen = new Set();
        for (const f of files.slice(0, 4)) {
          const key = f.go || f.path; if (!key || seen.has(key)) continue; seen.add(key);
          if (f.kind === 'report' && f.go) out.push({ label: 'Open the report', icon: 'file', run: () => { location.hash = f.go; } });
          else out.push({ label: 'Open ' + (f.name || 'the file'), icon: 'file', run: () => (ui.openFile ? ui.openFile(f.path) : (location.hash = '#/files?path=' + encodeURIComponent(f.path))) });
        }
        if (o.go) out.push({ label: 'Open', icon: 'open', run: () => { location.hash = o.go; } });
        return out;
      }
      function answerOf(j) { const o = j.output; if (!o || typeof o !== 'object') return typeof o === 'string' ? o : ''; return o.answer || o.text || o.summary || ''; }
      const askedOf = (j) => { const p = typeof j.input?.prompt === 'string' ? j.input.prompt : ''; const i = p.indexOf(CONTEXT_HEAD); return (i < 0 ? p : p.slice(0, i)).trim(); };
      const stopJob = async (j) => { try { await api(`jobs/${j.id}/stop`, { method: 'POST' }); } catch (e) { toast(e.message, 'err'); } };
      async function again(j) { try { const n = await api(`m/tasks/jobs/${j.id}/again`, { body: {} }); jobs.set(n.id, n); toast(`Started again: ${j.title}`); paint(); } catch (e) { toast(e.message, 'err'); } }
      const canAgain = (j) => !ACTIVE.includes(j.status) && j.status !== 'done' && isRepeatable(j);
      // "Every…" on a task that ended done: the card gets its goal, its agent and its title, and saves only on the owner's press
      const regularOf = (j) => j.status === 'done' && j.input?.by === 'owner' && !j.quiet && !String(j.kind || '').startsWith('flows.') && !ui.state.me?.incognito && typeof openRegular === 'function' && ui.moduleOn('flows') && askedOf(j) ? { text: askedOf(j), agentId: j.agentId || undefined, title: j.title, chatId: j.output?.chatId || j.chatId || null } : null;
      // on a narrow pane the detail opens over the list: it is scrolled to and takes the focus (Back gives it to the row again)
      const pick = (kind, id) => { sel = { kind, id }; paint(); if (!wide()) requestAnimationFrame(() => { det.scrollIntoView({ block: 'start' }); det.querySelector('h3')?.focus({ preventScroll: true }); }); };
      const isSel = (kind, id) => sel?.kind === kind && sel.id === id;
      // the same box the container query measures: the view's content box (its width less its padding)
      const wide = () => { const cs = getComputedStyle(el); return el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) > 860; };
      const back = () => { const was = sel; sel = null; paint(); if (was) document.getElementById((was.kind === 'job' ? 'tk-j-' : 'tk-t-') + was.id)?.focus(); };
      // Escape closes a detail that covers the list (a narrow pane), as Back does
      const onKey = (e) => { if (e.key !== 'Escape' || e.defaultPrevented || !sel || sel.auto || wide() || tab !== 0) return; e.preventDefault(); back(); };
      el.addEventListener('keydown', onKey);
      // crossing the narrow edge repaints: a wide pane always shows a detail, a narrow one opens it only when the owner picks a row
      let wasWide = null;
      let ro = null; try { ro = new ResizeObserver(() => { const w = wide(); if (wasWide !== null && w !== wasWide) { if (!w && sel?.auto) sel = null; paint(); } wasWide = w; }); ro.observe(el); } catch {}
      ui.onLeave?.(() => { el.removeEventListener('keydown', onKey); ro?.disconnect(); });

      /** A job's row: its avatar or kind icon, its title, a short time, ONE status, and its actions as named icon buttons.
       *  In a group that names the status (Waiting for you, Running) the row carries no chip: the group says it once. */
      function jobRow(j, said = false) {
        const [word, kind] = PILL[j.status] || [j.status, 'off'];
        const active = ACTIVE.includes(j.status);
        const at = active ? j.created : (j.finished || j.updated);
        const first = !active ? results(j)[0] : null;
        return h('div', { class: 'tk-job tk-row' + (isSel('job', j.id) ? ' on' : ''), dataset: { job: j.id } },
          h('button', { type: 'button', class: 'tk-pick', id: 'tk-j-' + j.id, 'aria-current': isSel('job', j.id) ? 'true' : null, onclick: () => pick('job', j.id) },
            lead(j, kindIcon(j)), h('span', { class: 'tk-nw' }, h('b', { class: 'tk-nm' }, j.title), h('span', { class: 'tk-when' }, fmt.when(at))), said ? null : ui.statusChip(word, kind)),
          h('span', { class: 'tk-acts' },
            active ? ui.iconBtn('stop', 'Stop', { kind: 'sm tk-stop', onClick: () => stopJob(j) }) : null,
            canAgain(j) ? ui.iconBtn('retry', 'Run again', { kind: 'sm quiet', onClick: () => again(j) }) : null,
            first ? ui.iconBtn(first.icon, first.label, { kind: 'sm quiet', onClick: first.run }) : null),
          j.status === 'running' ? meter(j.progress || 0, { live: true }) : null);
      }
      /** What a job did: what was asked, where it is now, the result or why it stopped, who answered, where the work went. */
      function jobDetail(j) {
        const active = ACTIVE.includes(j.status);
        const label = j.output?.label;
        const ans = answerOf(j); const asked = askedOf(j); const outs = active ? [] : results(j); const regular = regularOf(j);
        const ended = !active && (j.finished || j.updated);
        const fact = (name, value, lab, cls = '') => value ? h('div', { class: 'tk-fact' }, h('span', { class: 'ti' }, icon(name)), h('div', { class: 'fv' }, h('div', { class: 'val ' + cls }, value), h('div', { class: 'lb' }, lab))) : null;
        // only a reason of its own: a bare "Stopped" or "Did not finish" would say the row's status again
        const own = (t, word) => t && String(t).trim() !== word ? t : '';
        const reason = j.status === 'failed' ? own(j.error, 'Did not finish') : j.status === 'interrupted' ? 'The desk restarted while this ran. It was not resumed.' : j.status === 'stopped' ? own(j.detail, 'Stopped') : '';
        return [
          h('div', { class: 'tk-dh' }, h('button', { type: 'button', class: 'ib sm quiet tk-back', 'aria-label': 'Back to the list', title: 'Back to the list', onclick: back }, icon('back')),
            lead(j, kindIcon(j), 'lg'), h('h3', { tabindex: '-1' }, j.title)),
          h('div', { class: 'tk-facts' }, fact('user', who(j), 'Who'), fact('clock', fmt.when(j.created), 'Started'), ended ? fact('check', fmt.when(ended), 'Ended') : null, label ? fact('chip', label, 'Answered by', 'tk-mono') : null),
          asked ? h('div', { class: 'tk-sec' }, ui.section('Asked'), h('div', { class: 'tk-asked' }, asked)) : null,
          active ? h('div', { class: 'tk-sec' }, ui.section('Now'),
            h('div', { class: 'tk-step' }, h('span', { class: 'ti' }, icon(j.status === 'waiting' ? 'wait' : 'spark')), h('span', { class: 'tk-sw' }, j.detail || 'Working'),
              j.status === 'running' ? h('span', { class: 'tk-pct' }, fmt.pct(j.progress)) : null),
            j.status === 'running' ? meter(j.progress || 0, { live: true }) : null) : null,
          reason ? h('div', { class: 'tk-sec' }, ui.section('Why it stopped'), h('div', { class: 'tk-step tk-why ' + j.status }, h('span', { class: 'ti' }, icon(j.status === 'failed' ? 'warning' : 'stop')), h('span', { class: 'tk-sw' }, reason))) : null,
          !active && ans ? h('div', { class: 'tk-sec' }, ui.section('Result'), h('div', { class: 'tk-ans' }, md(ans))) : null,
          !active && j.status === 'done' && !ans && j.detail && j.detail !== 'Done' ? h('div', { class: 'tk-sec' }, ui.section('Result'), h('div', { class: 'tk-asked' }, j.detail)) : null,
          h('div', { class: 'row tk-da' },
            ...outs.map(r => btn([icon(r.icon), r.label], { kind: 'ghost sm', onClick: r.run })),
            active ? btn([icon('stop'), 'Stop'], { kind: 'ghost sm', onClick: () => stopJob(j) }) : null,
            canAgain(j) ? btn([icon('retry'), 'Run again'], { kind: 'ghost sm', onClick: () => again(j) }) : null,
            regular ? btn([icon('calendar'), 'Every…'], { kind: 'ghost sm', title: 'Run this on a schedule', 'data-regular': '', onClick: () => openRegular(ui, regular) }) : null),
        ].filter(Boolean);
      }

      // to-dos for people (from a meeting or another place), not work for an agent
      const dueText = (d) => !d ? '' : /^\d{4}-\d{2}-\d{2}$/.test(d) ? fmt.date(d + 'T12:00:00Z') : fmt.when(d);
      const overdue = (d) => !!d && (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T23:59:59Z') < new Date() : new Date(d) < new Date());
      const toggleTodo = async (td) => { try { await api(`m/tasks/todos/${td.id}/done`, { body: { done: !td.done } }); await loadTodos(); paint(); } catch (e) { toast(e.message, 'err'); } };
      const deleteTodo = async (td) => { if (!await ui.confirm(`Delete the to-do "${td.title}"?`, { ok: 'Delete', kind: 'stop' })) return; try { await api(`m/tasks/todos/${td.id}`, { method: 'DELETE' }); if (isSel('todo', td.id)) sel = null; await loadTodos(); paint(); } catch (e) { toast(e.message, 'err'); } };
      const todoChip = (td) => td.done ? ui.statusChip('Done', 'live') : td.due && overdue(td.due) ? ui.statusChip('Late', 'slow') : ui.statusChip('To do', 'off');
      function todoRow(td) {
        return h('div', { class: 'tk-job tk-row tk-todo' + (td.done ? ' done' : '') + (isSel('todo', td.id) ? ' on' : '') },
          h('button', { type: 'button', class: 'tk-pick', id: 'tk-t-' + td.id, 'aria-current': isSel('todo', td.id) ? 'true' : null, onclick: () => pick('todo', td.id) },
            h('span', { class: 'ti' }, icon('user')), h('span', { class: 'tk-nw' }, h('b', { class: 'tk-nm' }, td.title), h('span', { class: 'tk-when' }, dueText(td.due))), todoChip(td)),
          h('span', { class: 'tk-acts' },
            ui.iconBtn(td.done ? 'undo' : 'check', td.done ? 'Not done' : 'Done', { kind: 'sm quiet', onClick: () => toggleTodo(td) }),
            ui.iconBtn('delete', 'Delete', { kind: 'sm quiet', onClick: () => deleteTodo(td) })));
      }
      function todoDetail(td) {
        const fact = (name, value, lab) => h('div', { class: 'tk-fact' }, h('span', { class: 'ti' }, icon(name)), h('div', { class: 'fv' }, h('div', { class: 'val' }, value), h('div', { class: 'lb' }, lab)));
        return [
          h('div', { class: 'tk-dh' }, h('button', { type: 'button', class: 'ib sm quiet tk-back', 'aria-label': 'Back to the list', title: 'Back to the list', onclick: back }, icon('back')),
            h('span', { class: 'ti lg' }, icon('user')), h('h3', { tabindex: '-1', class: td.done ? 'struck' : null }, td.title)),
          h('div', { class: 'tk-facts' }, fact('user', td.who || 'Nobody named', 'For'), fact('calendar', td.due ? dueText(td.due) : 'No date', td.due && !td.done && overdue(td.due) ? 'Was due' : 'Due'), td.source ? fact('inbox', td.source, 'From') : null),
          h('div', { class: 'row tk-da' },
            btn([icon(td.done ? 'undo' : 'check'), td.done ? 'Not done' : 'Done'], { kind: 'ghost sm', onClick: () => toggleTodo(td) }),
            btn([icon('delete'), 'Delete'], { kind: 'ghost sm', onClick: () => deleteTodo(td) })),
        ];
      }
      async function loadTodos() { try { todos = (await api('m/tasks/todos')).todos || []; } catch { todos = []; } }
      // a group's heading is an h3 (other checks find a group by it), drawn as a quiet label with its number
      const group = (title, n, items, cls = '') => h('div', { class: 'tk-group ' + cls }, h('h3', { class: 'tk-gh' }, title, n ? h('span', { class: 'tk-n' }, String(n)) : null), ...items);
      const houseHint = () => { const b = ui.hint('Upkeep the desk does by itself, such as tidying memory at night.', { title: 'Housekeeping' }); b.addEventListener('click', (e) => e.preventDefault()); return b; };
      const today = () => fmt.date(new Date().toISOString());

      function paint() {
        const all = [...jobs.values()].sort((a, b) => String(b.created).localeCompare(String(a.created)));
        // the desk's own upkeep (quiet jobs, such as the nightly Dream) goes under Housekeeping, closed; one that failed stays with the owner's work
        const upkeep = all.filter(j => j.quiet && j.status !== 'failed');
        const owners = all.filter(j => !upkeep.includes(j));
        const running = owners.filter(j => j.status === 'running');
        const waiting = owners.filter(j => j.status === 'waiting');
        const done = owners.filter(j => !ACTIVE.includes(j.status));
        const shown = showAll ? done : done.slice(0, 12);
        const stopped = ui.stoppedSection?.();
        const keepOpen = !!house?.open;
        const doneToday = owners.filter(j => j.status === 'done' && j.finished && fmt.date(j.finished) === today()).length;
        const nWait = approvals.length + waiting.length;
        tiles.replaceChildren(ui.tile({ icon: 'wait', value: nWait, label: 'Waiting for you', tone: 'slow', warm: nWait > 0 }),
          h('div', { class: 'tk-tiles2' }, ui.tile({ icon: 'tasks', value: running.length, label: 'Running', tone: 'brand' }),
            ui.tile({ icon: 'check', value: doneToday, label: 'Done today', tone: 'live' })));
        house = upkeep.length ? h('details', { class: 'tk-group tk-house', open: keepOpen },
          h('summary', null, h('h3', { class: 'tk-gh' }, 'Housekeeping', h('span', { class: 'tk-n' }, String(upkeep.length))), houseHint()),
          ...upkeep.slice(0, 20).map(j => jobRow(j))) : null;
        // a chosen row that is gone closes its detail; on a wide pane the first row is chosen (marked auto) so the detail is
        // never blank; only a row the owner chose covers the list on a narrow pane
        if (sel && !(sel.kind === 'job' ? jobs.has(sel.id) : todos.some(x => x.id === sel.id))) sel = null;
        const firstJob = [...waiting, ...running, ...done][0];
        if (!sel && wide()) sel = firstJob ? { kind: 'job', id: firstJob.id, auto: true } : todos[0] ? { kind: 'todo', id: todos[0].id, auto: true } : null;
        const groups = [
          nWait || stopped ? group('Waiting for you', 0, [...approvals.map((a, i) => ui.approvalCard ? ui.approvalCard(a, i) : h('div', { class: 'card' }, a.title)), ...waiting.map(j => jobRow(j, true)), stopped].filter(Boolean), 'tk-wait') : null,
          running.length ? group('Running', 0, running.map(j => jobRow(j, true))) : null,
          todos.length ? group('To do', todos.filter(x => !x.done).length, todos.map(todoRow)) : null,
          done.length ? group('Done', done.length, [...shown.map(j => jobRow(j)), done.length > shown.length ? btn(`Show all ${done.length}`, { kind: 'ghost sm', onClick: () => { showAll = true; paint(); } }) : null].filter(Boolean)) : null,
          house].filter(Boolean);
        // nothing of the owner's: one icon and one line (the desk's own upkeep stays folded under it)
        const nothing = !groups.some(g => g !== house);
        body.classList.toggle('none', nothing);
        if (nothing) { sel = null; list.replaceChildren(empty('No tasks yet', 'tasks'), ...[house].filter(Boolean)); det.replaceChildren(); det.hidden = true; body.classList.remove('picked', 'auto'); return; }
        const keepList = list.scrollTop; const keepDet = det.scrollTop; const keepAns = det.querySelector('.tk-ans')?.scrollTop || 0;
        list.replaceChildren(...groups);
        const item = sel ? (sel.kind === 'job' ? jobs.get(sel.id) : todos.find(x => x.id === sel.id)) : null;
        det.hidden = !item; body.classList.toggle('picked', !!item && !sel.auto); body.classList.toggle('auto', !!item && !!sel.auto);
        det.replaceChildren(...(item ? (sel.kind === 'job' ? jobDetail(item) : todoDetail(item)) : []));
        list.scrollTop = keepList; det.scrollTop = keepDet; const a = det.querySelector('.tk-ans'); if (a) a.scrollTop = keepAns;
      }
      // schedules and chains of agents: drawn by Flows and Schedules the first time its tab opens
      let schedDrawn = false;
      async function showTab() {
        body.hidden = tab !== 0; right.hidden = tab !== 1;
        if (tab !== 1 || schedDrawn) return; schedDrawn = true;
        if (ui.moduleOn('flows')) {
          try { const f = await ui.moduleUi('flows'); if (f?.pages?.flows) await f.pages.flows.render(right, ui); else right.append(empty('Schedules could not open.')); }
          catch (e) { right.append(empty('Schedules could not open: ' + e.message)); }
        } else right.append(ui.card(h('h3', null, 'Schedules'), empty('Schedules is switched off.', 'calendar')));
      }
      let t = null; const soon = () => { clearTimeout(t); t = setTimeout(paint, 120); };
      async function loadJobs() { const r = await api('m/tasks/jobs?limit=150'); jobs.clear(); for (const j of r.jobs) jobs.set(j.id, j); }
      async function loadApprovals() { try { approvals = (await api('approvals')).pending || []; } catch { approvals = []; } await ui.refreshStopped?.(); }
      ui.on('job', (j) => { if (j?.id) { jobs.set(j.id, { ...(jobs.get(j.id) || {}), ...j }); soon(); } });
      ui.on('approval', async () => { await loadApprovals(); soon(); });
      ui.on('panic', async () => { await Promise.all([loadJobs(), loadApprovals()]); paint(); });
      ui.onLeave?.(() => clearTimeout(t));
      ui.on('todo', async () => { await loadTodos(); soon(); });
      if (ui.moduleOn('flows')) try { openRegular = (await import('/modules/flows/ui-regular.js')).openRegular; } catch { openRegular = null; }
      await Promise.all([loadJobs(), loadApprovals(), loadTodos()]);
      paint();

      function newTask() {
        const text = h('textarea', { placeholder: 'What should be done? For example: compare three rack suppliers and make a table.', style: { minHeight: '110px', width: '100%', boxSizing: 'border-box' } });
        const agent = h('select', null, (ui.state.agents || []).map(a => h('option', { value: a.id }, typeof ui.agentLine === 'function' ? ui.agentLine(a) : a.name)));
        const field = (words, input) => h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', color: 'var(--dim)' } }, words, input);
        const form = h('div', { class: 'tk-form', style: { display: 'flex', flexDirection: 'column', gap: '10px', width: '100%' } }, field('What you want', text), field('Who does it', agent));
        ui.modal({ title: 'New task', body: form, actions: [{ label: 'Cancel' }, { label: 'Start', kind: ' ', onClick: async () => {
          if (!text.value.trim()) { toast('Say what the task should do.', 'err'); return false; }
          try { const j = await api('m/tasks/create', { body: { prompt: text.value, agentId: agent.value } }); jobs.set(j.id, j); sel = { kind: 'job', id: j.id }; paint(); toast(`Started: ${j.title}`, 'ok'); return true; } catch (e) { toast(e.message, 'err'); return false; }
        } }] });
        setTimeout(() => text.focus(), 30);
      }
      if (route?.params?.new === '1') newTask();
    },
  },
};
