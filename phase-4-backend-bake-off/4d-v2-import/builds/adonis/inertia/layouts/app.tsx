import { type ReactNode } from 'react'
import { LogOut } from 'lucide-react'
import { usePage } from '@inertiajs/react'
import { Form, Link } from '@adonisjs/inertia/react'
import FlashToasts from '~/components/flash_toasts'
import ThemeToggle from '~/components/theme_toggle'
import { Button } from '~/components/ui/button'
import { TooltipProvider } from '~/components/ui/tooltip'

export default function AppLayout({ children }: { children: ReactNode }) {
  const { props } = usePage()
  const user = props.user as { fullName: string | null; email: string } | undefined
  const isAdmin = Boolean((props as any).me?.isAdmin)
  return (
    <TooltipProvider>
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
          <Link route="home" className="font-semibold tracking-tight">
            Featherbase
          </Link>
          <div className="flex items-center gap-2">
            {user && (
              <Button asChild variant="ghost" size="sm">
                <Link route="trash">Trash</Link>
              </Button>
            )}
            {isAdmin && (
              <Button asChild variant="ghost" size="sm">
                <Link route="imports.index">Imports</Link>
              </Button>
            )}
            {user && (
              <span className="text-sm text-muted-foreground">{user.fullName ?? user.email}</span>
            )}
            <ThemeToggle />
            <Form route="session.destroy">
              <Button type="submit" variant="outline" size="sm">
                <LogOut /> Log out
              </Button>
            </Form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      <FlashToasts />
    </TooltipProvider>
  )
}
