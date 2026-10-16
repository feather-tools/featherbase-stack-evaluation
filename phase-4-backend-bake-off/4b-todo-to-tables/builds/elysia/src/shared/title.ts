// The title rule for todos and projects, shared by the server (validation, and
// flagging existing titles) and the browser.

export const MAX_TITLE_LENGTH = 200

// Unicode White_Space, which String.prototype.trim doesn't match exactly.
const edgeWhitespace = /^\p{White_Space}+|\p{White_Space}+$/gu
// LF, VT, FF, CR, NEL, LINE SEPARATOR, PARAGRAPH SEPARATOR.
const lineBreak = /[\n\v\f\r\u0085\u2028\u2029]/u

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export const trimTitle = (text: string) => text.replace(edgeWhitespace, '')

// Characters as people see them: an emoji made of several code points is one.
export const characterCount = (text: string) => {
	let count = 0
	for (const _ of segmenter.segment(text)) count++
	return count
}

// Why a title breaks the rule, or null when it's fine.
export const titleProblem = (text: string, noun = 'Title'): string | null => {
	const trimmed = trimTitle(text)
	if (trimmed.includes('\0')) return `${noun} can't be saved: it contains a character that isn't allowed`
	if (!trimmed) return `${noun} can't be blank`
	if (lineBreak.test(trimmed)) return `${noun} can't contain line breaks`
	const length = characterCount(trimmed)
	if (length > MAX_TITLE_LENGTH) return `${noun} is too long: ${length} characters, at most ${MAX_TITLE_LENGTH}`
	return null
}
