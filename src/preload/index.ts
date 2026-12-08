import { contextBridge, ipcRenderer } from "electron";
import type { AgentEvent, AgentView } from "../core/events.js";

contextBridge.exposeInMainWorld("agentdesk", {
  create: (task: string, model?: string, cwd?: string): Promise<string> => ipcRenderer.invoke("agent:create", task, model, cwd),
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
