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
  return { ...(validator.toJSONSchema() as JsonSchema), additionalProperties: true }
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

const ID_PARAMETER = {
  name: 'id',
  in: 'path',
  required: true,
  description: "The todo's id. An id that can't exist (not a positive whole number) is a 404.",
  schema: { type: 'integer', minimum: 1 },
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
in, \`403\` missing CSRF token, \`404\` no such todo, \`422\` a field is
wrong (each error names it), \`500\` a server error (a generic message; the
details are only in the server log). Error bodies never contain internals.`

export function openApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {}

  for (const [name, operation] of Object.entries(operations)) {
    const parameters = [
      ...(operation.hasId ? [ID_PARAMETER] : []),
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
    info: { title: 'Todos API', version: '3.0.0', description: DESCRIPTION },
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
