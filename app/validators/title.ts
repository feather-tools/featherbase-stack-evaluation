import vine from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'

/**
 * Title rules for todos and projects (change 04): 1 to 200 characters after
 * trimming, no line breaks inside, no NUL (PostgreSQL text can't store it).
 * "Characters" are what a person sees (grapheme clusters), so an emoji,
 * even one made of several code points, counts as one.
 */

export const MAX_TITLE_LENGTH = 200

// eslint-disable-next-line no-control-regex -- matching control characters is the point
const LINE_BREAK = /[\n\r\u2028\u2029\u0085\u000B\u000C]/
// eslint-disable-next-line no-control-regex -- matching NUL is the point
const NUL = /\u0000/

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export function characterCount(text: string) {
  return Array.from(segmenter.segment(text)).length
}

function tooLongMessage(length: number) {
  return `Title can't be longer than ${MAX_TITLE_LENGTH} characters (this one has ${length})`
}

/**
 * Why a stored title breaks the rules, or null when it doesn't. Used to list
 * existing todos whose titles need fixing; they are never changed silently.
 */
export function titleProblem(title: string): string | null {
  const trimmed = title.trim()
  if (trimmed === '') return "Title can't be blank"
  if (LINE_BREAK.test(trimmed)) return "Title can't contain line breaks"
  const length = characterCount(trimmed)
  if (length > MAX_TITLE_LENGTH) return tooLongMessage(length)
  return null
}

/**
 * At most 200 characters, counted as a person sees them.
 */
const maxCharacters = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (typeof value !== 'string') return
  const length = characterCount(value)
  if (length > MAX_TITLE_LENGTH) {
    field.report(tooLongMessage(length), 'maxCharacters', field)
  }
})

const noLineBreaks = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (typeof value === 'string' && LINE_BREAK.test(value)) {
    field.report("Title can't contain line breaks", 'noLineBreaks', field)
  }
})

const noNul = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
  if (typeof value === 'string' && NUL.test(value)) {
    field.report("Title contains a character that can't be saved", 'regex', field)
  }
})

/**
 * A title as sent by a person: trimmed, then checked.
 */
export const title = () =>
  vine.string().trim().minLength(1).use(noNul()).use(noLineBreaks()).use(maxCharacters())

export const titleMessages = {
  'title.required': "Title can't be blank",
  'title.minLength': "Title can't be blank",
  'title.string': 'Title must be text',
}
