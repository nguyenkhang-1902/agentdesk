import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { AgentManager, TooManyAgents } from "./agentManager.js";
import { StateStore } from "./stateStore.js";
import type { AgentEvent, ClientEvent, SdkClientLike, SdkClientOptions } from "./events.js";

class FakeClient implements SdkClientLike {
  sessionId: string | null;
  cwd?: string;
  constructor(public opts: SdkClientOptions) {
    this.sessionId = opts.resume ?? "sess-new";
    this.cwd = opts.cwd;
  }
  query(_t: string): void {}
  async *events(): AsyncGenerator<ClientEvent> {
    // phát 1 result thành công ngay để worker chuyển waiting_input + lưu sessionId
    yield { type: "result", subtype: "success", costUsd: 0.05, inputTokens: 4, outputTokens: 1 };
    await new Promise<void>(() => {}); // treo như streaming còn mở
  }
  async interrupt(): Promise<void> {}
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("AgentManager", () => {
  let dir: string;
  let store: StateStore;
  let events: AgentEvent[];
  let factories: SdkClientOptions[];
  let mgr: AgentManager;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "agentdesk-"));
    store = new StateStore(path.join(dir, "state.json"));
    events = [];
    factories = [];
    mgr = new AgentManager(
      (opts) => {
        factories.push(opts);
        return new FakeClient(opts);
      },
      store,
      (e) => events.push(e),
      2,
    );
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("create respects the cap", () => {
    mgr.create("t1", "default");
    mgr.create("t2", "default");
    expect(() => mgr.create("t3", "default")).toThrow(TooManyAgents);
    expect(mgr.list()).toHaveLength(2);
  });

  it("stop keeps an ended record that list() shows and clear() removes", async () => {
    const id = mgr.create("t1", "default");
    await tick(); // để worker chạy result + persist
    await mgr.stop(id);
    const ended = mgr.list().find((v) => v.agentId === id)!;
    expect(ended.status).toBe("ended");
    mgr.clear(id);
    expect(mgr.list().find((v) => v.agentId === id)).toBeUndefined();
    expect(events.map((e) => e.type)).toContain("agent_removed");
  });

  it("resume relaunches with the stored session_id", async () => {
    const id = mgr.create("t1", "default");
    await tick();
    await mgr.stop(id);
    factories.length = 0;
    mgr.resume(id);
    expect(factories.at(-1)!.resume).toBe("sess-new");
  });

  it("fork branches from a live parent's session with forkSession", async () => {
    const pid = mgr.create("parent", "default");
    await tick(); // parent có sessionId
    factories.length = 0;
    const cid = mgr.fork(pid, "child task");
    expect(cid).not.toBe(pid);
    expect(factories.at(-1)).toMatchObject({ resume: "sess-new", forkSession: true });
    const view = mgr.list().find((v) => v.agentId === cid)!;
    expect(view.parentId).toBe(pid);
  });

  it("fork and resume also respect the cap", async () => {
    const a = mgr.create("a", "default");
    await tick();
    await mgr.stop(a);
    const b = mgr.create("b", "default");
    await tick();
    mgr.create("c", "default");
    expect(() => mgr.fork(b, "x")).toThrow(TooManyAgents);
    expect(() => mgr.resume(a)).toThrow(TooManyAgents);
  });

  it("resume restores cost/tokens from the stored record", async () => {
    const id = mgr.create("t1", "default");
    await tick();
    await mgr.stop(id);
    mgr.resume(id);
    const v = mgr.list().find((x) => x.agentId === id)!;
    expect(v.costUsd).toBeCloseTo(0.05);
    expect(v.tokens).toBe(5);
  });

  it("treats a legacy M1 record with no account field as 'default'", () => {
    // state.json từ M1 cũ: record không có field account
    writeFileSync(
      path.join(dir, "state.json"),
      JSON.stringify([{ agentId: "old1", task: "legacy", sessionId: "s", status: "ended", parentId: null, costUsd: 0, tokens: 0 }]),
    );
    const mgr3 = new AgentManager((opts) => new FakeClient(opts), store, () => {}, 3, (acc) => `/cfg/${acc}`);
    const v = mgr3.list().find((x) => x.agentId === "old1")!;
    expect(v.account).toBe("default");
    mgr3.resume("old1"); // không được crash; account về default
    expect(mgr3.list().find((x) => x.agentId === "old1")!.account).toBe("default");
  });

  it("threads the chosen account into configDir and remembers it for fork/resume", async () => {
    const seen: string[] = [];
    const mgr2 = new AgentManager(
      (opts) => {
        seen.push(opts.configDir ?? "<none>");
        return new FakeClient(opts);
      },
      store,
      (e) => events.push(e),
      3,
      (acc: string) => `/cfg/${acc}`,
    );
    const id = mgr2.create("t", "work");
    expect(seen.at(-1)).toBe("/cfg/work");
    expect(mgr2.list().find((v) => v.agentId === id)!.account).toBe("work");
    await tick();
    mgr2.fork(id, "child");
    expect(seen.at(-1)).toBe("/cfg/work");
    await mgr2.stop(id);
    mgr2.resume(id);
    expect(seen.at(-1)).toBe("/cfg/work");
  });

  it("threads permissions into the client and inherits them on fork/resume", async () => {
    const perms = { permissionMode: "acceptEdits" as const, allowedTools: ["Read"], disallowedTools: ["Bash"], skills: "all" as const };
    const id = mgr.create("t", "default", undefined, undefined, perms);
    expect(factories.at(-1)).toMatchObject({ permissionMode: "acceptEdits", allowedTools: ["Read"], disallowedTools: ["Bash"], skills: "all" });
    expect(typeof factories.at(-1)!.canUseTool).toBe("function");
    expect(mgr.list().find((v) => v.agentId === id)!.permissionMode).toBe("acceptEdits");
    await tick();
    factories.length = 0;
    mgr.fork(id, "child");
    expect(factories.at(-1)!.permissionMode).toBe("acceptEdits"); // fork kế thừa
    await mgr.stop(id);
    factories.length = 0;
    mgr.resume(id);
    expect(factories.at(-1)!.permissionMode).toBe("acceptEdits"); // resume khôi phục từ record
  });

  it("adds account usage when an agent produces a result", async () => {
    const added: Array<[string, number]> = [];
    const mgr2 = new AgentManager(
      (opts) => new FakeClient(opts),
      store,
      () => {},
      3,
      () => "/cfg",
      (acc: string, tok: number) => added.push([acc, tok]),
    );
    mgr2.create("t", "work");
    await tick();
    expect(added).toContainEqual(["work", 5]);
  });

  it("counts usage even for a non-success result (tokens were spent)", async () => {
    class ErrClient extends FakeClient {
      async *events(): AsyncGenerator<ClientEvent> {
        yield { type: "result", subtype: "error_max_turns", costUsd: 0.02, inputTokens: 7, outputTokens: 2 };
        await new Promise<void>(() => {});
      }
    }
    const added: Array<[string, number]> = [];
    const mgr2 = new AgentManager(
      (opts) => new ErrClient(opts),
      store,
      () => {},
      3,
      () => "/cfg",
      (acc: string, tok: number) => added.push([acc, tok]),
    );
    mgr2.create("t", "work");
    await tick();
    expect(added).toContainEqual(["work", 9]); // 7 + 2, dù turn lỗi
  });

  it("clear refuses a live agent; list mixes live and ended", async () => {
    const live = mgr.create("live", "default");
    const gone = mgr.create("gone", "default");
    await tick();
    await mgr.stop(gone);
    expect(() => mgr.clear(live)).toThrow();
    const status = Object.fromEntries(mgr.list().map((v) => [v.agentId, v.status]));
    expect(status[gone]).toBe("ended");
    expect(status[live]).not.toBe("ended");
  });
});
