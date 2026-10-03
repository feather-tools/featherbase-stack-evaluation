import { Elysia, t } from 'elysia'
import { accessPlugin, readingDefaults } from '../access'
import * as Imports from '../imports'
import { hintsOf, type AppDeps } from './context'
import { Id } from './schemas'

export const importRoutes = (deps: AppDeps) =>
  new Elysia({ prefix: '/api/imports', tags: ['Imports'] })
    .use(accessPlugin(deps))
    // named models: shown as schemas in the OpenAPI document and referenced by name below
    .model({ 'Imports.Choices': Imports.ImportChoices, 'Imports.PreviewStamp': Imports.PreviewStamp })
    .post('/files', ({ body, actor }) => Imports.upload(deps.db, body.file, actor), {
      signedIn: true,
      // the 50 MB limit is the module's, so it is said in the spec's words, not as a schema error
      body: t.Object({ file: t.File() }),
      detail: { summary: 'Upload a file to import (kept as a staged file until the import starts)' },
    })
    .delete('/files/:fileId', ({ params, actor }) => Imports.discardUpload(deps.db, params.fileId, actor), {
      signedIn: true,
      params: t.Object({ fileId: Id }),
      detail: { summary: 'Cancel: discard a staged upload' },
    })
    .post('/plan', ({ body, actor, headers }) =>
      Imports.plan(deps.db, body, actor, readingDefaults(actor, hintsOf(headers))), {
      signedIn: true,
      body: 'Imports.Choices',
      detail: { summary: 'Everything the wizard shows for these choices; writes nothing' },
    })
    .post('/', ({ body, actor, headers }) =>
      Imports.start(deps, body.choices, { ...body.previewed, confirmedCount: body.confirmedCount }, actor, readingDefaults(actor, hintsOf(headers))), {
      signedIn: true,
      body: t.Object({ choices: t.Ref('Imports.Choices'), previewed: t.Ref('Imports.PreviewStamp'), confirmedCount: t.Optional(t.Integer({ minimum: 0 })) }),
      detail: { summary: 'Start the import: creates its history line and queues its job' },
    })
    .get('/:importId', ({ params, actor, headers }) => Imports.get(deps.db, params.importId, actor, readingDefaults(actor, hintsOf(headers)).timeZone), {
      signedIn: true,
      params: t.Object({ importId: Id }),
      detail: { summary: "An import's history line, with progress while it runs" },
    })
    .get('/destinations', ({ query, actor }) => Imports.searchDestinations(deps.db, query.q, actor), {
      signedIn: true,
      query: t.Object({ q: t.String({ maxLength: 100 }) }),
      detail: { summary: 'Search the tables I can import into, from every module', tags: ['Imports'] },
    })
    .post('/:importId/run-again', ({ params, actor }) => Imports.runAgain(deps, params.importId, actor), {
      signedIn: true,
      params: t.Object({ importId: Id }),
      detail: { summary: 'Run an interrupted import again from its stored file and choices' },
    })
