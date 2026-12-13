---
title: 'feat: native Seamdeck bridges for four additional harnesses'
type: feat
status: built and packaged 2026-12-13 (Linux x64); live host gates open, see docs/plan/p2.md "As built (P2o)"
review: round 2 approved U1a; parallel delivery delta for round 3
base: c3863f0b8a659733681c85bea1ac903549405448
research_date: 2026-12-12
---

# Native Seamdeck bridges

## Summary

Deliver one small, read-only Insight UI (repo map and topic context) and expose it on each harness's supported extension surfaces. Retain plain MCP tools for hosts/providers without an app renderer. Native means the host loads and displays it through a documented mechanism, not a sidebar injection, embedded local web server, or a claim of feature parity. First prove one complete host before packaging the other hosts.

## Requirements

- R1. Reuse the Rust MCP server, core data paths and `HostPort` boundary. Existing `seamdeck mcp` behavior remains unchanged.
- R2. Antigravity: locally install an official plugin, open Insight from Plugins/sidebar and from an active thread's side pane; plain tools remain usable in clients without app capability.
- R3. DeepSeek Harness Web: install a Cordis bundle through the Plugin Manager; show a packaged native client view on a documented slot and expose plain tools in the session. If an exact slot or client-to-host method cannot be proved at the target version, record the missing UI as blocked, not complete.
- R4. Claude Desktop: install a custom `.mcpb` extension through Extensions, discover tools, and prove whether this local extension renders an inline MCP App on the target build. An extension that installs and exposes tools but cannot render the app is reported as tools-only on that build.
- R5. T3 Code: add the server via Settings → Tools, test inline MCP Apps with a supported provider; explicitly report tools-only on other verified providers, not sidebar/full-page support.
- R6. Each host records exact host/provider/platform, install method, a real fixture read, and UI evidence if supported. A manifest validator or MCP Inspector is a preflight, not host acceptance.

## Scope Boundaries

- V1 visual scope is **Insight: repo map and topic context**, with loading, empty, and error/retry states. Native Work, tracker writes, editing, settings sync, broadcasting, composer insert/send, and full Hermes/Codex UI parity are out. Do not call `ui/message` to simulate draft insertion.
- First artifacts target the release platform, Linux x86_64/glibc; distros supported by upstream and verified by us are separate claims. Claude Desktop's Linux beta officially names Ubuntu/Debian, so Omarchy is not treated as supported without evidence. No macOS/Windows binary packaging in this slice.
- No live-profile writes, trust changes, restarts, marketplace submissions, registry publishing, or push. Isolated fixtures and app profiles only. User approval and independent plan review precede code. Existing dirty checkout (Hermes slice) is untouched; plan is in a detached worktree pinned to remote `main`.

## Context & Research

| Host | Install and render contract | Confirmed limits / execution gate |
|---|---|---|
| Antigravity | [Build plugins](https://antigravity.google/docs/build-plugins/) defines `plugin.json`, root `mcp_config.json`, `agy plugin validate --strict`, local install and installed-plugin UI. [MCP Apps](https://antigravity.google/docs/mcp-apps/) defines `com.google.antigravity/ui` entrypoints `global` and `aux_pane`, `ui://` resources and manual launch with `{}`. | Local CLI 1.5.25 has `plugin validate`. Plugin variables can supply `command`; `PLUGIN_ROOT` expansion is not assumed for `command`. Test discovery in a disposable profile plus real desktop surface. |
| DSH | [CLI reference](https://github.com/deepseek-ai/deepseek-harness/blob/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/apps/cli/reference/README.md) and [MCP Manager](https://github.com/deepseek-ai/deepseek-harness/blob/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/packages/mcp/mcp-manager/README.md) document `dsh.bundle.patch` and the `@deepseek-ai/dsh-mcp-manager/server` row for the lifetime of the bundle. [Client fixture](https://github.com/deepseek-ai/deepseek-harness/tree/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/apps/web/tests/fixtures/plugins/fixture-live-client) proves `./client` export, `dsh.client.platform`, and `ctx.slots` registration. | Plain MCP client docs show tool/resource transport, not generic MCP Apps rendering. Pick and prove an exact documented Web slot and typed host/client call using upstream fixtures before porting the shared view. No `dsh` binary/default profile found in initial probe; published launcher requires Node ≥24.9. |
| Claude Desktop | [Custom desktop extensions](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop), [MCPB manifest](https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md), and [Claude's MCP Apps product note](https://claude.com/resources/articles/interactive-tools-in-claude). Package `server.type: binary`, absolute executable via `${__dirname}`, required project directory through `user_config`, and package with `@anthropic-ai/mcpb`. | Generic MCP Apps support does not prove local MCPB Apps rendering. Test locally on supported desktop build, otherwise mark UI unavailable/unverified. [Linux platform requirements](https://claude.com/download); no Claude Desktop executable found in initial PATH probe (Claude Code is not evidence). |
| T3 Code | [Tools](https://github.com/pingdotgg/t3code/blob/e3223721890eb7bacb3b6b7cb7bcf3f5ad8e34b1/docs/user/tools.md) documents Settings → Tools, global/per-project `mcpServers` and new-session application. [HTML renders](https://github.com/pingdotgg/t3code/blob/e3223721890eb7bacb3b6b7cb7bcf3f5ad8e34b1/docs/user/html-renders.md) documents inline UI on Codex and Claude Code ≥2.1.301 on current T3 servers. | T3 config directory is present, but app/server/provider versions and isolation flags need a live preflight. Don't treat support for plain tools as support for inline UI. Do not overwrite settings or duplicate a discovered upstream server. |

Repository evidence: `crates/cli/src/main.rs:84,477` already runs stdio MCP with `--project`; `crates/mcp/src/lib.rs:78,290,312` offers tools/prompts, no resources or client UI capabilities, and permits absolute `cwd` on ordinary tool calls. `ui/src/host/port.ts:5` defines host capabilities and actions behind `HostPort`; `ui/scripts/build.mjs` already bundles per host. The public `0.1.0` binary is tools-only and cannot power the new UI.

## Key Technical Decisions

1. **Explicit app mode, plain MCP unchanged.** App entry: `seamdeck mcp --project <absolute-repo> --app-html <absolute-built-html>`, with no app asset required by default builds or `seamdeck mcp`. Read the one trusted build asset at startup with a 512 KiB UTF-8 size limit; serve it only under the fixed URI `ui://seamdeck/insight.html`. No runtime asset lookup from the project, no local HTTP server. Publish tool metadata only after capability discovery: `capabilities.extensions["io.modelcontextprotocol/ui"]` and its advertised MIME for the standard UI; emit `_meta["com.google.antigravity/ui"].entrypoints` only for the advertised `global`/`aux_pane` intersection. Launch is host metadata/menu or a tool call, not a new `ui/open` method. Manual launch receives `{}`. In view, use `@modelcontextprotocol/ext-apps` **2.0.4** for `ui/initialize` (UI contract **2026-01-26**) over the sandbox bridge. Keep current MCP wire protocol negotiation on stdio (prefer **2025-11-25**; retain existing legacy versions); use MCP Inspector **2.19.0** / `@modelcontextprotocol/client` **2.5.0** for preflight. An app-mode client with no usable UI capability gets identical read-only data in text, not resource or UI metadata. Normal non-app sessions retain existing tools, prompts, protocol and behavior. If the real Antigravity build advertises different capability keys or plugin spawn differs, document the redacted handshake and return to the design gate before porting features.
2. **Separate, fail-closed app dispatch and readers.** Require `--project` to identify an explicit canonical Git root at startup and pin a root directory handle. App public methods are `initialize`, `ping`, `tools/list`, `tools/call` and (UI clients only) `resources/list`/`resources/read`. Its `tools/call` matches exactly `seamdeck_open_insight`, `seamdeck_map`, `seamdeck_context` in a separate branch that never calls legacy `Server::call` and never exposes prompts, writes, tracker access or generic RPC. Enforce the tool allowlist again in the app dispatcher, not just in `tools/list`; no `cwd` override at all, and unknown arguments fail. On Linux, use a small shared Rust scoped-reader primitive anchored to the pinned root (`openat2`, `RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS | RESOLVE_NO_MAGICLINKS`, fail closed if unavailable). Use it for listing the selected `docs/insights` subtree and opening `base.json` and each `insight.json`; regular files only, bounded size, no FIFO blocking, no path-supplied remote links or dynamic Git reads. Reuse pure parsing/selection/rendering, not path-based readers: `codemap::load` currently uses `fs::read_to_string`, and legacy scan's final no-follow is not a root-anchored read. No repo-level scan fallback here; missing `base.json` gives a clear local `seamdeck init` instruction. Test file symlink, intermediate `docs`/`insights`/topic symlink, `cwd`/unknown parameters, write calls, and no follow after a path replacement; verify external sentinel never appears and fixture files stay byte-identical. If safe readers or old-kernel behavior cannot be proven, app mode stays unavailable, not permissive.
3. **Reuse UI structure without porting the Work deck.** Shared view and state under `ui/src/` use an app-specific `HostPort` adapter for explicit calls to `seamdeck_map`/`seamdeck_context`; use the official MCP Apps client SDK for iframe lifecycle. No `fetch` to localhost, no raw host globals, no third-party network resources. DSH uses its own client/bootstrap adapter to expose the same narrow contract via the documented Cordis host/client API, not an MCP iframe impersonation.
4. **Per-host lifecycle and one root.** Required project setup, no silent fallback to the config directory, home, or most-recent repo; when changing projects, configure a separate entry and start a new session. Provider list/missing tools is surfaced explicitly. Use the newly built binary in packages or an explicit absolute path for tests; pin the CLI and DSH dependency versions. Avoid `npx @latest` and profile mutation scripts.
5. **Single-file UI artifact.** Add a separate target `ui/dist/mcp-app/insight.html`: use esbuild `write: false`, one non-split IIFE, inline CSS and JS with safe HTML serialization, no external runtime URLs/imports or fonts. Omit Mermaid, file previews and Work in this slice so production never tries to load lazy chunks. Output a binary + HTML under a host bundle/install dir, passing exact paths through the manifest (`PLUGIN_ROOT` in Antigravity `args`, `${__dirname}` in MCPB). T3 points at a CLI/HTML pair installed on its server machine. No implicit requirement on ordinary `cargo test`, wheel or npm build. With the repo/build path unavailable to the child, start the packaged CLI from an unrelated cwd with only the copied artifact pair and prove URI read, MIME, byte equality, missing-asset failure and no secondary requests.

## Execution delta (2026-12-13)

Owner requested all remaining integrations. U1a evidence: real Antigravity Desktop 2.38.0 global view shows Connected after App.connect, strict validation and four SDK client cases passed against the installed disposable fixture. No claim of live aux_pane, raw handshake capture or tool-triggered launch. For parallel implementation only, supersede the sequential stop/go below: permit isolated builds and tests of U1b–U4; retain all live checks as separate acceptance gates, not reasons to block independent code. No installation into user profiles. No relaxing the scoped-reader requirements. DSH native view only with a proven slot and narrow transport. Use absolute trusted HTML path outside the repo under inspection. UI contract: map and context take {} and return a bounded readable text content item per tool, containing repository overview or topic summaries respectively. Do not treat untrusted text as HTML. Per-host rollout and verification stay separate from package readiness.

## Implementation Units

### U1. Antigravity vertical slice (R1–R2)

- Files: `crates/cli/src/main.rs`, `crates/mcp/src/lib.rs` plus focused tests, existing core reader if root-boundary verification requires it, `ui/src/host/mcp.ts`, `ui/src/mcp-app/`, `ui/package.json`, `ui/pnpm-lock.yaml`, `ui/scripts/build.mjs`, `hosts/antigravity/`, packaging verification under `test/` or as an existing crate integration test.
- U1a (stop/go): after approval, use a reviewed minimal local fixture with the official plugin loader in a disposable Antigravity profile. Capture the real MCP initialize extensions, negotiated protocol, `resources/read` MIME, renderer `ui/initialize`, and both empty-argument manual launch and tool launch. `agy plugin validate` alone is not a pass. Stop before implementing the data/UI slice if the fixture or isolation fails. U1b: wire the scoped map/context, package it, run dedicated asset and allowlist tests, then verify the full host path.
- Gates: `cargo test --workspace --locked`, `cargo fmt --all --check`, `pnpm -C ui typecheck`, `pnpm -C ui lint`, `pnpm -C ui test`, `pnpm -C ui build`; real MCP client reads the fixture and validates that unlisted/write calls, an outside path, and unknown resources fail. `agy plugin validate <bundle> --strict`. Real host screenshot and fixture proof from Plugins full page and active side panel.

### U2. T3 inline (R5; after U1)

- Files: `hosts/t3code/` for the documented Settings → Tools recipe or config fragment, shared docs; no separate UI SDK. `--app-html` plus `--project` goes through a supported provider on the machine running the T3 server. Check isolated T3, initial discovery, new thread, fixture and rendering. Show older/unsupported provider as tools-only only if demonstrated. Remove the disposable registration or stop its dedicated server; do not touch global settings.

### U3. Claude MCPB (R4; after U1)

- Files: `hosts/claude-desktop/manifest.json` and packaging docs, reuse the U1 candidate as a bundle asset. Run `mcpb validate` and `pack` at a pinned tool version, inspect executable and manifest in archive, then install against a supported isolated Desktop, verify tool and inline UI separately. Document binary platform requirements and user-entered repo path. If installed build unavailable, report packaged/validated vs live unverified.

### U4. DeepSeek Cordis bundle (R3; after U1, separate gate)

- Files: `hosts/deepseek/` bundle manifest and Cordis patch, `ui/src/host/deepseek.ts` and client build target **only after** upstream slot, lifecycle and typed transport are pinned and proven against the actual installed release; document exact contract, version, and update plan. Start with manager-owned stdio tool registration; use `dsh plugin --profile <isolated> add <tarball>` and inspect composed profile; launch Web on a dedicated loopback port. Need one fixture tool call and native slot render. In the isolated profile, capture the manager-owned stdio child PID/start identity from a controlled launch. Test disable, uninstall, and host exit in separate activations, asserting no stale tools/slot (where observable) and the exact child exits; no killing unrelated processes and no generic user-settings map replacement. If JS outside permitted runtime paths is strictly required, keep Cordis-generated/compile-time config where possible and resolve any conflict with BR-X09 before proceeding with that unit.

## System-Wide Impact

- App host → local CLI stdio → MCP dispatch → existing Rust core. No new network API, credentials sync, or tracker-write path. Preserve existing `ui/src/host/{web,codex,...}`, default CLI stdout/JSON-RPC and checks. Existing release artifacts remain unchanged; future packaging handles the shell and single-file HTML size explicitly.

## Risks & Dependencies

| Risk | Gate |
|---|---|
| CLI validator passes but app runtime cannot install in an isolated profile | Resolve supported isolation before desktop test; do not substitute production settings or claim host acceptance. |
| DSH UI SDK or local MCP App renderer support varies | Pin exact installed versions; state tools-only or unverified instead of guessing. |
| User expects a full Work deck | Get approval for the explicitly read-only Insight v1 before starting code. |
| Opaque project IDs and copied server configs in T3 | Use Settings UI in the sandbox, one server per selected scope. |
| SDK generation enables UI but no fallback | Verify legacy tools-only, modern app client, actual host/version separately. |

## Review gate

Round 1 (`sa-0-90c80c23`) requested changes: explicit scoped dispatch/reader (blocker), native handshake gate and single-file packaging (U1), process teardown checks (U4). Incorporated above; implementation feasibility must still be demonstrated at U1a and U4. Re-review the plan delta, then present the plan for owner approval. No src files before both gates.
