export type AgentStatus = "starting" | "working" | "waiting_input" | "error" | "ended";

export type AgentEvent =
  | { type: "agent_created"; agentId: string; task: string; parentId?: string | null }
  | { type: "agent_removed"; agentId: string }
  | { type: "status_change"; agentId: string; status: AgentStatus }
  | { type: "text"; agentId: string; text: string }
  | { type: "tool_use"; agentId: string; name: string; input: unknown }
  | { type: "tool_result"; agentId: string; toolUseId: string; content: string; isError: boolean }
  | { type: "result"; agentId: string; subtype: string; costUsd: number; inputTokens: number; outputTokens: number }
  | { type: "error"; agentId: string; message: string };

export interface AgentRecord {
  agentId: string;
  task: string;
  sessionId: string | null;
  status: AgentStatus;
  parentId: string | null;
  costUsd: number;
  tokens: number;
  account: string;
}

export interface AgentView {
  agentId: string;
  task: string;
  status: AgentStatus;
  costUsd: number;
  tokens: number;
  parentId: string | null;
  account: string;
}

export type ClientEvent =
  | { type: "text"; text: string }
  | { type: "tool_use"; name: string; input: unknown }
  | { type: "tool_result"; toolUseId: string; content: string; isError: boolean }
  | { type: "result"; subtype: string; costUsd: number; inputTokens: number; outputTokens: number };

export interface SdkClientOptions {
  resume?: string;
  forkSession?: boolean;
  cwd?: string;
  model?: string;
  configDir?: string;
}

export interface SdkClientLike {
  sessionId: string | null;
  cwd?: string;
  query(text: string): void;
  events(): AsyncGenerator<ClientEvent>;
  interrupt(): Promise<void>;
}

export type ClientFactory = (opts: SdkClientOptions) => SdkClientLike;
export interface AccountView {
  name: string;
  loggedIn: boolean;
  tier: string | null;
  weeklyTokens: number;
}
export type { AccountInfo } from "./profiles.js";
