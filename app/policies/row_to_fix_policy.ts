import { BasePolicy } from '@adonisjs/bouncer'
import type { AuthorizerResponse } from '@adonisjs/bouncer/types'
import type User from '#models/user'
import { tableRights } from '#access/rights'

type WaitingRow = { tableId: number; action: 'add' | 'update' }

/**
 * Who can fix (rows-to-fix "Who can fix", [R12]): fixing a row to be added
 * needs the right to add records; a row that updates a record needs the
 * right to edit records. Discarding needs either. Admins may do everything.
 */
export default class RowToFixPolicy extends BasePolicy {
  before(user: User | null) {
    if (user?.isAdmin) return true
  }

  async fix(user: User, row: WaitingRow): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, row.tableId)
    return row.action === 'add' ? rights.add : rights.edit
  }

  async discard(user: User, row: WaitingRow): Promise<AuthorizerResponse> {
    const rights = await tableRights(user, row.tableId)
    return rights.add || rights.edit
  }
}
