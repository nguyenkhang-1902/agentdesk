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
    const line = `${v.agentId.slice(0, 6)} · ${escapeHtml(v.account)} · ${v.status} · $${v.costUsd.toFixed(4)} · ${v.tokens} tok${v.parentId ? " · fork" : ""}`;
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

// Lệnh login/usage dài: copy sẵn vào clipboard rồi hiện, vì text trong alert() không chọn/copy được.
async function showCmd(what: string, cmd: string): Promise<void> {
  let copied = false;
  try {
    await navigator.clipboard.writeText(cmd);
    copied = true;
  } catch {
    /* clipboard bị chặn -> người dùng tự copy từ text dưới */
  }
  alert(`${what} — ${copied ? "đã COPY lệnh vào clipboard" : "copy lệnh dưới"}. Dán vào PowerShell:\n\n${cmd}`);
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
    await window.agentdesk.create(task, accountSel.value || "default");
  } catch (err) {
    alert((err as Error).message);
  }
  await refresh();
});

const accountSel = document.getElementById("account") as HTMLSelectElement;
const accountList = document.getElementById("accountList")!;

async function refreshAccounts(): Promise<void> {
  const accs = await window.agentdesk.accounts.list();
  const cur = accountSel.value;
  accountSel.innerHTML = accs
    .map((a) => `<option value="${escapeHtml(a.name)}">${escapeHtml(a.name)}${a.tier ? ` (${a.tier})` : ""}${a.loggedIn ? "" : " — chưa login"}</option>`)
    .join("");
  if (accs.some((a) => a.name === cur)) accountSel.value = cur;
  accountList.innerHTML = accs
    .map(
      (a) => `<div data-acc="${escapeHtml(a.name)}">${escapeHtml(a.name)} · ${a.tier ?? "—"} · ${a.loggedIn ? "đã login" : "chưa login"} · ${a.weeklyTokens.toLocaleString()} tok/tuần
      <button data-act="login">Lệnh login</button>
      <button data-act="usage">/usage</button>${a.name === "default" ? "" : `<button data-act="del">Xoá</button>`}</div>`,
    )
    .join("");
}

accountList.addEventListener("click", async (ev) => {
  const btn = (ev.target as HTMLElement).closest("button");
  if (!btn) return;
  const name = (btn.closest("[data-acc]") as HTMLElement).dataset.acc!;
  try {
    if (btn.dataset.act === "login") await showCmd("Đăng nhập", await window.agentdesk.accounts.loginHint(name));
    else if (btn.dataset.act === "usage") await showCmd("Xem usage", await window.agentdesk.accounts.usageHint(name));
    else if (btn.dataset.act === "del") await window.agentdesk.accounts.delete(name);
  } catch (err) {
    alert((err as Error).message);
  }
  await refreshAccounts();
});

document.getElementById("addAccount")!.addEventListener("click", async () => {
  const el = document.getElementById("newAccount") as HTMLInputElement;
  const name = el.value.trim();
  if (!name) return;
  try {
    await window.agentdesk.accounts.create(name);
    el.value = "";
  } catch (err) {
    alert((err as Error).message);
  }
  await refreshAccounts();
});

void refresh();
void refreshAccounts();
