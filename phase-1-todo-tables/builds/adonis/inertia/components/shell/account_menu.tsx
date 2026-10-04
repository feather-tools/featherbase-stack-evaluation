import { useState } from 'react'
import { client } from '~/client'
import { LogOut, Moon, Sun } from 'lucide-react'
import { router, usePage } from '@inertiajs/react'
import { Button } from '~/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'

const COOKIE = 'app_theme'
const ONE_YEAR = 60 * 60 * 24 * 365

/**
 * Initials from an email: the first letters of the first two parts of the
 * name before "@" (split at ".", "_", "-" or "+"), else its first two
 * letters. "sam.jones@example.com" → "SJ", "me@example.com" → "ME".
 */
export function initials(email: string) {
  const name = email.split('@')[0]
  const parts = name.split(/[._+-]+/).filter(Boolean)
  const letters = parts.length >= 2 ? parts[0][0] + parts[1][0] : name.slice(0, 2)
  return letters.toUpperCase()
}

/**
 * The account button (change 06): a round avatar with my initials. Its menu
 * shows my email, the light/dark switch and Sign out.
 *
 * The theme is light unless this browser chose dark. The choice is a cookie
 * the server reads to write `data-theme` on <html>, so a page never loads
 * in the wrong theme first; switching changes the attribute at once.
 */
export function AccountMenu() {
  const { user, preferences } = usePage().props
  const [theme, setTheme] = useState<'light' | 'dark'>(preferences?.theme ?? 'light')
  const [signingOut, setSigningOut] = useState(false)
  if (!user) return null

  const dark = theme === 'dark'

  function switchTheme() {
    const next = dark ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.setAttribute('data-theme', next)
    document.cookie = `${COOKIE}=${next}; path=/; max-age=${ONE_YEAR}; samesite=lax`
  }

  async function signOut() {
    setSigningOut(true)
    try {
      await client.request('session.destroy', {})
    } finally {
      router.visit('/login')
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-9 rounded-full bg-sky-100 text-xs font-semibold text-sky-900 hover:bg-sky-200 dark:bg-sky-900 dark:text-sky-100 dark:hover:bg-sky-800"
          aria-label="Account menu"
        >
          {initials(user.email)}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-xs text-muted-foreground">Signed in as</span>
          <span className="block truncate text-sm text-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={switchTheme}>
          {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          {dark ? 'Switch to light theme' : 'Switch to dark theme'}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={signingOut} onSelect={signOut}>
          <LogOut aria-hidden="true" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
