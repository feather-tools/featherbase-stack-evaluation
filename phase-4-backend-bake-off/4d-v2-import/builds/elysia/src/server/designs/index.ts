// Modules, tables and columns, and the runtime tables t_<id> behind them (design.md §2.3, §9).
// The only module that writes DDL. Names people see live only in metadata.
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import {
  bigint, boolean, date, integer, numeric, pgTable, text, timestamp, type PgColumnBuilderBase,
} from 'drizzle-orm/pg-core'
import { normalise } from '../../shared/normalise'
import type { ColumnSettings, ColumnType } from '../../shared/types'
import type { Executor, Tx } from '../db/client'
import { columns, tables } from '../db/schema'

export type ColumnDesign = {
  id: number
  name: string
  position: number
  type: ColumnType
  required: boolean
  unique: boolean
  settings: ColumnSettings
  /** the column's default value, used by "Fill all with the default" */
  defaultValue: unknown
}

export type TableDesign = {
  id: number
  moduleId: number
  name: string
  keyColumnId: number | null
  displayColumnId: number | null
  designVersion: number
  ownerId: string
  trashedAt: Date | null
  columns: ColumnDesign[]
}

export type ColumnSpec = {
  name: string
  type: ColumnType
  required?: boolean
  unique?: boolean
  key?: boolean
  settings?: ColumnSettings
}

/** displayColumn: the index in columns that records show as; absent or -1, the default (Q30) */
export type NewTableSpec = { moduleId: number; name: string; columns: ColumnSpec[]; displayColumn?: number }

export { NotFound } from '../errors'
import { Busy, NotFound, Refused } from '../errors'

export async function getDesign(db: Executor, tableId: number): Promise<TableDesign> {
  const [t] = await db.select().from(tables).where(eq(tables.id, tableId))
  if (!t) throw new NotFound(`table ${tableId}`)
  const cols = await db.select().from(columns).where(eq(columns.tableId, tableId)).orderBy(asc(columns.position))
  return {
    id: t.id, moduleId: t.moduleId, name: t.name, keyColumnId: t.keyColumnId, displayColumnId: t.displayColumnId,
    designVersion: t.designVersion, ownerId: t.ownerId, trashedAt: t.trashedAt,
    columns: cols.map((c) => ({
      id: c.id, name: c.name, position: c.position, type: c.type as ColumnType,
      required: c.required, unique: c.unique, settings: c.settings as ColumnSettings, defaultValue: c.defaultValue,
    })),
  }
}

/** Live (not trashed) tables of a module, by name. */
export async function tablesInModule(db: Executor, moduleId: number) {
  return db.select({ id: tables.id, name: tables.name, moduleId: tables.moduleId }).from(tables)
    .where(and(eq(tables.moduleId, moduleId), isNull(tables.trashedAt))).orderBy(asc(tables.name))
}

export async function findLiveTableByName(db: Executor, moduleId: number, name: string) {
  const [t] = await db.select({ id: tables.id, name: tables.name }).from(tables)
    .where(and(eq(tables.moduleId, moduleId), isNull(tables.trashedAt), sql`fb_norm(${tables.name}) = fb_norm(${name})`))
  return t ?? null
}

const SQL_TYPE: Record<ColumnType, string> = {
  text: 'text', long_text: 'text', email: 'text', url: 'text', phone: 'text', single_choice: 'text',
  whole_number: 'numeric', number: 'numeric', currency: 'numeric', percent: 'numeric',
  date: 'date', datetime: 'timestamptz(3)', yes_no: 'boolean', multiple_choice: 'text[]', link: 'bigint',
}

export const physicalName = (tableId: number) => `t_${tableId}`
export const physicalColumn = (columnId: number) => `c_${columnId}`

/** Serialise every writer to one table: imports, undo, fixes, design changes (design.md §6). */
export async function lockTable(tx: Tx, tableId: number) {
  await tx.execute(sql`select pg_advisory_xact_lock(1, ${tableId})`)
}

/**
 * A request's transaction that saves into a table: it waits up to 3 s for the table's lock, and a
 * running import that holds it longer is a Busy with the Q27 sentence, never a 500 (design.md §5, V10).
 */
export async function inTableTransaction<T>(db: { transaction: Tx['transaction'] }, tableId: number, fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '3s'`)
      await lockTable(tx, tableId)
      return fn(tx)
    })
  } catch (e) {
    const code = (e as { cause?: { code?: string }; code?: string }).cause?.code ?? (e as { code?: string }).code
    if (code !== '55P03') throw e
    const [t] = await (db as unknown as Executor).select({ name: tables.name }).from(tables).where(eq(tables.id, tableId))
    throw new Busy(`An import into ${t?.name ?? 'this table'} is running; try again in a moment.`)
  }
}

/**
 * A column added by hand (the right to change columns is checked by the route). It waits for the
 * table like any change, so it is refused while an import runs (Import the rows).
 */
export async function addColumnByHand(db: { transaction: Tx['transaction'] }, tableId: number, spec: { name: string; type: ColumnType }) {
  return inTableTransaction(db, tableId, async (tx) => {
    const design = await getDesign(tx, tableId)
    const name = spec.name.trim()
    if (!name) throw new Refused('Give the column a name.')
    if (name.length > 100) throw new Refused(`The column name “${name}” is longer than 100 characters. Rename it.`)
    const taken = design.columns.find((c) => normalise(c.name) === normalise(name))
    if (taken) throw new Refused(`${design.name} already has a column called ${taken.name}.`)
    const { added } = await addColumns(tx, tableId, [{ name, type: spec.type }])
    return { column: added[0] }
  })
}

/** Serialise creating a table of this name in this module (design.md §6, Q14). */
export async function lockNewTableName(tx: Tx, moduleId: number, name: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(2, hashtext(${moduleId}::text || ':' || fb_norm(${name})))`)
}

export async function createTable(tx: Tx, spec: NewTableSpec, actorId: string): Promise<TableDesign> {
  const [t] = await tx.insert(tables).values({ moduleId: spec.moduleId, name: spec.name, ownerId: actorId, createdBy: actorId }).returning()
  const cols = spec.columns.length
    ? await tx.insert(columns).values(spec.columns.map((c, i) => ({
        tableId: t.id, position: i + 1, name: c.name, type: c.type,
        required: Boolean(c.required || c.key), unique: Boolean(c.unique || c.key), settings: c.settings ?? {},
      }))).returning()
    : []
  const keyIndex = spec.columns.findIndex((c) => c.key)
  const keyColumnId = keyIndex >= 0 ? cols[keyIndex].id : null
  // what a record shows as: the first Text column that isn't the key, else the key, else the first column
  const displayColumnId = (cols[spec.displayColumn ?? -1] ?? cols.find((c) => c.type === 'text' && c.id !== keyColumnId) ?? cols.find((c) => c.id === keyColumnId) ?? cols[0])?.id ?? null
  await tx.update(tables).set({ keyColumnId, displayColumnId }).where(eq(tables.id, t.id))

  const defs = cols.map((c) => {
    const linkTo = (c.settings as ColumnSettings).linkTableId
    // links never dangle: removing a linked record is refused (design.md §9)
    const fk = c.type === 'link' && linkTo ? sql` references ${sql.identifier(physicalName(linkTo))} (id) on delete restrict` : sql``
    return sql`${sql.identifier(physicalColumn(c.id))} ${sql.raw(SQL_TYPE[c.type as ColumnType])}${c.id === keyColumnId ? sql` not null` : sql``}${fk}`
  })
  await tx.execute(sql`create table ${sql.identifier(physicalName(t.id))} (
    id bigint generated always as identity primary key,
    _version integer not null default 1,
    _created_by text not null,
    _created_at timestamptz(3) not null default now(),
    _updated_by text,
    _updated_at timestamptz(3)
    ${defs.length ? sql`, ${sql.join(defs, sql`, `)}` : sql``}
  )`)
  for (const c of cols) if (c.unique) await uniqueIndex(tx, t.id, c.id)
  return getDesign(tx, t.id)
}

/** New columns on an existing table (an import's "Add as a new column"). The caller holds the table lock. */
export async function addColumns(tx: Tx, tableId: number, specs: ColumnSpec[]): Promise<{ design: TableDesign; added: ColumnDesign[] }> {
  if (!specs.length) return { design: await getDesign(tx, tableId), added: [] }
  const before = await getDesign(tx, tableId)
  const last = Math.max(0, ...before.columns.map((c) => c.position))
  const cols = await tx.insert(columns).values(specs.map((c, i) => ({
    tableId, position: last + i + 1, name: c.name, type: c.type,
    required: Boolean(c.required), unique: Boolean(c.unique), settings: c.settings ?? {},
  }))).returning()
  for (const c of cols) {
    const linkTo = (c.settings as ColumnSettings).linkTableId
    const fk = c.type === 'link' && linkTo ? sql` references ${sql.identifier(physicalName(linkTo))} (id) on delete restrict` : sql``
    await tx.execute(sql`alter table ${sql.identifier(physicalName(tableId))} add column ${sql.identifier(physicalColumn(c.id))} ${sql.raw(SQL_TYPE[c.type as ColumnType])}${fk}`)
    if (c.unique) await uniqueIndex(tx, tableId, c.id)
  }
  await tx.update(tables).set({ designVersion: sql`${tables.designVersion} + 1` }).where(eq(tables.id, tableId))
  const design = await getDesign(tx, tableId)
  return { design, added: design.columns.filter((c) => cols.some((n) => n.id === c.id)) }
}

async function uniqueIndex(tx: Tx, tableId: number, columnId: number) {
  await tx.execute(sql`create unique index ${sql.identifier(`${physicalName(tableId)}_${physicalColumn(columnId)}_norm`)}
    on ${sql.identifier(physicalName(tableId))} (fb_norm(${sql.identifier(physicalColumn(columnId))}::text))`)
}

/** A column change a group fix makes: add an option, or make a Text column Long text. The caller holds the table lock. */
export async function changeColumn(tx: Tx, tableId: number, columnId: number, change: { addOption: string } | { type: 'long_text' }) {
  const [col] = await tx.select().from(columns).where(and(eq(columns.id, columnId), eq(columns.tableId, tableId)))
  if (!col) throw new NotFound()
  if ('addOption' in change) {
    const settings = col.settings as ColumnSettings
    const options = settings.options ?? []
    if (!options.some((o) => o.toLowerCase() === change.addOption.toLowerCase()))
      await tx.update(columns).set({ settings: { ...settings, options: [...options, change.addOption] } }).where(eq(columns.id, columnId))
  } else {
    if (col.type !== 'text') throw new Error('Only a Text column can become Long text')
    await tx.update(columns).set({ type: 'long_text' }).where(eq(columns.id, columnId)) // same SQL type: metadata only
  }
  await tx.update(tables).set({ designVersion: sql`${tables.designVersion} + 1` }).where(eq(tables.id, tableId))
}

// ---- the trash (design.md §10) ----

/** Send a table to the trash: hidden everywhere, its data and its import history kept. The caller holds its lock. */
export async function trashTable(tx: Tx, tableId: number, actorId: string) {
  await tx.update(tables).set({ trashedAt: sql`now()`, trashedBy: actorId }).where(and(eq(tables.id, tableId), isNull(tables.trashedAt)))
}

export async function restoreTable(tx: Tx, tableId: number) {
  const [t] = await tx.select().from(tables).where(eq(tables.id, tableId))
  if (!t?.trashedAt) throw new NotFound()
  const taken = await findLiveTableByName(tx, t.moduleId, t.name)
  if (taken) throw new Refused(`This module already has a table called ${taken.name}. Rename that one first.`)
  await tx.update(tables).set({ trashedAt: null, trashedBy: null }).where(eq(tables.id, tableId))
}

/** Tables in the trash that I own (all of them, for an admin). */
export async function listTrash(db: Executor, actor: { id: string; isAdmin: boolean }) {
  return db.select({ id: tables.id, name: tables.name, moduleId: tables.moduleId, trashedAt: tables.trashedAt }).from(tables)
    .where(and(sql`${tables.trashedAt} is not null`, actor.isAdmin ? undefined : eq(tables.ownerId, actor.id)))
    .orderBy(asc(tables.name))
}

export async function columnsByIds(db: Executor, ids: number[]) {
  if (!ids.length) return []
  return db.select().from(columns).where(inArray(columns.id, ids))
}

// ---- the Drizzle table object for a design (used by records/) ----

function columnBuilder(c: ColumnDesign): PgColumnBuilderBase {
  const name = physicalColumn(c.id)
  switch (c.type) {
    case 'whole_number': case 'number': case 'currency': case 'percent': return numeric(name)
    case 'date': return date(name, { mode: 'string' })
    case 'datetime': return timestamp(name, { withTimezone: true, precision: 3, mode: 'string' })
    case 'yes_no': return boolean(name)
    case 'multiple_choice': return text(name).array()
    case 'link': return bigint(name, { mode: 'number' })
    default: return text(name)
  }
}

export function physical(design: TableDesign) {
  const cols: Record<string, PgColumnBuilderBase> = {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    _version: integer('_version').notNull().default(1),
    _created_by: text('_created_by').notNull(),
    _created_at: timestamp('_created_at', { withTimezone: true, precision: 3, mode: 'string' }).notNull().defaultNow(),
    _updated_by: text('_updated_by'),
    _updated_at: timestamp('_updated_at', { withTimezone: true, precision: 3, mode: 'string' }),
  }
  for (const c of design.columns) cols[physicalColumn(c.id)] = columnBuilder(c)
  return pgTable(physicalName(design.id), cols)
}
