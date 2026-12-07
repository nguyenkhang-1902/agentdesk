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
