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
