import { readFileSync, writeFileSync, renameSync } from "node:fs";
import type { AgentRecord } from "./events.js";

export class StateStore {
  constructor(private path: string) {}

  load(): AgentRecord[] {
    try {
      return JSON.parse(readFileSync(this.path, "utf8")) as AgentRecord[];
    } catch {
      return [];
    }
  }

  save(records: AgentRecord[]): void {
    const tmp = this.path + ".tmp";
    writeFileSync(tmp, JSON.stringify(records, null, 2));
    renameSync(tmp, this.path);
  }

  upsert(record: AgentRecord): void {
    this.save([...this.load().filter((r) => r.agentId !== record.agentId), record]);
  }

  remove(agentId: string): void {
    this.save(this.load().filter((r) => r.agentId !== agentId));
  }
}
