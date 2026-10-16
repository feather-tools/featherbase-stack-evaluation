import { t } from 'elysia'

/** Every id in a path or body: a whole number that fits the database's integer. */
export const Id = t.Integer({ minimum: 1, maximum: 2_147_483_647 })
