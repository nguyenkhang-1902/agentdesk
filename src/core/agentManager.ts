import { Worker } from "./worker.js";
import type { StateStore } from "./stateStore.js";
import type { AgentEvent, AgentPerms, AgentRecord, AgentRole, AgentStatus, AgentView, ClientFactory } from "./events.js";

export class TooManyAgents extends Error {}

// Nhãn nhóm của 1 agent: ở nhóm nào, vai gì, tên gọi để đồng đội nhắn.
export interface TeamMeta {
  team?: string;
  role?: AgentRole;
  name?: string;
}

export class AgentManager {
  private workers = new Map<string, Worker>();
  private parent = new Map<string, string | null>();
  private account = new Map<string, string>();
  private perms = new Map<string, AgentPerms>();
  private meta = new Map<string, TeamMeta>();

  constructor(
    private clientFactory: ClientFactory,
    private store: StateStore,
    private emit: (e: AgentEvent) => void,
    private maxAgents = 3,
    private configDirFor: (account: string) => string = () => "",
    private addUsage: (account: string, tokens: number) => void = () => {},
    private workerModel = "sonnet",
  ) {}

  private id(): string {
    return Math.random().toString(16).slice(2, 10);
  }

  private record(w: Worker): void {
    const m = this.meta.get(w.agentId) ?? {};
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
      team: m.team,
      role: m.role,
      name: m.name,
    });
  }

  // Bối cảnh nhắc agent biết mình ở nhóm nào, đồng đội là ai, dùng tool gì.
  private teamContext(agentId: string, m: TeamMeta): string {
    const mates = [...this.workers.keys()]
      .filter((id) => id !== agentId && this.meta.get(id)?.team === m.team)
      .map((id) => `- ${this.meta.get(id)?.name ?? id} (${this.meta.get(id)?.role ?? "member"})`)
      .join("\n");
    const lead = m.role === "lead" ? 'Dùng tool "delegate" để giao việc con cho thợ (session con, model nhỏ hơn) và nhận lại kết quả.\n' : "";
    return `Bạn là "${m.name ?? agentId}", vai ${m.role}, trong nhóm "${m.team}".
Đồng đội hiện có:
${mates || "(chưa có ai khác)"}
${lead}Dùng tool "message_teammate" để hỏi/nhắn 1 đồng đội theo tên và nhận trả lời.`;
  }

  // Dựng worker (chưa chạy). launch() = build + start; delegate() = build + startAndWait.
  private build(agentId: string, task: string, opts: { resume?: string; forkSession?: boolean; cwd?: string; model?: string }, parentId: string | null, account: string, perms: AgentPerms, m: TeamMeta): Worker {
    this.parent.set(agentId, parentId);
    this.account.set(agentId, account);
    this.perms.set(agentId, perms);
    this.meta.set(agentId, m);
    const isTeam = !!m.team && m.role !== "solo";
    // w gán ngay dưới; canUseTool/teamTools chỉ chạy sau start nên tham chiếu trễ là an toàn.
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
      appendSystemPrompt: isTeam ? this.teamContext(agentId, m) : undefined,
      teamTools: isTeam
        ? {
            messageTeammate: (teammate, message) => this.relayMessage(agentId, teammate, message),
            delegate: m.role === "lead" ? (t, model) => this.delegate(agentId, t, model) : undefined,
          }
        : undefined,
    });
    const emit = (e: AgentEvent) => {
      // Đếm MỌI result (kể cả turn lỗi): token đã tiêu thật, tính vào hạn mức tuần của account.
      // Khác với w.tokens (chỉ cộng turn success) — đó là "việc xong", còn đây là "đã xài".
      if (e.type === "result") this.addUsage(account, e.inputTokens + e.outputTokens);
      this.emit(e);
    };
    w = new Worker(agentId, task, client, emit, () => this.record(w));
    this.workers.set(agentId, w);
    return w;
  }

  private launch(agentId: string, task: string, opts: { resume?: string; forkSession?: boolean; cwd?: string; model?: string }, parentId: string | null, account: string, perms: AgentPerms, m: TeamMeta = {}): Worker {
    const w = this.build(agentId, task, opts, parentId, account, perms, m);
    void w.start();
    return w;
  }

  // Trưởng giao 1 việc con: sinh thợ (cùng account, model nhỏ hơn), chờ xong, trả kết quả.
  async delegate(leadId: string, task: string, model?: string): Promise<string> {
    if (!this.workers.has(leadId)) return "Trưởng nhóm không còn chạy.";
    if (this.workers.size >= this.maxAgents) return `Đã đủ ${this.maxAgents} agent, không giao thêm được. Hãy làm tuần tự.`;
    const account = this.account.get(leadId) ?? "default";
    const team = this.meta.get(leadId)?.team;
    const perms = this.perms.get(leadId) ?? {};
    const workerId = this.id();
    const name = `thợ-${workerId.slice(0, 4)}`;
    const w = this.build(workerId, task, { model: model ?? this.workerModel }, leadId, account, perms, { team, role: "member", name });
    this.record(w);
    this.emit({ type: "agent_created", agentId: workerId, task, account, parentId: leadId, team, role: "member", name });
    const reply = await w.startAndWait();
    // Giao-rồi-xong: trả slot về (để trưởng giao tiếp việc khác), giữ bản ghi (ended, lồng dưới trưởng) để xem lại.
    await this.stop(workerId);
    return reply;
  }

  // Nhắn 1 đồng đội cùng nhóm theo tên, chờ trả lời.
  async relayMessage(fromId: string, teammateName: string, message: string): Promise<string> {
    const team = this.meta.get(fromId)?.team;
    const target = [...this.workers.entries()].find(
      ([id]) => id !== fromId && this.meta.get(id)?.team === team && (this.meta.get(id)?.name ?? "").toLowerCase() === teammateName.toLowerCase(),
    );
    if (!target) {
      const names = [...this.workers.keys()]
        .filter((id) => id !== fromId && this.meta.get(id)?.team === team)
        .map((id) => this.meta.get(id)?.name ?? id);
      return `Không tìm thấy đồng đội "${teammateName}". Đồng đội trong nhóm: ${names.join(", ") || "(chưa có ai)"}.`;
    }
    try {
      return await target[1].ask(message);
    } catch {
      return `Đồng đội "${teammateName}" đang bận, chưa nhắn được — thử lại sau.`;
    }
  }

  create(task: string, account: string, model?: string, cwd?: string, perms: AgentPerms = {}, meta: TeamMeta = {}): string {
    if (this.workers.size >= this.maxAgents) throw new TooManyAgents(`max ${this.maxAgents} agents`);
    const agentId = this.id();
    const w = this.launch(agentId, task, { model, cwd }, null, account, perms, meta);
    this.record(w);
    this.emit({ type: "agent_created", agentId, task, account, team: meta.team, role: meta.role, name: meta.name });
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
    const childMeta = this.meta.get(parentId) ?? {};
    const w = this.launch(childId, text, { resume: psid, forkSession: true, cwd: parent.client.cwd }, parentId, childAccount, this.perms.get(parentId) ?? {}, childMeta);
    this.record(w);
    this.emit({ type: "agent_created", agentId: childId, task: text, account: childAccount, parentId, team: childMeta.team, role: childMeta.role, name: childMeta.name });
    return childId;
  }

  resume(agentId: string): string {
    if (this.workers.has(agentId)) return agentId;
    if (this.workers.size >= this.maxAgents) throw new TooManyAgents(`max ${this.maxAgents} agents`);
    const rec = this.store.load().find((r) => r.agentId === agentId);
    if (!rec) throw new Error(`no record ${agentId}`);
    const account = rec.account ?? "default";
    const rMeta: TeamMeta = { team: rec.team, role: rec.role, name: rec.name };
    const w = this.launch(agentId, rec.task, { resume: rec.sessionId ?? undefined }, rec.parentId, account, rec.perms ?? {}, rMeta);
    w.costUsd = rec.costUsd;
    w.tokens = rec.tokens;
    this.record(w);
    this.emit({ type: "agent_created", agentId, task: rec.task, account, team: rMeta.team, role: rMeta.role, name: rMeta.name });
    return agentId;
  }

  clear(agentId: string): void {
    if (this.workers.has(agentId)) throw new Error(`agent ${agentId} còn chạy, dừng trước đã`);
    this.store.remove(agentId);
    this.parent.delete(agentId);
    this.account.delete(agentId);
    this.perms.delete(agentId);
    this.meta.delete(agentId);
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
      team: this.meta.get(w.agentId)?.team,
      role: this.meta.get(w.agentId)?.role,
      name: this.meta.get(w.agentId)?.name,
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
        team: r.team,
        role: r.role,
        name: r.name,
      }));
    return [...live, ...ended];
  }
}
