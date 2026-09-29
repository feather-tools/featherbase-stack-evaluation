import { client } from '~/client'
import Logo from '~/components/logo'
import { type ReactNode, useState } from 'react'
import { router, usePage } from '@inertiajs/react'
import ThemeToggle from '~/components/theme_toggle'

/**
 * The frame for the shared list: logo, who is signed in, Sign out and the
 * theme toggle.
 */
export default function SharedListLayout({ children }: { children: ReactNode }) {
  const { user } = usePage().props
  const [signingOut, setSigningOut] = useState(false)

  async function signOut() {
    setSigningOut(true)
    try {
      await client.request('session.destroy', {})
    } finally {
      router.visit('/login')
    }
  }

  return (
    <>
      <header className="header header--bar">
        <div className="header__inner">
          <Logo size={28} />
          <div className="header__right">
            {user && <span className="header__user">{user.email}</span>}
            <ThemeToggle />
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={signingOut}
              onClick={signOut}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="app-main">{children}</main>
    </>
  )
}
