import { readFileSync } from "node:fs";
import path from "node:path";

// Nhãn tier từ subscriptionType. CHỈ đọc field này — không chạm accessToken/refreshToken/uuid.
const LABELS: Record<string, string> = { pro: "Pro", max: "Max", max_20x: "Max 20x", free: "Free" };

export function readTier(configDir: string): string | null {
  try {
    const j = JSON.parse(readFileSync(path.join(configDir, ".credentials.json"), "utf8"));
    const sub = j?.claudeAiOauth?.subscriptionType;
    if (typeof sub !== "string" || !sub) return null;
    return LABELS[sub] ?? sub.charAt(0).toUpperCase() + sub.slice(1);
  } catch {
    return null;
  }
}
