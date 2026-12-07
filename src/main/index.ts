import { app, BrowserWindow, ipcMain } from "electron";
import { join } from "node:path";
import { runAgent } from "../core/agent.js";

ipcMain.handle("agent:run", async (event, prompt: string) => {
  await runAgent(prompt, (e) => event.sender.send("agent:event", e));
});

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

app.whenReady().then(createWindow);
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
