import { Menu } from 'lucide-react'
import { router } from '@inertiajs/react'
import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '~/components/ui/button'
import { FeedbackProvider } from '~/lib/feedback'
import { AccountMenu } from '~/components/shell/account_menu'
import { SidebarContent } from '~/components/shell/sidebar'
import { StarredTabs } from '~/components/shell/starred_tabs'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '~/components/ui/sheet'

/**
 * The app's shell (change 06), kept mounted while moving between views:
 *
 * - a full-height sidebar on the left (the app name at its top);
 * - to its right, a top bar over the body only, holding the account button;
 * - the body: my starred projects as tabs, then the page (its title and
 *   filters, the add box and the list).
 *
 * Below 768 px the sidebar folds into "Open menu", which opens it as a
 * sheet; choosing a view closes it.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => router.on('navigate', () => setMenuOpen(false)), [])

  return (
    <FeedbackProvider>
      <div className="flex min-h-svh">
        <aside className="sticky top-0 hidden h-svh w-64 shrink-0 border-r border-sidebar-border bg-sidebar md:block">
          <SidebarContent />
        </aside>

        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="w-72 bg-sidebar p-0">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <SheetDescription className="sr-only">
              My tasks, All tasks and your projects
            </SheetDescription>
            <SidebarContent />
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 md:px-8">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Open menu"
              onClick={() => setMenuOpen(true)}
            >
              <Menu aria-hidden="true" />
            </Button>
            <div className="ml-auto">
              <AccountMenu />
            </div>
          </header>
          <main className="flex-1 px-4 py-5 md:px-8">
            <StarredTabs />
            {children}
          </main>
        </div>
      </div>
    </FeedbackProvider>
  )
}
