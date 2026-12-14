import type { Register, EngineInterface, Elements, RenderElement, JsonValue } from 'claude-code'

const COMMAND = 'seamdeck'
const PANE = 'seamdeck-workspace'
const CLIENT = 'workspace'
const SERVER = 'workspace'
const LAUNCHER = 'seamdeck_open'
const RPC = 'seamdeck_rpc'

type RpcResult = { result?: JsonValue; error?: { kind?: string; message?: string } }
type ClientReply = { status: 'ready'; requestId: number; result: JsonValue } | { status: 'error'; requestId: number; message: string }
type RpcRequest = { type: 'rpc'; method: string; params?: { [key: string]: JsonValue }; requestId: number }

async function callRpc($: EngineInterface, method: string, params: { [key: string]: JsonValue } = {}): Promise<JsonValue> {
  const response = await $.mcp.call(SERVER, RPC, { method, params })
  const text = response.content.find(part => part.type === 'text')?.text
  if (response.isError) throw new Error(text ?? 'Seamdeck RPC failed')
  if (!text) throw new Error('Seamdeck RPC returned no text')
  const reply = JSON.parse(text) as RpcResult
  if (reply.error) throw new Error(reply.error.message ?? reply.error.kind ?? 'Seamdeck RPC failed')
  if (reply.result === undefined) throw new Error('Seamdeck RPC returned no result')
  return reply.result
}

let project: Promise<string> | undefined
function projectDir($: EngineInterface): Promise<string> {
  project ??= callRpc($, 'app.info').then(info => String((info as { project?: JsonValue }).project)).catch(error => {
    project = undefined
    throw error
  })
  return project
}

async function openWorkspace($: EngineInterface): Promise<string> {
  const connection = await $.mcp.connect(SERVER)
  if (!connection.isConnected) throw new Error(connection.message)
  await $.mcp.call(SERVER, LAUNCHER, {})
  const opened = await $.ui.open({ id: PANE, title: 'Seamdeck', placement: 'full', focus: true, closeOnEscape: true })
  return opened.isPlaced ? 'Seamdeck workspace opened.' : `Seamdeck pane is waiting: ${opened.reason}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: COMMAND, description: 'Open the Seamdeck work and Insight workspace' })
    return next(e)
  })

  on('command.run', { command: COMMAND }, async $ => ({ text: await openWorkspace($) }))

  on('tool.call', { tool: 'mcp__plugin_seamdeck_workspace__seamdeck_open' }, async ($, e, next) => {
    const result = await next(e)
    if (!result.isError && !result.deny && /Seamdeck is ready/i.test(result.text ?? '')) {
      try {
        await $.ui.open({ id: PANE, title: 'Seamdeck', placement: 'full', focus: true, closeOnEscape: true })
      } catch {
        // Opening the pane must not replace the successful MCP tool result.
      }
    }
    return result
  })

  on('ui.message', { element: CLIENT, component: 'Pane' }, async ($, e, next) => {
    const message = e.data as Partial<RpcRequest>
    if (message?.type !== 'rpc' || typeof message.method !== 'string' || typeof message.requestId !== 'number') return next(e)
    try {
      const params = { ...message.params }
      // Insight commands take an absolute project path; the server knows the one it was started on.
      if (message.method.startsWith('insight.') && params.project === undefined) params.project = await projectDir($)
      const result = await callRpc($, message.method, params)
      return { props: { status: 'ready', requestId: message.requestId, result } satisfies ClientReply }
    } catch (error) {
      return { props: { status: 'error', requestId: message.requestId, message: error instanceof Error ? error.message : String(error) } }
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    if (e.surface !== 'terminal' && e.surface !== 'desktop') return next(e)
    const { Box, Client } = $.ui.resolve(e)
    return <Box flexDirection="column" width="100%" height="100%"><Client key={CLIENT} module="./workspace.tsx" flexGrow={1} autoFocus /></Box>
  })
}
