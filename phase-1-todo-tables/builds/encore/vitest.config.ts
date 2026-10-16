import path from "node:path";
import { defineConfig } from "vitest/config";

// Server tests, run through `encore test` so Encore provides a test database.
export default defineConfig({
  // No CSS here; an inline (empty) PostCSS config stops Vite from picking up
  // a postcss.config.js from a folder above the checkout.
  css: { postcss: {} },
  resolve: {
    alias: { "~encore": path.resolve(import.meta.dirname, "./encore.gen") },
  },
  test: {
    include: ["todo/**/*.test.ts"],
    fileParallelism: false,
  },
});
