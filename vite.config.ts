import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { watch } from "vite-plugin-watch";

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    watch({
      // Watch the API directory and run the "gen" script when changes are detected
      pattern: "./todo/**/*",
      command: "npm run gen",
    }),
  ],
  // Encore's web service serves the build from inside its own directory.
  build: { outDir: "web/dist", emptyOutDir: true },
  server: { port: 5202, strictPort: true },
});
