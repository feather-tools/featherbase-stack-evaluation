/* eslint-disable prettier/prettier */
import type { AdonisEndpoint } from '@tuyau/core/types'
import type { Registry } from './schema.d.ts'
import type { ApiDefinition } from './tree.d.ts'

const placeholder: any = {}

const routes = {
  'session.create': {
    methods: ["GET","HEAD"],
    pattern: '/login',
    tokens: [{"old":"/login","type":0,"val":"login","end":""}],
    types: placeholder as Registry['session.create']['types'],
  },
  'session.store': {
    methods: ["POST"],
    pattern: '/login',
    tokens: [{"old":"/login","type":0,"val":"login","end":""}],
    types: placeholder as Registry['session.store']['types'],
  },
  'home': {
    methods: ["GET","HEAD"],
    pattern: '/',
    tokens: [{"old":"/","type":0,"val":"/","end":""}],
    types: placeholder as Registry['home']['types'],
  },
  'session.destroy': {
    methods: ["POST"],
    pattern: '/logout',
    tokens: [{"old":"/logout","type":0,"val":"logout","end":""}],
    types: placeholder as Registry['session.destroy']['types'],
  },
  'imports.create': {
    methods: ["GET","HEAD"],
    pattern: '/modules/:id/import',
    tokens: [{"old":"/modules/:id/import","type":0,"val":"modules","end":""},{"old":"/modules/:id/import","type":1,"val":"id","end":""},{"old":"/modules/:id/import","type":0,"val":"import","end":""}],
    types: placeholder as Registry['imports.create']['types'],
  },
  'imports.upload': {
    methods: ["POST"],
    pattern: '/imports/uploads',
    tokens: [{"old":"/imports/uploads","type":0,"val":"imports","end":""},{"old":"/imports/uploads","type":0,"val":"uploads","end":""}],
    types: placeholder as Registry['imports.upload']['types'],
  },
  'imports.review': {
    methods: ["POST"],
    pattern: '/imports/review',
    tokens: [{"old":"/imports/review","type":0,"val":"imports","end":""},{"old":"/imports/review","type":0,"val":"review","end":""}],
    types: placeholder as Registry['imports.review']['types'],
  },
  'imports.tables': {
    methods: ["GET","HEAD"],
    pattern: '/imports/tables',
    tokens: [{"old":"/imports/tables","type":0,"val":"imports","end":""},{"old":"/imports/tables","type":0,"val":"tables","end":""}],
    types: placeholder as Registry['imports.tables']['types'],
  },
  'imports.store': {
    methods: ["POST"],
    pattern: '/imports',
    tokens: [{"old":"/imports","type":0,"val":"imports","end":""}],
    types: placeholder as Registry['imports.store']['types'],
  },
  'imports.index': {
    methods: ["GET","HEAD"],
    pattern: '/imports',
    tokens: [{"old":"/imports","type":0,"val":"imports","end":""}],
    types: placeholder as Registry['imports.index']['types'],
  },
  'imports.show': {
    methods: ["GET","HEAD"],
    pattern: '/imports/:id',
    tokens: [{"old":"/imports/:id","type":0,"val":"imports","end":""},{"old":"/imports/:id","type":1,"val":"id","end":""}],
    types: placeholder as Registry['imports.show']['types'],
  },
  'imports.file': {
    methods: ["GET","HEAD"],
    pattern: '/imports/:id/file',
    tokens: [{"old":"/imports/:id/file","type":0,"val":"imports","end":""},{"old":"/imports/:id/file","type":1,"val":"id","end":""},{"old":"/imports/:id/file","type":0,"val":"file","end":""}],
    types: placeholder as Registry['imports.file']['types'],
  },
  'imports.undo_warning': {
    methods: ["GET","HEAD"],
    pattern: '/imports/:id/undo',
    tokens: [{"old":"/imports/:id/undo","type":0,"val":"imports","end":""},{"old":"/imports/:id/undo","type":1,"val":"id","end":""},{"old":"/imports/:id/undo","type":0,"val":"undo","end":""}],
    types: placeholder as Registry['imports.undo_warning']['types'],
  },
  'imports.undo': {
    methods: ["POST"],
    pattern: '/imports/:id/undo',
    tokens: [{"old":"/imports/:id/undo","type":0,"val":"imports","end":""},{"old":"/imports/:id/undo","type":1,"val":"id","end":""},{"old":"/imports/:id/undo","type":0,"val":"undo","end":""}],
    types: placeholder as Registry['imports.undo']['types'],
  },
  'imports.run_again': {
    methods: ["POST"],
    pattern: '/imports/:id/run-again',
    tokens: [{"old":"/imports/:id/run-again","type":0,"val":"imports","end":""},{"old":"/imports/:id/run-again","type":1,"val":"id","end":""},{"old":"/imports/:id/run-again","type":0,"val":"run-again","end":""}],
    types: placeholder as Registry['imports.run_again']['types'],
  },
  'imports.import_into': {
    methods: ["POST"],
    pattern: '/imports/:id/import-into',
    tokens: [{"old":"/imports/:id/import-into","type":0,"val":"imports","end":""},{"old":"/imports/:id/import-into","type":1,"val":"id","end":""},{"old":"/imports/:id/import-into","type":0,"val":"import-into","end":""}],
    types: placeholder as Registry['imports.import_into']['types'],
  },
  'tables.show': {
    methods: ["GET","HEAD"],
    pattern: '/tables/:id',
    tokens: [{"old":"/tables/:id","type":0,"val":"tables","end":""},{"old":"/tables/:id","type":1,"val":"id","end":""}],
    types: placeholder as Registry['tables.show']['types'],
  },
  'tables.remove': {
    methods: ["POST"],
    pattern: '/tables/:id/remove',
    tokens: [{"old":"/tables/:id/remove","type":0,"val":"tables","end":""},{"old":"/tables/:id/remove","type":1,"val":"id","end":""},{"old":"/tables/:id/remove","type":0,"val":"remove","end":""}],
    types: placeholder as Registry['tables.remove']['types'],
  },
  'tables.restore': {
    methods: ["POST"],
    pattern: '/tables/:id/restore',
    tokens: [{"old":"/tables/:id/restore","type":0,"val":"tables","end":""},{"old":"/tables/:id/restore","type":1,"val":"id","end":""},{"old":"/tables/:id/restore","type":0,"val":"restore","end":""}],
    types: placeholder as Registry['tables.restore']['types'],
  },
  'trash': {
    methods: ["GET","HEAD"],
    pattern: '/trash',
    tokens: [{"old":"/trash","type":0,"val":"trash","end":""}],
    types: placeholder as Registry['trash']['types'],
  },
  'rows_to_fix.fix': {
    methods: ["POST"],
    pattern: '/tables/:id/rows-to-fix/fix',
    tokens: [{"old":"/tables/:id/rows-to-fix/fix","type":0,"val":"tables","end":""},{"old":"/tables/:id/rows-to-fix/fix","type":1,"val":"id","end":""},{"old":"/tables/:id/rows-to-fix/fix","type":0,"val":"rows-to-fix","end":""},{"old":"/tables/:id/rows-to-fix/fix","type":0,"val":"fix","end":""}],
    types: placeholder as Registry['rows_to_fix.fix']['types'],
  },
  'rows_to_fix.discard': {
    methods: ["POST"],
    pattern: '/tables/:id/rows-to-fix/discard',
    tokens: [{"old":"/tables/:id/rows-to-fix/discard","type":0,"val":"tables","end":""},{"old":"/tables/:id/rows-to-fix/discard","type":1,"val":"id","end":""},{"old":"/tables/:id/rows-to-fix/discard","type":0,"val":"rows-to-fix","end":""},{"old":"/tables/:id/rows-to-fix/discard","type":0,"val":"discard","end":""}],
    types: placeholder as Registry['rows_to_fix.discard']['types'],
  },
  'rows_to_fix.assign': {
    methods: ["POST"],
    pattern: '/tables/:id/rows-to-fix/assign',
    tokens: [{"old":"/tables/:id/rows-to-fix/assign","type":0,"val":"tables","end":""},{"old":"/tables/:id/rows-to-fix/assign","type":1,"val":"id","end":""},{"old":"/tables/:id/rows-to-fix/assign","type":0,"val":"rows-to-fix","end":""},{"old":"/tables/:id/rows-to-fix/assign","type":0,"val":"assign","end":""}],
    types: placeholder as Registry['rows_to_fix.assign']['types'],
  },
  'rows_to_fix.comment': {
    methods: ["POST"],
    pattern: '/rows-to-fix/:id/comments',
    tokens: [{"old":"/rows-to-fix/:id/comments","type":0,"val":"rows-to-fix","end":""},{"old":"/rows-to-fix/:id/comments","type":1,"val":"id","end":""},{"old":"/rows-to-fix/:id/comments","type":0,"val":"comments","end":""}],
    types: placeholder as Registry['rows_to_fix.comment']['types'],
  },
  'rows_to_fix.export': {
    methods: ["GET","HEAD"],
    pattern: '/tables/:id/rows-to-fix/export',
    tokens: [{"old":"/tables/:id/rows-to-fix/export","type":0,"val":"tables","end":""},{"old":"/tables/:id/rows-to-fix/export","type":1,"val":"id","end":""},{"old":"/tables/:id/rows-to-fix/export","type":0,"val":"rows-to-fix","end":""},{"old":"/tables/:id/rows-to-fix/export","type":0,"val":"export","end":""}],
    types: placeholder as Registry['rows_to_fix.export']['types'],
  },
  'rows_to_fix.update': {
    methods: ["PATCH"],
    pattern: '/rows-to-fix/:id',
    tokens: [{"old":"/rows-to-fix/:id","type":0,"val":"rows-to-fix","end":""},{"old":"/rows-to-fix/:id","type":1,"val":"id","end":""}],
    types: placeholder as Registry['rows_to_fix.update']['types'],
  },
  'settings.profile': {
    methods: ["GET","HEAD"],
    pattern: '/settings/profile',
    tokens: [{"old":"/settings/profile","type":0,"val":"settings","end":""},{"old":"/settings/profile","type":0,"val":"profile","end":""}],
    types: placeholder as Registry['settings.profile']['types'],
  },
  'settings.profile.update': {
    methods: ["PUT"],
    pattern: '/settings/profile',
    tokens: [{"old":"/settings/profile","type":0,"val":"settings","end":""},{"old":"/settings/profile","type":0,"val":"profile","end":""}],
    types: placeholder as Registry['settings.profile.update']['types'],
  },
} as const satisfies Record<string, AdonisEndpoint>

export { routes }

export const registry = {
  routes,
  $tree: {} as ApiDefinition,
}

declare module '@tuyau/core/types' {
  export interface UserRegistry {
    routes: typeof routes
    $tree: ApiDefinition
  }
}
