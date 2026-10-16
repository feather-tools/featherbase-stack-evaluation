import { type ReactNode } from 'react'
import { ListChecks } from 'lucide-react'
import { usePage } from '@inertiajs/react'
import { Link } from '@adonisjs/inertia/react'
import { buttonVariants } from '~/components/ui/button'

/**
 * The frame for the error pages: the app name and a way back.
 */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  const { props } = usePage()
  return (
    <div className="min-h-svh bg-muted/40">
      <header className="flex h-14 items-center justify-between border-b bg-background px-4 md:px-8">
        <span className="flex items-center gap-2 font-semibold">
          <ListChecks className="size-5" aria-hidden="true" />
          Todos
        </span>
        {props.user ? (
          <Link route="home" className={buttonVariants({ size: 'sm' })}>
            Your tasks
          </Link>
        ) : (
          <Link route="session.create" className={buttonVariants({ size: 'sm' })}>
            Sign in
          </Link>
        )}
      </header>
      <main className="mx-auto max-w-xl px-4 py-16">{children}</main>
    </div>
  )
}
