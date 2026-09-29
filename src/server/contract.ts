import { Elysia, t } from 'elysia'

// Shapes shared by several routes. Registered as models, so the OpenAPI
// document names them under components.schemas.
export const priorities = ['low', 'normal', 'high'] as const

// UnionEnum would otherwise document the first value, low, as the default.
export const Priority = t.UnionEnum(priorities, { default: 'normal', error: 'Priority must be low, normal or high' })

export const User = t.Object({ id: t.Number(), email: t.String() })

export const Todo = t.Object({
	id: t.Number(),
	title: t.String(),
	done: t.Boolean(),
	priority: t.UnionEnum(priorities, { default: 'normal' }),
	createdAt: t.Date(),
	createdBy: t.Nullable(User, { description: 'Null for todos from before accounts' }),
	updatedBy: t.Nullable(User, { description: 'Null for todos from before accounts, until someone changes them' })
})

export const ErrorBody = t.Object({ error: t.String() }, { description: 'What went wrong, in plain words' })

export const contract = new Elysia({ name: 'contract' }).model({ Todo, User, Error: ErrorBody })
