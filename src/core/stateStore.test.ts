import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { StateStore } from "./stateStore.js";
import type { AgentRecord } from "./events.js";

function rec(id: string, over: Partial<AgentRecord> = {}): AgentRecord {
  return { agentId: id, task: "t", sessionId: null, status: "working", parentId: null, costUsd: 0, tokens: 0, account: "default", ...over };
}

describe("StateStore", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "agentdesk-"));
    file = path.join(dir, "state.json");
  });

  it("returns [] when file is missing or corrupt", () => {
    expect(new StateStore(file).load()).toEqual([]);
  });

  it("upsert adds then replaces by agentId; remove deletes; no leftover .tmp", () => {
    const s = new StateStore(file);
    s.upsert(rec("a1", { task: "first" }));
    s.upsert(rec("a2"));
    s.upsert(rec("a1", { task: "second" }));
    const loaded = s.load();
    expect(loaded).toHaveLength(2);
    expect(loaded.find((r) => r.agentId === "a1")!.task).toBe("second");
    s.remove("a2");
    expect(s.load().map((r) => r.agentId)).toEqual(["a1"]);
    expect(existsSync(file + ".tmp")).toBe(false);
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));
});
