import { defineConfig } from "vite";
import path from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { watch } from "vite-plugin-watch";

// Ports come from the environment: WEB_PORT for this dev server, API_PORT for
// the `encore run` it talks to (see README, "Ports").
const webPort = Number(process.env.WEB_PORT ?? 5202);
const apiPort = Number(process.env.API_PORT ?? 8102);

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    tailwindcss(),
    // In dev, regenerate the typed client when an endpoint changes. Builds run
    // `npm run gen` first instead.
    command === "serve" &&
      watch({
        pattern: "./todo/**/*",
        command: "npm run gen",
      }),
  ],
  // Tailwind runs as a Vite plugin; an inline (empty) PostCSS config stops
  // Vite from picking up a postcss.config.js from a folder above the checkout.
  css: { postcss: {} },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  // Only the dev server uses this; the built UI calls its own origin.
  define: {
    "import.meta.env.VITE_API_URL": JSON.stringify(`http://localhost:${apiPort}`),
  },
  // Encore's web service serves the build from inside its own directory.
  build: { outDir: "web/dist", emptyOutDir: true },
  server: { port: webPort, strictPort: true },
}));
