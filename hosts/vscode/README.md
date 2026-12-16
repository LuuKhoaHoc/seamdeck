# Seamdeck for VS Code

Open Work and Insight in the Activity Bar or an editor tab. On Windows x64, install the [seamdeck-win32-x64.vsix](https://github.com/luukhoahoc/seamdeck/releases/latest/download/seamdeck-win32-x64.vsix) preview. It launches its bundled `server/seamdeck.exe serve --stdio` for each request. Open a trusted local folder and run **Seamdeck: Diagnostics**. No separate CLI is needed.

## Linux and macOS

1. Install the Seamdeck CLI separately and run `seamdeck serve` in a terminal. Leave it running.
2. Download [seamdeck.vsix](https://github.com/LuuKhoaHoc/seamdeck/releases/latest/download/seamdeck.vsix) and compare its SHA-256 with [SHA256SUMS](https://github.com/LuuKhoaHoc/seamdeck/releases/latest/download/SHA256SUMS). Install it with **Extensions: Install from VSIX...** or `code --install-extension /path/to/seamdeck.vsix`.
3. Open a trusted local folder and select Seamdeck in the Activity Bar. In a multi-root workspace, use **Seamdeck: Switch Project** to select a folder.
4. Use **Seamdeck: Open in Editor** for a tab, **Seamdeck: Open Work** or **Seamdeck: Open Insight** to navigate, and **Seamdeck: Diagnostics** to check the daemon.

The UI is packaged with the extension. Host permissions come from Seamdeck. The generic build uses a local Unix socket. Neither build supports VS Code for the Web or remote workspaces. Cursor, Antigravity IDE, VSCodium, Windsurf and Kiro are compatibility targets, not yet verified. Antigravity Desktop uses a separate integration.

## Build from the Seamdeck source root

Use Node 22, npm and pnpm. Choose a new absolute output path outside the checkout.

```sh
pnpm -C ui install --frozen-lockfile
pnpm -C ui build
npm --prefix hosts/vscode ci --ignore-scripts
npm --prefix hosts/vscode test
build/package-vscode.sh "$HOME/seamdeck.vsix"
```
