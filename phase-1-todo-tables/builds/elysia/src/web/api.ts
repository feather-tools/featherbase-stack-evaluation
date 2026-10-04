import { treaty } from '@elysiajs/eden'
import type { App } from '../server/app'

export const api = treaty<App>(window.location.origin).api

export type Todo = NonNullable<Awaited<ReturnType<typeof api.todos.get>>['data']>[number]
export type Project = NonNullable<Awaited<ReturnType<typeof api.projects.get>>['data']>[number]
export type Priority = Todo['priority']
export const priorities: readonly Priority[] = ['low', 'normal', 'high']
export type User = NonNullable<Awaited<ReturnType<typeof api.auth.me.get>>['data']>['user']

// The server's {error} message, or a fallback when there is none (e.g. no connection).
export const errorMessage = (body: unknown, fallback: string) =>
	typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
		? body.error
		: fallback

export const unreachable = "Couldn't reach the server"

// Why a request failed, and whether sending it again might work. Eden reports
// a connection that failed as status 503 with no response at all.
export const failure = (result: { error: { value: unknown } | null; status: number; response?: Response }, fallback: string) =>
	result.response
		? { message: errorMessage(result.error?.value, fallback), retryable: result.status >= 500 }
		: { message: unreachable, retryable: true }

// A message as a sentence: ends with a full stop unless it already has one.
export const sentence = (message: string) => (/[.!?]$/.test(message) ? message : `${message}.`)

// A request id for an add, kept across retries so the server adds it once.
// crypto.randomUUID needs a secure context; getRandomValues works everywhere.
export const newRequestId = () => {
	const bytes = crypto.getRandomValues(new Uint8Array(16))
	bytes[6] = (bytes[6] & 0x0f) | 0x40
	bytes[8] = (bytes[8] & 0x3f) | 0x80
	const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const priorityLabels: Record<Priority, string> = { low: 'Low', normal: 'Normal', high: 'High' }
// Choosing the badge moves to the next level.
export const nextPriority: Record<Priority, Priority> = { low: 'normal', normal: 'high', high: 'low' }

// Where a todo lives, in words.
export const MY_TASKS = 'My tasks'
