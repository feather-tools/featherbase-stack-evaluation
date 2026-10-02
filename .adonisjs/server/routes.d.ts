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
    'imports.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.profile': { paramsTuple?: []; params?: {} }
    'settings.profile.update': { paramsTuple?: []; params?: {} }
  }
  GET: {
    'session.create': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'imports.create': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.tables': { paramsTuple?: []; params?: {} }
    'imports.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.profile': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'session.create': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'imports.create': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'imports.tables': { paramsTuple?: []; params?: {} }
    'imports.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tables.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.profile': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'session.store': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
    'imports.upload': { paramsTuple?: []; params?: {} }
    'imports.review': { paramsTuple?: []; params?: {} }
    'imports.store': { paramsTuple?: []; params?: {} }
  }
  PUT: {
    'settings.profile.update': { paramsTuple?: []; params?: {} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}