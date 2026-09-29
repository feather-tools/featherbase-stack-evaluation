import { treaty } from '@elysiajs/eden'
import type { App } from '../server/app'

export const api = treaty<App>(window.location.origin).api

export type Todo = NonNullable<Awaited<ReturnType<typeof api.todos.get>>['data']>[number]
