// Where the rows go (Choose where the rows go): which tables I may import into, how they rank
// against a file, and search. Internal to imports/.
import { and, asc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm'
import { distance } from 'fastest-levenshtein'
import { normalise } from '../../shared/normalise'
import type { Actor } from '../access'
import type { Executor } from '../db/client'
import { columns, modules, tableGrants, tables } from '../db/schema'

export type Candidate = { tableId: number; name: string; moduleId: number; moduleName: string; columnNames: string[] }
export type RankedOption = { tableId: number; name: string; moduleId: number; moduleName: string; matches: number; of: number }

/** Live tables I can add records to or edit records in (Who can import). */
export async function importableTables(db: Executor, actor: Actor, filter: { nameContains?: string } = {}): Promise<Candidate[]> {
  const nameFilter = filter.nameContains ? ilike(tables.name, `%${filter.nameContains.replace(/[%_\\]/g, (c) => `\\${c}`)}%`) : undefined
  const granted = db.select({ id: tableGrants.tableId }).from(tableGrants)
    .where(and(eq(tableGrants.userId, actor.id), sql`${tableGrants.rights} && array['add', 'edit']::text[]`))
  const rows = await db.select({ tableId: tables.id, name: tables.name, moduleId: tables.moduleId, moduleName: modules.name })
    .from(tables).innerJoin(modules, eq(modules.id, tables.moduleId))
    .where(and(isNull(tables.trashedAt), nameFilter, actor.isAdmin ? undefined : or(eq(tables.ownerId, actor.id), inArray(tables.id, granted))))
    .orderBy(asc(tables.name))
  if (!rows.length) return []
  const cols = await db.select({ tableId: columns.tableId, name: columns.name }).from(columns)
    .where(inArray(columns.tableId, rows.map((r) => r.tableId)))
  return rows.map((r) => ({ ...r, columnNames: cols.filter((c) => c.tableId === r.tableId).map((c) => c.name) }))
}

/**
 * Tables where at least half of the file's columns match their column names, ranked by how many
 * match, then how close the table's name is to the file's, then the module I started from (Q8).
 */
export function rank(candidates: Candidate[], fileColumns: string[], fileName: string, startedFromModuleId?: number): RankedOption[] {
  const file = new Set(fileColumns.map(normalise))
  const base = normalise(fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/(\s\d+)+$/, ''))
  return candidates
    .map((c) => ({
      option: { tableId: c.tableId, name: c.name, moduleId: c.moduleId, moduleName: c.moduleName, matches: c.columnNames.filter((n) => file.has(normalise(n))).length, of: file.size },
      closeness: distance(base, normalise(c.name)),
    }))
    .filter(({ option }) => option.of > 0 && option.matches * 2 >= option.of)
    .sort((a, b) =>
      b.option.matches - a.option.matches ||
      a.closeness - b.closeness ||
      Number(b.option.moduleId === startedFromModuleId) - Number(a.option.moduleId === startedFromModuleId) ||
      a.option.name.localeCompare(b.option.name))
    .map((x) => x.option)
}
