import { useEffect, useState } from 'react'

// The views and their addresses (the server answers each with this page).
export type View = { kind: 'all' } | { kind: 'mine' } | { kind: 'projects' } | { kind: 'project'; id: number }

export const parseView = (path: string): View => {
	if (path === '/my-tasks') return { kind: 'mine' }
	if (path === '/projects') return { kind: 'projects' }
	const project = /^\/projects\/(\d+)$/.exec(path)
	if (project) return { kind: 'project', id: Number(project[1]) }
	return { kind: 'all' }
}

export const pathOf = (view: View) =>
	view.kind === 'mine' ? '/my-tasks' : view.kind === 'projects' ? '/projects' : view.kind === 'project' ? `/projects/${view.id}` : '/'

export const sameView = (a: View, b: View) => pathOf(a) === pathOf(b)

// The current view, kept in the address bar so reloading and Back work.
export function useView() {
	const [view, setView] = useState<View>(() => parseView(window.location.pathname))
	useEffect(() => {
		const onPop = () => setView(parseView(window.location.pathname))
		window.addEventListener('popstate', onPop)
		return () => window.removeEventListener('popstate', onPop)
	}, [])
	const go = (next: View) => {
		if (pathOf(next) !== window.location.pathname) window.history.pushState(null, '', pathOf(next))
		setView(next)
	}
	return [view, go] as const
}
