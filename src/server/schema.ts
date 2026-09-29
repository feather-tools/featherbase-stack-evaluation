import {
	bigint,
	boolean,
	customType,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core'
import { priorities } from './contract'

const id = () => bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity()
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()

export const users = pgTable('users', {
	id: id(),
	// Stored trimmed and lower-cased, so one address is one account.
	email: text('email').notNull().unique(),
	passwordHash: text('password_hash').notNull(),
	createdAt: createdAt()
})

export const sessions = pgTable('sessions', {
	id: id(),
	// SHA-256 of the cookie's token; the token itself is never stored.
	tokenHash: text('token_hash').notNull().unique(),
	userId: bigint('user_id', { mode: 'number' })
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
	createdAt: createdAt()
})

export const priority = pgEnum('priority', priorities)

export const projects = pgTable('projects', {
	id: id(),
	name: text('name').notNull(),
	createdAt: createdAt(),
	// Chosen by the client once per add, so a retried add can't create a second project.
	requestId: uuid('request_id').unique()
})

export const todos = pgTable('todos', {
	id: id(),
	title: text('title').notNull(),
	done: boolean('done').notNull().default(false),
	// Existing todos become normal when the column is added.
	priority: priority('priority').notNull().default('normal'),
	createdAt: createdAt(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
	// Null for todos from before accounts existed.
	createdById: bigint('created_by_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
	updatedById: bigint('updated_by_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
	// Restrict: the database refuses to delete a project that still has todos.
	projectId: bigint('project_id', { mode: 'number' }).references(() => projects.id, { onDelete: 'restrict' }),
	// +1 on every change; a rename must name the version it started from.
	version: integer('version').notNull().default(1),
	// Chosen by the client once per add, so a retried add can't create a second todo.
	requestId: uuid('request_id').unique()
})

// A person's starred projects, shown as tabs (change 06). Stars are personal;
// projects stay shared.
export const projectStars = pgTable(
	'project_stars',
	{
		userId: bigint('user_id', { mode: 'number' })
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		projectId: bigint('project_id', { mode: 'number' })
			.notNull()
			.references(() => projects.id, { onDelete: 'cascade' }),
		createdAt: createdAt()
	},
	(table) => [primaryKey({ columns: [table.userId, table.projectId] })]
)

// ── Tables (change 07) ─────────────────────────────────────────────────────
// Metadata for the tables people create. Each module is its own PostgreSQL
// schema and each table a real table in it; those are made at runtime by
// src/server/tables/ddl.ts, not by these migrations.

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' })

export const tableModules = pgTable('table_modules', {
	id: id(),
	name: text('name').notNull().unique(),
	schemaName: text('schema_name').notNull().unique(),
	createdAt: createdAt()
})

export const dataTables = pgTable(
	'data_tables',
	{
		id: id(),
		moduleId: bigint('module_id', { mode: 'number' })
			.notNull()
			.references(() => tableModules.id, { onDelete: 'restrict' }),
		name: text('name').notNull(),
		dbName: text('db_name').notNull(),
		titleColumnId: bigint('title_column_id', { mode: 'number' }),
		// Goes up on every schema change: caches of the table's API schema key on it.
		schemaVersion: integer('schema_version').notNull().default(1),
		createdAt: createdAt(),
		createdById: bigint('created_by_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' })
	},
	(table) => [unique().on(table.moduleId, table.name), unique().on(table.moduleId, table.dbName)]
)

export const dataColumns = pgTable(
	'data_columns',
	{
		id: id(),
		tableId: bigint('table_id', { mode: 'number' })
			.notNull()
			.references(() => dataTables.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		dbName: text('db_name').notNull(),
		type: text('type').notNull(),
		required: boolean('required').notNull().default(false),
		unique: boolean('is_unique').notNull().default(false),
		// As typed in the designer; parsed by the type when a record is made.
		defaultValue: text('default_value'),
		description: text('description'),
		// Choice options and colours, currency, link target.
		settings: jsonb('settings').notNull().default({}),
		position: integer('position').notNull()
	},
	(table) => [unique().on(table.tableId, table.name), unique().on(table.tableId, table.dbName)]
)

export const recordComments = pgTable(
	'record_comments',
	{
		id: id(),
		tableId: bigint('table_id', { mode: 'number' })
			.notNull()
			.references(() => dataTables.id, { onDelete: 'cascade' }),
		recordId: bigint('record_id', { mode: 'number' }).notNull(),
		authorId: bigint('author_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
		body: text('body').notNull(),
		createdAt: createdAt()
	},
	(table) => [index().on(table.tableId, table.recordId)]
)

export const recordHistory = pgTable(
	'record_history',
	{
		id: id(),
		tableId: bigint('table_id', { mode: 'number' })
			.notNull()
			.references(() => dataTables.id, { onDelete: 'cascade' }),
		recordId: bigint('record_id', { mode: 'number' }).notNull(),
		userId: bigint('user_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
		action: text('action').notNull(),
		// { "<column id>": { "from": …, "to": … } }
		changes: jsonb('changes').notNull().default({}),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index().on(table.tableId, table.recordId)]
)

export const recordFiles = pgTable(
	'record_files',
	{
		id: id(),
		tableId: bigint('table_id', { mode: 'number' })
			.notNull()
			.references(() => dataTables.id, { onDelete: 'cascade' }),
		columnId: bigint('column_id', { mode: 'number' })
			.notNull()
			.references(() => dataColumns.id, { onDelete: 'cascade' }),
		recordId: bigint('record_id', { mode: 'number' }).notNull(),
		fileName: text('file_name').notNull(),
		contentType: text('content_type').notNull(),
		size: integer('size').notNull(),
		content: bytea('content').notNull(),
		createdAt: createdAt(),
		createdById: bigint('created_by_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' })
	},
	(table) => [index().on(table.tableId, table.recordId)]
)

// A person's arrangement of a table: filters, sorts, hidden and ordered columns, widths.
export const viewSettings = pgTable(
	'view_settings',
	{
		userId: bigint('user_id', { mode: 'number' })
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		tableId: bigint('table_id', { mode: 'number' })
			.notNull()
			.references(() => dataTables.id, { onDelete: 'cascade' }),
		settings: jsonb('settings').notNull().default({}),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [primaryKey({ columns: [table.userId, table.tableId] })]
)
