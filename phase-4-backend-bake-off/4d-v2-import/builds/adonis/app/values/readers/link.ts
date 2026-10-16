import type { Reader } from './reader.js'
import { misfit } from '../types.js'
import type { SourceCell } from '#shared/types'

function textOf(cell: SourceCell): string | null {
  if (cell.kind === 'text') return cell.text
  if (cell.kind === 'number') return cell.shown
  return null
}

/**
 * Link: a value matches a record of the linked table by its key column, then
 * by its display column, ignoring letter case; never by the record's
 * internal number. Two matches don't fit.
 */
export const link: Reader = {
  read(cell, _column, _reading, links) {
    const table = links?.tableName ?? 'the linked table'
    const text = textOf(cell)?.trim().toLowerCase()
    if (!text || !links) return misfit('link_no_match', { table })
    for (const index of [links.byKey, links.byDisplay]) {
      const ids = index?.get(text)
      if (ids?.length === 1) return { fits: true, value: ids[0] }
      if (ids && ids.length > 1) return misfit('link_many_matches', { table })
    }
    return misfit('link_no_match', { table })
  },
}
