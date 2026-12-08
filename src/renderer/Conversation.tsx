import { useState } from "react";
import type { Dispatch } from "react";
import Markdown from "react-markdown";
import type { UiState, Action, Block } from "./state";

const CLIP = 2000;

function Collapsible({ label, body, error }: { label: string; body: string; error?: boolean }): JSX.Element {
  const [open, setOpen] = useState(false);
  const clipped = !open && body.length > CLIP;
  return (
    <div className={"tool" + (error ? " toolerr" : "")}>
      <button className="toolhead" onClick={() => setOpen(!open)}>
        {open ? "▾" : "▸"} {label}
      </button>
      <pre className="toolbody">
        {open ? body : body.slice(0, CLIP)}
        {clipped ? "…" : ""}
      </pre>
    </div>
  );
}

function BlockView({ b }: { b: Block }): JSX.Element {
  if (b.kind === "text") return <div className="msg"><Markdown>{b.text}</Markdown></div>;
  if (b.kind === "tool_use") return <Collapsible label={`🔧 ${b.name}`} body={JSON.stringify(b.input, null, 2)} />;
  if (b.kind === "tool_result") return <Collapsible label={b.isError ? "⚠ tool result" : "✓ tool result"} body={b.content} error={b.isError} />;
  if (b.kind === "result") return <div className="resultline">✓ {b.subtype} · ${b.costUsd.toFixed(4)} · {b.inputTokens + b.outputTokens} tok</div>;
  return <div className="errline">⚠ {b.message}</div>;
}

export function Conversation({ state }: { state: UiState; dispatch: Dispatch<Action> }): JSX.Element {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const id = state.selectedId;
  if (!id) return <main className="main empty">Chọn một agent bên trái, hoặc tạo agent mới.</main>;
  const a = state.agents[id];
  const blocks = state.transcripts[id] ?? [];

  async function act(fn: () => Promise<unknown>, clear = false) {
    try {
      await fn();
      if (clear) setText("");
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <main className="main">
      <header className="chead">
        <div className="ctitle">{a.task}</div>
        <div className="cmeta">
          <span className={"badge " + a.status}>{a.status}</span>
          <span>{a.account}</span>
          <span>${a.costUsd.toFixed(4)}</span>
          <span>{a.tokens} tok</span>
        </div>
        <div className="cactions">
          {a.status === "ended" ? (
            <>
              <button onClick={() => act(() => window.agentdesk.resume(id))}>Resume</button>
              <button onClick={() => act(() => window.agentdesk.clear(id))}>Xoá</button>
            </>
          ) : (
            <button onClick={() => act(() => window.agentdesk.stop(id))}>Dừng</button>
          )}
        </div>
      </header>
      <div className="transcript">
        {blocks.map((b, i) => (
          <BlockView key={i} b={b} />
        ))}
      </div>
      <div className="inputbar">
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Gửi tiếp…" rows={2} />
        <button disabled={!text.trim()} onClick={() => act(() => window.agentdesk.send(id, text), true)}>
          Gửi
        </button>
        <button disabled={!text.trim()} onClick={() => act(() => window.agentdesk.fork(id, text), true)}>
          Fork
        </button>
      </div>
      {err && <div className="err">{err}</div>}
    </main>
  );
}
