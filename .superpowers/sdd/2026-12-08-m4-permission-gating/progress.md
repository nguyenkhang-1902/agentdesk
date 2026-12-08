# M4 — Chốt quyền cho agent (permission gating) + skills — tiến độ

Spec: docs/specs/2026-12-08-m4-permission-gating-design.md
Build thẳng trên master (không bung subagent).

## Trạng thái: DONE (chờ smoke tay)
- events.ts: status waiting_approval; PermissionMode/PermissionDecision/AgentPerms; event permission_request; SdkClientOptions +perms +canUseTool; AgentRecord.perms; AgentView.permissionMode.
- sdkClient: đẩy permissionMode(+cờ bypass)/allowed/disallowed/skills(+settingSources ["user"])/canUseTool vào options.
- worker: canUseTool (phát request, treo theo requestId), decide, clearPending khi stop/fail.
- agentManager: map perms; create nhận perms; nối canUseTool late-bound; decide; persist; fork kế thừa; resume khôi phục; list gắn permissionMode.
- main/preload/global.d.ts: create thêm perms; IPC + bridge decide.
- renderer: Sidebar picker mode + ô nâng cao (allowed/disallowed/skills); Conversation khối duyệt Cho phép/Từ chối; reducer block permission + action decide; badge waiting_approval; styles.

## Gate
- tsc sạch; build xanh; vitest 57/57 (thêm 8: worker 3, manager 1, sdkClient 3, reducer 1).
- /code-review HIGH: 6 finding. Fixed 4 (quan trọng: skills nạp project/local settings → nới quyền, đổi về ["user"]; +requestId rỗng trùng key; +status khi còn pending; +skills "all" hoa). Skip 2 nit (late-bound w; trùng mẫu cắt JSON).
- CÒN: smoke tay (Khang).

## Commit (chưa push)
3938039 feat: gate tool use behind per-agent permissions
54fa582 fix: keep skills from loading project settings that widen permissions
