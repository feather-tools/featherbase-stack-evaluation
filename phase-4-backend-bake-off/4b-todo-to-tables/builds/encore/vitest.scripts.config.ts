import { defineConfig } from "vitest/config";

// Tests for the operator scripts (migrations). They need a Postgres server
// where DATABASE_URL's user can create databases; each test makes its own
// throwaway `todo_encore_t_*` database and drops it.
export default defineConfig({
  // No CSS here; an inline (empty) PostCSS config stops Vite from picking up
  // a postcss.config.js from a folder above the checkout.
  css: { postcss: {} },
  test: {
    include: ["scripts/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
