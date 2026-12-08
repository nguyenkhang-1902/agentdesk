import { EventEmitter } from "node:events";
import type { AgentEvent } from "./events.js";

export class EventBus {
  private ee = new EventEmitter();
  on(fn: (e: AgentEvent) => void): () => void {
    this.ee.on("event", fn);
    return () => this.ee.off("event", fn);
  }
  emit(e: AgentEvent): void {
    this.ee.emit("event", e);
  }
}
