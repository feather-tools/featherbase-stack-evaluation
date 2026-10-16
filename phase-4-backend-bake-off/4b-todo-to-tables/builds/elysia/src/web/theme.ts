// Light or dark, remembered on this browser in a cookie. The server reads the
// same cookie to render the page already themed, so there is no flash.
export type Theme = 'light' | 'dark'
export const THEME_COOKIE = 'theme'
const YEAR = 60 * 60 * 24 * 365

export const currentTheme = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')

export const applyTheme = (theme: Theme) => {
	const root = document.documentElement
	root.classList.toggle('dark', theme === 'dark')
	root.style.colorScheme = theme
	document.cookie = `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${YEAR}; SameSite=Lax`
}
