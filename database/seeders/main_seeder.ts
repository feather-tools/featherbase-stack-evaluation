import { BaseSeeder } from '@adonisjs/lucid/seeders'
import User from '#models/user'
import Module from '#models/module'
import ModuleGrant from '#models/module_grant'
import DataTable from '#models/data_table'
import TableGrant, { ROLE_PRESETS } from '#models/table_grant'
import db from '@adonisjs/lucid/services/db'
import { TableCatalog } from '#tables/table_catalog'

/**
 * People and modules for trying the app locally (README "Try each slice").
 * Development only: these are test passwords for this local app.
 */
export const DEV_PASSWORD = 'featherbase-dev-only'

export default class MainSeeder extends BaseSeeder {
  static environment = ['development', 'test']

  async run() {
    const india = { timeZone: 'Asia/Kolkata', dateOrder: 'dmy' as const, country: 'IN' }
    const people = [
      { fullName: 'Siraj', email: 'siraj@example.com', isAdmin: true, ...india },
      // Sam has no profile settings: his browser's are used.
      { fullName: 'Sam', email: 'sam@example.com', isAdmin: false },
      { fullName: 'Asha', email: 'asha@example.com', isAdmin: false, ...india },
    ]
    for (const person of people) {
      await User.updateOrCreate({ email: person.email }, { ...person, password: DEV_PASSWORD })
    }
    const purchasing = await Module.firstOrCreate({ name: 'Purchasing' })
    await Module.firstOrCreate({ name: 'Sales' })
    const asha = await User.findByOrFail('email', 'asha@example.com')
    await ModuleGrant.updateOrCreate(
      { moduleId: purchasing.id, userId: asha.id },
      { canCreateTables: true }
    )

    // Slice 7's Try it: a table Sam can only view and Asha can edit.
    const siraj = await User.findByOrFail('email', 'siraj@example.com')
    const sam = await User.findByOrFail('email', 'sam@example.com')
    let stock = await DataTable.query()
      .where({ module_id: purchasing.id, name: 'Stock items' })
      .whereNull('deleted_at')
      .first()
    if (!stock) {
      const shape = await db.transaction((trx) =>
        TableCatalog.createTable(trx, {
          moduleId: purchasing.id,
          moduleName: purchasing.name,
          name: 'Stock items',
          ownerId: siraj.id,
          keyRef: 'p1',
          columns: [
            { ref: 'p1', position: 1, name: 'Code', type: 'text', required: true, unique: true },
            { ref: 'p2', position: 2, name: 'Name', type: 'text', required: false, unique: false },
            {
              ref: 'p3',
              position: 3,
              name: 'Quantity',
              type: 'whole_number',
              required: false,
              unique: false,
            },
          ],
        })
      )
      stock = await DataTable.findOrFail(shape.id!)
    }
    await TableGrant.updateOrCreate({ tableId: stock.id, userId: sam.id }, ROLE_PRESETS.viewer)
    await TableGrant.updateOrCreate({ tableId: stock.id, userId: asha.id }, ROLE_PRESETS.editor)
  }
}
