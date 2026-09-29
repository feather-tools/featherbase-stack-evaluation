import type { VineValidator } from '@vinejs/vine'
import type { SchemaTypes } from '@vinejs/vine/types'
import { loginValidator, signupValidator } from '#validators/user'
import {
  clientErrorSchema,
  oneTodoSchema,
  oneUserSchema,
  serverErrorSchema,
  todoListSchema,
  validationErrorSchema,
} from '#contract/schemas'
import { createTodoValidator, listTodosValidator, updateTodoValidator } from '#validators/todo'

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
  method: 'get' | 'post' | 'patch' | 'delete'
  /** OpenAPI path, e.g. /api/todos/{id}. */
  path: string
  summary: string
  /** Whether the operation needs a signed-in session. */
  signedIn: boolean
  /** Whether it changes data, so needs the CSRF token. */
  changes: boolean
  query?: VineValidator<any, any>
  body?: VineValidator<any, any>
  /** Has an {id} path parameter. */
  hasId?: boolean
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
    },
  },
  'todos.store': {
    method: 'post',
    path: '/api/todos',
    summary: 'Add a todo (priority normal unless given)',
    signedIn: true,
    changes: true,
    body: createTodoValidator,
    responses: {
      201: { description: 'The new todo.', schema: oneTodoSchema },
      400: badRequest,
      401: notSignedIn,
      403: badCsrf,
      422: invalid,
      500: serverError,
    },
  },
  'todos.update': {
    method: 'patch',
    path: '/api/todos/{id}',
    summary: 'Rename, complete and/or set the priority of a todo; fields left out stay',
    signedIn: true,
    changes: true,
    hasId: true,
    body: updateTodoValidator,
    responses: {
      200: { description: 'The changed todo.', schema: oneTodoSchema },
      400: badRequest,
      401: notSignedIn,
      403: badCsrf,
      404: notFound,
      422: invalid,
      500: serverError,
    },
  },
  'todos.destroy': {
    method: 'delete',
    path: '/api/todos/{id}',
    summary: 'Delete a todo',
    signedIn: true,
    changes: true,
    hasId: true,
    responses: {
      204: { description: 'Deleted.' },
      401: notSignedIn,
      403: badCsrf,
      404: notFound,
      500: serverError,
    },
  },
}
