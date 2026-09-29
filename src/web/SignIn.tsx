import { type FormEvent, useRef, useState } from 'react'
import { api, errorMessage, type User } from './api'

type Mode = 'sign-in' | 'sign-up'

export function SignIn({ onSignedIn }: { onSignedIn: (user: User) => void }) {
	const [mode, setMode] = useState<Mode>('sign-in')
	const [email, setEmail] = useState('')
	const [password, setPassword] = useState('')
	const [error, setError] = useState<string | null>(null)
	// One submission at a time, as with Add.
	const submitting = useRef(false)
	const [busy, setBusy] = useState(false)

	const submit = async (event: FormEvent) => {
		event.preventDefault()
		if (submitting.current) return
		submitting.current = true
		setBusy(true)
		try {
			const credentials = { email: email.trim(), password }
			const { data, error } =
				mode === 'sign-in'
					? await api.auth['sign-in'].post(credentials)
					: await api.auth['sign-up'].post(credentials)
			if (data) onSignedIn(data.user)
			else setError(errorMessage(error?.value, mode === 'sign-in' ? "Couldn't sign in" : "Couldn't sign up"))
		} catch {
			setError("Couldn't reach the server")
		} finally {
			submitting.current = false
			setBusy(false)
		}
	}

	const switchTo = (next: Mode) => {
		setMode(next)
		setError(null)
	}

	const action = mode === 'sign-in' ? 'Sign in' : 'Sign up'

	return (
		<main>
			<h1>{mode === 'sign-in' ? 'Sign in' : 'Create an account'}</h1>
			<form className="sign-in" onSubmit={submit}>
				<label>
					Email
					<input
						type="email"
						autoComplete="email"
						required
						value={email}
						onChange={(event) => {
							setEmail(event.target.value)
							setError(null)
						}}
					/>
				</label>
				<label>
					Password
					<input
						type="password"
						autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
						required
						value={password}
						onChange={(event) => {
							setPassword(event.target.value)
							setError(null)
						}}
					/>
				</label>
				<button type="submit" disabled={busy}>
					{action}
				</button>
			</form>
			{error && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
			<p>
				{mode === 'sign-in' ? (
					<button type="button" className="link" onClick={() => switchTo('sign-up')}>
						Create an account
					</button>
				) : (
					<button type="button" className="link" onClick={() => switchTo('sign-in')}>
						I already have an account
					</button>
				)}
			</p>
		</main>
	)
}
