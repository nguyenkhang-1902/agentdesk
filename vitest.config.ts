import { defineConfig } from "vitest/config";

// Only our own source tests. login/ holds a Claude config dir whose synced
// plugins ship their own *.test.js that must never be collected here.
export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
});
