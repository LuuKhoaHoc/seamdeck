---
name: insight-files
description: Use when writing or editing docs/insights/<topic>/insight.json. Keeps check ids stable, evidence real, and validates with seamdeck before commit.
---

# insight-files

An insight file is the trust ledger of one unit of work: what the agent understood (brief),
what is proven and by what (checks), what is still waiting on someone (open items), what was
decided (decisions). It is committed to the repo and read by people, other agents and CI.

Location: `docs/insights/<dir>/insight.json` (+ optional `diagrams/*.mmd`). One topic per issue/epic.
The exact shape is the JSON Schema `schema/insight.schema.json` (generated, do not guess fields).

## Shape (version 1)

```json
{
  "version": 1,
  "topic": "EF",
  "refs": ["crm#12", "app!1500"],
  "brief": { "goal": "...", "in_scope": ["..."], "out_of_scope": ["..."], "sources": ["https://..."] },
  "checks": [
    {
      "id": "CHK-EF-01", "text": "One thing that must be true.", "layer": "be", "how": "API",
      "status": "pass", "evidence": ["https://..."], "checked_at": "2026-12-08T10:15:00+07:00",
      "commit": "3f2a9c1", "by": { "kind": "agent", "harness": "claude-code", "session": "..." },
      "covers": ["apps/crm/src/partner/**"]
    }
  ],
  "open_items": [
    { "id": "OI-01", "kind": "blocker", "text": "...", "owner": "BE", "blocks": ["CHK-EF-02"], "status": "open" }
  ],
  "decisions": [
    { "id": "D-01", "decision": "...", "why": "...", "by": { "kind": "human", "name": "PO" }, "at": "2026-12-07" }
  ]
}
```

## Rules that matter

1. **Never change or reuse a check id.** `CHK-<TOPIC>-NN`, the topic part equals `topic`.
   Do not renumber, do not regenerate the file from scratch. To drop a check keep it and set
   `"retired": true`. Never delete the object, never put different text under an old id.
2. **Edit, do not rewrite.** Open the existing file, change what the work changed, keep every
   other check as it is. New checks get the next free number.
3. **One check = one thing provable pass/fail**, usually one per acceptance criterion. No steps,
   no preconditions, no test-case scripts. Repeatable checks point at the automated test in `automated`.
4. **`status`** is `not_verified` (default), `pass` or `fail`. `pass`/`fail` require all of:
   at least one `evidence` URL (http/https), `checked_at` (RFC 3339 date-time or `YYYY-MM-DD`), `by.kind` (`agent` or `human`).
   A result inferred only from reading code is not `pass`.
5. **No `blocked` status.** A check that cannot be verified stays `not_verified` and an open item
   with an `owner` lists it in `blocks`.
6. **No QC verdict in this file.** QC results come back as tracker comments; never invent a `qc` field.
7. **`covers`** = repo-relative globs the check proves (`src/export/**`). No leading `/`, no `..`.
   If you do not know, leave it out: missing means "unknown", not "everything".
8. **Open items** need `kind` (question, assumption, blocker, risk) and `owner`. `resolved` needs a
   `resolution`. **Decisions** are append-only: to change one, add a new decision with `supersedes`.
9. **Omit, never `null`.** An optional field you do not have is left out of the file; `null` is an error.
10. **Unknown fields are warnings**, not errors (a newer `version` is read with a warning too), but
    do not invent fields: the tool ignores them. `decisions[].by` has the same shape as `check.by`.
11. Evidence is a link (CI run, screenshot upload, log). Do not commit binaries into the repo.

## Before every commit

```sh
seamdeck validate                    # all docs/insights/*/insight.json
seamdeck validate --against HEAD     # fails if a CHK id vanished or was reused for other text
```

Fix every error it prints (each has file, JSON pointer and rule id) before committing. If
`--against` reports a vanished id, restore that check and mark it `"retired": true` instead.
If `seamdeck` is not installed: `pipx install seamdeck` or download the binary from the GitHub Releases page.
