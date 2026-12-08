import { app, BrowserWindow, ipcMain } from "electron";
import { join } from "node:path";
import { mkdirSync, existsSync } from "node:fs";
import { Profiles } from "../core/profiles.js";
import { AgentManager, type TeamMeta } from "../core/agentManager.js";
import { StateStore } from "../core/stateStore.js";
import { EventBus } from "../core/eventBus.js";
import { SdkClient } from "../core/sdkClient.js";
import { UsageStore } from "../core/usageStore.js";
import { readTier } from "../core/tier.js";
import type { AgentEvent, AgentPerms } from "../core/events.js";

let manager: AgentManager;

function setupCore(): void {
  const bus = new EventBus();
  const userData = app.getPath("userData");
  const store = new StateStore(join(userData, "state.json"));
  const accountsRoot = join(userData, "accounts");
  mkdirSync(accountsRoot, { recursive: true });
  // "default" account's config-dir: an existing login via AGENTDESK_DEFAULT_CONFIG_DIR
  // (dev sets it to login/default to skip re-login), else userData/accounts/default.
  const envDefault = process.env.AGENTDESK_DEFAULT_CONFIG_DIR;
  const defaultDir = envDefault && existsSync(envDefault) ? envDefault : join(accountsRoot, "default");
  mkdirSync(defaultDir, { recursive: true });
  const profiles = new Profiles(join(userData, "accounts.json"), accountsRoot, defaultDir);
  const usage = new UsageStore(join(userData, "usage.json"));
  manager = new AgentManager((opts) => new SdkClient(opts), store, (e) => bus.emit(e), 8, (acc) => profiles.dirOf(acc), (acc, tok) => usage.add(acc, tok));
  bus.on((e: AgentEvent) => {
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send("agent:event", e);
  });

  ipcMain.handle("agent:create", (_e, task: string, account: string, model?: string, cwd?: string, perms?: AgentPerms, meta?: TeamMeta) => manager.create(task, account, model, cwd, perms, meta));
  ipcMain.handle("agent:decide", (_e, id: string, requestId: string, allow: boolean, message?: string) => manager.decide(id, requestId, allow, message));
  ipcMain.handle("accounts:list", () =>
    profiles.list().map((a) => ({ name: a.name, loggedIn: a.loggedIn, tier: readTier(profiles.dirOf(a.name)), weeklyTokens: usage.thisWeek(a.name) })),
  );
  ipcMain.handle("accounts:usageHint", (_e, name: string) => profiles.usageHint(name));
  ipcMain.handle("accounts:create", (_e, name: string) => profiles.create(name));
  ipcMain.handle("accounts:delete", (_e, name: string) => profiles.delete(name));
  ipcMain.handle("accounts:loginHint", (_e, name: string) => profiles.loginHint(name));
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
