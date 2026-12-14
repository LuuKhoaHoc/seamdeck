import type { ClientModule, JsonValue } from 'claude-code'

type View = {
  id: string
  connId: string
  name: string
  kind: 'issues' | 'mrs' | 'pipelines'
  project: string
  scope: string
  who: string
  members: string
  columns: string
  team: string
  branch: string
}
type Connection = { id: string; name: string; platform: string; via: string; host: string; tokenEnv: string }
type WorkConfig = { connections: Connection[]; views: View[]; active: string | null; hosts: Record<string, { write?: boolean; insightDelete?: boolean }> }
type Topic = { file: string; insight: { topic: string; refs: string[]; brief: { goal: string }; checks: Array<{ id: string; status: string; text: string }> } }
type IssueRow = { key: string; title: string; state: string; url: string; labels?: string[] }
type MrRow = { key: string; title: string; state: string; url: string; source?: string; target?: string }
type Result = { status?: 'loading' | 'ready' | 'error'; message?: string; requestId?: number; result?: JsonValue }
type Params = { [key: string]: JsonValue }
type State = { route: 'home' | 'issues' | 'mrs' | 'pipelines' | 'insight' | 'ship'; requestId: number; loading: boolean; config?: WorkConfig; topics?: Topic[]; issues?: IssueRow[]; mrs?: MrRow[]; selected?: string; ref?: string; output?: string; error?: string }

const first = <T,>(x: T[] | undefined): T | undefined => x?.[0]
// Filters ride in the URL, never in `-f` fields: `-f` turns a read into a POST, which core refuses
// (read-only host) and which would create tickets once write is on.
const hostArgs = (conn: Connection): string[] => (conn.host ? ['--hostname', conn.host] : [])
const gitlabPath = (view: View, kind: string): string => `${view.scope === 'group' ? 'groups' : 'projects'}/${encodeURIComponent(view.project)}/${kind}`
const issueArgs = (view: View, conn: Connection): string[] => {
  if (conn.platform === 'github') return ['api', ...hostArgs(conn), view.project ? `repos/${view.project}/issues?state=open&per_page=50` : 'issues?filter=assigned&state=open&per_page=50']
  const mine = view.who === 'mine' ? '&scope=assigned_to_me' : ''
  return ['api', ...hostArgs(conn), `${gitlabPath(view, 'issues')}?state=opened&per_page=50${mine}`]
}
const mrArgs = (view: View, conn: Connection): string[] => {
  if (conn.platform === 'github') return ['api', ...hostArgs(conn), `repos/${view.project}/pulls?state=open&per_page=50`]
  return ['api', ...hostArgs(conn), `${gitlabPath(view, 'merge_requests')}?state=opened&per_page=50`]
}
const rows = (text: string): Record<string, unknown>[] => {
  const data = JSON.parse(text) as unknown
  if (Array.isArray(data)) return data as Record<string, unknown>[]
  if (data && typeof data === 'object' && 'items' in data && Array.isArray(data.items)) return data.items as Record<string, unknown>[]
  return []
}
const issue = (raw: Record<string, unknown>, platform: string): IssueRow => ({
  key: `${platform === 'github' ? '#' + String(raw.number ?? '') : '#' + String(raw.iid ?? '')}`,
  title: String(raw.title ?? '(untitled)'),
  state: String(raw.state ?? 'unknown'),
  url: String(raw.html_url ?? raw.web_url ?? ''),
  labels: Array.isArray(raw.labels) ? raw.labels.map(x => typeof x === 'string' ? x : String((x as { name?: unknown }).name ?? '')) : [],
})
const mr = (raw: Record<string, unknown>, platform: string): MrRow => ({
  key: `!${String(raw.number ?? raw.iid ?? '')}`,
  title: String(raw.title ?? '(untitled)'),
  state: String(raw.state ?? raw.detailed_merge_status ?? 'unknown'),
  url: String(raw.html_url ?? raw.web_url ?? ''),
  source: String((raw.head as { ref?: unknown } | undefined)?.ref ?? raw.source_branch ?? ''),
  target: String((raw.base as { ref?: unknown } | undefined)?.ref ?? raw.target_branch ?? ''),
})

export const Workspace: ClientModule<JsonValue, State> = (props, surface) => {
  const { Box, Text, Button, Input, Link } = surface.elements
  const incoming = props && typeof props === 'object' && !Array.isArray(props) ? props as Result : {}
  let state = surface.state
  if (!state) {
    state = { route: 'home', requestId: 0, loading: true }
    surface.setState(state)
    surface.post({ type: 'rpc', method: 'work.config.get', requestId: 0 })
  }
  const config = state.config
  const views = config?.views ?? []
  const selectedView = views.find(v => v.id === state!.selected) ?? first(views)
  if (incoming.requestId === state.requestId && incoming.result !== undefined && state.loading) {
    const next = { ...state, loading: false, config: state.route === 'home' ? incoming.result as WorkConfig : state.config }
    if (state.route === 'insight') next.topics = (incoming.result as { topics?: Topic[] }).topics ?? []
    if (state.route === 'issues') {
      const output = incoming.result && typeof incoming.result === 'object' && 'output' in incoming.result ? incoming.result.output : ''
      next.issues = typeof output === 'string' && selectedView ? rows(output).map(item => issue(item, config?.connections.find(c => c.id === selectedView.connId)?.platform ?? '')) : []
    }
    if (state.route === 'mrs') {
      const output = incoming.result && typeof incoming.result === 'object' && 'output' in incoming.result ? incoming.result.output : ''
      next.mrs = typeof output === 'string' && selectedView ? rows(output).map(item => mr(item, config?.connections.find(c => c.id === selectedView.connId)?.platform ?? '')) : []
    }
    if (state.route === 'ship') next.output = (incoming.result as { text?: string }).text ?? JSON.stringify(incoming.result)
    surface.setState(next)
    state = next
  } else if (incoming.requestId === state.requestId && incoming.status === 'error' && state.loading) {
    state = { ...state, loading: false, error: incoming.message ?? 'Request failed' }
    surface.setState(state)
  }
  const request = (method: string, params: Params = {}, route = state!.route) => {
    const requestId = state!.requestId + 1
    surface.setState({ ...state!, route, requestId, loading: true, error: undefined, output: undefined })
    surface.post({ type: 'rpc', method, params, requestId })
  }
  const go = (route: State['route']) => surface.setState({ ...state!, route, loading: false, error: undefined, output: undefined })
  const conn = selectedView ? config?.connections.find(c => c.id === selectedView.connId) : undefined
  const title = (s: string) => <Box><Text bold>{s}</Text></Box>
  const navButton = (label: string, route: State['route'], scope = 'nav') => <Button key={`${scope}-${route}`} label={label} onPress={() => go(route)} />
  const header = <Box flexDirection="column"><Box gap={1}><Text bold>Seamdeck</Text>{navButton('Home', 'home')}{navButton('Issues', 'issues')}{navButton('MRs', 'mrs')}{navButton('Pipelines', 'pipelines')}{navButton('Insight', 'insight')}{navButton('Ship', 'ship')}</Box><Text dimColor>Host: Claude Code · project: session workspace</Text></Box>
  const loading = <Text dimColor>{state.loading ? 'Loading…' : ''}</Text>
  const error = state.error ? <Text color="red">{state.error}</Text> : null
  const reload = <Button key="refresh" label="Refresh" onPress={() => {
    if (state!.route === 'insight') request('insight.read', {})
    else request('work.config.get', {}, 'home')
  }} />
  let body = <Box flexDirection="column" gap={1}>{title('Workspace')}{views.length ? views.map(v => <Button key={`view-${v.id}`} label={`${v.kind}: ${v.name}`} onPress={() => surface.setState({ ...state!, selected: v.id, route: v.kind })} />) : <Text dimColor>No saved work views. Configure connections and views in Seamdeck settings.</Text>}{navButton('Open Insight topics', 'insight', 'home')}{navButton('Prepare ship prompt', 'ship', 'home')}</Box>

  if (state.route === 'issues' || state.route === 'mrs' || state.route === 'pipelines') {
    const kind = state.route
    body = <Box flexDirection="column" gap={1}>{title(`${kind === 'issues' ? 'Issues' : kind === 'mrs' ? 'Merge requests' : 'Pipelines'} · ${selectedView?.name ?? 'Choose a saved view'}`)}{views.filter(v => v.kind === kind).map(v => <Button key={`pick-${v.id}`} label={v.name} onPress={() => surface.setState({ ...state!, selected: v.id })} />)}{conn ? <Button key="load-list" label="Load latest" onPress={() => {
      const v = selectedView!
      const c = conn
      if (c.platform === 'linear') {
        surface.setState({ ...state!, error: 'Linear views open in the full Seamdeck app, not in this pane yet.' })
        return
      }
      if (kind === 'issues') request('work.cli', { tool: c.platform === 'github' ? 'gh' : 'glab', args: issueArgs(v, c) }, 'issues')
      else if (kind === 'mrs') request('work.cli', { tool: c.platform === 'github' ? 'gh' : 'glab', args: mrArgs(v, c) }, 'mrs')
      else request('work.config.get', {}, 'pipelines')
    }} /> : <Text dimColor>Choose a saved {kind} view to load data.</Text>}{loading}{error}{(state.issues ?? []).map(x => <Box key={`issue-${x.key}`} flexDirection="column">{x.url ? <Link key={`open-${x.key}`} href={x.url} label={`${x.key} · ${x.title}`} /> : <Text key={`open-${x.key}`}>{`${x.key} · ${x.title}`}</Text>}<Text dimColor>{x.state} · {(x.labels ?? []).slice(0, 4).join(', ')}</Text></Box>)}{(state.mrs ?? []).map(x => <Box key={`mr-${x.key}`} flexDirection="column">{x.url ? <Link key={`open-${x.key}`} href={x.url} label={`${x.key} · ${x.title}`} /> : <Text key={`open-${x.key}`}>{`${x.key} · ${x.title}`}</Text>}<Text dimColor>{x.state} · {x.source} → {x.target}</Text></Box>)}{!state.loading && kind === 'pipelines' && <Text dimColor>Pipeline lists are not available in this native pane yet.</Text>}</Box>
  }

  if (state.route === 'insight') {
    body = <Box flexDirection="column" gap={1}>{title('Insight topics')}{loading}{error}{(state.topics ?? []).map(t => <Box key={`topic-${t.insight.topic}`} flexDirection="column"><Text bold>{t.insight.topic} · {t.insight.brief.goal}</Text><Text dimColor>{t.insight.checks.length} checks · refs: {t.insight.refs.join(', ') || 'none'}</Text><Button key={`gate-${t.insight.topic}`} label={`Gate ${t.insight.topic}`} onPress={() => request('insight.gate', { topic: t.insight.topic }, 'ship')} /></Box>)}<Button key="load-insight" label="Load topics" onPress={() => request('insight.read', {}, 'insight')} /></Box>
  }

  if (state.route === 'ship') {
    body = <Box flexDirection="column" gap={1}>{title('Ship issue')}{error}<Text dimColor>Build a verified ship prompt or run the gate for the current topic.</Text><Input key="ship-ref" placeholder="Issue ref, e.g. repo#12 or !42" value={state.ref ?? ''} onInput={value => surface.setState({ ...state!, ref: value })} onSubmit={value => surface.setState({ ...state!, ref: value })} /><Button key="make-prompt" label="Generate ship prompt" onPress={() => state!.ref && request('insight.shipPrompt', { ref: state!.ref }, 'ship')} /><Button key="run-gate" label="Run full gate" onPress={() => request('insight.gate', { mode: 'full' }, 'ship')} />{loading}{state.output && <Text>{state.output}</Text>}</Box>
  }

  return <Box flexDirection="column" gap={1} width="100%">{header}{reload}{body}</Box>
}
