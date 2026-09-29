import User from '#models/user'
import { errors as vineErrors } from '@vinejs/vine'
import type { HttpContext } from '@adonisjs/core/http'
import UserTransformer from '#transformers/user_transformer'
import { EMAIL_TAKEN, signupValidator } from '#validators/user'

/**
 * PostgreSQL's code for a unique index violation.
 */
const UNIQUE_VIOLATION = '23505'

export default class NewAccountController {
  /**
   * The Sign up page. It calls `store` through the JSON API.
   */
  async create({ inertia }: HttpContext) {
    return inertia.render('auth/signup', {})
  }

  /**
   * POST /api/signup: create an account and sign in as it.
   */
  async store({ request, response, auth, serialize }: HttpContext) {
    const { email, password } = await request.validateUsing(signupValidator)

    let user: User
    try {
      user = await User.create({ email, password })
    } catch (error) {
      /**
       * Two sign-ups for one email at the same moment both pass the
       * validator's unique check; the table's unique index stops the second.
       */
      if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error
      throw new vineErrors.E_VALIDATION_ERROR([
        { field: 'email', message: EMAIL_TAKEN, rule: 'database.unique' },
      ])
    }

    await auth.use('web').login(user)
    response.status(201)
    return serialize(UserTransformer.transform(user))
  }
}
