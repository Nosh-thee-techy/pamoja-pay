import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// Same-origin proxy so the session cookie is set on this dev server.
// The API itself stays in backend/. This folder never imports it.
// Mesh's wallet code imports Node's crypto. The polyfill keeps that in the
// lazy wallet chunk so the first screen does not have to load it.
export default defineConfig({
  plugins: [
    react(),
    nodePolyfills({
      include: ["buffer", "crypto", "stream", "events", "util", "process", "string_decoder", "assert"],
      globals: { Buffer: true, global: true, process: true },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
