import { describe, it, expect } from "vitest";
import path from "node:path";
import { existsSync } from "node:fs";
import { SdkClient, resolveClaudeBinary, asarToUnpacked, flattenToolResult, type ClientEvent } from "./sdkClient.js";

function fakeQueryFn(messages: any[]) {
  let interrupted = false;
  return () => {
    const gen = (async function* () {
      for (const m of messages) {
        if (interrupted) return;
        yield m;
      }
    })();
    (gen as any).interrupt = async () => {
      interrupted = true;
    };
    return gen;
  };
}

describe("SdkClient.events", () => {
  it("maps assistant text, tool_use, result and captures session_id", async () => {
    const msgs = [
      { type: "system", subtype: "init", session_id: "sess-1" },
      { type: "assistant", message: { content: [{ type: "text", text: "hi" }, { type: "tool_use", name: "Read", input: { p: "x" } }] } },
      { type: "result", subtype: "success", session_id: "sess-1", total_cost_usd: 0.2, usage: { input_tokens: 10, cache_creation_input_tokens: 5, output_tokens: 7 } },
    ];
    const c = new SdkClient({}, fakeQueryFn(msgs) as any);
    const out: ClientEvent[] = [];
    c.query("do it");
    for await (const e of c.events()) out.push(e);
    expect(out).toEqual([
      { type: "text", text: "hi" },
      { type: "tool_use", name: "Read", input: { p: "x" } },
      { type: "result", subtype: "success", costUsd: 0.2, inputTokens: 15, outputTokens: 7 },
    ]);
    expect(c.sessionId).toBe("sess-1");
  });

  it("maps tool_result from a user message", async () => {
    const msgs = [
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "out", is_error: false }] } },
    ];
    const c = new SdkClient({}, fakeQueryFn(msgs) as any);
    const out: ClientEvent[] = [];
    c.query("go");
    for await (const e of c.events()) out.push(e);
    expect(out).toEqual([{ type: "tool_result", toolUseId: "t1", content: "out", isError: false }]);
  });

  it("interrupt stops the stream", async () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ type: "assistant", message: { content: [{ type: "text", text: String(i) }] } }));
    const c = new SdkClient({}, fakeQueryFn(many) as any);
    c.query("go");
    const out: ClientEvent[] = [];
    for await (const e of c.events()) {
      out.push(e);
      await c.interrupt();
    }
    expect(out.length).toBeLessThan(100);
  });
});

describe("SdkClient env", () => {
  async function envOf(opts: any) {
    let seen: any;
    const qf = (args: any) => {
      seen = args.options.env;
      return (async function* () {})();
    };
    const c = new SdkClient(opts, qf as any);
    for await (const _ of c.events()) void _;
    return seen;
  }
  it("configDir sets CLAUDE_CONFIG_DIR and keeps other process.env vars", async () => {
    process.env.AGENTDESK_TEST_KEEP = "kept";
    try {
      const env = await envOf({ configDir: "/acc/work" });
      expect(env.CLAUDE_CONFIG_DIR).toBe("/acc/work");
      expect(env.AGENTDESK_TEST_KEEP).toBe("kept");
    } finally {
      delete process.env.AGENTDESK_TEST_KEEP;
    }
  });
  it("no configDir leaves CLAUDE_CONFIG_DIR untouched", async () => {
    const before = process.env.CLAUDE_CONFIG_DIR;
    const env = await envOf({});
    expect(env.CLAUDE_CONFIG_DIR).toBe(before);
  });
});

describe("SdkClient permission options", () => {
  async function optionsOf(opts: any) {
    let seen: any;
    const qf = (args: any) => {
      seen = args.options;
      return (async function* () {})();
    };
    const c = new SdkClient(opts, qf as any);
    for await (const _ of c.events()) void _;
    return seen;
  }

  it("passes permissionMode, allow/deny lists and skills (with settingSources)", async () => {
    const o = await optionsOf({ permissionMode: "acceptEdits", allowedTools: ["Read"], disallowedTools: ["Bash"], skills: "all" });
    expect(o.permissionMode).toBe("acceptEdits");
    expect(o.allowedTools).toEqual(["Read"]);
    expect(o.disallowedTools).toEqual(["Bash"]);
    expect(o.skills).toBe("all");
    expect(o.settingSources).toEqual(["user"]);
    expect(o.allowDangerouslySkipPermissions).toBeUndefined();
  });

  it("sets allowDangerouslySkipPermissions for bypass mode", async () => {
    const o = await optionsOf({ permissionMode: "bypassPermissions" });
    expect(o.allowDangerouslySkipPermissions).toBe(true);
  });

  it("passes appendSystemPrompt through", async () => {
    const o = await optionsOf({ appendSystemPrompt: "Bạn ở nhóm T." });
    expect(o.appendSystemPrompt).toBe("Bạn ở nhóm T.");
  });

  it("wraps canUseTool and forwards requestId/title", async () => {
    const calls: any[] = [];
    const o = await optionsOf({ canUseTool: async (t: string, i: any, m: any) => { calls.push([t, i, m]); return { behavior: "allow" }; } });
    const res = await o.canUseTool("Bash", { cmd: "ls" }, { requestId: "r1", title: "Chạy ls" });
    expect(res).toEqual({ behavior: "allow" });
    expect(calls[0]).toEqual(["Bash", { cmd: "ls" }, { requestId: "r1", title: "Chạy ls" }]);
  });
});

describe("flattenToolResult", () => {
  it("passes a string through", () => {
    expect(flattenToolResult({ tool_use_id: "t", content: "x" })).toEqual({ toolUseId: "t", content: "x", isError: false });
  });
  it("joins text blocks with newlines", () => {
    const b = { tool_use_id: "t", content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] };
    expect(flattenToolResult(b).content).toBe("a\nb");
  });
  it("reads is_error", () => {
    expect(flattenToolResult({ content: "x", is_error: true }).isError).toBe(true);
  });
});

describe("resolveClaudeBinary / asarToUnpacked", () => {
  it("finds the bundled claude binary on disk", () => {
    const bin = resolveClaudeBinary();
    expect(bin && existsSync(bin)).toBe(true);
    if (process.platform === "win32") expect(bin!.endsWith("claude.exe")).toBe(true);
  });
  it("redirects an app.asar path to app.asar.unpacked", () => {
    const s = path.sep;
    expect(asarToUnpacked(`C:${s}r${s}app.asar${s}n${s}claude.exe`)).toBe(`C:${s}r${s}app.asar.unpacked${s}n${s}claude.exe`);
  });
});
