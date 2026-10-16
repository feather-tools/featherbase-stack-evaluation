import { treaty } from '@elysiajs/eden'
import type { App } from '../../src/server/app'

export const PASSWORD = 'correct horse battery'

let counter = 0
export const uniqueEmail = (name = 'person') => `${name}-${Date.now()}-${counter++}@example.com`

// Signs up through the API and returns a client that sends the new session cookie.
export const signUp = async (app: App, email = uniqueEmail(), password = PASSWORD) => {
	const { status, response } = await treaty(app).api.auth['sign-up'].post({ email, password })
	if (status !== 201) throw new Error(`Sign-up failed with ${status}`)
	const cookie = response.headers.get('set-cookie')!.split(';')[0]
	return { email, cookie, client: treaty(app, { headers: { cookie } }) }
}
