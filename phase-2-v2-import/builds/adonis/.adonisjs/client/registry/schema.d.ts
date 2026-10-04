/* eslint-disable prettier/prettier */
/// <reference path="../manifest.d.ts" />

import type { ExtractBody, ExtractErrorResponse, ExtractQuery, ExtractQueryForGet, ExtractResponse } from '@tuyau/core/types'
import type { InferInput, SimpleError } from '@vinejs/vine/types'

export type ParamValue = string | number | bigint | boolean

export interface Registry {
  'session.create': {
    methods: ["GET","HEAD"]
    pattern: '/login'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/session_controller').default['create']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/session_controller').default['create']>>>
    }
  }
  'session.store': {
    methods: ["POST"]
    pattern: '/login'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/user').loginValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/user').loginValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/session_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/session_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'home': {
    methods: ["GET","HEAD"]
    pattern: '/'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/modules_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/modules_controller').default['index']>>>
    }
  }
  'session.destroy': {
    methods: ["POST"]
    pattern: '/logout'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/session_controller').default['destroy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/session_controller').default['destroy']>>>
    }
  }
  'imports.create': {
    methods: ["GET","HEAD"]
    pattern: '/modules/:id/import'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/import').wizardStartValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['create']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['create']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'imports.upload': {
    methods: ["POST"]
    pattern: '/imports/uploads'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/import').uploadValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/import').uploadValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['upload']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['upload']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'imports.review': {
    methods: ["POST"]
    pattern: '/imports/review'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/import').reviewValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/import').reviewValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['review']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['review']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'imports.tables': {
    methods: ["GET","HEAD"]
    pattern: '/imports/tables'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/import').tableSearchValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['tables']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['tables']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'imports.store': {
    methods: ["POST"]
    pattern: '/imports'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/import').startValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/import').startValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'imports.index': {
    methods: ["GET","HEAD"]
    pattern: '/imports'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['index']>>>
    }
  }
  'imports.show': {
    methods: ["GET","HEAD"]
    pattern: '/imports/:id'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['show']>>>
    }
  }
  'imports.file': {
    methods: ["GET","HEAD"]
    pattern: '/imports/:id/file'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['file']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['file']>>>
    }
  }
  'imports.undo_warning': {
    methods: ["GET","HEAD"]
    pattern: '/imports/:id/undo'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['undoWarning']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['undoWarning']>>>
    }
  }
  'imports.undo': {
    methods: ["POST"]
    pattern: '/imports/:id/undo'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['undo']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['undo']>>>
    }
  }
  'imports.run_again': {
    methods: ["POST"]
    pattern: '/imports/:id/run-again'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['runAgain']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['runAgain']>>>
    }
  }
  'imports.import_into': {
    methods: ["POST"]
    pattern: '/imports/:id/import-into'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['importInto']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/imports_controller').default['importInto']>>>
    }
  }
  'tables.show': {
    methods: ["GET","HEAD"]
    pattern: '/tables/:id'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/rows_to_fix').tablePageValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/tables_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/tables_controller').default['show']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'tables.remove': {
    methods: ["POST"]
    pattern: '/tables/:id/remove'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/tables_controller').default['remove']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/tables_controller').default['remove']>>>
    }
  }
  'tables.restore': {
    methods: ["POST"]
    pattern: '/tables/:id/restore'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/tables_controller').default['restore']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/tables_controller').default['restore']>>>
    }
  }
  'trash': {
    methods: ["GET","HEAD"]
    pattern: '/trash'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/tables_controller').default['trash']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/tables_controller').default['trash']>>>
    }
  }
  'rows_to_fix.fix': {
    methods: ["POST"]
    pattern: '/tables/:id/rows-to-fix/fix'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/rows_to_fix').groupFixValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/rows_to_fix').groupFixValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['fix']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['fix']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'rows_to_fix.discard': {
    methods: ["POST"]
    pattern: '/tables/:id/rows-to-fix/discard'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/rows_to_fix').discardValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/rows_to_fix').discardValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['discard']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['discard']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'rows_to_fix.assign': {
    methods: ["POST"]
    pattern: '/tables/:id/rows-to-fix/assign'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/rows_to_fix').assignValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/rows_to_fix').assignValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['assign']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['assign']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'rows_to_fix.comment': {
    methods: ["POST"]
    pattern: '/rows-to-fix/:id/comments'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/rows_to_fix').commentValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/rows_to_fix').commentValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['comment']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['comment']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'rows_to_fix.export': {
    methods: ["GET","HEAD"]
    pattern: '/tables/:id/rows-to-fix/export'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/rows_to_fix').rowsToFixFiltersValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['export']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['export']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'rows_to_fix.update': {
    methods: ["PATCH"]
    pattern: '/rows-to-fix/:id'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/rows_to_fix').editRowValidator)>>
      paramsTuple: [ParamValue]
      params: { id: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/rows_to_fix').editRowValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/rows_to_fix_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'settings.profile': {
    methods: ["GET","HEAD"]
    pattern: '/settings/profile'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/settings_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/settings_controller').default['show']>>>
    }
  }
  'settings.profile.update': {
    methods: ["PUT"]
    pattern: '/settings/profile'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/settings').profileSettingsValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/settings').profileSettingsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/settings_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/settings_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
}
