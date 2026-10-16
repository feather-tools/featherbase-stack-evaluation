// The typed client: Eden Treaty against the server's own type (no hand-written fetch wrappers).
import { treaty } from '@elysiajs/eden'
import { createAuthClient } from 'better-auth/react'
import type { App } from '../../server/http/app'

export const api = treaty<App>(window.location.origin, {
  // Eden would turn date-looking text ("14/06/2024") into Date objects; values must arrive as stored.
  parseDate: false,
  fetch: { credentials: 'include' },
  // the browser's own settings, used when my profile has none
  headers: () => ({ 'x-time-zone': Intl.DateTimeFormat().resolvedOptions().timeZone }),
}).api

export const authClient = createAuthClient({ baseURL: window.location.origin })

/** Unwrap an Eden reply, throwing the server's message for the UI to show. */
/** An answer that wasn't a success: its sentence, and its status for the pages that act on it. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export async function unwrap<T>(p: Promise<{ data: T | null; error: { status: unknown; value: unknown } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) {
    const v = error.value as { message?: string } | string
    throw new ApiError(typeof v === 'string' ? v : v?.message ?? 'Something went wrong.', Number(error.status))
  }
  return data as T
}
