import vine from '@vinejs/vine'
import type { VineValidator } from '@vinejs/vine'
import type { SchemaTypes } from '@vinejs/vine/types'
import { operations } from '#contract/operations'

/**
 * The OpenAPI 3.1 document, served at GET /api/openapi.json. Every schema in
 * it comes from VineJS's own toJSONSchema(), applied to the same validators
 * the controllers run and the same schemas responses are checked against.
 */

type JsonSchema = Record<string, unknown>

function responseSchema(schema: SchemaTypes): JsonSchema {
  return vine.create(schema).toJSONSchema() as JsonSchema
}

/**
 * Request bodies and queries: VineJS ignores unknown fields rather than
 * rejecting them, so the document says they are allowed.
 */
function requestSchema(validator: VineValidator<any, any>): JsonSchema {
  return describeTitle({ ...(validator.toJSONSchema() as JsonSchema), additionalProperties: true })
}

function queryParameters(validator: VineValidator<any, any>) {
  const schema = validator.toJSONSchema() as {
    properties?: Record<string, JsonSchema>
    required?: string[]
  }
  return Object.entries(schema.properties ?? {}).map(([name, property]) => ({
    name,
    in: 'query',
    required: schema.required?.includes(name) ?? false,
    schema: property,
  }))
}

function idParameter(of: 'todo' | 'project') {
  return {
    name: 'id',
    in: 'path',
    required: true,
    description: `The ${of}'s id. An id that can't exist (not a positive whole number) is a 404.`,
    schema: { type: 'integer', minimum: 1 },
  }
}

const IDEMPOTENCY_KEY_PARAMETER = {
  name: 'Idempotency-Key',
  in: 'header',
  required: false,
  description:
    'A UUID made once for this add and sent again with every retry of it: a retry after a lost reply returns the todo already added instead of adding another.',
  schema: { type: 'string', format: 'uuid' },
}

const TITLE_RULES =
  '1 to 200 characters after trimming whitespace at either end (an emoji counts as one character), with no line breaks and no NUL character.'

/**
 * VineJS can't describe the title rule's character count (a custom rule), so
 * the document states it in words.
 */
function describeTitle(schema: JsonSchema) {
  const properties = schema.properties as Record<string, JsonSchema> | undefined
  if (properties?.title) properties.title = { ...properties.title, description: TITLE_RULES }
  return schema
}

const DESCRIPTION = `The shared todo list's JSON API.

**Signing in.** The API uses the browser's session cookie. Make any request
first (for example \`GET /api/todos\`, even unsigned) to receive two cookies:
the session cookie \`adonis-session\` and \`XSRF-TOKEN\`. Send every cookie
back on each request, and keep the cookies each response sets (signing in
changes the session). Requests that change data (POST, PATCH, DELETE,
signing in included) also need the URL-decoded value of \`XSRF-TOKEN\` in an
\`X-XSRF-TOKEN\` header. Then \`POST /api/signup\` or \`POST /api/session\`.

**Errors.** \`400\` malformed JSON or wrong email/password, \`401\` not signed
in, \`403\` missing CSRF token, \`404\` no such todo or project, \`409\` a
conflict (someone else changed the todo, or the project still has todos),
\`422\` a field is wrong (each error names it), \`500\` a server error (a
generic message; the details are only in the server log), \`503\` the
database is unavailable (nothing was saved; try again). Error bodies never
contain internals.

**Readiness.** \`GET /health/ready\` answers 200 when the database answers
and is fully migrated, 503 otherwise.`

export function openApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {}

  for (const [name, operation] of Object.entries(operations)) {
    const parameters = [
      ...(operation.hasId ? [idParameter(operation.hasId)] : []),
      ...(operation.idempotent ? [IDEMPOTENCY_KEY_PARAMETER] : []),
      ...(operation.query ? queryParameters(operation.query) : []),
    ]

    const responses = Object.fromEntries(
      Object.entries(operation.responses).map(([status, spec]) => [
        status,
        {
          description: spec.description,
          ...(spec.schema
            ? { content: { 'application/json': { schema: responseSchema(spec.schema) } } }
            : {}),
        },
      ])
    )

    /**
     * One requirement object: all the schemes it names are needed together.
     */
    const requirement = {
      ...(operation.signedIn ? { session: [] } : {}),
      ...(operation.changes ? { csrf: [] } : {}),
    }

    paths[operation.path] ??= {}
    paths[operation.path][operation.method] = {
      operationId: name,
      summary: operation.summary,
      ...(parameters.length ? { parameters } : {}),
      ...(operation.body
        ? {
            requestBody: {
              required: true,
              content: { 'application/json': { schema: requestSchema(operation.body) } },
            },
          }
        : {}),
      responses,
      security: Object.keys(requirement).length ? [requirement] : [],
    }
  }

  return {
    openapi: '3.1.0',
    info: { title: 'Todos API', version: '4.0.0', description: DESCRIPTION },
    paths,
    components: {
      securitySchemes: {
        session: {
          type: 'apiKey',
          in: 'cookie',
          name: 'adonis-session',
          description: 'The session cookie, set by any response and renewed by signing in.',
        },
        csrf: {
          type: 'apiKey',
          in: 'header',
          name: 'X-XSRF-TOKEN',
          description: 'The URL-decoded value of the XSRF-TOKEN cookie.',
        },
      },
    },
  }
}
