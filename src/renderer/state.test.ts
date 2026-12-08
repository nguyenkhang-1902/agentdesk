import { describe, it, expect } from "vitest";
import { reduce, initialState, type UiState } from "./state";
import type { AgentEvent } from "../core/events";

const ev = (event: AgentEvent) => ({ type: "event" as const, event });
const created = (id: string): AgentEvent => ({ type: "agent_created", agentId: id, task: "T", account: "default", parentId: null });

describe("reduce", () => {
  it("agent_created tự chọn khi chưa có selection", () => {
    const s = reduce(initialState, ev(created("a")));
    expect(s.order).toEqual(["a"]);
    expect(s.selectedId).toBe("a");
  });

  it("agent_created lấy account thật từ sự kiện (không ép 'default')", () => {
    const s = reduce(initialState, ev({ type: "agent_created", agentId: "a", task: "T", account: "work", parentId: null }));
    expect(s.agents["a"].account).toBe("work");
  });

  it("agent_created mang team/role/name vào view", () => {
    const s = reduce(initialState, ev({ type: "agent_created", agentId: "a", task: "T", account: "work", parentId: null, team: "T1", role: "lead", name: "sếp" }));
    expect(s.agents["a"]).toMatchObject({ team: "T1", role: "lead", name: "sếp" });
  });

  it("gộp text delta liên tiếp vào 1 block", () => {
    let s = reduce(initialState, ev(created("a")));
    s = reduce(s, ev({ type: "text", agentId: "a", text: "Hel" }));
    s = reduce(s, ev({ type: "text", agentId: "a", text: "lo" }));
    expect(s.transcripts["a"]).toEqual([{ kind: "text", text: "Hello" }]);
  });

  it("tool_use chen giữa thì text sau tách block mới", () => {
    let s = reduce(initialState, ev(created("a")));
    s = reduce(s, ev({ type: "text", agentId: "a", text: "hi" }));
    s = reduce(s, ev({ type: "tool_use", agentId: "a", name: "Read", input: { p: 1 } }));
    s = reduce(s, ev({ type: "text", agentId: "a", text: "done" }));
    expect(s.transcripts["a"].map((b) => b.kind)).toEqual(["text", "tool_use", "text"]);
  });

  it("result cộng cost/token vào agent", () => {
    let s = reduce(initialState, ev(created("a")));
    s = reduce(s, ev({ type: "result", agentId: "a", subtype: "success", costUsd: 0.5, inputTokens: 10, outputTokens: 20 }));
    expect(s.agents["a"].costUsd).toBeCloseTo(0.5);
    expect(s.agents["a"].tokens).toBe(30);
  });

  it("result cộng weeklyTokens vào account của agent (mọi result)", () => {
    let s = reduce(initialState, { type: "setAccounts", accounts: [{ name: "default", loggedIn: true, tier: "Pro", weeklyTokens: 100 }] });
    s = reduce(s, ev(created("a"))); // account mặc định "default"
    s = reduce(s, ev({ type: "result", agentId: "a", subtype: "error_max_turns", costUsd: 0.2, inputTokens: 3, outputTokens: 4 }));
    expect(s.accounts[0].weeklyTokens).toBe(107); // cộng cả lượt lỗi
    expect(s.agents["a"].tokens).toBe(0); // agent không cộng khi không success
    expect(s.agents["a"].costUsd).toBe(0);
  });

  it("tool_result đẩy block", () => {
    let s = reduce(initialState, ev(created("a")));
    s = reduce(s, ev({ type: "tool_result", agentId: "a", toolUseId: "t1", content: "out", isError: false }));
    expect(s.transcripts["a"]).toContainEqual({ kind: "tool_result", content: "out", isError: false });
  });

  it("permission_request đẩy block, decide đánh dấu đã xử", () => {
    let s = reduce(initialState, ev(created("a")));
    s = reduce(s, ev({ type: "permission_request", agentId: "a", requestId: "r1", toolName: "Bash", title: "Chạy ls", input: { cmd: "ls" } }));
    expect(s.transcripts["a"]).toContainEqual({ kind: "permission", requestId: "r1", toolName: "Bash", title: "Chạy ls", input: { cmd: "ls" } });
    s = reduce(s, { type: "decide", agentId: "a", requestId: "r1", allow: true });
    const block = s.transcripts["a"].find((b) => b.kind === "permission")!;
    expect(block).toMatchObject({ decided: "allow" });
  });

  it("agent_removed bỏ chọn và dồn selection", () => {
    let s: UiState = reduce(initialState, ev(created("a")));
    s = reduce(s, ev({ type: "agent_removed", agentId: "a" }));
    expect(s.order).toEqual([]);
    expect(s.selectedId).toBeNull();
  });

  it("setAgents giữ selection nếu còn tồn tại", () => {
    let s = reduce(initialState, { type: "select", id: "b" });
    s = reduce(s, {
      type: "setAgents",
      agents: [
        { agentId: "a", task: "A", status: "ended", costUsd: 0, tokens: 0, parentId: null, account: "default" },
        { agentId: "b", task: "B", status: "ended", costUsd: 0, tokens: 0, parentId: null, account: "default" },
      ],
    });
    expect(s.selectedId).toBe("b");
  });
});
