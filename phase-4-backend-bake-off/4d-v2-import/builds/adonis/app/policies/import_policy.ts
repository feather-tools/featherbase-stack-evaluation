import { BasePolicy } from '@adonisjs/bouncer'
import type { AuthorizerResponse } from '@adonisjs/bouncer/types'
import type User from '#models/user'
import type Import from '#models/import'
import type DataTable from '#models/data_table'
import { tableRights } from '#access/rights'

/**
 * What a person may do with past imports ("See past imports", "Undo an
 * import"). Admins may do everything, including the app's Imports page.
 */
export default class ImportPolicy extends BasePolicy {
  before(user: User | null) {
    if (user?.isAdmin) return true
  }

  /** The app's Imports page: admins only. */
  viewAll(): AuthorizerResponse {
    return false
  }

  /** The original file: people who can edit the table's records. */
  async download(user: User, _imp: Import, table: DataTable | null): Promise<AuthorizerResponse> {
    if (!table) return false
    const rights = await tableRights(user, table.id)
    return rights.edit
  }

  /** Undo: the person who ran it, or the table's owner. */
  async undo(user: User, imp: Import, table: DataTable | null): Promise<AuthorizerResponse> {
    if (imp.createdBy === user.id) return true
    if (!table) return false
    const rights = await tableRights(user, table.id)
    return rights.own
  }

  /** Run an interrupted import again: the person who ran it. */
  runAgain(user: User, imp: Import): AuthorizerResponse {
    return imp.createdBy === user.id
  }
}
