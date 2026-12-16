import type { Register, EngineInterface } from 'claude-code'

const COMMAND = 'seamdeck'

// Claude Code's plugin API has no webview, so the full app cannot be drawn inside it. `/seamdeck` serves the app
// from a local `seamdeck web` (one per session) and opens it in the browser.
const WEB_SCRIPT = [
  'ui=""',
  'for d in "$SEAMDECK_WEB_UI" "$HOME/.local/share/seamdeck/web" "$2/ui/dist"; do [ -n "$d" ] && [ -f "$d/index.html" ] && ui="$d" && break; done',
  '[ -n "$ui" ] || { echo "no built web UI: expected index.html in ~/.local/share/seamdeck/web (or SEAMDECK_WEB_UI)" >&2; exit 3; }',
  'exec "$1/seamdeck" web --ui "$ui" --project "$2"',
].join('\n')
const WEB_URL = /http:\/\/127\.0\.0\.1:\d+\/#\S+/

let web: Promise<string> | undefined
function webUrl($: EngineInterface): Promise<string> {
  web ??= startWeb($).catch(error => {
    web = undefined
    throw error
  })
  return web
}

async function startWeb($: EngineInterface): Promise<string> {
  const root = (await $.process.hookEnv()).CLAUDE_PLUGIN_ROOT
  if (!root) throw new Error('CLAUDE_PLUGIN_ROOT is not set')
  const dir = await $.session.cwd()
  return new Promise<string>((resolve, reject) => {
    // The loop is the child's life: it keeps the server up until the session or the module ends.
    void (async () => {
      let out = ''
      try {
        for await (const piece of $.process.spawn({ argv: ['sh', '-c', WEB_SCRIPT, 'seamdeck', root, dir] })) {
          if (!('text' in piece)) continue
          out += piece.text
          const found = WEB_URL.exec(out)
          if (found) resolve(found[0])
        }
      } catch (error) {
        reject(error)
        return
      }
      reject(new Error(out.trim().split('\n').pop() || 'seamdeck web exited'))
      web = undefined
    })()
  })
}

async function openInBrowser($: EngineInterface, url: string): Promise<boolean> {
  for (const opener of ['xdg-open', 'open']) {
    const run = await $.process.run([opener, url]).catch(() => undefined)
    if (run?.exitCode === 0) return true
  }
  return false
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: COMMAND, description: 'Open Seamdeck in the browser' })
    return next(e)
  })

  // A hook that throws is skipped and the host says "no answer came back"; answer with the reason instead.
  on('command.run', { command: COMMAND }, async $ => {
    try {
      const url = await webUrl($)
      return { text: (await openInBrowser($, url)) ? 'Seamdeck opened in your browser.' : `Open this link in a browser: ${url}` }
    } catch (error) {
      return { text: `Seamdeck could not open: ${error instanceof Error ? error.message : String(error)}` }
    }
  })
}
