// Better Auth: email and password sign-in, sessions, the app admin role (admin plugin),
// and the profile settings the import reads (time zone, date order, country).
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { admin } from 'better-auth/plugins'
import type { Db } from '../db/client'
import * as schema from '../db/schema'

/** Set by our own auth routes from the socket address (http/app.ts), overwriting any client value. */
export const CLIENT_IP_HEADER = 'x-featherbase-client-ip'

export function createAuth(db: Db, opts: { secret: string; baseURL?: string; trustedOrigins?: string[] }) {
  return betterAuth({
    secret: opts.secret,
    baseURL: opts.baseURL ?? 'http://localhost',
    trustedOrigins: opts.trustedOrigins,
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    emailAndPassword: { enabled: true, autoSignIn: true },
    user: {
      additionalFields: {
        timeZone: { type: 'string', required: false, input: true },
        dateOrder: { type: 'string', required: false, input: true }, // day/month | month/day
        country: { type: 'string', required: false, input: true }, // ISO 3166 alpha-2
      },
    },
    plugins: [admin()],
    advanced: { ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] } },
  })
}

export type Auth = ReturnType<typeof createAuth>
