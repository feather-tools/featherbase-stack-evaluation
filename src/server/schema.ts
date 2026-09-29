import { bigint, boolean, integer, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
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
