import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL! },
  // Runtime tables t_<id> belong to designs/, never to migrations (design.md §9).
  tablesFilter: ['!t_*'],
  schemaFilter: ['public'],
})
