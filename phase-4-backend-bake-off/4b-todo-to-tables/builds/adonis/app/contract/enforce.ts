import vine from '@vinejs/vine'
import { isDeepStrictEqual } from 'node:util'
import type { SchemaTypes } from '@vinejs/vine/types'
import { operations } from '#contract/operations'

/**
 * Checking outgoing bodies against the contract. A body conforms when the
 * schema accepts it as JSON and gives back exactly the same value: VineJS
 * silently drops fields a schema doesn't know, so "the same after
 * validation" is what catches an extra field (say, a leaked password hash).
 */

const compiled = new Map<SchemaTypes, ReturnType<typeof vine.create>>()

function validatorFor(schema: SchemaTypes) {
  let validator = compiled.get(schema)
  if (!validator) {
    validator = vine.create(schema)
    compiled.set(schema, validator)
  }
  return validator
}

export async function conforms(schema: SchemaTypes, body: unknown) {
  const json = body === undefined ? undefined : JSON.parse(JSON.stringify(body))
  try {
    const checked = await validatorFor(schema).validate(json)
    return isDeepStrictEqual(checked, json)
  } catch {
    return false
  }
}

/**
 * Why a success response of an operation breaks the contract, or null when
 * it doesn't.
 */
export async function successViolation(
  routeName: string | undefined,
  status: number,
  body: unknown
) {
  const operation = routeName ? operations[routeName] : undefined
  if (!operation) return `route ${routeName} is not in the contract`

  const spec = operation.responses[status]
  if (!spec) return `${routeName} doesn't declare status ${status}`
  if (!spec.schema)
    return body === undefined || body === null || body === ''
      ? null
      : `${routeName} ${status} must have no body`
  return (await conforms(spec.schema, body))
    ? null
    : `${routeName} ${status} body doesn't match its schema`
}

export const SERVER_ERROR_BODY = { errors: [{ message: 'Internal server error' }] }
