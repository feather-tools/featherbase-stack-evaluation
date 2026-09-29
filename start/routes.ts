/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import { controllers } from '#generated/controllers'
import router from '@adonisjs/core/services/router'

/**
 * The Todos page. Named "home" because the kit's logo links to it.
 */
router.get('/', [controllers.TodosPage, 'index']).as('home')

/**
 * The starter kit's accounts routes. Everyone shares one list until change 02
 * (Users), so they are registered (the kit's pages and controllers keep type
 * checking) but answer 404 through the accountsDisabled middleware.
 */
router
  .group(() => {
    router
      .group(() => {
        router.get('signup', [controllers.NewAccount, 'create'])
        router.post('signup', [controllers.NewAccount, 'store'])

        router.get('login', [controllers.Session, 'create'])
        router.post('login', [controllers.Session, 'store'])
      })
      .use(middleware.guest())

    router
      .group(() => {
        router.on('/dashboard').renderInertia('dashboard', {}).as('dashboard')
        router.post('logout', [controllers.Session, 'destroy'])
      })
      .use(middleware.auth())
  })
  .use(middleware.accountsDisabled())

/**
 * The todos JSON API: the only way todos are changed.
 */
router
  .group(() => {
    router.get('todos', [controllers.Todos, 'index'])
    router.post('todos', [controllers.Todos, 'store'])
    router.patch('todos/:id', [controllers.Todos, 'update']).where('id', router.matchers.number())
    router.delete('todos/:id', [controllers.Todos, 'destroy']).where('id', router.matchers.number())
  })
  .prefix('api')
