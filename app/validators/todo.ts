import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { PRIORITIES, TODO_FILTERS } from '#models/todo'

/**
 * A title can't be blank: spaces at either end are removed, and a title
 * with nothing left is rejected. A NUL character can't be stored in a
 * PostgreSQL text column, so it is rejected here as a client error rather
 * than failing inside the database.
 */
const title = () =>
  vine
    .string()
    .trim()
    .minLength(1)
    // eslint-disable-next-line no-control-regex -- matching NUL is the point
    .regex(/^[^\u0000]*$/)

const messages = new SimpleMessagesProvider({
  'title.required': "Title can't be blank",
  'title.minLength': "Title can't be blank",
  'title.string': 'Title must be text',
  'title.regex': "Title contains a character that can't be saved",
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
 * Adding a todo. Without a priority it is normal (the column's default).
 */
export const createTodoValidator = vine.create({
  title: title(),
  priority: priority(),
})
createTodoValidator.messagesProvider = messages

/**
 * Renaming, completing and/or setting the priority of a todo. All fields are optional; the ones
 * sent are changed.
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
})
updateTodoValidator.messagesProvider = messages

/**
 * Which part of the list to return (query string).
 */
export const listTodosValidator = vine.create({
  filter: vine.enum(TODO_FILTERS).optional(),
})
listTodosValidator.messagesProvider = messages
