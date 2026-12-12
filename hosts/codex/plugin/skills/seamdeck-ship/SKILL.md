---
name: seamdeck-ship
description: Use when asked to ship, implement or finish an issue in a repo with docs/insights/. Reads the topic, asks instead of guessing, verifies checks, and passes seamdeck gate before saying done.
---

# seamdeck-ship

The loop for one issue: context, open items, work, checks, gate, MR table. The repo's
`docs/insights/<topic>/insight.json` is the source of truth; the tools below read and write it,
validated, so you never paste context or invent status. File rules: skill `insight-files`.

`seamdeck prompt --ref <ref>` (or the MCP prompt `seamdeck_ship`) prints the same steps filled in
for one issue; "Ship with agent" in the seamdeck Issue drawer puts that text in your composer.

## Steps

1. **Context.** `seamdeck_map` first when you do not know the repo yet (modules, entry files,
   where tests live; `module` for one module's files), instead of crawling folders. Then
   `seamdeck_context` (topic, ref, or nothing to match the current branch). Read the
   brief, decisions in force, open items and checks before you touch code. `topic: null` means
   no topic: create one from the issue (skill `insight-files`), one check per acceptance
   criterion, with `covers`, then `seamdeck validate`.
2. **Ask, do not guess.** Anything only a person can settle: `seamdeck_record_open_item`
   (`action: add`, `kind` question/assumption/blocker/risk, `owner`, `blocks` the checks it
   stops). Then ask. When the answer comes: `action: resolve` with the resolution; if it is a
   choice, pass `decision` + `why` so it is recorded as a decision in the same write. Anything
   else the user settles: `seamdeck_record_decision`.
3. **Work.** What the brief asks, nothing more. Keep `covers` of the checks true to the files
   you touch; add a check when you touch something no check proves.
4. **Verify.** For each check that covers your change: run it, then `seamdeck_record_check` with
   `pass`/`fail`, an http(s) evidence link and the commit (`git rev-parse HEAD`). Reading code is
   not a pass. QC checks (`layer: qc`) are QC's; leave them.
5. **Gate.** `seamdeck_gate` (or `seamdeck gate`; exit 0 ok, 1 violations, 2 usage). Every
   violation carries a `fix`; do it and run the gate again until `ok` is true. Do not say you are
   done, and do not open the MR, before that. Mode `lite` between steps, `full` (default) at the end.
6. **MR.** Name the ref in the description and paste `seamdeck export --topic <T> --format mr`.
   `seamdeck gate --description FILE` checks the ref is named.

Do not push, merge, or post to the tracker unless the user asks.

## What the gate checks (exactly, nothing about taste)

| Rule | lite | full |
|---|---|---|
| `file.invalid`: a topic file does not validate | ✗ | ✗ |
| `check.removed`: a check id vanished since the base | ✗ | ✗ |
| `open.blocker`: an open blocker | ✗ | ✗ |
| `check.fail`: a non-QC check is `fail` | ✗ | ✗ |
| `mr.ref`: the description names no ref (only with a description) | ✗ | ✗ |
| `diff.uncovered`: a changed file no check `covers` | ! | ✗ |
| `check.stale`: a check covering the diff changed since its commit | ! | ✗ |
| `check.unverified`: a non-QC check covering the diff is `not_verified` | | ✗ |
| `coverage.unknown`: no check has `covers` | ! | ✗ (if the diff is not empty) |
| `open.item`: an open question/assumption/risk | ! | ! |

✗ violation, ! warning. The diff is everything since the merge base with the base branch,
committed or not, plus untracked files; `docs/**`, Markdown and lockfiles are left out
(`--ignore GLOB` for more).
