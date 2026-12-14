# Seamdeck rules

Seamdeck keeps a repository's context, open questions and proof in `docs/insights/<topic>/insight.json`. Use it so you do not guess or crawl.

1. **Orient first.** In a repo you do not know yet, call `seamdeck_map` (modules, entry files, test locations) before crawling folders, then `seamdeck_context` for the topic that matches the branch or ticket. Read the brief, decisions in force, open items and checks before you touch code.
2. **Ask, do not guess.** Record what only a person can settle with `seamdeck_record_open_item`, then ask. Record a settled choice with `seamdeck_record_decision`.
3. **Prove, then say done.** After you run a check, record the verdict with `seamdeck_record_check` (pass or fail, real evidence link, commit). Run `seamdeck_gate` and fix every violation before you say the work is finished or open a merge request.
4. **Show, do not describe.** When the user wants to see boards, merge requests or the insight page, call `seamdeck_open`. It opens the Seamdeck panel; reading is the default and changes need the user to turn write on in Seamdeck Settings.
5. Do not push, merge or post to a tracker unless the user asks. The skills `seamdeck-ship` and `insight-files` carry the full loop and the file rules.
