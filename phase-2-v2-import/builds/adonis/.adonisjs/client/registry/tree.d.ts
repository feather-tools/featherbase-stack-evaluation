/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  session: {
    create: typeof routes['session.create']
    store: typeof routes['session.store']
    destroy: typeof routes['session.destroy']
  }
  home: typeof routes['home']
  imports: {
    create: typeof routes['imports.create']
    upload: typeof routes['imports.upload']
    review: typeof routes['imports.review']
    tables: typeof routes['imports.tables']
    store: typeof routes['imports.store']
    index: typeof routes['imports.index']
    show: typeof routes['imports.show']
    file: typeof routes['imports.file']
    undoWarning: typeof routes['imports.undo_warning']
    undo: typeof routes['imports.undo']
    runAgain: typeof routes['imports.run_again']
    importInto: typeof routes['imports.import_into']
  }
  tables: {
    show: typeof routes['tables.show']
    remove: typeof routes['tables.remove']
    restore: typeof routes['tables.restore']
  }
  trash: typeof routes['trash']
  rowsToFix: {
    fix: typeof routes['rows_to_fix.fix']
    discard: typeof routes['rows_to_fix.discard']
    assign: typeof routes['rows_to_fix.assign']
    comment: typeof routes['rows_to_fix.comment']
    export: typeof routes['rows_to_fix.export']
    update: typeof routes['rows_to_fix.update']
  }
  settings: {
    profile: typeof routes['settings.profile'] & {
      update: typeof routes['settings.profile.update']
    }
  }
}
