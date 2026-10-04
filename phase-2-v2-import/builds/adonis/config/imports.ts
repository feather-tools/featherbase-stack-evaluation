/**
 * Imports. `readXls`: old-format .xls is optional in the spec ("accepted when
 * the app's spreadsheet library reads it as reliably as .xlsx"). SheetJS
 * does, so it is on; off, an .xls file is refused with what to do instead.
 */
const importsConfig = {
  readXls: true,
}

export default importsConfig
