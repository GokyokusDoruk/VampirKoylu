import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Geliştirmede API ve WebSocket yerel Worker'a (wrangler dev, :8787) yönlenir.
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    proxy: {
      "/api": "http://localhost:8787",
      "/ws": { target: "ws://localhost:8787", ws: true },
    },
  },
  build: { target: "es2020", assetsInlineLimit: 0 },
});
