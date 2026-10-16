import { type SchemaRules } from '@adonisjs/lucid/types/schema_generator'

export default {
  tables: {
    todos: {
      columns: {
        /**
         * The database allows only these three (a check constraint).
         */
        priority: {
          tsType: `'low' | 'normal' | 'high'`,
          decorators: [{ name: '@column' }],
        },
      },
    },
  },
} satisfies SchemaRules
