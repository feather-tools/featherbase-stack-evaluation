import User from '#models/user'
import { loginValidator } from '#validators/user'
import type { HttpContext } from '@adonisjs/core/http'
import UserTransformer from '#transformers/user_transformer'

export default class SessionController {
  /**
   * The Sign in page. It calls `store` through the JSON API.
   */
  async create({ inertia }: HttpContext) {
    return inertia.render('auth/login', {})
  }

  /**
   * POST /api/session: sign in. A wrong email or password is the
   * framework's E_INVALID_CREDENTIALS (400), whose message the exception
   * handler words for people.
   */
  async store({ request, auth, serialize }: HttpContext) {
    const { email, password } = await request.validateUsing(loginValidator)
    const user = await User.verifyCredentials(email, password)

    await auth.use('web').login(user)
    return serialize(UserTransformer.transform(user))
  }

  /**
   * DELETE /api/session: sign out.
   */
  async destroy({ auth, response }: HttpContext) {
    await auth.use('web').logout()
    return response.noContent()
  }
}
