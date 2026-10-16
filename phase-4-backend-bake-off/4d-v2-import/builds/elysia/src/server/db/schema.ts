// The static schema: everything except the runtime tables t_<id>, which designs/ creates.
// drizzle-kit reads this file; drizzle.config.ts filters out t_* and the pgboss schema.
import { sql } from 'drizzle-orm'
import {
  bigint, boolean, customType, index, integer, jsonb, pgTable, primaryKey, serial, text,
  timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core'
import { user } from './auth-schema'

export * from './auth-schema'

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (v) => Buffer.from(v),
  fromDriver: (v) => new Uint8Array(v),
})

const createdAt = () => timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow()
const userRef = (name: string) => text(name).references(() => user.id)

export const modules = pgTable('modules', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: createdAt(),
})

/** The per-module right to create tables (Q1). */
export const moduleGrants = pgTable('module_grants', {
  moduleId: integer('module_id').notNull().references(() => modules.id),
  userId: userRef('user_id').notNull(),
  canCreateTables: boolean('can_create_tables').notNull().default(false),
}, (t) => [primaryKey({ columns: [t.moduleId, t.userId] })])

export const tables = pgTable('tables', {
  id: serial('id').primaryKey(),
  moduleId: integer('module_id').notNull().references(() => modules.id),
  name: text('name').notNull(),
  keyColumnId: integer('key_column_id'),
  displayColumnId: integer('display_column_id'),
  designVersion: integer('design_version').notNull().default(1),
  ownerId: userRef('owner_id').notNull(),
  createdBy: userRef('created_by').notNull(),
  createdAt: createdAt(),
  trashedAt: timestamp('trashed_at', { withTimezone: true, precision: 3 }),
  trashedBy: userRef('trashed_by'),
}, (t) => [
  uniqueIndex('tables_module_name_live').on(t.moduleId, sql`fb_norm(${t.name})`).where(sql`${t.trashedAt} is null`),
])

export const columns = pgTable('columns', {
  id: serial('id').primaryKey(),
  tableId: integer('table_id').notNull().references(() => tables.id),
  position: integer('position').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  required: boolean('required').notNull().default(false),
  unique: boolean('unique').notNull().default(false),
  defaultValue: jsonb('default_value'),
  /** decimal places, currency, options, link table, time shown to */
  settings: jsonb('settings').notNull().default({}),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('columns_table_name').on(t.tableId, sql`fb_norm(${t.name})`)])

/** view, add, edit, change_columns, own (Q1). */
export const tableGrants = pgTable('table_grants', {
  tableId: integer('table_id').notNull().references(() => tables.id),
  userId: userRef('user_id').notNull(),
  rights: text('rights').array().notNull(),
}, (t) => [primaryKey({ columns: [t.tableId, t.userId] })])

export const recordHistory = pgTable('record_history', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  tableId: integer('table_id').notNull().references(() => tables.id),
  recordId: bigint('record_id', { mode: 'number' }).notNull(),
  version: integer('version').notNull(),
  kind: text('kind').notNull(), // added | updated
  changes: jsonb('changes').notNull(),
  note: text('note'),
  importId: integer('import_id'),
  by: userRef('by').notNull(),
  at: createdAt(),
}, (t) => [index('record_history_record').on(t.tableId, t.recordId)])

export const comments = pgTable('comments', {
  id: serial('id').primaryKey(),
  tableId: integer('table_id').notNull().references(() => tables.id),
  recordId: bigint('record_id', { mode: 'number' }),
  rowToFixId: integer('row_to_fix_id'),
  body: text('body').notNull(),
  by: userRef('by').notNull(),
  at: createdAt(),
})

export const storedFiles = pgTable('stored_files', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  sha256: text('sha256').notNull(),
  bytes: bytea('bytes').notNull(),
  uploadedBy: userRef('uploaded_by').notNull(),
  uploadedAt: createdAt(),
  kept: boolean('kept').notNull().default(false),
})

export const imports = pgTable('imports', {
  id: serial('id').primaryKey(),
  tableId: integer('table_id').references(() => tables.id),
  destination: text('destination').notNull(), // new | existing
  moduleId: integer('module_id').references(() => modules.id),
  tableName: text('table_name').notNull(),
  createdTable: boolean('created_table').notNull().default(false),
  fileId: integer('file_id').notNull().references(() => storedFiles.id),
  fileName: text('file_name').notNull(),
  sheet: text('sheet'),
  headerRow: integer('header_row'),
  mode: text('mode').notNull(), // add | update | add-or-update
  matchColumnId: integer('match_column_id'),
  /** for a new table: the file column position records show as */
  displayColumn: integer('display_column'),
  /** the current attempt's pg-boss job, failed by the sweep when its worker is known dead (F32) */
  jobId: text('job_id'),
  automationsOff: boolean('automations_off').notNull().default(false),
  added: integer('added').notNull().default(0),
  updated: integer('updated').notNull().default(0),
  unchanged: integer('unchanged').notNull().default(0),
  sentToFix: integer('sent_to_fix').notNull().default(0),
  status: text('status').notNull(), // importing | done | interrupted | undone
  interruptedReason: text('interrupted_reason'),
  /** which run this is: Run again starts the next; a late message from an earlier run is ignored */
  attempt: integer('attempt').notNull().default(1),
  previewedDesignVersion: integer('previewed_design_version'),
  previewedToFix: integer('previewed_to_fix').notNull().default(0),
  startedFromModuleId: integer('started_from_module_id'),
  /** the importing person's time zone, date order and country when they pressed Import */
  readingDefaults: jsonb('reading_defaults'),
  createdBy: userRef('created_by').notNull(),
  createdAt: createdAt(),
  undoneBy: userRef('undone_by'),
  undoneAt: timestamp('undone_at', { withTimezone: true, precision: 3 }),
}, (t) => [index('imports_table').on(t.tableId)])

/** What was chosen for one file column, kept so Run again and re-checks read the same way. */
export const importColumns = pgTable('import_columns', {
  id: serial('id').primaryKey(),
  importId: integer('import_id').notNull().references(() => imports.id),
  position: integer('position').notNull(),
  header: text('header').notNull(),
  action: text('action').notNull(), // mapped | skipped | added
  columnId: integer('column_id'),
  /** the full column rule: name, type, required, unique, key, link, decimals, currency,
   * date order, time zone, phone country, percent reading, keep-as-written */
  rule: jsonb('rule').notNull(),
})

/** Written outside the import transaction (design.md §4). */
export const importProgress = pgTable('import_progress', {
  importId: integer('import_id').primaryKey().references(() => imports.id),
  done: integer('done').notNull().default(0),
  total: integer('total').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true, precision: 3 }),
  updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
})

export const addedRecords = pgTable('added_records', {
  importId: integer('import_id').notNull().references(() => imports.id),
  tableId: integer('table_id').notNull().references(() => tables.id),
  recordId: bigint('record_id', { mode: 'number' }).notNull(),
}, (t) => [primaryKey({ columns: [t.importId, t.recordId] })])

export const rowsToFix = pgTable('rows_to_fix', {
  id: serial('id').primaryKey(),
  tableId: integer('table_id').notNull().references(() => tables.id),
  importId: integer('import_id').notNull().references(() => imports.id),
  rowNumber: integer('row_number').notNull(),
  originalCells: jsonb('original_cells').notNull(), // SourceCell per file column position
  currentCells: jsonb('current_cells').notNull(), // SourceCell per table column id
  action: text('action').notNull(), // add | update | add-or-update (what the import asked)
  resolvedAction: text('resolved_action').notNull(), // add | update (latest check)
  matchedRecord: bigint('matched_record', { mode: 'number' }),
  problems: jsonb('problems').notNull(),
  status: text('status').notNull(), // open | added | updated | discarded
  recordId: bigint('record_id', { mode: 'number' }),
  assignedTo: userRef('assigned_to'),
  /** who last saved this waiting row, for "<name> changed this row…" */
  updatedBy: userRef('updated_by'),
  discardedReason: text('discarded_reason'),
  version: integer('version').notNull().default(1),
  createdAt: createdAt(),
}, (t) => [index('rows_to_fix_table_status').on(t.tableId, t.status)])
