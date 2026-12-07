import { contextBridge, ipcRenderer } from "electron";
import type { IpcRendererEvent } from "electron";

contextBridge.exposeInMainWorld("agentdesk", {
  run(prompt: string, onEvent: (e: unknown) => void): Promise<void> {
    const listener = (_: IpcRendererEvent, e: unknown) => onEvent(e);
    ipcRenderer.on("agent:event", listener);
    return ipcRenderer.invoke("agent:run", prompt).finally(() => {
      ipcRenderer.removeListener("agent:event", listener);
    });
  },
});

declare global {
  interface Window {
    agentdesk: { run(prompt: string, onEvent: (e: unknown) => void): Promise<void> };
  }
}
