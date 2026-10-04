/**
 * TableCatalog: modules, tables and columns (design.md §2.5). Hides the
 * metadata rows, physical names, DDL and schema versions. DDL runs through
 * Lucid's schema builder bound to the caller's transaction, so a table and
 * its metadata exist together or not at all.
 */
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import DataTable from '#models/data_table'
import DataColumn from '#models/data_column'
import TableGrant from '#models/table_grant'
import { ROLE_PRESETS } from '#models/table_grant'
import { DATA_SCHEMA, addPhysicalColumn } from './physical.js'
import type { ColumnSpec, ShapeColumn, TableShape } from './types.js'
import { uniqueIndexExpression } from '#shared/keys'
import { RestoreRefused, TableBusy } from './exceptions.js'
import { waitBriefly } from './table_lock.js'

export class TableNameTaken extends Error {
  constructor(
    readonly moduleName: string,
    readonly tableName: string
  ) {
    super(`${moduleName} already has a table called ${tableName}.`)
  }
}

function toShapeColumn(column: DataColumn): ShapeColumn {
  return {
    ref: `c${column.id}`,
    id: column.id,
    position: column.position,
    name: column.name,
    type: column.type,
    required: column.required,
    unique: column.unique,
    decimalPlaces: column.decimalPlaces,
    currency: column.currency,
    options: column.options,
    linkTableId: column.linkTableId,
    dateFormat: column.dateFormat,
    physical: column.physicalName,
  }
}

/**
 * Key and unique columns get a real unique index on normalizeKey's expression [R11],
 * which is what makes two people saving at once safe.
 */
async function createUniqueIndex(
  trx: TransactionClientContract,
  physicalTable: string,
  column: DataColumn
) {
  const expression = uniqueIndexExpression(`"${column.physicalName}"`, column.type)
  await trx.rawQuery(
    `CREATE UNIQUE INDEX "${physicalTable}_${column.physicalName}_unique" ON "${DATA_SCHEMA}"."${physicalTable}" ((${expression}))`
  )
}

export class TableCatalog {
  /**
   * Add a column to an existing table, inside the caller's transaction: its
   * metadata row after the table's last column, the physical column and,
   * when it is unique, its unique index; schema_version moves on. Returns
   * the column under the ref the caller planned it with.
   */
  static async addColumn(
    trx: TransactionClientContract,
    table: TableShape,
    spec: ColumnSpec
  ): Promise<ShapeColumn> {
    const [last] = await trx
      .from('data_columns')
      .where('table_id', table.id!)
      .max('position as max')
    const column = await DataColumn.create(
      {
        tableId: table.id!,
        position: Number(last?.max ?? 0) + 1,
        name: spec.name,
        type: spec.type,
        required: spec.required,
        unique: spec.unique,
        decimalPlaces: spec.decimalPlaces ?? null,
        currency: spec.currency ?? null,
        options: spec.options ?? null,
        linkTableId: spec.linkTableId ?? null,
        dateFormat: spec.dateFormat ?? null,
      },
      { client: trx }
    )
    await trx.schema
      .withSchema(DATA_SCHEMA)
      .alterTable(table.physical!, (t) =>
        addPhysicalColumn(t, column.physicalName, column.type, column.linkTableId)
      )
    if (column.unique) await createUniqueIndex(trx, table.physical!, column)
    await trx.from('data_tables').where('id', table.id!).increment('schema_version', 1)
    return { ...toShapeColumn(column), ref: spec.ref }
  }

  /**
   * Change a column the way a group fix needs: add a choice option, or make a
   * Text column Long text. Metadata only (both are text physically). The
   * table's metadata row is taken FOR UPDATE first [R2], so the change waits
   * for an import holding it FOR SHARE, and schema_version moves on.
   */
  static async changeColumn(
    table: DataTable,
    columnId: number,
    change: { addOption: string } | { type: 'long_text' }
  ) {
    try {
      await TableCatalog.changeColumnNow(table, columnId, change)
    } catch (error: any) {
      // lock_not_available: an import holds the table for longer than the lock timeout.
      if (error?.code === '55P03') throw new TableBusy(table.name)
      throw error
    }
  }

  private static async changeColumnNow(
    table: DataTable,
    columnId: number,
    change: { addOption: string } | { type: 'long_text' }
  ) {
    await db.transaction(async (trx) => {
      await waitBriefly(trx)
      await trx.from('data_tables').where('id', table.id).forUpdate().first()
      const column = await DataColumn.query({ client: trx })
        .where({ id: columnId, table_id: table.id })
        .forUpdate()
        .firstOrFail()
      if ('addOption' in change) {
        const options = column.options ?? []
        const exists = options.some((o) => o.toLowerCase() === change.addOption.toLowerCase())
        if (!exists) column.options = [...options, change.addOption]
      } else {
        if (column.type !== 'text') throw new Error('Only a Text column becomes Long text')
        column.type = 'long_text'
      }
      column.useTransaction(trx)
      await column.save()
      await trx.from('data_tables').where('id', table.id).increment('schema_version', 1)
    })
  }

  /**
   * Send a table to the trash: hidden everywhere, its records and history
   * kept, its imports still listed. Its name is free again while it is there.
   */
  static async trash(table: DataTable, byUserId: number, trx?: TransactionClientContract) {
    await (trx ?? db)
      .from('data_tables')
      .where('id', table.id)
      .whereNull('deleted_at')
      .update({ deleted_at: new Date(), deleted_by: byUserId, updated_at: new Date() })
  }

  /** Bring a table back from the trash; refused while another table has its name. */
  static async restore(table: DataTable) {
    try {
      await db
        .from('data_tables')
        .where('id', table.id)
        .update({ deleted_at: null, deleted_by: null, updated_at: new Date() })
    } catch (error: any) {
      if (error?.code === '23505') {
        const module = await db.from('modules').where('id', table.moduleId).first()
        throw new RestoreRefused(module.name, table.name)
      }
      throw error
    }
  }

  /** The table's columns, key and display column, and physical names. */
  static async shape(table: DataTable, client?: QueryClientContract): Promise<TableShape> {
    const columns = await DataColumn.query({ client })
      .where('table_id', table.id)
      .orderBy('position')
    return {
      id: table.id,
      name: table.name,
      moduleId: table.moduleId,
      physical: table.physicalName,
      columns: columns.map(toShapeColumn),
      keyRef: table.keyColumnId ? `c${table.keyColumnId}` : null,
      displayRef: table.displayColumnId ? `c${table.displayColumnId}` : null,
    }
  }

  /**
   * Create a table: its metadata, its runtime table data.t_<id>, and an
   * owner grant for whoever creates it. Throws TableNameTaken when the module
   * already has a table with that name (ignoring letter case).
   */
  static async createTable(
    trx: TransactionClientContract,
    spec: {
      moduleId: number
      moduleName: string
      name: string
      ownerId: number
      columns: ColumnSpec[]
      keyRef?: string | null
      /** The column records show as; by default the first text column that isn't the key. */
      displayRef?: string | null
    }
  ): Promise<TableShape> {
    let table: DataTable
    try {
      // A savepoint, so a taken name leaves the caller's transaction usable.
      table = await trx.transaction((savepoint) =>
        DataTable.create(
          { moduleId: spec.moduleId, name: spec.name, ownerId: spec.ownerId, schemaVersion: 1 },
          { client: savepoint }
        )
      )
    } catch (error: any) {
      if (error?.code === '23505' && String(error?.constraint).includes('data_tables_name')) {
        throw new TableNameTaken(spec.moduleName, spec.name)
      }
      throw error
    }

    const created: { spec: ColumnSpec; column: DataColumn }[] = []
    for (const [index, columnSpec] of spec.columns.entries()) {
      const column = await DataColumn.create(
        {
          tableId: table.id,
          position: index + 1,
          name: columnSpec.name,
          type: columnSpec.type,
          required: columnSpec.required,
          unique: columnSpec.unique,
          decimalPlaces: columnSpec.decimalPlaces ?? null,
          currency: columnSpec.currency ?? null,
          options: columnSpec.options ?? null,
          linkTableId: columnSpec.linkTableId ?? null,
          dateFormat: columnSpec.dateFormat ?? null,
        },
        { client: trx }
      )
      created.push({ spec: columnSpec, column })
    }

    await trx.schema.withSchema(DATA_SCHEMA).createTable(table.physicalName, (t) => {
      t.bigIncrements('id').primary()
      t.integer('version').notNullable().defaultTo(1)
      t.timestamp('created_at', { useTz: true }).notNullable()
      t.integer('created_by').notNullable()
      t.timestamp('updated_at', { useTz: true }).notNullable()
      t.integer('updated_by').notNullable()
      for (const { column } of created) {
        addPhysicalColumn(t, column.physicalName, column.type, column.linkTableId)
      }
    })

    for (const { column } of created) {
      if (column.unique) await createUniqueIndex(trx, table.physicalName, column)
    }

    const byRef = new Map(created.map(({ spec: s, column }) => [s.ref, column]))
    const key = spec.keyRef ? byRef.get(spec.keyRef) : undefined
    // The display column is what a link shows: the first text column that isn't the key.
    const display =
      (spec.displayRef ? byRef.get(spec.displayRef) : undefined) ??
      created.find(({ column }) => column.type === 'text' && column !== key)?.column ??
      key ??
      created[0]?.column
    table.keyColumnId = key?.id ?? null
    table.displayColumnId = display?.id ?? null
    table.useTransaction(trx)
    await table.save()

    await TableGrant.create(
      { tableId: table.id, userId: spec.ownerId, ...ROLE_PRESETS.owner },
      { client: trx }
    )

    const shape: TableShape = {
      id: table.id,
      name: table.name,
      moduleId: table.moduleId,
      physical: table.physicalName,
      columns: created.map(({ spec: s, column }) => ({ ...toShapeColumn(column), ref: s.ref })),
      keyRef: spec.keyRef ?? null,
      displayRef: display ? (created.find((c) => c.column === display)?.spec.ref ?? null) : null,
    }
    return shape
  }
}
