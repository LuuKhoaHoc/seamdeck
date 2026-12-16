# Seamdeck for OpenChamber

Work and Insight as a panel on OpenChamber's right rail, a full page, and a tab on the phone. Choose the package for the machine running the OpenChamber server.

## Windows x64 (preview)

Choose **Settings → Extensions → Add extension**, select [seamdeck-openchamber-win32-x64.zip](https://github.com/luukhoahoc/seamdeck/releases/latest/download/seamdeck-openchamber-win32-x64.zip), approve the local service and open a project. No CLI installation or socket binding is required. The service starts its bundled `service/server/seamdeck.exe serve --stdio` per request. The ZIP does not register an MCP server with your agent.

## Linux and macOS

1. Run `install.sh --host openchamber` (see the main README). It installs the CLI, runs `seamdeck serve` as a user service and unpacks the extension to `~/.local/share/seamdeck/openchamber`. Without the installer, install the CLI and run `seamdeck serve` yourself, and build the folder (below).
2. In OpenChamber open **Settings → Extensions → Add extension** and pick that folder.
3. Approve the dialog. It lists the local service, which connects to the `seamdeck serve` socket, and nothing else.
4. Open a project. The Seamdeck icon appears on the rail; use the extension's page for a full screen.

The project is the one open in OpenChamber. Host permissions (what Seamdeck may write to a tracker) come from Seamdeck: the host id is `openchamber`, so turn writes on with `seamdeck host openchamber --write on`.

## How it works

The panel is a sandboxed iframe: no sockets, no network. On Unix each core command goes `panel → serviceRequest → service/main.js → seamdeck serve (Unix socket)`. The service is a Node process OpenChamber starts on the first request; it sees only PATH, HOME and the temp dir, so it finds the socket from the binding in Settings → Extensions, else `/run/user/<uid>/seamdeck/serve.sock`.

- **Composer**: "Add to chat" appends to the OpenChamber composer.
- **Clipboard**: copies through OpenChamber, so it lands on the machine you are using even when OpenChamber runs elsewhere.
- **Files and images**: bodies over 60 000 characters go as bytes (up to 64 MiB), which needs OpenChamber 2.10 or newer.
- **Phone**: `panel.mobile` is on; the deck's narrow layout (under 760 px) is what the phone gets. The service runs on the OpenChamber server, so use the package for that server.

## Build from the Seamdeck source root

Use Node 22 and pnpm. Choose a new absolute output path outside the checkout.

```sh
pnpm -C ui install --frozen-lockfile
pnpm -C ui build
npm --prefix hosts/openchamber test
build/package-openchamber.sh "$HOME/.local/share/seamdeck/openchamber"
# Windows x64 package (assemble on Unix using the matching Windows executable):
build/package-openchamber.sh "$HOME/openchamber-win" /path/to/seamdeck.exe
(cd "$HOME/openchamber-win" && zip -qr -X "$HOME/seamdeck-openchamber-win32-x64.zip" .)
```
