import { UserFacingException } from '#exceptions/user_facing_exception'
import type { HttpContext } from '@adonisjs/core/http'
import type { RowToFixView } from '#shared/rows_to_fix'

/**
 * Someone else changed the row since my editor opened [R5]: nothing is
 * saved, and the row comes back as it is now, with Q14's notice.
 */
export class StaleRowToFix extends UserFacingException {
  static status = 409
  static code = 'E_STALE_ROW_TO_FIX'

  constructor(
    readonly current: RowToFixView,
    by: string
  ) {
    super(
      `${by} changed this row while you were editing it. Your change wasn't saved; here is the row as it is now.`
    )
  }

  async handle(error: this, ctx: HttpContext) {
    ctx.response.status(409).send({ message: error.message, code: error.code, row: error.current })
  }
}

/** The row is no longer waiting (fixed, discarded, or its import undone). */
export class WaitingRowClosed extends UserFacingException {
  static status = 409
  static code = 'E_ROW_NOT_WAITING'
}

/** A fix that can't apply to what was asked (a request the UI never sends): the message says why. */
export class FixNotPossible extends UserFacingException {
  static status = 422
  static code = 'E_FIX_NOT_POSSIBLE'
}
