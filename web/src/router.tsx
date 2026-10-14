import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { Layout } from "@/pages/Layout";
import { HomePage } from "@/pages/Home";
import { SignInPage } from "@/pages/SignIn";
import { TableView } from "@/pages/TableView";
import { ImportWizard } from "@/import/ImportWizard";
import { ImportsPage } from "@/history/ImportHistory";
import { TrashPage } from "@/history/TrashPage";

const rootRoute = createRootRoute({ component: () => <Outlet /> });

const signInRoute = createRoute({ getParentRoute: () => rootRoute, path: "/sign-in", component: SignInPage });

const appRoute = createRoute({ getParentRoute: () => rootRoute, id: "app", component: Layout });

const homeRoute = createRoute({ getParentRoute: () => appRoute, path: "/", component: HomePage });

export const importRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/import",
  validateSearch: (search: Record<string, unknown>) => ({
    module: search.module ? Number(search.module) : undefined,
  }),
  component: ImportWizard,
});

export const tableRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/tables/$tableId",
  validateSearch: (search: Record<string, unknown>): { tab?: "fix" | "imports"; source?: number } => ({
    tab: search.tab === "fix" || search.tab === "imports" ? search.tab : undefined,
    source: search.source ? Number(search.source) : undefined,
  }),
  component: TableView,
});

const importsRoute = createRoute({ getParentRoute: () => appRoute, path: "/imports", component: ImportsPage });

const trashRoute = createRoute({ getParentRoute: () => appRoute, path: "/trash", component: TrashPage });

const routeTree = rootRoute.addChildren([
  signInRoute,
  appRoute.addChildren([homeRoute, importRoute, tableRoute, importsRoute, trashRoute]),
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
