/* eslint-disable prettier/prettier */
import type { AdonisEndpoint } from '@tuyau/core/types'
import type { Registry } from './schema.d.ts'
import type { ApiDefinition } from './tree.d.ts'

const placeholder: any = {}

const routes = {
  'home': {
    methods: ["GET","HEAD"],
    pattern: '/',
    tokens: [{"old":"/","type":0,"val":"/","end":""}],
    types: placeholder as Registry['home']['types'],
  },
  'all_tasks': {
    methods: ["GET","HEAD"],
    pattern: '/all',
    tokens: [{"old":"/all","type":0,"val":"all","end":""}],
    types: placeholder as Registry['all_tasks']['types'],
  },
  'projects_page': {
    methods: ["GET","HEAD"],
    pattern: '/projects',
    tokens: [{"old":"/projects","type":0,"val":"projects","end":""}],
    types: placeholder as Registry['projects_page']['types'],
  },
  'project_page': {
    methods: ["GET","HEAD"],
    pattern: '/projects/:id',
    tokens: [{"old":"/projects/:id","type":0,"val":"projects","end":""},{"old":"/projects/:id","type":1,"val":"id","end":""}],
    types: placeholder as Registry['project_page']['types'],
  },
  'new_account.create': {
    methods: ["GET","HEAD"],
    pattern: '/signup',
    tokens: [{"old":"/signup","type":0,"val":"signup","end":""}],
    types: placeholder as Registry['new_account.create']['types'],
  },
  'session.create': {
    methods: ["GET","HEAD"],
    pattern: '/login',
    tokens: [{"old":"/login","type":0,"val":"login","end":""}],
    types: placeholder as Registry['session.create']['types'],
  },
  'health_checks.live': {
    methods: ["GET","HEAD"],
    pattern: '/health/live',
    tokens: [{"old":"/health/live","type":0,"val":"health","end":""},{"old":"/health/live","type":0,"val":"live","end":""}],
    types: placeholder as Registry['health_checks.live']['types'],
  },
  'health_checks.ready': {
    methods: ["GET","HEAD"],
    pattern: '/health/ready',
    tokens: [{"old":"/health/ready","type":0,"val":"health","end":""},{"old":"/health/ready","type":0,"val":"ready","end":""}],
    types: placeholder as Registry['health_checks.ready']['types'],
  },
  'api_docs.show': {
    methods: ["GET","HEAD"],
    pattern: '/api/openapi.json',
    tokens: [{"old":"/api/openapi.json","type":0,"val":"api","end":""},{"old":"/api/openapi.json","type":0,"val":"openapi.json","end":""}],
    types: placeholder as Registry['api_docs.show']['types'],
  },
  'new_account.store': {
    methods: ["POST"],
    pattern: '/api/signup',
    tokens: [{"old":"/api/signup","type":0,"val":"api","end":""},{"old":"/api/signup","type":0,"val":"signup","end":""}],
    types: placeholder as Registry['new_account.store']['types'],
  },
  'session.store': {
    methods: ["POST"],
    pattern: '/api/session',
    tokens: [{"old":"/api/session","type":0,"val":"api","end":""},{"old":"/api/session","type":0,"val":"session","end":""}],
    types: placeholder as Registry['session.store']['types'],
  },
  'session.destroy': {
    methods: ["DELETE"],
    pattern: '/api/session',
    tokens: [{"old":"/api/session","type":0,"val":"api","end":""},{"old":"/api/session","type":0,"val":"session","end":""}],
    types: placeholder as Registry['session.destroy']['types'],
  },
  'todos.index': {
    methods: ["GET","HEAD"],
    pattern: '/api/todos',
    tokens: [{"old":"/api/todos","type":0,"val":"api","end":""},{"old":"/api/todos","type":0,"val":"todos","end":""}],
    types: placeholder as Registry['todos.index']['types'],
  },
  'todos.titles_to_fix': {
    methods: ["GET","HEAD"],
    pattern: '/api/todos/titles-to-fix',
    tokens: [{"old":"/api/todos/titles-to-fix","type":0,"val":"api","end":""},{"old":"/api/todos/titles-to-fix","type":0,"val":"todos","end":""},{"old":"/api/todos/titles-to-fix","type":0,"val":"titles-to-fix","end":""}],
    types: placeholder as Registry['todos.titles_to_fix']['types'],
  },
  'todos.store': {
    methods: ["POST"],
    pattern: '/api/todos',
    tokens: [{"old":"/api/todos","type":0,"val":"api","end":""},{"old":"/api/todos","type":0,"val":"todos","end":""}],
    types: placeholder as Registry['todos.store']['types'],
  },
  'todos.move': {
    methods: ["POST"],
    pattern: '/api/todos/move',
    tokens: [{"old":"/api/todos/move","type":0,"val":"api","end":""},{"old":"/api/todos/move","type":0,"val":"todos","end":""},{"old":"/api/todos/move","type":0,"val":"move","end":""}],
    types: placeholder as Registry['todos.move']['types'],
  },
  'todos.update': {
    methods: ["PATCH"],
    pattern: '/api/todos/:id',
    tokens: [{"old":"/api/todos/:id","type":0,"val":"api","end":""},{"old":"/api/todos/:id","type":0,"val":"todos","end":""},{"old":"/api/todos/:id","type":1,"val":"id","end":""}],
    types: placeholder as Registry['todos.update']['types'],
  },
  'todos.destroy': {
    methods: ["DELETE"],
    pattern: '/api/todos/:id',
    tokens: [{"old":"/api/todos/:id","type":0,"val":"api","end":""},{"old":"/api/todos/:id","type":0,"val":"todos","end":""},{"old":"/api/todos/:id","type":1,"val":"id","end":""}],
    types: placeholder as Registry['todos.destroy']['types'],
  },
  'projects.index': {
    methods: ["GET","HEAD"],
    pattern: '/api/projects',
    tokens: [{"old":"/api/projects","type":0,"val":"api","end":""},{"old":"/api/projects","type":0,"val":"projects","end":""}],
    types: placeholder as Registry['projects.index']['types'],
  },
  'projects.store': {
    methods: ["POST"],
    pattern: '/api/projects',
    tokens: [{"old":"/api/projects","type":0,"val":"api","end":""},{"old":"/api/projects","type":0,"val":"projects","end":""}],
    types: placeholder as Registry['projects.store']['types'],
  },
  'projects.update': {
    methods: ["PATCH"],
    pattern: '/api/projects/:id',
    tokens: [{"old":"/api/projects/:id","type":0,"val":"api","end":""},{"old":"/api/projects/:id","type":0,"val":"projects","end":""},{"old":"/api/projects/:id","type":1,"val":"id","end":""}],
    types: placeholder as Registry['projects.update']['types'],
  },
  'projects.destroy': {
    methods: ["DELETE"],
    pattern: '/api/projects/:id',
    tokens: [{"old":"/api/projects/:id","type":0,"val":"api","end":""},{"old":"/api/projects/:id","type":0,"val":"projects","end":""},{"old":"/api/projects/:id","type":1,"val":"id","end":""}],
    types: placeholder as Registry['projects.destroy']['types'],
  },
  'projects.starred': {
    methods: ["GET","HEAD"],
    pattern: '/api/stars',
    tokens: [{"old":"/api/stars","type":0,"val":"api","end":""},{"old":"/api/stars","type":0,"val":"stars","end":""}],
    types: placeholder as Registry['projects.starred']['types'],
  },
  'projects.star': {
    methods: ["PUT"],
    pattern: '/api/projects/:id/star',
    tokens: [{"old":"/api/projects/:id/star","type":0,"val":"api","end":""},{"old":"/api/projects/:id/star","type":0,"val":"projects","end":""},{"old":"/api/projects/:id/star","type":1,"val":"id","end":""},{"old":"/api/projects/:id/star","type":0,"val":"star","end":""}],
    types: placeholder as Registry['projects.star']['types'],
  },
  'projects.unstar': {
    methods: ["DELETE"],
    pattern: '/api/projects/:id/star',
    tokens: [{"old":"/api/projects/:id/star","type":0,"val":"api","end":""},{"old":"/api/projects/:id/star","type":0,"val":"projects","end":""},{"old":"/api/projects/:id/star","type":1,"val":"id","end":""},{"old":"/api/projects/:id/star","type":0,"val":"star","end":""}],
    types: placeholder as Registry['projects.unstar']['types'],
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
