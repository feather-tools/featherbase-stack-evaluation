// One typed view of the environment, validated at boot. Bun loads .env itself.
import { t } from 'elysia'
import { Value } from '@sinclair/typebox/value'

const Env = t.Object({
  DATABASE_URL: t.String({ minLength: 1 }),
  BETTER_AUTH_SECRET: t.String({ minLength: 16 }),
  PORT: t.Numeric({ default: 8104 }),
  WEB_ORIGIN: t.String({ default: 'http://localhost:5204' }),
  FB_FAIL_IMPORT_AFTER_ROW: t.Optional(t.Numeric()),
  FB_FAIL_IMPORT_ONCE_AFTER_ROW: t.Optional(t.Numeric()),
  NODE_ENV: t.String({ default: 'development' }),
})

export type Config = {
  databaseUrl: string
  authSecret: string
  port: number
  webOrigin: string
  failImportAfterRow?: number
  failImportOnceAfterRow?: number
  production: boolean
}

export function loadConfig(env: Record<string, string | undefined> = Bun.env): Config {
  const withDefaults = Value.Default(Env, { ...env })
  const parsed = Value.Convert(Env, withDefaults)
  if (!Value.Check(Env, parsed)) {
    const first = [...Value.Errors(Env, parsed)][0]
    throw new Error(`Configuration: ${first?.path} ${first?.message}`)
  }
  const e = parsed as typeof Env.static
  return {
    databaseUrl: e.DATABASE_URL,
    authSecret: e.BETTER_AUTH_SECRET,
    port: e.PORT,
    webOrigin: e.WEB_ORIGIN,
    failImportAfterRow: e.FB_FAIL_IMPORT_AFTER_ROW,
    failImportOnceAfterRow: e.FB_FAIL_IMPORT_ONCE_AFTER_ROW,
    production: e.NODE_ENV === 'production',
  }
}
