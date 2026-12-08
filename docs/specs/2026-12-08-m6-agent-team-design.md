# Spec: M6 — Đội agent (Claude): trưởng nhóm→thợ + đồng đội trò chuyện

**Ngày:** 2026-12-08
**Trạng thái:** Approved (Khang duyệt). Provider khác (Gemini/ChatGPT) để mốc sau — M6 chỉ Claude.
**Spec gốc:** `docs/specs/2026-12-07-agentdesk-architecture.md` mục 10.3 (team router để sau M4).

## 1. Mục tiêu
Hai kiểu làm việc nhóm, đều trên Claude:
- **A — Trưởng nhóm → thợ:** 1 agent "trưởng" có tool **giao việc**: sinh thợ (session con, **cùng account, model nhỏ hơn**, mặc định `sonnet`), chạy xong trả kết quả về trưởng. Thợ lồng dưới trưởng.
- **B — Đồng đội trò chuyện:** các agent cùng nhóm có tool **nhắn đồng đội**: hỏi 1 agent khác (theo tên) → nhận trả lời. Không có lead.

Cốt lõi chung = 1 primitive: *"nhờ agent khác làm/trả lời → chờ xong lượt → gom chữ trả về"*. A và B là 2 cách dùng.

## 2. Mô hình
- Mỗi agent thêm: `team?` (tên nhóm), `role?` = `solo | lead | member` (mặc định solo), `name?` (nhãn ngắn để đồng đội gọi tên).
- **Tool nội bộ** (chạy ngầm trong app qua `createSdkMcpServer`, zod schema) cấp cho agent nhóm:
  - `delegate(task, model?)` → chỉ **lead**. Sinh thợ (member, cùng team/account, model nhỏ), chờ xong, trả text.
  - `message_teammate(teammate, message)` → mọi agent trong nhóm. Gửi cho đồng đội cùng team theo `name`, trả text.
- **appendSystemPrompt**: nhét vào đầu agent nhóm bối cảnh "Bạn tên X, vai Y, nhóm Z. Đồng đội: …. Dùng tool delegate/message_teammate để phối hợp."
- Nâng trần agent 3 → **8** (đội cần nhiều hơn).
- **Chốt quyền M4 vẫn áp**: delegate/message_teammate và tool của thợ đều qua canUseTool.
- **Khuôn engine**: tool nội bộ dựng từ `teamTools` callback trong `SdkClientOptions`; agentManager cấp callback → sau cắm provider khác không đụng phần đội.

## 3. Thay đổi theo lớp
| Lớp | Thêm |
|---|---|
| `events.ts` | AgentRecord/View + `team,role,name`; `agent_created` event + `role,team,name`; SdkClientOptions + `appendSystemPrompt`, `teamTools {delegate?, messageTeammate?}` |
| `worker.ts` | gom text 1 lượt (`turnBuf`) + `startAndWait()` (chờ lượt đầu, trả text) + `ask(text)` (gửi + chờ trả lời); handle() cộng dồn + resolve khi result/lỗi |
| `agentManager.ts` | map team/role/name; tách `build()`↔`launch()`; `create(...team,role,name,workerModel)`; `delegate(leadId,task,model?)`; `relayMessage(fromId,name,msg)`; dựng teamTools + appendSystemPrompt trong build; list + team/role/name |
| `sdkClient.ts` | `appendSystemPrompt` vào options; nếu có teamTools (nhánh SDK thật) → load `createSdkMcpServer`+`tool`, dựng server `team` với 2 tool zod, set `options.mcpServers` |
| `main`/`preload`/`global.d.ts` | `create` nhận team/role/name; trần 8 |
| renderer | Sidebar: chọn vai (đơn lẻ/trưởng/thành viên) + tên nhóm + tên agent; roster hiện vai/nhóm; reducer lấy từ event |
| package.json | thêm `zod` làm direct dep (đã có sẵn transitive) |

## 4. Primitive (worker)
- `startAndWait(): Promise<string>` — dùng cho thợ mới: query(task) + chạy loop + resolve text khi result đầu.
- `ask(text): Promise<string>` — dùng cho đồng đội đang chờ-nhập: send(text) (ném AgentBusy nếu bận) + resolve khi result.
- handle(): `text` cộng vào `turnBuf`; `result`/`fail` → resolve lượt đang chờ với `turnBuf` (lỗi → trả nguyên nhân).
- delegate đầy cap → trả câu báo "đã đủ agent" thay vì ném (để tool của lead không treo).

## 5. Test
- worker: startAndWait gom text + resolve khi result; ask gửi+chờ; bận → AgentBusy.
- agentManager: delegate sinh thợ đúng team/role/parent + model nhỏ + trả text; relayMessage tìm đúng đồng đội theo name + trả lời; không tìm thấy → câu báo; cap đầy → câu báo.
- sdkClient: appendSystemPrompt vào options; (MCP server dựng ở nhánh SDK thật — smoke).
- reducer: agent_created mang team/role/name.
- DoD: `nk-test` xanh → `/code-review` (medium) → smoke tay.

## 6. Ngoài phạm vi
UI đẹp đa khung + khung chọn AI (M7) · provider khác (M8+) · thợ gọi thợ · retry · stream dở về trưởng.
