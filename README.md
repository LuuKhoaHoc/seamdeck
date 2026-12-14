# seamdeck

[![CI](https://github.com/LuuKhoaHoc/seamdeck/actions/workflows/ci.yml/badge.svg)](https://github.com/LuuKhoaHoc/seamdeck/actions/workflows/ci.yml) [![PyPI](https://img.shields.io/pypi/v/seamdeck)](https://pypi.org/project/seamdeck/) [![npm](https://img.shields.io/npm/v/seamdeck)](https://www.npmjs.com/package/seamdeck)

One deck for the work around your coding agent: the tickets and merge requests it is working on, what was decided and verified, and whether it may say "done". It lives inside the harness you already use (Codex, Hermes, Antigravity, Claude Desktop, Claude Code, T3 Code, DeepSeek Harness) and in a browser tab. It is **not** a new harness: it never spawns, schedules or stops agents.

| Module | What it does |
|---|---|
| **Work** | Issues, merge requests and pipelines from GitLab, GitHub and Linear. Read-only until you turn write on for a host. |
| **Insight** | Per-topic `docs/insights/<topic>/insight.json` in your repo: Brief, Checks (`CHK-<TOPIC>-NN`), Open items, Decisions, and the code map. QC verdicts come back as GitLab comments. |
| **Agent context** | An MCP server any agent can call: `seamdeck_map`, `seamdeck_context`, `seamdeck_record_decision`, `seamdeck_record_check`, `seamdeck_record_open_item`, `seamdeck_gate`. |
| **Gate** | `seamdeck gate`: before "done", the branch diff against the topic (open blockers, failing or stale checks, files no check covers). Exit 0 ok, 1 violations, 2 usage. |

Seamdeck keeps the facts of a topic or issue next to the code. It does not keep your preferences or working style; that is your harness's memory.

## Install

**Platforms:** Linux x86_64 (glibc) and macOS on Apple Silicon (arm64). Windows and Intel Macs are not built yet.

### Option 1: let your agent install it (recommended)

Send this to Antigravity, Claude Code, Codex or any local coding agent:

> Install Seamdeck from https://github.com/LuuKhoaHoc/seamdeck. Read docs/INSTALL_AGENT.md first, then run the installer it names. Tell me which hosts got wired and what I still have to do myself.

### Option 2: one command

```sh
curl -fsSL https://github.com/LuuKhoaHoc/seamdeck/releases/latest/download/install.sh | sh
```

It picks the binary for your machine, checks it against `SHA256SUMS`, and wires every host it finds on your `PATH` (`agy`, `claude`, `codex`). `--dry-run` shows the plan without changing anything; `--host antigravity,codex` limits it. Run it again to update.

### Option 3: by hand

| Where | Command |
|---|---|
| GitHub Release | Download `seamdeck-<target>.tar.gz` from the [latest release](https://github.com/LuuKhoaHoc/seamdeck/releases/latest) (`x86_64-unknown-linux-gnu` or `aarch64-apple-darwin`), check it against `SHA256SUMS`, and put `seamdeck` on your `PATH` |
| PyPI | `pipx install seamdeck` |
| npm | `npm install -g seamdeck` (or `npx -y seamdeck --version`) |
| Source | `cargo install --path crates/cli --locked` (needs Rust) |

```sh
seamdeck --version
cd your-repo
seamdeck init --dry-run   # preview the code map
seamdeck init             # writes docs/insights/base.json and MAP.md
```

The binary covers the MCP server, the code map, the gate, export and validation. The pages (Work, Insight, Settings) are a separate bundle that is not inside the binary: build it with `pnpm -C ui install && pnpm -C ui build`, then `seamdeck web --ui ui/dist` opens it in a browser tab (127.0.0.1, one-run token). The Antigravity, Claude Desktop and Claude Code packages below already contain it.

## Connect an agent (MCP)

Register the server once per harness. It reads and writes only `docs/insights/` of the repo the agent works in.

```sh
claude mcp add seamdeck -- seamdeck mcp     # Claude Code
codex mcp add seamdeck -- seamdeck mcp      # Codex CLI and desktop
```

The agent calls `seamdeck_map` before it explores the repo, `seamdeck_context` at the start of a task (the branch `feat/12-x` finds the topic whose `refs` end in `#12`), `seamdeck_record_decision` when you settle something, `seamdeck_record_check` after it verified a check (evidence link and commit required), `seamdeck_record_open_item` for what only a person can answer, and `seamdeck_gate` before it says the work is done. Every write is validated first; a write that would break the file changes nothing.

## Hosts

| Host | What you get | Install | Tested |
|---|---|---|---|
| Browser | Work, Insight and Settings | `seamdeck web --ui ui/dist` | yes |
| Codex desktop | A rail button opening Seamdeck over Codex's panes (CDP injection) | from source: `seamdeck serve --codex --codex-ui ui/dist/codex` | yes, on Linux |
| Hermes desktop | Native sidebar entry and `/seamdeck` page | from source: `ui/dist/hermes/seamdeck` | yes, in an isolated Hermes Desktop |
| Antigravity desktop | The full app in the sidebar | release `seamdeck-antigravity-<os>.zip`, then `agy plugin install` | live on Linux; the macOS binary passes CI but was not opened live |
| Claude Desktop | The full app as an MCP App in chat, inline and in the side panel | release `seamdeck-claude-desktop-linux-x64.mcpb` | live on Linux (chat). **Code tab: not working.** |
| Claude Code | MCP tools, the `insight-files` and `seamdeck-ship` skills, a `/seamdeck` pane | release `seamdeck-claude-code-<os>.zip` | tools and skills yes; the pane is checked against the real server, not drawn in a live session |
| T3 Code, DeepSeek Harness | Read-only Insight view | `build/package-harnesses.sh` | packaged; no live check yet |

Package notes: [`antigravity`](hosts/antigravity/README.md), [`claude-desktop`](hosts/claude-desktop/README.md), [`claude-code`](hosts/claude-code/README.md); every other adapter is under [`hosts/`](hosts).

Writes (merge, status, comment, delete) stay off for every host until you turn them on in Settings › Hosts or with `seamdeck host <id> --write on`. Changes are recorded in an audit log. Tracker tokens come from environment variables (for example `LINEAR_API_KEY`); GitLab through `glab` needs none. Hosts start servers without your shell's variables, so the launchers read `~/.config/seamdeck/secrets.env` when it is a regular file you own with mode 600.

**Copy and send.** "Copy", "Send to chat" and "Ship with agent" are built to work in every host. If a host's sandbox blocks the browser clipboard, Seamdeck asks the core to write the system clipboard (`pbcopy`, `wl-copy`, `xclip` or `xsel`), and as a last step shows the text selected so you can copy it yourself. Unit-tested and checked on Linux; not yet checked inside Antigravity or Claude Desktop.

## Commands

```
seamdeck init | map              code map for people and agents
seamdeck validate                check docs/insights/*/insight.json
seamdeck gate                    may the agent say "done"?
seamdeck export --format mr|csv  check table for the MR or for QC
seamdeck prompt --ref app#12     the ship prompt for an issue
seamdeck mcp                     MCP server on stdio
seamdeck web                     browser UI (needs the UI bundle)
seamdeck serve                   per-user JSON-RPC server for out-of-process hosts (Unix)
seamdeck host <id> [--write on|off]
```

## Develop

```sh
cargo build && cargo test --workspace --locked
cargo run -- validate fixtures/insight-demo   # 3 valid topics + 1 deliberately broken file (exit 1)
cargo run -- schema                           # regenerate schema/ (JSON Schema + TypeScript); commit the result
pnpm -C ui install && pnpm -C ui build        # UI bundles into ui/dist
build/package-harnesses.sh /abs/new/dir       # host packages (build on the OS you will run them on)
```

CI runs fmt, clippy, the Rust tests, the UI checks and a wheel on Linux, and the whole Rust suite plus a release build on macOS arm64.

```
crates/{core,cli,cdp,mcp}   Rust: core logic, `seamdeck` binary, Codex CDP bridge, MCP server
schema/                     JSON Schema generated from the Rust types
ui/                         TypeScript/React pages shared by every host
hosts/                      one folder per harness (adapters, plugins, packaging manifests)
docs/spec, docs/plan        specs (Vietnamese) and the build plan, slice by slice
```

Code that is not Rust lives only in `ui/` and the host bridges named in [BR-X09](docs/spec/01-core-spec.md); CI enforces it (AC-X12).

## License

MIT
