// One mapping from every error to a response (design.md §2.9). Domain errors carry the person's
// sentence; validation errors get a readable one; anything else is a generic 500 that never
// includes SQL, parameters or a stack (checkpoint 1, F2 and F10).

export const INTERNAL = 'Something went wrong on our side. Nothing was changed; try again.'

const FRIENDLY: [RegExp, string][] = [
  [/^Expected integer/i, 'must be a whole number'],
  [/^Expected number/i, 'must be a number'],
  [/^Expected string/i, 'must be text'],
  [/^Expected boolean/i, 'must be true or false'],
  [/^Expected union value/i, "isn't one of the allowed values"],
  [/^Expected required property/i, 'is missing'],
  [/^Expected (integer|number) to be less or equal to/i, 'is too large'],
  [/^Expected (integer|number) to be greater or equal to/i, 'is too small'],
  [/^Expected string length less or equal to/i, 'is too long'],
  [/^Expected string length greater or equal to/i, 'is too short'],
  [/^Expected kind 'File'/i, 'must be a file'],
]

type Schema = { type?: string; anyOf?: Schema[] }

/** What a schema expects, in words: Elysia's t.Integer is a union of an integer and a numeric string. */
function expected(schema?: Schema): string | undefined {
  const types = new Set([schema?.type, ...(schema?.anyOf ?? []).map((s) => s.type)])
  if (types.has('integer')) return 'must be a whole number'
  if (types.has('number')) return 'must be a number'
  if (types.size === 1 && types.has('string')) return 'must be text'
  if (types.has('boolean')) return 'must be true or false'
}

export function validationMessage(error: { valueError?: { path: string; message: string; schema?: unknown } }): string {
  const first = error.valueError
  if (!first) return 'Check the request.'
  const path = first.path.replace(/^\//, '').replace(/\//g, '.') || 'the request'
  const said = (/^Expected union value/i.test(first.message) ? expected(first.schema as Schema) : undefined)
    ?? FRIENDLY.find(([re]) => re.test(first.message))?.[1] ?? first.message.charAt(0).toLowerCase() + first.message.slice(1)
  return `Check the request: ${path} ${said}.`
}
