import { type TuyauError } from '@tuyau/core/client'

type ErrorBody = {
  errors?: { message?: string; field?: string; code?: string }[]
  current?: unknown
}

function bodyOf(error: unknown) {
  return (error as TuyauError)?.response as ErrorBody | undefined
}

export function statusOf(error: unknown) {
  return (error as { status?: number })?.status
}

export function codeOf(error: unknown) {
  return bodyOf(error)?.errors?.[0]?.code
}

/**
 * The todo as it is now, sent with a 409 edit conflict.
 */
export function currentOf<T>(error: unknown) {
  return bodyOf(error)?.current as T | undefined
}

/**
 * Whether trying the same request again may work: the server couldn't be
 * reached, or the database was unavailable (change 04).
 */
export function isRetryable(error: unknown) {
  return (error as TuyauError)?.kind === 'network' || statusOf(error) === 503
}

/**
 * Turns a failed API call into a sentence for the person: the server's
 * message when there is one, otherwise a generic retry hint.
 */
export function describe(error: unknown) {
  if ((error as TuyauError)?.kind === 'network') {
    return "Couldn't reach the server, so this wasn't saved."
  }
  return bodyOf(error)?.errors?.[0]?.message ?? 'Something went wrong. Try again.'
}

/**
 * The first message per field from a validation failure (422), e.g.
 * { email: 'That email is already taken' }. Empty for other failures.
 */
export function fieldErrors(error: unknown): Record<string, string> {
  const result: Record<string, string> = {}
  for (const { field, message } of bodyOf(error)?.errors ?? []) {
    if (field && message && !(field in result)) result[field] = message
  }
  return result
}
