import { useEffect, useState } from 'react'
import { api, type User } from './api'
import { SignIn } from './SignIn'
import { TodoList } from './TodoList'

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
			<main>
				<h1>Todos</h1>
				<div className="error" role="alert">
					<span>{unavailable} Try again shortly.</span>{' '}
					<button type="button" onClick={checkSession}>
						Try again
					</button>
				</div>
			</main>
		)
	}

	if (user === undefined) {
		return (
			<main>
				<p className="empty" role="status">
					Loading…
				</p>
			</main>
		)
	}

	if (user === null) return <SignIn onSignedIn={setUser} />

	return (
		<main>
			<header className="account">
				<span>Signed in as {user.email}</span>
				<button type="button" onClick={signOut}>
					Sign out
				</button>
			</header>
			<TodoList onSignedOut={() => setUser(null)} />
		</main>
	)
}
