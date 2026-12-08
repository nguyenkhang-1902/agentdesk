# Spec: M4 — Chốt quyền cho agent (permission gating) + skills

**Ngày:** 2026-12-08
**Trạng thái:** Approved (Khang duyệt: làm trọn, gồm cả allow/deny-list từng agent + skills)
**Spec gốc:** `docs/specs/2026-12-07-agentdesk-architecture.md` mục 8 (M4), mục 4 (canUseTool/PreToolUse)

## 1. Mục tiêu
Trước khi agent dùng công cụ (chạy lệnh, sửa/xoá file…), nó phải xin phép. Mỗi agent chọn sẵn mức tin tưởng; việc nhạy cảm thì hiện khối **Cho phép / Từ chối** trong hội thoại và agent đứng chờ. Kèm: danh sách luôn-cho / luôn-cấm từng agent, và bật **skills**.

## 2. API SDK dùng (đã tra `sdk.d.ts`, không đoán)
- `canUseTool(toolName, input, meta)` async → trả `{behavior:"allow"}` | `{behavior:"deny", message?}`. meta có `requestId`, `title`.
- `permissionMode`: `default` | `acceptEdits` | `bypassPermissions` (cần `allowDangerouslySkipPermissions: true`) | `plan`.
- `allowedTools: string[]` (tự cho, không hỏi) · `disallowedTools: string[]` (cấm).
- `skills: "all" | string[]` + `settingSources: ["user","project","local"]` để agent thấy skills trên đĩa.

## 3. Luồng duyệt
SDK gọi `canUseTool` ở main → worker đổi trạng thái `waiting_approval`, phát event `permission_request` (tên tool + mô tả + input, kèm `requestId`) → renderer đẩy **khối permission** vào transcript với nút Cho phép/Từ chối → người dùng bấm → IPC `agent:decide(agentId, requestId, allow, message?)` → worker resolve promise (`allow`/`deny`) → agent chạy tiếp. Dừng agent khi đang chờ → mọi request treo được trả `deny` để SDK không kẹt.

## 4. Thay đổi theo lớp
| Lớp | Thêm |
|---|---|
| `events.ts` | status `waiting_approval`; `PermissionMode`; `PermissionDecision`; `AgentPerms {permissionMode, allowedTools, disallowedTools, skills}`; event `permission_request`; `SdkClientOptions` thêm 4 trường perms + `canUseTool`; `AgentRecord.perms`; `AgentView.permissionMode` |
| `sdkClient.ts` | đẩy permissionMode(+cờ bypass)/allowedTools/disallowedTools/skills(+settingSources)/canUseTool vào options query |
| `worker.ts` | `canUseTool()` (phát request, treo promise theo requestId, status waiting_approval) + `decide()` + clear-pending khi stop/fail |
| `agentManager.ts` | map `perms`; `create()` nhận perms; nối `canUseTool` (late-bound) vào client; `decide(agentId,...)`; persist perms; fork kế thừa; resume khôi phục |
| `main`/`preload` | `create` thêm perms; IPC + bridge `decide` |
| renderer | picker mode + ô nâng cao (allow/deny/skills) ở composer; badge `waiting_approval`; block `permission` (reducer) + nút Cho phép/Từ chối ở hội thoại |

## 5. Test
- worker: canUseTool phát request + treo; decide resolve đúng allow/deny; stop clear-pending.
- sdkClient: options nhận đúng permissionMode(+cờ bypass)/allowed/disallowed/skills(+settingSources)/canUseTool (dùng fake queryFn ghi options).
- agentManager: create truyền perms vào factory; fork kế thừa; resume khôi phục; decide route tới worker.
- reducer: permission_request đẩy block; decide đánh dấu block đã xử.
- DoD: `nk-test` xanh → `/code-review` (mức high vì an toàn) → smoke tay.

## 6. Ngoài phạm vi
Hook `PreToolUse` nâng cao (chỉ dùng canUseTool là đủ cho gating) · sửa input tool khi duyệt (`updatedInput`) để sau.
