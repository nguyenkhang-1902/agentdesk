import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { resolveClaudeBinary } from "./sdkClient.js";

export interface AccountInfo {
  name: string;
  loggedIn: boolean;
}

const DEFAULT = "default";
const VALID = /^[a-zA-Z0-9_-]{1,40}$/;

export class Profiles {
  private names_: string[];

  constructor(
    private storePath: string,
    private root: string,
    private defaultDir: string,
  ) {
    this.names_ = this.load();
  }

  private load(): string[] {
    try {
      const d = JSON.parse(readFileSync(this.storePath, "utf8"));
      if (Array.isArray(d)) return d.filter((n) => typeof n === "string" && VALID.test(n));
    } catch {
      /* missing/corrupt -> none */
    }
    return [];
  }

  private save(): void {
    const tmp = this.storePath + ".tmp"; // atomic: write then rename, như stateStore
    writeFileSync(tmp, JSON.stringify(this.names_, null, 2));
    renameSync(tmp, this.storePath);
  }

  names(): string[] {
    return [DEFAULT, ...[...this.names_].sort()];
  }

  dirOf(name: string): string {
    return name === DEFAULT ? this.defaultDir : path.join(this.root, name);
  }

  private loggedIn(name: string): boolean {
    return existsSync(path.join(this.dirOf(name), ".credentials.json"));
  }

  list(): AccountInfo[] {
    return this.names().map((name) => ({ name, loggedIn: this.loggedIn(name) }));
  }

  create(name: string): void {
    if (name === DEFAULT || !VALID.test(name)) throw new Error(`tên account không hợp lệ: ${name}`);
    if (this.names_.includes(name)) throw new Error(`account đã tồn tại: ${name}`);
    mkdirSync(path.join(this.root, name), { recursive: true });
    this.names_.push(name);
    this.save();
  }

  delete(name: string): void {
    if (name === DEFAULT) throw new Error("không xoá được account mặc định");
    if (!this.names_.includes(name)) throw new Error(`không có account: ${name}`);
    this.names_ = this.names_.filter((n) => n !== name); // giữ dir trên đĩa để không mất login
    this.save();
  }

  envFor(name: string): Record<string, string> {
    return { CLAUDE_CONFIG_DIR: this.dirOf(name) };
  }

  private hint(name: string, slash: string): string {
    const bin = resolveClaudeBinary();
    const cmd = bin ? `& "${bin}"` : "claude";
    return `$env:CLAUDE_CONFIG_DIR="${this.dirOf(name)}"; ${cmd}   # rồi gõ ${slash}`;
  }

  loginHint(name: string): string {
    return this.hint(name, "/login");
  }

  usageHint(name: string): string {
    return this.hint(name, "/usage");
  }
}
