import { ParseError } from 'elysia'
import { significantDigits } from '../../shared/field-types'

// JSON exactly as it was sent. JSON.parse turns every number literal into a
// JavaScript number, which keeps about 15 significant digits: 9007199254740991
// would arrive as 9007199254740990 and be saved changed. A literal with more
// digits is kept as its text instead, so the column's type decides: a whole
// number that fits is saved exactly, and anything else is refused (never rounded).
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
				if (significantDigits(literal.replace(/[eE].*$/, '')) > 15) {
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
