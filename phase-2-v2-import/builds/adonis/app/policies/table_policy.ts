import { BasePolicy } from '@adonisjs/bouncer'
import type { AuthorizerResponse } from '@adonisjs/bouncer/types'
import type User from '#models/user'
import type DataTable from '#models/data_table'
import { tableRights } from '#access/rights'

/** What a person may do with a table (Q1). Admins may do everything. */
export default class TablePolicy extends BasePolicy {
  before(user: User | null) {
    if (user?.isAdmin) return true
  }

  async view(user: User, table: DataTable): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, table.id)
    return rights.view
  }

  async addRecords(user: User, table: DataTable): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, table.id)
    return rights.add
  }

  async editRecords(user: User, table: DataTable): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, table.id)
    return rights.edit
  }

  async changeColumns(user: User, table: DataTable): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, table.id)
    return rights.changeColumns
  }

  async own(user: User, table: DataTable): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, table.id)
    return rights.own
  }
}
