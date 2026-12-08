import type { AgentEvent, AgentView, AccountView } from "../core/events";

export type Block =
  | { kind: "text"; text: string }
  | { kind: "tool_use"; name: string; input: unknown }
  | { kind: "tool_result"; content: string; isError: boolean }
  | { kind: "permission"; requestId: string; toolName: string; title: string; input: unknown; decided?: "allow" | "deny" }
  | { kind: "result"; subtype: string; costUsd: number; inputTokens: number; outputTokens: number }
  | { kind: "error"; message: string };

export interface UiState {
  agents: Record<string, AgentView>;
  order: string[];
  transcripts: Record<string, Block[]>;
  accounts: AccountView[];
  selectedId: string | null;
}

export const initialState: UiState = { agents: {}, order: [], transcripts: {}, accounts: [], selectedId: null };

export type Action =
  | { type: "event"; event: AgentEvent }
  | { type: "setAgents"; agents: AgentView[] }
  | { type: "setAccounts"; accounts: AccountView[] }
  | { type: "decide"; agentId: string; requestId: string; allow: boolean }
  | { type: "select"; id: string | null };

function push(state: UiState, id: string, block: Block): Record<string, Block[]> {
  return { ...state.transcripts, [id]: [...(state.transcripts[id] ?? []), block] };
}

function viewFrom(e: Extract<AgentEvent, { type: "agent_created" }>): AgentView {
  return { agentId: e.agentId, task: e.task, status: "starting", costUsd: 0, tokens: 0, parentId: e.parentId ?? null, account: e.account, team: e.team, role: e.role, name: e.name };
}

export function reduce(state: UiState, action: Action): UiState {
  if (action.type === "select") return { ...state, selectedId: action.id };
  if (action.type === "setAccounts") return { ...state, accounts: action.accounts };
  if (action.type === "decide") {
    const t = state.transcripts[action.agentId];
    if (!t) return state;
    const next = t.map((b) =>
      b.kind === "permission" && b.requestId === action.requestId ? { ...b, decided: action.allow ? ("allow" as const) : ("deny" as const) } : b,
    );
    return { ...state, transcripts: { ...state.transcripts, [action.agentId]: next } };
  }
  if (action.type === "setAgents") {
    const agents: Record<string, AgentView> = {};
    const order: string[] = [];
    for (const v of action.agents) {
      agents[v.agentId] = v;
      order.push(v.agentId);
    }
    const selectedId = state.selectedId && agents[state.selectedId] ? state.selectedId : order[0] ?? null;
    return { ...state, agents, order, selectedId };
  }
  const e = action.event;
  switch (e.type) {
    case "agent_created": {
      if (state.agents[e.agentId]) return state;
      return {
        ...state,
        agents: { ...state.agents, [e.agentId]: viewFrom(e) },
        order: [...state.order, e.agentId],
        transcripts: { ...state.transcripts, [e.agentId]: [] },
        selectedId: state.selectedId ?? e.agentId,
      };
    }
    case "agent_removed": {
      const agents = { ...state.agents };
      delete agents[e.agentId];
      const transcripts = { ...state.transcripts };
      delete transcripts[e.agentId];
      const order = state.order.filter((id) => id !== e.agentId);
      const selectedId = state.selectedId === e.agentId ? order[0] ?? null : state.selectedId;
      return { ...state, agents, order, transcripts, selectedId };
    }
    case "status_change": {
      const a = state.agents[e.agentId];
      if (!a) return state;
      return { ...state, agents: { ...state.agents, [e.agentId]: { ...a, status: e.status } } };
    }
    case "text": {
      const t = state.transcripts[e.agentId] ?? [];
      const last = t[t.length - 1];
      if (last && last.kind === "text") {
        const merged = [...t.slice(0, -1), { kind: "text", text: last.text + e.text } as Block];
        return { ...state, transcripts: { ...state.transcripts, [e.agentId]: merged } };
      }
      return { ...state, transcripts: push(state, e.agentId, { kind: "text", text: e.text }) };
    }
    case "tool_use":
      return { ...state, transcripts: push(state, e.agentId, { kind: "tool_use", name: e.name, input: e.input }) };
    case "tool_result":
      return { ...state, transcripts: push(state, e.agentId, { kind: "tool_result", content: e.content, isError: e.isError }) };
    case "permission_request":
      return { ...state, transcripts: push(state, e.agentId, { kind: "permission", requestId: e.requestId, toolName: e.toolName, title: e.title, input: e.input }) };
    case "error":
      return { ...state, transcripts: push(state, e.agentId, { kind: "error", message: e.message }) };
    case "result": {
      const transcripts = push(state, e.agentId, { kind: "result", subtype: e.subtype, costUsd: e.costUsd, inputTokens: e.inputTokens, outputTokens: e.outputTokens });
      const a = state.agents[e.agentId];
      if (!a) return { ...state, transcripts };
      const used = e.inputTokens + e.outputTokens;
      // Agent cost/token: chỉ lượt success (khớp worker). Usage/tuần của account:
      // mọi result kể cả lỗi (khớp agentManager.addUsage) → cập nhật panel live, khỏi đọc lại file login.
      const agents =
        e.subtype === "success"
          ? { ...state.agents, [e.agentId]: { ...a, costUsd: a.costUsd + e.costUsd, tokens: a.tokens + used } }
          : state.agents;
      const accounts = state.accounts.map((acc) => (acc.name === a.account ? { ...acc, weeklyTokens: acc.weeklyTokens + used } : acc));
      return { ...state, transcripts, agents, accounts };
    }
    default:
      return state;
  }
}
