# M5 — UI workspace (React) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Biến renderer từ danh sách thẻ cấp dev thành workspace desktop React (sidebar agent + khung hội thoại có cấu trúc, markdown, tool-call/tool-result, gửi tiếp inline, panel account).

**Architecture:** Renderer chuyển sang React + Vite; consume `window.agentdesk` (preload/IPC giữ nguyên). "Bộ não" UI là 1 reducer thuần `state.ts` (test được); component là lớp vẽ mỏng. Lõi thêm 1 event `tool_result`.

**Tech Stack:** Electron 33 · electron-vite · React 18 · react-markdown 9 · TypeScript 5.6 · vitest 2.1.

**Spec:** `docs/specs/2026-12-08-m5-ui-workspace-design.md`

## Global Constraints
- Preload / IPC / `window.agentdesk` **giữ nguyên** (trừ việc event `tool_result` chảy qua `onEvent` sẵn có). `contextIsolation: true`, `nodeIntegration: false` giữ nguyên.
- `tier` và toàn bộ UI **cấm** đọc/log/hiện accessToken/refreshToken (chỉ dùng AccountView sẵn có).
- React dùng bản 18 (react-markdown 9 cần React 18). Không thêm dep ngoài danh sách spec.
- Output tool có thể rất to → block tool_use/tool_result mặc định gấp, cắt ~2000 ký tự.
- Markdown render qua `react-markdown` (không `dangerouslySetInnerHTML`).
- Conventional Commits tiếng Anh, mỗi commit nói rõ vấn đề giải quyết; kết thúc bằng `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.
- Reply/commit tiếng Việt-hoá theo style Khang không áp cho code/identifier (tiếng Anh).

---

### Task 1: React stack setup

**Files:**
- Modify: `package.json` (deps)
- Modify: `electron.vite.config.ts` (react plugin)
- Modify: `tsconfig.json` (jsx)
- Modify: `src/renderer/index.html` (root div + main.tsx)
- Create: `src/renderer/main.tsx`
- Create: `src/renderer/App.tsx` (bản tối thiểu)

**Interfaces:**
- Produces: `App` component mount được; build (`npm run build`) xanh; `window.agentdesk` vẫn gọi được từ renderer.

- [ ] **Step 1: Thêm dependency**

```bash
npm install react@^18.3.1 react-dom@^18.3.1 react-markdown@^9.0.1
npm install -D @vitejs/plugin-react@^4.3.0 @types/react@^18.3.0 @types/react-dom@^18.3.0
```

- [ ] **Step 2: Bật react plugin cho renderer**

Trong `electron.vite.config.ts`, import và thêm plugin vào renderer:

```ts
import react from "@vitejs/plugin-react";
// ...
  renderer: {
    root: "src/renderer",
    plugins: [react()],
    build: { rollupOptions: { input: "src/renderer/index.html" } },
  },
```

- [ ] **Step 3: Bật jsx trong tsconfig**

Thêm vào `compilerOptions`: `"jsx": "react-jsx"`.

- [ ] **Step 4: Sửa index.html mount React**

```html
<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>agentdesk</title></head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 5: main.tsx**

```tsx
import { createRoot } from "react-dom/client";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(<App />);
```

- [ ] **Step 6: App.tsx tối thiểu (chứng minh React + IPC chạy)**

```tsx
import { useEffect, useState } from "react";
import type { AgentView } from "../core/events";

export function App(): JSX.Element {
  const [agents, setAgents] = useState<AgentView[]>([]);
  useEffect(() => {
    window.agentdesk.list().then(setAgents);
  }, []);
  return (
    <div>
      <h1>agentdesk</h1>
      <p>{agents.length} agent</p>
    </div>
  );
}
```

- [ ] **Step 7: Build xanh**

Run: `npm run build`
Expected: build main/preload/renderer không lỗi. Xoá `src/renderer/global.d.ts` KHÔNG cần (vẫn dùng). Nếu `global.d.ts` import path cần, giữ nguyên.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat: move the renderer to react + vite"
```

---

### Task 2: Lõi — event `tool_result`

**Files:**
- Modify: `src/core/events.ts`
- Modify: `src/core/sdkClient.ts:108-127` (vòng map message)
- Modify: `src/core/worker.ts:51-68` (handle)
- Test: `src/core/worker.test.ts`, `src/core/sdkClient.test.ts` (tạo nếu chưa có)

**Interfaces:**
- Produces: `ClientEvent` và `AgentEvent` có biến thể `tool_result`; `worker` phát AgentEvent tool_result; `sdkClient` làm phẳng content mảng → string.

- [ ] **Step 1: Thêm type (events.ts)**

Vào union `AgentEvent` thêm:
```ts
  | { type: "tool_result"; agentId: string; toolUseId: string; content: string; isError: boolean }
```
Vào union `ClientEvent` thêm:
```ts
  | { type: "tool_result"; toolUseId: string; content: string; isError: boolean }
```

- [ ] **Step 2: Test worker map tool_result (viết trước)**

Trong `src/core/worker.test.ts` thêm test: fake client có `events()` yield 1 `{type:"tool_result", toolUseId:"t1", content:"hello", isError:false}` rồi kết thúc; chạy `start()`; assert `emit` nhận được `{type:"tool_result", agentId, toolUseId:"t1", content:"hello", isError:false}` và KHÔNG cộng cost/token.

- [ ] **Step 3: Chạy test đỏ**

Run: `npx vitest run src/core/worker.test.ts`
Expected: FAIL (worker chưa handle tool_result).

- [ ] **Step 4: worker.ts handle tool_result**

Thêm nhánh trong `handle()` (sau `tool_use`):
```ts
    } else if (ev.type === "tool_result") {
      this.emit({ type: "tool_result", agentId: this.agentId, toolUseId: ev.toolUseId, content: ev.content, isError: ev.isError });
```

- [ ] **Step 5: Test xanh**

Run: `npx vitest run src/core/worker.test.ts`
Expected: PASS.

- [ ] **Step 6: Test sdkClient flatten content (viết trước)**

sdkClient khó test trực tiếp (gọi SDK). Thay vì mock cả SDK, tách hàm thuần `flattenToolResult(block): {toolUseId, content, isError}` trong `sdkClient.ts` và export nó; test riêng:
- content string `"x"` → `"x"`.
- content mảng `[{type:"text",text:"a"},{type:"text",text:"b"}]` → `"a\nb"` (nối `\n`).
- `is_error: true` → `isError true`; thiếu → `false`.

```ts
export function flattenToolResult(block: any): { toolUseId: string; content: string; isError: boolean } {
  const c = block?.content;
  const content = typeof c === "string"
    ? c
    : Array.isArray(c)
      ? c.map((p: any) => (typeof p === "string" ? p : p?.text ?? "")).filter(Boolean).join("\n")
      : "";
  return { toolUseId: block?.tool_use_id ?? "", content, isError: block?.is_error ?? false };
}
```

- [ ] **Step 7: sdkClient map nhánh user message**

Trong vòng `for await (const msg of this.stream!)`, thêm sau nhánh `assistant`:
```ts
      } else if (msg?.type === "user") {
        for (const block of msg.message?.content ?? []) {
          if (block?.type === "tool_result") {
            const r = flattenToolResult(block);
            yield { type: "tool_result", toolUseId: r.toolUseId, content: r.content, isError: r.isError };
          }
        }
```

- [ ] **Step 8: Chạy toàn bộ test core**

Run: `npx vitest run src/core`
Expected: PASS hết (36 cũ + mới).

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat: surface tool results as agent events"
```

---

### Task 3: `state.ts` reducer (bộ não UI) + test

**Files:**
- Create: `src/renderer/state.ts`
- Test: `src/renderer/state.test.ts`

**Interfaces:**
- Consumes: `AgentEvent`, `AgentView`, `AccountView` từ `../core/events`.
- Produces: `type Block`, `interface UiState`, `initialState`, `reduce(state, action)`, `type Action`.

- [ ] **Step 1: Viết state.ts**

```ts
import type { AgentEvent, AgentView, AccountView } from "../core/events";

export type Block =
  | { kind: "text"; text: string }
  | { kind: "tool_use"; name: string; input: unknown }
  | { kind: "tool_result"; content: string; isError: boolean }
  | { kind: "result"; subtype: string; costUsd: number; inputTokens: number; outputTokens: number }
  | { kind: "error"; message: string };

export interface UiState {
  agents: Record<string, AgentView>;
  order: string[];
  transcripts: Record<string, Block[]>;
  accounts: AccountView[];
  selectedId: string | null;
}

export const initialState: UiState = { agents: {}, order: [], transcripts: {}, accounts: [], selectedId: null };

export type Action =
  | { type: "event"; event: AgentEvent }
  | { type: "setAgents"; agents: AgentView[] }
  | { type: "setAccounts"; accounts: AccountView[] }
  | { type: "select"; id: string | null };

function push(state: UiState, id: string, block: Block): Record<string, Block[]> {
  return { ...state.transcripts, [id]: [...(state.transcripts[id] ?? []), block] };
}

function viewFrom(e: Extract<AgentEvent, { type: "agent_created" }>): AgentView {
  return { agentId: e.agentId, task: e.task, status: "starting", costUsd: 0, tokens: 0, parentId: e.parentId ?? null, account: "default" };
}

export function reduce(state: UiState, action: Action): UiState {
  if (action.type === "select") return { ...state, selectedId: action.id };
  if (action.type === "setAccounts") return { ...state, accounts: action.accounts };
  if (action.type === "setAgents") {
    const agents: Record<string, AgentView> = {};
    const order: string[] = [];
    for (const v of action.agents) { agents[v.agentId] = v; order.push(v.agentId); }
    const selectedId = state.selectedId && agents[state.selectedId] ? state.selectedId : (order[0] ?? null);
    return { ...state, agents, order, selectedId };
  }
  const e = action.event;
  switch (e.type) {
    case "agent_created": {
      if (state.agents[e.agentId]) return state;
      return {
        ...state,
        agents: { ...state.agents, [e.agentId]: viewFrom(e) },
        order: [...state.order, e.agentId],
        transcripts: { ...state.transcripts, [e.agentId]: [] },
        selectedId: state.selectedId ?? e.agentId,
      };
    }
    case "agent_removed": {
      const agents = { ...state.agents }; delete agents[e.agentId];
      const transcripts = { ...state.transcripts }; delete transcripts[e.agentId];
      const order = state.order.filter((id) => id !== e.agentId);
      const selectedId = state.selectedId === e.agentId ? (order[0] ?? null) : state.selectedId;
      return { ...state, agents, order, transcripts, selectedId };
    }
    case "status_change": {
      const a = state.agents[e.agentId]; if (!a) return state;
      return { ...state, agents: { ...state.agents, [e.agentId]: { ...a, status: e.status } } };
    }
    case "text": {
      const t = state.transcripts[e.agentId] ?? [];
      const last = t[t.length - 1];
      if (last && last.kind === "text") {
        const merged = [...t.slice(0, -1), { kind: "text", text: last.text + e.text } as Block];
        return { ...state, transcripts: { ...state.transcripts, [e.agentId]: merged } };
      }
      return { ...state, transcripts: push(state, e.agentId, { kind: "text", text: e.text }) };
    }
    case "tool_use":
      return { ...state, transcripts: push(state, e.agentId, { kind: "tool_use", name: e.name, input: e.input }) };
    case "tool_result":
      return { ...state, transcripts: push(state, e.agentId, { kind: "tool_result", content: e.content, isError: e.isError }) };
    case "error":
      return { ...state, transcripts: push(state, e.agentId, { kind: "error", message: e.message }) };
    case "result": {
      const a = state.agents[e.agentId];
      const transcripts = push(state, e.agentId, { kind: "result", subtype: e.subtype, costUsd: e.costUsd, inputTokens: e.inputTokens, outputTokens: e.outputTokens });
      if (!a) return { ...state, transcripts };
      const agents = { ...state.agents, [e.agentId]: { ...a, costUsd: a.costUsd + e.costUsd, tokens: a.tokens + e.inputTokens + e.outputTokens } };
      return { ...state, transcripts, agents };
    }
    default:
      return state;
  }
}
```

- [ ] **Step 2: Test reducer (state.test.ts)**

```ts
import { describe, it, expect } from "vitest";
import { reduce, initialState, type UiState } from "./state";
import type { AgentEvent } from "../core/events";

const ev = (event: AgentEvent) => ({ type: "event" as const, event });

describe("reduce", () => {
  it("agent_created tự chọn khi chưa có selection", () => {
    const s = reduce(initialState, ev({ type: "agent_created", agentId: "a", task: "T", parentId: null }));
    expect(s.order).toEqual(["a"]);
    expect(s.selectedId).toBe("a");
  });

  it("gộp text delta liên tiếp vào 1 block", () => {
    let s = reduce(initialState, ev({ type: "agent_created", agentId: "a", task: "T", parentId: null }));
    s = reduce(s, ev({ type: "text", agentId: "a", text: "Hel" }));
    s = reduce(s, ev({ type: "text", agentId: "a", text: "lo" }));
    expect(s.transcripts["a"]).toEqual([{ kind: "text", text: "Hello" }]);
  });

  it("tool_use rồi text → 2 block tách", () => {
    let s = reduce(initialState, ev({ type: "agent_created", agentId: "a", task: "T", parentId: null }));
    s = reduce(s, ev({ type: "text", agentId: "a", text: "hi" }));
    s = reduce(s, ev({ type: "tool_use", agentId: "a", name: "Read", input: { p: 1 } }));
    s = reduce(s, ev({ type: "text", agentId: "a", text: "done" }));
    expect(s.transcripts["a"].map((b) => b.kind)).toEqual(["text", "tool_use", "text"]);
  });

  it("result cộng cost/token vào agent", () => {
    let s = reduce(initialState, ev({ type: "agent_created", agentId: "a", task: "T", parentId: null }));
    s = reduce(s, ev({ type: "result", agentId: "a", subtype: "success", costUsd: 0.5, inputTokens: 10, outputTokens: 20 }));
    expect(s.agents["a"].costUsd).toBeCloseTo(0.5);
    expect(s.agents["a"].tokens).toBe(30);
  });

  it("tool_result đẩy block", () => {
    let s = reduce(initialState, ev({ type: "agent_created", agentId: "a", task: "T", parentId: null }));
    s = reduce(s, ev({ type: "tool_result", agentId: "a", toolUseId: "t1", content: "out", isError: false }));
    expect(s.transcripts["a"]).toContainEqual({ kind: "tool_result", content: "out", isError: false });
  });

  it("agent_removed bỏ chọn và dồn selection", () => {
    let s: UiState = initialState;
    s = reduce(s, ev({ type: "agent_created", agentId: "a", task: "T", parentId: null }));
    s = reduce(s, ev({ type: "agent_removed", agentId: "a" }));
    expect(s.order).toEqual([]);
    expect(s.selectedId).toBeNull();
  });

  it("setAgents giữ selection nếu còn tồn tại", () => {
    let s = reduce(initialState, { type: "select", id: "b" });
    s = reduce(s, { type: "setAgents", agents: [
      { agentId: "a", task: "A", status: "ended", costUsd: 0, tokens: 0, parentId: null, account: "default" },
      { agentId: "b", task: "B", status: "ended", costUsd: 0, tokens: 0, parentId: null, account: "default" },
    ] });
    expect(s.selectedId).toBe("b");
  });
});
```

- [ ] **Step 3: Chạy test**

Run: `npx vitest run src/renderer/state.test.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: add ui transcript reducer with streaming text coalescing"
```

---

### Task 4: App wiring (useReducer + subscribe)

**Files:**
- Modify: `src/renderer/App.tsx`

**Interfaces:**
- Consumes: `reduce`, `initialState`, `Action` (Task 3).
- Produces: `App` giữ state qua `useReducer`, subscribe `onEvent`, nạp `list()`+`accounts.list()` lúc mount, render tạm dump (Sidebar/Conversation ở task sau). Export helper `dispatch` qua props cho component con bằng cách render trực tiếp.

- [ ] **Step 1: App.tsx**

```tsx
import { useEffect, useReducer } from "react";
import { reduce, initialState } from "./state";

export function App(): JSX.Element {
  const [state, dispatch] = useReducer(reduce, initialState);

  useEffect(() => {
    window.agentdesk.list().then((agents) => dispatch({ type: "setAgents", agents }));
    window.agentdesk.accounts.list().then((accounts) => dispatch({ type: "setAccounts", accounts }));
    window.agentdesk.onEvent((event) => {
      dispatch({ type: "event", event });
      if (event.type === "result") {
        window.agentdesk.accounts.list().then((accounts) => dispatch({ type: "setAccounts", accounts }));
      }
    });
  }, []);

  return (
    <div className="app">
      <pre>{JSON.stringify({ order: state.order, selectedId: state.selectedId }, null, 2)}</pre>
    </div>
  );
}
```

- [ ] **Step 2: Build + chạy app smoke**

Run: `npm run build`
Expected: xanh. (Smoke tay: `npm run dev`, tạo agent bằng app cũ không còn — sẽ có lại ở Task 5. Chỉ cần build xanh ở bước này.)

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: wire the app to the reducer and event stream"
```

---

### Task 5: Sidebar (composer + roster)

**Files:**
- Create: `src/renderer/Sidebar.tsx`
- Modify: `src/renderer/App.tsx` (render Sidebar, truyền state+dispatch)

**Interfaces:**
- Consumes: `UiState`, `Action` dispatch.
- Produces: `Sidebar({ state, dispatch })`: form tạo agent (task + chọn account + model optional), danh sách agent click chọn (highlight selected), badge status + account + cost/tok + dấu fork.

- [ ] **Step 1: Sidebar.tsx**

```tsx
import { useState } from "react";
import type { Dispatch } from "react";
import type { UiState, Action } from "./state";

export function Sidebar({ state, dispatch }: { state: UiState; dispatch: Dispatch<Action> }): JSX.Element {
  const [task, setTask] = useState("");
  const [account, setAccount] = useState("default");
  const [model, setModel] = useState("");
  const [err, setErr] = useState("");

  const accounts = state.accounts.length ? state.accounts.map((a) => a.name) : ["default"];

  async function create() {
    if (!task.trim()) return;
    try {
      await window.agentdesk.create(task.trim(), account, model || undefined);
      setTask(""); setErr("");
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <aside className="sidebar">
      <div className="composer">
        <textarea value={task} onChange={(e) => setTask(e.target.value)} placeholder="Giao việc cho agent mới…" rows={3} />
        <div className="row">
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="model (tuỳ chọn)" />
        </div>
        <button onClick={create}>+ Agent mới</button>
        {err && <div className="err">{err}</div>}
      </div>
      <ul className="roster">
        {state.order.map((id) => {
          const a = state.agents[id];
          return (
            <li key={id} className={id === state.selectedId ? "sel" : ""} onClick={() => dispatch({ type: "select", id })}>
              <div className="task">{a.task}</div>
              <div className="meta">
                <span className={"badge " + a.status}>{a.status}</span>
                <span>{a.account}</span>
                <span>${a.costUsd.toFixed(4)}</span>
                <span>{a.tokens} tok</span>
                {a.parentId && <span>fork</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
```

- [ ] **Step 2: App render Sidebar**

Thay `<pre>` bằng layout:
```tsx
  return (
    <div className="app">
      <Sidebar state={state} dispatch={dispatch} />
      <main className="main"><pre>selected: {state.selectedId}</pre></main>
    </div>
  );
```
(import Sidebar ở đầu file.)

- [ ] **Step 3: Build + smoke tạo agent**

Run: `npm run build` → xanh. Smoke tay `npm run dev`: tạo agent, thấy nó xuất hiện trong roster, click đổi selection.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: add sidebar composer and agent roster"
```

---

### Task 6: Conversation pane (transcript + blocks + input)

**Files:**
- Create: `src/renderer/Conversation.tsx`
- Modify: `src/renderer/App.tsx` (render Conversation thay `<pre>`)

**Interfaces:**
- Consumes: `UiState`, `Block`, `Action`.
- Produces: `Conversation({ state, dispatch })`: header (task/status/account/cost/tok + nút Dừng/Fork/Resume/Xoá theo status), transcript render từng Block (text→react-markdown, tool_use/tool_result gấp+cắt), input bar gửi tiếp. Empty state khi `selectedId==null`.

- [ ] **Step 1: Conversation.tsx**

```tsx
import { useState } from "react";
import type { Dispatch } from "react";
import Markdown from "react-markdown";
import type { UiState, Action, Block } from "./state";

const CLIP = 2000;

function Collapsible({ label, body, error }: { label: string; body: string; error?: boolean }): JSX.Element {
  const [open, setOpen] = useState(false);
  const shown = open ? body : body.slice(0, CLIP);
  return (
    <div className={"tool" + (error ? " toolerr" : "")}>
      <button className="toolhead" onClick={() => setOpen(!open)}>{open ? "▾" : "▸"} {label}</button>
      {<pre className="toolbody">{shown}{!open && body.length > CLIP ? "…" : ""}</pre>}
    </div>
  );
}

function BlockView({ b }: { b: Block }): JSX.Element {
  if (b.kind === "text") return <div className="msg"><Markdown>{b.text}</Markdown></div>;
  if (b.kind === "tool_use") return <Collapsible label={`🔧 ${b.name}`} body={JSON.stringify(b.input, null, 2)} />;
  if (b.kind === "tool_result") return <Collapsible label={b.isError ? "⚠ tool result" : "✓ tool result"} body={b.content} error={b.isError} />;
  if (b.kind === "result") return <div className="resultline">✓ {b.subtype} · ${b.costUsd.toFixed(4)} · {b.inputTokens + b.outputTokens} tok</div>;
  return <div className="errline">⚠ {b.message}</div>;
}

export function Conversation({ state, dispatch }: { state: UiState; dispatch: Dispatch<Action> }): JSX.Element {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const id = state.selectedId;
  if (!id) return <main className="main empty">Chọn một agent bên trái, hoặc tạo agent mới.</main>;
  const a = state.agents[id];
  const blocks = state.transcripts[id] ?? [];

  async function act(fn: () => Promise<unknown>, clear = false) {
    try { await fn(); if (clear) setText(""); setErr(""); } catch (e) { setErr((e as Error).message); }
  }

  return (
    <main className="main">
      <header className="chead">
        <div className="ctitle">{a.task}</div>
        <div className="cmeta">
          <span className={"badge " + a.status}>{a.status}</span>
          <span>{a.account}</span>
          <span>${a.costUsd.toFixed(4)}</span>
          <span>{a.tokens} tok</span>
        </div>
        <div className="cactions">
          {a.status === "ended"
            ? <>
                <button onClick={() => act(() => window.agentdesk.resume(id))}>Resume</button>
                <button onClick={() => act(() => window.agentdesk.clear(id))}>Xoá</button>
              </>
            : <button onClick={() => act(() => window.agentdesk.stop(id))}>Dừng</button>}
        </div>
      </header>
      <div className="transcript">
        {blocks.map((b, i) => <BlockView key={i} b={b} />)}
      </div>
      <div className="inputbar">
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Gửi tiếp…" rows={2} />
        <button disabled={!text.trim()} onClick={() => act(() => window.agentdesk.send(id, text), true)}>Gửi</button>
        <button disabled={!text.trim()} onClick={() => act(() => window.agentdesk.fork(id, text), true)}>Fork</button>
      </div>
      {err && <div className="err">{err}</div>}
    </main>
  );
}
```

- [ ] **Step 2: App render Conversation**

Thay `<main>` tạm bằng `<Conversation state={state} dispatch={dispatch} />` (import ở đầu).

- [ ] **Step 3: Build + smoke**

Run: `npm run build` → xanh. Smoke tay: tạo agent, thấy text stream render markdown, tool block gấp/mở, gửi tiếp, Dừng.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: add conversation transcript with markdown and tool blocks"
```

---

### Task 7: Accounts panel

**Files:**
- Create: `src/renderer/Accounts.tsx`
- Modify: `src/renderer/Sidebar.tsx` (render `<Accounts>` ở cuối)

**Interfaces:**
- Consumes: `state.accounts` (AccountView[]), `window.agentdesk.accounts`.
- Produces: `Accounts({ accounts, onChange })`: mỗi account 1 dòng `tên · tier · login? · tok/tuần` + nút Lệnh login / /usage (copy clipboard) / Xoá; form thêm account. `onChange` gọi lại để App nạp lại accounts.

- [ ] **Step 1: Accounts.tsx**

```tsx
import { useState } from "react";
import type { AccountView } from "../core/events";

async function copyCmd(what: string, cmd: string, setMsg: (s: string) => void) {
  try { await navigator.clipboard.writeText(cmd); setMsg(`${what}: đã copy lệnh — dán vào PowerShell.`); }
  catch { setMsg(`${what}: ${cmd}`); }
}

export function Accounts({ accounts, onChange }: { accounts: AccountView[]; onChange: () => void }): JSX.Element {
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");

  async function add() { if (!name.trim()) return; await window.agentdesk.accounts.create(name.trim()); setName(""); onChange(); }
  async function del(n: string) { await window.agentdesk.accounts.delete(n); onChange(); }
  async function login(n: string) { copyCmd("login", await window.agentdesk.accounts.loginHint(n), setMsg); }
  async function usage(n: string) { copyCmd("/usage", await window.agentdesk.accounts.usageHint(n), setMsg); }

  return (
    <details className="accounts">
      <summary>Accounts</summary>
      <div className="addacc">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="account mới" />
        <button onClick={add}>Thêm</button>
      </div>
      <ul>
        {accounts.map((a) => (
          <li key={a.name}>
            <span className="an">{a.name}</span>
            <span className="at">{a.tier ?? "—"}</span>
            <span>{a.loggedIn ? "đã login" : "chưa login"}</span>
            <span>{a.weeklyTokens} tok/tuần</span>
            <button onClick={() => login(a.name)}>Lệnh login</button>
            <button onClick={() => usage(a.name)}>/usage</button>
            <button onClick={() => del(a.name)}>Xoá</button>
          </li>
        ))}
      </ul>
      {msg && <div className="accmsg">{msg}</div>}
    </details>
  );
}
```

- [ ] **Step 2: Sidebar render Accounts**

Thêm ở cuối `<aside>`:
```tsx
      <Accounts accounts={state.accounts} onChange={() => window.agentdesk.accounts.list().then((accs) => dispatch({ type: "setAccounts", accounts: accs }))} />
```
(import Accounts.)

- [ ] **Step 3: Build + smoke**

Run: `npm run build` → xanh. Smoke tay: panel Accounts hiện tier + tok/tuần, nút login copy lệnh.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: add accounts panel with tier and weekly usage"
```

---

### Task 8: Styling + polish (xoá renderer cũ)

**Files:**
- Create: `src/renderer/styles.css`
- Modify: `src/renderer/main.tsx` (import css)
- Delete: `src/renderer/main.ts` (bản vanilla cũ)
- Modify: `src/renderer/global.d.ts` (giữ — vẫn khai báo `window.agentdesk`)

**Interfaces:**
- Produces: layout 2 cột thật (sidebar cố định + main co giãn), badge màu theo status, transcript dễ đọc, dark-ish nhẹ. App dùng được hằng ngày.

- [ ] **Step 1: styles.css** (layout grid 2 cột, badge màu theo `.starting/.working/.waiting_input/.error/.ended`, transcript khoảng cách thoáng, tool block nền xám gấp được, input bar dính đáy). Viết CSS thật, không inline.

```css
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.5 system-ui, sans-serif; color: #1a1a1a; }
.app { display: grid; grid-template-columns: 300px 1fr; height: 100vh; }
.sidebar { border-right: 1px solid #ddd; display: flex; flex-direction: column; overflow: auto; background: #fafafa; }
.composer { padding: 10px; display: flex; flex-direction: column; gap: 6px; border-bottom: 1px solid #eee; }
.composer textarea, .inputbar textarea { width: 100%; resize: vertical; }
.roster { list-style: none; margin: 0; padding: 0; flex: 1; }
.roster li { padding: 8px 10px; border-bottom: 1px solid #eee; cursor: pointer; }
.roster li.sel { background: #e8f0fe; }
.roster .task { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.roster .meta, .cmeta { display: flex; gap: 8px; flex-wrap: wrap; font-size: 12px; color: #666; }
.badge { padding: 0 6px; border-radius: 8px; color: #fff; font-size: 11px; }
.badge.starting { background: #999; } .badge.working { background: #1a73e8; }
.badge.waiting_input { background: #0a0; } .badge.error { background: #d33; } .badge.ended { background: #666; }
.main { display: flex; flex-direction: column; height: 100vh; overflow: hidden; }
.main.empty { align-items: center; justify-content: center; color: #888; }
.chead { padding: 10px 14px; border-bottom: 1px solid #ddd; display: flex; flex-direction: column; gap: 4px; }
.ctitle { font-weight: 700; } .cactions { display: flex; gap: 6px; }
.transcript { flex: 1; overflow: auto; padding: 14px; }
.msg { margin-bottom: 10px; }
.tool { background: #f3f3f3; border: 1px solid #e3e3e3; border-radius: 6px; margin: 6px 0; }
.tool.toolerr { background: #fdecea; border-color: #f5c6c2; }
.toolhead { width: 100%; text-align: left; background: none; border: none; padding: 6px 8px; cursor: pointer; font-weight: 600; }
.toolbody { margin: 0; padding: 0 8px 8px; white-space: pre-wrap; overflow-x: auto; font-size: 12px; }
.resultline { color: #0a7; font-size: 12px; margin: 6px 0; }
.errline, .err { color: #d33; }
.inputbar { display: flex; gap: 6px; padding: 10px 14px; border-top: 1px solid #ddd; }
.inputbar textarea { flex: 1; }
.accounts { padding: 10px; border-top: 1px solid #eee; }
.accounts ul { list-style: none; margin: 6px 0; padding: 0; }
.accounts li { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; font-size: 12px; padding: 4px 0; }
```

- [ ] **Step 2: main.tsx import css**

Thêm dòng đầu: `import "./styles.css";`

- [ ] **Step 3: Xoá renderer vanilla cũ**

```bash
git rm src/renderer/main.ts
```
Kiểm tra không còn chỗ nào tham chiếu `main.ts` (index.html đã trỏ `main.tsx` ở Task 1).

- [ ] **Step 4: Build + smoke toàn luồng**

Run: `npm run build` → xanh. Smoke tay (`npm run dev`): tạo 2 agent khác account, xem transcript markdown + tool block, gửi tiếp, fork, dừng, resume, xem Accounts. Xác nhận không còn `alert()`.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: style the workspace and drop the vanilla renderer"
```

---

## Self-Review (đã rà)
- **Spec coverage:** stack React (T1), tool_result lõi (T2), reducer+test (T3), wiring (T4), sidebar (T5), conversation+markdown+tool blocks (T6), accounts (T7), styling+bỏ alert+xoá vanilla (T8). Đủ mục spec.
- **Type consistency:** `Block`/`UiState`/`Action` định nghĩa ở T3, dùng nhất quán T4–T8. `window.agentdesk` khớp `global.d.ts` hiện có (create/stop/send/fork/resume/list/clear/accounts/onEvent).
- **tool_result** chảy qua `onEvent` sẵn có (AgentEvent mở rộng ở T2) → không cần IPC mới.
- **Placeholder:** không có TODO/TBD; mọi task có code thật + lệnh test/build.
