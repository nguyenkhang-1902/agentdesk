# M5 — UI workspace (React) — tiến độ

Plan: docs/plans/2026-12-08-m5-ui-workspace.md
Spec: docs/specs/2026-12-08-m5-ui-workspace-design.md

Build thẳng (plan có code đầy đủ), không bung subagent. Commit trên master.

## Trạng thái
- Task 1 React setup: DONE (deps react/react-dom/react-markdown + plugin; config; index.html+main.tsx)
- Task 2 lõi tool_result: DONE (events.ts, sdkClient.flattenToolResult + nhánh user, worker; test worker+sdkClient)
- Task 3 state.ts reducer + test: DONE
- Task 4 App wiring: DONE
- Task 5 Sidebar: DONE
- Task 6 Conversation (markdown + tool blocks + input): DONE
- Task 7 Accounts panel: DONE
- Task 8 styling + xoá main.ts vanilla: DONE

## Gate (Định nghĩa XONG)
- tsc sạch; build xanh; vitest 49/49 xanh (thêm: reducer 8, worker tool_result 1, sdkClient tool_result+flatten 4).
- /code-review medium: 6 finding. Fixed 4 (refetch-on-result re-đọc credential files; select account lệch; reducer cộng token sai lượt; prop dispatch thừa). Skip 2 nit (index key an toàn; markdown re-parse chấp nhận được).
- CÒN: smoke chạy app thật (Khang) — tạo agent, xem transcript stream/markdown/tool block, gửi tiếp, Accounts.

## Commit (chưa push — ahead 11 gồm cả M3)
a05413f feat: surface tool results as agent events
72040ac feat: rebuild the renderer as a react workspace
19b0e0b fix: keep account usage live without re-reading login files
