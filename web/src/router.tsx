import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { Layout } from "@/pages/Layout";
import { HomePage } from "@/pages/Home";
import { SignInPage } from "@/pages/SignIn";
import { ImportWizard } from "@/import/ImportWizard";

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

const routeTree = rootRoute.addChildren([signInRoute, appRoute.addChildren([homeRoute, importRoute])]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
