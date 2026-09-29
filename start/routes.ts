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

import router from '@adonisjs/core/services/router'

router.on('/').renderInertia('home', {}).as('home')
