// Technical check, no scenario: "ignoring letter case and spaces" must mean the same thing
// in TypeScript (in-memory maps) and in SQL (unique indexes, = ANY lookups). design.md §9.
import { expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { normalise } from '../src/shared/normalise'
import { harness } from './harness'

const INPUTS = [
  'Supplier Name', ' supplier  name ', 'SUPPLIER\tNAME', 'P-101', 'p 101', 'P101', 'Ä Ö Ü', 'İSTANBUL',
  'a\u00a0b', 'x\u2009y', 'line\nbreak', 'cr\r\nlf', '', '   ', 'ß', 'ÉCOLE', 'ﬁle', '\ufeffbom', '00042', '₹1,234.50',
]

test('[technical] TS and SQL normalisation agree', async () => {
  const { db } = await harness()
  const res = await db.execute<{ i: number; n: string }>(
    sql`select i::int, fb_norm(v) as n from unnest(${sql.param(INPUTS)}::text[]) with ordinality as x(v, i)`,
  )
  const fromSql = res.rows.sort((a, b) => a.i - b.i).map((r) => r.n)
  expect(fromSql).toEqual(INPUTS.map(normalise))
})
