import type { AgentEvent, AgentView } from "../core/events";
declare global {
  interface Window {
    agentdesk: {
      create(task: string, model?: string, cwd?: string): Promise<string>;
      stop(id: string): Promise<void>;
      send(id: string, text: string): Promise<void>;
      fork(id: string, text: string): Promise<string>;
      resume(id: string): Promise<string>;
      list(): Promise<AgentView[]>;
      clear(id: string): Promise<void>;
      onEvent(fn: (e: AgentEvent) => void): void;
    };
  }
}
export {};
