const promptEl = document.getElementById("prompt") as HTMLTextAreaElement;
const runEl = document.getElementById("run") as HTMLButtonElement;
const outEl = document.getElementById("out") as HTMLPreElement;
const metaEl = document.getElementById("meta") as HTMLDivElement;

runEl.onclick = async () => {
  runEl.disabled = true;
  outEl.textContent = "";
  metaEl.textContent = "";
  try {
    await window.agentdesk.run(promptEl.value, (e: any) => {
      if (e.type === "text") outEl.textContent += e.text;
      else if (e.type === "result")
        metaEl.textContent = `cost $${e.costUsd} · in ${e.inputTokens} · out ${e.outputTokens}`;
    });
  } catch (err) {
    outEl.textContent += `\n[lỗi] ${String(err)}`;
  } finally {
    runEl.disabled = false;
  }
};
