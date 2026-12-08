import type { AgentEvent, AgentStatus, ClientEvent, PermissionDecision, SdkClientLike } from "./events.js";

export class AgentBusy extends Error {}

export class Worker {
  status: AgentStatus = "starting";
  costUsd = 0;
  tokens = 0;
  private pending = new Map<string, (r: PermissionDecision) => void>();
  private stopping = false;
  // Gom chữ trả lời của 1 lượt để trưởng/đồng đội nhận kết quả (tính năng đội M6).
  private turnBuf = "";
  private turnResolve: ((text: string) => void) | null = null;

  constructor(
    public agentId: string,
    public task: string,
    public client: SdkClientLike,
    private emit: (e: AgentEvent) => void,
    private persist?: (sessionId: string | null, status: AgentStatus) => void,
  ) {}

  private setStatus(status: AgentStatus): void {
    this.status = status;
    this.emit({ type: "status_change", agentId: this.agentId, status });
  }

  async start(): Promise<void> {
    this.setStatus("working");
    this.client.query(this.task);
    await this.run();
  }

  // Thợ mới: chạy việc được giao, chờ xong lượt đầu rồi trả chữ trả lời về cho trưởng.
  startAndWait(): Promise<string> {
    const p = this.captureTurn();
    void this.start();
    return p;
  }

  // Nhờ agent đang chờ-nhập làm 1 việc, chờ trả lời (đồng đội nhắn nhau).
  async ask(text: string): Promise<string> {
    // Check bận TRƯỚC khi gom lượt: nếu không, captureTurn đè mất lượt đang chờ của người khác.
    if (this.status !== "waiting_input" && this.status !== "error") {
      throw new AgentBusy(`agent ${this.agentId} is ${this.status}`);
    }
    const p = this.captureTurn();
    await this.send(text);
    return p;
  }

  private captureTurn(): Promise<string> {
    this.turnBuf = "";
    return new Promise((resolve) => (this.turnResolve = resolve));
  }

  private resolveTurn(text: string): void {
    const r = this.turnResolve;
    if (!r) return;
    this.turnResolve = null;
    r(text);
  }

  async send(text: string): Promise<void> {
    if (this.status !== "waiting_input" && this.status !== "error") {
      throw new AgentBusy(`agent ${this.agentId} is ${this.status}`);
    }
    this.setStatus("working");
    this.client.query(text);
    // vòng lặp events() vẫn đang chạy từ start(); chỉ đẩy input, không gọi run() lại
  }

  async stop(): Promise<void> {
    this.stopping = true; // nuốt mọi event đuôi (result lỗi / exception do cắt lượt)
    this.clearPending();
    await this.client.interrupt();
    this.setStatus("ended");
  }

  // SDK hỏi quyền dùng tool: đổi sang chờ duyệt, phát request, treo tới khi decide().
  canUseTool(toolName: string, input: Record<string, unknown>, meta: { requestId: string; title: string }): Promise<PermissionDecision> {
    // Phòng requestId rỗng: tự sinh id để nhiều xin-phép song song không trùng key.
    const rid = meta.requestId || `p${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 8)}`;
    this.setStatus("waiting_approval");
    this.emit({ type: "permission_request", agentId: this.agentId, requestId: rid, toolName, title: meta.title, input });
    return new Promise((resolve) => this.pending.set(rid, resolve));
  }

  decide(requestId: string, allow: boolean, message?: string): void {
    const resolve = this.pending.get(requestId);
    if (!resolve) return;
    this.pending.delete(requestId);
    // Chỉ trở lại "working" khi không còn xin-phép nào treo (nhiều tool cùng lượt).
    if (this.pending.size === 0) this.setStatus("working");
    resolve(allow ? { behavior: "allow" } : { behavior: "deny", message: message ?? "Người dùng từ chối" });
  }

  // Dừng/lỗi khi còn request treo: trả deny để SDK không kẹt chờ.
  private clearPending(): void {
    for (const resolve of this.pending.values()) resolve({ behavior: "deny", message: "Agent dừng" });
    this.pending.clear();
  }

  private async run(): Promise<void> {
    try {
      for await (const ev of this.client.events()) this.handle(ev);
    } catch (e) {
      this.fail(e as Error);
    }
  }

  private handle(ev: ClientEvent): void {
    if (this.stopping) return; // đang Dừng: bỏ qua event đuôi để không tô đỏ "error"
    if (ev.type === "text") {
      if (this.status !== "working") this.setStatus("working");
      this.turnBuf += ev.text;
      this.emit({ type: "text", agentId: this.agentId, text: ev.text });
    } else if (ev.type === "tool_use") {
      this.emit({ type: "tool_use", agentId: this.agentId, name: ev.name, input: ev.input });
    } else if (ev.type === "tool_result") {
      this.emit({ type: "tool_result", agentId: this.agentId, toolUseId: ev.toolUseId, content: ev.content, isError: ev.isError });
    } else if (ev.type === "result") {
      this.emit({ type: "result", agentId: this.agentId, subtype: ev.subtype, costUsd: ev.costUsd, inputTokens: ev.inputTokens, outputTokens: ev.outputTokens });
      if (ev.subtype === "success") {
        this.costUsd += ev.costUsd;
        this.tokens += ev.inputTokens + ev.outputTokens;
        this.setStatus("waiting_input");
      } else {
        this.setStatus("error");
      }
      this.persist?.(this.client.sessionId, this.status);
      this.resolveTurn(this.turnBuf); // lượt xong → trả chữ cho người đang chờ (nếu có)
    }
  }

  private fail(e: Error): void {
    if (this.stopping) return; // exception do chính việc Dừng → không phải lỗi thật
    this.clearPending();
    this.setStatus("error");
    this.emit({ type: "error", agentId: this.agentId, message: e.message });
    this.resolveTurn(this.turnBuf || `Lỗi: ${e.message}`); // không treo người đang chờ
  }
}
