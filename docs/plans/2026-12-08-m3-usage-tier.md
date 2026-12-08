# M3 — Per-Account Weekly Usage + Tier Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đo token **per-account theo tuần** và hiển thị **tier** (Pro/Max) của mỗi account, kèm nút gợi lệnh `/usage` để Khang tự xem hạn mức thật. Chỉ hiện **token tuyệt đối, không %** (không biết trần tuần thật).

**Architecture:** Thêm `usageStore` (cộng dồn token per-account/tuần ISO, atomic JSON) và `tier` (đọc **chỉ** `subscriptionType` từ `.credentials.json`, cấm chạm token) vào core. Manager cộng usage khi agent có `result`. Electron main gộp `profiles + tier + usage` thành danh sách account giàu thông tin cho UI.

**Tech Stack:** TypeScript 5.6, Electron 33, vitest 2.1.

**Spec:** `docs/specs/2026-12-07-agentdesk-architecture.md` (M3 row, §3.1 usageStore/tier, §5, §6 usage.json, §7 bảo mật). Fact đã xác minh: `.credentials.json` có `claudeAiOauth.subscriptionType` (vd `"pro"`) + `rateLimitTier`; token nằm ở `accessToken`/`refreshToken` — **không đọc**.

## Global Constraints

- **Lõi không import Electron.** Nhận path qua tham số.
- **Bảo mật tier:** `tier` CHỈ đọc `claudeAiOauth.subscriptionType`. Cấm đọc/log/emit `accessToken`, `refreshToken`, `accountUuid`, `organizationUuid`. File thiếu/hỏng/không có field → trả `null`.
- **Atomic JSON:** usage.json ghi tmp rồi rename (như stateStore/profiles).
- **Token đếm:** mỗi `result` cộng `inputTokens + outputTokens` (khớp cách M1 đã đếm: input = input + cache_creation, bỏ cache_read — đã xử ở sdkClient).
- **Tuần ISO 8601** làm khoá (`YYYY-Www`).
- **Không budget/ngưỡng** (quyết định Khang) — chỉ số tuyệt đối.
- **Commit:** Conventional Commits tiếng Anh, kết thúc `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.
- **DoD:** `nk-test` xanh → `/code-review` (medium — đụng đọc file login nên soát kỹ bảo mật).

---

## File Structure (M3)

- `src/core/usageStore.ts` — **Create**: `UsageStore` + `isoWeek`.
- `src/core/tier.ts` — **Create**: `readTier`.
- `src/core/profiles.ts` — **Modify**: thêm `usageHint(name)` (như loginHint nhưng `/usage`).
- `src/core/events.ts` — **Modify**: thêm `AccountView` (name, loggedIn, tier, weeklyTokens).
- `src/core/agentManager.ts` — **Modify**: constructor + `addUsage?: (account, tokens) => void`; cộng usage khi result (bọc emit per-agent); cập nhật test.
- `src/main/index.ts` — **Modify**: dựng `UsageStore`; truyền `addUsage`; `accounts:list` gộp tier + weeklyTokens; IPC `accounts:usageHint`.
- `src/preload/index.ts` — **Modify**: `accounts.list` trả `AccountView[]`; thêm `accounts.usageHint`.
- `src/renderer/global.d.ts` — **Modify**: type AccountView + usageHint.
- `src/renderer/index.html` / `main.ts` — **Modify**: panel accounts hiện tier + token tuần + nút /usage.
- Tests: `usageStore.test.ts`, `tier.test.ts` (Create); cập nhật `profiles.test.ts`, `agentManager.test.ts`.

**Interfaces chốt cứng:**

```ts
// events.ts
export interface AccountView { name: string; loggedIn: boolean; tier: string | null; weeklyTokens: number; }

// usageStore.ts
export function isoWeek(d: Date): string;  // "YYYY-Www"
export class UsageStore {
  constructor(path: string);
  add(account: string, tokens: number, now?: Date): void;
  thisWeek(account: string, now?: Date): number;
}

// tier.ts
export function readTier(configDir: string): string | null;  // chỉ subscriptionType -> nhãn; null nếu thiếu/hỏng

// profiles.ts (thêm)
usageHint(name: string): string;  // lệnh PowerShell: set CLAUDE_CONFIG_DIR + chạy claude rồi /usage
```

---

### Task 1: `usageStore.ts` — token per-account theo tuần

**Files:** Create `src/core/usageStore.ts`, `src/core/usageStore.test.ts`.

**Interfaces:** Produces `UsageStore` + `isoWeek` (xem chốt cứng). Consumes: Node stdlib.

- [ ] **Step 1: Test đỏ**

```ts
// src/core/usageStore.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { UsageStore, isoWeek } from "./usageStore.js";

describe("isoWeek", () => {
  it("formats ISO-8601 week keys", () => {
    expect(isoWeek(new Date("2026-01-01T00:00:00Z"))).toBe("2026-W01"); // thứ 5 -> tuần 1
    expect(isoWeek(new Date("2026-12-08T00:00:00Z"))).toBe("2026-W50");
  });
});

describe("UsageStore", () => {
  let dir: string, file: string, u: UsageStore;
  const wk = new Date("2026-12-08T00:00:00Z"); // 2026-W50
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "agentdesk-usage-"));
    file = path.join(dir, "usage.json");
    u = new UsageStore(file);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("accumulates tokens per account per week and persists atomically", () => {
    u.add("default", 100, wk);
    u.add("default", 50, wk);
    u.add("work", 10, wk);
    expect(u.thisWeek("default", wk)).toBe(150);
    expect(u.thisWeek("work", wk)).toBe(10);
    expect(u.thisWeek("ghost", wk)).toBe(0);
    expect(existsSync(file + ".tmp")).toBe(false);
    // tải lại từ đĩa
    expect(new UsageStore(file).thisWeek("default", wk)).toBe(150);
  });

  it("separates weeks", () => {
    u.add("default", 100, new Date("2026-12-01T00:00:00Z")); // W49
    expect(u.thisWeek("default", new Date("2026-12-08T00:00:00Z"))).toBe(0); // W50
  });
});
```

- [ ] **Step 2: FAIL** — `npm run test -- src/core/usageStore.test.ts`

- [ ] **Step 3: Viết `usageStore.ts`**

```ts
import { readFileSync, writeFileSync, renameSync } from "node:fs";

export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7; // CN=7
  t.setUTCDate(t.getUTCDate() + 4 - day); // về thứ 5 cùng tuần ISO
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

interface UsageData {
  weeks: Record<string, Record<string, number>>; // account -> isoweek -> tokens
}

export class UsageStore {
  private data: UsageData;

  constructor(private path: string) {
    this.data = this.load();
  }

  private load(): UsageData {
    try {
      const d = JSON.parse(readFileSync(this.path, "utf8"));
      if (d && typeof d === "object" && d.weeks) return d as UsageData;
    } catch {
      /* missing/corrupt */
    }
    return { weeks: {} };
  }

  private save(): void {
    const tmp = this.path + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.path);
  }

  add(account: string, tokens: number, now: Date = new Date()): void {
    const wk = isoWeek(now);
    const acc = (this.data.weeks[account] ??= {});
    acc[wk] = (acc[wk] ?? 0) + tokens;
    this.save();
  }

  thisWeek(account: string, now: Date = new Date()): number {
    return this.data.weeks[account]?.[isoWeek(now)] ?? 0;
  }
}
```

- [ ] **Step 4: PASS** — `npm run test -- src/core/usageStore.test.ts` và `npm run test` toàn bộ xanh.

- [ ] **Step 5: Commit**

```bash
git add src/core/usageStore.ts src/core/usageStore.test.ts
git commit -m "feat: meter per-account token usage by iso week"
```

---

### Task 2: `tier.ts` + `profiles.usageHint`

**Files:** Create `src/core/tier.ts`, `src/core/tier.test.ts`; Modify `src/core/profiles.ts`, `src/core/profiles.test.ts`.

**Interfaces:** `readTier(configDir): string | null`; `Profiles.usageHint(name): string`.

- [ ] **Step 1: Test đỏ cho tier**

```ts
// src/core/tier.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { readTier } from "./tier.js";

describe("readTier", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "agentdesk-tier-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const write = (obj: unknown) => writeFileSync(path.join(dir, ".credentials.json"), JSON.stringify(obj));

  it("maps subscriptionType to a label", () => {
    write({ claudeAiOauth: { subscriptionType: "pro", accessToken: "SECRET" } });
    expect(readTier(dir)).toBe("Pro");
    write({ claudeAiOauth: { subscriptionType: "max" } });
    expect(readTier(dir)).toBe("Max");
  });

  it("returns null when file/field missing or corrupt", () => {
    expect(readTier(dir)).toBeNull(); // không có file
    write({ claudeAiOauth: {} });
    expect(readTier(dir)).toBeNull();
    writeFileSync(path.join(dir, ".credentials.json"), "{ broken");
    expect(readTier(dir)).toBeNull();
  });
});
```

- [ ] **Step 2: FAIL** — `npm run test -- src/core/tier.test.ts`

- [ ] **Step 3: Viết `tier.ts`**

```ts
import { readFileSync } from "node:fs";
import path from "node:path";

// Nhãn tier từ subscriptionType. CHỈ đọc field này — không chạm accessToken/refreshToken/uuid.
const LABELS: Record<string, string> = { pro: "Pro", max: "Max", max_20x: "Max 20x", free: "Free" };

export function readTier(configDir: string): string | null {
  try {
    const j = JSON.parse(readFileSync(path.join(configDir, ".credentials.json"), "utf8"));
    const sub = j?.claudeAiOauth?.subscriptionType;
    if (typeof sub !== "string" || !sub) return null;
    return LABELS[sub] ?? sub.charAt(0).toUpperCase() + sub.slice(1);
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: PASS tier** — `npm run test -- src/core/tier.test.ts`

- [ ] **Step 5: Thêm `usageHint` vào `profiles.ts` + test**

Trong `profiles.ts`, refactor nhẹ: tách phần chung của `loginHint` rồi thêm `usageHint`:

```ts
  private hint(name: string, slash: string): string {
    const bin = resolveClaudeBinary();
    const cmd = bin ? `& "${bin}"` : "claude";
    return `$env:CLAUDE_CONFIG_DIR="${this.dirOf(name)}"; ${cmd}   # rồi gõ ${slash}`;
  }
  loginHint(name: string): string {
    return this.hint(name, "/login");
  }
  usageHint(name: string): string {
    return this.hint(name, "/usage");
  }
```

Thêm vào `profiles.test.ts`:

```ts
  it("usageHint points at the account dir and mentions /usage", () => {
    p.create("work");
    const h = p.usageHint("work");
    expect(h).toContain("CLAUDE_CONFIG_DIR");
    expect(h).toContain(path.join(root, "work"));
    expect(h).toContain("/usage");
  });
```

- [ ] **Step 6: PASS** — `npm run test` toàn bộ xanh.

- [ ] **Step 7: Commit**

```bash
git add src/core/tier.ts src/core/tier.test.ts src/core/profiles.ts src/core/profiles.test.ts
git commit -m "feat: read account tier and add a /usage hint"
```

---

### Task 3: Nối usage vào manager + main gộp tier/usage + IPC

**Files:** Modify `src/core/events.ts`, `src/core/agentManager.ts`, `src/core/agentManager.test.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/global.d.ts`.

**Interfaces:** `AccountView` (events.ts); `AgentManager` constructor + `addUsage?: (account: string, tokens: number) => void` (sau `configDirFor`); gọi `addUsage(account, in+out)` khi `result`.

- [ ] **Step 1: Sửa `events.ts`** — thêm:

```ts
export interface AccountView {
  name: string;
  loggedIn: boolean;
  tier: string | null;
  weeklyTokens: number;
}
```

- [ ] **Step 2: Sửa `agentManager.test.ts`** — thêm ca addUsage, chạy FAIL

```ts
it("adds account usage when an agent produces a result", async () => {
  const added: Array<[string, number]> = [];
  const mgr2 = new AgentManager(
    (opts) => new FakeClient(opts),
    store,
    () => {},
    3,
    () => "/cfg",
    (acc: string, tok: number) => added.push([acc, tok]),
  );
  mgr2.create("t", "work");
  await tick(); // FakeClient phát 1 result in=4 out=1
  expect(added).toContainEqual(["work", 5]);
});
```

- [ ] **Step 3: Sửa `agentManager.ts`**

Constructor thêm tham số cuối:

```ts
    private configDirFor: (account: string) => string = () => "",
    private addUsage: (account: string, tokens: number) => void = () => {},
```

Trong `launch`, bọc emit per-agent để cộng usage khi result:

```ts
  private launch(agentId, task, opts, parentId, account): Worker {
    this.parent.set(agentId, parentId);
    this.account.set(agentId, account);
    const client = this.clientFactory({ resume: opts.resume, forkSession: opts.forkSession, cwd: opts.cwd, model: opts.model, configDir: this.configDirFor(account) || undefined });
    const emit = (e: AgentEvent) => {
      if (e.type === "result") this.addUsage(account, e.inputTokens + e.outputTokens);
      this.emit(e);
    };
    const w = new Worker(agentId, task, client, emit, () => this.record(w));
    this.workers.set(agentId, w);
    void w.start();
    return w;
  }
```

- [ ] **Step 4: PASS core** — `npm run test` toàn bộ xanh. `npx tsc --noEmit` core sạch (main/renderer sẽ đỏ tới Task 3 xong/Task 4).

- [ ] **Step 5: Sửa `main/index.ts`**

```ts
import { UsageStore } from "../core/usageStore.js";
import { readTier } from "../core/tier.js";
// trong setupCore():
const usage = new UsageStore(join(userData, "usage.json"));
manager = new AgentManager((opts) => new SdkClient(opts), store, (e) => bus.emit(e), 3, (acc) => profiles.dirOf(acc), (acc, tok) => usage.add(acc, tok));

ipcMain.handle("accounts:list", () =>
  profiles.list().map((a) => ({ name: a.name, loggedIn: a.loggedIn, tier: readTier(profiles.dirOf(a.name)), weeklyTokens: usage.thisWeek(a.name) })),
);
ipcMain.handle("accounts:usageHint", (_e, name: string) => profiles.usageHint(name));
```

(Giữ các handler accounts:create/delete/loginHint + agent:* của M2.)

- [ ] **Step 6: Sửa `preload/index.ts`** — `accounts.list` trả `AccountView[]`, thêm `usageHint`:

```ts
  accounts: {
    list: (): Promise<import("../core/events.js").AccountView[]> => ipcRenderer.invoke("accounts:list"),
    create: (name: string): Promise<void> => ipcRenderer.invoke("accounts:create", name),
    delete: (name: string): Promise<void> => ipcRenderer.invoke("accounts:delete", name),
    loginHint: (name: string): Promise<string> => ipcRenderer.invoke("accounts:loginHint", name),
    usageHint: (name: string): Promise<string> => ipcRenderer.invoke("accounts:usageHint", name),
  },
```

- [ ] **Step 7: Sửa `renderer/global.d.ts`** — đổi `accounts.list()` trả `AccountView[]`, thêm `usageHint(name): Promise<string>`. Import `AccountView` từ `../core/events`.

- [ ] **Step 8: Build + tsc** — `npm run build` xanh; `npx tsc --noEmit` chỉ còn lỗi ở `renderer/main.ts` (dùng AccountInfo cũ) → Task 4. Ghi rõ.

- [ ] **Step 9: Commit**

```bash
git add src/core/events.ts src/core/agentManager.ts src/core/agentManager.test.ts src/main/index.ts src/preload/index.ts src/renderer/global.d.ts
git commit -m "feat: accumulate account usage and serve tier plus weekly tokens"
```

---

### Task 4: renderer — hiện tier + token tuần + nút /usage

**Files:** Modify `src/renderer/main.ts` (và `index.html` nếu cần).

**Interfaces:** `accounts.list()` giờ trả `AccountView[]` (name, loggedIn, tier, weeklyTokens); `accounts.usageHint`.

- [ ] **Step 1: Sửa `refreshAccounts()` trong `renderer/main.ts`** — hiện tier + token tuần + nút /usage

```ts
  accountList.innerHTML = accs
    .map(
      (a) => `<div data-acc="${escapeHtml(a.name)}">${escapeHtml(a.name)} · ${a.tier ?? "—"} · ${a.loggedIn ? "đã login" : "chưa login"} · ${a.weeklyTokens.toLocaleString()} tok/tuần
      <button data-act="login">Lệnh login</button>
      <button data-act="usage">/usage</button>${a.name === "default" ? "" : `<button data-act="del">Xoá</button>`}</div>`,
    )
    .join("");
```

Dropdown option có thể kèm tier:

```ts
  accountSel.innerHTML = accs
    .map((a) => `<option value="${escapeHtml(a.name)}">${escapeHtml(a.name)}${a.tier ? ` (${a.tier})` : ""}${a.loggedIn ? "" : " — chưa login"}</option>`)
    .join("");
```

- [ ] **Step 2: Thêm nhánh "usage" vào listener panel accounts**

```ts
    if (btn.dataset.act === "login") alert(await window.agentdesk.accounts.loginHint(name));
    else if (btn.dataset.act === "usage") alert(await window.agentdesk.accounts.usageHint(name));
    else if (btn.dataset.act === "del") await window.agentdesk.accounts.delete(name);
```

- [ ] **Step 3: Cập nhật dữ liệu usage khi có result** — sau mỗi event `result`, gọi `void refreshAccounts()` để token tuần cập nhật

Trong `onEvent`, nhánh result:

```ts
  else if (e.type === "result") { appendLog(e.agentId, `\n— cost $${e.costUsd.toFixed(4)} · in ${e.inputTokens} · out ${e.outputTokens}\n`); void refreshAccounts(); }
```

- [ ] **Step 4: Build + tsc** — `npm run build` xanh; `npx tsc --noEmit -p tsconfig.json` **0 lỗi**.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/main.ts src/renderer/index.html
git commit -m "feat: show tier and weekly token usage per account in the ui"
```

- [ ] **Step 6: Smoke tay (Khang)** — controller giao Khang:

```powershell
cd D:\Dev\agentdesk; $env:AGENTDESK_DEFAULT_CONFIG_DIR="D:\Dev\agentdesk\login\default"; npm run dev
```

Xác nhận: panel Accounts mỗi account hiện **tier** (vd default · Pro) + **token/tuần**; chạy 1 agent xong → token/tuần của account đó tăng đúng bằng in+out; nút **/usage** ra lệnh PowerShell trỏ đúng account + `/usage`; tier account "default" đúng (Pro theo login hiện tại); account chưa login → tier "—".

---

## Self-Review

**1. Spec coverage:** usageStore per-account/tuần (Task 1), tier đọc 2 field vô hại (Task 2), nối usage ở result (Task 3), hiện token tuyệt đối + tier + nút /usage (Task 4), không % / không budget (Global Constraints). ✓

**2. Placeholder scan:** code thật mọi step; isoWeek có thuật toán ISO đầy đủ; readTier chỉ đọc subscriptionType. ✓

**3. Bảo mật:** tier.ts chỉ truy cập `claudeAiOauth.subscriptionType`; test khẳng định không crash khi có accessToken trong file (và không bao giờ đọc nó). usage.json chỉ chứa số token theo tuần, không PII. ✓

**4. Type consistency:** `AccountView` (events.ts) ↔ main accounts:list ↔ preload ↔ renderer; `addUsage(account,tokens)` ↔ manager launch ↔ main; `isoWeek`/`thisWeek` nhận `now?` để test pin tuần. ✓

**Lưu ý thực thi:** Task 3 đổi `accounts:list` trả AccountView (thêm field) + manager constructor thêm tham số → main/renderer đỏ tới khi sửa; core gate bằng `npm run test`, full build xanh lại ở Task 4.
