import { contextBridge, ipcRenderer } from "electron";
import type { AgentEvent, AgentView, AccountView, AgentPerms, AgentRole } from "../core/events.js";

type TeamMeta = { team?: string; role?: AgentRole; name?: string };

contextBridge.exposeInMainWorld("agentdesk", {
  create: (task: string, account: string, model?: string, cwd?: string, perms?: AgentPerms, meta?: TeamMeta): Promise<string> =>
    ipcRenderer.invoke("agent:create", task, account, model, cwd, perms, meta),
  decide: (id: string, requestId: string, allow: boolean, message?: string): Promise<void> =>
    ipcRenderer.invoke("agent:decide", id, requestId, allow, message),
  accounts: {
    list: (): Promise<AccountView[]> => ipcRenderer.invoke("accounts:list"),
    create: (name: string): Promise<void> => ipcRenderer.invoke("accounts:create", name),
    delete: (name: string): Promise<void> => ipcRenderer.invoke("accounts:delete", name),
    loginHint: (name: string): Promise<string> => ipcRenderer.invoke("accounts:loginHint", name),
    usageHint: (name: string): Promise<string> => ipcRenderer.invoke("accounts:usageHint", name),
  },
  stop: (id: string): Promise<void> => ipcRenderer.invoke("agent:stop", id),
  send: (id: string, text: string): Promise<void> => ipcRenderer.invoke("agent:send", id, text),
  fork: (id: string, text: string): Promise<string> => ipcRenderer.invoke("agent:fork", id, text),
  resume: (id: string): Promise<string> => ipcRenderer.invoke("agent:resume", id),
  list: (): Promise<AgentView[]> => ipcRenderer.invoke("agent:list"),
  clear: (id: string): Promise<void> => ipcRenderer.invoke("agent:clear", id),
  onEvent: (fn: (e: AgentEvent) => void): void => {
    ipcRenderer.on("agent:event", (_ev, e: AgentEvent) => fn(e));
  },
});
