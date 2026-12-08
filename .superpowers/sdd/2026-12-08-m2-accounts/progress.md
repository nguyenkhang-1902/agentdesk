# SDD ledger — plan: D:\Dev\agentdesk\docs\plans\2026-12-08-m2-accounts.md

Project: agentdesk (personal), branch master, no worktree. BASE = 6243d4a226f82970dc69a6cd70201f76889014fb (M1 done + pushed public github.com/nguyenkhang-1902/agentdesk).
Execution: subagent-driven. Spec: docs/specs/2026-12-07-agentdesk-architecture.md (M2). Port source: D:\Dev\agent-dashboard\agent_dashboard\profiles.py (Claude-only, per-agent pick instead of one active).
Decision (Khang): accounts under app userData/accounts/<name>; "default" -> existing login (dev: login/default) so no re-login.

## Conflict scan (pre-flight)
| Check | Finding | Ruling |
|---|---|---|
| Task 2 (modify events.ts) vs Task 3 (re-export AccountInfo in events.ts) | events.ts touched twice | R-M2-1: Task 2 adds `export type { AccountInfo } from "./profiles.js";` to events.ts while editing it; Task 3 preload imports AccountInfo from events.js. Task 3 does NOT edit events.ts. |
| loginHint placeholder `<đường-dẫn-claude.exe>` | plan shows a display placeholder | R-M2-2: Task 1 fills the real path via resolveClaudeBinary() imported from ./sdkClient.js; if undefined, bare `claude`. profiles->sdkClient->events, no cycle. |
| Task 2 changes create() signature | main (Task3)/renderer (Task4) build red until fixed | Expected; core gated by `npm run test`, full build green at Task 4. |
| Task N tests-vs-code | each task's test asserts its own code shape | Clean. |

Clean apart from R-M2-1, R-M2-2 (ruled before dispatch).

## Tasks
- Task 1: profiles.ts (accounts CRUD + envFor/status/loginHint) — pending
- Task 2: thread account/configDir through events+sdkClient+agentManager — pending
- Task 3: electron main Profiles + accounts IPC + preload — pending
- Task 4: renderer account dropdown + accounts panel — pending
- DoD after Task 4: nk-test + /code-review + Khang smoke (add account, login, run agent on it).

- Task 1: complete. Commit c9810de. profiles.ts: named accounts, validation blocks "default"+bad names, delete keeps dir on disk, loginHint uses resolveClaudeBinary (R-M2-2 applied, falls back to `claude`). 5 tests + full 23 green. Review: controller read diff, spec-compliant.
- Task 2: complete. Commit b2a92f6. account+configDir threaded: events.ts (+account on Record/View, +configDir on opts, re-export AccountInfo R-M2-1); sdkClient env spreads process.env + CLAUDE_CONFIG_DIR; agentManager create(task,account,...) + per-agent account map + fork inherits + resume uses rec.account + list includes account. 24/24 green. Deviations OK: stateStore.test fixture +account; `rec.account ?? "default"` for old M1 state. tsc only error in main/index.ts (create sig) -> Task 3.
- Task 3: complete. Commit 1727fd6. main setupCore: Profiles (userData/accounts, defaultDir=login/default if exists else userData/accounts/default), configDirFor->manager, agent:create+account, 4 accounts:* handlers; preload create(task,account)+accounts.*; global.d.ts types. Build green; tsc 1 expected error renderer/main.ts -> Task 4.
- Task 4: complete. Commit ff86947. renderer: account dropdown + Accounts panel (add/login-cmd/delete/status), create passes account, card shows account, escapeHtml everywhere. build + tsc 0 errors. ALL 4 M2 TASKS DONE.
- DoD: nk-test + whole-branch /code-review -> repackage/dev smoke (Khang: add account, login, run agent on it, fork/resume keep account).

## DoD + whole-branch review
- nk-test: 26->27 green (added sdkClient env-trap x2 commit a60528a, + legacy-record test in review fix).
- /code-review medium over 6243d4a..HEAD: 4 findings.
  - FIXED: hardcoded personal dev path in main -> env AGENTDESK_DEFAULT_CONFIG_DIR (public-repo hygiene); profiles.save -> atomic tmp+rename; legacy M1 record (no account) backward-compat test added.
  - SKIPPED: resume() restores cost/tokens after async start (overwrite race) — pre-existing from M1, safe in practice; fix later by setting metrics before start.
- After fixes: tsc clean, 27 tests green, build green.
- NOTE: dev smoke now needs AGENTDESK_DEFAULT_CONFIG_DIR set to login/default (was hardcoded before).
- NEXT: Khang dev smoke (add account, login cmd, run agent on it, fork/resume keep account). If green -> M2 DONE.
