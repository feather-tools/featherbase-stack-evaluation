import { describe, expect, test } from 'bun:test'
import { createApp } from '../../src/server/app'
import { parseExactJson } from '../../src/server/tables/exact-json'

// Change 07: request bodies are read without rounding their numbers.

describe('Rules at a glance: never lose or silently change a value', () => {
	test('Rules at a glance — a number literal with more than 15 significant digits, or an exponent, is kept as its text', () => {
		expect(parseExactJson('{"a":9007199254740991,"b":0.1,"c":-12345678901234567.5,"d":[1e3,123456789012345678e-2]}')).toEqual({
			a: '9007199254740991',
			b: 0.1,
			c: '-12345678901234567.5',
			// An exponent is written out exactly by the column's type (1e-400 would otherwise be 0).
			d: ['1e3', '123456789012345678e-2']
		})
		// Digits inside strings, escaped quotes included, are left alone.
		expect(parseExactJson('{"t":"9007199254740991 \\" 12345678901234567","n":123456789012345}')).toEqual({ t: '9007199254740991 " 12345678901234567', n: 123456789012345 })
		// Leading zeros aren't significant; trailing ones in a whole number are counted (as for text).
		expect(parseExactJson('[0.000123456789012345, 100000000000000000000]')).toEqual([0.000123456789012345, '100000000000000000000'])
		expect(() => parseExactJson('{"a":')).toThrow()
		// F12: a plain literal that underflows keeps its digits (JSON.parse would make it 0).
		const tiny = `0.${'0'.repeat(330)}1`
		expect(parseExactJson(`[${tiny}, -${tiny}, 0.000, 1e-300]`)).toEqual([tiny, `-${tiny}`, 0, '1e-300'])
	})

	test('Technical — a table route still answers 400 to malformed JSON or a body that is not JSON', async () => {
		const app = createApp({} as never)
		const post = (body: string, type: string) =>
			app.handle(new Request('http://localhost/api/tables', { method: 'POST', headers: { 'content-type': type }, body })).then((response) => response.status)
		// The body is read before sign-in is checked, as on every other route.
		expect([await post('{"a":', 'application/json'), await post('hi', 'text/plain')]).toEqual([400, 400])
	})
})
