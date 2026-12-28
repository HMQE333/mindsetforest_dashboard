import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

// GROVE_LOCAL=1 builds the board for the local server (same page, its data comes from /api).
export default defineConfig({
  plugins: [react()],
  define: { __GROVE_LOCAL__: JSON.stringify(process.env.GROVE_LOCAL === "1") },
  resolve: { alias: { "@app": path.resolve(import.meta.dirname, "../app/src/lib") } },
  build: { outDir: process.env.GROVE_LOCAL === "1" ? "dist-local/web" : "dist", emptyOutDir: true },
  server: { port: Number(process.env.PORT ?? 5180), allowedHosts: true },
});
