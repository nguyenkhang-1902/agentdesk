import { Worker } from "./worker.js";
import type { StateStore } from "./stateStore.js";
import type { AgentEvent, AgentPerms, AgentRecord, AgentStatus, AgentView, ClientFactory } from "./events.js";

export class TooManyAgents extends Error {}

export class AgentManager {
  private workers = new Map<string, Worker>();
  private parent = new Map<string, string | null>();
  private account = new Map<string, string>();
  private perms = new Map<string, AgentPerms>();

  constructor(
    private clientFactory: ClientFactory,
    private store: StateStore,
    private emit: (e: AgentEvent) => void,
    private maxAgents = 3,
    private configDirFor: (account: string) => string = () => "",
    private addUsage: (account: string, tokens: number) => void = () => {},
  ) {}

  private id(): string {
    return Math.random().toString(16).slice(2, 10);
  }

  private record(w: Worker): void {
    this.store.upsert({
      agentId: w.agentId,
      task: w.task,
      sessionId: w.client.sessionId,
      status: w.status,
      parentId: this.parent.get(w.agentId) ?? null,
      costUsd: w.costUsd,
      tokens: w.tokens,
      account: this.account.get(w.agentId) ?? "default",
      perms: this.perms.get(w.agentId) ?? {},
    });
  }

  private launch(agentId: string, task: string, opts: { resume?: string; forkSession?: boolean; cwd?: string; model?: string }, parentId: string | null, account: string, perms: AgentPerms): Worker {
    this.parent.set(agentId, parentId);
    this.account.set(agentId, account);
    this.perms.set(agentId, perms);
    // w gán ngay dưới; canUseTool chỉ chạy khi SDK hỏi (sau start) nên tham chiếu trễ là an toàn.
    let w!: Worker;
    const client = this.clientFactory({
      resume: opts.resume,
      forkSession: opts.forkSession,
      cwd: opts.cwd,
      model: opts.model,
      configDir: this.configDirFor(account) || undefined,
      permissionMode: perms.permissionMode,
      allowedTools: perms.allowedTools,
      disallowedTools: perms.disallowedTools,
      skills: perms.skills,
      canUseTool: (toolName, input, meta) => w.canUseTool(toolName, input, meta),
    });
    const emit = (e: AgentEvent) => {
      // Đếm MỌI result (kể cả turn lỗi): token đã tiêu thật, tính vào hạn mức tuần của account.
      // Khác với w.tokens (chỉ cộng turn success) — đó là "việc xong", còn đây là "đã xài".
      if (e.type === "result") this.addUsage(account, e.inputTokens + e.outputTokens);
      this.emit(e);
    };
    w = new Worker(agentId, task, client, emit, () => this.record(w));
    this.workers.set(agentId, w);
    void w.start();
    return w;
  }

  create(task: string, account: string, model?: string, cwd?: string, perms: AgentPerms = {}): string {
    if (this.workers.size >= this.maxAgents) throw new TooManyAgents(`max ${this.maxAgents} agents`);
    const agentId = this.id();
    const w = this.launch(agentId, task, { model, cwd }, null, account, perms);
    this.record(w);
    this.emit({ type: "agent_created", agentId, task, account });
    return agentId;
  }

  decide(agentId: string, requestId: string, allow: boolean, message?: string): void {
    this.workers.get(agentId)?.decide(requestId, allow, message);
  }

  async stop(agentId: string): Promise<void> {
    const w = this.workers.get(agentId);
    if (!w) return;
    await w.stop();
    this.record(w); // lưu status "ended" + cost/tokens cuối
    this.workers.delete(agentId);
  }

  async send(agentId: string, text: string): Promise<void> {
    const w = this.workers.get(agentId);
    if (!w) throw new Error(`no live agent ${agentId}`);
    await w.send(text);
  }

  fork(parentId: string, text: string): string {
    const parent = this.workers.get(parentId);
    if (!parent) throw new Error(`no live parent ${parentId}`);
    const psid = parent.client.sessionId;
    if (!psid) throw new Error("phiên cha chưa chạy xong lượt nào, chưa có gì để fork");
    if (this.workers.size >= this.maxAgents) throw new TooManyAgents(`max ${this.maxAgents} agents`);
    const childId = this.id();
    const childAccount = this.account.get(parentId) ?? "default";
    const w = this.launch(childId, text, { resume: psid, forkSession: true, cwd: parent.client.cwd }, parentId, childAccount, this.perms.get(parentId) ?? {});
    this.record(w);
    this.emit({ type: "agent_created", agentId: childId, task: text, account: childAccount, parentId });
    return childId;
  }

  resume(agentId: string): string {
    if (this.workers.has(agentId)) return agentId;
    if (this.workers.size >= this.maxAgents) throw new TooManyAgents(`max ${this.maxAgents} agents`);
    const rec = this.store.load().find((r) => r.agentId === agentId);
    if (!rec) throw new Error(`no record ${agentId}`);
    const account = rec.account ?? "default";
    const w = this.launch(agentId, rec.task, { resume: rec.sessionId ?? undefined }, rec.parentId, account, rec.perms ?? {});
    w.costUsd = rec.costUsd;
    w.tokens = rec.tokens;
    this.record(w);
    this.emit({ type: "agent_created", agentId, task: rec.task, account });
    return agentId;
  }

  clear(agentId: string): void {
    if (this.workers.has(agentId)) throw new Error(`agent ${agentId} còn chạy, dừng trước đã`);
    this.store.remove(agentId);
    this.parent.delete(agentId);
    this.account.delete(agentId);
    this.perms.delete(agentId);
    this.emit({ type: "agent_removed", agentId });
  }

  list(): AgentView[] {
    const live: AgentView[] = [...this.workers.values()].map((w) => ({
      agentId: w.agentId,
      task: w.task,
      status: w.status,
      costUsd: w.costUsd,
      tokens: w.tokens,
      parentId: this.parent.get(w.agentId) ?? null,
      account: this.account.get(w.agentId) ?? "default",
      permissionMode: this.perms.get(w.agentId)?.permissionMode,
    }));
    const liveIds = new Set(this.workers.keys());
    const ended: AgentView[] = this.store
      .load()
      .filter((r: AgentRecord) => !liveIds.has(r.agentId))
      .map((r: AgentRecord) => ({
        agentId: r.agentId,
        task: r.task,
        status: "ended" as AgentStatus,
        costUsd: r.costUsd,
        tokens: r.tokens,
        parentId: r.parentId,
        account: r.account ?? "default",
        permissionMode: r.perms?.permissionMode,
      }));
    return [...live, ...ended];
  }
}
