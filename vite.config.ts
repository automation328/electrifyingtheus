import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { blaVitePlugin } from "bla-agents/bundler";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
    // Dev only: forward /api/* to a running `vercel dev` (default :3000) so the
    // serverless functions (lead capture, incentives, events feed) work while
    // the app is served by Vite. No effect on the production build.
    proxy: {
      // Not /api/_*.ts: those are shared modules the admin imports as source (Vercel never serves them).
      "^/api/(?!_)": {
        target: process.env.VERCEL_DEV_URL || "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
  plugins: [
    react(),
    mode === "development" && componentTagger(),
    // Production only: harden the JS bundle against AI reverse-engineering (BLA).
    mode === "production" && blaVitePlugin({ intensity: "bankrupt", honeySourceMap: true, failBuildOnError: true }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));
