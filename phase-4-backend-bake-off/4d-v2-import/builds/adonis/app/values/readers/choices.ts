import type { Reader } from './reader.js'
import { misfit, type ColumnReading, type ColumnShape } from '../types.js'
import type { SourceCell } from '#shared/types'

function textOf(cell: SourceCell): string | null {
  if (cell.kind === 'text') return cell.text
  if (cell.kind === 'number') return cell.shown
  if (cell.kind === 'boolean') return cell.value ? 'TRUE' : 'FALSE'
  return null
}

function optionsOf(column: ColumnShape, reading: ColumnReading): string[] {
  return reading.options ?? column.options ?? []
}

/** The option a written value names, ignoring letter case; the option's own spelling. */
function match(value: string, options: string[]): string | undefined {
  const exact = options.find((o) => o === value)
  if (exact !== undefined) return exact
  const lower = value.toLowerCase()
  return options.find((o) => o.toLowerCase() === lower)
}

/** Parts of a Multiple choice cell: separated by commas, trimmed. */
export function choiceParts(text: string): string[] {
  return text
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '')
}

export const singleChoice: Reader = {
  read(cell, column, reading) {
    const text = textOf(cell)?.trim()
    const option = text ? match(text, optionsOf(column, reading)) : undefined
    return option === undefined ? misfit('not_option') : { fits: true, value: option }
  },
}

export const multipleChoice: Reader = {
  read(cell, column, reading) {
    const text = textOf(cell)
    if (text === null) return misfit('not_option')
    const options = optionsOf(column, reading)
    const chosen: string[] = []
    for (const part of choiceParts(text)) {
      const option = match(part, options)
      if (option === undefined) return misfit('not_option')
      if (!chosen.includes(option)) chosen.push(option)
    }
    return chosen.length ? { fits: true, value: chosen } : misfit('not_option')
  },
}
