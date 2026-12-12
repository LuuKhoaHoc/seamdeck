# Code map: seamdeck

<!-- Written by `seamdeck init`. Edit module purposes and `ignore` in base.json, then run it again. -->

85 source files and 21 test files, 30k lines (rust 48%, typescript 46%, css 4%, javascript 2%). 6 modules, 14 docs, 0 Insight topics.

Agents: `seamdeck map` prints this in a few hundred tokens; `seamdeck map --module <path>` lists one module.

## Modules

| Module | Purpose | Language | Files | Lines | Start reading at | Uses |
|---|---|---|---:|---:|---|---|
| [ui](../../ui/) | seamdeck UI: one bundle for every host, talks to core through HostPort | typescript | 67 | 15k | [`main.tsx`](../../ui/src/codex/main.tsx) [`main.tsx`](../../ui/src/web/main.tsx) |  |
| [crates/core](../../crates/core/) | Core types and validator for seamdeck insight.json | rust | 30 | 10k | [`lib.rs`](../../crates/core/src/lib.rs) |  |
| [crates/cli](../../crates/cli/) | Plugin deck for coding-agent harnesses: validate insight.json, generate schema | rust | 5 | 2.1k | [`main.rs`](../../crates/cli/src/main.rs) | `crates/cdp` `crates/core` `crates/mcp` |
| [crates/mcp](../../crates/mcp/) | MCP server (stdio) that gives coding agents the context of their topic | rust | 2 | 1.0k | [`lib.rs`](../../crates/mcp/src/lib.rs) | `crates/core` |
| [crates/cdp](../../crates/cdp/) | seamdeck host for Codex desktop: one CDP connection, injects the UI, bridges it to core | rust | 1 | 515 | [`lib.rs`](../../crates/cdp/src/lib.rs) | `crates/core` |
| [seamdeck](../../) | Plugin deck for coding-agent harnesses: validate insight.json, generate schema | javascript | 1 | 327 |  |  |

## Where things are

- **Source**: `crates/cdp/`, `crates/cli/src/`, `crates/core/src/`, `crates/mcp/src/`, `hosts/`, `ui/scripts/`, `ui/src/`
- **Tests**: `crates/cli/tests/`, `crates/core/tests/`, `crates/mcp/tests/`, `ui/test/`
- **Docs**: `README.md`, `docs/`, `hosts/`
- **Insight topics**: `docs/insights/`

Biggest folders of each module (source and test files):

```text
ui/
  ui/src/                                  54
  ui/test/                                 8
  ui/scripts/                              4
crates/core/
  crates/core/src/                         22
  crates/core/tests/                       8
crates/cli/
  crates/cli/tests/                        4
  crates/cli/src/                          1
crates/mcp/
  crates/mcp/src/                          1
  crates/mcp/tests/                        1
crates/cdp/
  crates/cdp/src/                          1
seamdeck/
  hosts/                                   1
```

## Docs

### Agent instructions

- [insight-files](../../hosts/codex/plugin/skills/insight-files/SKILL.md) `hosts/codex/plugin/skills/insight-files/SKILL.md`
- [seamdeck-ship](../../hosts/codex/plugin/skills/seamdeck-ship/SKILL.md) `hosts/codex/plugin/skills/seamdeck-ship/SKILL.md`

### READMEs

- [seamdeck](../../README.md) `README.md`
- [Brand](../../docs/brand/README.md) `docs/brand/README.md`
- [Work + Insight spec v1 (Accepted 2026-12-10)](../../docs/spec/README.md) `docs/spec/README.md`

### Specs and design

- [Spec: Work và Insight thành 2 tính năng core độc lập, cắm được vào mọi harness desktop](../../docs/spec/01-core-spec.md) `docs/spec/01-core-spec.md`
- [Insight: phân tích lại, bỏ test case kiểu QC, định nghĩa lại cho mọi vị trí](../../docs/spec/02-insight-redesign.md) `docs/spec/02-insight-redesign.md`
- [Insight v2: check có ID ổn định, kết quả QC đi qua GitLab, mỗi QC giữ nguyên tool của mình](../../docs/spec/03-insight-qc-bridge.md) `docs/spec/03-insight-qc-bridge.md`
- [04. Lộ trình sau P1: agent context + 2 field schema (Accepted 2026-12-10, đổi theo D14 ngày 2026-12-11)](../../docs/spec/04-roadmap-modules.md) `docs/spec/04-roadmap-modules.md`
- [06. Lộ trình mở rộng cho open source (Đề xuất, CHƯA chốt)](../../docs/spec/06-growth-roadmap.md) `docs/spec/06-growth-roadmap.md`
- [07. `seamdeck init` + code map (Accepted 2026-12-12)](../../docs/spec/07-init-codemap.md) `docs/spec/07-init-codemap.md`

### Decisions

- [05. Quyết định schema sau P0 (Accepted 2026-12-11)](../../docs/spec/05-schema-decisions.md) `docs/spec/05-schema-decisions.md`

### Plans

- [P1 plan: Core + UI](../../docs/plan/p1.md) `docs/plan/p1.md`
- [P2 plan: real hosts + agent context](../../docs/plan/p2.md) `docs/plan/p2.md`
