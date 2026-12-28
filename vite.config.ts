import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const source = resolve(import.meta.dirname, "cast_react/static/src");

export default defineConfig({
  plugins: [react()],
  root: source,
  base: "/static/",
  // Copied as they are, under fixed names: the appearance script and the icon.
  publicDir: resolve(source, "public"),
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
    // Django serves the page, so addresses inside stylesheets (the fonts) must name this server.
    origin: "http://localhost:5173",
    // The page is served by Django (another origin), so the dev server must allow it.
    cors: true,
  },
  resolve: {
    alias: {
      "@": resolve(source, "js/cast_react"),
    },
  },
  experimental: {
    // Fonts are referenced from the stylesheet. Django serves the bundle below
    // STATIC_URL + "cast_react/", so those addresses must be relative to the CSS file.
    renderBuiltUrl(_filename, { hostType }) {
      if (hostType === "css") {
        return { relative: true };
      }
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, "cast_react/static/cast_react"),
    assetsDir: "",
    manifest: "manifest.json",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(source, "js/cast_react/main.ts"),
      },
      output: {
        // The entry must not hold code that islands.tsx imports; main.ts says why.
        manualChunks: (id) => (id.endsWith("/js/cast_react/app.ts") || id.includes("preload-helper") ? "app" : undefined),
      },
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
  },
});
