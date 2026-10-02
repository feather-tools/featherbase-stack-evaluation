import type { Reader } from './reader.js'
import { blank, misfit } from '../types.js'

/** The text Excel shows for a cell: its own text, the formatted number ("00042"), TRUE/FALSE, the error; null when empty. */
export function shownText(cell: Parameters<Reader['read']>[0]): string | null {
  if (cell.kind === 'text') return cell.text
  if (cell.kind === 'number') return cell.shown
  if (cell.kind === 'boolean') return cell.value ? 'TRUE' : 'FALSE'
  if (cell.kind === 'error') return cell.shown
  return null
}

/** Text: spaces around the value are trimmed unless I keep them; at most 255 characters. */
export const text: Reader = {
  read(cell, _column, reading) {
    const raw = cell.kind === 'error' ? null : shownText(cell)
    if (raw === null) return blank
    const keep = reading.keepAsWritten.includes('spaces')
    const value = keep ? raw : raw.trim()
    if (value.trim() === '') return blank
    if (value.length > 255) return misfit('too_long')
    return value !== raw ? { fits: true, value, tidied: 'trimmed' } : { fits: true, value }
  },
}

/** Long text: stored exactly as it is, spaces and line breaks included. */
export const longText: Reader = {
  read(cell) {
    const raw = cell.kind === 'error' ? null : shownText(cell)
    if (raw === null || raw === '') return blank
    return { fits: true, value: raw }
  },
}
