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
import { AdminImportsPage } from './pages/AdminImports'
import { TrashPage } from './pages/Trash'
import { AssignedToMePage } from './pages/AssignedToMe'

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({ component: Shell })

// Every navigation checks the session, and the wizard navigates on every choice; so the answer is
// cached for a minute, and only a definite "no session" (not an error such as a rate limit) signs out.
const requireSession = async ({ context }: { context: { queryClient: QueryClient } }) => {
  const res = await context.queryClient.ensureQueryData({
    queryKey: ['session'],
    queryFn: async () => {
      const { data, error } = await authClient.getSession()
      if (error) throw new Error(error.message ?? 'Session check failed')
      return data ?? null
    },
    staleTime: 60_000,
  }).catch(() => 'unknown' as const)
  if (res === null) throw redirect({ to: '/sign-in' })
}

const signIn = createRoute({ getParentRoute: () => root, path: '/sign-in', component: SignInPage })
const home = createRoute({ getParentRoute: () => root, path: '/', beforeLoad: requireSession, component: HomePage })
const settings = createRoute({ getParentRoute: () => root, path: '/settings', beforeLoad: requireSession, component: SettingsPage })
const adminImports = createRoute({ getParentRoute: () => root, path: '/imports', beforeLoad: requireSession, component: AdminImportsPage })
const assigned = createRoute({ getParentRoute: () => root, path: '/assigned', beforeLoad: requireSession, component: AssignedToMePage })
const trash = createRoute({ getParentRoute: () => root, path: '/trash', beforeLoad: requireSession, component: TrashPage })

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
export type TableSearch = { tab?: 'fix' | 'imports'; page?: number; importId?: number; problem?: string; status?: 'discarded'; assignee?: string }
const table = createRoute({
  getParentRoute: () => root,
  path: '/tables/$tableId',
  beforeLoad: requireSession,
  validateSearch: (s: Record<string, unknown>): TableSearch => ({
    tab: s.tab === 'fix' || s.tab === 'imports' ? s.tab : undefined,
    page: typeof s.page === 'number' ? s.page : undefined,
    importId: typeof s.importId === 'number' ? s.importId : undefined,
    problem: typeof s.problem === 'string' ? s.problem : undefined,
    status: s.status === 'discarded' ? 'discarded' : undefined,
    assignee: typeof s.assignee === 'string' ? s.assignee : undefined,
  }),
  component: TablePage,
})

const routeTree = root.addChildren([signIn, home, settings, adminImports, trash, assigned, importWizard, importLine, table])
export const router = createRouter({ routeTree, context: { queryClient: undefined! } })
export const routes = { importWizard, importLine, table }

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
