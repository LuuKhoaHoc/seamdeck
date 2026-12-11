# seamdeck

A plugin deck for the coding-agent harnesses you already use (omp, Codex, Claude Code, Hermes, later MCP Apps). It is **not** a new harness: it never spawns, schedules or stops agents.

It covers the seams between intent, change, proof and ship:

| Module | What it shows |
|---|---|
| **Work** | Issues, MRs and pipelines from GitLab/GitHub/Linear, read-only by default |
| **Insight** | Per-topic `docs/insights/<topic>/insight.json`: Brief, Checks (`CHK-<TOPIC>-NN`), Open items, Decisions, Map; QC verdicts come back as GitLab comments |
| **Agent context** (P2) | MCP tools any agent can call: `seamdeck.context` returns the topic's Brief, decisions in force, open items and check status with sources; `record_decision` / `record_check` write back what was settled, validated, into the repo |

seamdeck keeps the facts of a topic or issue, in the repo next to the code. It does not keep your preferences or working style; that is your harness's memory.

## Status

Spec accepted (2026-12-10/11). **P0 (Rust spike) is done**: `insight.json` v1 types + validator, generated JSON Schema and TypeScript types, `seamdeck validate`, Linux wheel via maturin. **P1 (core + UI) is done**, see [`docs/plan/p1.md`](docs/plan/p1.md): the Work transports with their read/write guard, the settings commands, Insight commands and `seamdeck serve` are in core; `ui/` (TS + React) has Work at parity with the Codex Work plugin (board, list, timeline, merge requests with diff and job log, pipelines, edit view), the Insight page at parity with the Codex Insights plugin (Brief, Checks, Open items, Decisions, Map) and the Settings page, served by `seamdeck web`. Next: P2, the real hosts (Codex, Hermes, omp) plus the agent-context MCP tools (see [`docs/spec/04-roadmap-modules.md`](docs/spec/04-roadmap-modules.md)). Not published anywhere yet.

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
maturin build --release --out dist            # Linux wheel (bindings = "bin")
```

Spec (Vietnamese): [`docs/spec/`](docs/spec/README.md). Roadmap and modules: [`04-roadmap-modules.md`](docs/spec/04-roadmap-modules.md).

## Layout (planned)

```
crates/{core,cli,cdp,mcp}   Rust: core logic, `seamdeck` binary, Codex CDP bridge, MCP server
schema/                     JSON Schema generated from Rust types
ui/                         TypeScript/JSX bundle shared by every host
hosts/{codex,hermes,omp}    thin host adapters
skills/insight-files        Agent Skill for writing insight files
```

Supersedes `codex-work-plugin`, `codex-insights-plugin` and `codex-fast-plugin` (to be archived in P3).

## License

MIT
