# Task 6 report
Status: DONE (with expected renderer tsc error)
- src/main/index.ts: setupCore() (EventBus + StateStore at userData/state.json + AgentManager with SdkClient factory), bus -> all windows `agent:event`, 7 ipc handlers; setupCore called before createWindow. Removed runAgent/agent:run. Note: AgentManager ctor takes emit fn (not bus), so passed `(e) => bus.emit(e)` and `bus.on(...)` for forwarding.
- src/preload/index.ts: 8-function bridge; removed old `declare global`.
- src/renderer/global.d.ts: new.
- npm run build: green (main, preload, renderer).
- tsc --noEmit: only error src/renderer/main.ts(11,28) `window.agentdesk.run` missing -> Task 7 rewrites.
