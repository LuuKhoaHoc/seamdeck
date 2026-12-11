/* insight.js: Insight screens (topics, topic lenses, check drawer, QC flow, map, errors). */

const attnStrip = (t) => {
  const c = countsOf(t);
  const parts = [];
  if (c.rej) parts.push(`<b>${c.rej}</b> QC rejection${c.rej > 1 ? 's' : ''}`);
  if (c.fail) parts.push(`<b>${c.fail}</b> dev failure${c.fail > 1 ? 's' : ''}`);
  const st = staleOf(t); if (st) parts.push(`<b>${st}</b> need a recheck`);
  const bl = t.open.filter((o) => o.kind === 'blocker' && o.status === 'open').length; if (bl) parts.push(`<b>${bl}</b> blocker on ${t.open.find((o) => o.kind === 'blocker').owner}`);
  return parts.length ? `<div class="sd-banner sd-banner-warn" style="margin-bottom:14px">${ico('warn')}<p>${parts.join(' · ')} <span class="sd-hint">(whole topic, all layers)</span></p>${btn('Show only these', { aria: 'Filter' })}</div>` : '';
};

function topicPage(t, lens, o = {}) {
  const c = countsOf(t);
  const head = t.head || HEAD;
  const PM = { build: { proof: [1], lens: [2], h1: [3], rail: [4] }, review: { lens: [1], h1: [2], h1b: [3], banner: [4] }, verify: { h1: [1], export: [2], unread: [3], rail: [4] }, decide: { h1: [1], h2: [2], h3: [3] } }[lens];
  const nb = (slot) => (o.pins ? (PM[slot] || []).map(pin).join('') : '');
  const H = (slot, ...a) => (o.pins && PM[slot] ? `<div class="wf-pinhost wf-block">${sectionH(...a)}${nb(slot)}</div>` : sectionH(...a));
  const needs = t.checks.filter((x) => !x.retired && overall(x) !== 'ok');
  const ordered = [...t.checks].sort((a, b) => ['rej', 'fail', 'blk', 'nv', 'wait', 'ok', 'ret'].indexOf(overall(a)) - ['rej', 'fail', 'blk', 'nv', 'wait', 'ok', 'ret'].indexOf(overall(b)));
  const open = t.open.filter((x) => x.status === 'open');
  const myLayer = t.checks.filter((x) => x.layer === 'be' || x.retired);
  const openTitle = ['Open items', open.length + ' open' + (t.open.length > open.length ? ' · ' + (t.open.length - open.length) + ' resolved' : '')];
  const openList = `<div class="sd-list-plain">${t.open.map((x) => oiRow(x, { me: lens === 'decide' && x.owner === 'PO' })).join('')}</div>`;
  const rail = {
    openP: H('rail', ...openTitle) + openList,
    open: sectionH(...openTitle) + openList,
    dec: `${sectionH('Decisions', t.decisions.length)}<div class="sd-list-plain">${[...t.decisions].reverse().map((d) => decRow({ ...d, supBy: (t.decisions.find((x) => x.sup === d.id) || {}).id })).join('')}</div>`,
    map: `${sectionH('Map', 2, `<a class="sd-linkbtn" href="#">All diagrams</a>`)}<div class="sd-split-3" style="grid-template-columns:minmax(0,1fr)">${mapThumb(t.slug === 'login-rate-limit' ? 'lockout-flow' : 'export-sequence')}</div>`,
  };
  let main = '', extraBar = '', railHtml = '', banner = '';
  if (lens === 'build') {
    extraBar = `${chip('Layer: be', { icon: 'layers', on: true })}${chip('All statuses')}`;
    main = `${attnStrip(t)}${briefCard(t.brief)}${H('h1', 'Checks for layer be', myLayer.filter((x) => !x.retired).length, `<a class="sd-linkbtn" href="#">Show 2 fe checks</a>`)}${checkTable(ordered.filter((x) => x.layer === 'be' || x.retired), { mode: 'ver', head, cur: o.cur })}`;
    railHtml = rail.openP + rail.dec + rail.map;
  } else if (lens === 'review') {
    banner = `<div class="sd-banner sd-banner-info sd-banner-strip">${ico('mr')}<p>Comparing checks with <b>demo!41</b> head <span class="sd-id">${head}</span>. <b>${staleOf(t)}</b> were verified at an older commit.</p>${btn('Add table to chat', { icon: 'chat' })}${nb('banner')}</div>`;
    main = `${briefCard(t.brief, { open: false })}${H('h1', 'Checks on this MR', t.checks.filter((x) => !x.retired).length, `<span class="sd-hint">Dev and QC verdict, proof, recheck</span>`)}${checkTable(ordered, { mode: 'rev', head, cur: o.cur })}
      <div class="sd-banner" style="margin-top:12px">${ico('info')}<p><b>Which changed files have no check:</b> shown in the Insight block of the MR drawer, one line, from each check's <span class="sd-code-inline">covers</span>.</p><a class="sd-linkbtn" href="#" data-go="mr-drawer/overview">Open</a></div>`;
    railHtml = `${sectionH('New since last review', 2)}<div class="sd-list-plain">${decRow(t.decisions[t.decisions.length - 1])}</div>` + rail.open + rail.map;
  } else if (lens === 'verify') {
    extraBar = `${chip('Environment: UAT', { icon: 'server', on: true })}<span class="sd-toolbar-gap"></span>${btn('Paste QC table', { icon: 'upload' })}<span class="wf-pinhost">${btn('Export for QC', { icon: 'download', kind: 'primary' })}${nb('export')}</span>`;
    main = `${attnStrip(t)}${H('h1', 'Needs a verdict', needs.length, `<span class="sd-hint">Not verified or waiting for QC · rejected first</span>`)}${checkTable(ordered.filter((x) => !x.retired && overall(x) !== 'ok'), { mode: 'ver', head, cur: o.cur })}
      ${sectionH('Already confirmed', t.checks.filter((x) => overall(x) === 'ok').length, '')}${checkTable(ordered.filter((x) => overall(x) === 'ok'), { mode: 'ver', head, cur: o.cur })}
      ${t.unread.length ? `<div class="wf-pinhost wf-block">${sectionH('Receipts that could not be read', t.unread.length)}${nb('unread')}</div><div class="sd-list-plain">${t.unread.map((u) => `<div class="sd-oi"><span class="sd-cs cs-blk">${ico('warn')}</span><div class="sd-oi-text"><span class="sd-code-inline">${esc(u.line)}</span><div class="sd-oi-meta"><a class="sd-chk-link" href="#">${esc(u.where)}</a></div><span class="sd-oi-res">${esc(u.why)}</span></div><span></span></div>`).join('')}</div>` : ''}`;
    railHtml = `${H('rail', 'Environments', 2)}<div class="sd-list-plain"><div class="sd-oi" style="grid-template-columns:20px 1fr auto"><span class="sd-cs">${ico('server')}</span><div class="sd-oi-text"><span>UAT</span><span class="sd-id">uat.example.com</span></div><span class="sd-hint">account: ask QC lead</span></div><div class="sd-oi" style="grid-template-columns:20px 1fr auto"><span class="sd-cs">${ico('server')}</span><div class="sd-oi-text"><span>Staging</span><span class="sd-id">stg.example.com</span></div><span></span></div></div>
      ${sectionH('Where receipts come from')}<div class="sd-list-plain"><div class="sd-oi" style="grid-template-columns:20px 1fr auto"><span class="sd-cs cs-ok">${ico('okc')}</span><span>GitLab notes on demo#12</span><span class="sd-tag sd-tag-ok">on</span></div><div class="sd-oi" style="grid-template-columns:20px 1fr auto"><span class="sd-cs">${ico('circle')}</span><span class="sd-muted">Lark Base, Sheet, Notion, CI</span><span class="sd-tag sd-tag-dash">P3</span></div></div>` + rail.open;
  } else {
    const mine = t.open.filter((x) => x.owner === 'PO' || x.owner === 'BE');
    extraBar = `${chip('Owner: me (PO)', { icon: 'user', on: true })}`;
    const done = t.open.filter((x) => x.status !== 'open');
    main = `${H('h1', 'Waiting on you', open.length, `<span class="sd-hint">Answering one unblocks ${open.reduce((a, x) => a + (x.blocks || []).length, 0)} checks</span>`)}<div class="sd-list-plain">${open.map((x) => oiRow(x, { me: x.owner === 'BE' })).join('')}</div>${done.length ? `${sectionH('Resolved', done.length)}<div class="sd-list-plain">${done.map((x) => oiRow(x, {})).join('')}</div>` : ''}
      ${H('h2', 'Decisions', t.decisions.length, btn('Record a decision', { icon: 'plus' }))}<div class="sd-list-plain">${[...t.decisions].reverse().map((d) => decRow({ ...d, supBy: (t.decisions.find((x) => x.sup === d.id) || {}).id })).join('')}</div>
      ${H('h3', 'Coverage by layer')}<div class="sd-ct" style="overflow:auto"><table class="sd-dt"><thead><tr><th>Layer</th><th class="sd-r">Confirmed</th><th class="sd-r">Waiting</th><th class="sd-r">Rejected / failed</th><th class="sd-r">Not verified</th></tr></thead><tbody>${['be', 'fe', 'qc', 'data'].map((l) => { const cs_ = t.checks.filter((x) => x.layer === l && !x.retired); const n = (k) => cs_.filter((x) => k.includes(overall(x))).length; return `<tr><td><span class="sd-tag">${l}</span></td><td class="sd-r">${n(['ok'])}</td><td class="sd-r">${n(['wait'])}</td><td class="sd-r">${n(['rej', 'fail'])}</td><td class="sd-r">${n(['nv', 'blk'])}</td></tr>`; }).join('')}</tbody></table></div>`;
    railHtml = `${sectionH('Brief')}${briefCard(t.brief, { open: false }).replace('sd-card"', 'sd-card" style="margin:0"')}` + rail.map;
  }
  return app({
    nav: 'topics', write: o.write !== false, crumbs: crumb('Insight', 'Topics', esc(t.id)), banner: banner + (o.banner || ''), overlay: o.overlay || '',
    topRight: o.paused ? `<span class="sd-live is-paused" role="status">${ico('warn', 'sd-icon-xs')}Paused</span>` : `<span class="sd-live" role="status">${ico('refresh', 'sd-icon-xs')}Live<span class="sd-hide-narrow sd-hint">· updated ${esc(t.liveAgo || '2 s')} ago</span></span>`,
    main: `${topicHead(t)}<div style="padding:12px 20px 4px;display:grid;gap:8px"><div class="wf-pinhost wf-block">${prog(c)}${nb('proof')}</div>${legend(c, o.filter)}</div>${lensBar(lens, extraBar, nb('lens'))}<div class="sd-cols"><div class="sd-col-main">${main}</div><aside class="sd-rail">${railHtml}</aside></div>`,
  });
}

/* ── topics list ──────────────────────────────────────────────────────── */
function topicRow(t) {
  if (t.broken) return `<tr><td>${tag('BD', 'bad')}</td><td colspan="5"><div class="sd-dt-cell"><span class="sd-tone-bad">broken-draft/insight.json cannot be read</span><span class="sd-muted">Expected value at line 7, column 1. Other topics are not affected.</span></div></td><td class="sd-r">${btn('Open file', { icon: 'ext' })}</td></tr>`;
  const c = countsOf(t); const st = staleOf(t);
  const total = c.ok + c.wait + c.rej + c.blk + c.fail + c.nv;
  const bl = (t.open || []).filter((o) => o.kind === 'blocker' && o.status === 'open').length;
  return `<tr><td><span class="sd-tag">${esc(t.id)}</span></td>
    <td><div class="sd-dt-cell"><span>${esc(t.title)}</span><span class="sd-muted">${t.refs.map(esc).join(' · ') || 'no refs'} · ${esc(t.updated)}</span></div></td>
    <td><div style="display:grid;gap:4px;min-width:140px"><div class="sd-prog sd-prog-sm" style="width:100%">${LEG.filter(([k]) => c[k] > 0).map(([k]) => `<i class="p-${k}" style="--n:${c[k]}"></i>`).join('')}</div><span class="sd-muted" style="font-size:11.5px">${c.ok} of ${total} confirmed</span></div></td>
    <td class="sd-hide-narrow">${c.rej + c.fail ? tag(`${c.rej + c.fail} failing`, 'bad', 'xc') : '<span class="sd-faint">0</span>'}</td>
    <td class="sd-hide-narrow">${st ? tag(`${st} recheck`, 'warn', 'refresh') : '<span class="sd-faint">0</span>'}</td>
    <td class="sd-hide-narrow">${bl ? tag(`${bl} blocker`, 'warn', 'lock') : '<span class="sd-faint">0</span>'}</td>
    <td class="sd-r">${ibtn('chat', 'Add to chat')}</td></tr>`;
}
function topicsList(rows, o = {}) {
  return `<div class="sd-pagehead"><div><h2>Topics</h2><p>One topic per piece of work. The agent writes <span class="sd-code-inline">docs/insights/&lt;topic&gt;/insight.json</span>; this panel reads it and adds what QC reported on GitLab.</p></div>${searchBox('Filter topics')}${btn('Export all', { icon: 'download' })}</div>
   <div class="sd-toolbar" style="padding-left:20px">${chip('All layers')}${chip('Any status')}${chip('Has refs')}<span class="sd-toolbar-gap"></span><span class="sd-hint">${o.count || '6 topics'} · sorted by attention</span></div>
   <div class="sd-pad" style="padding-top:12px">${o.banner || ''}${rows}</div>`;
}
const tableWrap = (inner) => `<div class="sd-ct" style="overflow:auto"><table class="sd-dt"><thead><tr><th>ID</th><th>Topic</th><th>Proof</th><th class="sd-hide-narrow">Failing</th><th class="sd-hide-narrow">Recheck</th><th class="sd-hide-narrow">Blockers</th><th></th></tr></thead><tbody>${inner}</tbody></table></div>`;

SCREENS.push({
  id: 'topics', group: 'insight', title: 'Topics', icon: 'shield', refs: ['BR-I04', 'BR-N12', 'BR-Q02', 'AC-X01'],
  intro: 'Entry to Insight. One row per topic, sorted by what needs a person first (rejected, failing, stale, blocked). A broken file shows as its own row and never takes the list down.',
  states: [
    { k: 'default', label: 'Default', notes: ['Proof bar is the 6-state check summary (same glyph set as the check table). Colour is never the only signal: each state has its own shape.', 'Sort puts QC rejections and dev failures first, then stale, then blockers. A topic with nothing to do sinks.', 'Broken JSON gets a row of its own with the parser message (BR-I04). Other topics keep working.', 'The chat icon puts the topic summary into the composer, unsent (BR-X04).'],
      html: () => app({ nav: 'topics', crumbs: crumb('Insight', 'Topics'), main: topicsList(tableWrap(topicRow(TOPICS.RL) + topicRow(EXTRA_TOPICS[0]) + topicRow(TOPICS.EX) + topicRow(EXTRA_TOPICS[1]) + topicRow(TOPICS.DG) + topicRow(TOPICS.BD))) }) },
    { k: 'loading', label: 'Loading', notes: ['Skeleton rows keep the table width, so nothing jumps when data arrives.'],
      html: () => app({ nav: 'topics', crumbs: crumb('Insight', 'Topics'), main: topicsList(`<div class="sd-ct">${skRows(6)}</div>`, { count: 'reading docs/insights…' }) }) },
    { k: 'empty', label: 'Empty', notes: ['First visit in a repo without insights. Offers the one next step: have an agent write one, using the bundled skill. No fake sample data.'],
      html: () => app({ nav: 'topics', crumbs: crumb('Insight', 'Topics'), main: state({ icon: 'shield', title: 'No insights in this project yet', text: 'Ask your agent to write one. It saves <span class="sd-code-inline">docs/insights/&lt;topic&gt;/insight.json</span> and it appears here within 5 seconds.', actions: `<div class="wf-line">${btn('Add skill prompt to chat', { icon: 'chat', kind: 'primary' })}${btn('How the format works', { icon: 'book' })}</div>` }) }) },
    { k: 'legacy', label: 'Legacy format', notes: ['Old <code>testcases/*.json</code> still opens (BR-N12): one check per requirement, worst case wins, every blockedReason becomes a blocker with owner "unknown". Display only. The file is never rewritten.'],
      html: () => app({ nav: 'topics', crumbs: crumb('Insight', 'Topics'), main: topicsList(`${banner('info', 'info', '<b>2 topics use the old test case format.</b> Shown as checks, read only. Ask your agent to migrate them to <span class="sd-code-inline">insight.json</span>.', btn('Copy migrate prompt', { icon: 'copy' }))}<div style="height:12px"></div>${tableWrap(topicRow(EXTRA_TOPICS[0]) + topicRow(EXTRA_TOPICS[1]))}`, { count: '2 topics' }) }) },
    { k: 'error', label: 'Core error', notes: ['Hard failure only when the core cannot be reached or the version does not match (BR-X02). Everything else degrades per file.'],
      html: () => app({ nav: 'topics', crumbs: crumb('Insight', 'Topics'), main: state({ icon: 'warn', tone: 'bad', title: 'Cannot read this project', text: 'The seamdeck core did not answer. Is <span class="sd-code-inline">seamdeck serve</span> running?', actions: `<div class="wf-line">${btn('Retry', { icon: 'retry', kind: 'primary' })}${btn('Copy diagnostics', { icon: 'copy' })}</div>` }) }) },
  ],
});

/* ── topic: four lenses + states ───────────────────────────────────────── */
const lensNotes = {
  build: ['The proof bar is the whole topic at a glance. Legend items are filters, so a click on "QC rejected" narrows the table.', 'Lens bar: the same data seen by role. Build is for the dev who is about to code. The default lens is remembered per user, not per topic.', 'Checks are filtered to <b>your layer</b> (be here) with a count of what is hidden. One click widens it. Retired checks stay listed so their ID stays reserved (BR-Q01).', 'Rail shows only what blocks you: open items with owner and which checks they hold up. Decisions show what is superseded, never edited (BR-N07).'],
  review: ['Review lens is also what appears in the MR drawer (BR-N09). Same data, compared with the MR head, not the checkout.', 'Dev verdicts made at an older commit get <b>Recheck</b> (BR-N08, BR-Q10). Never a silent pass.', 'Layer and How columns are dropped here. The reviewer wants verdict, proof and what changed, not the test recipe.', 'Add table to chat produces the "Before | After" AC table for the MR description (BR-N11).'],
  verify: ['Verify is the QC lens. Table starts with what still needs a verdict, rejected first. Confirmed checks collapse below.', 'Export for QC gives a Markdown or CSV table with fixed columns ID, Check, Layer, How, Dev, Dev evidence, QC, QC evidence (BR-Q08). QC fills it in anywhere and pastes it back to the MR.', 'Receipts that could not be read are listed with the exact line and the reason, never dropped (BR-Q05).', 'Environments show name and URL only. Accounts live where the team keeps them (BR-I12, DI-2).'],
  decide: ['Decide is for BA and PO. First thing on screen: open items owned by you and how many checks each one unblocks.', 'Decisions are append-only. Changing one means recording a new one that replaces it (BR-N07).', 'Coverage here is by layer, derived only from existing fields. A scope-item to check mapping would need a schema field that does not exist yet (open question for An).'],
};
SCREENS.push({
  id: 'topic', group: 'insight', title: 'Topic (4 lenses)', icon: 'layers', refs: ['BR-N01..N12', 'BR-Q01..Q11', 'AC-N', 'AC-Q'],
  intro: 'One topic page, five blocks (Brief, Checks, Open items, Decisions, Map), four lenses by role. Check state shows two verdicts side by side and never merges them: dev/agent says <i>self</i>, QC says <i>qc</i> (BR-Q03).',
  a11y: ['State glyphs differ in <b>shape</b> (dashed, half, filled tick, filled cross, dash, outlined cross) and carry an accessible name, so they survive colour blindness.', 'Check table is a real table role with a header row; rows are not nested buttons. Row actions open the drawer with Enter.', 'Lens control is a tablist; arrow keys move between lenses.'],
  states: [
    { k: 'build', label: 'Build', refs: ['BR-N02', 'BR-N05'], notes: lensNotes.build, html: () => topicPage(TOPICS.RL, 'build', { pins: true }) },
    { k: 'review', label: 'Review', refs: ['BR-N08', 'BR-N09', 'BR-N11'], notes: lensNotes.review, html: () => topicPage(TOPICS.EX, 'review', { pins: true }) },
    { k: 'verify', label: 'Verify', refs: ['BR-Q05', 'BR-Q08'], notes: lensNotes.verify, html: () => topicPage(TOPICS.RL, 'verify', { pins: true }) },
    { k: 'decide', label: 'Decide', refs: ['BR-N06', 'BR-N07'], notes: lensNotes.decide, html: () => topicPage(TOPICS.RL, 'decide', { pins: true }) },
    { k: 'filtered', sep: true, label: 'Filtered', notes: ['Clicking a legend item filters the table to that state and shows the active filter as a chip with a clear button. Filter lives in the URL, so it can be shared.'],
      html: () => topicPage(TOPICS.RL, 'verify', { filter: 'rej' }) },
    { k: 'loading', label: 'Loading', notes: ['Head and lens bar render at once from the topic id. Only the data blocks show skeletons.'],
      html: () => app({ nav: 'topics', crumbs: crumb('Insight', 'Topics', 'RL'), main: `<div class="sd-thead"><div class="sd-thead-main"><div class="sd-skeleton" style="width:60px;height:18px;margin-bottom:10px"></div><div class="sd-skeleton" style="width:46%;height:22px"></div></div></div><div style="padding:16px 20px"><div class="sd-skeleton" style="height:8px"></div></div>${lensBar('build')}<div class="sd-pad" style="padding-top:12px"><div class="sd-ct">${skRows(6)}</div></div>` }) },
    { k: 'new', label: 'No checks yet', notes: ['A topic the agent has only briefed. Brief is shown, Checks says what is missing and why that matters (BR-N02: every requirement needs at least one check).'],
      html: () => app({ nav: 'topics', crumbs: crumb('Insight', 'Topics', 'DG'), main: `${topicHead({ ...TOPICS.DG, title: 'Weekly email digest', head: HEAD })}${lensBar('build')}<div class="sd-cols"><div class="sd-col-main">${briefCard({ goal: 'Send each user a weekly email digest of unread notifications.', actors: ['end user'], in_scope: ['Weekly schedule'], out_of_scope: ['Push notifications'], sources: [] })}${sectionH('Checks', 0)}${state({ icon: 'shieldok', title: 'Nothing is claimed yet', text: 'A topic without checks proves nothing. Ask the agent to add one check per acceptance criterion.', actions: btn('Add request to chat', { icon: 'chat' }) })}</div><aside class="sd-rail">${sectionH('Open items', 1)}<div class="sd-list-plain">${oiRow({ id: 'OI-01', kind: 'risk', owner: 'BE', text: 'Email provider rate limit may throttle the Monday batch.', status: 'open', blocks: [] })}</div></aside></div>` }) },
    { k: 'noncode', label: 'Non-code topic', refs: ['02 §5.3'], notes: ['Same five blocks for payroll, research, HR. A check reads "Total salary for November matches the timesheet to 0 đồng". Evidence is the reconciliation file.', 'No git commit, so staleness compares <b>checked_at</b> with the date the source changed. The chip says "Source changed", not "Recheck".'],
      html: () => { const t = { ...EXTRA_TOPICS[0], head: '—', harness: 'hermes', title: 'Payroll v2 reconciliation', brief: { goal: 'November payroll matches the timesheet export.', actors: ['payroll accountant'], in_scope: ['Gross, tax, net'], out_of_scope: ['Bonus run'], sources: ['example.com/payroll/nov'] }, open: [{ id: 'OI-01', kind: 'question', owner: 'PO', text: 'Is overtime paid on the 150% or 200% rate on public holidays?', status: 'open', blocks: ['CHK-PV-03'] }], decisions: [], unread: [], checks: [
        { id: 'CHK-PV-01', text: 'Total gross for November equals the timesheet to 0 đồng.', layer: 'data', how: 'reconcile with timesheet.xlsx', self: 'pass', by: ['agent', 'hermes'], commit: '', when: 'Dec 2', ev: 1, qc: { v: 'pass', by: 'thao', at: '1d ago', src: 'sheet' } },
        { id: 'CHK-PV-02', text: 'Personal income tax withheld matches the tax table for every employee.', layer: 'data', how: 'recompute with table 2026', self: 'pass', by: ['human', 'thao'], commit: '', when: 'Dec 3', ev: 1 },
        { id: 'CHK-PV-03', text: 'Holiday overtime is paid at the agreed rate.', layer: 'data', how: 'reconcile', self: 'nv', blockedBy: 'OI-01' }] };
        return topicPage(t, 'verify').replace(/9b8c7d6|3f2a9c1/g, '—'); } },
    { k: 'readonly', label: 'Read-only host', notes: ['Insight never writes to files from the panel by default (BR-X: panel reads). Read-only only hides destructive and write actions: delete, record decision. Nothing else changes.'],
      html: () => topicPage(TOPICS.RL, 'decide', { write: false }) },
    { k: 'agent-decision', sep: true, label: 'Agent wrote a decision', isNew: true, refs: ['04 §3.1', 'BR-C04', 'BR-N07', 'AC-I09'],
      notes: ['D-03 was written by an agent through <code>seamdeck.record_decision</code>. The row names who (bot icon, <b>agent · claude-code</b>, session), when (clock time and how long ago) and where it came from (links). None of it hides behind a hover.', 'D-02 stays in the list, struck through, tagged <b>Superseded by D-03</b>. A decision is never edited or removed (BR-N07); D-03 carries <b>replaces D-02</b>. Same pattern one level down: D-02 replaced D-01.', 'A human decision looks the same except for the icon and the name: user icon and a role (PO) instead of bot and harness.', 'The highlight is a soft accent wash that fades to nothing in 2.4 s, once, then stays off. The <b>New</b> tag stays until the next refresh, so the cue is never motion or colour alone. With reduced motion there is no fade, only the tag. Click the state tab again to replay.', 'The page re-reads <span class="sd-code-inline">docs/insights/</span> about every 4 s (AC-I09 allows 5 s) and replaces only the rows that changed, so scroll position, open drawer and filters stay put. Header says <b>Live · updated 3 s ago</b>.'],
      html: () => topicPage(TOPIC_RL_LIVE, 'decide') },
    { k: 'agent-check', label: 'Agent updated a check', isNew: true, refs: ['04 §3.1', 'BR-S02', 'BR-S03', 'BR-N03', 'AC-I09'],
      notes: ['CHK-RL-04 went from <b>Dev failed</b> to <b>Agent passed</b> after the agent called <code>seamdeck.record_check</code>. The Dev cell now says who in words and icon (bot, \"Agent passed\"), and the row carries <b>Updated by claude-code · 12 s ago</b> until the next refresh.', 'The glyph is the half-filled \"waiting for QC\" shape, not the green tick. An agent pass is a self verdict. Green appears only when QC confirms (BR-Q03, BR-S03).', 'The tool refuses <code>pass</code> or <code>fail</code> without evidence and a commit (BR-N03, BR-S02), so every agent verdict arrives with a proof link (2 here) and a commit equal to HEAD, which is why there is no Recheck chip.', 'The QC cell reads <b>Awaiting QC</b> because verdicts from QC never come from the file and no tool can write them.', 'The proof bar and legend counts move in place (Dev failed 1 → 0, Waiting for QC 1 → 2). No bar animation: only the row that changed is highlighted, once.'],
      html: () => topicPage(TOPIC_RL_LIVE, 'build') },
    { k: 'live-paused', label: 'Live paused', isNew: true, refs: ['AC-I09'],
      notes: ['If <span class="sd-code-inline">docs/insights/</span> cannot be read (repo moved, disk, permissions) the header changes from Live to <b>Paused</b> and a banner says what is shown: the last good read, with its age. The table stays; nothing is blanked.', 'It retries every 4 s on its own. <b>Retry now</b> is for impatience, not a required step. When a read succeeds the header returns to Live and the banner goes.'],
      html: () => topicPage(TOPIC_RL_LIVE, 'build', { paused: true, banner: banner('warn', 'warn', '<b>Live updates paused.</b> seamdeck cannot read <span class="sd-code-inline">docs/insights/</span>. Showing what was read 38 s ago. Trying again every 4 s.', btn('Retry now', { icon: 'retry' })) }) },
  ],
});

/* ── check drawer ───────────────────────────────────────────────────────── */
function checkDrawer(c, t, o = {}) {
  const st = overall(c);
  const q = c.qc;
  const head = t.head || HEAD;
  const timeline = [];
  const agentSide = c.by && c.by[0] === 'agent';
  if (q) timeline.push(`<li>${cs(q.v === 'pass' ? 'ok' : q.v === 'fail' ? 'rej' : 'blk')}<div><span><b>${{ pass: 'QC confirmed', fail: 'QC rejected', blocked: "QC could not verify" }[q.v]}</b> <span class="wf-line" style="gap:6px;display:inline-flex">by <span class="wf-by">${ico('user', 'sd-icon-xs')}${esc(q.by)}</span> <span class="sd-muted">· ${esc(q.at)}</span></span></span><div class="sd-hint">${esc(q.src)}${q.commit ? ' · at ' + esc(q.commit) : ''}${q.note ? '<br>' + esc(q.note) : ''}</div>${q.url ? `<a class="sd-ev" href="#">${ico('link')}${esc(q.url)}</a>` : ''}</div></li>`);
  if (c.self !== 'nv') timeline.push(`<li>${cs(c.self === 'pass' ? 'wait' : 'fail')}<div><span class="wf-line" style="gap:6px"><b>${agentSide ? 'Agent' : 'Dev'} ${c.self === 'pass' ? 'passed' : 'failed'}</b> <span>by</span> ${by(c)}${c.by && c.by[2] ? `<span class="sd-id">session ${esc(c.by[2])}</span>` : ''} <span class="sd-muted">· ${esc(c.when)}</span></span><div class="sd-hint">${c.tool ? `via seamdeck.${c.tool} · ` : ''}at <span class="sd-id">${esc(c.commit)}</span>${c.commit !== head ? ` · HEAD is <span class="sd-id">${head}</span>` : ''}</div>${c.commit !== head ? `<div>${stale('Recheck dev verdict')}</div>` : ''}${c.ev ? Array.from({ length: c.ev }, (_, k) => `<a class="sd-ev" href="#">${ico('link')}evidence ${c.ev > 1 ? k + 1 : ''}</a>`).join(' ') : ''}</div></li>`);
  const blockers = t.open.filter((x) => (x.blocks || []).includes(c.id));
  return `<div class="sd-drawer-scrim"></div><aside class="sd-drawer" role="dialog" aria-label="Check ${esc(c.id)}">
   <div class="sd-drawer-head"><span class="sd-key">${esc(c.id)}</span>${ibtn('up', 'Previous check')}${ibtn('down', 'Next check')}${ibtn('copy', 'Copy ID')}${ibtn('x', 'Close')}</div>
   <div class="sd-drawer-body"><div class="sd-drawer-inner">
    <div class="wf-line" style="margin-bottom:8px">${c.retired ? '<span class="sd-tag">Retired</span>' : cs(st, true)}<b style="font-size:13px">${c.retired ? 'Retired, ID stays reserved' : { ok: 'Confirmed by QC', wait: (agentSide ? 'Agent passed' : 'Dev passed') + ', waiting for QC', rej: 'QC rejected', blk: "QC could not verify", fail: (agentSide ? 'Agent check failed' : 'Dev check failed'), nv: 'Not verified' }[st]}</b></div>
    <h2 class="sd-drawer-title">${esc(c.text)}</h2>
    <dl class="sd-props"><dt>Layer</dt><dd><span class="sd-tag">${esc(c.layer)}</span></dd><dt>How</dt><dd>${esc(c.how)}</dd><dt>Automated</dt><dd>${c.auto ? `<span class="sd-code-inline">${esc(c.auto)}</span>${btn('', { icon: 'copy', aria: 'Copy path', kind: 'ghost' })}` : '<span class="sd-faint">None, checked by hand</span>'}</dd>
     <dt>Self check</dt><dd>${c.self === 'nv' ? '<span class="sd-faint">Nobody has run it</span>' : `<span class="sd-who-line">${ico(agentSide ? 'bot' : 'user', 'sd-icon-xs')}<b>${agentSide ? 'Agent' : 'Dev'} ${c.self === 'pass' ? 'passed' : 'failed'}</b><span class="sd-muted">${esc(c.by[1])}${c.by[2] ? ' · session ' + esc(c.by[2]) : ''} · ${esc(c.commit)}</span></span>`}</dd><dt>QC</dt><dd>${q ? `<span class="sd-who-line">${ico('shieldok', 'sd-icon-xs')}<b>${{ pass: 'QC confirmed', fail: 'QC rejected', blocked: "QC could not verify" }[q.v]}</b><span class="sd-muted">@${esc(q.by)} · ${esc(q.at)}</span></span>` : `<span class="sd-who-line sd-muted">${ico('shieldok', 'sd-icon-xs')}${c.self === 'pass' ? 'Waiting for QC. Nobody has confirmed this yet.' : 'Not asked yet'}</span>`}</dd><dt>Covers</dt><dd>${c.covers && c.covers.length ? c.covers.map((x) => `<span class="sd-code-inline">${esc(x)}</span>`).join('') : '<span class="sd-unknown">' + ico('help') + 'Unknown, not "everything"</span>'}</dd></dl>
    ${(t.unread || []).filter((u) => u.line.startsWith(c.id)).length ? `<div class="sd-banner" style="margin-bottom:14px">${ico('warn')}<p><b>${(t.unread || []).filter((u) => u.line.startsWith(c.id)).length} receipt for this check could not be read</b> and is not counted. See the Verify lens.</p></div>` : ''}
    ${blockers.length ? `<div class="sd-banner sd-banner-warn" style="margin-bottom:14px">${ico('lock')}<p><b>${esc(blockers[0].id)}</b> ${esc(blockers[0].text)} Owner <b>${esc(blockers[0].owner)}</b>.</p></div>` : ''}
    <div class="sd-section"><div class="sd-section-head"><span>History of this check</span><span class="sd-hint">newest receipt wins · older ones stay on GitLab</span></div><ol class="sd-tl-list">${timeline.join('') || '<li><span class="sd-faint">Nothing recorded yet.</span></li>'}</ol></div>
    <div class="sd-section"><div class="sd-section-head"><span>Evidence</span></div>${c.ev || (q && q.url) ? `<div class="sd-list-plain"><div class="sd-oi" style="grid-template-columns:20px 1fr auto"><span class="sd-cs">${ico('link')}</span><div class="sd-oi-text"><a href="#">example.com/evidence/${esc(c.id.toLowerCase())}.png</a><span class="sd-oi-res">dev · link only, not loaded here (BR-Q07)</span></div>${ibtn('ext', 'Open')}</div></div>` : `<p class="sd-hint">No evidence link.</p>`}</div>
    ${o.rawComment ? `<div class="sd-section"><div class="sd-section-head"><span>QC receipt as written</span></div><pre class="sd-code">CHK-RL-03: fail https://…/uploads/screenshot-lockout.png  Timer stays at 15:00 after reload.</pre></div>` : ''}
   </div></div>
   <div class="sd-drawer-foot">${btn('Add to chat', { icon: 'chat' })}${btn('Open in issue', { icon: 'ext' })}<span class="sd-toolbar-gap"></span>${o.write === false ? '' : btn('Retire check', { icon: 'trash', kind: 'ghost' })}</div></aside>`;
}
SCREENS.push({
  id: 'check', group: 'insight', title: 'Check detail', icon: 'shieldok', refs: ['BR-Q01', 'BR-Q03', 'BR-Q06', 'BR-Q07', 'BR-N03'],
  intro: 'A drawer over the topic. It is the one place the two verdicts, who made them, at which commit and the raw receipt line are shown together.',
  states: [
    { k: 'rejected', label: 'QC rejected', notes: ['Title is the check sentence. Everything else is secondary. State sits above it, big, with its name in words.', 'History lists each receipt newest first. Dev and QC never overwrite each other (BR-Q03). Insight never changes the dev verdict because QC disagreed.', '"Recheck" is per side: the dev verdict was made at an older commit than HEAD.', 'Raw receipt shown as written so a QC can see why the parser read it that way.'],
      html: () => topicPage(TOPICS.RL, 'verify', { cur: 'CHK-RL-03', overlay: checkDrawer(TOPICS.RL.checks[2], TOPICS.RL, { rawComment: true }) }) },
    { k: 'blocked', label: 'Blocked', notes: ['QC may say "blocked", dev may not (BR-N05). A dev check that cannot run is <i>not verified</i> and points at the open item holding it.', 'Covers unknown is written as unknown, never blank: blank would read as "covers everything".'],
      html: () => topicPage(TOPICS.RL, 'verify', { cur: TOPICS.RL.checks[5].id, overlay: checkDrawer(TOPICS.RL.checks[5], TOPICS.RL) }) },
    { k: 'confirmed', label: 'Confirmed', isChanged: true, html: () => topicPage(TOPICS.RL, 'verify', { cur: TOPICS.RL.checks[0].id, overlay: checkDrawer(TOPICS.RL.checks[0], TOPICS.RL) }), notes: ['Automated check shows the test path with a copy button. CI re-running it is what keeps it fresh.', 'Changed in this round: the drawer names both verdicts in words and icon. <b>Agent passed</b> (bot) and <b>QC confirmed</b> (shield) are different statements by different parties, and the first never turns into the second.'] },
    { k: 'agent-wrote', label: 'Agent self-check', isNew: true, refs: ['04 §3.1', 'BR-S03', 'BR-Q03'],
      notes: ['Two rows under the title answer \"who said this?\" before anyone reads the history: <b>Self check</b> (bot, Agent passed, harness, session, commit) and <b>QC</b> (shield, Waiting for QC). The difference is in words and icons, not in an extra colour.', 'History shows the agent entry with its session, the tool it used (<code>seamdeck.record_check</code>), the commit and both evidence links.', 'Status line above the title says \"Agent passed, waiting for QC\". It never says Confirmed: only a QC receipt can.'],
      html: () => topicPage(TOPIC_RL_LIVE, 'build', { cur: 'CHK-RL-04', overlay: checkDrawer(TOPIC_RL_LIVE.checks[3], TOPIC_RL_LIVE) }) },
    { k: 'retired', label: 'Retired', notes: ['Retired checks stay in the list, struck through, so the ID is never reused (BR-Q01).'], html: () => topicPage(TOPICS.RL, 'build', { cur: TOPICS.RL.checks[6].id, overlay: checkDrawer(TOPICS.RL.checks[6], TOPICS.RL) }) },
  ],
});
