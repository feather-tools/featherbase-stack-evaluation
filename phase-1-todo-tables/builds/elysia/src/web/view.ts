import { useEffect, useState } from 'react'

// The views and their addresses (the server answers each with this page).
export type View =
	| { kind: 'all' }
	| { kind: 'mine' }
	| { kind: 'projects' }
	| { kind: 'project'; id: number }
	// Tables (change 07).
	| { kind: 'newTable' }
	| { kind: 'table'; id: number }
	| { kind: 'tableColumns'; id: number }
	| { kind: 'tableImport'; id: number }

export const parseView = (path: string): View => {
	if (path === '/my-tasks') return { kind: 'mine' }
	if (path === '/projects') return { kind: 'projects' }
	if (path === '/tables/new') return { kind: 'newTable' }
	const project = /^\/projects\/(\d+)$/.exec(path)
	if (project) return { kind: 'project', id: Number(project[1]) }
	const table = /^\/tables\/(\d+)(?:\/(columns|import))?$/.exec(path)
	if (table) return { kind: table[2] === 'columns' ? 'tableColumns' : table[2] === 'import' ? 'tableImport' : 'table', id: Number(table[1]) }
	return { kind: 'all' }
}

export const pathOf = (view: View): string => {
	switch (view.kind) {
		case 'mine':
			return '/my-tasks'
		case 'projects':
			return '/projects'
		case 'project':
			return `/projects/${view.id}`
		case 'newTable':
			return '/tables/new'
		case 'table':
			return `/tables/${view.id}`
		case 'tableColumns':
			return `/tables/${view.id}/columns`
		case 'tableImport':
			return `/tables/${view.id}/import`
		default:
			return '/'
	}
}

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
