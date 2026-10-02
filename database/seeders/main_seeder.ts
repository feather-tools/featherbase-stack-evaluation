import { BaseSeeder } from '@adonisjs/lucid/seeders'
import User from '#models/user'
import Module from '#models/module'
import ModuleGrant from '#models/module_grant'

/**
 * People and modules for trying the app locally (README "Try each slice").
 * Development only: these are test passwords for this local app.
 */
export const DEV_PASSWORD = 'featherbase-dev-only'

export default class MainSeeder extends BaseSeeder {
  static environment = ['development', 'test']

  async run() {
    const people = [
      { fullName: 'Siraj', email: 'siraj@example.com', isAdmin: true },
      { fullName: 'Sam', email: 'sam@example.com', isAdmin: false },
      { fullName: 'Asha', email: 'asha@example.com', isAdmin: false },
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
  }
}
