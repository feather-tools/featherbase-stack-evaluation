import { TableGrantSchema } from '#database/schema'

/** One person's rights on one table (Q1): view, add, edit, change columns, own. */
export default class TableGrant extends TableGrantSchema {}

/** The role presets (design.md §8). */
export const ROLE_PRESETS = {
  viewer: { canView: true, canAdd: false, canEdit: false, canChangeColumns: false, isOwner: false },
  editor: { canView: true, canAdd: true, canEdit: true, canChangeColumns: false, isOwner: false },
  column_changer: {
    canView: true,
    canAdd: true,
    canEdit: true,
    canChangeColumns: true,
    isOwner: false,
  },
  owner: { canView: true, canAdd: true, canEdit: true, canChangeColumns: true, isOwner: true },
} as const
export type RolePreset = keyof typeof ROLE_PRESETS
