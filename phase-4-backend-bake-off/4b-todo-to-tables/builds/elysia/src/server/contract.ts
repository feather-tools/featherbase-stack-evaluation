import { Elysia, t } from 'elysia'
import { FormatRegistry } from 'elysia/type-system'
import { MAX_TITLE_LENGTH, titleProblem } from '../shared/title'

// Shapes shared by several routes. Registered as models, so the OpenAPI
// document names them under components.schemas.
export const priorities = ['low', 'normal', 'high'] as const

// No default: UnionEnum otherwise sets one (its first value), and Elysia fills
// defaults into request bodies, so every change would reset the priority.
// A todo added without one gets the database's default, normal.
export const Priority = t.UnionEnum(priorities, {
	default: undefined,
	description: 'When adding, normal unless given',
	error: 'Priority must be low, normal or high'
})

// The title rule as a schema format, so it runs with request validation.
// (maxLength can't express it: TypeBox counts UTF-16 units, not characters.)
FormatRegistry.Set('title', (value) => titleProblem(value) === null)

const titleRule = `1 to ${MAX_TITLE_LENGTH} characters after trimming whitespace at either end (an emoji counts as one), with no line breaks.`

// A title field whose error message says what is wrong. `found` is the request
// body: it is the only detail Elysia passes to a schema's error function in production.
export const titleSchema = (field: string, noun: string) =>
	t.String({
		format: 'title',
		description: `${titleRule} Trimmed before saving.`,
		error: ({ found }: { found: unknown }) => {
			const value = typeof found === 'object' && found !== null && field in found ? (found as Record<string, unknown>)[field] : undefined
			if (value === undefined) return `${noun} is required`
			if (typeof value !== 'string') return `${noun} must be text`
			return titleProblem(value, noun) ?? `${noun} is not allowed`
		}
	})

export const RequestId = t.String({
	format: 'uuid',
	description: 'Chosen by the client once per add and reused on retry: a repeat returns the first result instead of adding again.',
	error: 'Request id must be a UUID'
})

// Ids are whole numbers from 1 up to the largest a JavaScript number holds
// exactly (the columns are bigint, read as numbers). Anything else can't be an
// id, so it is refused as a bad request instead of reaching the database.
export const MAX_ID = Number.MAX_SAFE_INTEGER
export const Id = (options: Parameters<typeof t.Integer>[0] = {}) => t.Integer({ minimum: 1, maximum: MAX_ID, ...options })

// A route's `:id`, for the thing it names ("Todo", "Project").
export const idParams = (noun: string) =>
	t.Object({ id: Id({ error: `${noun} id must be a whole number from 1 to ${MAX_ID}` }) })

// Versions start at 1 and are a PostgreSQL integer.
export const Version = (options: Parameters<typeof t.Integer>[0] = {}) =>
	t.Integer({ minimum: 1, maximum: 2_147_483_647, ...options })

export const User = t.Object({ id: Id(), email: t.String() })

export const Todo = t.Object({
	id: Id(),
	title: t.String(),
	done: t.Boolean(),
	priority: t.UnionEnum(priorities, { default: undefined }),
	projectId: t.Nullable(Id(), { description: 'Null when the todo is in no project' }),
	version: Version({ description: 'Goes up by one on every change. Send it back when renaming.' }),
	titleProblem: t.Nullable(t.String(), {
		description: 'Why this title breaks the title rules (it was saved before they existed), or null'
	}),
	createdAt: t.Date(),
	createdBy: t.Nullable(User, { description: 'Null for todos from before accounts' }),
	updatedBy: t.Nullable(User, { description: 'Null for todos from before accounts, until someone changes them' })
})

export const Project = t.Object({
	id: Id(),
	name: t.String(),
	createdAt: t.Date(),
	starred: t.Boolean({ description: 'Whether you starred it (stars are per person, shown as tabs)' }),
	tab: t.Nullable(t.Integer({ minimum: 1 }), {
		description: 'Its place among your tabs, in the order you starred them (1 is first), or null when not starred'
	})
})

export const ErrorBody = t.Object({ error: t.String() }, { description: 'What went wrong, in plain words' })

export const Conflict = t.Object(
	{ error: t.String(), current: Todo },
	{ description: 'Someone else changed the todo since the version you sent; `current` is how it is now' }
)

export const contract = new Elysia({ name: 'contract' }).model({ Todo, Project, User, Error: ErrorBody, Conflict })
