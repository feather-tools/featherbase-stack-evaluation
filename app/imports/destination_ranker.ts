/**
 * Choose where the rows go: existing tables that match the file, ranked;
 * search; and whether a new table's name is taken. Internal to the importer.
 */
import { distance } from 'fastest-levenshtein'
import DataTable from '#models/data_table'
import DataColumn from '#models/data_column'
import TablePolicy from '#policies/table_policy'
import type { Actor } from '#access/actor'

export type Candidate = {
  id: number
  name: string
  moduleId: number
  moduleName: string
  matches: number
  total: number
}

/** Column names match ignoring letter case and spaces. */
export const columnKey = (name: string) => name.toLowerCase().replace(/\s+/g, '')

/** Tables I can add records to or edit records in: the only possible destinations. */
async function fillableTables(actor: Actor, filter?: (t: DataTable) => boolean) {
  const tables = await DataTable.query().whereNull('deleted_at').preload('module').orderBy('name')
  const policy = actor.bouncer.with(TablePolicy)
  const out: DataTable[] = []
  for (const table of tables) {
    if (filter && !filter(table)) continue
    if ((await policy.allows('addRecords', table)) || (await policy.allows('editRecords', table)))
      out.push(table)
  }
  return out
}

/**
 * Tables where at least half of the file's columns match column names,
 * tables in the module I started from first, then by how many match, then
 * by how close the table's name is to the file's (a fixed edit distance).
 */
export async function rankDestinations(
  actor: Actor,
  fileColumns: string[],
  fileTableName: string,
  startedFrom: number
): Promise<Candidate[]> {
  const wanted = new Set(fileColumns.map(columnKey))
  const tables = await fillableTables(actor)
  if (tables.length === 0 || wanted.size === 0) return []
  const columns = await DataColumn.query().whereIn(
    'table_id',
    tables.map((t) => t.id)
  )
  const target = fileTableName.toLowerCase()
  const ranked = tables
    .map((table) => {
      const names = new Set(
        columns.filter((c) => c.tableId === table.id).map((c) => columnKey(c.name))
      )
      const matches = [...wanted].filter((w) => names.has(w)).length
      return { table, matches, closeness: distance(table.name.toLowerCase(), target) }
    })
    .filter((r) => r.matches >= wanted.size / 2)
    .sort(
      (a, b) =>
        Number(b.table.moduleId === startedFrom) - Number(a.table.moduleId === startedFrom) ||
        b.matches - a.matches ||
        a.closeness - b.closeness ||
        a.table.name.localeCompare(b.table.name)
    )
  return ranked.map((r) => ({
    id: r.table.id,
    name: r.table.name,
    moduleId: r.table.moduleId,
    moduleName: r.table.module.name,
    matches: r.matches,
    total: wanted.size,
  }))
}

/** Every table whose name contains the text, that I can add to or edit, from every module. */
export async function searchTables(actor: Actor, text: string) {
  const needle = text.trim().toLowerCase()
  if (!needle) return []
  const tables = await fillableTables(actor, (t) => t.name.toLowerCase().includes(needle))
  return tables.map((t) => ({
    id: t.id,
    name: t.name,
    moduleId: t.moduleId,
    moduleName: t.module.name,
  }))
}

/** The table that already has this name in the module (ignoring letter case), if any. */
export async function tableNamed(moduleId: number, name: string) {
  return DataTable.query()
    .where('module_id', moduleId)
    .whereNull('deleted_at')
    .whereRaw('lower(name) = lower(?)', [name.trim()])
    .first()
}

export async function canFill(actor: Actor, table: DataTable) {
  const policy = actor.bouncer.with(TablePolicy)
  return (await policy.allows('addRecords', table)) || (await policy.allows('editRecords', table))
}
