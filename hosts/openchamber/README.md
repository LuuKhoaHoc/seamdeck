# Seamdeck for OpenChamber

Work and Insight as a panel on OpenChamber's right rail, a full page, and a tab on the phone. The extension uses the local Seamdeck daemon. It does not install or start the daemon; the Seamdeck installer does.

## Use

1. Run `install.sh --host openchamber` (see the main README). It installs the CLI, runs `seamdeck serve` as a user service and unpacks the extension to `~/.local/share/seamdeck/openchamber`. Without the installer, install the CLI and run `seamdeck serve` yourself, and build the folder (below).
2. In OpenChamber open **Settings → Extensions → Add extension** and pick that folder.
3. Approve the dialog. It lists the local service, which connects to the `seamdeck serve` socket, and nothing else.
4. Open a project. The Seamdeck icon appears on the rail; use the extension's page for a full screen.

The project is the one open in OpenChamber. Host permissions (what Seamdeck may write to a tracker) come from Seamdeck: the host id is `openchamber`, so turn writes on with `seamdeck host openchamber --write on`.

## How it works

The panel is a sandboxed iframe: no sockets, no network. Each core command goes `panel → serviceRequest → service/main.js → seamdeck serve (Unix socket)`. The service is a Node process OpenChamber starts on the first request; it sees only PATH, HOME and the temp dir, so it finds the socket from the binding in Settings → Extensions, else `/run/user/<uid>/seamdeck/serve.sock`. Linux and macOS only (no Windows pipe yet).

- **Composer**: "Add to chat" appends to the OpenChamber composer.
- **Clipboard**: copies through OpenChamber, so it lands on the machine you are using even when OpenChamber runs elsewhere.
- **Files and images**: bodies over 60 000 characters go as bytes (up to 64 MiB), which needs OpenChamber 2.10 or newer.
- **Phone**: `panel.mobile` is on; the deck's narrow layout (under 760 px) is what the phone gets. The service runs on the OpenChamber server, so the daemon must run there.

## Build from the Seamdeck source root

Use Node 22 and pnpm. Choose a new absolute output path outside the checkout.

```sh
pnpm -C ui install --frozen-lockfile
pnpm -C ui build
npm --prefix hosts/openchamber test
build/package-openchamber.sh "$HOME/.local/share/seamdeck/openchamber"
```
