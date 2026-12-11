// The desk's own icon set, drawn for this app: a 24x24 grid, a 1.75 line in the text colour, round ends and joins, no
// fills except small dots. icon(name, { size, label }) returns an <svg class="ic">; with no label it is hidden from
// screen readers (the control around it carries the name). Plain DOM, no framework; the same file runs in Node tests.
const D = (cx, cy, r = 1.15) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`;

export const ICONS = Object.freeze({
  // places
  home: '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
  chat: '<path d="M5.5 5h13A2 2 0 0 1 20.5 7v8a2 2 0 0 1-2 2H11l-4.5 3.5V17h-1a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>' + D(8.5, 11) + D(12, 11) + D(15.5, 11),
  research: '<path d="M11.5 20.5h-5A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5h7L18 8v2.5"/><path d="M13.5 3.5V8H18M8.5 9.5h3"/><circle cx="16" cy="16" r="3"/><path d="m18.2 18.2 2.3 2.3"/>',
  tasks: '<path d="m4 6.8 1.6 1.6L8.6 5.3M4 12.8l1.6 1.6 3-3.1M11.5 7h8.5M11.5 13h8.5M11.5 19h8.5"/>' + D(6, 19, 1.3),
  sales: '<path d="M3.5 18 9 12.5l3.5 3.5 8-8"/><path d="M15 8h5.5v5.5"/>',
  files: '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.5l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M8 14h8"/>',
  agents: '<rect x="4.5" y="8" width="15" height="11.5" rx="3.5"/><path d="M12 8V5.2M2.5 12.5v3M21.5 12.5v3"/>' + D(12, 4.2, 1.3) + D(9.3, 13.2, 1.3) + D(14.7, 13.2, 1.3),
  models: '<path d="M12 3.5 19.5 7.5v9L12 20.5l-7.5-4v-9z"/><path d="M4.5 7.5 12 11.5l7.5-4M12 11.5v9"/>',
  settings: '<path d="M4 7h8.5M16.5 7H20M4 17h3.5M11.5 17H20"/><circle cx="14.5" cy="7" r="2.2"/><circle cx="9.5" cy="17" r="2.2"/>',
  playbooks: '<path d="M6 18V5.5A1.5 1.5 0 0 1 7.5 4h11v13H7.5A1.5 1.5 0 0 0 6 18.5 1.5 1.5 0 0 0 7.5 20h11"/><path d="M11 8v5.5l4.3-2.75z"/>',
  scorecard: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 16v-3M12 16V8.5M15.5 16v-5.5"/>',
  meetings: '<path d="M4.5 4.5h9A1.5 1.5 0 0 1 15 6v5a1.5 1.5 0 0 1-1.5 1.5H9l-3 2.5v-2.5H4.5A1.5 1.5 0 0 1 3 11V6a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M18 9h1.5A1.5 1.5 0 0 1 21 10.5v5a1.5 1.5 0 0 1-1.5 1.5H18v2.5L15 17h-4a1.5 1.5 0 0 1-1.5-1.5"/>',
  company: '<path d="M4.5 20.5v-15A1.5 1.5 0 0 1 6 4h7a1.5 1.5 0 0 1 1.5 1.5v15M14.5 10H18a1.5 1.5 0 0 1 1.5 1.5v9M3 20.5h18M8 8h3M8 12h3M8 16h3"/>',
  more: D(6, 12, 1.5) + D(12, 12, 1.5) + D(18, 12, 1.5),
  store: '<path d="m4 9.5 1.6-5h12.8L20 9.5"/><path d="M4 9.5a2.67 2.67 0 0 0 5.33 0 2.67 2.67 0 0 0 5.34 0 2.67 2.67 0 0 0 5.33 0M5.5 12v8h13v-8M10 20v-4h4v4"/>',
  // composer and lists
  send: '<path d="M12 19.5v-15M6 10.5l6-6 6 6"/>',
  attach: '<path d="m20 11.5-7.8 7.8a5 5 0 0 1-7-7.1L13 4.5a3.3 3.3 0 0 1 4.7 4.7l-7.6 7.6a1.7 1.7 0 0 1-2.4-2.4l7-7"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  pin: '<path d="M9 3.5h6M10 3.5v6L7 13.5h10l-3-4v-6M12 13.5V21"/>',
  unpin: '<path d="M9 3.5h6M10 3.5v6L7 13.5h10l-3-4v-6M12 13.5V21M3.5 3.5l17 17"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
  edit: '<path d="m4.5 19.5 1-4L16 5a2.1 2.1 0 0 1 3 3L8.5 18.5z"/><path d="m14 7 3 3"/>',
  delete: '<path d="M4.5 7h15M9.5 4h5M6.5 7l1 12a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5l1-12M10 11v5.5M14 11v5.5"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14"/>',
  open: '<path d="M14 4.5h5.5V10M19.5 4.5l-8 8M17 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 4 18.5v-10A1.5 1.5 0 0 1 5.5 7H10"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.66 0l3.17-3.17a4 4 0 0 0-5.66-5.66L12 6.34M14 10a4 4 0 0 0-5.66 0l-3.17 3.17a4 4 0 0 0 5.66 5.66L12 17.66"/>',
  // decisions and states
  approve: '<circle cx="12" cy="12" r="8.5"/><path d="m8.3 12.3 2.5 2.5 4.9-5.3"/>',
  change: '<path d="M4.5 8h13M14 4.5 17.5 8 14 11.5M19.5 16h-13M10 12.5 6.5 16l3.5 3.5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.5"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  pause: '<path d="M9 5.5v13M15 5.5v13"/>',
  retry: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 3.5v4h-4"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  forward: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  left: '<path d="m14.5 6-6 6 6 6"/>',
  right: '<path d="m9.5 6 6 6-6 6"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/>' + D(12, 7.9),
  warning: '<path d="M10.3 4.4 3 17.4a2 2 0 0 0 1.7 3h14.6a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0z"/><path d="M12 9.5V14"/>' + D(12, 17),
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2.5"/>',
  key: '<circle cx="8" cy="15.5" r="4"/><path d="m11 12.5 8.5-8.5M15.5 8l2.5 2.5M18 5.5l2 2"/>',
  online: '<path d="M2.5 9.2a14 14 0 0 1 19 0M5.6 12.6a9.4 9.4 0 0 1 12.8 0M8.7 16a5 5 0 0 1 6.6 0"/>' + D(12, 19.3, 1.2),
  offline: '<path d="M2.5 9.2a14 14 0 0 1 19 0M5.6 12.6a9.4 9.4 0 0 1 12.8 0M8.7 16a5 5 0 0 1 6.6 0M4 3.5l16 17"/>' + D(12, 19.3, 1.2),
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M20 14.6A8.2 8.2 0 1 1 9.4 4a6.6 6.6 0 0 0 10.6 10.6z"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  phone: '<rect x="6.5" y="3" width="11" height="18" rx="2.5"/><path d="M10.5 17.5h3"/>',
  folder: '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.5l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  file: '<path d="M6.5 3.5h7L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5V8H18"/>',
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4.5 7.5 7.5 5.5 7.5-5.5"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  users: '<circle cx="9" cy="9" r="3.3"/><path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.8a3.2 3.2 0 0 1 0 6.4M17.5 14a6 6 0 0 1 3.5 5.5"/>',
  spark: '<path d="M11 3.5c.6 4.2 1.8 5.4 6 6-4.2.6-5.4 1.8-6 6-.6-4.2-1.8-5.4-6-6 4.2-.6 5.4-1.8 6-6z"/><path d="M18 15v5M15.5 17.5h5"/>',
  bolt: '<path d="M13 3 5 13.5h6l-1 7.5 8-10.5h-6z"/>',
  chip: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><rect x="9.75" y="9.75" width="4.5" height="4.5" rx="1"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
  shield: '<path d="M12 3.5 19 6.5v5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9v-5z"/><path d="m9 12 2.2 2.2L15.2 10"/>',
  eye: '<path d="M2.5 12C4.5 7.5 8 5.5 12 5.5s7.5 2 9.5 6.5c-2 4.5-5.5 6.5-9.5 6.5S4.5 16.5 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  filter: '<path d="M4 5h16l-6 7.5V19l-4-2v-4.5z"/>',
  sort: '<path d="M7 4.5v15M3.5 16 7 19.5l3.5-3.5M17 19.5v-15M13.5 8 17 4.5 20.5 8"/>',
  expand: '<path d="m6 9.5 6 6 6-6"/>',
  collapse: '<path d="m6 14.5 6-6 6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  minus: '<path d="M5 12h14"/>',
  mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
  speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.8"/><path d="m20.5 15.5-5-5-9 9"/>',
  code: '<path d="M8.5 7 3.5 12l5 5M15.5 7l5 5-5 5M13.5 5l-3 14"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.5 5.5 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.5-3.5-8.5s1.1-6 3.5-8.5z"/>',
  save: '<path d="M5.5 4h10L20 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z"/><path d="M8 4v4.5h7V4M7.5 20v-5.5h9V20"/>',
  panic: '<path d="M8.3 3.5h7.4l4.8 4.8v7.4l-4.8 4.8H8.3l-4.8-4.8V8.3z"/><path d="M12 7.8v5"/>' + D(12, 16.2),
  // top bar tools and small extras
  tracker: '<path d="M4.5 16.5a8 8 0 1 1 15 0"/><path d="m12 13 3.8-4"/>' + D(12, 13.2, 1.4) + '<path d="M4.5 20h15"/>',
  doctor: '<path d="M3 12.5h4l2-5 4 10 2.5-6 1.5 1h4"/>',
  update: '<circle cx="12" cy="12" r="8.5"/><path d="M12 16.5v-8M8.5 11.5 12 8l3.5 3.5"/>',
  plug: '<path d="M9 3.5v5M15 3.5v5M6.5 8.5h11v3a5.5 5.5 0 0 1-11 0zM12 17v3.5"/>',
  inbox: '<path d="M4 13.5 6.3 6A1.5 1.5 0 0 1 7.7 5h8.6a1.5 1.5 0 0 1 1.4 1L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z"/><path d="M4 13.5h4.5l1 2h5l1-2H20"/>',
  // the template set (stage two): agent roles, the shell's grid and hint, waiting, undo, reassurance and a few tools
  route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18h6.3a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7h6.3"/>',
  window: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3 9h18M8 14.5h5"/>' + D(6, 6.8, 0.9) + D(8.8, 6.8, 0.9),
  monitor: '<rect x="3" y="4" width="18" height="12.5" rx="2.5"/><path d="M8.5 20.5h7M12 16.5v4"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>',
  hint: '<path d="M12 10.5v7"/>' + D(12, 6.6, 1.25),
  wait: '<path d="M7.5 3.5h9M7.5 20.5h9M8.5 3.5V6c0 2.2 3.5 4 3.5 6s-3.5 3.8-3.5 6v2.5M15.5 3.5V6c0 2.2-3.5 4-3.5 6s3.5 3.8 3.5 6v2.5"/>',
  undo: '<path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5h10a5 5 0 0 1 0 10H11"/>',
  location: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  wrench: '<path d="M14.5 4.2a4.8 4.8 0 0 0-5.9 6.2L4 15a2.1 2.1 0 0 0 3 3l4.6-4.6a4.8 4.8 0 0 0 6.2-5.9l-2.9 2.9-2.6-.4-.4-2.6z"/>',
  switch: '<path d="M4 8h14M14.5 4.5 18 8l-3.5 3.5M20 16H6M9.5 12.5 6 16l3.5 3.5"/>',
  // first-start roles that had none of their own: a bed for a host, a mortarboard for an educator
  bed: '<path d="M3.5 5.5v14M3.5 15.5h17v4M20.5 15.5v-3a2.5 2.5 0 0 0-2.5-2.5h-7v5.5"/><circle cx="7.5" cy="12" r="2"/>',
  share: '<circle cx="17.5" cy="5.5" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="m8.7 10.7 6.6-3.9M8.7 13.3l6.6 3.9"/>',   // Social: the team icon stays the Agents place's own
  cap: '<path d="M2.5 9.5 12 5l9.5 4.5L12 14z"/><path d="M6.5 11.8v4.4c1.5 1.3 3.5 2 5.5 2s4-.7 5.5-2v-4.4M21.5 9.5v5"/>',
  // Chat: a stack of coins for what costs model calls or money (never a currency sign)
  coins: '<rect x="5" y="15" width="14" height="5" rx="2.5"/><rect x="5" y="9.5" width="14" height="5.5" rx="2.5"/><rect x="5" y="4" width="14" height="5.5" rx="2.5"/>',
  // Models: a drive for the room a PC has for a model; stacked sheets for add-on files (LoRAs); linked boxes for other PCs
  // on the owner's network (Nodes); three bars on a baseline for the day's use of the models (Usage), never a heartbeat (that is the Doctor)
  drive: '<rect x="3.5" y="13" width="17" height="6.5" rx="2"/><path d="M5.5 13 7.8 5.6A1.5 1.5 0 0 1 9.2 4.5h5.6a1.5 1.5 0 0 1 1.4 1.1L18.5 13M7 16.25h5"/>' + D(16.5, 16.25),
  kit: '<rect x="3.5" y="8" width="17" height="11.5" rx="2.5"/><path d="M9 8V6.5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2V8M3.5 13h17M10.5 13v1.5h3V13"/>',   // Your kit: what this PC needs for the work
  layers: '<path d="M12 4 20.5 8.5 12 13 3.5 8.5z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5"/>',
  nodes: '<rect x="3.5" y="3.5" width="7" height="6" rx="1.5"/><rect x="13.5" y="14.5" width="7" height="6" rx="1.5"/><rect x="3.5" y="14.5" width="7" height="6" rx="1.5"/><path d="M7 9.5v5M10.5 17.5h3M10.5 6.5H17v8"/>',
  bars: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6" rx="1.2"/><rect x="10.5" y="5" width="3" height="12" rx="1.2"/><rect x="15.5" y="8.5" width="3" height="8.5" rx="1.2"/>',
  // Research: an arrow turning back round a clock face for earlier work (History); a ring of small machines for a swarm
  // of agents splitting one job (Swarm); three seats round a table for the Council
  history: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4v3.5H8"/><path d="M12 8.5V12l2.5 1.5"/>',
  swarm: '<rect x="9.75" y="9.75" width="4.5" height="4.5" rx="1.2"/><rect x="9.75" y="3" width="4.5" height="4.5" rx="1.2"/><rect x="9.75" y="16.5" width="4.5" height="4.5" rx="1.2"/><rect x="3.5" y="6.4" width="4.5" height="4.5" rx="1.2"/><rect x="16" y="6.4" width="4.5" height="4.5" rx="1.2"/><rect x="3.5" y="13.1" width="4.5" height="4.5" rx="1.2"/><rect x="16" y="13.1" width="4.5" height="4.5" rx="1.2"/>',
  council: '<circle cx="5.5" cy="8.5" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="18.5" cy="8.5" r="2"/><path d="M3.5 19h17"/><path d="M6.5 19a5.5 5.5 0 0 1 11 0"/>',
  // Settings: a notebook with a ribbon for what the desk remembers (Memory); a lidded box for a kept copy (Backup);
  // six dots for the handle of a row that can be dragged, and an arrow that moves the row one place up or down
  memory: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M9.5 3.5v7l2.5-2 2.5 2v-7M9 15.5h6"/>',
  backup: '<rect x="3.5" y="4.5" width="17" height="5" rx="1.5"/><path d="M5.5 9.5V18A1.5 1.5 0 0 0 7 19.5h10a1.5 1.5 0 0 0 1.5-1.5V9.5M10 13.5h4"/>',
  grip: D(9, 6, 1.5) + D(15, 6, 1.5) + D(9, 12, 1.5) + D(15, 12, 1.5) + D(9, 18, 1.5) + D(15, 18, 1.5),
  'arrow-up': '<path d="M12 19V5M6.5 10.5 12 5l5.5 5.5"/>',
  'arrow-down': '<path d="M12 5v14M6.5 13.5 12 19l5.5-5.5"/>',
  // Sales: a card with a person for the Contacts list; two buildings side by side for the Companies list (one building is
  // Your company); a price tag for a deal and its value; a speech box with two lines for a message to copy and paste
  contact: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16.5a3.4 3.4 0 0 1 6.4 0M14.5 10h3.5M14.5 13.5h3.5"/>',
  companies: '<path d="M3.5 20.5V8A1.5 1.5 0 0 1 5 6.5h5A1.5 1.5 0 0 1 11.5 8v12.5M11.5 20.5V4.5A1.5 1.5 0 0 1 13 3h6a1.5 1.5 0 0 1 1.5 1.5v16M2.5 20.5h19M6.5 10.5h2M6.5 14h2M14.5 7h3M14.5 10.5h3M14.5 14h3"/>',
  deal: '<path d="M3.5 12.6V5a1.5 1.5 0 0 1 1.5-1.5h7.6a1.5 1.5 0 0 1 1.06.44l6.9 6.9a1.5 1.5 0 0 1 0 2.12l-7.6 7.6a1.5 1.5 0 0 1-2.12 0l-6.9-6.9A1.5 1.5 0 0 1 3.5 12.6z"/>' + D(8, 8, 1.4),
  message: '<path d="M5 4.5h14A1.5 1.5 0 0 1 20.5 6v9.5A1.5 1.5 0 0 1 19 17h-8.5L6 20.5V17H5a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 5 4.5z"/><path d="M7.5 9h9M7.5 12.5h6"/>',
  // a kind of company (buyer, seller, partner): three different shapes, a circle, a square and a triangle; never a filter
  kind: '<circle cx="7.5" cy="7.5" r="3.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><path d="M12 13.5 16.5 20.5h-9z"/>',
  // Files: one drawing per kind of file, each the plain page (file) with its own mark inside, so a row says its kind at a
  // glance: lines for a document, a grid for a sheet, the letters' frame for a PDF, a play mark for a video, a note for
  // audio, a zipper for an archive. Then the explorer's own places and commands.
  doc: '<path d="M6.5 3.5h7L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5V8H18M8.5 12.5h7M8.5 16h5"/>',
  sheet: '<path d="M6.5 3.5h7L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5V8H18M8 11.5h7v6H8zM8 14.5h7M11.5 11.5v6"/>',
  pdf: '<path d="M6.5 3.5h7L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5V8H18M8 17.5v-5h1.6a1.4 1.4 0 0 1 0 2.8H8M12.5 12.5v5h1a2.5 2.5 0 0 0 0-5z"/>',
  video: '<path d="M6.5 3.5h7L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5V8H18M10 11.5v5.5l4.5-2.75z"/>',
  audio: '<path d="M6.5 3.5h7L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5V8H18M12.5 16.5v-5l2.5-.8"/><circle cx="10.75" cy="16.5" r="1.75"/>',
  archive: '<path d="M6.5 3.5h7L18 8v11a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3.5V8H18M10 3.5v2h1.5v2H10v2h1.5v2M10 13.5h1.5v3H10z"/>',
  star: '<path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.7l5.4-.8z"/>',
  bin: '<path d="M5 8.5h14l-1.2 10.6A1.5 1.5 0 0 1 16.3 20.5H7.7a1.5 1.5 0 0 1-1.5-1.4z"/><path d="M3.5 5.5h17v3h-17zM10 12.5h4"/>',
  restore: '<path d="M5 11.5h3.5l1 2h5l1-2H19M5 11.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7.5M12 9V3.5M9.5 6 12 3.5 14.5 6"/>',
  move: '<path d="M4.5 12h11.5M12.5 8l4 4-4 4M20 5v14"/>',
  'folder-add': '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.5l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M12 11v6M9 14h6"/>',
  'folder-up': '<path d="M12 19.5V7.5M6.5 13 12 7.5l5.5 5.5M5.5 4h13"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4v3.5H16"/>',
  pane: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M14.5 4.5v15M16.8 9h1.5M16.8 12h1.5"/>',
  list: '<path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12"/>' + D(4.5, 6.5) + D(4.5, 12) + D(4.5, 17.5),
  tiles: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><path d="M13 16.5h7"/>',
  desktop: '<rect x="3.5" y="4.5" width="17" height="11" rx="2"/><path d="M3.5 12.5h17M9 20h6M12 15.5V20"/>',
  // read the text of a picture or a scan: the four corners of a frame around two lines of text
  scan: '<path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5M8 10.5h8M8 14h5.5"/>',
  knowledge: '<path d="M4.5 6.5 12 4l7.5 2.5v11L12 20l-7.5-2.5z"/><path d="M12 4v16M7.5 9.5l2 .7M7.5 13l2 .7M16.5 9.5l-2 .7"/>',
  // not checked: a broken ring (no page or file said it), never a warning
  unchecked: '<path d="M12 3.5a8.5 8.5 0 0 1 6 2.5M20.5 12a8.5 8.5 0 0 1-2.5 6M12 20.5a8.5 8.5 0 0 1-6-2.5M3.5 12a8.5 8.5 0 0 1 2.5-6M9.5 12h5"/>',
  // the signs (SIGNALS.md section 1), one meaning each:
  // not tried on this desk (a dashed ring with a dot; the only dashed sign)
  untried: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="2.4 2.8"/>' + D(12, 12, 1.6),
  // State "Partly works": a ring cut in half, one half hatched
  partly: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M12 7.2 5.6 13.6M12 11.6 7 16.6M12 16 9.4 18.6M9.4 4.6 4.4 9.6"/>',
  // Covered by "Built in": part of the desk (a box drawn square-on, not the Models place's cube)
  builtin: '<path d="M4 8.5h11.5V20H4z"/><path d="M4 8.5 8.5 4H20v11.5L15.5 20M15.5 8.5 20 4"/>',
  // Covered by "Needs another program" on this PC ("Ollama first"): a window with a prompt
  program: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="m7.5 10 2.5 2-2.5 2M12.5 14.5h4"/>',
  // the Safety-check kind of model: a gate
  gate: '<path d="M5 20.5v-11M19 20.5v-11M3.5 9.5h17M7 9.5l5-5 5 5M9.5 20.5v-6h5v6"/>',
  // kinds of model: Reasoning, Writing (a pen nib, not Edit's pencil), Translation, Small and fast, Music, Sounds, Images, Image edits
  bulb: '<path d="M9.6 17.5h4.8M10.6 20.5h2.8"/><path d="M12 3.5a5.7 5.7 0 0 0-3.4 10.3c.6.5.9 1.1.9 1.8v1.9h5v-1.9c0-.7.3-1.3.9-1.8A5.7 5.7 0 0 0 12 3.5z"/>',
  pen: '<path d="M12 3.5 18 10l-2.5 7.5h-7L6 10z"/><path d="M12 3.5v7.5M8.5 20.5h7"/>' + D(12, 12.6),
  lang: '<path d="M3.5 18.5 7.3 8l3.7 10.5M4.9 15h4.8"/><path d="M13.5 6.5h7M17 4.5v2M19.2 6.5c-.7 3.7-2.7 6.4-5.5 8.1M15.4 9.7c1 2 2.6 3.6 4.6 4.7"/>',
  feather: '<path d="M19.5 4.5C12 4.5 7 9 7 15.5v4"/><path d="M7 15.5c4.5 0 9-2.6 10.5-7M10 11.5h5.5"/>',
  note: '<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.6" cy="17.6" r="2.4"/><circle cx="16.6" cy="15.6" r="2.4"/>',
  wave: '<path d="M4 10.5v3M8 7.5v9M12 4.5v15M16 8v8M20 10.5v3"/>',
  brush: '<path d="m14.2 4.3 5.5 5.5-7.2 7.2-5.5-5.5z"/><path d="M7 11.5 5.6 13c-1.6 1.6-1 3.9-2.1 6.4 2.5-1.1 4.8-.5 6.4-2.1l1.5-1.4"/>',
  crop: '<path d="M6.5 3v14.5H21M3 6.5h14.5V21"/>',
});

const NS = 'http://www.w3.org/2000/svg';

/** An <svg class="ic"> for a name in ICONS. size in px (else 1em, so it follows the font size); label names it for screen readers. */
export function icon(name, { size, label, cls } = {}) {
  const body = ICONS[name];
  if (body == null) throw new Error('There is no icon named ' + JSON.stringify(name));
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', size ? String(size) : '1em'); s.setAttribute('height', size ? String(size) : '1em');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.75');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('focusable', 'false');
  if (label) { s.setAttribute('role', 'img'); s.setAttribute('aria-label', label); const t = document.createElementNS(NS, 'title'); t.textContent = label; s.append(t); }
  else s.setAttribute('aria-hidden', 'true');
  s.dataset ? (s.dataset.icon = name) : s.setAttribute('data-icon', name);
  s.insertAdjacentHTML('beforeend', body);
  return s;
}

// ---- the brand mark: a circle and a rounded square (people and machines) with a sky dot, on the dark tile
const MARK = '<rect x=".5" y=".5" width="63" height="63" rx="14.5" fill="#0b1020" stroke="#ffffff" stroke-opacity=".18"/><g transform="translate(9.5 10) scale(0.7)" fill="none" stroke="#f8fafc" stroke-width="5"><circle cx="18" cy="24" r="10.5"/><rect x="35.5" y="13.5" width="21" height="21" rx="6"/></g><circle cx="32" cy="45" r="3.85" fill="#38bdf8"/>';
/** The brand mark as an <svg class="mark"> (decorative: the button around it carries the name). */
export function mark({ size } = {}) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('class', 'mark'); s.setAttribute('viewBox', '0 0 64 64');
  if (size) { s.setAttribute('width', String(size)); s.setAttribute('height', String(size)); }
  s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
  s.insertAdjacentHTML('beforeend', MARK);
  return s;
}

/** The icon for each menu place; a place with none of its own gets the spark. */
export const PLACE_ICONS = Object.freeze({
  home: 'home', chat: 'chat', research: 'research', tasks: 'tasks', sales: 'sales', files: 'files', agents: 'users', models: 'models', settings: 'settings',
  playbooks: 'playbooks', scorecard: 'scorecard', meetings: 'meetings', company: 'company', start: 'store', store: 'store', tracker: 'tracker', doctor: 'doctor',
  mail: 'mail', calendar: 'calendar', tables: 'table', network: 'globe', finder: 'search', code: 'code', apis: 'link', connect: 'plug', bench: 'clock',
  'bench-return': 'bell', life: 'sun', studio: 'image', social: 'share', study: 'cap', desktop: 'desktop',
});
export const placeIcon = (id) => PLACE_ICONS[id] || 'spark';
