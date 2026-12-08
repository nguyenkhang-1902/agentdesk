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

function PermissionBlock({ b, onDecide }: { b: Extract<Block, { kind: "permission" }>; onDecide: (requestId: string, allow: boolean) => void }): JSX.Element {
  return (
    <div className="perm">
      <div className="permtitle">🔐 {b.title || `Agent muốn dùng: ${b.toolName}`}</div>
      <pre className="toolbody">{JSON.stringify(b.input, null, 2).slice(0, 2000)}</pre>
      {b.decided ? (
        <div className="permdone">{b.decided === "allow" ? "✓ Đã cho phép" : "✗ Đã từ chối"}</div>
      ) : (
        <div className="permactions">
          <button className="allow" onClick={() => onDecide(b.requestId, true)}>Cho phép</button>
          <button className="deny" onClick={() => onDecide(b.requestId, false)}>Từ chối</button>
        </div>
      )}
    </div>
  );
}

function BlockView({ b, onDecide }: { b: Block; onDecide: (requestId: string, allow: boolean) => void }): JSX.Element {
  if (b.kind === "text") return <div className="msg"><Markdown>{b.text}</Markdown></div>;
  if (b.kind === "tool_use") return <Collapsible label={`🔧 ${b.name}`} body={JSON.stringify(b.input, null, 2)} />;
  if (b.kind === "tool_result") return <Collapsible label={b.isError ? "⚠ tool result" : "✓ tool result"} body={b.content} error={b.isError} />;
  if (b.kind === "permission") return <PermissionBlock b={b} onDecide={onDecide} />;
  if (b.kind === "result") return <div className="resultline">✓ {b.subtype} · ${b.costUsd.toFixed(4)} · {b.inputTokens + b.outputTokens} tok</div>;
  return <div className="errline">⚠ {b.message}</div>;
}

export function Conversation({ state, dispatch }: { state: UiState; dispatch: Dispatch<Action> }): JSX.Element {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const id = state.selectedId;
  if (!id) return <main className="main empty">Chọn một agent bên trái, hoặc tạo agent mới.</main>;
  const a = state.agents[id];
  const blocks = state.transcripts[id] ?? [];
  // Backend chỉ nhận send/fork khi agent chờ-nhập hoặc lỗi; đang chạy mà gửi sẽ báo "is working".
  const idle = a.status === "waiting_input" || a.status === "error";

  async function decide(requestId: string, allow: boolean) {
    try {
      await window.agentdesk.decide(id!, requestId, allow);
      dispatch({ type: "decide", agentId: id!, requestId, allow });
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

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
          <BlockView key={i} b={b} onDecide={decide} />
        ))}
      </div>
      <div className="inputbar">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={idle ? "Gửi tiếp…" : "Agent đang chạy — chờ xong lượt rồi gửi"}
          rows={2}
        />
        <button disabled={!idle || !text.trim()} onClick={() => act(() => window.agentdesk.send(id, text), true)}>
          Gửi
        </button>
        <button disabled={!idle || !text.trim()} onClick={() => act(() => window.agentdesk.fork(id, text), true)}>
          Fork
        </button>
      </div>
      {err && <div className="err">{err}</div>}
    </main>
  );
}
