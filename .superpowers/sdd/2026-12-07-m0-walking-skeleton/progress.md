# SDD ledger — plan: D:\Dev\agentdesk\docs\plans\2026-12-07-m0-walking-skeleton.md

Project: agentdesk (greenfield, personal). Working dir: D:\Dev\agentdesk (no worktree — empty repo, nothing to protect; git init in Task 1, consent given by user).
Execution: subagent-driven. Controller session orchestrates.

## Conflict scan (pre-flight)
Tasks are strictly sequential, each builds on prior. Interfaces consistent (self-review in plan §Self-Review). No file touched by two tasks in a conflicting way. Clean.

## GUI-smoke note
Subagents cannot visually confirm the Electron window (Task 1 Step 8, Task 4 Step 3, Task 5 Step 3). Those steps are handed to Khang to run + confirm; subagents do code + `npm run build` + `vitest`.

## Tasks
- Task 1: Scaffold electron+vite+ts — complete. Impl commit 1b2475a (DONE_WITH_CONCERNS). Build passed, SDK pinned ^0.3.337.
  - Concern 2 (electron binary missing): FALSE — electron.exe present. No action.
  - Concern 1 (preload .mjs vs .js path mismatch): REAL. Controller fix 53829c3 — dropped "type":"module" → CJS main/preload (.js), import.meta.dirname→__dirname, keeps sandbox default. Rebuild → out/preload/index.js, build passes.
  - GUI smoke (window shows "agentdesk M0") still pending Khang.
- Task 2: core runAgent (TDD) — complete. Commit 98860c7. 3 tests pass (RED-first confirmed). agent.ts imports only SDK, env spread verified, no electron import. Controller read-review OK.
- Task 3: IPC + preload bridge — complete. Commit c00196c. build + tsc --noEmit clean. main adds ipcMain agent:run handler + runAgent import, __dirname preserved; preload has contextBridge window.agentdesk.run + global type. IPC round-trip pending GUI smoke. Controller review OK.
- Task 4: renderer UI — complete. Commit a058461. build + tsc clean. index.html + renderer/main.ts per plan; untouched main/preload/core. Controller review OK.
- All M0 code written (Task 1-4). GUI smoke GREEN (Khang, 2026-12-07): window "agentdesk M0" opens, real streamed reply, cost $0.11 / in 26418 / out 666. Covers Task 1 window + Task 3 IPC + Task 4 end-to-end.
  - Auth finding: default ~/.claude/.credentials.json is owned by the running desktop app (accessToken zeroed on disk, refresh rejected for the SDK subprocess). Fix: logged a dedicated account into gitignored D:\Dev\agentdesk\login\default via the bundled claude.exe; ran dev with CLAUDE_CONFIG_DIR pointed there. This dir = seed for M2 account #1. Controller fix f7bf8e1: added login/ to .gitignore (was NOT covered — plan/summary wrong; only .agentdesk/ was listed) so OAuth tokens never commit.
- Task 5: packaging — code complete, commit 45ac7df (BASE f7bf8e1). Packaged folder app built at release/win-unpacked/agentdesk.exe. GUI smoke of packaged app pending Khang.
  Rulings (plan defects found + fixed):
  - R1: Task 1 scaffold lacked externalizeDepsPlugin -> SDK inlined into out/main (903kB), fragile binary resolution when packaged. Fixed: externalizeDepsPlugin on main+preload -> main bundle 1.8kB, require("@anthropic-ai/claude-agent-sdk") kept external, binary resolves from node_modules. Cost if wrong: packaged app can't spawn binary; caught at smoke.
  - R2: electron-builder v25.1.8 does NOT auto-load electron-builder.config.cjs (first run output went to dist/, appId ignored). Fixed: pass --config explicitly in scripts. Verified config now loads (output=release).
  - R3: single-file portable/nsis target fails on winCodeSign darwin-symlink extraction ("A required privilege is not held") without Windows Developer Mode/admin. M0 goal (packaged app runs with bundled binary) met by the --dir folder build (release/win-unpacked). Single-file installer DEFERRED to a packaging-polish step requiring Developer Mode. Cost if wrong: none for M0.
  - R4: vitest default glob collected login/ config-dir plugin *.test.js (13 fail). Fixed: vitest.config.ts include src/**/*.test.ts. 3 core tests green.
  - Verified in release/win-unpacked: agentdesk.exe present; app.asar.unpacked/.../claude-agent-sdk-win32-x64/claude.exe on disk; SDK JS in both asar + unpacked.
- R5 (smoke #1 of packaged app, Khang): ERR_REQUIRE_ESM — CJS main require()'d the ESM-only SDK (sdk.mjs). Root cause of the earlier CJS decision colliding with the SDK being ESM. Fixed in src/core/agent.ts: load SDK via native dynamic import("@anthropic-ai/claude-agent-sdk") (lazy, only on real path; tests inject queryFn so unaffected). Verified out/main/index.js keeps `import(...)` (rollup dynamicImportInCjs) not require. Commit pending. Tests 3/3.
- R3 REVISED: winCodeSign darwin-symlink extraction failure blocks the FULL build (even --dir): electron-builder aborts before copying the Electron runtime (agentdesk.exe/dlls), so win-unpacked ends up incomplete. First run only got the exe by lucky ordering. REQUIRES Windows Developer Mode ON (grants SeCreateSymbolicLinkPrivilege to the user; no terminal elevation needed) OR an elevated run. Once on, `npm run package` produces full win-unpacked + the single-file portable. BLOCKING packaged smoke on Khang enabling Developer Mode.
- R6 (smoke #2 of packaged app, Khang): ERR_REQUIRE_ESM gone (import() fix works), but SDK's own binary path resolved INSIDE app.asar (`...app.asar\...\claude.exe`) -> "exists but failed to launch" (can't exec a file inside the asar archive). Root cause: bundled binary is unpacked to app.asar.unpacked, but the SDK computes the logical app.asar path. Fix in src/core/agent.ts: resolveClaudeBinary() finds the per-platform binary (dev=hoisted beside sdk, packaged=nested under sdk's node_modules), rewrites app.asar->app.asar.unpacked, and passes it as options.pathToClaudeCodeExecutable (only on real path; tests inject queryFn). Extracted asarToUnpacked() so the replace branch is unit-tested (dev has no app.asar to exercise it). Re-packaged -> portable 191MB + win-unpacked, binary on disk at app.asar.unpacked.
- Task 5: COMPLETE. DoD: nk-test 6/6 green (3 core + resolveClaudeBinary-on-disk + 2 asarToUnpacked branch tests). /code-review medium: 5 findings — 3 fixed (try/catch guard on resolve, inline require->top-level import, replace-branch test coverage), 2 skipped (silent-fallback log: SDK error already names the remedy; memoize existsSync: not a hot path). Packaged smoke was the M0 risk goal — proves Electron packaging + bundled SDK binary runs with no separately-installed CLI.
  - R5 revised note: the import() fix (R5) is folded into the same agent.ts commit as the binary-path fix (R6).
- M0 WALKING SKELETON: DONE. Button -> runs one Claude agent via bundled SDK -> streams text + token counts to renderer over IPC -> packaged exe runs the bundled binary. NEXT milestone: M1+ per docs/specs/2026-12-07-agentdesk-architecture.md (M2 profiles/accounts seeded by login/default).


- M0 PACKAGED SMOKE GREEN (Khang, 2026-12-07, committed code 4166d7e): real reply "Thu Hai", cost $0.207 / in 50071 / out 652, no error. DoD closed. M0 DONE.
