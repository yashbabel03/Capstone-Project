import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  configFile: false,
  root: fileURLToPath(new URL(".", import.meta.url)),
  // This frontend is deployed as its own Vercel project, so its public root is /.
  // VITE_ORG_BASE can still be set when intentionally mounting it under a path.
  base: process.env.VITE_ORG_BASE || "/",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5175,
    strictPort: true,
    allowedHosts: ["127.0.0.1"],
    proxy: { "/api": "http://127.0.0.1:4000" },
  },
});
