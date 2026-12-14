import { expect, test } from 'claude-code/testing'

const READY = JSON.stringify({ result: { ready: true } })

test('/seamdeck connects Seamdeck and opens the native workspace', async ($, on) => {
  const registered: string[] = []
  const calls: string[] = []
  const connected: string[] = []
  let opened = 0

  on('command.register', (_, e) => {
    registered.push(e.name)
    return { value: { command: e.name } }
  })
  on('mcp.call', (_, e) => {
    calls.push(e.tool)
    return { value: { content: [{ type: 'text', text: e.tool === 'seamdeck_open' ? 'Seamdeck is ready' : READY }], isError: false } }
  })
  on('mcp.connect', (_, e) => {
    connected.push(e.server)
    return { value: { isConnected: true, server: `plugin:seamdeck:${e.server}` } }
  })
  on('ui.open', () => {
    opened++
    return { value: { isPlaced: true } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(registered).toEqual(['seamdeck'])

  const result = await $.command.run({
    command: 'seamdeck',
    args: '',
    origin: { kind: 'plugin', name: 'seamdeck' },
    presentation: { isFullscreen: false, columns: 80 },
  })
  expect(result.text).toBe('Seamdeck workspace opened.')
  expect(connected).toEqual(['workspace'])
  expect(calls).toEqual(['seamdeck_open'])
  expect(opened).toBe(1)

  const ui = await $.ui.mount({
    plugin: 'seamdeck',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'seamdeck-workspace',
    props: { title: 'Seamdeck', isFocused: false, bodyColumns: 80, placement: 'full', scroll: { offset: 0, bodyRows: 24 }, view: {} },
  })
  expect((await ui.find({ type: 'Client', key: 'workspace' }))?.type).toBe('Client')
  await ui.unmount()
})

test('the pane reads through core: absolute project for insight, GET urls for the tracker', async ($, on) => {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = []
  const config = {
    connections: [{ id: 'c1', name: 'GitLab', platform: 'gitlab', via: 'cli', host: 'gitlab.example.com', tokenEnv: '' }],
    views: [{ id: 'v1', connId: 'c1', name: 'Team', kind: 'issues', project: 'grp/proj', scope: 'group', who: 'all', members: '', columns: '', team: '', branch: '' }],
    active: null,
    hosts: {},
  }
  const replies: Record<string, unknown> = {
    'app.info': { host: 'claude-code', project: '/work/repo' },
    'work.config.get': config,
    'work.cli': { output: '[]' },
    'insight.read': { topics: [] },
  }
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'plugin:seamdeck:workspace' } }))
  on('mcp.call', (_, e) => {
    const method = String(e.args.method)
    calls.push({ method, params: (e.args.params ?? {}) as Record<string, unknown> })
    return { value: { content: [{ type: 'text', text: JSON.stringify({ result: replies[method] ?? {} }) }], isError: false } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({
    plugin: 'seamdeck',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'seamdeck-workspace',
    props: { title: 'Seamdeck', isFocused: false, bodyColumns: 80, placement: 'full', scroll: { offset: 0, bodyRows: 24 }, view: {} },
  })
  await ui.press({ key: 'nav-insight' })
  await ui.press({ key: 'load-insight' })
  await ui.press({ key: 'nav-issues' })
  await ui.press({ key: 'pick-v1' })
  await ui.press({ key: 'load-list' })

  const insight = calls.find(c => c.method === 'insight.read')
  expect(insight?.params.project).toBe('/work/repo')
  const cli = calls.find(c => c.method === 'work.cli')
  expect(cli?.params).toEqual({ tool: 'glab', args: ['api', '--hostname', 'gitlab.example.com', 'groups/grp%2Fproj/issues?state=opened&per_page=50'] })
  await ui.unmount()
})
