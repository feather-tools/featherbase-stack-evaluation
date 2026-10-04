import { type ReactNode } from 'react'
import { ListChecks } from 'lucide-react'

/**
 * The frame for the Sign up and Sign in pages: the app name and a centred
 * card.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col items-center bg-muted/40 px-4 py-12">
      <header className="mb-6 flex items-center gap-2 text-lg font-semibold">
        <ListChecks className="size-5" aria-hidden="true" />
        Todos
      </header>
      <main className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-sm">{children}</main>
    </div>
  )
}
