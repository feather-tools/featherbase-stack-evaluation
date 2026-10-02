/*
|--------------------------------------------------------------------------
| Bouncer abilities
|--------------------------------------------------------------------------
|
| App-wide rights that belong to no table or module. Table and module rights
| are policies (app/policies).
|
*/

import { Bouncer } from '@adonisjs/bouncer'
import type User from '#models/user'

/** The app admin: the app's Imports page, and every right everywhere (Q1). */
export const isAdmin = Bouncer.ability((user: User) => user.isAdmin)
