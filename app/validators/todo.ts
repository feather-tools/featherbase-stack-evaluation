import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { TODO_FILTERS } from '#models/todo'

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
  'filter.enum': 'Filter must be one of: {{ choices }}',
})

/**
 * Adding a todo.
 */
export const createTodoValidator = vine.create({
  title: title(),
})
createTodoValidator.messagesProvider = messages

/**
 * Renaming and/or completing a todo. Both fields are optional; the ones
 * sent are changed.
 *
 * The body parser turns a blank string into null, and an optional field
 * accepts null, so a blank title would silently change nothing. Once the
 * request includes "title" it is therefore required: blank or null is
 * rejected as "Title can't be blank".
 */
export const updateTodoValidator = vine.create({
  title: title()
    .optional()
    .requiredWhen((field) => Object.hasOwn(field.parent, 'title')),
  done: vine.boolean({ strict: true }).optional(),
})
updateTodoValidator.messagesProvider = messages

/**
 * Which part of the list to return (query string).
 */
export const listTodosValidator = vine.create({
  filter: vine.enum(TODO_FILTERS).optional(),
})
listTodosValidator.messagesProvider = messages
