import { useEffect, useState } from 'react'
import { api, type User } from './api'
import { SignIn } from './SignIn'
import { TodoList } from './TodoList'

export function App() {
	// undefined while we ask the server whether this browser is signed in.
	const [user, setUser] = useState<User | null | undefined>(undefined)

	useEffect(() => {
		api.auth.me
			.get()
			.then(({ data }) => setUser(data?.user ?? null))
			.catch(() => setUser(null))
	}, [])

	const signOut = async () => {
		await api.auth['sign-out'].post()
		setUser(null)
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
