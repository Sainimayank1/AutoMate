import { createHash } from "node:crypto";
import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

/**
 * The built app's Content-Security-Policy (audit SEC-11), as a meta tag so every host serves it:
 * Caddy, Pages and `vite preview`, which the browser tests run against. Scripts only from this
 * site (inline ones by hash, WebAssembly for the fuel scan); the API's origin and HTTPS for the
 * rest, since the storage host serving uploads and previews is a deployment setting. Styles allow
 * inline: Radix, Leaflet and the charts set style attributes. Not in `pnpm dev` (Vite's own
 * scripts). frame-ancestors can't be set in a meta tag: X-Frame-Options DENY covers it.
 */
function contentSecurityPolicy(apiBaseUrl: string | undefined): Plugin {
  const api = apiBaseUrl?.startsWith("http") ? ` ${new URL(apiBaseUrl).origin}` : "";
  return {
    name: "automate-csp",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        // Any case, any attributes, and the end-tag forms browsers accept (CodeQL js/bad-tag-filter);
        // an empty body is an external script, which 'self' already allows.
        const inline = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script(?:\s[^>]*)?>/gi)]
          .filter(([, code]) => code)
          .map(([, code]) => ` 'sha256-${createHash("sha256").update(code!).digest("base64")}'`);
        const policy = [
          "default-src 'self'",
          `script-src 'self' 'wasm-unsafe-eval'${inline.join("")}`,
          "style-src 'self' 'unsafe-inline'",
          `img-src 'self' data: blob: https:${api}`,
          "font-src 'self' data:",
          `connect-src 'self' https:${api}`,
          `frame-src 'self' https:${api}`,
          "worker-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "manifest-src 'self'",
        ].join("; ");
        return html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
        );
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  // The build's time, sent with every API request (X-AutoMate-Client): MIN_WEB_CLIENT refuses older.
  define: { __BUILD_ID__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    react(),
    tailwindcss(),
    contentSecurityPolicy(loadEnv(mode, process.cwd(), "VITE_").VITE_API_BASE_URL),
    // src/sw.ts: push always; the app shell too when VITE_OFFLINE is on (docs/architecture/offline.md).
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      injectRegister: false, // lib/offline/app-worker.ts and the push settings register it
      manifest: false, // public/manifest.webmanifest
      injectManifest: {
        // Static files only. The OCR runtime and models stay out: the scan caches them on first use.
        globPatterns:
          loadEnv(mode, process.cwd(), "VITE_").VITE_OFFLINE === "true"
            ? ["**/*.{js,css,html,woff2,svg,png,webmanifest}"]
            : [],
        globIgnores: ["ocr/**"],
      },
      // Serves the worker in `pnpm dev` too (with nothing precached), so push can be tried locally.
      devOptions: { enabled: true, type: "module" },
    }),
  ],
  // The fuel scan's reader (features/fuel/ocr) runs ONNX Runtime in a module worker; pre-bundling
  // breaks the runtime's WebAssembly loading, so it's served as published.
  worker: { format: "es" },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  build: {
    // Budget for the startup chunk: core libs (react-dom, router, query, axios, radix) ≈ 200 kB gzip.
    // Feature-only libraries (charts, PDF, CSV) must be imported from lazy feature routes, not the shell.
    chunkSizeWarningLimit: 700,
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    // e2e/ holds the Playwright browser tests.
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    setupFiles: ["./src/test/setup.ts"],
    // Above the 6 s async wait in setup.ts, so a slow first render can still finish.
    testTimeout: 15_000,
    css: false,
    env: { VITE_API_BASE_URL: "http://localhost:3000/api/v1" },
  },
}));
