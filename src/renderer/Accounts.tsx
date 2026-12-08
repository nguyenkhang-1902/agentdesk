import { useState } from "react";
import type { AccountView } from "../core/events";

async function copyCmd(what: string, cmd: string, setMsg: (s: string) => void) {
  try {
    await navigator.clipboard.writeText(cmd);
    setMsg(`${what}: đã copy lệnh — dán vào PowerShell.`);
  } catch {
    setMsg(`${what}: ${cmd}`);
  }
}

export function Accounts({ accounts, onChange }: { accounts: AccountView[]; onChange: () => void }): JSX.Element {
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");

  async function add() {
    if (!name.trim()) return;
    await window.agentdesk.accounts.create(name.trim());
    setName("");
    onChange();
  }
  async function del(n: string) {
    await window.agentdesk.accounts.delete(n);
    onChange();
  }
  async function login(n: string) {
    copyCmd("login", await window.agentdesk.accounts.loginHint(n), setMsg);
  }
  async function usage(n: string) {
    copyCmd("/usage", await window.agentdesk.accounts.usageHint(n), setMsg);
  }

  return (
    <details className="accounts">
      <summary>Accounts</summary>
      <div className="addacc">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="account mới" />
        <button onClick={add}>Thêm</button>
      </div>
      <ul>
        {accounts.map((a) => (
          <li key={a.name}>
            <span className="an">{a.name}</span>
            <span className="at">{a.tier ?? "—"}</span>
            <span>{a.loggedIn ? "đã login" : "chưa login"}</span>
            <span>{a.weeklyTokens} tok/tuần</span>
            <button onClick={() => login(a.name)}>Lệnh login</button>
            <button onClick={() => usage(a.name)}>/usage</button>
            <button onClick={() => del(a.name)}>Xoá</button>
          </li>
        ))}
      </ul>
      {msg && <div className="accmsg">{msg}</div>}
    </details>
  );
}
