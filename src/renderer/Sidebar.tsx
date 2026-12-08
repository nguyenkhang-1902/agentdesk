import { useState } from "react";
import type { Dispatch } from "react";
import type { UiState, Action } from "./state";
import type { AgentPerms, PermissionMode, AgentRole } from "../core/events";
import { Accounts } from "./Accounts";

const ROLES: { value: AgentRole; label: string }[] = [
  { value: "solo", label: "Đơn lẻ" },
  { value: "lead", label: "Trưởng nhóm" },
  { value: "member", label: "Thành viên nhóm" },
];

const MODES: { value: PermissionMode; label: string }[] = [
  { value: "default", label: "Hỏi từng việc" },
  { value: "acceptEdits", label: "Tự duyệt sửa file" },
  { value: "bypassPermissions", label: "Mở hết (nguy hiểm)" },
  { value: "plan", label: "Chỉ lên kế hoạch" },
];

// "a, b ,c" → ["a","b","c"]; rỗng → undefined (không set, để SDK dùng mặc định).
function parseList(s: string): string[] | undefined {
  const items = s.split(",").map((x) => x.trim()).filter(Boolean);
  return items.length ? items : undefined;
}

export function Sidebar({ state, dispatch }: { state: UiState; dispatch: Dispatch<Action> }): JSX.Element {
  const [task, setTask] = useState("");
  const [account, setAccount] = useState("default");
  const [model, setModel] = useState("");
  const [mode, setMode] = useState<PermissionMode>("default");
  const [allowStr, setAllowStr] = useState("");
  const [denyStr, setDenyStr] = useState("");
  const [skillsStr, setSkillsStr] = useState("");
  const [role, setRole] = useState<AgentRole>("solo");
  const [team, setTeam] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");

  const accounts = state.accounts.length ? state.accounts.map((a) => a.name) : ["default"];
  // account state có thể lệch khi danh sách nạp sau → chốt về giá trị thật trong list.
  const chosen = accounts.includes(account) ? account : accounts[0];

  async function create() {
    if (!task.trim()) return;
    const perms: AgentPerms = {
      permissionMode: mode,
      allowedTools: parseList(allowStr),
      disallowedTools: parseList(denyStr),
      skills: skillsStr.trim().toLowerCase() === "all" ? "all" : parseList(skillsStr),
    };
    const meta = role === "solo" ? {} : { team: team.trim() || "nhóm", role, name: name.trim() || undefined };
    try {
      await window.agentdesk.create(task.trim(), chosen, model || undefined, undefined, perms, meta);
      setTask("");
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  function reloadAccounts() {
    window.agentdesk.accounts.list().then((accs) => dispatch({ type: "setAccounts", accounts: accs }));
  }

  return (
    <aside className="sidebar">
      <div className="composer">
        <textarea value={task} onChange={(e) => setTask(e.target.value)} placeholder="Giao việc cho agent mới…" rows={3} />
        <div className="row">
          <select value={chosen} onChange={(e) => setAccount(e.target.value)}>
            {accounts.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="model (tuỳ chọn)" />
        </div>
        <select value={mode} onChange={(e) => setMode(e.target.value as PermissionMode)}>
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <select value={role} onChange={(e) => setRole(e.target.value as AgentRole)}>
          {ROLES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        {role !== "solo" && (
          <div className="row">
            <input value={team} onChange={(e) => setTeam(e.target.value)} placeholder="tên nhóm" />
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="tên agent (để đồng đội gọi)" />
          </div>
        )}
        <details className="advanced">
          <summary>Nâng cao</summary>
          <input value={allowStr} onChange={(e) => setAllowStr(e.target.value)} placeholder="luôn cho (Read, Grep…)" />
          <input value={denyStr} onChange={(e) => setDenyStr(e.target.value)} placeholder="luôn cấm (Bash…)" />
          <input value={skillsStr} onChange={(e) => setSkillsStr(e.target.value)} placeholder="skills: all hoặc pdf, docx" />
        </details>
        <button onClick={create}>+ Agent mới</button>
        {err && <div className="err">{err}</div>}
      </div>
      <ul className="roster">
        {state.order.map((id) => {
          const a = state.agents[id];
          return (
            <li key={id} className={id === state.selectedId ? "sel" : ""} onClick={() => dispatch({ type: "select", id })}>
              <div className="task">{a.name ? `${a.name}: ${a.task}` : a.task}</div>
              <div className="meta">
                <span className={"badge " + a.status}>{a.status}</span>
                {a.role && a.role !== "solo" && <span className="rolebadge">{a.role === "lead" ? "trưởng" : "thợ"}{a.team ? `·${a.team}` : ""}</span>}
                <span>{a.account}</span>
                <span>${a.costUsd.toFixed(4)}</span>
                <span>{a.tokens} tok</span>
                {a.parentId && <span>↳</span>}
              </div>
            </li>
          );
        })}
      </ul>
      <Accounts accounts={state.accounts} onChange={reloadAccounts} />
    </aside>
  );
}
