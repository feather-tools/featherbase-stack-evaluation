import { bigint, boolean, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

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

export const todos = pgTable('todos', {
	id: id(),
	title: text('title').notNull(),
	done: boolean('done').notNull().default(false),
	createdAt: createdAt(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
	// Null for todos from before accounts existed.
	createdById: bigint('created_by_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
	updatedById: bigint('updated_by_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' })
})
