/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
| The starter kit's sign-up, sign-in and sign-out routes are intentionally not
| registered: everyone shares one list until change 02 (Users) adds accounts.
| Their controllers, validators and pages stay in the repository unused.
|
*/

import { controllers } from '#generated/controllers'
import router from '@adonisjs/core/services/router'

router.on('/').renderInertia('home', {}).as('home')

/**
 * The todos JSON API: the only way todos are changed.
 */
router
  .group(() => {
    router.get('todos', [controllers.Todos, 'index'])
    router.post('todos', [controllers.Todos, 'store'])
    router.patch('todos/:id', [controllers.Todos, 'update']).where('id', router.matchers.number())
    router
      .delete('todos/:id', [controllers.Todos, 'destroy'])
      .where('id', router.matchers.number())
  })
  .prefix('api')
