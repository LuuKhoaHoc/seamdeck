# seamdeck

A plugin deck for the coding-agent harnesses you already use (omp, Codex, Claude Code, Hermes, later MCP Apps). It is **not** a new harness: it never spawns, schedules or stops agents.

It covers the seams between intent, change, proof and ship:

| Module | What it shows |
|---|---|
| **Work** | Issues, MRs and pipelines from GitLab/GitHub/Linear, read-only by default |
| **Insight** | Per-topic `docs/insights/<topic>/insight.json`: Brief, Checks (`CHK-<TOPIC>-NN`), Open items, Decisions, Map; QC verdicts come back as GitLab comments |
| **Agent context** (P2) | MCP tools any agent can call (`seamdeck mcp`): `seamdeck_context` returns the topic's Brief, decisions in force, open items and check status with sources; `seamdeck_record_decision` / `seamdeck_record_check` / `seamdeck_record_open_item` write back what was settled, verified or still open, validated, into the repo |
| **Code map** (P2) | `seamdeck init` scans the repo's code and docs once and writes its source base, `docs/insights/base.json` (modules with purpose, entry files and internal deps; where source, tests and docs live; key docs by kind; Insight topics) and `MAP.md` for people. `seamdeck map` / `seamdeck_map` give an agent the same in a few hundred tokens instead of a directory crawl |
| **Gate** (P2) | `seamdeck gate` / `seamdeck_gate`: before "done", the branch's diff against the topic (open blockers, failing or stale checks, files no check covers); exit 0/1/2. `seamdeck export --format mr\|csv` prints the check table for the MR; `seamdeck prompt --ref app#12` prints the ship prompt (skill `seamdeck-ship`) |

seamdeck keeps the facts of a topic or issue, in the repo next to the code. It does not keep your preferences or working style; that is your harness's memory.

## Status

Spec accepted (2026-12-10/11). **P0 (Rust spike) is done**: `insight.json` v1 types + validator, generated JSON Schema and TypeScript types, `seamdeck validate`, Linux wheel via maturin. **P1 (core + UI) is done**, see [`docs/plan/p1.md`](docs/plan/p1.md): the Work transports with their read/write guard, the settings commands, Insight commands and `seamdeck serve` are in core; `ui/` (TS + React) has Work at parity with the Codex Work plugin (board, list, timeline, merge requests with diff and job log, pipelines, edit view), the Insight page at parity with the Codex Insights plugin (Brief, Checks, Open items, Decisions, Map) and the Settings page, served by `seamdeck web`. **P2 is under way**, see [`docs/plan/p2.md`](docs/plan/p2.md): the agent-context MCP server (`seamdeck mcp`), coverage, `gate`, the ship prompt, `export`, `init` and the code map; the Codex host over one CDP connection; native Work writes on GitLab, GitHub and Linear (task lists, MR/PR edit, comments, reviews, reactions, images); en/vi/zh, OS toasts. The Hermes native sidebar and main-workspace plugin is implemented and verified in an isolated Desktop; the omp host, release targets and cross-host conformance remain (P2e–P2g); Hermes theme matching was verified live. No release published yet.

## Develop

```sh
cargo build && cargo test
cargo run -- validate fixtures/insight-demo   # 3 valid topics + 1 deliberately broken file (exit 1)
cargo run -- schema                           # regenerate schema/ (JSON Schema + TypeScript); commit the result
cargo run -- call ping --host web             # one host-contract command, JSON out
cargo run -- host hermes --write on           # let one host change the tracker (read-only by default)
cargo run -- serve                            # per-user JSON-RPC server for out-of-process hosts (Unix)
pnpm -C ui install && pnpm -C ui build        # UI bundle (TS + React, esbuild) into ui/dist
cargo run -- web                              # Work + Settings in a browser tab (127.0.0.1, one-run token)
cargo run -- mcp                              # MCP server on stdio for coding agents (topic context, record decision/check)
cargo run -- serve --codex --codex-ui ui/dist/codex   # core + the UI inside Codex desktop (started with --remote-debugging-port=9230)
maturin build --release --out dist            # Linux wheel (bindings = "bin")
```

Spec (Vietnamese): [`docs/spec/`](docs/spec/README.md). Roadmap and modules: [`04-roadmap-modules.md`](docs/spec/04-roadmap-modules.md).

## Agent context (MCP)

Register the server once per harness; it reads and writes only `docs/insights/` of the repo the agent works in.

```sh
claude mcp add seamdeck -- seamdeck mcp                # Claude Code
codex mcp add seamdeck -- seamdeck mcp                 # Codex CLI / desktop
```

Once per repo, `seamdeck init` writes the source base (`docs/insights/base.json`, `MAP.md`; edit module purposes and `ignore` there, run it again, commit both; `seamdeck init --check` in CI fails when modules or docs moved). The agent calls `seamdeck_map` before it explores the repo, `seamdeck_context` at the start of a task (the current branch `feat/12-x` finds the topic whose `refs` end in `#12`), `seamdeck_record_decision` when you settle something, `seamdeck_record_check` after it verified a check (evidence link and commit required), `seamdeck_record_open_item` for what only a person can answer, and `seamdeck_gate` before it says the work is done. Every write is validated first; a write that would break the file changes nothing.

## Layout (planned)

```
crates/{core,cli,cdp,mcp}   Rust: core logic, `seamdeck` binary, Codex CDP bridge, MCP server
schema/                     JSON Schema generated from Rust types
ui/                         TypeScript/JSX bundle shared by every host
hosts/{codex,hermes,omp}    thin host adapters
skills/insight-files        Agent Skill for writing insight files (link to hosts/codex/plugin/skills)
hosts/codex/plugin          Codex plugin: skill + MCP server (.mcp.json); marketplace in .agents/plugins
```

Supersedes `codex-work-plugin`, `codex-insights-plugin` and `codex-fast-plugin` (to be archived in P3).

## License

MIT
