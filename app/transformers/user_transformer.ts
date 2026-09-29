import type User from '#models/user'
import type { UserJson } from '#contract/schemas'
import { BaseTransformer } from '@adonisjs/core/transformers'

/**
 * A person as the API shows them (the contract's User): an account is only
 * an email. The password hash is never part of it.
 */
export default class UserTransformer extends BaseTransformer<User> {
  toObject(): UserJson {
    return { id: this.resource.id, email: this.resource.email }
  }
}
