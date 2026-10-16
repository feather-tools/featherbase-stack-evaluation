/**
 * An Actor is a person plus their Bouncer: what deep modules receive so
 * they can ask the same policies the controllers ask (design.md §8).
 * Controllers pass ctx.bouncer; the worker, which has no HTTP context,
 * builds one here.
 */
import { Bouncer } from '@adonisjs/bouncer'
import * as abilities from '#abilities/main'
import { policies } from '#generated/policies'
import User from '#models/user'

export type AppBouncer = Bouncer<User, typeof abilities, typeof policies>
export type Actor = { user: User; bouncer: AppBouncer }

export function actorFor(user: User): Actor {
  return { user, bouncer: new Bouncer(user, abilities, policies) }
}

export async function actorById(userId: number): Promise<Actor> {
  return actorFor(await User.findOrFail(userId))
}
