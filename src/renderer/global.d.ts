import type { AgentEvent, AgentView, AccountView, AgentPerms, AgentRole } from "../core/events";
declare global {
  type TeamMeta = { team?: string; role?: AgentRole; name?: string };
  interface Window {
    agentdesk: {
      create(task: string, account: string, model?: string, cwd?: string, perms?: AgentPerms, meta?: TeamMeta): Promise<string>;
      decide(id: string, requestId: string, allow: boolean, message?: string): Promise<void>;
      accounts: {
        list(): Promise<AccountView[]>;
        create(name: string): Promise<void>;
        delete(name: string): Promise<void>;
        loginHint(name: string): Promise<string>;
        usageHint(name: string): Promise<string>;
      };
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
