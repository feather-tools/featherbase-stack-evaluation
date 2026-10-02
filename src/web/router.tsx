// Code-based TanStack Router routes. Search params are typed: the wizard keeps its choices
// in the URL, so Back, Forward and refresh keep them (design.md §11).
import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, createRoute, createRouter, redirect } from '@tanstack/react-router'
import type { ImportChoices } from '../server/imports'
import { authClient } from './lib/api'
import { Shell } from './pages/Shell'
import { HomePage } from './pages/Home'
import { SignInPage } from './pages/SignIn'
import { ImportPage } from './pages/import/ImportPage'
import { ImportLinePage } from './pages/import/ImportLinePage'
import { TablePage } from './pages/Table'
import { SettingsPage } from './pages/Settings'

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({ component: Shell })

const requireSession = async () => {
  const { data } = await authClient.getSession()
  if (!data) throw redirect({ to: '/sign-in' })
}

const signIn = createRoute({ getParentRoute: () => root, path: '/sign-in', component: SignInPage })
const home = createRoute({ getParentRoute: () => root, path: '/', beforeLoad: requireSession, component: HomePage })
const settings = createRoute({ getParentRoute: () => root, path: '/settings', beforeLoad: requireSession, component: SettingsPage })

export type WizardSearch = { step?: string; choices?: ImportChoices }
const importWizard = createRoute({
  getParentRoute: () => root,
  path: '/modules/$moduleId/import',
  beforeLoad: requireSession,
  validateSearch: (s: Record<string, unknown>): WizardSearch => ({
    step: typeof s.step === 'string' ? s.step : undefined,
    choices: s.choices && typeof s.choices === 'object' ? (s.choices as ImportChoices) : undefined,
  }),
  component: ImportPage,
})
const importLine = createRoute({ getParentRoute: () => root, path: '/imports/$importId', beforeLoad: requireSession, component: ImportLinePage })
export type TableSearch = { tab?: 'fix'; page?: number; importId?: number; problem?: string; status?: 'discarded' }
const table = createRoute({
  getParentRoute: () => root,
  path: '/tables/$tableId',
  beforeLoad: requireSession,
  validateSearch: (s: Record<string, unknown>): TableSearch => ({
    tab: s.tab === 'fix' ? 'fix' : undefined,
    page: typeof s.page === 'number' ? s.page : undefined,
    importId: typeof s.importId === 'number' ? s.importId : undefined,
    problem: typeof s.problem === 'string' ? s.problem : undefined,
    status: s.status === 'discarded' ? 'discarded' : undefined,
  }),
  component: TablePage,
})

const routeTree = root.addChildren([signIn, home, settings, importWizard, importLine, table])
export const router = createRouter({ routeTree, context: { queryClient: undefined! } })
export const routes = { importWizard, importLine, table }

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
