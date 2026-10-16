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
 * The app's pages (change 06), for signed-in people only (others are sent
 * to /login): My tasks (home), All tasks, the Projects page and one
 * project. Each list takes ?filter=all|open|done.
 */
router
  .group(() => {
    router.get('/', [controllers.TodosPage, 'mine']).as('home')
    router.get('all', [controllers.TodosPage, 'all']).as('all_tasks')
    router.get('projects', [controllers.ProjectsPage, 'index']).as('projects_page')
    router
      .get('projects/:id', [controllers.TodosPage, 'project'])
      .where('id', router.matchers.number())
      .as('project_page')
  })
  .use(middleware.auth())

/**
 * The Sign up and Sign in pages, for people who aren't signed in. They call
 * the accounts API below.
 */
router
  .group(() => {
    router.get('signup', [controllers.NewAccount, 'create'])
    router.get('login', [controllers.Session, 'create'])
  })
  .use(middleware.guest())

/**
 * Liveness and readiness (change 04), for load balancers and operators.
 */
router.get('health/live', [controllers.HealthChecks, 'live'])
router.get('health/ready', [controllers.HealthChecks, 'ready'])

/**
 * The API's contract (OpenAPI 3.1), for anyone.
 */
router.get('api/openapi.json', [controllers.ApiDocs, 'show'])

/**
 * The JSON API: everything the browser does, any HTTP client can do. Each
 * route is an operation in app/contract/operations.ts, and every response is
 * checked against it (enforceContract).
 */
router
  .group(() => {
    router.post('signup', [controllers.NewAccount, 'store'])
    router.post('session', [controllers.Session, 'store'])

    router
      .group(() => {
        router.delete('session', [controllers.Session, 'destroy'])

        router.get('todos', [controllers.Todos, 'index'])
        router.get('todos/titles-to-fix', [controllers.Todos, 'titlesToFix'])
        router.post('todos', [controllers.Todos, 'store'])
        router.post('todos/move', [controllers.Todos, 'move'])
        router
          .patch('todos/:id', [controllers.Todos, 'update'])
          .where('id', router.matchers.number())
        router
          .delete('todos/:id', [controllers.Todos, 'destroy'])
          .where('id', router.matchers.number())

        router.get('projects', [controllers.Projects, 'index'])
        router.post('projects', [controllers.Projects, 'store'])
        router
          .patch('projects/:id', [controllers.Projects, 'update'])
          .where('id', router.matchers.number())
        router
          .delete('projects/:id', [controllers.Projects, 'destroy'])
          .where('id', router.matchers.number())

        router.get('stars', [controllers.Projects, 'starred'])
        router
          .put('projects/:id/star', [controllers.Projects, 'star'])
          .where('id', router.matchers.number())
        router
          .delete('projects/:id/star', [controllers.Projects, 'unstar'])
          .where('id', router.matchers.number())
      })
      .use(middleware.auth())
  })
  .prefix('api')
  .use(middleware.enforceContract())
