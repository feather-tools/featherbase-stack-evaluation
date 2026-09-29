import { router } from '@inertiajs/react'

/**
 * After any change, reload only what the change can affect (the list, the
 * counts, the projects and the titles to fix) from the server, so the view
 * reflects what was saved.
 */
export function reloadList() {
  return new Promise<void>((resolve) =>
    router.reload({
      only: ['todos', 'counts', 'projects', 'titlesToFix'],
      onFinish: () => resolve(),
    })
  )
}

/**
 * A new idempotency key (a version 4 UUID): one per todo a person means to
 * add, reused when the add is retried. `crypto.randomUUID` exists only on
 * HTTPS and localhost, so plain HTTP builds one from random bytes.
 */
export function newIdempotencyKey() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()

  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
