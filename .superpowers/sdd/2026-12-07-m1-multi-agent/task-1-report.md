# Task 1 report: events.ts + eventBus.ts

**Status:** DONE

**Commit:** b7478eb `feat: add agent event types and event bus`

## Files created
- `src/core/events.ts`: all types from the "Interfaces chốt cứng" block, including the client types (`ClientEvent`, `SdkClientOptions`, `SdkClientLike`, `ClientFactory`) per decision R-M1-1. Types only, no logic.
- `src/core/eventBus.ts`: `EventBus` class wrapping `node:events`, with `on(fn): () => void` and `emit(e)`.
- `src/core/eventBus.test.ts`: the single test from plan Task 1 Step 2.

## Test results
- RED: `npm run test -- src/core/eventBus.test.ts` failed with "Failed to load url ./eventBus.js ... Does the file exist?" (before eventBus.ts existed).
- GREEN: same command, 1 test passed.
- Typecheck: `npx tsc --noEmit -p .` reported no errors in `src/core/events*` or `src/core/eventBus*`.

## Notes
- No `"type":"module"` added to package.json. Imports use the `.js` suffix.
- Commit message used the plan's text plus the Opus 4.8 Co-Authored-By line from the controller brief.
- Working tree still has unrelated pre-existing changes (`.superpowers/sdd/.../progress.md` modified, `docs/plans/` and `.superpowers/sdd/2026-12-07-m1-multi-agent/` untracked). Not touched or staged.
- Git warned about LF→CRLF on the new files. Harmless, but worth knowing if a `.gitattributes` is expected.
- Not pushed. Per the DoD in the plan, nk-test and /code-review were not run; that is the controller's call.
- Concerns: none.
