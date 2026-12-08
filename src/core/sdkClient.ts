import path from "node:path";
import fs from "node:fs";
import type { ClientEvent, SdkClientOptions, SdkClientLike } from "./events.js";

export type { ClientEvent, SdkClientOptions, SdkClientLike } from "./events.js";

// SDK đẩy kết quả tool về trong message role "user", block type "tool_result".
// content có thể là string hoặc mảng block {type:"text",text}. Làm phẳng về string.
export function flattenToolResult(block: any): { toolUseId: string; content: string; isError: boolean } {
  const c = block?.content;
  const content =
    typeof c === "string"
      ? c
      : Array.isArray(c)
        ? c.map((p: any) => (typeof p === "string" ? p : p?.text ?? "")).filter(Boolean).join("\n")
        : "";
  return { toolUseId: block?.tool_use_id ?? "", content, isError: block?.is_error ?? false };
}

// Hàng đợi push-được, là AsyncIterable<SDKUserMessage>: worker đẩy lượt, SDK đọc dần.
class PushQueue<T> {
  private items: T[] = [];
  private resolver: ((r: IteratorResult<T>) => void) | null = null;
  private closed = false;
  push(item: T): void {
    if (this.closed) return; // stream đã đóng: bỏ qua, không nạp lượt chết
    if (this.resolver) {
      const r = this.resolver;
      this.resolver = null;
      r({ value: item, done: false });
    } else {
      this.items.push(item);
    }
  }
  close(): void {
    this.closed = true;
    if (this.resolver) {
      const r = this.resolver;
      this.resolver = null;
      r({ value: undefined as any, done: true });
    }
  }
  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: (): Promise<IteratorResult<T>> => {
        if (this.items.length) return Promise.resolve({ value: this.items.shift()!, done: false });
        if (this.closed) return Promise.resolve({ value: undefined as any, done: true });
        return new Promise((resolve) => (this.resolver = resolve));
      },
    };
  }
}

export type QueryFn = (args: { prompt: AsyncIterable<any>; options?: any }) => AsyncIterable<any> & {
  interrupt?: () => Promise<unknown>;
};

// SDK ESM-only (sdk.mjs): nạp qua dynamic import() để không dính ERR_REQUIRE_ESM khi đóng gói.
let sdkMod: any;
async function loadSdk(): Promise<any> {
  if (!sdkMod) sdkMod = await import("@anthropic-ai/claude-agent-sdk");
  return sdkMod;
}
async function loadRealQuery(): Promise<QueryFn> {
  return (await loadSdk()).query as unknown as QueryFn;
}

// Dựng "server tool trong tiến trình" cấp cho agent nhóm: delegate (trưởng giao thợ) và
// message_teammate (nhắn đồng đội). Handler gọi callback do agentManager cấp.
async function buildTeamServer(teamTools: NonNullable<SdkClientOptions["teamTools"]>): Promise<unknown> {
  const { createSdkMcpServer, tool } = await loadSdk();
  const { z } = await import("zod");
  const tools = [];
  if (teamTools.delegate) {
    const delegate = teamTools.delegate;
    tools.push(
      tool(
        "delegate",
        "Giao 1 việc con cho 1 thợ (session con, model nhỏ hơn) và nhận lại kết quả của thợ.",
        { task: z.string(), model: z.string().optional() },
        async (args: { task: string; model?: string }) => ({ content: [{ type: "text", text: await delegate(args.task, args.model) }] }),
      ),
    );
  }
  if (teamTools.messageTeammate) {
    const messageTeammate = teamTools.messageTeammate;
    tools.push(
      tool(
        "message_teammate",
        "Nhắn 1 đồng đội trong nhóm theo tên và nhận trả lời của họ.",
        { teammate: z.string(), message: z.string() },
        async (args: { teammate: string; message: string }) => ({ content: [{ type: "text", text: await messageTeammate(args.teammate, args.message) }] }),
      ),
    );
  }
  return createSdkMcpServer({ name: "team", tools });
}

// Binary Claude bọc theo nền tảng: dev=hoisted cạnh sdk; đóng gói=nested trong node_modules của sdk & trong app.asar.
// Binary trong app.asar không exec được → trỏ sang bản app.asar.unpacked.
export function resolveClaudeBinary(): string | undefined {
  try {
    const sdkDir = path.dirname(require.resolve("@anthropic-ai/claude-agent-sdk"));
    const pkg = `claude-agent-sdk-${process.platform}-${process.arch}`;
    const bin = process.platform === "win32" ? "claude.exe" : "claude";
    const candidates = [
      path.join(sdkDir, "..", pkg, bin),
      path.join(sdkDir, "node_modules", "@anthropic-ai", pkg, bin),
    ];
    const found = candidates.find((c) => fs.existsSync(c));
    return found && asarToUnpacked(found);
  } catch {
    return undefined;
  }
}

export function asarToUnpacked(p: string): string {
  return p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}

function inputTokensOf(usage: any): number {
  return (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0);
}

export class SdkClient implements SdkClientLike {
  sessionId: string | null = null;
  readonly cwd?: string;
  private queue = new PushQueue<any>();
  private stream?: AsyncIterable<any> & { interrupt?: () => Promise<unknown> };

  constructor(
    private opts: SdkClientOptions,
    private queryFn?: QueryFn,
  ) {
    this.cwd = opts.cwd;
  }

  query(text: string): void {
    this.queue.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null });
  }

  async *events(): AsyncGenerator<ClientEvent> {
    const queryFn = this.queryFn ?? (await loadRealQuery());
    const options: Record<string, unknown> = { env: { ...process.env } };
    if (this.opts.configDir) options.env = { ...process.env, CLAUDE_CONFIG_DIR: this.opts.configDir };
    if (this.opts.resume) options.resume = this.opts.resume;
    if (this.opts.forkSession) options.forkSession = true;
    if (this.opts.cwd) options.cwd = this.opts.cwd;
    if (this.opts.model) options.model = this.opts.model;
    if (this.opts.permissionMode) {
      options.permissionMode = this.opts.permissionMode;
      if (this.opts.permissionMode === "bypassPermissions") options.allowDangerouslySkipPermissions = true;
    }
    if (this.opts.allowedTools?.length) options.allowedTools = this.opts.allowedTools;
    if (this.opts.disallowedTools?.length) options.disallowedTools = this.opts.disallowedTools;
    if (this.opts.skills) {
      options.skills = this.opts.skills;
      // Chỉ "user" (config-dir của account) để CLI tìm SKILL.md; KHÔNG lấy project/local
      // kẻo nạp .claude/settings của thư mục làm việc và âm thầm nới quyền tool.
      options.settingSources = ["user"];
    }
    if (this.opts.canUseTool) {
      const cb = this.opts.canUseTool;
      options.canUseTool = (toolName: string, input: Record<string, unknown>, meta: any) =>
        cb(toolName, input, { requestId: meta?.requestId ?? "", title: meta?.title ?? toolName });
    }
    if (this.opts.appendSystemPrompt) options.appendSystemPrompt = this.opts.appendSystemPrompt;
    if (!this.queryFn) {
      const bin = resolveClaudeBinary();
      if (bin) options.pathToClaudeCodeExecutable = bin;
      // Tool nội bộ của đội chỉ dựng được với SDK thật (cần createSdkMcpServer).
      const tt = this.opts.teamTools;
      if (tt && (tt.delegate || tt.messageTeammate)) options.mcpServers = { team: await buildTeamServer(tt) };
    }
    this.stream = queryFn({ prompt: this.queue, options }) as any;

    for await (const msg of this.stream!) {
      if (msg?.type === "system" && msg.session_id) {
        this.sessionId = msg.session_id;
      } else if (msg?.type === "assistant") {
        for (const block of msg.message?.content ?? []) {
          if (block?.type === "text") yield { type: "text", text: block.text };
          else if (block?.type === "tool_use") yield { type: "tool_use", name: block.name, input: block.input };
        }
      } else if (msg?.type === "user") {
        for (const block of msg.message?.content ?? []) {
          if (block?.type === "tool_result") {
            const r = flattenToolResult(block);
            yield { type: "tool_result", toolUseId: r.toolUseId, content: r.content, isError: r.isError };
          }
        }
      } else if (msg?.type === "result") {
        if (msg.session_id) this.sessionId = msg.session_id;
        const u = msg.usage ?? {};
        yield {
          type: "result",
          subtype: msg.subtype ?? "success",
          costUsd: msg.total_cost_usd ?? 0,
          inputTokens: inputTokensOf(u),
          outputTokens: u.output_tokens ?? 0,
        };
      }
    }
  }

  async interrupt(): Promise<void> {
    await this.stream?.interrupt?.();
    this.queue.close();
  }
}
