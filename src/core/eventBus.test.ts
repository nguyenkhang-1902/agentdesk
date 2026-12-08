import { describe, it, expect } from "vitest";
import { EventBus } from "./eventBus.js";
import type { AgentEvent } from "./events.js";

describe("EventBus", () => {
  it("delivers emitted events to subscribers and stops after unsubscribe", () => {
    const bus = new EventBus();
    const got: AgentEvent[] = [];
    const off = bus.on((e) => got.push(e));
    bus.emit({ type: "status_change", agentId: "a1", status: "working" });
    off();
    bus.emit({ type: "status_change", agentId: "a1", status: "ended" });
    expect(got).toHaveLength(1);
    expect(got[0]).toEqual({ type: "status_change", agentId: "a1", status: "working" });
  });
});
