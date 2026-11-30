import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Dev server on :5173. Every /api request goes to the FastAPI backend (api.bat, :8000),
// so the frontend never needs to know the backend's address.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: {
    rollupOptions: {
      output: {
        // ECharts and its renderer zrender as two long-cached chunks, loaded only with chart
        // pages and each under Vite's 500 kB warning. tslib (shared by both) goes with zrender
        // so the two chunks don't import each other.
        manualChunks: (id) => {
          if (/node_modules[\\/](zrender|tslib)[\\/]/.test(id)) return "zrender";
          if (/node_modules[\\/]echarts[\\/]/.test(id)) return "echarts";
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:8000", changeOrigin: true },
    },
  },
});
