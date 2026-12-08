import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { UsageStore, isoWeek } from "./usageStore.js";

describe("isoWeek", () => {
  it("formats ISO-8601 week keys", () => {
    expect(isoWeek(new Date("2026-01-01T00:00:00Z"))).toBe("2026-W01"); // thứ 5 -> tuần 1
    expect(isoWeek(new Date("2026-12-08T00:00:00Z"))).toBe("2026-W50");
  });

  it("handles year boundary and Sunday as end of week", () => {
    expect(isoWeek(new Date("2027-01-01T00:00:00Z"))).toBe("2026-W53"); // thứ 6 thuộc tuần 53 của 2026
    expect(isoWeek(new Date("2026-12-06T00:00:00Z"))).toBe("2026-W49"); // CN còn tuần 49
    expect(isoWeek(new Date("2026-12-07T00:00:00Z"))).toBe("2026-W50"); // T2 sang tuần 50
  });
});

describe("UsageStore", () => {
  let dir: string, file: string, u: UsageStore;
  const wk = new Date("2026-12-08T00:00:00Z"); // 2026-W50
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "agentdesk-usage-"));
    file = path.join(dir, "usage.json");
    u = new UsageStore(file);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("accumulates tokens per account per week and persists atomically", () => {
    u.add("default", 100, wk);
    u.add("default", 50, wk);
    u.add("work", 10, wk);
    expect(u.thisWeek("default", wk)).toBe(150);
    expect(u.thisWeek("work", wk)).toBe(10);
    expect(u.thisWeek("ghost", wk)).toBe(0);
    expect(existsSync(file + ".tmp")).toBe(false);
    // tải lại từ đĩa
    expect(new UsageStore(file).thisWeek("default", wk)).toBe(150);
  });

  it("separates weeks", () => {
    u.add("default", 100, new Date("2026-12-01T00:00:00Z")); // W49
    expect(u.thisWeek("default", new Date("2026-12-08T00:00:00Z"))).toBe(0); // W50
  });
});
