module.exports = {
  appId: "com.nk.agentdesk",
  productName: "agentdesk",
  directories: { output: "release" },
  files: ["out/**", "package.json"],
  // The Agent SDK ships the Claude Code binary as a SEPARATE per-platform
  // optional dep (e.g. @anthropic-ai/claude-agent-sdk-win32-x64/claude.exe),
  // not inside the main sdk package. Unpack the whole @anthropic-ai/ tree so
  // the real .exe lives on disk and the spawned subprocess can exec it.
  asarUnpack: ["**/node_modules/@anthropic-ai/**"],
  win: { target: "portable" },
};
