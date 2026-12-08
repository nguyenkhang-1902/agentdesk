# M1 — Multi-Agent Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chạy nhiều agent Claude song song trong một app Electron: tạo/dừng/gửi-tiếp/fork/resume, event live ra UI, lưu roster bền qua restart.

**Architecture:** Lõi TS thuần (không import Electron) gồm `events`/`eventBus`/`stateStore`/`sdkClient`/`worker`/`agentManager`. `sdkClient` bọc `query()` của Agent SDK ở **streaming-input mode** (prompt = `AsyncIterable<SDKUserMessage>`) để mở khoá đa-lượt + `.interrupt()`. Electron main sở hữu manager và chuyển event xuống renderer qua IPC; renderer vẽ roster.

**Tech Stack:** TypeScript 5.6, Electron 33, electron-vite, vitest 2.1, `@anthropic-ai/claude-agent-sdk ^0.3.337` (ESM-only, bọc binary theo nền tảng).

**Spec:** `docs/specs/2026-12-07-agentdesk-architecture.md` (M1 row + §3.1 modules + §4 SDK notes). Nguồn port ý tưởng: app Python `D:\Dev\agent-dashboard` (`manager.py`, `worker.py`, `sdk_client.py`, `state_store.py`, `types.py`).

## Global Constraints

- **Lõi không import Electron.** `core/*` chỉ import SDK + Node stdlib. Electron chỉ gọi vào core.
- **Bundle CJS.** Không thêm `"type":"module"` vào package.json (giữ preload sandbox + `__dirname`). SDK ESM-only → luôn nạp qua dynamic `import()`, không `require()`.
- **Bẫy `env` thay-thế:** khi set `env` cho SDK phải `{ ...process.env, ... }`, nếu không mất `PATH`.
- **Binary đóng gói:** luôn truyền `pathToClaudeCodeExecutable = resolveClaudeBinary()` (đã có từ M0) khi chạy SDK thật, để bản đóng gói exec được binary trong `app.asar.unpacked`.
- **Riêng tư:** không đọc/log/emit accessToken/refreshToken; không commit config-dir (`login/`, `.agentdesk/` đã trong `.gitignore`).
- **MAX_AGENTS = 3** (laptop 16GB; mỗi agent là 1 subprocess ~230MB+).
- **Test seam:** `sdkClient` nhận `queryFn` injectable (mặc định nạp SDK thật); `worker`/`agentManager` nhận client qua factory → unit test không gọi SDK thật.
- **Commit:** Conventional Commits tiếng Anh, nêu rõ vấn đề giải quyết. Kết thúc message bằng `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.
- **DoD:** sau khi code xong → `nk-test` xanh rồi `/code-review` (mức medium; high nếu đụng tiền/bảo mật).

---

## File Structure (M1)

- `src/core/events.ts` — **Create**: kiểu `AgentStatus`, `AgentEvent` (có `agentId`), `ClientEvent`, `AgentRecord`, `AgentView`.
- `src/core/eventBus.ts` — **Create**: emitter nhỏ bọc `node:events`.
- `src/core/stateStore.ts` — **Create**: JSON atomic (ghi `.tmp` → rename).
- `src/core/sdkClient.ts` — **Create**: wrapper streaming + `resolveClaudeBinary` (chuyển từ `agent.ts`) + `PushQueue` nội bộ.
- `src/core/worker.ts` — **Create**: vòng đời 1 agent (máy trạng thái, cộng dồn cost/token, persist).
- `src/core/agentManager.ts` — **Create**: roster + create/stop/send/fork/resume/list/clear + cap.
- `src/core/agent.ts` — **Delete** (runAgent của M0 bị thay bằng manager; `resolveClaudeBinary` + test chuyển sang `sdkClient`).
- `src/core/agent.test.ts` — **Delete** (test `resolveClaudeBinary`/`asarToUnpacked` chuyển sang `sdkClient.test.ts`).
- `src/main/index.ts` — **Modify**: dựng manager+store+bus; IPC `agent:create/stop/send/fork/resume/list/clear`; đẩy `agent:event`.
- `src/preload/index.ts` — **Modify**: expose `window.agentdesk.{create,stop,send,fork,resume,list,clear,onEvent}`.
- `src/renderer/index.html` — **Modify**: khung roster.
- `src/renderer/main.ts` — **Modify**: vẽ thẻ agent + nối IPC.
- Tests: `src/core/eventBus.test.ts`, `stateStore.test.ts`, `sdkClient.test.ts`, `worker.test.ts`, `agentManager.test.ts`.

**Interfaces chốt cứng (mọi task bám đúng tên/kiểu này):**

```ts
// events.ts
export type AgentStatus = "starting" | "working" | "waiting_input" | "error" | "ended";

export type AgentEvent =
  | { type: "agent_created"; agentId: string; task: string; parentId?: string | null }
  | { type: "agent_removed"; agentId: string }
  | { type: "status_change"; agentId: string; status: AgentStatus }
  | { type: "text"; agentId: string; text: string }
  | { type: "tool_use"; agentId: string; name: string; input: unknown }
  | { type: "result"; agentId: string; subtype: string; costUsd: number; inputTokens: number; outputTokens: number }
  | { type: "error"; agentId: string; message: string };

export interface AgentRecord {
  agentId: string;
  task: string;
  sessionId: string | null;
  status: AgentStatus;
  parentId: string | null;
  costUsd: number;
  tokens: number;
}

export interface AgentView {
  agentId: string;
  task: string;
  status: AgentStatus;
  costUsd: number;
  tokens: number;
  parentId: string | null;
}

// sdkClient.ts
export type ClientEvent =
  | { type: "text"; text: string }
  | { type: "tool_use"; name: string; input: unknown }
  | { type: "result"; subtype: string; costUsd: number; inputTokens: number; outputTokens: number };

export interface SdkClientOptions {
  resume?: string;
  forkSession?: boolean;
  cwd?: string;
  model?: string;
}

export interface SdkClientLike {
  sessionId: string | null;
  cwd?: string;
  query(text: string): void;      // đẩy 1 lượt user vào stream
  events(): AsyncGenerator<ClientEvent>;  // 1 generator cho cả đời agent
  interrupt(): Promise<void>;     // dừng + đóng stream
}

export type ClientFactory = (opts: SdkClientOptions) => SdkClientLike;
```

---

### Task 1: `events.ts` + `eventBus.ts` — nền tảng kiểu & bus

**Files:**
- Create: `src/core/events.ts`
- Create: `src/core/eventBus.ts`
- Test: `src/core/eventBus.test.ts`

**Interfaces:**
- Produces: toàn bộ kiểu trong khối "Interfaces chốt cứng" ở `events.ts`; lớp `EventBus` với `on(fn): () => void` và `emit(e: AgentEvent): void`.
- Consumes: không.

- [ ] **Step 1: Viết `events.ts`** (chỉ khai báo kiểu, không logic)

```ts
export type AgentStatus = "starting" | "working" | "waiting_input" | "error" | "ended";

export type AgentEvent =
  | { type: "agent_created"; agentId: string; task: string; parentId?: string | null }
  | { type: "agent_removed"; agentId: string }
  | { type: "status_change"; agentId: string; status: AgentStatus }
  | { type: "text"; agentId: string; text: string }
  | { type: "tool_use"; agentId: string; name: string; input: unknown }
  | { type: "result"; agentId: string; subtype: string; costUsd: number; inputTokens: number; outputTokens: number }
  | { type: "error"; agentId: string; message: string };

export interface AgentRecord {
  agentId: string;
  task: string;
  sessionId: string | null;
  status: AgentStatus;
  parentId: string | null;
  costUsd: number;
  tokens: number;
}

export interface AgentView {
  agentId: string;
  task: string;
  status: AgentStatus;
  costUsd: number;
  tokens: number;
  parentId: string | null;
}
```

- [ ] **Step 2: Viết test đỏ cho `eventBus`**

```ts
// src/core/eventBus.test.ts
import { describe, it, expect } from "vitest";
import { EventBus } from "./eventBus.js";
import type { AgentEvent } from "./events.js";

describe("EventBus", () => {
  it("delivers emitted events to subscribers and stops after unsubscribe", () => {
    const bus = new EventBus();
    const got: AgentEvent[] = [];
    const off = bus.on((e) => got.push(e));
    bus.emit({ type: "status_change", agentId: "a1", status: "working" });
    off();
    bus.emit({ type: "status_change", agentId: "a1", status: "ended" });
    expect(got).toHaveLength(1);
    expect(got[0]).toEqual({ type: "status_change", agentId: "a1", status: "working" });
  });
});
```

- [ ] **Step 3: Chạy test, xác nhận FAIL**

Run: `npm run test -- src/core/eventBus.test.ts`
Expected: FAIL ("Cannot find module './eventBus.js'").

- [ ] **Step 4: Viết `eventBus.ts`**

```ts
import { EventEmitter } from "node:events";
import type { AgentEvent } from "./events.js";

export class EventBus {
  private ee = new EventEmitter();
  on(fn: (e: AgentEvent) => void): () => void {
    this.ee.on("event", fn);
    return () => this.ee.off("event", fn);
  }
  emit(e: AgentEvent): void {
    this.ee.emit("event", e);
  }
}
```

- [ ] **Step 5: Chạy test, xác nhận PASS**

Run: `npm run test -- src/core/eventBus.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/core/events.ts src/core/eventBus.ts src/core/eventBus.test.ts
git commit -m "feat: add agent event types and event bus"
```

---

### Task 2: `stateStore.ts` — roster bền (atomic JSON)

**Files:**
- Create: `src/core/stateStore.ts`
- Test: `src/core/stateStore.test.ts`

**Interfaces:**
- Consumes: `AgentRecord` từ `events.ts`.
- Produces: `class StateStore` với `load(): AgentRecord[]`, `save(records: AgentRecord[]): void`, `upsert(r: AgentRecord): void`, `remove(agentId: string): void`.

- [ ] **Step 1: Viết test đỏ**

```ts
// src/core/stateStore.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { StateStore } from "./stateStore.js";
import type { AgentRecord } from "./events.js";

function rec(id: string, over: Partial<AgentRecord> = {}): AgentRecord {
  return { agentId: id, task: "t", sessionId: null, status: "working", parentId: null, costUsd: 0, tokens: 0, ...over };
}

describe("StateStore", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "agentdesk-"));
    file = path.join(dir, "state.json");
  });

  it("returns [] when file is missing or corrupt", () => {
    expect(new StateStore(file).load()).toEqual([]);
  });

  it("upsert adds then replaces by agentId; remove deletes; no leftover .tmp", () => {
    const s = new StateStore(file);
    s.upsert(rec("a1", { task: "first" }));
    s.upsert(rec("a2"));
    s.upsert(rec("a1", { task: "second" }));
    const loaded = s.load();
    expect(loaded).toHaveLength(2);
    expect(loaded.find((r) => r.agentId === "a1")!.task).toBe("second");
    s.remove("a2");
    expect(s.load().map((r) => r.agentId)).toEqual(["a1"]);
    expect(existsSync(file + ".tmp")).toBe(false);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));
});
```

(Thêm `afterEach` vào import từ vitest.)

- [ ] **Step 2: Chạy test, xác nhận FAIL**

Run: `npm run test -- src/core/stateStore.test.ts`
Expected: FAIL ("Cannot find module './stateStore.js'").

- [ ] **Step 3: Viết `stateStore.ts`**

```ts
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import type { AgentRecord } from "./events.js";

export class StateStore {
  constructor(private path: string) {}

  load(): AgentRecord[] {
    try {
      return JSON.parse(readFileSync(this.path, "utf8")) as AgentRecord[];
    } catch {
      return [];
    }
  }

  save(records: AgentRecord[]): void {
    const tmp = this.path + ".tmp";
    writeFileSync(tmp, JSON.stringify(records, null, 2));
    renameSync(tmp, this.path);
  }

  upsert(record: AgentRecord): void {
    this.save([...this.load().filter((r) => r.agentId !== record.agentId), record]);
  }

  remove(agentId: string): void {
    this.save(this.load().filter((r) => r.agentId !== agentId));
  }
}
```

- [ ] **Step 4: Chạy test, xác nhận PASS**

Run: `npm run test -- src/core/stateStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/stateStore.ts src/core/stateStore.test.ts
git commit -m "feat: persist agent roster with atomic json store"
```

---

### Task 3: `sdkClient.ts` — wrapper streaming + chuyển `resolveClaudeBinary`

**Files:**
- Create: `src/core/sdkClient.ts`
- Test: `src/core/sdkClient.test.ts`
- Delete: `src/core/agent.ts`, `src/core/agent.test.ts` (chuyển `resolveClaudeBinary`/`asarToUnpacked` + test của chúng vào file mới)

**Interfaces:**
- Consumes: `ClientEvent`, `SdkClientOptions`, `SdkClientLike` (khai trong file này); `AgentEvent` KHÔNG dùng ở đây.
- Produces: `class SdkClient implements SdkClientLike`; `export function resolveClaudeBinary(): string | undefined`; `export function asarToUnpacked(p: string): string`; `export type QueryFn`; `PushQueue` (nội bộ, không export).
- SDK facts (đã xác minh, không đoán): `query({ prompt, options })` với `prompt: string | AsyncIterable<SDKUserMessage>` trả về `Query extends AsyncGenerator<SDKMessage>` có `.interrupt()`. Streaming-input = truyền async iterable. 1 lượt user = `{ type:"user", message:{ role:"user", content:text }, parent_tool_use_id:null }`. `session_id` nằm ở message `system` (init, `msg.session_id`) và message `result` (`msg.session_id`). `result` mang `total_cost_usd` + `usage.{input_tokens,cache_creation_input_tokens,output_tokens}`. Options: `resume`, `forkSession`, `cwd`, `model`, `env`, `pathToClaudeCodeExecutable`.

- [ ] **Step 1: Viết test đỏ** (fake `queryFn` — không gọi SDK thật)

```ts
// src/core/sdkClient.test.ts
import { describe, it, expect } from "vitest";
import path from "node:path";
import { existsSync } from "node:fs";
import { SdkClient, resolveClaudeBinary, asarToUnpacked, type ClientEvent } from "./sdkClient.js";

// Fake Query: async-iterable các SDK message + interrupt()
function fakeQueryFn(messages: any[]) {
  let interrupted = false;
  return () => {
    const gen = (async function* () {
      for (const m of messages) {
        if (interrupted) return;
        yield m;
      }
    })();
    (gen as any).interrupt = async () => {
      interrupted = true;
    };
    return gen;
  };
}

describe("SdkClient.events", () => {
  it("maps assistant text, tool_use, result and captures session_id", async () => {
    const msgs = [
      { type: "system", subtype: "init", session_id: "sess-1" },
      { type: "assistant", message: { content: [{ type: "text", text: "hi" }, { type: "tool_use", name: "Read", input: { p: "x" } }] } },
      { type: "result", subtype: "success", session_id: "sess-1", total_cost_usd: 0.2, usage: { input_tokens: 10, cache_creation_input_tokens: 5, output_tokens: 7 } },
    ];
    const c = new SdkClient({}, fakeQueryFn(msgs) as any);
    const out: ClientEvent[] = [];
    c.query("do it");
    for await (const e of c.events()) out.push(e);
    expect(out).toEqual([
      { type: "text", text: "hi" },
      { type: "tool_use", name: "Read", input: { p: "x" } },
      { type: "result", subtype: "success", costUsd: 0.2, inputTokens: 15, outputTokens: 7 },
    ]);
    expect(c.sessionId).toBe("sess-1");
  });

  it("interrupt stops the stream", async () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ type: "assistant", message: { content: [{ type: "text", text: String(i) }] } }));
    const c = new SdkClient({}, fakeQueryFn(many) as any);
    c.query("go");
    const out: ClientEvent[] = [];
    for await (const e of c.events()) {
      out.push(e);
      await c.interrupt();
    }
    expect(out.length).toBeLessThan(100);
  });
});

describe("resolveClaudeBinary / asarToUnpacked", () => {
  it("finds the bundled claude binary on disk", () => {
    const bin = resolveClaudeBinary();
    expect(bin && existsSync(bin)).toBe(true);
    if (process.platform === "win32") expect(bin!.endsWith("claude.exe")).toBe(true);
  });
  it("redirects an app.asar path to app.asar.unpacked", () => {
    const s = path.sep;
    expect(asarToUnpacked(`C:${s}r${s}app.asar${s}n${s}claude.exe`)).toBe(`C:${s}r${s}app.asar.unpacked${s}n${s}claude.exe`);
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận FAIL**

Run: `npm run test -- src/core/sdkClient.test.ts`
Expected: FAIL ("Cannot find module './sdkClient.js'").

- [ ] **Step 3: Viết `sdkClient.ts`**

```ts
import path from "node:path";
import fs from "node:fs";
import type { ClientEvent, SdkClientOptions, SdkClientLike } from "./events.js";

// Hàng đợi push-được, là AsyncIterable<SDKUserMessage>: worker đẩy lượt, SDK đọc dần.
class PushQueue<T> {
  private items: T[] = [];
  private resolver: ((r: IteratorResult<T>) => void) | null = null;
  private closed = false;
  push(item: T): void {
    if (this.resolver) {
      const r = this.resolver;
      this.resolver = null;
      r({ value: item, done: false });
    } else {
      this.items.push(item);
    }
  }
  close(): void {
    this.closed = true;
    if (this.resolver) {
      const r = this.resolver;
      this.resolver = null;
      r({ value: undefined as any, done: true });
    }
  }
  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        if (this.items.length) return Promise.resolve({ value: this.items.shift()!, done: false });
        if (this.closed) return Promise.resolve({ value: undefined as any, done: true });
        return new Promise((resolve) => (this.resolver = resolve));
      },
    };
  }
}

export type QueryFn = (args: { prompt: AsyncIterable<any>; options?: any }) => AsyncIterable<any> & {
  interrupt?: () => Promise<unknown>;
};

// SDK ESM-only (sdk.mjs): nạp qua dynamic import() để không dính ERR_REQUIRE_ESM khi đóng gói.
async function loadRealQuery(): Promise<QueryFn> {
  const mod = await import("@anthropic-ai/claude-agent-sdk");
  return mod.query as unknown as QueryFn;
}

// Binary Claude bọc theo nền tảng: dev=hoisted cạnh sdk; đóng gói=nested trong node_modules của sdk & trong app.asar.
// Binary trong app.asar không exec được → trỏ sang bản app.asar.unpacked.
export function resolveClaudeBinary(): string | undefined {
  try {
    const sdkDir = path.dirname(require.resolve("@anthropic-ai/claude-agent-sdk"));
    const pkg = `claude-agent-sdk-${process.platform}-${process.arch}`;
    const bin = process.platform === "win32" ? "claude.exe" : "claude";
    const candidates = [
      path.join(sdkDir, "..", pkg, bin),
      path.join(sdkDir, "node_modules", "@anthropic-ai", pkg, bin),
    ];
    const found = candidates.find((c) => fs.existsSync(c));
    return found && asarToUnpacked(found);
  } catch {
    return undefined;
  }
}

export function asarToUnpacked(p: string): string {
  return p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}

function inputTokensOf(usage: any): number {
  return (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0);
}

export class SdkClient implements SdkClientLike {
  sessionId: string | null = null;
  readonly cwd?: string;
  private queue = new PushQueue<any>();
  private query?: AsyncIterable<any> & { interrupt?: () => Promise<unknown> };

  constructor(
    private opts: SdkClientOptions,
    private queryFn?: QueryFn,
  ) {
    this.cwd = opts.cwd;
  }

  query(text: string): void {
    this.queue.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null });
  }

  async *events(): AsyncGenerator<ClientEvent> {
    const queryFn = this.queryFn ?? (await loadRealQuery());
    const options: Record<string, unknown> = { env: { ...process.env } };
    if (this.opts.resume) options.resume = this.opts.resume;
    if (this.opts.forkSession) options.forkSession = true;
    if (this.opts.cwd) options.cwd = this.opts.cwd;
    if (this.opts.model) options.model = this.opts.model;
    if (!this.queryFn) {
      const bin = resolveClaudeBinary();
      if (bin) options.pathToClaudeCodeExecutable = bin;
    }
    this.query = queryFn({ prompt: this.queue, options }) as any;

    for await (const msg of this.query!) {
      if (msg?.type === "system" && msg.session_id) {
        this.sessionId = msg.session_id;
      } else if (msg?.type === "assistant") {
        for (const block of msg.message?.content ?? []) {
          if (block?.type === "text") yield { type: "text", text: block.text };
          else if (block?.type === "tool_use") yield { type: "tool_use", name: block.name, input: block.input };
        }
      } else if (msg?.type === "result") {
        if (msg.session_id) this.sessionId = msg.session_id;
        const u = msg.usage ?? {};
        yield {
          type: "result",
          subtype: msg.subtype ?? "success",
          costUsd: msg.total_cost_usd ?? 0,
          inputTokens: inputTokensOf(u),
          outputTokens: u.output_tokens ?? 0,
        };
      }
    }
  }

  async interrupt(): Promise<void> {
    await this.query?.interrupt?.();
    this.queue.close();
  }
}
```

(Chú ý: `ClientEvent`/`SdkClientOptions`/`SdkClientLike` được khai trong `events.ts` ở Task 1? KHÔNG — chúng thuộc `sdkClient`. Sửa Task 1 không chứa chúng. Để type nhất quán: đặt `ClientEvent`, `SdkClientOptions`, `SdkClientLike`, `ClientFactory` trong `events.ts` để cả `worker`/`manager` import chung. Task 1 §Interfaces đã gom chúng vào "Interfaces chốt cứng"; thêm chúng vào `events.ts` ở Task 1 Step 1.)

- [ ] **Step 4: Chuyển kiểu client vào `events.ts`**

Thêm vào cuối `src/core/events.ts` (nếu Task 1 chưa có):

```ts
export type ClientEvent =
  | { type: "text"; text: string }
  | { type: "tool_use"; name: string; input: unknown }
  | { type: "result"; subtype: string; costUsd: number; inputTokens: number; outputTokens: number };

export interface SdkClientOptions {
  resume?: string;
  forkSession?: boolean;
  cwd?: string;
  model?: string;
}

export interface SdkClientLike {
  sessionId: string | null;
  cwd?: string;
  query(text: string): void;
  events(): AsyncGenerator<ClientEvent>;
  interrupt(): Promise<void>;
}

export type ClientFactory = (opts: SdkClientOptions) => SdkClientLike;
```

Và trong `sdkClient.ts` import `ClientEvent, SdkClientOptions, SdkClientLike` từ `./events.js` (như Step 3 đã viết). Test import `ClientEvent` từ `./sdkClient.js` → re-export: thêm `export type { ClientEvent, SdkClientOptions, SdkClientLike } from "./events.js";` vào `sdkClient.ts`.

- [ ] **Step 5: Xoá `agent.ts` + `agent.test.ts`**

```bash
git rm src/core/agent.ts src/core/agent.test.ts
```

(Khối IPC trong `main/index.ts` còn import `runAgent` sẽ được sửa ở Task 6; tới Task 6 build mới xanh trở lại. Giữa Task 3–6, `npm run build` của main có thể đỏ — đó là dự kiến, chỉ chạy `npm run test` cho core.)

- [ ] **Step 6: Chạy test, xác nhận PASS**

Run: `npm run test -- src/core/sdkClient.test.ts`
Expected: PASS (4 ca).

- [ ] **Step 7: Commit**

```bash
git add src/core/sdkClient.ts src/core/sdkClient.test.ts src/core/events.ts
git commit -m "feat: streaming sdk client for multi-turn agents"
```

---

### Task 4: `worker.ts` — vòng đời 1 agent

**Files:**
- Create: `src/core/worker.ts`
- Test: `src/core/worker.test.ts`

**Interfaces:**
- Consumes: `SdkClientLike`, `ClientEvent`, `AgentEvent`, `AgentStatus` từ `events.ts`.
- Produces: `class Worker` với:
  - fields: `agentId: string`, `task: string`, `status: AgentStatus`, `costUsd: number`, `tokens: number`, `client: SdkClientLike`.
  - `constructor(agentId, task, client, emit: (e: AgentEvent) => void, persist?: (sessionId: string | null, status: AgentStatus) => void)`
  - `start(): Promise<void>` — set working, `client.query(task)`, chạy vòng lặp.
  - `send(text: string): Promise<void>` — chỉ khi status ∈ {waiting_input, error}; set working; `client.query(text)`.
  - `stop(): Promise<void>` — `client.interrupt()` rồi status "ended".
  - `AgentBusy` error khi send lúc đang working.
- Ngữ nghĩa: streaming mode → `events()` là 1 generator cho cả đời agent; `start()` khởi chạy vòng lặp đó; `send()` chỉ đẩy input (không mở vòng lặp mới). `tokens` cộng dồn = `inputTokens + outputTokens` mỗi `result` thành công; `costUsd` cộng dồn `result.costUsd`.

- [ ] **Step 1: Viết test đỏ** (fake client điều khiển được)

```ts
// src/core/worker.test.ts
import { describe, it, expect } from "vitest";
import { Worker, AgentBusy } from "./worker.js";
import type { AgentEvent, ClientEvent, SdkClientLike } from "./events.js";

// Fake client: đẩy ClientEvent theo kịch bản qua 1 PushQueue tối giản.
class FakeClient implements SdkClientLike {
  sessionId: string | null = "s1";
  cwd?: string;
  private buf: ClientEvent[] = [];
  private resolve: (() => void) | null = null;
  private done = false;
  query(_t: string): void {}
  feed(e: ClientEvent): void {
    this.buf.push(e);
    this.resolve?.();
    this.resolve = null;
  }
  finish(): void {
    this.done = true;
    this.resolve?.();
    this.resolve = null;
  }
  async *events(): AsyncGenerator<ClientEvent> {
    while (true) {
      while (this.buf.length) yield this.buf.shift()!;
      if (this.done) return;
      await new Promise<void>((r) => (this.resolve = r));
    }
  }
  async interrupt(): Promise<void> {
    this.finish();
  }
}

describe("Worker", () => {
  it("emits text, accumulates cost/tokens, goes waiting_input on success result", async () => {
    const c = new FakeClient();
    const events: AgentEvent[] = [];
    const persisted: Array<[string | null, string]> = [];
    const w = new Worker("a1", "task", c, (e) => events.push(e), (sid, st) => persisted.push([sid, st]));
    const run = w.start();
    c.feed({ type: "text", text: "hello" });
    c.feed({ type: "result", subtype: "success", costUsd: 0.1, inputTokens: 20, outputTokens: 5 });
    c.finish();
    await run;
    expect(w.costUsd).toBeCloseTo(0.1);
    expect(w.tokens).toBe(25);
    expect(w.status).toBe("waiting_input");
    expect(events.map((e) => e.type)).toContain("text");
    expect(events.map((e) => e.type)).toContain("result");
    expect(persisted.at(-1)).toEqual(["s1", "waiting_input"]);
  });

  it("send() rejects while working", async () => {
    const c = new FakeClient();
    const w = new Worker("a1", "task", c, () => {});
    const run = w.start(); // status -> working, loop chờ
    await expect(w.send("more")).rejects.toBeInstanceOf(AgentBusy);
    c.finish();
    await run;
  });

  it("stop() interrupts and sets ended", async () => {
    const c = new FakeClient();
    const w = new Worker("a1", "task", c, () => {});
    const run = w.start();
    await w.stop();
    await run;
    expect(w.status).toBe("ended");
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận FAIL**

Run: `npm run test -- src/core/worker.test.ts`
Expected: FAIL ("Cannot find module './worker.js'").

- [ ] **Step 3: Viết `worker.ts`**

```ts
import type { AgentEvent, AgentStatus, ClientEvent, SdkClientLike } from "./events.js";

export class AgentBusy extends Error {}

export class Worker {
  status: AgentStatus = "starting";
  costUsd = 0;
  tokens = 0;

  constructor(
    public agentId: string,
    public task: string,
    public client: SdkClientLike,
    private emit: (e: AgentEvent) => void,
    private persist?: (sessionId: string | null, status: AgentStatus) => void,
  ) {}

  private setStatus(status: AgentStatus): void {
    this.status = status;
    this.emit({ type: "status_change", agentId: this.agentId, status });
  }

  async start(): Promise<void> {
    this.setStatus("working");
    this.client.query(this.task);
    await this.run();
  }

  async send(text: string): Promise<void> {
    if (this.status !== "waiting_input" && this.status !== "error") {
      throw new AgentBusy(`agent ${this.agentId} is ${this.status}`);
    }
    this.setStatus("working");
    this.client.query(text);
    // vòng lặp events() vẫn đang chạy từ start(); chỉ đẩy input, không gọi run() lại
  }

  async stop(): Promise<void> {
    await this.client.interrupt();
    this.setStatus("ended");
  }

  private async run(): Promise<void> {
    try {
      for await (const ev of this.client.events()) this.handle(ev);
    } catch (e) {
      this.fail(e as Error);
    }
  }

  private handle(ev: ClientEvent): void {
    if (ev.type === "text") {
      if (this.status !== "working") this.setStatus("working");
      this.emit({ type: "text", agentId: this.agentId, text: ev.text });
    } else if (ev.type === "tool_use") {
      this.emit({ type: "tool_use", agentId: this.agentId, name: ev.name, input: ev.input });
    } else if (ev.type === "result") {
      this.emit({ type: "result", agentId: this.agentId, subtype: ev.subtype, costUsd: ev.costUsd, inputTokens: ev.inputTokens, outputTokens: ev.outputTokens });
      if (ev.subtype === "success") {
        this.costUsd += ev.costUsd;
        this.tokens += ev.inputTokens + ev.outputTokens;
        this.setStatus("waiting_input");
      } else {
        this.setStatus("error");
      }
      this.persist?.(this.client.sessionId, this.status);
    }
  }

  private fail(e: Error): void {
    this.setStatus("error");
    this.emit({ type: "error", agentId: this.agentId, message: e.message });
  }
}
```

- [ ] **Step 4: Chạy test, xác nhận PASS**

Run: `npm run test -- src/core/worker.test.ts`
Expected: PASS (3 ca).

- [ ] **Step 5: Commit**

```bash
git add src/core/worker.ts src/core/worker.test.ts
git commit -m "feat: agent worker with status machine and cost accounting"
```

---

### Task 5: `agentManager.ts` — roster + create/stop/send/fork/resume/list/clear

**Files:**
- Create: `src/core/agentManager.ts`
- Test: `src/core/agentManager.test.ts`

**Interfaces:**
- Consumes: `Worker` (Task 4), `StateStore` (Task 2), `ClientFactory`/`SdkClientOptions`/`SdkClientLike`/`AgentEvent`/`AgentView`/`AgentRecord`/`AgentStatus` (events.ts).
- Produces: `class AgentManager`:
  - `constructor(clientFactory: ClientFactory, store: StateStore, emit: (e: AgentEvent) => void, maxAgents = 3)`
  - `create(task: string, model?: string, cwd?: string): string` — cap, id ngắn, launch, record, emit `agent_created`.
  - `stop(agentId: string): Promise<void>` — worker.stop(), bỏ khỏi live, giữ record (status ended) để resume/clear.
  - `send(agentId: string, text: string): Promise<void>` — worker.send.
  - `fork(parentId: string, text: string): string` — cần parent live có sessionId; child dùng `resume=psid, forkSession:true, cwd=parent.cwd`.
  - `resume(agentId: string): string` — nạp record (status ended), launch lại `resume=record.sessionId`, khôi phục costUsd/tokens, emit `agent_created`.
  - `clear(agentId: string): void` — chỉ khi không live; `store.remove`, emit `agent_removed`.
  - `list(): AgentView[]` — live workers + record "ended" chưa có worker (map sang AgentView).
- Quy ước id: `Math.random().toString(16).slice(2, 10)` (8 hex).
- Launch: tạo client qua factory, tạo Worker với `persist` ghi record (agentId, task, sessionId, status, parentId, costUsd, tokens), `void worker.start()` (chạy nền, không await).

- [ ] **Step 1: Viết test đỏ** (fake factory + store thật trên tmp)

```ts
// src/core/agentManager.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AgentManager, TooManyAgents } from "./agentManager.js";
import { StateStore } from "./stateStore.js";
import type { AgentEvent, ClientEvent, SdkClientLike, SdkClientOptions } from "./events.js";

class FakeClient implements SdkClientLike {
  sessionId: string | null;
  cwd?: string;
  constructor(public opts: SdkClientOptions) {
    this.sessionId = opts.resume ?? "sess-new";
    this.cwd = opts.cwd;
  }
  query(_t: string): void {}
  async *events(): AsyncGenerator<ClientEvent> {
    // phát 1 result thành công ngay để worker chuyển waiting_input + lưu sessionId
    yield { type: "result", subtype: "success", costUsd: 0.05, inputTokens: 4, outputTokens: 1 };
    await new Promise<void>(() => {}); // treo như streaming còn mở
  }
  async interrupt(): Promise<void> {}
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("AgentManager", () => {
  let dir: string;
  let store: StateStore;
  let events: AgentEvent[];
  let factories: SdkClientOptions[];
  let mgr: AgentManager;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "agentdesk-"));
    store = new StateStore(path.join(dir, "state.json"));
    events = [];
    factories = [];
    mgr = new AgentManager(
      (opts) => {
        factories.push(opts);
        return new FakeClient(opts);
      },
      store,
      (e) => events.push(e),
      2,
    );
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("create respects the cap", () => {
    mgr.create("t1");
    mgr.create("t2");
    expect(() => mgr.create("t3")).toThrow(TooManyAgents);
    expect(mgr.list()).toHaveLength(2);
  });

  it("stop keeps an ended record that list() shows and clear() removes", async () => {
    const id = mgr.create("t1");
    await tick(); // để worker chạy result + persist
    await mgr.stop(id);
    const ended = mgr.list().find((v) => v.agentId === id)!;
    expect(ended.status).toBe("ended");
    mgr.clear(id);
    expect(mgr.list().find((v) => v.agentId === id)).toBeUndefined();
    expect(events.map((e) => e.type)).toContain("agent_removed");
  });

  it("resume relaunches with the stored session_id", async () => {
    const id = mgr.create("t1");
    await tick();
    await mgr.stop(id);
    factories.length = 0;
    mgr.resume(id);
    expect(factories.at(-1)!.resume).toBe("sess-new");
  });

  it("fork branches from a live parent's session with forkSession", async () => {
    const pid = mgr.create("parent");
    await tick(); // parent có sessionId
    factories.length = 0;
    const cid = mgr.fork(pid, "child task");
    expect(cid).not.toBe(pid);
    expect(factories.at(-1)).toMatchObject({ resume: "sess-new", forkSession: true });
    const view = mgr.list().find((v) => v.agentId === cid)!;
    expect(view.parentId).toBe(pid);
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận FAIL**

Run: `npm run test -- src/core/agentManager.test.ts`
Expected: FAIL ("Cannot find module './agentManager.js'").

- [ ] **Step 3: Viết `agentManager.ts`**

```ts
import { Worker } from "./worker.js";
import type { StateStore } from "./stateStore.js";
import type { AgentEvent, AgentRecord, AgentStatus, AgentView, ClientFactory } from "./events.js";

export class TooManyAgents extends Error {}

export class AgentManager {
  private workers = new Map<string, Worker>();
  private parent = new Map<string, string | null>();

  constructor(
    private clientFactory: ClientFactory,
    private store: StateStore,
    private emit: (e: AgentEvent) => void,
    private maxAgents = 3,
  ) {}

  private id(): string {
    return Math.random().toString(16).slice(2, 10);
  }

  private record(w: Worker): void {
    this.store.upsert({
      agentId: w.agentId,
      task: w.task,
      sessionId: w.client.sessionId,
      status: w.status,
      parentId: this.parent.get(w.agentId) ?? null,
      costUsd: w.costUsd,
      tokens: w.tokens,
    });
  }

  private launch(agentId: string, task: string, opts: { resume?: string; forkSession?: boolean; cwd?: string; model?: string }, parentId: string | null): Worker {
    this.parent.set(agentId, parentId);
    const client = this.clientFactory({ resume: opts.resume, forkSession: opts.forkSession, cwd: opts.cwd, model: opts.model });
    const w = new Worker(agentId, task, client, this.emit, () => this.record(w));
    this.workers.set(agentId, w);
    void w.start();
    return w;
  }

  create(task: string, model?: string, cwd?: string): string {
    if (this.workers.size >= this.maxAgents) throw new TooManyAgents(`max ${this.maxAgents} agents`);
    const agentId = this.id();
    const w = this.launch(agentId, task, { model, cwd }, null);
    this.record(w);
    this.emit({ type: "agent_created", agentId, task });
    return agentId;
  }

  async stop(agentId: string): Promise<void> {
    const w = this.workers.get(agentId);
    if (!w) return;
    await w.stop();
    this.record(w); // lưu status "ended" + cost/tokens cuối
    this.workers.delete(agentId);
  }

  async send(agentId: string, text: string): Promise<void> {
    const w = this.workers.get(agentId);
    if (!w) throw new Error(`no live agent ${agentId}`);
    await w.send(text);
  }

  fork(parentId: string, text: string): string {
    const parent = this.workers.get(parentId);
    if (!parent) throw new Error(`no live parent ${parentId}`);
    const psid = parent.client.sessionId;
    if (!psid) throw new Error("phiên cha chưa chạy xong lượt nào, chưa có gì để fork");
    if (this.workers.size >= this.maxAgents) throw new TooManyAgents(`max ${this.maxAgents} agents`);
    const childId = this.id();
    const w = this.launch(childId, text, { resume: psid, forkSession: true, cwd: parent.client.cwd }, parentId);
    this.record(w);
    this.emit({ type: "agent_created", agentId: childId, task: text, parentId });
    return childId;
  }

  resume(agentId: string): string {
    if (this.workers.has(agentId)) return agentId;
    if (this.workers.size >= this.maxAgents) throw new TooManyAgents(`max ${this.maxAgents} agents`);
    const rec = this.store.load().find((r) => r.agentId === agentId);
    if (!rec) throw new Error(`no record ${agentId}`);
    const w = this.launch(agentId, rec.task, { resume: rec.sessionId ?? undefined }, rec.parentId);
    w.costUsd = rec.costUsd;
    w.tokens = rec.tokens;
    this.record(w);
    this.emit({ type: "agent_created", agentId, task: rec.task });
    return agentId;
  }

  clear(agentId: string): void {
    if (this.workers.has(agentId)) throw new Error(`agent ${agentId} còn chạy, dừng trước đã`);
    this.store.remove(agentId);
    this.parent.delete(agentId);
    this.emit({ type: "agent_removed", agentId });
  }

  list(): AgentView[] {
    const live: AgentView[] = [...this.workers.values()].map((w) => ({
      agentId: w.agentId,
      task: w.task,
      status: w.status,
      costUsd: w.costUsd,
      tokens: w.tokens,
      parentId: this.parent.get(w.agentId) ?? null,
    }));
    const liveIds = new Set(this.workers.keys());
    const ended: AgentView[] = this.store
      .load()
      .filter((r: AgentRecord) => !liveIds.has(r.agentId))
      .map((r: AgentRecord) => ({
        agentId: r.agentId,
        task: r.task,
        status: "ended" as AgentStatus,
        costUsd: r.costUsd,
        tokens: r.tokens,
        parentId: r.parentId,
      }));
    return [...live, ...ended];
  }
}
```

- [ ] **Step 4: Chạy test, xác nhận PASS**

Run: `npm run test -- src/core/agentManager.test.ts`
Expected: PASS (4 ca).

- [ ] **Step 5: Chạy toàn bộ core test**

Run: `npm run test`
Expected: tất cả file test core PASS.

- [ ] **Step 6: Commit**

```bash
git add src/core/agentManager.ts src/core/agentManager.test.ts
git commit -m "feat: agent manager with roster, fork and resume"
```

---

### Task 6: Electron main + preload — nối manager, IPC, forward event

**Files:**
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`

**Interfaces:**
- Consumes: `AgentManager`, `StateStore`, `EventBus`, `SdkClient` (clientFactory = `(opts) => new SdkClient(opts)`), `AgentEvent`.
- Produces: IPC handlers `agent:create|stop|send|fork|resume|list|clear`; push `agent:event` xuống mọi renderer qua `webContents.send`; preload `window.agentdesk`.
- Dữ liệu app: `state.json` đặt tại `app.getPath("userData")`.

- [ ] **Step 1: Sửa `main/index.ts`** — thay handler `agent:run` của M0 bằng manager

```ts
// (giữ phần tạo BrowserWindow + __dirname của M0)
import { app, BrowserWindow, ipcMain } from "electron";
import path from "node:path";
import { AgentManager } from "../core/agentManager.js";
import { StateStore } from "../core/stateStore.js";
import { EventBus } from "../core/eventBus.js";
import { SdkClient } from "../core/sdkClient.js";
import type { AgentEvent } from "../core/events.js";

let manager: AgentManager;

function setupCore(): void {
  const bus = new EventBus();
  const store = new StateStore(path.join(app.getPath("userData"), "state.json"));
  manager = new AgentManager((opts) => new SdkClient(opts), store, (e: AgentEvent) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send("agent:event", e);
  });

  ipcMain.handle("agent:create", (_e, task: string, model?: string, cwd?: string) => manager.create(task, model, cwd));
  ipcMain.handle("agent:stop", (_e, id: string) => manager.stop(id));
  ipcMain.handle("agent:send", (_e, id: string, text: string) => manager.send(id, text));
  ipcMain.handle("agent:fork", (_e, id: string, text: string) => manager.fork(id, text));
  ipcMain.handle("agent:resume", (_e, id: string) => manager.resume(id));
  ipcMain.handle("agent:list", () => manager.list());
  ipcMain.handle("agent:clear", (_e, id: string) => manager.clear(id));
}

app.whenReady().then(() => {
  setupCore();
  createWindow(); // hàm tạo cửa sổ của M0
});
```

(Xoá import `runAgent` và handler `agent:run` cũ. Giữ nguyên `createWindow()` + `app.on("window-all-closed"...)` của M0.)

- [ ] **Step 2: Sửa `preload/index.ts`**

```ts
import { contextBridge, ipcRenderer } from "electron";
import type { AgentEvent, AgentView } from "../core/events.js";

contextBridge.exposeInMainWorld("agentdesk", {
  create: (task: string, model?: string, cwd?: string): Promise<string> => ipcRenderer.invoke("agent:create", task, model, cwd),
  stop: (id: string): Promise<void> => ipcRenderer.invoke("agent:stop", id),
  send: (id: string, text: string): Promise<void> => ipcRenderer.invoke("agent:send", id, text),
  fork: (id: string, text: string): Promise<string> => ipcRenderer.invoke("agent:fork", id, text),
  resume: (id: string): Promise<string> => ipcRenderer.invoke("agent:resume", id),
  list: (): Promise<AgentView[]> => ipcRenderer.invoke("agent:list"),
  clear: (id: string): Promise<void> => ipcRenderer.invoke("agent:clear", id),
  onEvent: (fn: (e: AgentEvent) => void): void => {
    ipcRenderer.on("agent:event", (_ev, e: AgentEvent) => fn(e));
  },
});
```

- [ ] **Step 3: Khai type window cho renderer** (nếu M0 có `src/renderer/global.d.ts`, cập nhật; nếu chưa, tạo)

```ts
// src/renderer/global.d.ts
import type { AgentEvent, AgentView } from "../core/events";
declare global {
  interface Window {
    agentdesk: {
      create(task: string, model?: string, cwd?: string): Promise<string>;
      stop(id: string): Promise<void>;
      send(id: string, text: string): Promise<void>;
      fork(id: string, text: string): Promise<string>;
      resume(id: string): Promise<string>;
      list(): Promise<AgentView[]>;
      clear(id: string): Promise<void>;
      onEvent(fn: (e: AgentEvent) => void): void;
    };
  }
}
export {};
```

- [ ] **Step 4: Build + typecheck**

Run: `npm run build && npx tsc --noEmit -p tsconfig.json`
Expected: build xanh (main/preload/renderer), tsc không lỗi. (Nếu renderer/main.ts của M0 còn gọi `window.agentdesk.run` → Task 7 sẽ thay; tạm thời có thể lỗi tsc ở renderer, chấp nhận tới hết Task 7.)

- [ ] **Step 5: Commit**

```bash
git add src/main/index.ts src/preload/index.ts src/renderer/global.d.ts
git commit -m "feat: wire agent manager into electron ipc and preload"
```

---

### Task 7: renderer — roster UI (thẻ agent, nút, log live)

**Files:**
- Modify: `src/renderer/index.html`
- Modify: `src/renderer/main.ts`

**Interfaces:**
- Consumes: `window.agentdesk.*`, `AgentEvent`, `AgentView`.
- Produces: UI roster. Vanilla DOM (không framework).
- Hành vi: ô nhập task + nút "Tạo agent"; danh sách thẻ, mỗi thẻ hiện id ngắn/task/trạng thái/cost/token + log cuộn + ô nhập gửi-tiếp + nút Dừng/Gửi/Fork/Resume/Xoá tuỳ trạng thái. Nghe `onEvent` để cập nhật.

- [ ] **Step 1: Sửa `index.html`** — khung tối giản

```html
<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>agentdesk M1</title></head>
  <body>
    <h1>agentdesk — nhiều agent</h1>
    <div>
      <input id="task" placeholder="Giao việc cho agent mới…" style="width: 60%" />
      <button id="create">Tạo agent</button>
    </div>
    <div id="roster"></div>
    <script type="module" src="./main.ts"></script>
  </body>
</html>
```

- [ ] **Step 2: Sửa `renderer/main.ts`** — vẽ roster từ `list()` + cập nhật theo event

```ts
import type { AgentEvent, AgentView } from "../core/events";

const roster = document.getElementById("roster")!;
const taskInput = document.getElementById("task") as HTMLInputElement;
const logs = new Map<string, string[]>();

function statusButtons(v: AgentView): string {
  if (v.status === "ended") return `<button data-act="resume">Resume</button><button data-act="clear">Xoá</button>`;
  if (v.status === "waiting_input" || v.status === "error")
    return `<input class="send" placeholder="gửi tiếp…" /><button data-act="send">Gửi</button><button data-act="fork">Fork</button><button data-act="stop">Dừng</button>`;
  return `<button data-act="stop">Dừng</button>`;
}

function render(views: AgentView[]): void {
  roster.innerHTML = "";
  for (const v of views) {
    const card = document.createElement("div");
    card.style.cssText = "border:1px solid #ccc;margin:8px;padding:8px";
    card.dataset.id = v.agentId;
    const line = `${v.agentId.slice(0, 6)} · ${v.status} · $${v.costUsd.toFixed(4)} · ${v.tokens} tok${v.parentId ? " · fork" : ""}`;
    card.innerHTML = `<b>${escapeHtml(v.task)}</b><br><small>${line}</small>
      <pre class="log" style="max-height:120px;overflow:auto;background:#f6f6f6">${(logs.get(v.agentId) ?? []).join("")}</pre>
      ${statusButtons(v)}`;
    card.addEventListener("click", (ev) => onAct(ev, v.agentId));
    roster.appendChild(card);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
}

async function onAct(ev: Event, id: string): Promise<void> {
  const btn = (ev.target as HTMLElement).closest("button");
  if (!btn) return;
  const card = (ev.currentTarget as HTMLElement);
  const text = (card.querySelector(".send") as HTMLInputElement | null)?.value ?? "";
  const act = btn.dataset.act;
  if (act === "stop") await window.agentdesk.stop(id);
  else if (act === "resume") await window.agentdesk.resume(id);
  else if (act === "clear") await window.agentdesk.clear(id);
  else if (act === "send" && text) await window.agentdesk.send(id, text);
  else if (act === "fork" && text) await window.agentdesk.fork(id, text);
  await refresh();
}

function appendLog(id: string, s: string): void {
  const arr = logs.get(id) ?? [];
  arr.push(s);
  logs.set(id, arr);
}

async function refresh(): Promise<void> {
  render(await window.agentdesk.list());
}

window.agentdesk.onEvent((e: AgentEvent) => {
  if (e.type === "text") appendLog(e.agentId, e.text);
  else if (e.type === "tool_use") appendLog(e.agentId, `\n[tool] ${e.name}\n`);
  else if (e.type === "result") appendLog(e.agentId, `\n— cost $${e.costUsd.toFixed(4)} · in ${e.inputTokens} · out ${e.outputTokens}\n`);
  else if (e.type === "error") appendLog(e.agentId, `\n[lỗi] ${e.message}\n`);
  void refresh();
});

document.getElementById("create")!.addEventListener("click", async () => {
  const task = taskInput.value.trim();
  if (!task) return;
  taskInput.value = "";
  try {
    await window.agentdesk.create(task);
  } catch (err) {
    alert((err as Error).message);
  }
  await refresh();
});

void refresh();
```

- [ ] **Step 3: Build + typecheck**

Run: `npm run build && npx tsc --noEmit -p tsconfig.json`
Expected: tất cả xanh.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/index.html src/renderer/main.ts
git commit -m "feat: multi-agent roster ui with per-agent log and controls"
```

- [ ] **Step 5: Smoke tay (Khang)** — việc này controller giao Khang chạy, subagent không làm:

```powershell
$env:CLAUDE_CONFIG_DIR="D:\Dev\agentdesk\login\default"; npm run dev
```

Xác nhận: tạo 2 agent cùng lúc → cả 2 stream song song; mỗi thẻ có cost/token; Dừng 1 agent → status ended; Gửi-tiếp cho agent đang chờ → chạy lượt mới; Fork tạo thẻ con; đóng app mở lại → roster cũ hiện "ended" + Resume/Xoá chạy được.

---

## Self-Review

**1. Spec coverage:**
- M1 "roster, tạo/dừng, event live, port manager/worker/eventBus/stateStore" → Task 1 (eventBus), Task 2 (stateStore), Task 3 (sdkClient), Task 4 (worker), Task 5 (manager), Task 6–7 (vỏ). ✓
- Đa-lượt/fork/resume (Khang chọn "Đầy đủ") → `send`/`fork`/`resume` ở Task 5, UI ở Task 7. ✓
- Restart hiện "ended" + xoá/resume tay → `list()` trộn record ended (Task 5), UI nút Resume/Xoá (Task 7). ✓
- Bẫy `env` spread, binary unpacked, SDK ESM dynamic import → Task 3 `events()` + `resolveClaudeBinary`. ✓
- Chỉ token tuyệt đối, không % → UI hiện `$cost · tok`. ✓

**2. Placeholder scan:** mọi step code có code thật; test có assertion thật; không "TBD". ✓

**3. Type consistency:**
- `ClientEvent`/`SdkClientOptions`/`SdkClientLike`/`ClientFactory` đặt ở `events.ts`, `sdkClient.ts` re-export cho test. Worker/Manager import từ `events.ts`. ✓
- `AgentEvent` có `agentId` ở mọi biến thể; worker emit đúng shape; renderer đọc `e.agentId`. ✓
- `AgentView` fields (agentId/task/status/costUsd/tokens/parentId) khớp giữa manager.list(), preload, renderer. ✓
- `AgentRecord` khớp giữa stateStore, manager.record(), resume(). ✓
- Worker constructor `(agentId, task, client, emit, persist?)` khớp manager.launch(). ✓
- `SdkClient.query(text)` đẩy input; `events()` 1 generator cả đời; worker.start() chạy 1 vòng, send() chỉ đẩy — nhất quán streaming. ✓

**Lưu ý thực thi:** giữa Task 3 (xoá agent.ts) và Task 6 (sửa IPC), build của main sẽ đỏ vì mất `runAgent`; đó là dự kiến — các task core (3,4,5) chỉ chạy `npm run test`, build đầy đủ xanh lại từ Task 6. Task 6 Step 4 lưu ý tsc renderer có thể đỏ tới hết Task 7.
