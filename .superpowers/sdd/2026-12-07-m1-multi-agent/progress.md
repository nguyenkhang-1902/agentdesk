# SDD ledger — plan: D:\Dev\agentdesk\docs\plans\2026-12-07-m1-multi-agent.md

Project: agentdesk (personal). Working dir: D:\Dev\agentdesk on branch master (M0 ran on master with Khang's consent; M1 continues the same, Khang said "chạy SDD"). No worktree.
Execution: subagent-driven. Controller orchestrates. BASE = 4166d7e (M0 done).
Spec: docs/specs/2026-12-07-agentdesk-architecture.md (M1 row).

## Conflict scan (pre-flight)

| Check | Finding | Ruling |
|---|---|---|
| Task 1 (events.ts) vs Task 3 (adds client types to events.ts) | events.ts touched by two tasks | **R-M1-1**: Task 1 creates events.ts with ALL types INCLUDING ClientEvent/SdkClientOptions/SdkClientLike/ClientFactory. Task 3 only imports + re-exports them, never edits events.ts. Removes the shared-file conflict. Cost if wrong: Task 3 reviewer flags a missing type; cheap. |
| Task 3 deletes agent.ts vs Task 6 main imports runAgent | temporal: main build red between Task 3–6 | Expected & documented in plan. Core tasks (3,4,5) gate on `npm run test` only; full build green again at Task 6. No action. |
| Task 6 creates renderer/global.d.ts vs Task 7 uses window.agentdesk | sequential producer→consumer | Clean. |
| Each task tests-vs-code | Task N test asserts the exact shape Task N code produces (checked per task) | Clean. |
| Task 5 manager vs Task 4 worker constructor | Worker(agentId,task,client,emit,persist?) matches manager.launch() | Clean. |
| Streaming semantics | events() = one generator for agent life; start() runs it once; send() only pushes input | Consistent across sdkClient/worker/manager. |

Clean apart from R-M1-1 (ruled before dispatch).

## Tasks
- Task 1: events.ts + eventBus.ts — pending
- Task 2: stateStore.ts — pending
- Task 3: sdkClient.ts (+ move resolveClaudeBinary, delete agent.ts) — pending
- Task 4: worker.ts — pending
- Task 5: agentManager.ts — pending
- Task 6: electron main+preload wiring — pending
- Task 7: renderer roster UI — pending
- DoD after Task 7: repackage + Khang smoke + whole-branch review + nk-test.

- Task 1: complete. Commit b7478eb. events.ts holds ALL types incl. client types (R-M1-1 OK); eventBus wraps node:events, 1 test RED->GREEN. Review: controller read diff (trivial types+emitter) — spec-compliant, quality OK.
- Task 2: complete. Commit abbb7b9. stateStore matches plan (atomic tmp+rename), 2 tests RED->GREEN; full suite 9 green. Review: controller read diff — spec-compliant. Note: subagent used "Co-Authored-By: Claude Haiku 5.5" (accurate to the worker model); left as-is, not amended.
- Task 3: complete. Commit dcf86bb. sdkClient streaming wrapper + PushQueue + resolveClaudeBinary moved; agent.ts/agent.test.ts removed. 4/4 + full suite 7/7 green.
  - R-M1-2 (plan defect fixed by implementer): plan's SdkClient had `private query` field shadowing the `query(text)` method -> renamed field to `stream`. No downstream impact: SdkClientLike exposes only the `query` method + `sessionId`/`cwd`/`events`/`interrupt`; Task 4/5 never touch the field. Build of main is red until Task 6 (expected: main still imports deleted runAgent).
- Task 4: complete. Commit f5a0437. worker.ts state machine + cost/token accumulation; send() only pushes input (loop from start() stays live). 3/3 + full 10/10 green. Constructor order (agentId,task,client,emit,persist?) confirmed for Task 5. Minor: implementer wrote test+impl together, skipped explicit RED step; code verbatim from plan, accepted.
- Task 5: complete. Commit 1fdf510. agentManager roster/create/stop/send/fork/resume/clear/list + cap; fork uses parent sessionId+forkSession, resume restores cost/tokens, list merges live+ended. 4/4 + full 14 tests (5 files) green. CORE DONE.
- Task 6: complete. Commit a10e27c. main setupCore (bus+store+manager), 7 IPC handlers, bus.on -> webContents.send("agent:event"); preload exposes 8 fns; renderer/global.d.ts added; agent:run/runAgent removed. Build green; tsc 1 expected error in renderer/main.ts (window.agentdesk.run) -> Task 7. Impl ruling: wired manager emit through bus.emit + bus.on(forward) since AgentManager takes emit fn not bus, and EventBus uses on/emit. OK, matches hub architecture.
- Task 7: complete. Commit 6371e69. renderer roster UI (cards, Stop/Send/Fork/Resume/Clear per status, live log via onEvent, escapeHtml on log — safer than plan). build + tsc 0 errors. ALL 7 TASKS DONE.
  - Known M1 UX limitation (not blocking): every event calls refresh() => full re-render, so text being typed in a "send" box + log scroll position are lost when another agent's event arrives. Fix in a later polish pass (targeted DOM update instead of full re-render).
- DoD phase: nk-test (full suite + coverage of new M1 core) -> whole-branch /code-review -> repackage -> Khang smoke.

## DoD + whole-branch review
- nk-test: 18/18 green (added 4 coverage cases, commit 90a80c6).
- /code-review medium over 4166d7e..HEAD: 4 findings.
  - FIXED: onAct missing try/catch (errors now alerted); PushQueue.push ignored closed flag (guard added). Commit <see git log>.
  - SKIPPED (M1-acceptable, logged as known limitations, overlapping rework): full re-render wipes typed "send" text + log scroll; refresh() does readFileSync + full DOM rebuild per event. Fix together in a later polish pass via per-agentId DOM updates (refresh only on structural events).
- After fixes: tsc clean, 18 tests green, build green.
- NEXT: repackage + Khang GUI smoke (create 2 agents parallel, stop, send-followup, fork, restart->ended+resume/clear). If green -> M1 DONE.

- M1 GUI SMOKE (Khang, 2026-12-08): dev app opens "agentdesk — nhiều agent", create works, agent runs (status working). Khang confirms done. M1 WALKING-MULTI-AGENT: DONE.
- Branch state: 8 commits on master (b7478eb..7e97ef1), NOT pushed (awaiting Khang per no-auto-push rule).
- Deferred to later polish pass: per-agentId DOM updates (fix re-render wiping typed text + per-event readFileSync). M2 next per spec: profiles/accounts + per-agent account picker (seeded by login/default).
