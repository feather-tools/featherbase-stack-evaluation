import Logo from '~/components/logo'
import { type ReactNode } from 'react'
import ThemeToggle from '~/components/theme_toggle'

/**
 * The frame for the shared list: logo and theme toggle only. The kit's app
 * and marketing layouts link to sign-in routes, which stay unregistered
 * until change 02 (Users).
 */
export default function SharedListLayout({ children }: { children: ReactNode }) {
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

      <main className="app-main">{children}</main>
    </>
  )
}
