import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Keep runtime deps (the Agent SDK) external so they stay in node_modules
  // instead of being inlined. The SDK resolves its bundled claude binary
  // relative to its own package location, which only works when it lives in
  // node_modules (and electron-builder unpacks the binary out of asar).
  main: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: "src/main/index.ts" } },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: "src/preload/index.ts" } },
  },
  renderer: {
    root: "src/renderer",
    plugins: [react()],
    build: { rollupOptions: { input: "src/renderer/index.html" } },
  },
});
