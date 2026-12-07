# agentdesk M0 (Walking Skeleton) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một app Electron bấm nút → chạy 1 agent Claude qua Agent SDK (bản TS) trong main process → stream câu trả lời ra cửa sổ, và đóng gói ra file chạy được.

**Architecture:** Lõi TS thuần (không import Electron) bọc `query()` của Agent SDK và map message → event đơn giản. Main process (Node) gọi lõi, đẩy event xuống renderer qua IPC; renderer (vanilla + Vite) hiển thị. Đây là "khuôn mặt" đầu tiên trên "bộ não" tách rời — đúng kiến trúc spec.

**Tech Stack:** TypeScript · Electron · electron-vite · electron-builder · `@anthropic-ai/claude-agent-sdk` · vitest (test lõi).

**Spec:** `D:\Dev\agentdesk\docs\specs\2026-12-07-agentdesk-architecture.md`

## Global Constraints
- Ngôn ngữ: **TypeScript**. UI: **vanilla + Vite** (không React).
- Bundle id (electron-builder `appId`): **`com.nk.agentdesk`**.
- Lõi (`src/core/**`) **không được import bất cứ thứ gì của `electron`** — giữ để sau gắn vỏ VSC.
- Agent SDK khi set `env` **thay thế toàn bộ** môi trường subprocess → **luôn** truyền `{ ...process.env, ... }`.
- `.gitignore` phải chặn `node_modules`, thư mục build (`out`, `dist`, `release`), và mọi config-dir/login.
- M0 **chỉ hỏi-đáp text** (không bật tool/permission — để M4); dựa vào `claude` đã đăng nhập sẵn trên máy (login riêng theo account là M2).
- Node **>= 20.19**.

## ⚠️ Prerequisite cần Khang duyệt TRƯỚC khi chạy Task 1
Cài 3 nhóm package (lần đầu, ~vài trăm MB vì Electron):
`electron`, `electron-vite`, `electron-builder`, `vite`, `typescript`, `vitest`, `@anthropic-ai/claude-agent-sdk`.
→ Không chạy `npm install` tới khi Khang đồng ý.

## File Structure (M0)
| File | Trách nhiệm |
|---|---|
| `package.json` | scripts (dev/build/package/test), deps |
| `electron.vite.config.ts` | cấu hình electron-vite (main/preload/renderer) |
| `electron-builder.config.cjs` | đóng gói; `appId`, `asarUnpack` cho binary SDK |
| `tsconfig.json` | TS config chung |
| `src/core/agent.ts` | **lõi**: `runAgent()` bọc `query()`, map message → `AgentEvent` |
| `src/core/agent.test.ts` | unit test lõi với fake query |
| `src/main/index.ts` | main process: tạo cửa sổ + đăng ký IPC gọi lõi |
| `src/preload/index.ts` | `contextBridge` phơi `window.agentdesk.run(...)` |
| `src/renderer/index.html` | khung UI |
| `src/renderer/main.ts` | UI: ô nhập + nút Run + vùng output, gọi bridge |
| `.gitignore` | chặn node_modules/build/login |

---

### Task 1: Scaffold dự án Electron + Vite + TS, mở được cửa sổ trống

**Files:**
- Create: `package.json`, `tsconfig.json`, `electron.vite.config.ts`, `.gitignore`
- Create: `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/main.ts`

**Interfaces:**
- Produces: app chạy `npm run dev` mở 1 cửa sổ Electron hiện chữ "agentdesk M0".

- [ ] **Step 1: Khởi tạo git + package.json**

```bash
cd /d/Dev/agentdesk
git init
```

`package.json`:
```json
{
  "name": "agentdesk",
  "version": "0.0.1",
  "description": "Personal desktop app to orchestrate Claude agents",
  "main": "out/main/index.js",
  "type": "module",
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "package": "electron-vite build && electron-builder",
    "test": "vitest run"
  },
  "devDependencies": {
    "electron": "^33.0.0",
    "electron-vite": "^2.3.0",
    "electron-builder": "^25.1.8",
    "vite": "^5.4.0",
    "typescript": "^5.6.0",
    "vitest": "^2.1.0"
  },
  "dependencies": {
    "@anthropic-ai/claude-agent-sdk": "latest"
  }
}
```
*(Bản `latest` của SDK sẽ được chốt số cụ thể sau khi install — ghi lại vào package.json.)*

- [ ] **Step 2: `.gitignore`**

```
node_modules/
out/
dist/
release/
*.log
.env
# never commit any login/config-dir
.agentdesk/
```

- [ ] **Step 3: `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "out",
    "types": ["node"]
  },
  "include": ["src"]
}
```

- [ ] **Step 4: `electron.vite.config.ts`**

```ts
import { defineConfig } from "electron-vite";

export default defineConfig({
  main: { build: { rollupOptions: { input: "src/main/index.ts" } } },
  preload: { build: { rollupOptions: { input: "src/preload/index.ts" } } },
  renderer: {
    root: "src/renderer",
    build: { rollupOptions: { input: "src/renderer/index.html" } },
  },
});
```

- [ ] **Step 5: main process mở cửa sổ** — `src/main/index.ts`

```ts
import { app, BrowserWindow } from "electron";
import { join } from "node:path";

function createWindow() {
  const win = new BrowserWindow({
    width: 900,
    height: 640,
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    win.loadFile(join(import.meta.dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(createWindow);
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
```

- [ ] **Step 6: preload tối thiểu** — `src/preload/index.ts`

```ts
// M0: để trống bridge ở đây, Task 3 sẽ thêm window.agentdesk
export {};
```

- [ ] **Step 7: renderer tĩnh** — `src/renderer/index.html`

```html
<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>agentdesk</title></head>
  <body>
    <h1>agentdesk M0</h1>
    <script type="module" src="./main.ts"></script>
  </body>
</html>
```

`src/renderer/main.ts`:
```ts
console.log("agentdesk renderer up");
```

- [ ] **Step 8: Cài deps (CẦN KHANG DUYỆT) + chạy thử**

```bash
npm install
npm run dev
```
Expected: cửa sổ Electron mở, hiện "agentdesk M0". (Smoke thủ công — M0 scaffold chưa có unit test.)

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "chore: scaffold electron + vite + typescript skeleton"
```

---

### Task 2: Lõi `runAgent` bọc Agent SDK, map message → event (TDD)

**Files:**
- Create: `src/core/agent.ts`
- Test: `src/core/agent.test.ts`

**Interfaces:**
- Produces:
  - `type AgentEvent = { type: "text"; text: string } | { type: "result"; costUsd: number; inputTokens: number; outputTokens: number }`
  - `type QueryFn = (args: { prompt: string; options?: any }) => AsyncIterable<any>`
  - `async function runAgent(prompt: string, emit: (e: AgentEvent) => void, opts?: { queryFn?: QueryFn; cwd?: string; model?: string }): Promise<void>`
- Consumes: `query` từ `@anthropic-ai/claude-agent-sdk` (chỉ làm default cho `queryFn`).

- [ ] **Step 1: Viết test đỏ** — `src/core/agent.test.ts`

```ts
import { describe, it, expect } from "vitest";
import { runAgent, type AgentEvent } from "./agent.js";

function fakeQuery(messages: any[]) {
  return async function* () {
    for (const m of messages) yield m;
  }();
}

describe("runAgent", () => {
  it("emits text blocks from assistant messages", async () => {
    const events: AgentEvent[] = [];
    await runAgent("hi", (e) => events.push(e), {
      queryFn: () => fakeQuery([
        { type: "assistant", message: { content: [
          { type: "text", text: "Hello" },
          { type: "text", text: " world" },
        ] } },
      ]),
    });
    expect(events).toEqual([
      { type: "text", text: "Hello" },
      { type: "text", text: " world" },
    ]);
  });

  it("emits a result event with cost and tokens (input = input + cache_creation, excludes cache_read)", async () => {
    const events: AgentEvent[] = [];
    await runAgent("hi", (e) => events.push(e), {
      queryFn: () => fakeQuery([
        { type: "result", total_cost_usd: 0.012,
          usage: { input_tokens: 100, cache_creation_input_tokens: 50,
                   cache_read_input_tokens: 999, output_tokens: 30 } },
      ]),
    });
    expect(events).toEqual([
      { type: "result", costUsd: 0.012, inputTokens: 150, outputTokens: 30 },
    ]);
  });

  it("passes env that keeps process.env (spread), with cwd/model", async () => {
    let captured: any = null;
    await runAgent("hi", () => {}, {
      cwd: "C:/proj", model: "claude-sonnet-5-5",
      queryFn: (args) => { captured = args; return fakeQuery([]); },
    });
    expect(captured.prompt).toBe("hi");
    expect(captured.options.cwd).toBe("C:/proj");
    expect(captured.options.model).toBe("claude-sonnet-5-5");
    // env must be spread from process.env, not a bare object (SDK replaces, not merges)
    expect(captured.options.env.PATH).toBe(process.env.PATH);
  });
});
```

- [ ] **Step 2: Chạy test cho chắc nó FAIL**

Run: `npm run test`
Expected: FAIL — `agent.ts` chưa có / `runAgent is not a function`.

- [ ] **Step 3: Viết lõi tối thiểu** — `src/core/agent.ts`

```ts
import { query as realQuery } from "@anthropic-ai/claude-agent-sdk";

export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "result"; costUsd: number; inputTokens: number; outputTokens: number };

export type QueryFn = (args: { prompt: string; options?: any }) => AsyncIterable<any>;

export async function runAgent(
  prompt: string,
  emit: (e: AgentEvent) => void,
  opts: { queryFn?: QueryFn; cwd?: string; model?: string } = {},
): Promise<void> {
  const queryFn = opts.queryFn ?? (realQuery as unknown as QueryFn);
  const options: Record<string, unknown> = {
    // SDK replaces the subprocess env when `env` is set — spread process.env or PATH is lost
    env: { ...process.env },
  };
  if (opts.cwd) options.cwd = opts.cwd;
  if (opts.model) options.model = opts.model;

  for await (const msg of queryFn({ prompt, options })) {
    if (msg?.type === "assistant") {
      for (const block of msg.message?.content ?? []) {
        if (block?.type === "text") emit({ type: "text", text: block.text });
      }
    } else if (msg?.type === "result") {
      const u = msg.usage ?? {};
      emit({
        type: "result",
        costUsd: msg.total_cost_usd ?? 0,
        inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
        outputTokens: u.output_tokens ?? 0,
      });
    }
  }
}
```
*(Hình dạng message `assistant`/`result` của SDK: khớp bản Python đang chạy; xác minh lại ở smoke Task 5 — nếu `content` nằm ở `msg.message.content` khác đi thì chỉnh ở đúng một chỗ này.)*

- [ ] **Step 4: Chạy test cho PASS**

Run: `npm run test`
Expected: PASS cả 3 test.

- [ ] **Step 5: Commit**

```bash
git add src/core/agent.ts src/core/agent.test.ts
git commit -m "feat(core): runAgent wraps Agent SDK query into simple events"
```

---

### Task 3: Nối lõi vào main process + IPC + preload bridge

**Files:**
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`

**Interfaces:**
- Consumes: `runAgent`, `AgentEvent` từ `src/core/agent.ts`.
- Produces: renderer có `window.agentdesk.run(prompt, onEvent, onDone)`.
  - Kênh IPC: renderer `invoke("agent:run", prompt)`; main gửi `webContents.send("agent:event", AgentEvent)` nhiều lần rồi resolve khi xong.

- [ ] **Step 1: Thêm IPC handler vào main** — `src/main/index.ts` (thêm vào, giữ phần tạo cửa sổ)

```ts
import { app, BrowserWindow, ipcMain } from "electron";
import { join } from "node:path";
import { runAgent } from "../core/agent.js";

// ...createWindow như Task 1...

ipcMain.handle("agent:run", async (event, prompt: string) => {
  await runAgent(prompt, (e) => event.sender.send("agent:event", e));
});

app.whenReady().then(createWindow);
```

- [ ] **Step 2: Preload phơi bridge an toàn** — `src/preload/index.ts`

```ts
import { contextBridge, ipcRenderer } from "electron";
import type { IpcRendererEvent } from "electron";

contextBridge.exposeInMainWorld("agentdesk", {
  run(prompt: string, onEvent: (e: unknown) => void): Promise<void> {
    const listener = (_: IpcRendererEvent, e: unknown) => onEvent(e);
    ipcRenderer.on("agent:event", listener);
    return ipcRenderer.invoke("agent:run", prompt).finally(() => {
      ipcRenderer.removeListener("agent:event", listener);
    });
  },
});
```

- [ ] **Step 3: Khai báo type cho window** — thêm cuối `src/preload/index.ts`

```ts
declare global {
  interface Window {
    agentdesk: { run(prompt: string, onEvent: (e: unknown) => void): Promise<void> };
  }
}
```

- [ ] **Step 4: Build cho chắc không lỗi type/compile**

Run: `npm run build`
Expected: build main + preload + renderer thành công, không lỗi TypeScript.

- [ ] **Step 5: Commit**

```bash
git add src/main/index.ts src/preload/index.ts
git commit -m "feat(main): expose agent:run over IPC via preload bridge"
```

---

### Task 4: UI renderer — ô nhập, nút Run, vùng output stream

**Files:**
- Modify: `src/renderer/index.html`
- Modify: `src/renderer/main.ts`

**Interfaces:**
- Consumes: `window.agentdesk.run`.

- [ ] **Step 1: Khung UI** — `src/renderer/index.html`

```html
<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>agentdesk</title></head>
  <body>
    <h1>agentdesk M0</h1>
    <textarea id="prompt" rows="3" style="width:100%" placeholder="Hỏi Claude..."></textarea>
    <button id="run">Run</button>
    <pre id="out" style="white-space:pre-wrap"></pre>
    <div id="meta"></div>
    <script type="module" src="./main.ts"></script>
  </body>
</html>
```

- [ ] **Step 2: Logic UI** — `src/renderer/main.ts`

```ts
const promptEl = document.getElementById("prompt") as HTMLTextAreaElement;
const runEl = document.getElementById("run") as HTMLButtonElement;
const outEl = document.getElementById("out") as HTMLPreElement;
const metaEl = document.getElementById("meta") as HTMLDivElement;

runEl.onclick = async () => {
  runEl.disabled = true;
  outEl.textContent = "";
  metaEl.textContent = "";
  try {
    await window.agentdesk.run(promptEl.value, (e: any) => {
      if (e.type === "text") outEl.textContent += e.text;
      else if (e.type === "result")
        metaEl.textContent = `cost $${e.costUsd} · in ${e.inputTokens} · out ${e.outputTokens}`;
    });
  } catch (err) {
    outEl.textContent += `\n[lỗi] ${String(err)}`;
  } finally {
    runEl.disabled = false;
  }
};
```

- [ ] **Step 3: Chạy thật 1 agent (smoke)**

Run: `npm run dev` → nhập "Chào, trả lời 1 câu" → bấm Run.
Expected: câu trả lời Claude **stream dần** ra vùng output; dòng meta hiện cost + tokens. (Cần `claude` đã đăng nhập trên máy.)
Nếu không ra chữ: xác minh lại hình dạng message trong `src/core/agent.ts` (chỗ `msg.message.content`) bằng cách log tạm `msg.type` rồi sửa đúng một chỗ.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/index.html src/renderer/main.ts
git commit -m "feat(renderer): prompt box streams one agent's reply"
```

---

### Task 5: Đóng gói ra file chạy được + smoke bản đóng gói

**Files:**
- Create: `electron-builder.config.cjs`

**Interfaces:** không có interface code; deliverable là file cài/portable chạy được.

- [ ] **Step 1: Cấu hình electron-builder** — `electron-builder.config.cjs`

```js
module.exports = {
  appId: "com.nk.agentdesk",
  productName: "agentdesk",
  directories: { output: "release" },
  files: ["out/**"],
  // Binary Claude Code của SDK phải nằm ngoài asar để subprocess chạy được
  asarUnpack: ["**/node_modules/@anthropic-ai/claude-agent-sdk/**"],
  win: { target: "portable" },
};
```

- [ ] **Step 2: Đóng gói**

```bash
npm run package
```
Expected: ra 1 file trong `release/` (portable `.exe` trên Windows).

- [ ] **Step 3: Smoke bản đóng gói (QUAN TRỌNG — mục tiêu rủi ro của M0)**

Chạy file portable trong `release/`. Nhập 1 câu → Run.
Expected: agent chạy, stream trả lời **trong bản đã đóng gói** (chứng minh binary SDK bọc theo app hoạt động, không phụ thuộc CLI cài sẵn).
Nếu lỗi "không tìm thấy binary": kiểm tra `asarUnpack` + `pathToClaudeCodeExecutable` (truyền đường dẫn binary đã unpack vào `options` của `runAgent`).

- [ ] **Step 4: Commit**

```bash
git add electron-builder.config.cjs package.json
git commit -m "build: package portable app with unpacked Agent SDK binary"
```

---

## Self-Review

**1. Spec coverage (M0 trong spec §8):**
- "Electron mở cửa sổ" → Task 1 ✅
- "bấm nút chạy 1 agent Claude" → Task 3 (IPC) + Task 4 (UI) ✅
- "stream output ra UI" → Task 4 ✅
- "SDK TS chạy trong main + binary bọc sẵn + IPC + đóng gói chạy được" → Task 2/3 (SDK trong main) + Task 5 (đóng gói + smoke binary) ✅
- Ràng buộc "lõi không import electron" → `src/core/agent.ts` chỉ import SDK ✅
- Ràng buộc "env spread process.env" → test Task 2 Step 1 khẳng định `env.PATH` ✅

**2. Placeholder scan:** không có TBD/TODO; mọi step code đều có nội dung thật. (Số version SDK để `latest` rồi ghi lại — đã nêu rõ, không phải placeholder logic.)

**3. Type consistency:** `AgentEvent`, `QueryFn`, `runAgent(prompt, emit, opts)` dùng nhất quán giữa Task 2 (định nghĩa), Task 3 (main gọi), Task 4 (UI đọc `e.type`/`e.text`/`e.costUsd`). Kênh IPC `agent:run` / `agent:event` khớp giữa Task 3 main và preload. ✅

**Rủi ro đã biết (xác minh ở smoke):** hình dạng message SDK (`msg.message.content`) và đường dẫn binary khi đóng gói — cả hai cô lập đúng một chỗ, có hướng sửa ghi trong Task 4 Step 3 và Task 5 Step 3.
