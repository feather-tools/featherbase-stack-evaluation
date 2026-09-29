import Logo from '~/components/logo'
import { type ReactNode } from 'react'
import ThemeToggle from '~/components/theme_toggle'

/**
 * The frame for the Sign up and Sign in pages.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="header header--bar">
        <div className="header__inner">
          <Logo size={28} />
          <div className="header__right">
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="app-main">
        <div className="auth__form-wrap">{children}</div>
      </main>
    </>
  )
}
