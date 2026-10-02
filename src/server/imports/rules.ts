// Who may do what with an import, written once: the history lines' flags and the actions themselves
// both ask these, so a line never offers what the action would refuse (F31).
import type { Actor, Rights } from '../access'

type Ran = { createdBy: string }

/** Undo: the person who ran it, the table's owner, or an admin (5b). */
export const mayUndo = (actor: Actor, imp: Ran, tableOwnerId: string | null | undefined) =>
  actor.isAdmin || imp.createdBy === actor.id || (tableOwnerId != null && tableOwnerId === actor.id)

/** Download the original file: people who can edit the table (Q2), or an admin. */
export const mayDownload = (actor: Actor, rights: Pick<Rights, 'edit'> | null) => actor.isAdmin || Boolean(rights?.edit)

/** Run again: the person who ran it, or an admin. */
export const mayRunAgain = (actor: Pick<Actor, 'id' | 'isAdmin'>, imp: Ran) => actor.isAdmin || imp.createdBy === actor.id
