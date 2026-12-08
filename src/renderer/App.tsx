import { useEffect, useReducer } from "react";
import { reduce, initialState } from "./state";
import { Sidebar } from "./Sidebar";
import { Conversation } from "./Conversation";

export function App(): JSX.Element {
  const [state, dispatch] = useReducer(reduce, initialState);

  useEffect(() => {
    window.agentdesk.list().then((agents) => dispatch({ type: "setAgents", agents }));
    window.agentdesk.accounts.list().then((accounts) => dispatch({ type: "setAccounts", accounts }));
    // Usage/tuần của account được reducer cộng từ event result (khớp backend),
    // nên KHÔNG đọc lại .credentials.json của mọi account mỗi lượt (M3 đã bỏ).
    window.agentdesk.onEvent((event) => dispatch({ type: "event", event }));
  }, []);

  return (
    <div className="app">
      <Sidebar state={state} dispatch={dispatch} />
      <Conversation state={state} dispatch={dispatch} />
    </div>
  );
}
