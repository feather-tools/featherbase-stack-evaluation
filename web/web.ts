import { api } from "encore.dev/api";

// Serves the built React app (`npm run build` writes ./dist). The app has a
// single page, so there is no not-found fallback: Encore checks that such a
// file exists before it starts, and ./dist is empty until the first build.
export const assets = api.static({
  expose: true,
  path: "/!path",
  dir: "./dist",
});
