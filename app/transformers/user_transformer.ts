import type User from '#models/user'
import { BaseTransformer } from '@adonisjs/core/transformers'

/**
 * A person as the app shows them: an account is only an email. The password
 * hash is never part of it.
 */
export default class UserTransformer extends BaseTransformer<User> {
  toObject() {
    return this.pick(this.resource, ['id', 'email'])
  }
}
