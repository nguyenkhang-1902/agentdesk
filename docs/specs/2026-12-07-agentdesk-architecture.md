# Spec kiến trúc: agentdesk

**Ngày:** 2026-12-07
**Trạng thái:** Draft — chờ Khang review trước khi lên plan
**Bối cảnh:** Viết lại agent-dashboard (FastAPI + JS, Python) thành app **desktop local** bằng **TypeScript core + Electron shell**. App Python cũ (`D:\Dev\agent-dashboard`) giữ nguyên làm **bản tham chiếu đang chạy**.

---

## 1. Mục tiêu

Một app desktop chạy local để **điều phối nhiều AI agent Claude chạy song song**, mỗi agent có thể chạy trên **một account Claude khác nhau** (Ultra / Pro), kèm **đo usage theo account** và hiển thị **tier**. Về sau tái dùng lõi cho **VSC extension**.

### Vì sao pivot khỏi web Python
| Lý do | Chi tiết |
|---|---|
| Khỏi làm auth nặng | Desktop local không mở server ra mạng → không cần hệ đăng nhập cho dashboard (#12 nhẹ đi) |
| Một ngôn ngữ cho mọi vỏ | VSC extension **bắt buộc** TypeScript; làm lõi TS ngay → Electron + VSC xài chung, không trả giá 2 lần |
| Đóng gói sạch | Agent SDK bản TS tự bọc sẵn binary Claude Code → installer gọn, không bắt người dùng cài CLI |

### Non-goals (giới hạn cố ý)
- **Không** làm VSC shell ở giai đoạn này (chỉ dựng lõi sao cho VSC gắn được sau).
- **Không** auto-routing account (chọn tay — xem spec per-account).
- **Không** server, không cloud, không multi-user. Chạy local một máy.
- **Không** tự gọi endpoint `/usage` nội bộ Anthropic.

---

## 2. Tech stack

| Thành phần | Chọn | Ghi chú |
|---|---|---|
| Ngôn ngữ | TypeScript | 1 ngôn ngữ cho core + shell |
| Agent runtime | `@anthropic-ai/claude-agent-sdk` | **Tự bọc binary Claude Code theo nền tảng** (optional dep `...-win32-x64`…) → không cần cài CLI riêng; vẫn spawn subprocess |
| Desktop shell | Electron | main process (Node) + renderer (UI) |
| Build | electron-vite + electron-builder | chuẩn như shanflow |
| Test core | `vitest` (hoặc `node:test`) | lõi test được không cần UI |
| UI | **vanilla + Vite** | Nhẹ, giống app cũ; chưa cần React. Lên React sau nếu UI phình (vd tính năng đổi background động kiểu web extension) |
| Bundle id | **`com.nk.agentdesk`** | App cá nhân (không thuộc hệ NK); giữ cố định sau khi phát hành |

---

## 3. Kiến trúc: "bộ não" tách khỏi "khuôn mặt"

```
┌─────────────────────────── Electron ───────────────────────────┐
│  main process (Node)                     renderer (UI, sandbox) │
│  ┌───────────────────────────┐           ┌───────────────────┐  │
│  │  core (thư viện TS)        │◀── IPC ──▶│  giao diện        │  │
│  │  - sdk client (query)      │  (preload │  danh sách agent, │  │
│  │  - agent manager/worker    │   bridge) │  tạo/dừng, log,   │  │
│  │  - profiles/accounts       │           │  panel usage      │  │
│  │  - usage + cost + tier     │           └───────────────────┘  │
│  │  - state (atomic JSON)     │                                  │
│  │  - event bus               │                                  │
│  └───────────────────────────┘                                  │
└─────────────────────────────────────────────────────────────────┘
          (sau này: VSC extension = một "khuôn mặt" khác gắn vào core)
```

**Nguyên tắc:** `core` **không import gì của Electron**. Nó chỉ phơi ra hàm + event. Electron (và sau này VSC) là lớp mỏng gọi vào `core`. Nhờ vậy đổi/ thêm vỏ không đụng logic.

### 3.1 Các module trong `core` (port khái niệm từ app Python)
| Module | Việc |
|---|---|
| `sdkClient` | Bọc `query()` của Agent SDK: nhận prompt + options, lặp async iterable, map message → event (text / tool-use / tool-result / result). Lấy usage + cost từ message `result` |
| `agentManager` | Danh sách agent, tạo/dừng/fork/resume, chặn vượt số agent tối đa |
| `worker` | Vòng lặp của 1 agent: đẩy event ra bus, cộng dồn cost + usage |
| `profiles` | Mỗi account = 1 config-dir; sinh `env` trỏ login; **chọn account per-agent** |
| `usageStore` | Đo token per-account theo tuần, lưu bền (atomic JSON) |
| `tier` | Đọc **2 field vô hại** từ file đăng nhập account → nhãn Ultra/Pro |
| `stateStore` | Lưu danh sách agent qua restart (atomic: ghi tmp rồi rename) |
| `eventBus` | Phát event cho vỏ (thay WebSocket của bản web) |

### 3.2 Electron shell
- **main process** sở hữu `core`; **agent chạy trong main** (Node) vì Agent SDK cần Node + spawn subprocess.
- **IPC**: renderer gọi main qua kênh cho phép sẵn (tạo agent, dừng, lấy danh sách, set account…); main đẩy event (agent mới, status, log, usage) xuống renderer.
- **preload bridge**: chỉ expose đúng các hàm cần, qua `contextBridge`.

---

## 4. Những điểm Agent SDK (tra docs chính thức, không đoán)

| Điểm | Nội dung | Ảnh hưởng thiết kế |
|---|---|---|
| Spawn subprocess | `query()` spawn tiến trình Claude Code; có `prewarm()`/`startup()` trả phí khởi động trước | Gọi `prewarm(cwd)` lúc chuẩn bị tạo agent để đỡ lag |
| **Bẫy `env` thay-thế** | Khi set `env`, SDK **thay toàn bộ** môi trường subprocess (không merge) | **Luôn** truyền `{ ...process.env, CLAUDE_CONFIG_DIR: <dir account> }`; thiếu spread là mất `PATH` |
| Binary bọc sẵn | SDK có optional dep binary theo nền tảng; `pathToClaudeCodeExecutable` chỉnh được | electron-builder phải **đóng gói đúng binary nền tảng** vào installer |
| Options dùng tới | `model, cwd, resume, forkSession, env, permissionMode, canUseTool, hooks, mcpServers, settingSources, allowedTools/disallowedTools` | Map 1-1 với các tham số app Python đang có |
| Permission | `canUseTool` callback khi cần hỏi; hoặc hook `PreToolUse` | Port cơ chế gating duyệt tool (M4) |
| Usage/cost | Message `result` mang usage (tokens) + `total_cost_usd` | Port cách đếm: input = input + cache_creation (bỏ cache_read) |

---

## 5. Ba tính năng chính (chi tiết ở spec riêng, retarget sang TS)

Spec `2026-12-07-per-account-agent-usage.md` (trong repo Python cũ) mô tả **ý tưởng** 3 khối; bê nguyên sang đây, đổi chỗ cài đặt từ Python sang module TS tương ứng:
- **Chọn account per-agent** → `profiles.envFor(name)` trả `{ ...process.env, CLAUDE_CONFIG_DIR: dir }`; `agentManager.create()` nhận `account`, nhớ để resume/fork đúng.
- **Đo usage per-account/tuần** → `usageStore`, nối ở `worker` mỗi khi có message `result`.
- **Tier + nút /usage** → `tier.read(name)` đọc 2 field; nút hiện câu lệnh để Khang tự chạy `/usage`.
- **Chỉ hiện số token tuyệt đối, không %** (không biết trần/tuần của tier).

---

## 6. Data model (lưu trong thư mục dữ liệu của app)
| File | Nội dung |
|---|---|
| `state.json` | Danh sách agent (id, task, session_id, status, account…) |
| `usage.json` | `{ weeks: {account: {isoweek: tokens}}, budgets: {account: tokens} }` |
| config-dir mỗi account | Nơi Claude Code lưu login của account đó (Khang tự đăng nhập) |

---

## 7. Bảo mật & riêng tư
- **Local-only**: không mở cổng ra mạng → không cần auth dashboard. Nếu sau này muốn xem từ xa mới tính tunnel + lớp bảo vệ.
- **Electron hardening**: `contextIsolation: true`, `nodeIntegration: false` ở renderer, chỉ expose IPC qua `contextBridge` theo danh sách cho phép, chặn mở URL ngoài.
- **Không bao giờ** nhập mật khẩu/token hộ; chỉ dựng lệnh để Khang tự login.
- `tier` chỉ đọc 2 field vô hại; cấm đọc/log/emit accessToken, refreshToken.
- Repo public được **miễn là không commit secret/config-dir** (sẽ cho vào `.gitignore`).

---

## 8. Lộ trình mốc (writing-plans sẽ bẻ nhỏ từng mốc thành task)
| Mốc | Làm được | Chứng minh |
|---|---|---|
| **M0 — walking skeleton** | Electron mở cửa sổ → bấm nút chạy **1 agent Claude**, stream output ra UI | SDK TS chạy trong main + binary bọc sẵn + IPC + đóng gói chạy được |
| **M1** | Nhiều agent: roster, tạo/dừng, event live | Port manager/worker/eventBus/stateStore |
| **M2** | Profile/account + **chọn account per-agent** | Port profiles + bẫy env |
| **M3** | Usage per-account/tuần + tier | Port usageStore + tier |
| **M4** | Gating quyền (canUseTool / PreToolUse), skills | Port phần an toàn |
| sau | Vỏ **VSC** xài chung core · đóng gói/phát hành (electron-builder, binary đúng nền tảng) | |

→ **M0 là mốc rủi ro nhất**, làm trước và chạy thật (đóng gói ra file chạy được) rồi mới port tiếp.

---

## 9. Testing
- **core**: unit test từng module (profiles.envFor có spread process.env; usageStore cộng dồn theo tuần; tier đọc đúng 2 field, file hỏng → null; manager nhớ account khi resume/fork). Fake sdkClient ghi lại options để khỏi gọi SDK thật.
- **shell**: smoke thủ công — M0 chạy 1 agent thật, xác nhận stream + đóng gói.
- Theo Định nghĩa XONG: sau mỗi mốc code thật → `nk-test` xanh rồi `/code-review`.

---

## 10. Quyết định đã chốt
1. **UI**: vanilla + Vite. React để sau nếu UI phình (vd tính năng **đổi background động** kiểu web extension — ghi nhận làm sau).
2. **Bundle id**: `com.nk.agentdesk` (app cá nhân của Khang, không thuộc hệ NK; giữ cố định sau khi phát hành).
3. **Giám sát session thật + team router (lead→specialist)**: **để sau M4**. M0–M3 tập trung lõi + account + usage.
