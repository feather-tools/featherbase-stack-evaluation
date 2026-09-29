import { operatorLabels, registry } from '../../shared/field-types'
import type { Db } from '../db'
import { listTables, type TableMeta } from './meta'

// Each table's record API in the published document (change 07). The routes
// are generic (/api/data/:schema/:table), so their per-table description is
// built here from the same metadata and type registry, on every request for
// the document: it follows every schema change at once.

type Json = Record<string, unknown>

const pascal = (name: string) =>
	name
		.split(/[^a-zA-Z0-9]+/)
		.filter(Boolean)
		.map((part) => part[0].toUpperCase() + part.slice(1))
		.join('')

const errorResponse = (description: string) => ({
	description,
	content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } }
})
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const valuesSchema = (table: TableMeta, { writable, requireRequired }: { writable: boolean; requireRequired: boolean }): Json => {
	const columns = table.columns.filter((column) => !writable || !registry[column.type].formOnly)
	return {
		type: 'object',
		additionalProperties: false,
		properties: Object.fromEntries(
			columns.map((column) => [
				column.dbName,
				{
					...registry[column.type].jsonSchema(column.settings),
					title: column.name,
					description: [
						`${registry[column.type].label}${column.required ? ', required' : ''}${column.unique ? ', unique' : ''}.`,
						column.type === 'link' ? 'Send the linked record’s id (or its title).' : '',
						column.description ?? ''
					]
						.filter(Boolean)
						.join(' ')
				}
			])
		),
		...(requireRequired ? { required: columns.filter((column) => column.required && !registry[column.type].formOnly).map((column) => column.dbName) } : {})
	}
}

export const tableDocuments = (tables: TableMeta[]) => {
	const paths: Json = {}
	const schemas: Json = {}
	for (const table of tables) {
		const name = `${pascal(table.module.schemaName)}${pascal(table.dbName)}`
		const label = `${table.name} (${table.module.name})`
		const tag = `${table.module.name}: ${table.name}`
		schemas[`${name}Values`] = valuesSchema(table, { writable: false, requireRequired: false })
		schemas[`${name}Input`] = valuesSchema(table, { writable: true, requireRequired: true })
		schemas[`${name}Changes`] = valuesSchema(table, { writable: true, requireRequired: false })
		schemas[name] = {
			type: 'object',
			description: `A record of ${label}`,
			required: ['id', 'version', 'title', 'createdAt', 'createdBy', 'modifiedAt', 'modifiedBy', 'values', 'flagged', 'links'],
			properties: {
				id: { type: 'integer' },
				version: { type: 'integer', description: 'Send it back when changing the record: a stale one is refused with 409' },
				title: { type: ['string', 'null'], description: 'The record’s title column, as shown' },
				createdAt: { type: 'string', format: 'date-time' },
				createdBy: { type: ['object', 'null'], properties: { id: { type: 'integer' }, email: { type: 'string' } } },
				modifiedAt: { type: 'string', format: 'date-time' },
				modifiedBy: { type: ['object', 'null'], properties: { id: { type: 'integer' }, email: { type: 'string' } } },
				values: ref(`${name}Values`),
				flagged: { type: 'object', additionalProperties: { type: 'string' }, description: 'Values kept as typed that don’t fit their column, by column' },
				links: { type: 'object', additionalProperties: { type: 'string' }, description: 'Titles of linked records, by column' }
			}
		}
		const flaggedBody = {
			type: 'object',
			additionalProperties: { type: ['string', 'null'] },
			description: 'Values to keep as typed although they don’t fit their column (they are flagged, not dropped)'
		}
		const filterHelp = table.columns
			.filter((column) => registry[column.type].operators.length)
			.map((column) => `${column.dbName}: ${registry[column.type].operators.map((op) => `${op} (${operatorLabels[op]})`).join(', ')}`)
			.join('; ')
		const base = `/api/data/${table.module.schemaName}/${table.dbName}`
		const security = [{ session: [] }]
		paths[base] = {
			get: {
				tags: [tag],
				summary: `List ${label}`,
				operationId: `list${name}`,
				security,
				parameters: [
					{
						name: 'filter',
						in: 'query',
						required: false,
						description: `JSON: [{"column", "op", "value"}], all must match. Operators by column — ${filterHelp}`,
						schema: { type: 'string' }
					},
					{ name: 'sort', in: 'query', required: false, description: 'JSON: [{"column", "direction": "asc"|"desc"}] (also id, createdAt, modifiedAt)', schema: { type: 'string' } },
					{ name: 'q', in: 'query', required: false, description: 'Search every column', schema: { type: 'string' } },
					{
						name: 'timeZone',
						in: 'query',
						required: false,
						description: 'Your time zone (an IANA name such as Asia/Kolkata): which day "is" means for a date and time, and the zone of a date and time written without one. UTC if absent.',
						schema: { type: 'string', examples: ['Asia/Kolkata'] }
					},
					{ name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 5000, default: 100 } },
					{ name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0, default: 0 } }
				],
				responses: {
					'200': {
						description: 'The matching records and how many there are',
						content: {
							'application/json': {
								schema: { type: 'object', required: ['records', 'total'], properties: { records: { type: 'array', items: ref(name) }, total: { type: 'integer' } } }
							}
						}
					},
					'401': errorResponse('Not signed in'),
					'422': errorResponse('A filter or sort that doesn’t fit the table'),
					'503': errorResponse('Database unavailable')
				}
			},
			post: {
				tags: [tag],
				summary: `Add a record to ${label}`,
				operationId: `add${name}`,
				security,
				requestBody: {
					required: true,
					content: {
						'application/json': {
							schema: {
								type: 'object',
								required: ['values'],
								properties: {
									values: ref(`${name}Input`),
									flagged: flaggedBody,
									requestId: { type: 'string', format: 'uuid', description: 'Chosen once per add; a retry returns the same record (200)' }
								}
							}
						}
					}
				},
				responses: {
					'201': { description: 'The new record', content: { 'application/json': { schema: ref(name) } } },
					'200': { description: 'Already added with this requestId', content: { 'application/json': { schema: ref(name) } } },
					'400': errorResponse('Malformed JSON'),
					'401': errorResponse('Not signed in'),
					'422': errorResponse('A value that doesn’t fit its column, a missing required value, or a duplicate unique value'),
					'503': errorResponse('Database unavailable')
				}
			}
		}
		const idParameter = { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }
		paths[`${base}/{id}`] = {
			get: {
				tags: [tag],
				summary: `A record of ${label}`,
				operationId: `get${name}`,
				security,
				parameters: [idParameter],
				responses: {
					'200': { description: 'The record', content: { 'application/json': { schema: ref(name) } } },
					'401': errorResponse('Not signed in'),
					'404': errorResponse('No such record'),
					'422': errorResponse('Not a record id')
				}
			},
			patch: {
				tags: [tag],
				summary: `Change a record of ${label}`,
				operationId: `change${name}`,
				security,
				parameters: [idParameter],
				requestBody: {
					required: true,
					content: {
						'application/json': {
							schema: {
								type: 'object',
								properties: { values: ref(`${name}Changes`), flagged: flaggedBody, version: { type: 'integer', minimum: 1, description: 'The version you loaded' } }
							}
						}
					}
				},
				responses: {
					'200': { description: 'The changed record', content: { 'application/json': { schema: ref(name) } } },
					'400': errorResponse('Malformed JSON'),
					'401': errorResponse('Not signed in'),
					'404': errorResponse('No such record'),
					'409': {
						description: 'Someone else changed it since that version; `current` is the record as it is now',
						content: {
							'application/json': {
								schema: { type: 'object', required: ['error', 'current'], properties: { error: { type: 'string' }, current: ref(name) } }
							}
						}
					},
					'422': errorResponse('A value that doesn’t fit its column'),
					'503': errorResponse('Database unavailable')
				}
			},
			delete: {
				tags: [tag],
				summary: `Delete a record of ${label}`,
				operationId: `delete${name}`,
				security,
				parameters: [idParameter],
				responses: {
					'204': { description: 'Deleted' },
					'401': errorResponse('Not signed in'),
					'404': errorResponse('No such record'),
					'409': errorResponse('Records in another table link to it'),
					'503': errorResponse('Database unavailable')
				}
			}
		}
	}
	return { paths, schemas }
}

export const tableDocumentsFrom = (db: Db) => async () => tableDocuments(await listTables(db))
