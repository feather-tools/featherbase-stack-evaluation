export const policies = {
  ImportPolicy: () => import('#policies/import_policy'),
  ModulePolicy: () => import('#policies/module_policy'),
  RowToFixPolicy: () => import('#policies/row_to_fix_policy'),
  TablePolicy: () => import('#policies/table_policy'),
}

