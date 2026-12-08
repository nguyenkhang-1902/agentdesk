import { useEffect, useReducer } from "react";
import { reduce, initialState } from "./state";
import { Sidebar } from "./Sidebar";
import { Conversation } from "./Conversation";

export function App(): JSX.Element {
  const [state, dispatch] = useReducer(reduce, initialState);

  useEffect(() => {
    window.agentdesk.list().then((agents) => dispatch({ type: "setAgents", agents }));
    window.agentdesk.accounts.list().then((accounts) => dispatch({ type: "setAccounts", accounts }));
    window.agentdesk.onEvent((event) => {
      dispatch({ type: "event", event });
      // Sau mỗi lượt kết thúc, usage/tuần của account vừa đổi → nạp lại panel.
      if (event.type === "result") {
        window.agentdesk.accounts.list().then((accounts) => dispatch({ type: "setAccounts", accounts }));
      }
    });
  }, []);

  return (
    <div className="app">
      <Sidebar state={state} dispatch={dispatch} />
      <Conversation state={state} dispatch={dispatch} />
    </div>
  );
}
