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

  it("non-success result sets status error and does not accumulate cost", async () => {
    const c = new FakeClient();
    const w = new Worker("a1", "task", c, () => {});
    const run = w.start();
    c.feed({ type: "result", subtype: "error_max_turns", costUsd: 0.2, inputTokens: 1, outputTokens: 1 });
    c.finish();
    await run;
    expect(w.status).toBe("error");
    expect(w.costUsd).toBe(0);
  });

  it("forwards tool_result without accumulating cost/tokens", async () => {
    const c = new FakeClient();
    const events: AgentEvent[] = [];
    const w = new Worker("a1", "task", c, (e) => events.push(e));
    const run = w.start();
    c.feed({ type: "tool_result", toolUseId: "t1", content: "hello", isError: false });
    c.finish();
    await run;
    expect(events).toContainEqual({ type: "tool_result", agentId: "a1", toolUseId: "t1", content: "hello", isError: false });
    expect(w.costUsd).toBe(0);
    expect(w.tokens).toBe(0);
  });

  it("stop() interrupts and sets ended", async () => {
    const c = new FakeClient();
    const w = new Worker("a1", "task", c, () => {});
    const run = w.start();
    await w.stop();
    await run;
    expect(w.status).toBe("ended");
  });

  it("startAndWait collects the turn text and resolves on result", async () => {
    const c = new FakeClient();
    const w = new Worker("a1", "task", c, () => {});
    const p = w.startAndWait();
    c.feed({ type: "text", text: "ket " });
    c.feed({ type: "text", text: "qua" });
    c.feed({ type: "result", subtype: "success", costUsd: 0, inputTokens: 1, outputTokens: 1 });
    await expect(p).resolves.toBe("ket qua");
  });

  it("ask sends to a waiting agent and returns its reply", async () => {
    const c = new FakeClient();
    const w = new Worker("a1", "task", c, () => {});
    const run = w.start();
    c.feed({ type: "result", subtype: "success", costUsd: 0, inputTokens: 1, outputTokens: 1 });
    await new Promise((r) => setTimeout(r, 0)); // để worker xử result -> waiting_input
    const p = w.ask("hỏi");
    c.feed({ type: "text", text: "đáp" });
    c.feed({ type: "result", subtype: "success", costUsd: 0, inputTokens: 1, outputTokens: 1 });
    await expect(p).resolves.toBe("đáp");
    c.finish();
    await run;
  });

  it("stop() swallows a trailing error result so status stays ended", async () => {
    // Client phát 1 result lỗi SAU khi interrupt (như SDK cắt lượt giữa chừng).
    class LateErr implements SdkClientLike {
      sessionId: string | null = "s";
      cwd?: string;
      private interrupted = false;
      query(_t: string): void {}
      async *events(): AsyncGenerator<ClientEvent> {
        while (!this.interrupted) await new Promise((r) => setTimeout(r, 1));
        yield { type: "result", subtype: "error_during_execution", costUsd: 0, inputTokens: 0, outputTokens: 0 };
      }
      async interrupt(): Promise<void> {
        this.interrupted = true;
      }
    }
    const c = new LateErr();
    const events: AgentEvent[] = [];
    const w = new Worker("a1", "task", c, (e) => events.push(e));
    const run = w.start();
    await w.stop();
    await run;
    expect(w.status).toBe("ended");
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "result")).toBe(false);
  });

  it("canUseTool emits a request, waits, then decide(allow) resolves it", async () => {
    const c = new FakeClient();
    const events: AgentEvent[] = [];
    const w = new Worker("a1", "task", c, (e) => events.push(e));
    const p = w.canUseTool("Bash", { cmd: "ls" }, { requestId: "r1", title: "Chạy ls" });
    expect(w.status).toBe("waiting_approval");
    expect(events).toContainEqual({ type: "permission_request", agentId: "a1", requestId: "r1", toolName: "Bash", title: "Chạy ls", input: { cmd: "ls" } });
    w.decide("r1", true);
    await expect(p).resolves.toEqual({ behavior: "allow" });
    expect(w.status).toBe("working");
  });

  it("decide(deny) resolves with a deny message", async () => {
    const c = new FakeClient();
    const w = new Worker("a1", "task", c, () => {});
    const p = w.canUseTool("Bash", {}, { requestId: "r1", title: "x" });
    w.decide("r1", false, "không");
    await expect(p).resolves.toEqual({ behavior: "deny", message: "không" });
  });

  it("stop() denies any pending permission so the sdk is not stuck", async () => {
    const c = new FakeClient();
    const w = new Worker("a1", "task", c, () => {});
    const run = w.start();
    const p = w.canUseTool("Bash", {}, { requestId: "r1", title: "x" });
    await w.stop();
    await run;
    await expect(p).resolves.toEqual({ behavior: "deny", message: "Agent dừng" });
  });
});
