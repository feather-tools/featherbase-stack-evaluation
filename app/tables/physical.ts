/**
 * The closed map from column types to Postgres types (design.md §9).
 * Physical names come from ids only: data.t_<table id>, c_<column id>.
 */
import type { Knex } from 'knex'
import type { ColumnType } from '#shared/types'

export const DATA_SCHEMA = 'data'

export function addPhysicalColumn(
  table: Knex.CreateTableBuilder,
  name: string,
  type: ColumnType,
  linkTableId?: number | null
) {
  switch (type) {
    case 'whole_number':
    case 'number':
    case 'currency':
    case 'percent':
      return table.specificType(name, 'numeric').nullable()
    case 'date':
      return table.date(name).nullable()
    case 'date_time':
      return table.timestamp(name, { useTz: true, precision: 3 }).nullable()
    case 'yes_no':
      return table.boolean(name).nullable()
    case 'multiple_choice':
      return table.specificType(name, 'text[]').nullable()
    case 'link': {
      // A link is never blanked by a delete: removing a linked record is refused (Q18).
      const column = table.bigInteger(name).nullable()
      if (linkTableId)
        column.references('id').inTable(`${DATA_SCHEMA}.t_${linkTableId}`).onDelete('RESTRICT')
      return column
    }
    default:
      return table.text(name).nullable()
  }
}
