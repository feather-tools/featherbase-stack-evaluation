import { UserFacingException } from '#exceptions/user_facing_exception'

/**
 * A column change waited for an import into the table (which holds its
 * metadata row until it finishes) longer than its lock timeout [R2].
 */
export class TableBusy extends UserFacingException {
  static status = 409
  static code = 'E_TABLE_BUSY'
  constructor(tableName: string) {
    super(`An import into ${tableName} is running; try again in a moment.`)
  }
}

/** A table can't come back from the trash while another table in its module has its name. */
export class RestoreRefused extends UserFacingException {
  static status = 409
  static code = 'E_RESTORE_REFUSED'
  constructor(moduleName: string, tableName: string) {
    super(`${moduleName} already has a table called ${tableName}. Rename that one first.`)
  }
}
