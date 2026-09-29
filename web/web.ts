import { api } from "encore.dev/api";

// Serves the built React app (`npm run build` writes ./dist).
export const assets = api.static({
  expose: true,
  path: "/!path",
  dir: "./dist",
  notFound: "./dist/index.html",
});
