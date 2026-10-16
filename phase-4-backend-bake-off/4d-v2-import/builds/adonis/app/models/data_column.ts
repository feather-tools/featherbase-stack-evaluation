import { DataColumnSchema } from '#database/schema'
import { jsonColumn } from './json_column.js'
import type { ColumnType } from '#shared/types'

/** A column's metadata. Its data lives in data.t_<table id>.c_<column id>. */
export default class DataColumn extends DataColumnSchema {
  declare type: ColumnType

  @jsonColumn()
  declare options: string[] | null

  @jsonColumn()
  declare defaultValue: unknown | null

  get physicalName() {
    return `c_${this.id}`
  }
}
