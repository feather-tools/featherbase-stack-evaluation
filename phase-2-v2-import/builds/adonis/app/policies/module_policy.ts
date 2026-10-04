import { BasePolicy } from '@adonisjs/bouncer'
import type { AuthorizerResponse } from '@adonisjs/bouncer/types'
import type User from '#models/user'
import type Module from '#models/module'
import { canCreateTablesIn } from '#access/rights'

/** What a person may do in a module (Q1). Admins may do everything. */
export default class ModulePolicy extends BasePolicy {
  before(user: User | null) {
    if (user?.isAdmin) return true
  }

  async createTables(user: User, module: Module): Promise<AuthorizerResponse> {
    return canCreateTablesIn(user, module.id)
  }
}
