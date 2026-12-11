/* viewer.js: registry + chrome. Screens are data; this file is the only place that touches the DOM. */
const GROUPS = [
  ['overview', 'Overview'], ['shell', 'Shell and first run'], ['work', 'Work'], ['insight', 'Insight'],
  ['settings', 'Settings'], ['hosts', 'Hosts'], ['system', 'System'],
];
const S = { screen: null, state: null, narrow: false, notes: false, theme: 'dark', index: true, full: true };
const $ = (s, r = document) => r.querySelector(s);
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('sd-wf-' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('sd-wf-' + k, JSON.stringify(v)); } catch {} } };

function parseHash() {
  const [, id, st] = location.hash.split('/');
  const scr = SCREENS.find((s) => s.id === id) || SCREENS[0];
  const stt = scr.states.find((x) => x.k === st) || scr.states[0];
  return [scr, stt];
}
const go = (id, st) => { location.hash = `#/${id}${st ? '/' + st : ''}`; };

const deltaOf = (sc) => (sc.isNew ? 'new' : sc.isChanged || sc.states.some((x) => x.isNew || x.isChanged) ? 'changed' : '');
function renderIndex() {
  const cur = S.screen.id;
  $('.wf-index').innerHTML = GROUPS.map(([g, label]) => {
    const items = SCREENS.filter((s) => s.group === g);
    if (!items.length) return '';
    return `<div class="wf-gl">${label}</div>${items.map((s) => `<a class="wf-it" href="#/${s.id}" ${s.id === cur ? 'aria-current="page"' : ''}>${ico(s.icon || 'file')}<span class="sd-ellipsis">${esc(s.title)}</span>${deltaOf(s) ? `<span class="wf-chg wf-chg-${deltaOf(s)}" title="${deltaOf(s) === 'new' ? 'New in this round' : 'Changed in this round'}" aria-label="${deltaOf(s)}">${deltaOf(s)}</span>` : ''}</a>`).join('')}`;
  }).join('');
}

function renderTop() {
  const sc = S.screen;
  const states = sc.states.length > 1 ? `<div class="sd-seg" role="group" aria-label="State">${sc.states.map((x) => `${x.sep ? '<span class="sd-toolbar-sep"></span>' : ''}<button type="button" data-st="${x.k}" aria-pressed="${x.k === S.state.k}">${esc(x.label)}${x.isNew ? '<i class="wf-dot" title="New state in this round"></i>' : x.isChanged ? '<i class="wf-dot is-chg" title="Changed in this round"></i>' : ''}</button>`).join('')}</div>` : '';
  const width = sc.doc ? '' : `<div class="sd-seg" role="group" aria-label="Width"><button type="button" data-w="d" aria-pressed="${!S.narrow}">${ico('host')}Desktop</button><button type="button" data-w="n" aria-pressed="${S.narrow}">${ico('menu')}Narrow</button></div>`;
  $('.wf-top').innerHTML = `${ibtn('list', 'Toggle index', 'wf-toggle-index')}<h1>${esc(sc.title)}</h1>${sc.refs ? `<span class="sd-hide-narrow">${sc.refs.map((r) => `<span class="wf-ref">${esc(r)}</span>`).join('')}</span>` : ''}
   <span class="wf-top-gap"></span><div class="wf-tools">${width}
   <div class="sd-seg" role="group" aria-label="Theme"><button type="button" data-th="dark" aria-pressed="${S.theme === 'dark'}" aria-label="Dark">${ico('moon')}</button><button type="button" data-th="light" aria-pressed="${S.theme === 'light'}" aria-label="Light">${ico('sun')}</button></div>
   ${sc.doc ? '' : `<button type="button" class="sd-chip ${S.full ? 'sd-chip-on' : ''}" data-full aria-pressed="${S.full}">${ico('max')}Full page</button>`}<button type="button" class="sd-chip ${S.notes ? 'sd-chip-on' : ''}" data-notes aria-pressed="${S.notes}">${ico('note')}Notes</button></div>${states ? `<div class="wf-states">${states}</div>` : ''}`;
}

function renderCanvas() {
  const sc = S.screen, st = S.state;
  const nar = (S.narrow || st.narrow) && !sc.doc;
  const size = st.size || sc.size;
  const w = nar ? 400 : size ? size[0] : sc.doc ? 1120 : 1360;
  const h = sc.doc ? 'auto' : nar ? 820 : size ? size[1] : 820;
  const body = typeof st.html === 'function' ? st.html() : st.html;
  const cv = $('.wf-canvas');
  cv.classList.toggle('wf-notes-on', S.notes);
  cv.innerHTML = `<div class="wf-cap" style="--wf-capw:${w}px"><strong>${esc(sc.title)}</strong>${sc.states.length > 1 ? `<span>${esc(st.label)}</span>` : ''}<span class="sd-toolbar-gap"></span><span>${sc.doc ? '' : w + (S.full ? ' × full height' : ' × ' + h)}</span></div>
   <div class="wf-frame ${nar ? 'wf-narrow' : ''} ${sc.doc ? 'wf-docframe' : ''} ${S.full && !sc.doc && !st.fixed ? 'wf-full' : ''}" style="--fw:${w}px;--fh:${h === 'auto' ? 'auto' : h + 'px'};--wf-capw:${w}px">${sc.doc ? `<div class="wf-doc">${body}</div>` : body}</div>
   ${st.foot ? `<div class="wf-foot" style="--wf-capw:${w}px">${st.foot}</div>` : ''}`;
  fit();
  renderNotes();
  // pins numbering check: highlight notes without a pin in the DOM
  const have = new Set([...cv.querySelectorAll('.wf-pin')].map((p) => p.dataset.n));
  document.querySelectorAll('.wf-notes li[data-n]').forEach((li) => li.classList.toggle('is-nopin', !have.has(li.dataset.n)));
}

function renderNotes() {
  const sc = S.screen, st = S.state;
  const pane = $('.wf-notes');
  pane.hidden = !S.notes;
  if (!S.notes) return;
  const all = [...(sc.notes || []), ...(st.notes || [])];
  const refs = [...new Set([...(sc.refs || []), ...(st.refs || [])])];
  const dl = st.isNew || (sc.isNew && !sc.states.some((x) => x.isNew)) ? '<div class="wf-delta is-new"><b>New in this round.</b> Not in the previous wireframe. Check it at both widths.</div>' : st.isChanged || sc.isChanged ? '<div class="wf-delta"><b>Changed in this round.</b> See the notes marked as changed below.</div>' : '';
  pane.innerHTML = `<h2>${esc(sc.title)}</h2>${dl}${sc.intro ? `<p>${sc.intro}</p>` : ''}${st.intro ? `<h3>${esc(st.label)}</h3><p>${st.intro}</p>` : ''}
   ${all.length ? `<h3>Design notes</h3><ol>${all.map((n, i) => `<li data-n="${i + 1}"><b>${i + 1}</b><span>${n}</span></li>`).join('')}</ol>` : ''}
   ${st.a11y ? `<h3>Accessibility</h3><ul>${st.a11y.map((x) => `<li>${x}</li>`).join('')}</ul>` : sc.a11y ? `<h3>Accessibility</h3><ul>${sc.a11y.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
   ${refs.length ? `<h3>Spec</h3><div>${refs.map((r) => `<span class="wf-ref">${esc(r)}</span>`).join('')}</div>` : ''}`;
}

function fit() {
  const cv = $('.wf-canvas'), fr = $('.wf-frame');
  if (!fr) return;
  const w = parseFloat(fr.style.getPropertyValue('--fw'));
  const avail = cv.clientWidth - 40;
  fr.style.setProperty('--z', Math.max(0.4, Math.min(1, avail / w)).toFixed(3));
}

function render() {
  [S.screen, S.state] = parseHash();
  document.documentElement.dataset.theme = S.theme;
  document.title = `${S.screen.title} · seamdeck wireframes`;
  $('.wf-body').dataset.index = S.index ? 'open' : 'closed';
  renderIndex(); renderTop(); renderCanvas();
}

function bind() {
  window.addEventListener('hashchange', () => { $('.wf-canvas').scrollTop = 0; render(); });
  window.addEventListener('resize', fit);
  document.addEventListener('click', (e) => {
    const scrim = e.target.closest('.sd-scrim');
    if (scrim) { scrim.closest('.sd-app').dataset.nav = 'closed'; return; }
    const t = e.target.closest('button,a');
    if (!t) return;
    const navItem = t.closest('.sd-side');
    if (navItem && t.closest('.wf-frame')) { const app = t.closest('.sd-app'); e.preventDefault(); if (app && S.narrow) app.dataset.nav = 'closed'; return; }
    if (t.dataset.go) {
      e.preventDefault(); const [a, b2] = t.dataset.go.split('/');
      if (t.dataset.w2) { S.narrow = t.dataset.w2 === 'n'; store.set('narrow', S.narrow); }
      const before = location.hash; go(a, b2); if (location.hash === before) render();
    }
    else if (t.dataset.st) go(S.screen.id, t.dataset.st);
    else if (t.dataset.w) { S.narrow = t.dataset.w === 'n'; store.set('narrow', S.narrow); render(); }
    else if (t.dataset.th) { S.theme = t.dataset.th; store.set('theme', S.theme); render(); }
    else if ('full' in t.dataset) { S.full = !S.full; store.set('full', S.full); render(); }
    else if (t.dataset.lens && t.closest('.wf-frame') && S.screen.states.some((x) => x.k === t.dataset.lens)) go(S.screen.id, t.dataset.lens);
    else if ('notes' in t.dataset) { S.notes = !S.notes; store.set('notes', S.notes); render(); }
    else if (t.classList.contains('wf-toggle-index')) { S.index = !S.index; store.set('index', S.index); render(); }
    else if (t.classList.contains('sd-menu-btn') && t.closest('.sd-app')) {
      const app = t.closest('.sd-app'); app.dataset.nav = app.dataset.nav === 'open' ? 'closed' : 'open';
    }
    else if (t.hasAttribute('aria-expanded') && t.closest('.wf-frame')) {
      const open = t.getAttribute('aria-expanded') !== 'true';
      t.setAttribute('aria-expanded', String(open));
      if (t.classList.contains('sd-group')) {
        for (let n = t.nextElementSibling; n && !n.classList.contains('sd-group'); n = n.nextElementSibling) n.toggleAttribute('hidden', !open);
      } else { const p = t.nextElementSibling; if (p && p.hasAttribute('hidden') !== !open) p.toggleAttribute('hidden', !open); }
      if (t.classList.contains('sd-ac-show')) t.textContent = (open ? 'Hide' : 'Show') + ' config';
    }
    else if (t.closest('.wf-frame') && t.tagName === 'A') e.preventDefault();
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea') || e.metaKey || e.ctrlKey) return;
    const i = SCREENS.indexOf(S.screen);
    if (e.key === 'j' && SCREENS[i + 1]) go(SCREENS[i + 1].id);
    else if (e.key === 'k' && SCREENS[i - 1]) go(SCREENS[i - 1].id);
    else if (e.key === 'n') { S.notes = !S.notes; store.set('notes', S.notes); render(); }
    else if (e.key === 't') { S.theme = S.theme === 'dark' ? 'light' : 'dark'; store.set('theme', S.theme); render(); }
    else if (e.key === 'w' && !S.screen.doc) { S.narrow = !S.narrow; store.set('narrow', S.narrow); render(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const k = S.screen.states.findIndex((x) => x.k === S.state.k) + (e.key === 'ArrowRight' ? 1 : -1);
      if (S.screen.states[k]) go(S.screen.id, S.screen.states[k].k);
    }
  });
}

function boot() {
  Object.assign(S, { theme: store.get('theme', 'dark'), narrow: store.get('narrow', false), notes: store.get('notes', true), index: store.get('index', true), full: store.get('full', true) });
  document.body.className = 'wf';
  document.body.innerHTML = `<header class="wf-top"></header><div class="wf-body"><nav class="wf-index" aria-label="Screens"></nav><main class="wf-canvas"></main><aside class="wf-notes" aria-label="Notes"></aside></div>`;
  bind();
  render();
}
