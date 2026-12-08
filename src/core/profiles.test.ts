import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Profiles } from "./profiles.js";

describe("Profiles", () => {
  let base: string, store: string, root: string, def: string, p: Profiles;
  beforeEach(() => {
    base = mkdtempSync(path.join(tmpdir(), "agentdesk-acc-"));
    store = path.join(base, "accounts.json");
    root = path.join(base, "accounts");
    def = path.join(base, "default-login");
    mkdirSync(def, { recursive: true });
    p = new Profiles(store, root, def);
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it("always lists default first; dirOf(default) is the passed defaultDir", () => {
    expect(p.names()).toEqual(["default"]);
    expect(p.dirOf("default")).toBe(def);
  });

  it("create makes a dir under root, rejects bad names and 'default', persists", () => {
    p.create("work");
    expect(existsSync(path.join(root, "work"))).toBe(true);
    expect(p.names()).toEqual(["default", "work"]);
    expect(() => p.create("default")).toThrow();
    expect(() => p.create("../esc")).toThrow();
    expect(() => p.create("work")).toThrow(); // trùng
    // tải lại từ đĩa: vẫn còn
    expect(new Profiles(store, root, def).names()).toEqual(["default", "work"]);
  });

  it("loggedIn reflects presence of .credentials.json", () => {
    p.create("work");
    const info = () => p.list().find((a) => a.name === "work")!.loggedIn;
    expect(info()).toBe(false);
    writeFileSync(path.join(root, "work", ".credentials.json"), "{}");
    expect(info()).toBe(true);
  });

  it("envFor sets CLAUDE_CONFIG_DIR; delete keeps the dir but drops from list; cannot delete default", () => {
    p.create("work");
    expect(p.envFor("work")).toEqual({ CLAUDE_CONFIG_DIR: path.join(root, "work") });
    p.delete("work");
    expect(p.names()).toEqual(["default"]);
    expect(existsSync(path.join(root, "work"))).toBe(true); // dir giữ lại
    expect(() => p.delete("default")).toThrow();
  });

  it("loginHint prints a PowerShell command pointing CLAUDE_CONFIG_DIR at the account dir", () => {
    p.create("work");
    const h = p.loginHint("work");
    expect(h).toContain("CLAUDE_CONFIG_DIR");
    expect(h).toContain(path.join(root, "work"));
    expect(h).toContain("auth login");
  });

  it("usageHint points at the account dir and mentions /usage", () => {
    p.create("work");
    const h = p.usageHint("work");
    expect(h).toContain("CLAUDE_CONFIG_DIR");
    expect(h).toContain(path.join(root, "work"));
    expect(h).toContain("/usage");
  });
});
