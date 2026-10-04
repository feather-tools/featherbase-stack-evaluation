/**
 * Rights: what one person may do with one table or module (Q1, decided).
 * Loaded once per user object, so once per request; the worker builds a
 * fresh user, so it always sees current rights. Policies are the only
 * callers (design.md §8).
 */
import db from '@adonisjs/lucid/services/db'
import type User from '#models/user'

export type TableRights = {
  view: boolean
  add: boolean
  edit: boolean
  changeColumns: boolean
  own: boolean
}

const NONE: TableRights = { view: false, add: false, edit: false, changeColumns: false, own: false }
const ALL: TableRights = { view: true, add: true, edit: true, changeColumns: true, own: true }

type Cache = { tables: Map<number, TableRights>; createIn: Map<number, boolean> }
const caches = new WeakMap<User, Cache>()

function cacheFor(user: User): Cache {
  let cache = caches.get(user)
  if (!cache) {
    cache = { tables: new Map(), createIn: new Map() }
    caches.set(user, cache)
  }
  return cache
}

export async function tableRights(user: User, tableId: number): Promise<TableRights> {
  if (user.isAdmin) return ALL
  const cache = cacheFor(user)
  const cached = cache.tables.get(tableId)
  if (cached) return cached
  const grant = await db.from('table_grants').where({ table_id: tableId, user_id: user.id }).first()
  const rights: TableRights = grant
    ? grant.is_owner
      ? ALL
      : {
          view: grant.can_view || grant.can_add || grant.can_edit,
          add: grant.can_add,
          edit: grant.can_edit,
          changeColumns: grant.can_change_columns,
          own: false,
        }
    : NONE
  cache.tables.set(tableId, rights)
  return rights
}

export async function canCreateTablesIn(user: User, moduleId: number): Promise<boolean> {
  if (user.isAdmin) return true
  const cache = cacheFor(user)
  const cached = cache.createIn.get(moduleId)
  if (cached !== undefined) return cached
  const grant = await db
    .from('module_grants')
    .where({ module_id: moduleId, user_id: user.id })
    .first()
  const can = Boolean(grant?.can_create_tables)
  cache.createIn.set(moduleId, can)
  return can
}

/** Forget cached rights, after granting or revoking within the same request (seeds, tests). */
export function forgetRights(user: User) {
  caches.delete(user)
}
