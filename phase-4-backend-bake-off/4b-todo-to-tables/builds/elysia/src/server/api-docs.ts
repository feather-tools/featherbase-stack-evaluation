import { openapi } from '@elysiajs/openapi'
import { Elysia } from 'elysia'

const specPath = '/openapi/json'

type Json = unknown
type JsonObject = Record<string, Json>
const isObject = (value: Json): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value)

// What @elysiajs/openapi 1.4.16 generates that OpenAPI 3.1 forbids. The plugin
// has no option for any of these, so the served document is repaired here:
// - `.model()` stamps `$id: "#/components/schemas/Todo"` on each model, and on
//   every copy nested in other schemas; JSON Schema 2020-12 forbids a fragment
//   in `$id` (and an `$id` would re-base the refs inside it). Removed.
// - `t.Ref('Todo')` nested in `t.Array` stays a bare `$ref: "Todo"`, which
//   resolves to nothing; the plugin only expands refs at the top of a
//   response. Expanded to `#/components/schemas/Todo`. (Writing the full
//   pointer in `t.Ref` fixes the document but loses Eden's types.)
// - Nullable fields also get OpenAPI 3.0's `nullable: true` beside 3.1's
//   `type: [..., "null"]`. Removed.
// - A `t.Void()` response (204) becomes `content: { type: "void" }`, which isn't
//   a media-type map. A response with no body has no `content`.
const repairSchema = (value: Json, components: Set<string>): Json => {
	if (Array.isArray(value)) return value.map((item) => repairSchema(item, components))
	if (!isObject(value)) return value
	const repaired: JsonObject = {}
	for (const [key, child] of Object.entries(value)) {
		if (key === '$id' || key === 'nullable') continue
		if (key === '$ref' && typeof child === 'string' && components.has(child)) {
			repaired.$ref = `#/components/schemas/${child}`
		} else if (key === 'properties' && isObject(child)) {
			// A map of names to schemas: a property may be called `nullable`.
			repaired.properties = Object.fromEntries(
				Object.entries(child).map(([name, schema]) => [name, repairSchema(schema, components)])
			)
		} else {
			repaired[key] = repairSchema(child, components)
		}
	}
	return repaired
}

const dropBodilessContent = (paths: JsonObject) => {
	for (const operations of Object.values(paths).filter(isObject))
		for (const operation of Object.values(operations).filter(isObject))
			for (const response of Object.values(isObject(operation.responses) ? operation.responses : {}).filter(isObject))
				if (isObject(response.content) && typeof response.content.type === 'string') delete response.content
}

export const repairDocument = (document: JsonObject): JsonObject => {
	const schemas = isObject(document.components) && isObject(document.components.schemas) ? document.components.schemas : {}
	const repaired = repairSchema(document, new Set(Object.keys(schemas))) as JsonObject
	if (isObject(repaired.paths)) dropBodilessContent(repaired.paths)
	return repaired
}

// Paths and component schemas generated outside Elysia's routes: each table's
// record API (change 07), whose routes are generic.
export type ExtraDocument = () => Promise<{ paths: JsonObject; schemas: JsonObject }>

const withExtra = (document: JsonObject, extra: { paths: JsonObject; schemas: JsonObject }): JsonObject => {
	const components = isObject(document.components) ? document.components : {}
	const schemas = isObject(components.schemas) ? components.schemas : {}
	return {
		...document,
		paths: { ...(isObject(document.paths) ? document.paths : {}), ...extra.paths },
		components: { ...components, schemas: { ...schemas, ...extra.schemas } }
	}
}

// The published contract: /api/openapi/json, browsable at /api/openapi.
export const apiDocs = (extra?: ExtraDocument) =>
	new Elysia({ name: 'api-docs' })
		// Local: runs only for the plugin's own routes. The plugin caches its
		// document, so the repair returns a copy rather than changing it.
		.onAfterHandle(async ({ path, responseValue }) => {
			if (!path.endsWith(specPath) || !isObject(responseValue)) return
			if (!extra) return repairDocument(responseValue)
		try {
			return repairDocument(withExtra(responseValue, await extra()))
		} catch (error) {
			// The rest of the API is still described; say plainly what is missing.
			console.error('API document without table APIs:', error instanceof Error ? (error.cause ?? error).toString() : error)
			const info = isObject(responseValue.info) ? responseValue.info : {}
			return repairDocument({
				...responseValue,
				info: { ...info, description: `${String(info.description ?? '')}\n\nThe tables' own APIs are missing from this copy: the database could not be read.` }
			})
		}
		})
		.use(
			openapi({
				path: '/openapi',
				specPath,
				// Only the API. In production the built UI is served from the same
				// server, and its routes ("" and "/*") would otherwise be listed as operations.
				exclude: { paths: [/^(?!\/api\/)/] },
				documentation: {
					info: {
						title: 'Todos API',
						version: '3.0.0',
						description:
							'A shared todo list. Sign up or sign in first: the server sets a `session` cookie that every todo operation needs. Every error body is `{"error": "…"}`: 400 malformed JSON, 401 not signed in, 404 no such todo or project, 409 email taken or a competing change or a project that still has todos, 422 bad input, 500 server error, 503 database unavailable (nothing was saved; try again).'
					},
					components: {
						securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'session' } }
					}
				}
			})
		)
