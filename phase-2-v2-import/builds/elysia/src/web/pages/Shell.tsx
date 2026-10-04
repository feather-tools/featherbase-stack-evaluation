import { useQueryClient } from '@tanstack/react-query'
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router'
import { Feather } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/api'
import { useMe } from '@/lib/queries'

export function Shell() {
  const session = authClient.useSession()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const me = useMe()
  const signOut = async () => {
    await authClient.signOut()
    qc.clear()
    navigate({ to: '/sign-in' })
  }
  return (
    <div className="min-h-screen bg-background">
      {path !== '/sign-in' && (
        <header className="border-b">
          <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
            <Link to="/" className="flex items-center gap-2 font-semibold"><Feather className="size-5" aria-hidden /> Featherbase</Link>
            <nav className="flex items-center gap-1 text-sm">
              <Link to="/" className="rounded-md px-2 py-1 hover:bg-accent [&.active]:font-medium">Home</Link>
              {/* the app's Imports page is offered to admins only */}
              {me.data?.isAdmin && <Link to="/imports" className="rounded-md px-2 py-1 hover:bg-accent [&.active]:font-medium">Imports</Link>}
              <Link to="/assigned" className="rounded-md px-2 py-1 hover:bg-accent [&.active]:font-medium">Assigned to me</Link>
              <Link to="/trash" className="rounded-md px-2 py-1 hover:bg-accent [&.active]:font-medium">Trash</Link>
              <Link to="/settings" className="rounded-md px-2 py-1 hover:bg-accent [&.active]:font-medium">Settings</Link>
            </nav>
            <div className="ml-auto flex items-center gap-3 text-sm">
              {session.data && <span className="text-muted-foreground">{session.data.user.name}</span>}
              {session.data && <Button variant="outline" size="sm" onClick={signOut}>Sign out</Button>}
            </div>
          </div>
        </header>
      )}
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}
