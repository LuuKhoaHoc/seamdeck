/* kit.js: drawn icons, status glyphs and small markup helpers. Production uses lucide-react
 * (already in ui/package.json); these paths only keep the wireframe self-contained. */
const ICONS = {
  layers: '<path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="m3 13 9 5 9-5"/>',
  issues: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/>',
  mr: '<circle cx="6" cy="5.5" r="2.5"/><circle cx="6" cy="18.5" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M6 8v8M18 16V9a3 3 0 0 0-3-3h-3"/><path d="m14.5 3.5-2.5 2.5 2.5 2.5"/>',
  pipeline: '<rect x="3" y="3" width="6" height="6" rx="1.5"/><rect x="15" y="15" width="6" height="6" rx="1.5"/><path d="M9 6h4a2 2 0 0 1 2 2v7"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>',
  filter: '<path d="M4 5h16l-6 8v6l-4-2v-4L4 5Z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  chat: '<path d="M4 5h16v11H9l-5 4V5Z"/>',
  send: '<path d="m4 12 16-8-6 16-3-7-7-1Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8L3 12Z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
  shield: '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6l-7-3Z"/>',
  shieldok: '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6l-7-3Z"/><path d="m9 12 2.2 2.2L15 10"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  file: '<path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4"/>',
  files: '<path d="M8 3h7l4 4v11H8V3Z"/><path d="M15 3v4h4M5 7v14h11"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z"/>',
  branch: '<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="8" r="2.2"/><path d="M6 7.2v9.6M18 10.2c0 4-6 3-12 6.6"/>',
  commit: '<circle cx="12" cy="12" r="3.5"/><path d="M3 12h5.5M15.5 12H21"/>',
  merge: '<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="13" r="2.2"/><path d="M6 7.2v9.6M18 10.8C18 7 12 7 8 6.2"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5 3.5-5 3.5v-7Z" fill="currentColor"/>',
  retry: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
  gantt: '<rect x="4" y="5" width="9" height="3" rx="1"/><rect x="8" y="10.5" width="11" height="3" rx="1"/><rect x="6" y="16" width="8" height="3" rx="1"/>',
  bot: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 8V5"/><circle cx="12" cy="4" r="1"/><path d="M9.5 13.5v1M14.5 13.5v1"/>',
  pkg: '<path d="m12 3 8 4v10l-8 4-8-4V7l8-4Z"/><path d="m4 7 8 4 8-4M12 11v10"/>',
  gauge: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="m12 17 4-5"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Z"/><path d="M8 7h7M8 11h5"/>',
  map: '<rect x="3" y="4" width="7" height="5" rx="1"/><rect x="14" y="4" width="7" height="5" rx="1"/><rect x="8.5" y="15" width="7" height="5" rx="1"/><path d="M6.5 9v3h11V9M12 12v3"/>',
  warn: '<path d="M12 4 2.5 20h19L12 4Z"/><path d="M12 10v4M12 17v.4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.4"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  split: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16"/>',
  max: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  cmd: '<path d="M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V9Z"/>',
  trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/>',
  note: '<path d="M4 4h16v13H9l-5 4V4Z"/><path d="M8 9h8M8 13h5"/>',
  server: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l2 2"/>',
  git: '<circle cx="12" cy="12" r="2.4"/><path d="M12 3v6.6M12 14.4V21M3 12h6.6M14.4 12H21"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  dashed: '<circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/>',
  wait: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16Z" fill="currentColor" stroke="none"/>',
  okc: '<circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.8 2.8L16 9.5"/>',
  xc: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  slash: '<circle cx="12" cy="12" r="9"/><path d="M6 18 18 6"/>',
  home: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4v-9Z"/>',
  moon2: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/>',
  zoomin: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4M11 8v6M8 11h6"/>',
  host: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  hash: '<path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ico = (n, cls = '') => `<svg class="sd-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ICONS.circle}</svg>`;
const caret = (open = true) => ico('right', 'sd-icon-xs sd-caret').replace('<svg', `<svg data-open="${open}"`);
const pin = (n) => `<b class="wf-pin" data-n="${n}" title="Note ${n}">${n}</b>`;

/* ── check state glyphs: six shapes, never colour alone ─────────────────── */
const CS_LABEL = {
  nv: 'Not verified',
  wait: 'Dev passed, waiting for QC',
  ok: 'Confirmed by QC',
  rej: 'QC rejected',
  blk: 'QC could not verify',
  fail: 'Dev check failed',
};
const CS_SVG = {
  nv: '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.1 2.1"/>',
  wait: '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 2a6 6 0 0 0 0 12Z" fill="currentColor"/>',
  ok: '<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="m4.9 8.2 2 2 4.1-4.5" fill="none" stroke="var(--sd-bg)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  rej: '<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="m5.6 5.6 4.8 4.8M10.4 5.6l-4.8 4.8" fill="none" stroke="var(--sd-bg)" stroke-width="1.7" stroke-linecap="round"/>',
  blk: '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5 8h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  fail: '<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m5.8 5.8 4.4 4.4M10.2 5.8l-4.4 4.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
};
const cs = (k, lg = false) => `<span class="sd-cs cs-${k} ${lg ? 'sd-cs-lg' : ''}" role="img" aria-label="${CS_LABEL[k]}" title="${CS_LABEL[k]}"><svg viewBox="0 0 16 16">${CS_SVG[k]}</svg></span>`;
const stale = (txt = 'Recheck') => `<span class="sd-stale" title="Checked at an older commit than the code now">${ico('refresh')}${esc(txt)}</span>`;

/* ── work glyphs (status of issues, MRs, pipelines) ─────────────────────── */
const GL = {
  backlog: ['dashed', 'idle'], doing: ['wait', 'warn'], review: ['issues', 'ok'], done: ['okc', 'merged'],
  open: ['issues', 'ok'], closed: ['okc', 'merged'], merged: ['merge', 'merged'], draft: ['dashed', 'idle'],
  success: ['okc', 'ok'], failed: ['xc', 'bad'], running: ['refresh', 'warn'], pending: ['clock', 'idle'],
  canceled: ['slash', 'idle'], manual: ['play', 'idle'], skipped: ['slash', 'idle'], created: ['circle', 'idle'],
};
const gl = (k, spin = false) => { const [i, t] = GL[k] || GL.created; return `<span class="sd-glyph sd-tone-${t}" role="img" aria-label="${k}">${ico(i, spin || k === 'running' ? 'sd-spin' : '')}</span>`; };

/* ── small components ───────────────────────────────────────────────────── */
const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const av = (name) => `<span class="sd-avatar av-${(hash(name) % 6) + 1}" title="${esc(name)}">${esc(String(name).slice(0, 2))}</span>`;
const people = (l) => (l && l.length ? `<span class="sd-avatars">${l.map(av).join('')}</span>` : `<span class="sd-faint">Unassigned</span>`);
const LABEL_CLASS = { auth: 1, be: 5, fe: 2, bug: 4, finance: 3, notifications: 6, infra: 5, i18n: 2, P1: 4, P2: 3, P3: 5 };
const lbl = (n) => `<span class="sd-label"><span class="sd-label-dot lc-${LABEL_CLASS[n] || 1}"></span><span>${esc(n)}</span></span>`;
const labels = (l) => `<span class="sd-labels">${(l || []).map(lbl).join('')}</span>`;
const chip = (text, { icon, on, count } = {}) => `<button type="button" class="sd-chip ${on ? 'sd-chip-on' : ''}">${icon ? ico(icon) : ''}<span class="sd-chip-text">${esc(text)}</span>${count != null ? `<span class="sd-count">${count}</span>` : ''}${ico('down', 'sd-icon-xs')}</button>`;
const btn = (text, { icon, kind = '', sm, aria, disabled } = {}) => `<button type="button" class="sd-btn ${kind ? 'sd-btn-' + kind : ''}" ${aria ? `aria-label="${esc(aria)}"` : ''} ${disabled ? 'disabled' : ''}>${icon ? ico(icon) : ''}${text ? esc(text) : ''}</button>`;
const ibtn = (icon, aria, extra = '') => `<button type="button" class="sd-btn sd-btn-ghost sd-btn-icon ${extra}" aria-label="${esc(aria)}" title="${esc(aria)}">${ico(icon)}</button>`;
const seg = (items, active, aria) => `<div class="sd-seg" role="group" aria-label="${esc(aria)}">${items.map(([k, label, icon]) => `<button type="button" aria-pressed="${k === active}">${icon ? ico(icon) : ''}${esc(label)}</button>`).join('')}</div>`;
const searchBox = (ph, val = '') => `<label class="sd-search">${ico('search')}<input type="search" placeholder="${esc(ph)}" value="${esc(val)}" aria-label="${esc(ph)}"></label>`;
const kbd = (k) => `<span class="sd-kbd">${esc(k)}</span>`;
const tag = (text, tone = '', icon = '') => `<span class="sd-tag ${tone ? 'sd-tag-' + tone : ''}">${icon ? ico(icon) : ''}${esc(text)}</span>`;
const skRows = (n = 6) => Array.from({ length: n }, () => `<div class="sd-sk-row"><span class="sd-skeleton" style="width:14px;height:14px"></span><div><div class="sd-skeleton w1"></div><div class="sd-skeleton w2"></div></div><span class="sd-skeleton"></span></div>`).join('');
const state = ({ icon = 'layers', title, text, actions = '', tone = '' }) => `<div class="sd-state" role="${tone === 'bad' ? 'alert' : 'status'}"><div class="sd-state-icon">${ico(icon)}</div><h2>${esc(title)}</h2>${text ? `<p>${text}</p>` : ''}${actions}</div>`;
const banner = (tone, icon, html, actions = '') => `<div class="sd-banner ${tone ? 'sd-banner-' + tone : ''}" role="${tone === 'bad' ? 'alert' : 'status'}">${ico(icon)}<p>${html}</p>${actions}</div>`;
const chk = (id, retired) => `<a class="sd-chk-link ${retired ? 'sd-id-retired' : ''}" href="#">${esc(id)}</a>`;
const dialog = ({ title, body, foot, wide }) => `<div class="sd-drawer-scrim" style="z-index:80"></div><div style="position:fixed;inset:0;z-index:81;display:grid;place-items:center;pointer-events:none"><div class="sd-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="display:block;pointer-events:auto;${wide ? 'width:min(560px,calc(100% - 32px))' : ''}"><div class="sd-dialog-body"><h2>${esc(title)}</h2>${body}</div><div class="sd-row-end">${foot}</div></div></div>`;
const toast = (tone, text) => `<div class="sd-toasts" role="status"><div class="sd-toast sd-toast-${tone}">${ico(tone === 'ok' ? 'okc' : 'xc')}<p>${text}</p><button type="button" class="sd-btn sd-btn-ghost sd-btn-icon" aria-label="Close">${ico('x')}</button></div></div>`;
