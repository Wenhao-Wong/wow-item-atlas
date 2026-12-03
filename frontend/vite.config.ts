import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import deployment from "./deployment.json";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export default defineConfig({
  root: path.join(root, "frontend"),
  base: process.env.ATLAS_BASE_PATH || deployment.basePath,
  plugins: [react()],
  resolve: { alias: { "@": root } },
  define: {
    __ATLAS_PAGES__: true,
    __ATLAS_BASE_PATH__: JSON.stringify(process.env.ATLAS_BASE_PATH || deployment.basePath),
    __ATLAS_API_BASE__: JSON.stringify(process.env.ATLAS_API_BASE || deployment.apiBase),
  },
  build: { outDir: path.join(root, "dist/pages"), emptyOutDir: true },
  server: { host: "127.0.0.1", port: 5174, watch: { usePolling: true } },
});
