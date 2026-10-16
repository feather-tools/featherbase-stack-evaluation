import { useCallback, useEffect, useState } from "react";

// What the body shows. Views live in the URL's hash, so a reload keeps the
// view and Back works; paths are left to the API (GET /projects is the API).
export type Route =
  | { kind: "mine" }
  | { kind: "all" }
  | { kind: "projects" }
  | { kind: "project"; id: number };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
  if (path === "/all-tasks") return { kind: "all" };
  if (path === "/projects") return { kind: "projects" };
  const m = /^\/projects\/(\d+)$/.exec(path);
  if (m) return { kind: "project", id: Number(m[1]) };
  return { kind: "mine" };
}

export function hrefOf(r: Route): string {
  switch (r.kind) {
    case "mine":
      return "#/my-tasks";
    case "all":
      return "#/all-tasks";
    case "projects":
      return "#/projects";
    case "project":
      return `#/projects/${r.id}`;
  }
}

export const sameRoute = (a: Route, b: Route) => hrefOf(a) === hrefOf(b);

export type Go = (r: Route, options?: { replace?: boolean }) => void;

export function useRoute(): [Route, Go] {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onHash = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // `replace` swaps the current history entry instead of adding one: for
  // redirects (a project that's gone), so Back doesn't land on them again.
  const go = useCallback((r: Route, { replace = false }: { replace?: boolean } = {}) => {
    if (replace) window.history.replaceState(window.history.state, "", hrefOf(r));
    else if (window.location.hash !== hrefOf(r)) window.location.hash = hrefOf(r);
    setRoute(r);
  }, []);
  return [route, go];
}
