import { defineConfig } from "vitest/config";

// The API (apps/api, `script-runner-api`) listens on 127.0.0.1:8099. In development Vite proxies
// the API paths to it, so the browser talks to one origin and needs no CORS.
// Once built, `script-runner-api` serves dist/ itself at "/".
const API = process.env.SCRIPT_RUNNER_API_URL ?? "http://127.0.0.1:8099";

export default defineConfig({
  server: {
    port: 5180,
    proxy: {
      "/api": API,
      "/health": API,
      "/livez": API,
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      // ui-kit marks its components "use client" for Next.js; it means nothing in this single-page app.
      onwarn(warning, warn) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE") return;
        warn(warning);
      },
    },
  },
  test: {
    environment: "happy-dom",
    include: ["tests/**/*.test.{ts,tsx}"],
    // ui-kit ships per-component CSS that Node can't import: let Vite transform it (ui-kit README).
    server: { deps: { inline: [/@theyockaman\/ui/] } },
  },
});
