// One mapping from every error to a response (design.md §2.9). Domain errors carry the person's
// sentence; validation errors get a readable one; anything else is a generic 500 that never
// includes SQL, parameters or a stack (checkpoint 1, F2 and F10).

export const INTERNAL = 'Something went wrong on our side. Nothing was changed; try again.'

const FRIENDLY: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
  [/^Expected (?:integer|number) to be greater or equal to (-?[\d.]+)/i, (m) => `must be at least ${m[1]}`],
  [/^Expected (?:integer|number) to be less or equal to (-?[\d.]+)/i, (m) => `must be at most ${m[1]}`],
  [/^Expected kind 'UnionEnum'/i, "isn't one of the allowed values"],
  [/^Expected string length less or equal to/i, 'is too long'],
  [/^Expected string length greater or equal to/i, 'is too short'],
  [/^Expected integer/i, 'must be a whole number'],
  [/^Expected number/i, 'must be a number'],
  [/^Expected string/i, 'must be text'],
  [/^Expected boolean/i, 'must be true or false'],
  [/^Expected union value/i, "isn't one of the allowed values"],
  [/^Expected required property/i, 'is missing'],
  [/^Expected (integer|number) to be less or equal to/i, 'is too large'],
  [/^Expected (integer|number) to be greater or equal to/i, 'is too small'],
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

type Where = { params?: Record<string, string | undefined>; query?: Record<string, string | undefined> }

/** Read a property of Elysia's error that may be a getter that throws (its `value` does, on a listening server). */
function safely<T>(read: () => T): T | undefined {
  try {
    return read()
  } catch {
    return undefined
  }
}

/** A readable sentence for a validation error. Never throws: anything unexpected gives the plain sentence. */
export function validationMessage(error: { valueError?: ValueError; value?: unknown }, where: Where = {}): string {
  try {
    return describe(error, where)
  } catch {
    return CHECK_THE_REQUEST
  }
}

export const CHECK_THE_REQUEST = 'Check the request.'

type ValueError = { path: string; message: string; schema?: unknown; value?: unknown }

function describe(error: { valueError?: ValueError; value?: unknown }, where: Where): string {
  const first = safely(() => error.valueError)
  if (!first?.message) return CHECK_THE_REQUEST
  // a path or query value Elysia coerced may be reported without its name: find it by the value that
  // failed, or by the one value that isn't a whole number. Only plain values are compared: the error's
  // own `value` can be an object whose conversion to text throws
  const raw = first.value !== undefined ? first.value : safely(() => error.value)
  const value = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : undefined
  const given = Object.entries({ ...where.params, ...where.query }).filter(([, v]) => v !== undefined)
  let named = value === undefined ? [] : given.filter(([, v]) => v === value).map(([k]) => k)
  if (!named.length && /^Expected (integer|number|union value)/i.test(first.message)) named = given.filter(([, v]) => !/^-?\d+$/.test(v!)).map(([k]) => k)
  const path = first.path.replace(/^\//, '').replace(/\//g, '.') || (named.length === 1 ? named[0] : named.length ? `one of ${named.join(', ')}` : 'the request')
  const friendly = FRIENDLY.map(([re, say]) => [first.message.match(re), say] as const).find(([m]) => m)
  const said = (/^Expected union value/i.test(first.message) ? expected(first.schema as Schema) : undefined)
    ?? (friendly ? (typeof friendly[1] === 'function' ? friendly[1](friendly[0]!) : friendly[1]) : undefined)
    ?? first.message.charAt(0).toLowerCase() + first.message.slice(1)
  return `Check the request: ${path} ${said}.`
}
