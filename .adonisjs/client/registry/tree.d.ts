/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  session: {
    create: typeof routes['session.create']
    store: typeof routes['session.store']
    destroy: typeof routes['session.destroy']
  }
  home: typeof routes['home']
  imports: {
    create: typeof routes['imports.create']
    upload: typeof routes['imports.upload']
    review: typeof routes['imports.review']
    tables: typeof routes['imports.tables']
    store: typeof routes['imports.store']
    show: typeof routes['imports.show']
  }
  tables: {
    show: typeof routes['tables.show']
  }
  settings: {
    profile: typeof routes['settings.profile'] & {
      update: typeof routes['settings.profile.update']
    }
  }
}
