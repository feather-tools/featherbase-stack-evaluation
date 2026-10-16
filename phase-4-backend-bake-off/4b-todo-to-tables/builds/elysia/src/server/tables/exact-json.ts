import { ParseError } from 'elysia'
import { significantDigits } from '../../shared/field-types'

export const notAnObject = "The request body, and its values, must be JSON objects"
export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// JSON exactly as it was sent. JSON.parse turns every number literal into a
// JavaScript number, which keeps about 15 significant digits: 9007199254740991
// would arrive as 9007199254740990 and be saved changed. A literal with more
// digits, or an exponent (1e-400 would arrive as 0), is kept as its text
// instead, so the column's type decides: a value it holds exactly is saved,
// anything else is refused (never rounded).
const numberLiteral = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y

export const parseExactJson = (text: string): unknown => {
	let out = ''
	let copied = 0
	let at = 0
	while (at < text.length) {
		const char = text[at]
		if (char === '"') {
			// Skip the string, escapes included.
			at++
			while (at < text.length && text[at] !== '"') at += text[at] === '\\' ? 2 : 1
			at++
			continue
		}
		if (char === '-' || (char >= '0' && char <= '9')) {
			numberLiteral.lastIndex = at
			const literal = numberLiteral.exec(text)?.[0]
			if (literal) {
				// Also any literal with a non-zero digit that a JavaScript number would
				// make 0 or lose digits of (below the smallest normal number).
				const value = Number(literal)
				if (/[eE]/.test(literal) || significantDigits(literal) > 15 || (/[1-9]/.test(literal) && Math.abs(value) < 2.2250738585072014e-308)) {
					out += text.slice(copied, at) + JSON.stringify(literal)
					copied = at + literal.length
				}
				at += literal.length
				continue
			}
		}
		at++
	}
	return JSON.parse(copied ? out + text.slice(copied) : text)
}

// An Elysia body parser: JSON only, read exactly.
export const exactJson = async ({ request, contentType }: { request: Request; contentType: string }) => {
	if (!contentType.toLowerCase().startsWith('application/json')) throw new ParseError()
	const text = await request.text()
	try {
		return parseExactJson(text)
	} catch {
		throw new ParseError()
	}
}
