import { readFileSync, writeFileSync, renameSync } from "node:fs";

export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7; // CN=7
  t.setUTCDate(t.getUTCDate() + 4 - day); // về thứ 5 cùng tuần ISO
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

interface UsageData {
  weeks: Record<string, Record<string, number>>; // account -> isoweek -> tokens
}

export class UsageStore {
  private data: UsageData;

  constructor(private path: string) {
    this.data = this.load();
  }

  private load(): UsageData {
    try {
      const d = JSON.parse(readFileSync(this.path, "utf8"));
      if (d && typeof d === "object" && d.weeks) return d as UsageData;
    } catch {
      /* missing/corrupt */
    }
    return { weeks: {} };
  }

  private save(): void {
    const tmp = this.path + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.path);
  }

  add(account: string, tokens: number, now: Date = new Date()): void {
    const wk = isoWeek(now);
    const acc = (this.data.weeks[account] ??= {});
    acc[wk] = (acc[wk] ?? 0) + tokens;
    this.save();
  }

  thisWeek(account: string, now: Date = new Date()): number {
    return this.data.weeks[account]?.[isoWeek(now)] ?? 0;
  }
}
