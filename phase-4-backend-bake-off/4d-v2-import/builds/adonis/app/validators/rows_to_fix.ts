import vine, { SimpleMessagesProvider } from '@vinejs/vine'

/** "me", or a person's id. */
const assignee = vine
  .string()
  .regex(/^(me|[1-9]\d{0,8})$/)
  .optional()

export const rowsToFixFiltersValidator = vine.create({
  import: vine.number().withoutDecimals().optional(),
  assignee,
  problem: vine.string().maxLength(200).optional(),
  status: vine.enum(['open', 'added', 'updated', 'discarded'] as const).optional(),
})

export const editRowValidator = vine.create({
  cells: vine.record(vine.string().maxLength(100_000)),
  version: vine.number().withoutDecimals().min(1),
})

export const groupFixValidator = vine.create({
  kind: vine.enum(['round', 'add_option', 'fill', 'make_long_text'] as const),
  columnId: vine.number().withoutDecimals(),
  value: vine.string().trim().maxLength(255).optional(),
  rowIds: vine.array(vine.number().withoutDecimals()).optional(),
})

export const discardValidator = vine.create({
  rowIds: vine.array(vine.number().withoutDecimals()).minLength(1),
  reason: vine.string().trim().minLength(1).maxLength(500),
})

/** The table page's query: which tab, which page of records, and Rows to fix's filters. */
export const tablePageValidator = vine.create({
  tab: vine.enum(['records', 'imports', 'rows-to-fix'] as const).optional(),
  page: vine.number().withoutDecimals().min(1).optional(),
  import: vine.number().withoutDecimals().optional(),
  assignee,
  problem: vine.string().maxLength(200).optional(),
  status: vine.enum(['open', 'added', 'updated', 'discarded'] as const).optional(),
})

export const assignValidator = vine.create({
  rowIds: vine.array(vine.number().withoutDecimals()).minLength(1),
  /** null takes the rows off whoever had them. */
  assigneeId: vine.number().withoutDecimals().nullable(),
})

export const commentValidator = vine.create({
  body: vine.string().trim().minLength(1).maxLength(2000),
})
commentValidator.messagesProvider = new SimpleMessagesProvider({
  'body.required': 'Write a comment first.',
  'body.minLength': 'Write a comment first.',
  'body.maxLength': 'A comment can be at most 2,000 characters.',
})

/** The assignee filter as RowsToFix takes it: "me", or a person's id. */
export function assigneeOf(value: string | undefined): 'me' | number | undefined {
  if (!value) return undefined
  return value === 'me' ? 'me' : Number(value)
}
