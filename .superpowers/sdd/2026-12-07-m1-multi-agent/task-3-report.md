# Task 3 report: sdkClient.ts
Status: DONE. Tests: 4/4 sdkClient, 7/7 full suite green. Build main is red (index.ts imports deleted runAgent) - expected, fixed in Task 6.
Done: sdkClient.test.ts (red first), sdkClient.ts (types imported from events.ts + re-exported), git rm agent.ts/agent.test.ts. events.ts untouched.
Deviation from plan code: private field `query` renamed to `stream`. The plan's field `query` shadowed the method `query(text)` (-> "c.query is not a function", 2 tests failed). Behaviour otherwise identical.
