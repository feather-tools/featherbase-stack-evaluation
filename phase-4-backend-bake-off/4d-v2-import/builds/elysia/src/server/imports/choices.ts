// Every choice the wizard can make; every field optional (design.md §2.6). plan() fills the
// missing ones with the spec's defaults and returns them resolved.
import { t } from 'elysia'
import { COLUMN_TYPES } from '../../shared/types'

const Id = t.Integer({ minimum: 1, maximum: 2_147_483_647 })

const Settings = t.Object({
  decimals: t.Optional(t.Union([t.Integer({ minimum: 0, maximum: 10 }), t.Null()])),
  currency: t.Optional(t.String({ minLength: 3, maxLength: 3 })),
  timeShownTo: t.Optional(t.Union([t.Literal('minutes'), t.Literal('seconds'), t.Literal('milliseconds')])),
  dateShownAs: t.Optional(t.Union([t.Literal('day/month'), t.Literal('month/day'), t.Literal('year/month/day')])),
  linkTableId: t.Optional(Id),
  options: t.Optional(t.Array(t.String())),
})

const Reading = t.Object({
  keepSpaces: t.Optional(t.Boolean()),
  timeZone: t.Optional(t.String()),
  dateOrder: t.Optional(t.Union([t.Literal('day/month'), t.Literal('month/day')])),
  phoneCountry: t.Optional(t.String()),
  percentReading: t.Optional(t.Union([t.Literal('percentages'), t.Literal('fractions')])),
  keepLinks: t.Optional(t.Boolean()),
  keepPhones: t.Optional(t.Boolean()),
  keepSpellingsApart: t.Optional(t.Boolean()),
})

export const ColumnChoice = t.Object({
  skip: t.Optional(t.Boolean()),
  /** for an existing table: go into a column, skip, or add as a new column */
  action: t.Optional(t.Union([t.Literal('map'), t.Literal('skip'), t.Literal('add')])),
  columnId: t.Optional(Id),
  // longer than 100 characters is refused by the plan, in the spec's words
  name: t.Optional(t.String({ minLength: 1, maxLength: 1000 })),
  type: t.Optional(t.UnionEnum([...COLUMN_TYPES])),
  required: t.Optional(t.Boolean()),
  unique: t.Optional(t.Boolean()),
  key: t.Optional(t.Boolean()),
  settings: t.Optional(Settings),
  reading: t.Optional(Reading),
})

export const ImportChoices = t.Object({
  fileId: Id,
  sheet: t.Optional(t.String()),
  header: t.Optional(t.Union([t.Object({ row: t.Integer({ minimum: 1, maximum: 1_048_576 }) }), t.Object({ none: t.Literal(true) })])),
  destination: t.Optional(t.Union([
    t.Object({ kind: t.Literal('new'), moduleId: t.Optional(Id), name: t.Optional(t.String({ maxLength: 100 })) }),
    t.Object({ kind: t.Literal('existing'), tableId: Id }),
  ])),
  startedFromModuleId: t.Optional(Id),
  /** keyed by file column position, "1" for the first */
  columns: t.Optional(t.Record(t.String({ pattern: '^[0-9]+$' }), ColumnChoice)),
  /** for an existing table: Add every row, Update matching rows, or both */
  mode: t.Optional(t.Union([t.Literal('add'), t.Literal('update'), t.Literal('add-or-update')])),
  matchColumnId: t.Optional(Id),
  /** for a new table: the file column position its records show as */
  displayColumn: t.Optional(t.Integer({ minimum: 1, maximum: 16_384 })),
})

export type ImportChoices = typeof ImportChoices.static
export type ColumnChoice = typeof ColumnChoice.static

export const PreviewStamp = t.Object({
  designVersion: t.Union([t.Integer(), t.Null()]),
  toFix: t.Integer({ minimum: 0 }),
  updated: t.Integer({ minimum: 0 }),
  /** the table columns the preview mapped file columns into, so start can say which one is gone */
  mapped: t.Optional(t.Array(t.Object({ columnId: Id, name: t.String({ maxLength: 1000 }) }), { maxItems: 16_384 })),
})
export type PreviewStamp = typeof PreviewStamp.static

/** A choice the plan can't carry out; its message is said to the person. */
export class PlanRefused extends Error {}
