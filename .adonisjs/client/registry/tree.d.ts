/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  home: typeof routes['home']
  newAccount: {
    create: typeof routes['new_account.create']
    store: typeof routes['new_account.store']
  }
  session: {
    create: typeof routes['session.create']
    store: typeof routes['session.store']
    destroy: typeof routes['session.destroy']
  }
  apiDocs: {
    show: typeof routes['api_docs.show']
  }
  todos: {
    index: typeof routes['todos.index']
    store: typeof routes['todos.store']
    update: typeof routes['todos.update']
    destroy: typeof routes['todos.destroy']
  }
}
