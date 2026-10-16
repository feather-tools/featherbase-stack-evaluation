import { and, eq, gt } from 'drizzle-orm'
import { type Cookie, Elysia, t } from 'elysia'
import { contract, User } from './contract'
import type { Db } from './db'
import { sessions, users } from './schema'

const SESSION_DAYS = 30

// The browser keeps a random token; the database keeps only its hash.
const sessionCookie = t.Cookie({ session: t.Optional(t.String()) })
const newToken = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
const hashToken = (token: string) => new Bun.CryptoHasher('sha256').update(token).digest('hex')

const credentials = t.Object({
	email: t.String({ format: 'email', error: 'Enter a valid email address' }),
	password: t.String({ minLength: 8, maxLength: 1000, error: 'Password must be 8 to 1000 characters' })
})

const publicUser = { id: users.id, email: users.email }

// Verified against when the email is unknown, so both failures take as long.
let unknownUserHash: Promise<string> | undefined
const fixedHash = () => (unknownUserHash ??= Bun.password.hash('no account has this password'))

export const signInFirst = { error: 'Sign in first' } as const

const userFor = async (db: Db, token: string | undefined) => {
	if (!token) return null
	const [user] = await db
		.select(publicUser)
		.from(sessions)
		.innerJoin(users, eq(sessions.userId, users.id))
		.where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
	return user ?? null
}

// `auth: true` on a route: 401 without a live session, otherwise `user` is the signed-in user.
// It also documents the route as needing the session cookie.
export const authGuard = (db: Db) =>
	new Elysia().use(contract).macro({
		auth: {
			cookie: sessionCookie,
			detail: { security: [{ session: [] }] },
			async resolve({ cookie: { session }, status }) {
				// The macro's cookie schema checks the value but doesn't narrow its type here.
				const user = await userFor(db, typeof session.value === 'string' ? session.value : undefined)
				if (!user) return status(401, signInFirst)
				return { user }
			}
		}
	})

export const authRoutes = (db: Db) => {
	const startSession = async (cookie: Cookie<string | undefined>, userId: number) => {
		const token = newToken()
		const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)
		await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt })
		cookie.set({ value: token, httpOnly: true, sameSite: 'lax', path: '/', expires: expiresAt })
	}

	return (
		new Elysia()
			.use(authGuard(db))
			.post(
				'/auth/sign-up',
				async ({ body, cookie: { session }, status }) => {
					const passwordHash = await Bun.password.hash(body.password)
					const [user] = await db
						.insert(users)
						.values({ email: body.email.toLowerCase(), passwordHash })
						.onConflictDoNothing({ target: users.email })
						.returning(publicUser)
					if (!user) return status(409, { error: 'That email is already taken' })
					await startSession(session, user.id)
					return status(201, { user })
				},
				{
					// JSON only, as the contract says; Elysia would otherwise accept forms too.
					parse: 'json',
					body: credentials,
					cookie: sessionCookie,
					response: { 201: t.Object({ user: User }), 400: 'Error', 409: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
					detail: { summary: 'Create an account and sign in', tags: ['Accounts'] }
				}
			)
			.post(
				'/auth/sign-in',
				async ({ body, cookie: { session }, status }) => {
					const [found] = await db
						.select({ ...publicUser, passwordHash: users.passwordHash })
						.from(users)
						.where(eq(users.email, body.email.toLowerCase()))
					const matches = await Bun.password.verify(body.password, found?.passwordHash ?? (await fixedHash()))
					if (!found || !matches) return status(401, { error: 'Email or password is wrong' })
					await startSession(session, found.id)
					return { user: { id: found.id, email: found.email } }
				},
				{
					// JSON only, as the contract says; Elysia would otherwise accept forms too.
					parse: 'json',
					body: credentials,
					cookie: sessionCookie,
					response: { 200: t.Object({ user: User }), 400: 'Error', 401: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
					detail: {
						summary: 'Sign in',
						description: 'Sets the `session` cookie; send it with every other request.',
						tags: ['Accounts']
					}
				}
			)
			.post(
				'/auth/sign-out',
				async ({ cookie: { session }, status }) => {
					if (session.value) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(session.value)))
					session.remove()
					return status(204, undefined)
				},
				{
					cookie: sessionCookie,
					response: { 204: t.Void(), 500: 'Error', 503: 'Error' },
					detail: { summary: 'Sign out', description: 'Ends the session and clears the cookie.', tags: ['Accounts'] }
				}
			)
			.get('/auth/me', ({ user }) => ({ user }), {
				auth: true,
				response: { 200: t.Object({ user: User }), 401: 'Error', 500: 'Error', 503: 'Error' },
				detail: { summary: 'The signed-in account', tags: ['Accounts'] }
			})
	)
}
