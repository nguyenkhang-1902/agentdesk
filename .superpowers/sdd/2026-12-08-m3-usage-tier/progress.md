# SDD ledger — plan: D:\Dev\agentdesk\docs\plans\2026-12-08-m3-usage-tier.md

Project: agentdesk (personal), branch master, no worktree. BASE = 4e4a36b5fc4411630e711aaac70969ef680e3e6c (M2 done + pushed).
Execution: subagent-driven. Spec M3. Verified: .credentials.json -> claudeAiOauth.subscriptionType ("pro") + rateLimitTier; tokens in accessToken/refreshToken (NEVER read). Decision (Khang): no budgets, absolute tokens only.

## Conflict scan (pre-flight)
| Check | Finding | Ruling |
|---|---|---|
| events.ts (AccountView) | only Task 3 edits events.ts | Clean. |
| profiles.ts (usageHint) | only Task 2 edits profiles.ts | Clean. |
| AccountInfo (M2) -> AccountView (M3) transition | spans Task 3 (main/preload/d.ts) + Task 4 (renderer) | Sequential; main/renderer build red between Task3-4 (expected), core gated by npm run test. |
| Task N tests-vs-code | each asserts own shape; isoWeek expected values verified (2026-01-01=W01, 2026-12-08=W50) | Clean. |

Clean. No pre-dispatch rulings needed.

## Tasks
- Task 1: usageStore.ts (per-account weekly tokens + isoWeek) — pending
- Task 2: tier.ts (read subscriptionType) + profiles.usageHint — pending
- Task 3: wire usage into manager + main tier/usage compose + IPC — pending
- Task 4: renderer tier + weekly tokens + /usage button — pending
- DoD after Task 4: nk-test + /code-review (security focus on tier file read) + Khang smoke.

- Task 1: complete. Commit 2bd8af5. usageStore.ts: isoWeek (ISO-8601 UTC, verified), UsageStore atomic per-account/week add+thisWeek. 3 tests + full 30 green. Review: controller read isoWeek, correct.
- Task 2: complete. Commit 5be5336. tier.ts reads ONLY claudeAiOauth.subscriptionType -> label, null on error (never touches tokens/uuid); profiles.hint refactor + usageHint (/usage). tier 2 tests + full 33 green. Security verified by controller read.
- Task 3: complete. Commit 5287e01. events.AccountView; agentManager +addUsage (wrapped emit adds in+out on result); main UsageStore + accounts:list enriched (tier via readTier + weeklyTokens) + accounts:usageHint; preload+global.d.ts. 34/34 + build + tsc 0 errors. Minor: skipped explicit RED (test+impl together); code from plan, accepted.
- Task 4: complete. Commit 648cb82. renderer: account row shows tier + weeklyTokens + /usage button; dropdown shows tier; refreshAccounts after result. build + tsc 0 errors. ALL 4 M3 TASKS DONE.
- DoD: nk-test + whole-branch /code-review (security: tier file read) -> Khang smoke (tier + weekly tokens per account).

## DoD + whole-branch review
- nk-test: 34->35 (isoWeek boundary, commit 8b68335) -> 36 (error-result usage test in review fix).
- /code-review medium over 4e4a36b..HEAD: 4 findings (all low).
  - FIXED: removed refreshAccounts()-per-result (no more credential-file read storm); added error-result usage test.
  - no_change_needed: addUsage counts every result (metering = tokens actually spent; spec "mỗi khi có result") — documented with a comment.
  - SKIPPED: tier caching (mitigated by removing per-result refresh; YAGNI now).
- After fixes: tsc clean, 36 tests green, build green.
- NEXT: Khang dev smoke (tier + weekly tokens per account; /usage button). If green -> M3 DONE.

- M3 GUI SMOKE (Khang, 2026-12-08): tier shows (default=Pro), weekly tokens work (1065 tok observed), login via `auth login` works for default AND named account "work" ("Login successful"). 
- Post-smoke fixes: loginHint -> `claude auth login` (bundled binary doesn't auto-REPL when invoked bare, so "/login in interactive" failed); commands copied to clipboard and kept OUT of alert text (Ctrl+C on a Windows alert dialog copies the whole dialog frame -> paste chaos). Commits 2b341ac, 132ce5d.
- /usage: still opens an interactive session (no CLI subcommand for /usage). Should work in a real TTY; pending explicit confirm.
- M3 USAGE+TIER: DONE (login/tier/weekly tokens verified). Not pushed yet.
