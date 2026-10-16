import { UserFacingException } from '#exceptions/user_facing_exception'

/** The file is not a spreadsheet the app reads; the message names the types it accepts. */
export class NotASpreadsheet extends UserFacingException {
  static status = 422
  static code = 'E_NOT_A_SPREADSHEET'
  constructor(readXls = true) {
    super(
      `This file isn't a spreadsheet. Upload an ${readXls ? '.xlsx, .xls or .csv' : '.xlsx or .csv'} file.`
    )
  }
}

/** An old-format .xls file, when the app doesn't read them (config/imports.ts). */
export class OldExcelFormat extends UserFacingException {
  static status = 422
  static code = 'E_OLD_EXCEL_FORMAT'
  constructor(fileName: string) {
    super(
      `${fileName} is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that.`
    )
  }
}

/** The workbook is encrypted with a password. */
export class PasswordProtected extends UserFacingException {
  static status = 422
  static code = 'E_PASSWORD_PROTECTED'
  constructor() {
    super('This workbook is password-protected. Remove the password in Excel and upload it again.')
  }
}

/** The file is over the upload limit (Q17). */
export class FileTooLarge extends UserFacingException {
  static status = 422
  static code = 'E_FILE_TOO_LARGE'
  constructor() {
    super('This file is larger than 50 MB.')
  }
}

/** An upload id that doesn't belong to the signed-in person, or has expired. */
export class UploadNotFound extends UserFacingException {
  static status = 404
  static code = 'E_UPLOAD_NOT_FOUND'
  constructor() {
    super('This upload has expired. Upload the file again.')
  }
}

/** Something on the review stops the import from starting; the message says what. */
export class ImportBlocked extends UserFacingException {
  static status = 422
  static code = 'E_IMPORT_BLOCKED'
}

/**
 * The run stopped for a reason people can act on (Q12): the message is
 * shown on the import's history line, and nothing was saved.
 */
export class ImportStopped extends UserFacingException {
  static status = 409
  static code = 'E_IMPORT_STOPPED'
}

/** Undo is not possible: still running, interrupted, already undone, or rows link to its rows (Q18). */
export class UndoRefused extends UserFacingException {
  static status = 409
  static code = 'E_UNDO_REFUSED'
}

/** Run again is only for an interrupted import (a double click finds it running). */
export class RunAgainRefused extends UserFacingException {
  static status = 409
  static code = 'E_RUN_AGAIN_REFUSED'
  constructor(message = 'Only an interrupted import can be run again.') {
    super(message)
  }
}
