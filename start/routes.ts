/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
*/

import { middleware } from '#start/kernel'
import { controllers } from '#generated/controllers'
import router from '@adonisjs/core/services/router'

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
    router.post('imports', [controllers.Imports, 'store']).as('imports.store')
    router.get('imports/:id', [controllers.Imports, 'show']).as('imports.show')

    router.get('tables/:id', [controllers.Tables, 'show']).as('tables.show')

    router.get('settings/profile', [controllers.Settings, 'show']).as('settings.profile')
    router.put('settings/profile', [controllers.Settings, 'update']).as('settings.profile.update')
  })
  .use(middleware.auth())
