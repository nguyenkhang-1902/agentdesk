# Spec: M5 — UI workspace (React)

**Ngày:** 2026-12-08
**Trạng thái:** Approved (Khang duyệt thiết kế + chọn tool_result hướng A)
**Spec gốc:** `docs/specs/2026-12-07-agentdesk-architecture.md` (mục 10.1 ghi "React để sau nếu UI phình" — workspace thật chính là lúc đó)

## 1. Mục tiêu
Biến renderer từ "danh sách thẻ cấp dev" (log nhét 1 chuỗi, tương tác qua `alert()`) thành **workspace desktop dùng hằng ngày**: sidebar agent + khung hội thoại có cấu trúc, render markdown, thấy tool-call/tool-result, gửi tiếp inline, panel account với tier + usage. Stack chuyển sang **React + Vite**.

Không đụng lõi M1–M3 trừ việc thêm 1 event `tool_result` (mục 4).

## 2. Stack & build
- Thêm runtime dep: `react`, `react-dom`, `react-markdown`. Dev dep: `@vitejs/plugin-react`, `@types/react`, `@types/react-dom`.
- `react-markdown` (không `dangerouslySetInnerHTML`) → render markdown output của trợ lý an toàn, không XSS.
- `electron.vite.config.ts`: renderer thêm `plugins: [react()]`.
- Preload / IPC / `window.agentdesk` **giữ nguyên**. `contextIsolation: true`, `nodeIntegration: false` giữ nguyên.
- `tsconfig.json`: `jsx: "react-jsx"`.

## 3. Bố cục
2 vùng: **Sidebar** (composer "Agent mới" + roster click-để-chọn + panel Accounts gấp được) · **Main** (header agent + transcript cuộn + thanh gửi tiếp; empty state khi chưa chọn).

## 4. Thay đổi lõi: event `tool_result` (hướng A)
- `events.ts`: thêm `ClientEvent` biến thể `{ type: "tool_result"; toolUseId: string; content: string; isError: boolean }` và `AgentEvent` biến thể `{ type: "tool_result"; agentId; toolUseId; content; isError }`.
- `sdkClient.events()`: thêm nhánh `else if (msg?.type === "user")` → duyệt `msg.message.content`, với `block.type === "tool_result"` thì yield `tool_result`. `content` có thể là string hoặc mảng block `{type:"text",text}` → **làm phẳng về string**; `isError = block.is_error ?? false`.
- `worker.ts`: map `ClientEvent` tool_result → phát `AgentEvent` tool_result (gắn `agentId`). Không cộng cost/token (chỉ `result` mới cộng — giữ nguyên).
- Test: fake client yield 1 tool_result → worker phát đúng AgentEvent; sdkClient làm phẳng content mảng → string.

## 5. "Bộ não" UI = reducer thuần (`state.ts`) — phần test được
Transcript per-agent có cấu trúc (thay chuỗi log). Kiểu block:
```ts
type Block =
  | { kind: "text"; text: string }           // gộp các delta text liên tiếp
  | { kind: "tool_use"; name: string; input: unknown }
  | { kind: "tool_result"; content: string; isError: boolean }
  | { kind: "result"; subtype: string; costUsd: number; inputTokens: number; outputTokens: number }
  | { kind: "error"; message: string };

interface UiState {
  agents: Record<string, AgentView>;
  order: string[];              // thứ tự hiển thị roster
  transcripts: Record<string, Block[]>;
  accounts: AccountView[];
  selectedId: string | null;
}
```
Reducer `reduce(state, action)` thuần, `action` gồm event từ bus + action UI (`select`, `setAgents`, `setAccounts`). Luật chính:
- `text` delta → nếu block cuối của agent là `text` thì **nối vào**, không thì đẩy block text mới (gộp streaming).
- `tool_use`/`tool_result`/`result`/`error` → đẩy block mới tương ứng.
- `agent_created` → thêm vào `agents`+`order`; nếu `selectedId == null` thì chọn nó.
- `agent_removed` → gỡ khỏi `agents`/`order`/`transcripts`; nếu đang chọn thì bỏ chọn.
- `status_change` → cập nhật `agents[id].status`.
- `result` → cập nhật `agents[id].costUsd/tokens`.
Test vitest (không DOM): các chuyển trạng thái trên, nhất là gộp text streaming và tự-chọn agent đầu.

## 6. Component (tách trách nhiệm, file nhỏ)
`main.tsx` mount · `App.tsx` (useReducer + subscribe `onEvent` + gọi `list()`/`accounts.list()` lúc mount + layout) · `state.ts` (reducer+types, có test) · `Sidebar.tsx` (composer + roster) · `Conversation.tsx` (header + transcript + input bar) + block components (text dùng react-markdown; tool_use/tool_result gấp được + cắt ngắn) · `Accounts.tsx` · `styles.css`.

Tool output có thể rất to → block `tool_use`/`tool_result` **mặc định gấp**, cắt ~2000 ký tự, bấm để mở.

## 7. Bỏ `alert()`
Lỗi thao tác (send/fork/stop…) hiện bằng inline/toast nhỏ trong UI. Nút login/usage account: giữ hành vi copy-lệnh-vào-clipboard nhưng phản hồi bằng UI thật thay alert.

## 8. Testing & DoD
- `state.ts` reducer: unit test vitest. Lõi `tool_result`: unit test worker + sdkClient flatten.
- Component: smoke tay — chạy app thật, tạo 1 agent, xem transcript stream + markdown + tool block, gửi tiếp, xem panel account.
- Theo Định nghĩa XONG: sau mốc → `nk-test` xanh → `/code-review` → chạy app xác nhận.

## 9. Ngoài phạm vi (để sau)
Theme/đổi background động · team router (lead→specialist) · giám sát session nâng cao · gating quyền M4 (vẫn làm sau mốc này).
