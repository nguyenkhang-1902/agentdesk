import { describe, it, expect } from "vitest";
import path from "node:path";
import { existsSync } from "node:fs";
import { runAgent, resolveClaudeBinary, asarToUnpacked, type AgentEvent } from "./agent.js";

describe("resolveClaudeBinary", () => {
  it("finds the bundled claude binary on disk", () => {
    const bin = resolveClaudeBinary();
    expect(bin && existsSync(bin)).toBe(true);
    if (process.platform === "win32") expect(bin!.endsWith("claude.exe")).toBe(true);
  });
});

describe("asarToUnpacked", () => {
  const s = path.sep;
  it("redirects an app.asar path to app.asar.unpacked", () => {
    expect(asarToUnpacked(`C:${s}app${s}resources${s}app.asar${s}node_modules${s}claude.exe`)).toBe(
      `C:${s}app${s}resources${s}app.asar.unpacked${s}node_modules${s}claude.exe`,
    );
  });
  it("leaves a dev path (no app.asar) unchanged", () => {
    const dev = `C:${s}dev${s}node_modules${s}claude.exe`;
    expect(asarToUnpacked(dev)).toBe(dev);
  });
});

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
