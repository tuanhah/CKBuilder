import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  resolve: {
    alias: {
      "@ticket-codec": path.resolve(__dirname, "../01_molecule_tokens/ts/ticketCodec.ts"),
    },
  },
  server: {
    port: 5175,
    strictPort: false,
    fs: {
      allow: [path.resolve(__dirname, "..")],
    },
  },
  build: {
    outDir: path.resolve(__dirname, "dist"),
    emptyOutDir: true,
  },
});
