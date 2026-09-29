import { type FormEvent, useRef, useState } from 'react'
import { api, failure, type User } from './api'
import { errorIdFor } from './focus'

type Mode = 'sign-in' | 'sign-up'

export function SignIn({ onSignedIn }: { onSignedIn: (user: User) => void }) {
	const [mode, setMode] = useState<Mode>('sign-in')
	const [email, setEmail] = useState('')
	const [password, setPassword] = useState('')
	const [error, setError] = useState<string | null>(null)
	// One submission at a time, as with Add.
	const submitting = useRef(false)
	const [busy, setBusy] = useState(false)
	const emailField = useRef<HTMLInputElement>(null)

	const submit = async (event: FormEvent) => {
		event.preventDefault()
		if (submitting.current) return
		submitting.current = true
		setBusy(true)
		try {
			const credentials = { email: email.trim(), password }
			const result =
				mode === 'sign-in'
					? await api.auth['sign-in'].post(credentials)
					: await api.auth['sign-up'].post(credentials)
			if (result.data) onSignedIn(result.data.user)
			else setError(failure(result, mode === 'sign-in' ? "Couldn't sign in" : "Couldn't sign up").message)
		} catch {
			setError("Couldn't reach the server")
		} finally {
			submitting.current = false
			setBusy(false)
		}
	}

	// The switch button is replaced by the other one, so focus moves to Email.
	const switchTo = (next: Mode) => {
		setMode(next)
		setError(null)
		emailField.current?.focus()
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
						ref={emailField}
						autoFocus
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? errorIdFor('sign-in') : undefined}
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
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? errorIdFor('sign-in') : undefined}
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
				<p className="error" role="alert" id={errorIdFor('sign-in')}>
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
