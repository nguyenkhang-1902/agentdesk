import type { AgentEvent, AgentView } from "../core/events";

const roster = document.getElementById("roster")!;
const taskInput = document.getElementById("task") as HTMLInputElement;
const logs = new Map<string, string[]>();

function statusButtons(v: AgentView): string {
  if (v.status === "ended") return `<button data-act="resume">Resume</button><button data-act="clear">Xoá</button>`;
  if (v.status === "waiting_input" || v.status === "error")
    return `<input class="send" placeholder="gửi tiếp…" /><button data-act="send">Gửi</button><button data-act="fork">Fork</button><button data-act="stop">Dừng</button>`;
  return `<button data-act="stop">Dừng</button>`;
}

function render(views: AgentView[]): void {
  roster.innerHTML = "";
  for (const v of views) {
    const card = document.createElement("div");
    card.style.cssText = "border:1px solid #ccc;margin:8px;padding:8px";
    card.dataset.id = v.agentId;
    const line = `${v.agentId.slice(0, 6)} · ${v.status} · $${v.costUsd.toFixed(4)} · ${v.tokens} tok${v.parentId ? " · fork" : ""}`;
    card.innerHTML = `<b>${escapeHtml(v.task)}</b><br><small>${line}</small>
      <pre class="log" style="max-height:120px;overflow:auto;background:#f6f6f6">${escapeHtml((logs.get(v.agentId) ?? []).join(""))}</pre>
      ${statusButtons(v)}`;
    card.addEventListener("click", (ev) => onAct(ev, v.agentId));
    roster.appendChild(card);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
}

async function onAct(ev: Event, id: string): Promise<void> {
  const btn = (ev.target as HTMLElement).closest("button");
  if (!btn) return;
  const card = ev.currentTarget as HTMLElement;
  const text = (card.querySelector(".send") as HTMLInputElement | null)?.value ?? "";
  const act = btn.dataset.act;
  try {
    if (act === "stop") await window.agentdesk.stop(id);
    else if (act === "resume") await window.agentdesk.resume(id);
    else if (act === "clear") await window.agentdesk.clear(id);
    else if (act === "send" && text) await window.agentdesk.send(id, text);
    else if (act === "fork" && text) await window.agentdesk.fork(id, text);
  } catch (err) {
    alert((err as Error).message);
  }
  await refresh();
}

function appendLog(id: string, s: string): void {
  const arr = logs.get(id) ?? [];
  arr.push(s);
  logs.set(id, arr);
}

async function refresh(): Promise<void> {
  render(await window.agentdesk.list());
}

window.agentdesk.onEvent((e: AgentEvent) => {
  if (e.type === "text") appendLog(e.agentId, e.text);
  else if (e.type === "tool_use") appendLog(e.agentId, `\n[tool] ${e.name}\n`);
  else if (e.type === "result") appendLog(e.agentId, `\n— cost $${e.costUsd.toFixed(4)} · in ${e.inputTokens} · out ${e.outputTokens}\n`);
  else if (e.type === "error") appendLog(e.agentId, `\n[lỗi] ${e.message}\n`);
  void refresh();
});

document.getElementById("create")!.addEventListener("click", async () => {
  const task = taskInput.value.trim();
  if (!task) return;
  taskInput.value = "";
  try {
    await window.agentdesk.create(task);
  } catch (err) {
    alert((err as Error).message);
  }
  await refresh();
});

void refresh();
