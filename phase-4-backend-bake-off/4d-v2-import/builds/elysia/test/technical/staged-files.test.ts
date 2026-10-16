// Technical check, no scenario: staged uploads that never became an import are removed after 24 hours
// (design.md §8); kept originals and recent uploads stay.
import { describe, expect, test } from 'bun:test'
import { eq, sql } from 'drizzle-orm'
import { storedFiles } from '../../src/server/db/schema'
import { deleteStaleUploads } from '../../src/server/imports/files'
import { harness, person, uploadFile } from '../harness'
import { xlsx } from '../files'

describe('[technical] Staged uploads', () => {
  test('an upload left for over 24 hours is removed; a kept original or a recent upload stays', async () => {
    const siraj = await person('Siraj')
    const { db } = await harness()
    const bytes = xlsx([['A', 'B'], [1, 2]])
    const [old, kept, recent] = [await uploadFile(siraj, 'old.xlsx', bytes), await uploadFile(siraj, 'kept.xlsx', bytes), await uploadFile(siraj, 'recent.xlsx', bytes)]
    await db.update(storedFiles).set({ uploadedAt: sql`now() - interval '25 hours'` }).where(sql`${storedFiles.id} in (${old}, ${kept})`)
    await db.update(storedFiles).set({ kept: true }).where(eq(storedFiles.id, kept))
    await deleteStaleUploads(db)
    const left = (await db.select({ id: storedFiles.id }).from(storedFiles).where(sql`${storedFiles.id} in (${old}, ${kept}, ${recent})`)).map((r) => r.id)
    expect(left.sort()).toEqual([kept, recent].sort())
  })
})
