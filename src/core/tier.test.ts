import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { readTier } from "./tier.js";

describe("readTier", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), "agentdesk-tier-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const write = (obj: unknown) => writeFileSync(path.join(dir, ".credentials.json"), JSON.stringify(obj));

  it("maps subscriptionType to a label", () => {
    write({ claudeAiOauth: { subscriptionType: "pro", accessToken: "SECRET" } });
    expect(readTier(dir)).toBe("Pro");
    write({ claudeAiOauth: { subscriptionType: "max" } });
    expect(readTier(dir)).toBe("Max");
  });

  it("returns null when file/field missing or corrupt", () => {
    expect(readTier(dir)).toBeNull();
    write({ claudeAiOauth: {} });
    expect(readTier(dir)).toBeNull();
    writeFileSync(path.join(dir, ".credentials.json"), "{ broken");
    expect(readTier(dir)).toBeNull();
  });
});
