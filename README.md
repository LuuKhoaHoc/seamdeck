# seamseal

Work + Insight as one portable core for desktop coding-agent hosts (omp, Codex, Hermes, later MCP Apps).

- **Work**: issues, MRs and pipelines from GitLab/GitHub/Linear, read-only by default.
- **Insight**: per-topic `docs/insights/<topic>/insight.json` (Brief, Checks, Open items, Decisions, Map) with stable `CHK-<TOPIC>-NN` check IDs; QC verdicts come back as GitLab comments.

A seam seal is the stamp across the edges of a document bundle: swap a page and the seal no longer lines up. Here, work items, insights and commits are sealed together, so a new commit flags old checks for re-verification.

## Status

Spec v1 accepted (2026-12-10). No code yet; next phase is **P0: Rust spike** (Cargo workspace, `insight.json` v1 types + CHK validator, generated JSON Schema, `seamseal validate`, Linux wheel via maturin).

Spec (Vietnamese): [`docs/spec/`](docs/spec/README.md).

## Layout (planned)

```
crates/{core,cli,cdp,mcp}   Rust: core logic, `seamseal` binary, Codex CDP bridge, MCP server
schema/                     JSON Schema generated from Rust types
ui/                         TypeScript/JSX bundle shared by every host
hosts/{codex,hermes,omp}    thin host adapters
skills/insight-files        Agent Skill for writing insight files
```

Supersedes `codex-work-plugin`, `codex-insights-plugin` and `codex-fast-plugin` (to be archived in P3).

## License

MIT
