import { useEffect, useState } from 'react'
import { api, type User } from './api'
import { SignIn } from './SignIn'
import { Button } from '@/components/ui/button'
import { Workspace } from './Workspace'

// Why we couldn't tell whether this browser is signed in. Only a 401 means
// "signed out"; anything else is shown as it is, never as the sign-in form.
const whyUnknown = (result: { status: number; response?: Response }) =>
	!result.response
		? "Couldn't reach the server."
		: result.status === 503
			? 'The database is unavailable, so the app can’t load your todos right now. Nothing is lost.'
			: 'Something went wrong on the server, so the app can’t load right now.'

export function App() {
	// undefined while we ask the server whether this browser is signed in.
	const [user, setUser] = useState<User | null | undefined>(undefined)
	const [unavailable, setUnavailable] = useState<string | null>(null)

	const checkSession = async () => {
		setUnavailable(null)
		try {
			const result = await api.auth.me.get()
			if (result.data) return setUser(result.data.user)
			if (result.status === 401) return setUser(null)
			setUnavailable(whyUnknown(result))
		} catch {
			setUnavailable("Couldn't reach the server.")
		}
	}

	useEffect(() => {
		checkSession()
	}, [])

	const signOut = async () => {
		await api.auth['sign-out'].post()
		setUser(null)
	}

	if (unavailable) {
		return (
			<main className="mx-auto flex max-w-xl flex-col gap-3 p-6">
				<h1 className="text-xl font-semibold">Todos</h1>
				<div className="text-sm text-destructive" role="alert">
					<span>{unavailable} Try again shortly.</span>{' '}
					<Button type="button" variant="outline" size="sm" onClick={checkSession}>
						Try again
					</Button>
				</div>
			</main>
		)
	}

	if (user === undefined) {
		return (
			<main className="p-6">
				<p className="text-sm text-muted-foreground" role="status">
					Loading…
				</p>
			</main>
		)
	}

	if (user === null) return <SignIn onSignedIn={setUser} />

	return <Workspace user={user} onSignOut={signOut} onSignedOut={() => setUser(null)} />
}
