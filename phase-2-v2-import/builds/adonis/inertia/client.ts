import { registry } from '@generated/registry'
import { createTuyau } from '@tuyau/core/client'

/**
 * The typed API client. `credentials: 'include'` makes Tuyau send the
 * XSRF-TOKEN cookie as X-XSRF-TOKEN. The timeout is explicit: ky's default
 * (10 s) aborted large requests in an earlier build.
 */
export const client = createTuyau({
  baseUrl: '/',
  registry,
  headers: { Accept: 'application/json' },
  credentials: 'include',
  timeout: 120_000,
})

export const urlFor = client.urlFor
