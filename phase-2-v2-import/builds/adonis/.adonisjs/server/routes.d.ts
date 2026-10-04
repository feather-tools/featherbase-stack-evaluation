import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'session.create': { paramsTuple?: []; params?: {} }
    'session.store': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
    'imports.create': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.upload': { paramsTuple?: []; params?: {} }
    'imports.review': { paramsTuple?: []; params?: {} }
    'imports.tables': { paramsTuple?: []; params?: {} }
    'imports.store': { paramsTuple?: []; params?: {} }
    'imports.index': { paramsTuple?: []; params?: {} }
    'imports.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.file': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.undo_warning': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.undo': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.run_again': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.import_into': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.remove': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.restore': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'trash': { paramsTuple?: []; params?: {} }
    'rows_to_fix.fix': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'rows_to_fix.discard': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'rows_to_fix.assign': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'rows_to_fix.comment': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'rows_to_fix.export': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'rows_to_fix.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.profile': { paramsTuple?: []; params?: {} }
    'settings.profile.update': { paramsTuple?: []; params?: {} }
  }
  GET: {
    'session.create': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'imports.create': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.tables': { paramsTuple?: []; params?: {} }
    'imports.index': { paramsTuple?: []; params?: {} }
    'imports.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.file': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.undo_warning': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'trash': { paramsTuple?: []; params?: {} }
    'rows_to_fix.export': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.profile': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'session.create': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'imports.create': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.tables': { paramsTuple?: []; params?: {} }
    'imports.index': { paramsTuple?: []; params?: {} }
    'imports.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.file': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.undo_warning': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'trash': { paramsTuple?: []; params?: {} }
    'rows_to_fix.export': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.profile': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'session.store': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
    'imports.upload': { paramsTuple?: []; params?: {} }
    'imports.review': { paramsTuple?: []; params?: {} }
    'imports.store': { paramsTuple?: []; params?: {} }
    'imports.undo': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.run_again': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.import_into': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.remove': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.restore': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'rows_to_fix.fix': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'rows_to_fix.discard': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'rows_to_fix.assign': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'rows_to_fix.comment': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  PATCH: {
    'rows_to_fix.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  PUT: {
    'settings.profile.update': { paramsTuple?: []; params?: {} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}