import path from "node:path";
import fs from "node:fs";

export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "result"; costUsd: number; inputTokens: number; outputTokens: number };

export type QueryFn = (args: { prompt: string; options?: any }) => AsyncIterable<any>;

// The SDK is ESM-only (sdk.mjs). Our main bundle is CJS, so a static import
// becomes require() and dies with ERR_REQUIRE_ESM when packaged. Load it via
// native dynamic import() — rollup keeps import() intact in the CJS output.
async function loadRealQuery(): Promise<QueryFn> {
  const mod = await import("@anthropic-ai/claude-agent-sdk");
  return mod.query as unknown as QueryFn;
}

// The SDK ships the Claude binary as a per-platform optional dep. In dev it's
// hoisted beside the sdk; electron-builder nests it under the sdk's own
// node_modules and inside app.asar. A binary inside app.asar can't be exec'd —
// point the SDK at the app.asar.unpacked copy instead.
export function resolveClaudeBinary(): string | undefined {
  try {
    const sdkDir = path.dirname(require.resolve("@anthropic-ai/claude-agent-sdk"));
    const pkg = `claude-agent-sdk-${process.platform}-${process.arch}`;
    const bin = process.platform === "win32" ? "claude.exe" : "claude";
    const candidates = [
      path.join(sdkDir, "..", pkg, bin), // hoisted (dev)
      path.join(sdkDir, "node_modules", "@anthropic-ai", pkg, bin), // nested (packaged)
    ];
    const found = candidates.find((c) => fs.existsSync(c));
    return found && asarToUnpacked(found);
  } catch {
    // SDK path not resolvable — let the SDK try its own resolution
    return undefined;
  }
}

// A binary inside app.asar can't be exec'd; its real copy lives in app.asar.unpacked.
export function asarToUnpacked(p: string): string {
  return p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}

export async function runAgent(
  prompt: string,
  emit: (e: AgentEvent) => void,
  opts: { queryFn?: QueryFn; cwd?: string; model?: string } = {},
): Promise<void> {
  const queryFn = opts.queryFn ?? (await loadRealQuery());
  const options: Record<string, unknown> = {
    // SDK replaces the subprocess env when `env` is set — spread process.env or PATH is lost
    env: { ...process.env },
  };
  if (opts.cwd) options.cwd = opts.cwd;
  if (opts.model) options.model = opts.model;
  // Only for the real SDK (tests inject queryFn): make the bundled binary exec-able when packaged
  if (!opts.queryFn) {
    const bin = resolveClaudeBinary();
    if (bin) options.pathToClaudeCodeExecutable = bin;
  }

  for await (const msg of queryFn({ prompt, options })) {
    if (msg?.type === "assistant") {
      for (const block of msg.message?.content ?? []) {
        if (block?.type === "text") emit({ type: "text", text: block.text });
      }
    } else if (msg?.type === "result") {
      const u = msg.usage ?? {};
      emit({
        type: "result",
        costUsd: msg.total_cost_usd ?? 0,
        inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
        outputTokens: u.output_tokens ?? 0,
      });
    }
  }
}
