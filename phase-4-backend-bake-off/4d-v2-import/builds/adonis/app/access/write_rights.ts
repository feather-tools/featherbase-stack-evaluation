/**
 * The one place that says which right each way of writing rows needs:
 * adding a row needs the right to add records, updating one the right to
 * edit records. An import mode needs the rights of the writes it can make.
 */
import type { ImportMode } from '#shared/review'
import type { TableRights } from './rights.js'

/** The rights an import mode needs. */
export function rightsForMode(mode: ImportMode): { add: boolean; edit: boolean } {
  return { add: mode !== 'update', edit: mode !== 'add' }
}

/** Whether these rights allow a mode, or a waiting row's action ('add' or 'update'). */
export function allows(rights: Pick<TableRights, 'add' | 'edit'>, mode: ImportMode) {
  const needs = rightsForMode(mode)
  return (!needs.add || rights.add) && (!needs.edit || rights.edit)
}
