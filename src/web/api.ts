import { treaty } from '@elysiajs/eden'
import type { App } from '../server/app'

export const api = treaty<App>(window.location.origin).api

export type Todo = NonNullable<Awaited<ReturnType<typeof api.todos.get>>['data']>[number]
export type Priority = Todo['priority']
export const priorities: readonly Priority[] = ['low', 'normal', 'high']
export type User = NonNullable<Awaited<ReturnType<typeof api.auth.me.get>>['data']>['user']

// The server's {error} message, or a fallback when there is none (e.g. no connection).
export const errorMessage = (body: unknown, fallback: string) =>
	typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
		? body.error
		: fallback
