/**
 * People, modules and rights for tests (Q1: rights per table and module).
 */
import User from '#models/user'
import Module from '#models/module'
import ModuleGrant from '#models/module_grant'
import TableGrant, { ROLE_PRESETS, type RolePreset } from '#models/table_grant'

let n = 0

export async function makeUser(name: string, options: { admin?: boolean } = {}) {
  n += 1
  return User.create({
    fullName: name,
    email: `${name.toLowerCase().replaceAll(' ', '.')}.${n}@example.com`,
    password: 'not-a-real-password',
    isAdmin: options.admin ?? false,
  })
}

export async function makeModule(name: string) {
  return Module.create({ name })
}

export async function letCreateTables(user: User, module: Module) {
  return ModuleGrant.create({ moduleId: module.id, userId: user.id, canCreateTables: true })
}

export async function grantTable(
  user: User,
  tableId: number,
  rights: RolePreset | Partial<(typeof ROLE_PRESETS)[RolePreset]>
) {
  const values = typeof rights === 'string' ? ROLE_PRESETS[rights] : { canView: true, ...rights }
  return TableGrant.updateOrCreate({ tableId, userId: user.id }, values)
}
