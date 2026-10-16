import type { VineValidator } from '@vinejs/vine'
import type { SchemaTypes } from '@vinejs/vine/types'
import { loginValidator, signupValidator } from '#validators/user'
import {
  clientErrorSchema,
  conflictErrorSchema,
  oneProjectSchema,
  oneTodoSchema,
  oneUserSchema,
  projectListSchema,
  serverErrorSchema,
  todoListSchema,
  todosSchema,
  unavailableErrorSchema,
  validationErrorSchema,
} from '#contract/schemas'
import { projectValidator } from '#validators/project'
import {
  createTodoValidator,
  listTodosValidator,
  moveTodosValidator,
  updateTodoValidator,
} from '#validators/todo'

/**
 * Every operation of the JSON API, keyed by its route name. The OpenAPI
 * document is built from this list, and every response is checked against
 * it. A test keeps it in step with start/routes.ts.
 */

export type ResponseSpec = {
  description: string
  /** The body's schema; none for 204. */
  schema?: SchemaTypes
}

export type Operation = {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete'
  /** OpenAPI path, e.g. /api/todos/{id}. */
  path: string
  summary: string
  /** Whether the operation needs a signed-in session. */
  signedIn: boolean
  /** Whether it changes data, so needs the CSRF token. */
  changes: boolean
  query?: VineValidator<any, any>
  body?: VineValidator<any, any>
  /** Has an {id} path parameter; the word names what it identifies. */
  hasId?: 'todo' | 'project'
  /** Accepts an Idempotency-Key header. */
  idempotent?: boolean
  responses: Record<number, ResponseSpec>
}

const badRequest: ResponseSpec = {
  description: "The body isn't valid JSON, or isn't a JSON object. Nothing was saved.",
  schema: clientErrorSchema,
}
const invalid: ResponseSpec = {
  description: 'A field is missing or not allowed; each error names its field. Nothing was saved.',
  schema: validationErrorSchema,
}
const notSignedIn: ResponseSpec = {
  description: 'Not signed in (code E_UNAUTHORIZED_ACCESS). Nothing was returned or saved.',
  schema: clientErrorSchema,
}
const badCsrf: ResponseSpec = {
  description: 'Missing or wrong X-XSRF-TOKEN header (code E_BAD_CSRF_TOKEN). Nothing was saved.',
  schema: clientErrorSchema,
}
const notFound: ResponseSpec = {
  description: 'No todo has this id (code E_ROW_NOT_FOUND). Nothing was saved.',
  schema: clientErrorSchema,
}
const serverError: ResponseSpec = {
  description: 'Something went wrong on the server. The details are only in its log.',
  schema: serverErrorSchema,
}
const unavailable: ResponseSpec = {
  description:
    'The database is unavailable (code E_DATABASE_UNAVAILABLE). Nothing was saved; try again later.',
  schema: unavailableErrorSchema,
}
const projectNotFound: ResponseSpec = {
  description: 'No project has this id (code E_ROW_NOT_FOUND). Nothing was saved.',
  schema: clientErrorSchema,
}

export const operations: Record<string, Operation> = {
  'new_account.store': {
    method: 'post',
    path: '/api/signup',
    summary: 'Sign up: create an account and sign in as it',
    signedIn: false,
    changes: true,
    body: signupValidator,
    responses: {
      201: { description: 'The new account; the session is now signed in.', schema: oneUserSchema },
      400: badRequest,
      403: badCsrf,
      422: { ...invalid, description: 'Email taken or invalid, or password too short or long.' },
      500: serverError,
      503: unavailable,
    },
  },
  'session.store': {
    method: 'post',
    path: '/api/session',
    summary: 'Sign in',
    signedIn: false,
    changes: true,
    body: loginValidator,
    responses: {
      200: { description: 'The account; the session is now signed in.', schema: oneUserSchema },
      400: {
        description:
          "The email or password is wrong (code E_INVALID_CREDENTIALS), or the body isn't a valid JSON object.",
        schema: clientErrorSchema,
      },
      403: badCsrf,
      422: invalid,
      500: serverError,
      503: unavailable,
    },
  },
  'session.destroy': {
    method: 'delete',
    path: '/api/session',
    summary: 'Sign out',
    signedIn: true,
    changes: true,
    responses: {
      204: { description: 'Signed out.' },
      401: notSignedIn,
      403: badCsrf,
      500: serverError,
      503: unavailable,
    },
  },
  'todos.index': {
    method: 'get',
    path: '/api/todos',
    summary: 'List todos, newest first, with how many each filter holds',
    signedIn: true,
    changes: false,
    query: listTodosValidator,
    responses: {
      200: { description: 'The todos the filter shows, and the counts.', schema: todoListSchema },
      401: notSignedIn,
      422: { ...invalid, description: 'Unknown filter.' },
      500: serverError,
      503: unavailable,
    },
  },
  'todos.titles_to_fix': {
    method: 'get',
    path: '/api/todos/titles-to-fix',
    summary:
      'Todos whose titles break the title rules (they predate them), newest first. Each has `titleProblem`.',
    signedIn: true,
    changes: false,
    responses: {
      200: { description: 'The todos to fix.', schema: todosSchema },
      401: notSignedIn,
      500: serverError,
      503: unavailable,
    },
  },
  'todos.store': {
    method: 'post',
    path: '/api/todos',
    summary:
      'Add a todo (priority normal and no project unless given). Send an Idempotency-Key header (a UUID) and the same key when retrying, so a retry after a lost reply adds nothing twice.',
    signedIn: true,
    changes: true,
    body: createTodoValidator,
    idempotent: true,
    responses: {
      200: {
        description:
          'An add with this Idempotency-Key was already made: the todo it created (nothing new is added).',
        schema: oneTodoSchema,
      },
      201: { description: 'The new todo.', schema: oneTodoSchema },
      400: badRequest,
      401: notSignedIn,
      403: badCsrf,
      422: invalid,
      500: serverError,
      503: unavailable,
    },
  },
  'todos.update': {
    method: 'patch',
    path: '/api/todos/{id}',
    summary:
      'Rename, complete, set the priority and/or move a todo; fields left out stay. Send `version` (from the todo you saw) to refuse the change if someone else changed the todo since.',
    signedIn: true,
    changes: true,
    hasId: 'todo',
    body: updateTodoValidator,
    responses: {
      200: { description: 'The changed todo.', schema: oneTodoSchema },
      400: badRequest,
      401: notSignedIn,
      403: badCsrf,
      404: notFound,
      409: {
        description:
          'Sent with a version the todo has moved past: someone else changed it (code E_EDIT_CONFLICT). Nothing was saved; `current` is the todo now.',
        schema: conflictErrorSchema,
      },
      422: invalid,
      500: serverError,
      503: unavailable,
    },
  },
  'todos.move': {
    method: 'post',
    path: '/api/todos/move',
    summary:
      'Move several todos to a project, or to no project (`projectId: null`). Only the project changes. All or nothing: if any id does not exist, none move.',
    signedIn: true,
    changes: true,
    body: moveTodosValidator,
    responses: {
      200: { description: 'The moved todos, newest first.', schema: todosSchema },
      400: badRequest,
      401: notSignedIn,
      403: badCsrf,
      404: {
        description: 'One of the ids is no todo (code E_ROW_NOT_FOUND). Nothing was moved.',
        schema: clientErrorSchema,
      },
      422: invalid,
      500: serverError,
      503: unavailable,
    },
  },
  'todos.destroy': {
    method: 'delete',
    path: '/api/todos/{id}',
    summary: 'Delete a todo',
    signedIn: true,
    changes: true,
    hasId: 'todo',
    responses: {
      204: { description: 'Deleted.' },
      401: notSignedIn,
      403: badCsrf,
      404: notFound,
      500: serverError,
      503: unavailable,
    },
  },
  'projects.index': {
    method: 'get',
    path: '/api/projects',
    summary: 'List projects by title, each with how many todos it has',
    signedIn: true,
    changes: false,
    responses: {
      200: { description: 'The projects.', schema: projectListSchema },
      401: notSignedIn,
      500: serverError,
      503: unavailable,
    },
  },
  'projects.store': {
    method: 'post',
    path: '/api/projects',
    summary: 'Create a project',
    signedIn: true,
    changes: true,
    body: projectValidator,
    responses: {
      201: { description: 'The new project.', schema: oneProjectSchema },
      400: badRequest,
      401: notSignedIn,
      403: badCsrf,
      422: invalid,
      500: serverError,
      503: unavailable,
    },
  },
  'projects.update': {
    method: 'patch',
    path: '/api/projects/{id}',
    summary: 'Rename a project',
    signedIn: true,
    changes: true,
    hasId: 'project',
    body: projectValidator,
    responses: {
      200: { description: 'The renamed project.', schema: oneProjectSchema },
      400: badRequest,
      401: notSignedIn,
      403: badCsrf,
      404: projectNotFound,
      422: invalid,
      500: serverError,
      503: unavailable,
    },
  },
  'projects.destroy': {
    method: 'delete',
    path: '/api/projects/{id}',
    summary: 'Delete a project that has no todos',
    signedIn: true,
    changes: true,
    hasId: 'project',
    responses: {
      204: { description: 'Deleted.' },
      401: notSignedIn,
      403: badCsrf,
      404: projectNotFound,
      409: {
        description:
          'The project still has todos (code E_PROJECT_NOT_EMPTY). Nothing changed; move or delete them first.',
        schema: clientErrorSchema,
      },
      500: serverError,
      503: unavailable,
    },
  },
  'projects.starred': {
    method: 'get',
    path: '/api/stars',
    summary: 'My starred projects, in the order I starred them (the top bar tabs)',
    signedIn: true,
    changes: false,
    responses: {
      200: { description: 'My starred projects.', schema: projectListSchema },
      401: notSignedIn,
      500: serverError,
      503: unavailable,
    },
  },
  'projects.star': {
    method: 'put',
    path: '/api/projects/{id}/star',
    summary: 'Star a project for me; starring it again keeps one star',
    signedIn: true,
    changes: true,
    hasId: 'project',
    responses: {
      204: { description: 'Starred.' },
      401: notSignedIn,
      403: badCsrf,
      404: projectNotFound,
      500: serverError,
      503: unavailable,
    },
  },
  'projects.unstar': {
    method: 'delete',
    path: '/api/projects/{id}/star',
    summary: 'Unstar a project for me; unstarring one I have not starred is fine',
    signedIn: true,
    changes: true,
    hasId: 'project',
    responses: {
      204: { description: 'Not starred.' },
      401: notSignedIn,
      403: badCsrf,
      404: projectNotFound,
      500: serverError,
      503: unavailable,
    },
  },
}
