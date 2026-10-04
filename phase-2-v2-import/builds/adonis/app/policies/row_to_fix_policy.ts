import { BasePolicy } from '@adonisjs/bouncer'
import type { AuthorizerResponse } from '@adonisjs/bouncer/types'
import type User from '#models/user'
import { tableRights } from '#access/rights'
import { allows } from '#access/write_rights'

type WaitingRow = { tableId: number; action: 'add' | 'update' }

/**
 * Who can fix (rows-to-fix "Who can fix", [R12]): fixing a row to be added
 * needs the right to add records; a row that updates a record needs the
 * right to edit records. Discarding and assigning need either; commenting
 * needs only the right to view. Admins may do everything.
 */
export default class RowToFixPolicy extends BasePolicy {
  before(user: User | null) {
    if (user?.isAdmin) return true
  }

  async fix(user: User, row: WaitingRow): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, row.tableId)
    return allows(rights, row.action)
  }

  /** Changing a waiting row's cells: the right to add or edit records. Saving it needs fix(). */
  async edit(user: User, row: WaitingRow): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, row.tableId)
    return rights.add || rights.edit
  }

  async discard(user: User, row: WaitingRow): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, row.tableId)
    return rights.add || rights.edit
  }

  /** Assigning rows needs the right to fix them. */
  async assign(user: User, row: { tableId: number }): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, row.tableId)
    return rights.add || rights.edit
  }

  /** Commenting needs only the right to view the table. */
  async comment(user: User, row: { tableId: number }): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, row.tableId)
    return rights.view
  }
}
