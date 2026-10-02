import type { Reader } from './reader.js'
import { misfit } from '../types.js'
import { parseFormat } from '../number_format.js'

const YES = new Set(['yes', 'y', '1', 'true'])
const NO = new Set(['no', 'n', '0', 'false'])

/** Yes/No: an Excel TRUE/FALSE cell, or Yes/No/Y/N/1/0/true/false in any letter case. */
export const yesNo: Reader = {
  read(cell) {
    if (cell.kind === 'boolean') return { fits: true, value: cell.value }
    let word: string | null = null
    if (cell.kind === 'text') word = cell.text.trim().toLowerCase()
    if (cell.kind === 'number' && parseFormat(cell.format).kind !== 'date') {
      word = String(cell.value)
    }
    if (word !== null && YES.has(word)) return { fits: true, value: true }
    if (word !== null && NO.has(word)) return { fits: true, value: false }
    return misfit('not_yes_no')
  },
}
