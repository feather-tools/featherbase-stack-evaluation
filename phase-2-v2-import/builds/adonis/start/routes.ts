/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
*/

import { middleware } from '#start/kernel'
import { controllers } from '#generated/controllers'
import router from '@adonisjs/core/services/router'

/**
 * Every :id is a positive whole number that fits an integer column (at most
 * nine digits); anything else is a 404, never a database error (F4).
 */
router.where('id', { match: /^[1-9]\d{0,8}$/, cast: (value: string) => Number(value) })

router
  .group(() => {
    router.get('login', [controllers.Session, 'create'])
    router.post('login', [controllers.Session, 'store'])
  })
  .use(middleware.guest())

router
  .group(() => {
    router.get('/', [controllers.Modules, 'index']).as('home')
    router.post('logout', [controllers.Session, 'destroy'])

    router.get('modules/:id/import', [controllers.Imports, 'create']).as('imports.create')
    router.post('imports/uploads', [controllers.Imports, 'upload']).as('imports.upload')
    router.post('imports/review', [controllers.Imports, 'review']).as('imports.review')
    router.get('imports/tables', [controllers.Imports, 'tables']).as('imports.tables')
    router.post('imports', [controllers.Imports, 'store']).as('imports.store')
    router.get('imports', [controllers.Imports, 'index']).as('imports.index')
    router.get('imports/:id', [controllers.Imports, 'show']).as('imports.show')
    router.get('imports/:id/file', [controllers.Imports, 'file']).as('imports.file')
    router.get('imports/:id/undo', [controllers.Imports, 'undoWarning']).as('imports.undo_warning')
    router.post('imports/:id/undo', [controllers.Imports, 'undo']).as('imports.undo')
    router.post('imports/:id/run-again', [controllers.Imports, 'runAgain']).as('imports.run_again')
    router
      .post('imports/:id/import-into', [controllers.Imports, 'importInto'])
      .as('imports.import_into')

    router.get('tables/:id', [controllers.Tables, 'show']).as('tables.show')
    router.post('tables/:id/remove', [controllers.Tables, 'remove']).as('tables.remove')
    router.post('tables/:id/restore', [controllers.Tables, 'restore']).as('tables.restore')
    router.get('trash', [controllers.Tables, 'trash']).as('trash')
    router.post('tables/:id/rows-to-fix/fix', [controllers.RowsToFix, 'fix']).as('rows_to_fix.fix')
    router
      .post('tables/:id/rows-to-fix/discard', [controllers.RowsToFix, 'discard'])
      .as('rows_to_fix.discard')
    router
      .post('tables/:id/rows-to-fix/assign', [controllers.RowsToFix, 'assign'])
      .as('rows_to_fix.assign')
    router
      .post('rows-to-fix/:id/comments', [controllers.RowsToFix, 'comment'])
      .as('rows_to_fix.comment')
    router
      .get('tables/:id/rows-to-fix/export', [controllers.RowsToFix, 'export'])
      .as('rows_to_fix.export')
    router.patch('rows-to-fix/:id', [controllers.RowsToFix, 'update']).as('rows_to_fix.update')

    router.get('settings/profile', [controllers.Settings, 'show']).as('settings.profile')
    router.put('settings/profile', [controllers.Settings, 'update']).as('settings.profile.update')
  })
  .use(middleware.auth())
