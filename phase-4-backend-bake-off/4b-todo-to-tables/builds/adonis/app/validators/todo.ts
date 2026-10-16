import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { title, titleMessages } from '#validators/title'
import { LARGEST_ID, PRIORITIES, TODO_FILTERS } from '#models/todo'

const messages = new SimpleMessagesProvider({
  ...titleMessages,
  'projectId.database.exists': 'No such project',
  'projectId.number': 'Project must be a project id or null',
  'projectId.withoutDecimals': 'Project must be a project id or null',
  'projectId.min': 'No such project',
  'projectId.max': 'No such project',
  'version.max': 'Version must be the version you last saw',
  'version.required': 'Version must be the version you last saw',
  'version.number': 'Version must be the version you last saw',
  'version.withoutDecimals': 'Version must be the version you last saw',
  'version.min': 'Version must be the version you last saw',
  'project.regex': 'Project must be a project id or "none"',
  'done.boolean': 'Done must be true or false',
  'priority.enum': 'Priority must be low, normal or high',
  'priority.required': 'Priority must be low, normal or high',
  'done.required': 'Done must be true or false',
  'filter.enum': 'Filter must be one of: {{ choices }}',
})

/**
 * Optional fields are left out, never null: the body parser turns a blank
 * string into null and an optional field accepts null, so a field that is
 * sent must have a real value.
 */
const whenSent = (name: string) => (field: { parent: object }) => Object.hasOwn(field.parent, name)

const priority = () => vine.enum(PRIORITIES).optional().requiredWhen(whenSent('priority'))

/**
 * The project a todo is in; null takes it out of any project.
 */
const projectId = () =>
  vine
    .number({ strict: true })
    .withoutDecimals()
    .min(1)
    .max(LARGEST_ID)
    .exists({ table: 'projects', column: 'id' })
    .nullable()
    .optional()

/**
 * Adding a todo. Without a priority it is normal; without a project it is
 * in none.
 */
export const createTodoValidator = vine.create({
  title: title(),
  priority: priority(),
  projectId: projectId(),
})
createTodoValidator.messagesProvider = messages

/**
 * Renaming, completing, setting the priority and/or moving a todo. All
 * fields are optional; the ones sent are changed. `version`, when sent, is
 * the version the client last saw: if the todo has changed since, nothing is
 * saved (409).
 *
 * The body parser turns a blank string into null, and an optional field
 * accepts null, so a blank title would silently change nothing. Once the
 * request includes "title" it is therefore required: blank or null is
 * rejected as "Title can't be blank".
 */
export const updateTodoValidator = vine.create({
  title: title().optional().requiredWhen(whenSent('title')),
  done: vine.boolean({ strict: true }).optional().requiredWhen(whenSent('done')),
  priority: priority(),
  projectId: projectId(),
  version: vine
    .number({ strict: true })
    .withoutDecimals()
    .min(1)
    .max(LARGEST_ID)
    .optional()
    .requiredWhen(whenSent('version')),
})
updateTodoValidator.messagesProvider = messages

/**
 * Moving several todos at once (change 06): the todos, and the project they
 * go to (null for My tasks, no project). Each id at most once.
 */
export const moveTodosValidator = vine.create({
  ids: vine
    .array(vine.number({ strict: true }).withoutDecimals().min(1).max(LARGEST_ID))
    .minLength(1)
    .maxLength(100)
    .distinct(),
  projectId: vine
    .number({ strict: true })
    .withoutDecimals()
    .min(1)
    .max(LARGEST_ID)
    .exists({ table: 'projects', column: 'id' })
    .nullable(),
})
moveTodosValidator.messagesProvider = new SimpleMessagesProvider({
  'projectId.database.exists': 'No such project',
  'projectId.number': 'Project must be a project id or null',
  'projectId.withoutDecimals': 'Project must be a project id or null',
  'projectId.min': 'No such project',
  'projectId.max': 'No such project',
  'projectId.required': 'Project must be a project id or null',
  'ids.required': 'Choose the todos to move',
  'ids.array': 'Ids must be a list of todo ids',
  'ids.array.minLength': 'Choose the todos to move',
  'ids.array.maxLength': 'Move at most {{ max }} todos at once',
  'ids.distinct': 'Each todo can be listed once',
  'ids.*.number': 'Ids must be a list of todo ids',
  'ids.*.withoutDecimals': 'Ids must be a list of todo ids',
  'ids.*.min': 'Ids must be a list of todo ids',
  'ids.*.max': 'Ids must be a list of todo ids',
})

/**
 * Which part of the list to return (query string): the filter, and the
 * project (an id, or "none" for todos without a project; absent for all).
 */
export const listTodosValidator = vine.create({
  filter: vine.enum(TODO_FILTERS).optional(),
  project: vine
    .string()
    .regex(/^(none|[1-9]\d{0,9})$/)
    .optional(),
})
listTodosValidator.messagesProvider = messages
