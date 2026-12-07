import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Same-origin in development, matching the rewrite used in production.
  server: { port: 5173, strictPort: true, proxy: { "/api": "http://localhost:4000" } },
  preview: { port: 5173, proxy: { "/api": "http://localhost:4000" } },
  build: {
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: "charts", test: /node_modules[\\/](recharts|d3-)/ }] } },
    },
    chunkSizeWarningLimit: 600,
  },
});
