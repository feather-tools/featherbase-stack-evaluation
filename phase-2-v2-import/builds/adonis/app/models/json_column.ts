import { column } from '@adonisjs/lucid/orm'

/**
 * A json or jsonb column. Arrays must be sent as JSON text: knex would otherwise
 * send a JavaScript array as a Postgres array literal.
 */
export const jsonColumn = (options: Parameters<typeof column>[0] = {}) =>
  column({
    ...options,
    prepare: (value: unknown) =>
      value === null || value === undefined ? value : JSON.stringify(value),
  })
