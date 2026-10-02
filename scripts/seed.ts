// Seed people and modules for trying the app: Siraj (admin), Asha (creates tables in
// Purchasing), Sam (no rights until granted). Idempotent. The password is SEED_PASSWORD
// from .env; if missing, one is generated and appended to .env (gitignored), never printed.
import { appendFileSync } from 'node:fs'
import { and, eq } from 'drizzle-orm'
import { createAuth } from '../src/server/auth/auth'
import { createDb } from '../src/server/db/client'
import { moduleGrants, modules, user } from '../src/server/db/schema'

let password = Bun.env.SEED_PASSWORD
if (!password) {
  password = `fb-${crypto.randomUUID().slice(0, 13)}`
  appendFileSync(new URL('../.env', import.meta.url), `\nSEED_PASSWORD=${password}\n`)
  console.log('Generated SEED_PASSWORD and saved it in .env')
}

const { db, pool } = createDb(Bun.env.DATABASE_URL!)
const auth = createAuth(db, { secret: Bun.env.BETTER_AUTH_SECRET! })

const people = [
  // Siraj has profile settings; Asha and Sam use their browser's
  { name: 'Siraj', email: 'siraj@featherbase.test', role: 'admin', profile: { timeZone: 'Asia/Kolkata', dateOrder: 'day/month', country: 'IN' } },
  { name: 'Asha', email: 'asha@featherbase.test', role: 'user', profile: {} },
  { name: 'Sam', email: 'sam@featherbase.test', role: 'user', profile: {} },
]
const ids: Record<string, string> = {}
for (const p of people) {
  let [u] = await db.select().from(user).where(eq(user.email, p.email))
  if (!u) {
    await auth.api.signUpEmail({ body: { name: p.name, email: p.email, password } })
    ;[u] = await db.select().from(user).where(eq(user.email, p.email))
  }
  await db.update(user).set({ role: p.role, ...p.profile }).where(eq(user.id, u.id))
  ids[p.name] = u.id
}

async function moduleNamed(name: string) {
  const [m] = await db.select().from(modules).where(eq(modules.name, name))
  return m ?? (await db.insert(modules).values({ name }).returning())[0]
}
const purchasing = await moduleNamed('Purchasing')
await moduleNamed('Sales')
const [g] = await db.select().from(moduleGrants).where(and(eq(moduleGrants.moduleId, purchasing.id), eq(moduleGrants.userId, ids.Asha)))
if (!g) await db.insert(moduleGrants).values({ moduleId: purchasing.id, userId: ids.Asha, canCreateTables: true })

console.log(`Seeded: ${people.map((p) => `${p.name} <${p.email}>`).join(', ')}; modules Purchasing, Sales.`)
await pool.end()
