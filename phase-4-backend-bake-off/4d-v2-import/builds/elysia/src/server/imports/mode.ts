// Add every row, Update matching rows, or Add or update rows: which are offered and which is chosen.
import type { Rights } from '../access'
import type { TableDesign } from '../designs'
import { PlanRefused, type ImportChoices } from './choices'

export type Mode = 'add' | 'update' | 'add-or-update'
export type ModeView = {
  chosen: Mode
  offered: Mode[]
  matchColumnId: number | null
  needsMatchColumn: boolean
  matchOptions: { id: number; name: string }[]
  why: string
}
export const NEW_TABLE_MODE: ModeView = { chosen: 'add', offered: ['add'], matchColumnId: null, needsMatchColumn: false, matchOptions: [], why: 'A new table: every row is added.' }

/**
 * Add every row, Update matching rows, or both (Add or update rows). Offered by my rights (Who can
 * import) and by whether anything can be matched: the key column, or a unique column I choose.
 */
export function resolveMode(choices: ImportChoices, design: TableDesign, rights: Rights): ModeView {
  const key = design.columns.find((c) => c.id === design.keyColumnId)
  const uniques = design.columns.filter((c) => c.unique)
  const offered: Mode[] = []
  if (rights.add) offered.push('add')
  if (rights.edit && uniques.length) offered.push('update')
  if (rights.add && rights.edit && uniques.length) offered.push('add-or-update')
  if (!offered.length) throw new PlanRefused(`Nothing in ${design.name} can be matched, and you can't add records to it.`)
  const fallback: Mode = key && offered.includes('update') ? 'update' : offered[0]
  const chosen = choices.mode ?? fallback
  if (!offered.includes(chosen)) throw new PlanRefused("That way of importing isn't offered for this table.")
  const matchColumnId = chosen === 'add' ? null : choices.matchColumnId ?? key?.id ?? null
  if (matchColumnId !== null && !uniques.some((c) => c.id === matchColumnId)) throw new PlanRefused('Rows can match only on the key column or a unique column.')
  const why = choices.mode ? 'Chosen by you.' : key && chosen === 'update' ? `Chosen because ${key.name} is the key column.`
    : offered.length === 1 ? 'The only way offered.' : 'Chosen because the table has no key column.'
  return {
    chosen, offered, matchColumnId, why,
    needsMatchColumn: chosen !== 'add' && matchColumnId === null,
    matchOptions: uniques.map((c) => ({ id: c.id, name: c.name })),
  }
}
