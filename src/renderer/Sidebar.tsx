import { useState } from "react";
import type { Dispatch } from "react";
import type { UiState, Action } from "./state";
import { Accounts } from "./Accounts";

export function Sidebar({ state, dispatch }: { state: UiState; dispatch: Dispatch<Action> }): JSX.Element {
  const [task, setTask] = useState("");
  const [account, setAccount] = useState("default");
  const [model, setModel] = useState("");
  const [err, setErr] = useState("");

  const accounts = state.accounts.length ? state.accounts.map((a) => a.name) : ["default"];

  async function create() {
    if (!task.trim()) return;
    try {
      await window.agentdesk.create(task.trim(), account, model || undefined);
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
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="model (tuỳ chọn)" />
        </div>
        <button onClick={create}>+ Agent mới</button>
        {err && <div className="err">{err}</div>}
      </div>
      <ul className="roster">
        {state.order.map((id) => {
          const a = state.agents[id];
          return (
            <li key={id} className={id === state.selectedId ? "sel" : ""} onClick={() => dispatch({ type: "select", id })}>
              <div className="task">{a.task}</div>
              <div className="meta">
                <span className={"badge " + a.status}>{a.status}</span>
                <span>{a.account}</span>
                <span>${a.costUsd.toFixed(4)}</span>
                <span>{a.tokens} tok</span>
                {a.parentId && <span>fork</span>}
              </div>
            </li>
          );
        })}
      </ul>
      <Accounts accounts={state.accounts} onChange={reloadAccounts} />
    </aside>
  );
}
