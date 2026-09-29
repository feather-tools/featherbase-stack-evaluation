import path from "node:path";
import { defineConfig } from "vitest/config";

// Server tests, run through `encore test` so Encore provides a test database.
export default defineConfig({
  resolve: {
    alias: { "~encore": path.resolve(import.meta.dirname, "./encore.gen") },
  },
  test: {
    include: ["todo/**/*.test.ts"],
    fileParallelism: false,
  },
});
