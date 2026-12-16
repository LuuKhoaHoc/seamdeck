import { expect, test, type TestBody } from 'claude-code/testing'

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

const DONE = { isStdoutTruncated: false, isStderrTruncated: false }
const URL = 'http://127.0.0.1:39329/#token=abc&project=/work/repo'

async function setup($: Engine, on: On, open: (argv: readonly string[]) => number) {
  const spawned: string[][] = []
  const ran: string[][] = []
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_ROOT: '/plugin' } }))
  on('process.spawn', async function* (_, e) {
    spawned.push([...e.argv])
    yield { stream: 'stderr', text: `seamdeck web: open ${URL}\n` }
    await new Promise(() => undefined)
  })
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    return { value: { exitCode: open(e.argv), stdout: '', stderr: '', ...DONE } }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/work/repo' }))
  await $.session.start({ cwd: '/work/repo', surface: 'desktop', isInteractive: true })
  return { spawned, ran }
}

const run = ($: Engine) =>
  $.command.run({ command: 'seamdeck', args: '', origin: { kind: 'plugin', name: 'seamdeck' }, presentation: { isFullscreen: false, columns: 80 } })

test('/seamdeck starts `seamdeck web` once and opens it in the browser', async ($, on) => {
  const { spawned, ran } = await setup($, on, () => 0)
  expect((await run($)).text).toBe('Seamdeck opened in your browser.')
  await run($)
  expect(spawned.length).toBe(1)
  expect(spawned[0]?.slice(-2)).toEqual(['/plugin', '/work/repo'])
  expect(ran).toEqual([['xdg-open', URL], ['xdg-open', URL]])
})

test('/seamdeck falls back to `open`, then to printing the link', async ($, on) => {
  const mac = await setup($, on, argv => (argv[0] === 'open' ? 0 : 1))
  expect((await run($)).text).toBe('Seamdeck opened in your browser.')
  expect(mac.ran.map(a => a[0])).toEqual(['xdg-open', 'open'])
})

test('/seamdeck prints the link when no opener works', async ($, on) => {
  await setup($, on, () => 1)
  expect((await run($)).text).toBe(`Open this link in a browser: ${URL}`)
})
