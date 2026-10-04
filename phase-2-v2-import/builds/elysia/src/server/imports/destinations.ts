// Where the rows go (Choose where the rows go): which tables I may import into, how they rank
// against a file, and search. Internal to imports/.
import { and, asc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm'
import { distance } from 'fastest-levenshtein'
import { normalise } from '../../shared/normalise'
import { canCreateTablesIn, rightsOn, type Actor, type Rights } from '../access'
import type { Executor } from '../db/client'
import { columns, moduleGrants, modules, tableGrants, tables } from '../db/schema'
import { findLiveTableByName, getDesign, type TableDesign } from '../designs'
import { PlanRefused, type ImportChoices } from './choices'

export type Candidate = { tableId: number; name: string; moduleId: number; moduleName: string; columnNames: string[] }
type Modules = { id: number; name: string }[]
export type Destination =
  | { kind: 'new'; moduleId: number; moduleName: string; name: string; problem?: string; offer?: { tableId: number; label: string }; options: RankedOption[]; modules: Modules }
  | { kind: 'existing'; tableId: number; tableName: string; moduleId: number; moduleName: string; problem?: string; options: RankedOption[]; modules: Modules; design: TableDesign; rights: Rights }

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

/** The table the rows go into: the one asked for, the best match, or a new table where I may create one. */
export async function chooseDestination(db: Executor, choices: ImportChoices, actor: Actor, fileName: string, columnNames: string[]): Promise<Destination> {
  const mods = await creatableModules(db, actor)
  const options = rank(await importableTables(db, actor), columnNames, fileName, choices.startedFromModuleId)
  const wanted = choices.destination
  const existingId = wanted?.kind === 'existing' ? wanted.tableId : wanted ? undefined : options[0]?.tableId
  if (existingId !== undefined) {
    const allowed = (await importableTables(db, actor)).find((t) => t.tableId === existingId)
    if (!allowed) throw new PlanRefused("You can't import into this table.")
    const design = await getDesign(db, existingId)
    const rights = await rightsOn(db, actor, design.id)
    return { kind: 'existing', tableId: design.id, tableName: design.name, moduleId: allowed.moduleId, moduleName: allowed.moduleName, options, modules: mods, design, rights }
  }
  const asked = wanted?.kind === 'new' ? wanted : undefined
  // a new table only where I can create tables (Who can import)
  if (asked?.moduleId !== undefined && !mods.some((m) => m.id === asked.moduleId)) {
    const [m] = await db.select({ name: modules.name }).from(modules).where(eq(modules.id, asked.moduleId))
    throw new PlanRefused(m ? `You can't create tables in ${m.name}.` : 'Not found.')
  }
  const moduleId = asked?.moduleId ?? choices.startedFromModuleId
  const mod = mods.find((m) => m.id === moduleId) ?? mods[0]
  if (!mod) throw new PlanRefused("You can't create tables in any module, and no table you can import into matches this file.")
  const name = (asked?.name ?? tableNameFromFile(fileName)).trim()
  if (!name) return { kind: 'new', moduleId: mod.id, moduleName: mod.name, name, options, modules: mods, problem: 'Give the table a name.' }
  const taken = await findLiveTableByName(db, mod.id, name)
  const offer = taken && (await importableTables(db, actor)).some((t) => t.tableId === taken.id) ? { tableId: taken.id, label: `Import into ${taken.name}` } : undefined
  return {
    kind: 'new', moduleId: mod.id, moduleName: mod.name, name, options, modules: mods,
    ...(taken ? { problem: `${mod.name} already has a table called ${taken.name}.` } : {}),
    ...(offer ? { offer } : {}),
  }
}

/** "suppliers-2026.xlsx" -> "Suppliers": no extension, dashes and underscores as spaces, trailing years and numbers dropped. */
export function tableNameFromFile(fileName: string): string {
  let s = fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  while (/\s\d+$/.test(s)) s = s.replace(/\s\d+$/, '')
  s = s.trim() || 'Imported'
  return s[0].toUpperCase() + s.slice(1)
}

async function creatableModules(db: Executor, actor: Actor) {
  if (actor.isAdmin) return db.select({ id: modules.id, name: modules.name }).from(modules).orderBy(asc(modules.name))
  const grants = await db.select({ moduleId: moduleGrants.moduleId }).from(moduleGrants)
    .where(eq(moduleGrants.userId, actor.id))
  const ids = grants.map((g) => g.moduleId)
  if (!ids.length) return []
  const all = await db.select({ id: modules.id, name: modules.name }).from(modules).where(inArray(modules.id, ids)).orderBy(asc(modules.name))
  const allowed = await Promise.all(all.map((m) => canCreateTablesIn(db, actor, m.id)))
  return all.filter((_, i) => allowed[i])
}
