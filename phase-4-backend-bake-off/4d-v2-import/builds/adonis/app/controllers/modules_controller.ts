import type { HttpContext } from '@adonisjs/core/http'
import Module from '#models/module'
import DataTable from '#models/data_table'
import TablePolicy from '#policies/table_policy'
import ModulePolicy from '#policies/module_policy'

/** The home page: modules, the tables I can see in each, and where I can import. */
export default class ModulesController {
  async index({ inertia, bouncer }: HttpContext) {
    const modules = await Module.query().orderBy('name')
    const tables = await DataTable.query().whereNull('deleted_at').orderBy('name')
    const tablePolicy = bouncer.with(TablePolicy)
    const modulePolicy = bouncer.with(ModulePolicy)
    const result = []
    for (const module of modules) {
      const visible = []
      for (const table of tables.filter((t) => t.moduleId === module.id)) {
        if (await tablePolicy.allows('view', table))
          visible.push({ id: table.id, name: table.name })
      }
      result.push({
        id: module.id,
        name: module.name,
        tables: visible,
        canCreateTables: await modulePolicy.allows('createTables', module),
      })
    }
    return inertia.render('modules/index', { modules: result })
  }
}
