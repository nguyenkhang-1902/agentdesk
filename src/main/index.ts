import { app, BrowserWindow, ipcMain } from "electron";
import { join } from "node:path";
import { AgentManager } from "../core/agentManager.js";
import { StateStore } from "../core/stateStore.js";
import { EventBus } from "../core/eventBus.js";
import { SdkClient } from "../core/sdkClient.js";
import type { AgentEvent } from "../core/events.js";

let manager: AgentManager;

function setupCore(): void {
  const bus = new EventBus();
  const store = new StateStore(join(app.getPath("userData"), "state.json"));
  manager = new AgentManager((opts) => new SdkClient(opts), store, (e) => bus.emit(e));
  bus.on((e: AgentEvent) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send("agent:event", e);
  });

  ipcMain.handle("agent:create", (_e, task: string, model?: string, cwd?: string) => manager.create(task, model, cwd));
  ipcMain.handle("agent:stop", (_e, id: string) => manager.stop(id));
  ipcMain.handle("agent:send", (_e, id: string, text: string) => manager.send(id, text));
  ipcMain.handle("agent:fork", (_e, id: string, text: string) => manager.fork(id, text));
  ipcMain.handle("agent:resume", (_e, id: string) => manager.resume(id));
  ipcMain.handle("agent:list", () => manager.list());
  ipcMain.handle("agent:clear", (_e, id: string) => manager.clear(id));
}

function createWindow() {
  const win = new BrowserWindow({
    width: 900,
    height: 640,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    win.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  setupCore();
  createWindow();
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
