// seamdeck in Codex desktop. `seamdeck serve --codex` injects this file into Codex's renderer over
// CDP (and registers it for every reload). It only draws the entry points Codex has no API for (one
// rail button, one row in the ••• menu, the Fast switch), places the seamdeck page (Work and
// Insight, over Codex's sidebar and main area) and carries messages between the UI and
// `seamdeck serve` through the CDP binding: Codex's CSP blocks fetch to localhost. No business
// logic here (BR-X08).
// Idempotent: a new copy disposes the old one first.
(() => { const boot = () => {
  for (const old of [window.__seamdeckHost, window.__cdxTabs, window.__cdxFast]) if (old && old.dispose) old.dispose();
  const cfg = window.__seamdeckCodex || { features: ['work', 'insight'], locale: 'en' };
  const has = f => cfg.features.includes(f);

  // ── Bridge to seamdeck serve ──────────────────────────────────────────
  const calls = new Map(); let seq = 0;
  window.__seamdeckReply = (id, ok, data) => {
    const c = calls.get(id); if (!c) return; calls.delete(id);
    if (ok) c.res(data);
    else c.rej(data && typeof data === 'object' ? Object.assign(new Error(data.message || data.kind), data) : new Error(String(data)));
  };
  const call = (cmd, args) => new Promise((res, rej) => {
    if (typeof window.__seamdeckBind !== 'function') return rej(new Error('seamdeck serve is not connected'));
    const id = ++seq; calls.set(id, { res, rej });
    window.__seamdeckBind(JSON.stringify({ id, cmd, args: args || {} }));
  });

  // The open project: read again every few seconds while the page is open.
  let project = null; const projectSubs = new Set(); let projectTimer = 0;
  const readProject = async () => {
    const p = await call('codex.project', {}).catch(() => project);
    if (p !== project) { project = p; for (const cb of projectSubs) cb(); }
  };

  // Codex's own language, live (it sets <html lang>); the config value read at injection is the fallback.
  const LOCALE = () => document.documentElement.lang || cfg.locale || 'en';
  const LANG = () => { const l = LOCALE().toLowerCase(); return l.startsWith('vi') ? 'vi' : l.startsWith('zh') ? 'zh' : 'en'; };
  const localeSubs = new Set();
  new MutationObserver(() => { for (const cb of localeSubs) cb(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  const T = k => ({
    en: { seamdeck: 'seamdeck', pin: 'Pin to sidebar', unpin: 'Unpin from sidebar', failed: 'Could not load seamdeck: ' },
    vi: { seamdeck: 'seamdeck', pin: 'Ghim vào thanh bên', unpin: 'Bỏ ghim khỏi thanh bên', failed: 'Không tải được seamdeck: ' },
    zh: { seamdeck: 'seamdeck', pin: '固定到侧边栏', unpin: '从侧边栏取消固定', failed: '无法加载 seamdeck：' },
  })[LANG()][k];

  // One entry for the whole deck: the seamdeck glyph (`sd`, 16 px grid, docs/brand/glyph.svg), as in its own sidebar.
  const KINDS = {
    seamdeck: { icon: '<path d="M1 7A2 2 0 0 1 3 5H7V7H3V9H5A2 2 0 0 1 7 11V13A2 2 0 0 1 5 15H1V13H5V11H3A2 2 0 0 1 1 9Z"/><path fill-rule="evenodd" opacity="0.6" d="M13 1H15V15H11A3 3 0 0 1 8 12V8A3 3 0 0 1 11 5H13ZM13 7V13H11A1 1 0 0 1 10 12V8A1 1 0 0 1 11 7Z"/>' },
  };
  // `panel`: the page sits in the Codex right-panel tab it was opened from, beside that tab's terminal and
  // browser, instead of covering the window. The choice is remembered.
  const SURFACE_KEY = 'seamdeck.surface';
  const state = { seamdeck: false, dockTab: null, panel: (() => { try { return localStorage.getItem(SURFACE_KEY) === 'panel'; } catch { return false; } })() };
  let work = null;   // the page element; kept even when Codex detaches its tab, so the React tree survives
  const surfaceSubs = new Set();
  const btnId = k => 'sd-btn-' + k;
  const $ = id => document.getElementById(id);
  const rail = () => document.querySelector('nav.group\\/sidebar-rail');
  const shellRow = () => document.querySelector('aside.app-shell-left-panel')?.parentElement ?? null;
  const PIN_KEY = 'seamdeck.rail.pinned';
  const pins = () => { try { return JSON.parse(localStorage.getItem(PIN_KEY) || localStorage.getItem('cdx.rail.pinned') || '{}') || {}; } catch { return {}; } };
  // Unset: follow what the old Work / Insights buttons were.
  const pinned = k => { const p = pins(); return typeof p[k] === 'boolean' ? p[k] : !!(p.work || p.insight || p.insights); };
  const setPinned = (k, on) => { localStorage.setItem(PIN_KEY, JSON.stringify({ ...pins(), [k]: on })); ensureButtons(); };
  const exploreMenu = () => [...document.querySelectorAll('[role="dialog"][data-slot="popover-content"]')].find(d => d.querySelector('[data-explore-row="destination"]:not([data-sd])'));

  const css = document.createElement('style');
  css.id = 'sd-host-css';
  css.textContent = `
    #sd-btn-seamdeck.sd-on { color: var(--color-token-text-primary) !important; }
    #sd-btn-seamdeck.sd-on::before { opacity: 1 !important; }
    [data-sd][data-explore-row] .sd-pin-off { opacity: 0; pointer-events: none; }
    [data-sd][data-explore-row]:hover .sd-pin-off, [data-sd][data-explore-row]:focus-within .sd-pin-off { opacity: 1; pointer-events: auto; }
    [data-sd][data-explore-row].sd-on { background: color-mix(in srgb, var(--color-background-secondary-ghost-hover, rgba(255,255,255,0.08)) 50%, transparent); }
    html[data-sd-work] nav.group\\/sidebar-rail button[aria-current="page"] { color: var(--color-token-text-tertiary) !important; }
    html[data-sd-work] nav.group\\/sidebar-rail button[aria-current="page"]:not(:hover)::before { opacity: 0 !important; }
    /* 46: above the hairline ring Codex draws over its main panel (z-index 45), below its menus and dialogs. */
    #sd-work { position: fixed; z-index: 46; overflow: hidden; }
    #sd-work[hidden] { display: none; }
    #sd-work.sd-docked { position: absolute; inset: 0; z-index: 1; }
    #sd-work.sd-docked .sd-app { height: 100%; }
    .sd-load-error { padding: 24px; font: 14px/1.5 var(--default-font-family, sans-serif); color: var(--color-token-text-secondary); }
    #sd-fast svg { width: 14px; height: 14px; flex: none; }
    #sd-fast[aria-pressed="true"] { color: var(--codex-theme-accent-color, #5e6ad2) !important; }
    #sd-fast[aria-pressed="true"] svg path { fill: currentColor; }
    #sd-fast[data-na] { opacity: 0.4; }
    #sd-fast[aria-busy="true"] { opacity: 0.6; }
  `;
  document.head.appendChild(css);

  // Filled on a 16 px grid and drawn at exactly 16 px (Codex sizes rail svgs at 20 px): on the
  // pixel grid it stays crisp, and it matches the ink size of the 24-grid line icons beside it.
  const GLYPH = [['viewBox', '0 0 16 16'], ['fill', 'currentColor'], ['stroke', 'none']];
  // innerHTML only ever gets the constant markup in KINDS above, never page or network text.
  const setIcon = (svg, inner) => {
    if (!svg) return;
    for (const a of ['stroke-width', 'stroke-linecap', 'stroke-linejoin']) svg.removeAttribute(a);
    for (const [a, v] of GLYPH) svg.setAttribute(a, v);
    svg.style.width = svg.style.height = '16px';
    svg.innerHTML = inner;
  };

  // ── Rail buttons (pinned destinations) ────────────────────────────────
  function ensureButtons() {
    ensureMenu();
    ensureLauncher();
    ensureFast();
    const nav = rail();
    if (!nav) return;
    const list = nav.querySelector('[class*="nav-list"]') || nav;
    let after = [...list.children].filter(c => c.tagName === 'BUTTON' && !c.id.startsWith('sd-')).pop();
    if (!after) return;
    for (const k of Object.keys(KINDS)) {
      let btn = $(btnId(k));
      if (!pinned(k)) { btn?.remove(); continue; }
      if (!btn) {
        btn = after.cloneNode(true);
        btn.id = btnId(k); btn.setAttribute('aria-label', T(k)); btn.title = T(k);
        for (const a of ['data-selected', 'aria-current', 'data-sidebar-destination', 'data-slate-sidebar-peek-area', 'aria-expanded', 'aria-controls', 'aria-haspopup', 'data-state']) btn.removeAttribute(a);
        for (const t of btn.querySelectorAll('[class*="tooltip"]')) t.remove();
        setIcon(btn.querySelector('svg'), KINDS[k].icon);
        btn.onclick = e => { e.preventDefault(); e.stopPropagation(); toggle(); };
        after.parentElement.insertBefore(btn, after.nextSibling);
      }
      if (btn.classList.contains('sd-on') !== state[k]) { btn.classList.toggle('sd-on', state[k]); btn.setAttribute('aria-pressed', String(state[k])); }
      after = btn;
    }
  }

  // ── "Open" tiles of the new-tab launcher in Codex's right panel ───────
  // Found by shape, not by label (the labels are translated): a <section> whose heading names a grid
  // of tile buttons, each an icon row over a truncated title. The tile is a copy of Codex's own last
  // one, so it shares its look; Codex's React never sees it, so its click is wired here.
  function ensureLauncher() {
    for (const grid of document.querySelectorAll('section[aria-labelledby] div.grid')) {
      const tiles = [...grid.children].filter(c => c.tagName === 'BUTTON' && c.querySelector('span.truncate') && !c.dataset.sdTile);
      if (!tiles.length || !grid.parentElement.querySelector(':scope > div > h3, :scope > h3')) continue;
      if (grid.querySelector('[data-sd-tile]')) continue;
      const tile = tiles[tiles.length - 1].cloneNode(true);
      tile.dataset.sdTile = ''; tile.removeAttribute('aria-pressed'); tile.title = T('seamdeck');
      tile.querySelector('span.truncate').textContent = T('seamdeck');
      for (const dot of tile.querySelectorAll('span.rounded-full')) dot.remove();   // Codex's "New" badge
      setIcon(tile.querySelector('svg'), KINDS.seamdeck.icon);
      tile.onclick = e => { e.preventDefault(); e.stopPropagation(); setPanel(true); if (!state.seamdeck) openWork(); };
      grid.appendChild(tile);
    }
  }

  // ── ••• menu rows, cloned from Codex's own so they share its look ─────
  function ensureMenu() {
    const menu = exploreMenu();
    if (!menu) return;
    const native = [...menu.querySelectorAll('[data-explore-row="destination"]:not([data-sd])')];
    const tpl = native[0];
    let after = native[native.length - 1];
    if (!tpl || !after) return;
    for (const k of Object.keys(KINDS)) {
      let row = menu.querySelector(`[data-sd="${k}"]`);
      if (!row) {
        row = tpl.cloneNode(true);
        row.dataset.sd = k; row.classList.remove('bg-background-secondary-ghost-hover/50');
        const [go, pinBtn] = row.querySelectorAll('button');
        go.id = 'sd-row-' + k; go.removeAttribute('aria-current'); row.setAttribute('aria-labelledby', go.id);
        const label = go.querySelector('.truncate'); if (label) label.textContent = T(k);
        for (const svg of go.querySelectorAll('[data-leading-icon-slot] svg')) setIcon(svg, KINDS[k].icon);
        while (row.children.length > 2) row.lastElementChild.remove();
        go.onclick = e => { e.preventDefault(); e.stopPropagation(); closeMenu(menu); toggle(); };
        if (pinBtn) {
          pinBtn.removeAttribute('data-state');
          pinBtn.onclick = e => { e.preventDefault(); e.stopPropagation(); setPinned(k, !pinned(k)); };
        }
        row.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !row.contains(document.activeElement)) go.focus({ preventScroll: true }); });
        after.parentElement.insertBefore(row, after.nextSibling);
      }
      paintRow(row, k);
      after = row;
    }
  }
  function paintRow(row, k) {
    const on = pinned(k), pinBtn = row.querySelectorAll('button')[1];
    if (row.classList.contains('sd-on') !== state[k]) row.classList.toggle('sd-on', state[k]);
    if (!pinBtn || pinBtn.dataset.sdPinned === String(on)) return;
    pinBtn.dataset.sdPinned = String(on);
    pinBtn.parentElement.className = 'shrink-0' + (on ? '' : ' sd-pin-off');
    pinBtn.setAttribute('aria-label', T(on ? 'unpin' : 'pin')); pinBtn.title = T(on ? 'unpin' : 'pin');
    const path = pinBtn.querySelector('path');
    if (path) { path.setAttribute('fill', on ? 'currentColor' : 'none'); on ? path.removeAttribute('stroke') : path.setAttribute('stroke', 'currentColor'); }
  }
  const closeMenu = menu => menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));

  // ── Chat box ──────────────────────────────────────────────────────────
  // Codex's chat box: the widest editor outside seamdeck. Text goes in, nothing is sent (BR-X04).
  const composer = () => [...document.querySelectorAll('[contenteditable="true"]')].filter(e => !e.closest('#sd-work') && e.isConnected && e.getClientRects().length)
    .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0] ?? null;
  const addToChat = text => new Promise(res => {
    const wasWork = state.seamdeck && !state.panel;
    if (wasWork) closeWork();   // the full page covers the chat box; the side panel does not
    setTimeout(() => {
      const ed = composer();
      if (!ed) return res(false);
      ed.focus(); document.execCommand('insertText', false, text);
      res(true);
    }, wasWork ? 60 : 0);
  });

  // ── The UI bundle ─────────────────────────────────────────────────────
  const bridge = {
    call, addToChat, locale: LOCALE,
    onLocale: cb => { localeSubs.add(cb); return () => localeSubs.delete(cb); },
    project: () => project,
    onProject: cb => { projectSubs.add(cb); return () => projectSubs.delete(cb); },
    surface: {
      mode: () => (state.panel ? 'panel' : 'page'),
      toggle: () => setPanel(!state.panel),
      onChange: cb => { surfaceSubs.add(cb); return () => surfaceSubs.delete(cb); },
    },
    mermaid: async () => { await call('codex.load', { name: 'mermaid' }); return window.__seamdeckMermaid; },
  };
  async function mount(el) {
    try {
      await call('codex.load', { name: 'ui' });
      await readProject();
      return window.seamdeck.mount(el, bridge);
    } catch (e) {
      const p = document.createElement('p'); p.className = 'sd-load-error'; p.textContent = T('failed') + (e && e.message);
      el.replaceChildren(p);
      return null;
    }
  }
  const watchProject = () => { clearInterval(projectTimer); if (state.seamdeck) projectTimer = setInterval(readProject, 3000); };

  // ── Layout: the page covers Codex's sidebar and main area, below its title bar ──
  let frame = 0, ticker = 0;
  function layout() {
    frame = 0;
    if (!work || !state.seamdeck || work.classList.contains('sd-docked')) return;
    const r = rail()?.getBoundingClientRect();
    const shell = shellRow()?.getBoundingClientRect();
    const top = shell && shell.height ? Math.round(shell.top) : 36;
    const railRight = r && r.width ? Math.round(r.right) : 0;
    const box = [top, 0, 0, railRight].map(n => n + 'px').join(' ');
    if (work.style.inset !== box) work.style.inset = box;
  }
  // A timer, not requestAnimationFrame: frames stop while the window is on another workspace.
  const relayout = () => { if (!frame) frame = setTimeout(layout, 16); };
  const watch = () => { clearInterval(ticker); if (state.seamdeck) ticker = setInterval(relayout, 300); watchProject(); };

  // ── The page ──────────────────────────────────────────────────────────
  let unmountWork = null;
  function paintSurface() {
    // The rail's "current page" dimming only makes sense while the page covers the rail.
    if (state.seamdeck && !state.panel) document.documentElement.dataset.sdWork = ''; else delete document.documentElement.dataset.sdWork;
  }
  // The Codex tab panel on screen, or null while Codex's right panel is closed.
  const visibleTab = () => [...document.querySelectorAll('[role="tabpanel"]')].find(p => p.getClientRects().length) ?? null;
  // Page mode covers Codex from the body. Panel mode sits in the open Codex tab, under its tab strip.
  function place(el) {
    const tab = state.panel ? visibleTab() : null;
    state.dockTab = tab?.id ?? null;
    el.classList.toggle('sd-docked', !!tab);
    (tab ?? document.body).appendChild(el);
    el.style.inset = '';
    layout();
  }
  // Codex's own control that shows its right panel while the panel is closed.
  function showCodexTabs() {
    const button = [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Hiển thị các tab');
    button?.click();
    return !!button;
  }
  // Codex drops a tab's contents when another tab is shown, and closing its panel removes the tab with the page inside.
  // A docked page returns to its own tab when that tab comes back. After the panel closed, the page docks into the next tab shown.
  function keepDocked() {
    if (!work || !state.seamdeck || !state.panel) return;
    const home = state.dockTab && document.getElementById(state.dockTab);
    if (home) { if (!home.contains(work)) home.appendChild(work); return; }
    if (!visibleTab()) state.dockTab = null;
    else if (!state.dockTab) place(work);
  }
  function setPanel(on) {
    if (state.panel === on) return;
    // The right panel is closed: open it so there is a tab to dock into.
    if (on && !visibleTab() && !showCodexTabs()) return;
    state.panel = on; try { localStorage.setItem(SURFACE_KEY, on ? 'panel' : 'page'); } catch {}
    if (work) place(work);
    paintSurface(); layout();
    for (const cb of surfaceSubs) cb();
  }
  async function openWork() {
    state.seamdeck = true; paintSurface();
    const fresh = !work;
    if (fresh) { work = document.createElement('div'); work.id = 'sd-work'; }
    work.hidden = false;
    place(work);
    ensureButtons(); watch();
    if (!fresh) return;   // kept mounted: filters, scroll and the open item survive
    unmountWork = await mount(work);
  }
  function closeWork() {
    state.seamdeck = false; paintSurface();
    if (work) work.hidden = true;
    ensureButtons(); watch();
  }
  const toggle = () => (state.seamdeck ? closeWork() : openWork());
  // Picking one of Codex's own pages leaves seamdeck.
  const onRail = e => {
    const b = e.target instanceof Element ? e.target.closest('button, a') : null;
    if (!state.seamdeck || state.panel || !b || b.id.startsWith('sd-')) return;
    const row = b.closest('[data-explore-row="destination"]');
    if (rail()?.contains(b) && !b.hasAttribute('aria-haspopup')) closeWork();
    else if (row && !row.dataset.sd && b === row.querySelector('button')) closeWork();
  };
  document.addEventListener('click', onRail, true);
  addEventListener('resize', relayout);

  // ── Fast: a per-client switch a local proxy reads (D5; only with --codex-features fast) ──
  const fast = { on: false, known: false, busy: false, error: '', frame: 0, poll: 0 };
  const FAST_MODEL = /^([\w.-]+\/)?cx\/|^gpt-(6|5\.6)/i;
  const footers = () => document.querySelectorAll('[class*="ComposerLayoutFooter"]');
  const pickerOf = f => [...f.querySelectorAll('button[aria-haspopup="menu"]')].find(b => b.id !== 'sd-fast' && b.getAttribute('data-composer-navigation-target') !== 'permissions' && /\S\/\S|^gpt-/i.test(b.innerText.trim()));
  const FT = () => ({
    en: {
      on: 'Fast is on: priority tier, about 1.5x faster, uses more quota. Click to turn off.',
      off: 'Fast is off. Click for the priority tier (about 1.5x faster, uses more quota).',
      na: 'Fast only applies to cx/ models your proxy sends to the Codex backend.', err: 'Could not change Fast: ',
    },
    vi: {
      on: 'Fast đang bật: priority tier, nhanh khoảng 1,5 lần, tốn quota hơn. Bấm để tắt.',
      off: 'Fast đang tắt. Bấm để bật priority tier (nhanh khoảng 1,5 lần, tốn quota hơn).',
      na: 'Fast chỉ áp dụng cho model cx/ mà proxy chuyển tới backend Codex.', err: 'Không đổi được Fast: ',
    },
    zh: {
      on: 'Fast 已开启：优先级层级，约快 1.5 倍，消耗更多配额。点击关闭。',
      off: 'Fast 已关闭。点击开启优先级层级（约快 1.5 倍，消耗更多配额）。',
      na: 'Fast 仅适用于代理转发到 Codex 后端的 cx/ 模型。', err: '无法切换 Fast：',
    },
  })[LANG()];
  function ensureFast() {
    if (!has('fast')) return;
    for (const f of footers()) {
      const p = pickerOf(f);
      if (!p) continue;
      const slot = p.parentElement && p.parentElement.parentElement ? p.parentElement : p;
      let b = f.querySelector('#sd-fast');
      if (!b) {
        const ref = f.querySelector('button[data-composer-navigation-target="permissions"]') || p;
        b = document.createElement('button'); b.type = 'button'; b.id = 'sd-fast';
        b.className = (ref ? ref.className : '') + ' gap-1 px-2';
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        for (const [a, v] of [['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.8'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) svg.setAttribute(a, v);
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M13 2 4.5 13.5H12L11 22l8.5-11.5H12L13 2Z'); svg.appendChild(path);
        const span = document.createElement('span'); span.textContent = 'Fast';
        b.append(svg, span);
        b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); flipFast(); });
        slot.parentElement.insertBefore(b, slot);
      }
      const applicable = FAST_MODEL.test((p.innerText || '').trim().split('\n')[0].trim());
      const on = fast.known && fast.on, t = FT();
      if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
      b.toggleAttribute('data-na', !applicable);
      b.setAttribute('aria-busy', String(fast.busy));
      const title = fast.error ? t.err + fast.error : !applicable ? t.na : on ? t.on : t.off;
      if (b.title !== title) { b.title = title; b.setAttribute('aria-label', title); }
    }
  }
  async function refreshFast() {
    try { const r = await call('codex.fast', {}); fast.on = !!r.on; fast.known = true; fast.error = ''; }
    catch (e) { fast.error = e.message; }
    ensureFast();
  }
  async function flipFast() {
    if (fast.busy) return;
    fast.busy = true; ensureFast();
    try { const r = await call('codex.fast', { on: !fast.on }); fast.on = !!r.on; fast.known = true; fast.error = ''; }
    catch (e) { fast.error = e.message; }
    fast.busy = false; ensureFast();
  }
  if (has('fast')) { fast.poll = setInterval(refreshFast, 15000); addEventListener('focus', refreshFast); setTimeout(refreshFast, 0); }

  let pending = 0;
  const schedule = () => { if (!pending) pending = setTimeout(() => { pending = 0; ensureButtons(); keepDocked(); }, 50); };
  const obs = new MutationObserver(schedule);
  obs.observe(document.documentElement, { childList: true, subtree: true });
  const dispose = () => {
    obs.disconnect(); clearTimeout(pending); clearTimeout(frame); clearInterval(ticker); clearInterval(projectTimer); clearInterval(fast.poll);
    removeEventListener('focus', refreshFast);
    document.removeEventListener('click', onRail, true); removeEventListener('resize', relayout);
    unmountWork?.();
    work?.remove(); css.remove(); $('sd-fast')?.remove();
    delete document.documentElement.dataset.sdWork;
    for (const k of Object.keys(KINDS)) $(btnId(k))?.remove();
    for (const r of document.querySelectorAll('[data-sd][data-explore-row], [data-sd-tile]')) r.remove();
    delete window.__seamdeckHost;
  };
  window.__seamdeckHost = { dispose, toggle };
  ensureButtons();
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
})();
