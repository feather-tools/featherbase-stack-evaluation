import vine from '@vinejs/vine'
import type { Infer } from '@vinejs/vine/types'
import { PRIORITIES } from '#models/todo'

/**
 * The API's response bodies, as VineJS schemas. They are the contract: the
 * OpenAPI document is generated from them (app/contract/openapi.ts), every
 * response is checked against them (app/contract/enforce.ts), and the
 * transformers are typed by them, so the browser's types follow.
 */

const id = () => vine.number().withoutDecimals().min(1)
const count = () => vine.number().withoutDecimals().min(0)

/**
 * A timestamp in ISO 8601 with its offset, e.g. 2026-09-29T09:05:12.927+00:00.
 */
const timestamp = () =>
  vine.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/)

export const userSchema = vine.object({
  id: id(),
  email: vine.string(),
})
export type UserJson = Infer<typeof userSchema>

export const todoSchema = vine.object({
  id: id(),
  title: vine.string().minLength(1),
  done: vine.boolean({ strict: true }),
  priority: vine.enum(PRIORITIES),
  createdAt: timestamp(),
  updatedAt: timestamp(),
  createdBy: userSchema.clone().nullable(),
  lastChangedBy: userSchema.clone().nullable(),
  projectId: id().nullable(),
  /** Increments with every change; send it back to avoid overwriting others' changes. */
  version: vine.number().withoutDecimals().min(1),
  /** Why the stored title breaks the title rules (it predates them), or null. */
  titleProblem: vine.string().nullable(),
})
export type TodoJson = Infer<typeof todoSchema>

export const todoListSchema = vine.object({
  data: vine.array(todoSchema.clone()),
  meta: vine.object({
    counts: vine.object({ all: count(), open: count(), done: count() }),
  }),
})

export const oneTodoSchema = vine.object({ data: todoSchema.clone() })
export const todosSchema = vine.object({ data: vine.array(todoSchema.clone()) })

export const projectSchema = vine.object({
  id: id(),
  title: vine.string().minLength(1),
  /** How many todos are in the project. */
  todoCount: count(),
  /** How many of them are open (not done). */
  openCount: count(),
  /** How many of them are done. */
  doneCount: count(),
  createdAt: timestamp(),
  updatedAt: timestamp(),
})
export type ProjectJson = Infer<typeof projectSchema>

export const oneProjectSchema = vine.object({ data: projectSchema.clone() })
export const projectListSchema = vine.object({ data: vine.array(projectSchema.clone()) })
export const oneUserSchema = vine.object({ data: userSchema.clone() })

/**
 * 422: which fields are wrong, and why.
 */
export const validationErrorSchema = vine.object({
  errors: vine.array(
    vine.object({
      message: vine.string(),
      rule: vine.string(),
      field: vine.string(),
      meta: vine.record(vine.any()).optional(),
      /** For an item of a list (e.g. `ids.0`): its position in the list, from 0. */
      index: vine.number().withoutDecimals().min(0).optional(),
    })
  ),
})

/**
 * Other client errors (400, 401, 403, 404): a message and, except for
 * malformed JSON, a machine-readable code such as E_ROW_NOT_FOUND.
 */
export const clientErrorSchema = vine.object({
  errors: vine.array(
    vine.object({
      message: vine.string(),
      code: vine.string().optional(),
    })
  ),
})

/**
 * 409 on a todo change sent with an old version: the todo as it is now.
 */
export const conflictErrorSchema = vine.object({
  errors: vine.array(
    vine.object({ message: vine.string(), code: vine.literal('E_EDIT_CONFLICT') })
  ),
  current: todoSchema.clone(),
})

/**
 * 503: the database can't be reached; nothing was saved.
 */
export const unavailableErrorSchema = vine.object({
  errors: vine.array(
    vine.object({ message: vine.string(), code: vine.literal('E_DATABASE_UNAVAILABLE') })
  ),
})

/**
 * 500: always this generic message; the details are only in the server log.
 */
export const serverErrorSchema = vine.object({
  errors: vine.array(vine.object({ message: vine.literal('Internal server error') })),
})
