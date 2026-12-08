import type { AgentEvent, AgentStatus, ClientEvent, SdkClientLike } from "./events.js";

export class AgentBusy extends Error {}

export class Worker {
  status: AgentStatus = "starting";
  costUsd = 0;
  tokens = 0;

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

  async send(text: string): Promise<void> {
    if (this.status !== "waiting_input" && this.status !== "error") {
      throw new AgentBusy(`agent ${this.agentId} is ${this.status}`);
    }
    this.setStatus("working");
    this.client.query(text);
    // vòng lặp events() vẫn đang chạy từ start(); chỉ đẩy input, không gọi run() lại
  }

  async stop(): Promise<void> {
    await this.client.interrupt();
    this.setStatus("ended");
  }

  private async run(): Promise<void> {
    try {
      for await (const ev of this.client.events()) this.handle(ev);
    } catch (e) {
      this.fail(e as Error);
    }
  }

  private handle(ev: ClientEvent): void {
    if (ev.type === "text") {
      if (this.status !== "working") this.setStatus("working");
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
    }
  }

  private fail(e: Error): void {
    this.setStatus("error");
    this.emit({ type: "error", agentId: this.agentId, message: e.message });
  }
}
