import type { HttpContext } from '@adonisjs/core/http'
import { profileSettingsValidator } from '#validators/settings'
import { validTimeZone } from '#shared/person'

/** My profile settings: time zone, date order and country, each falling back to my browser's. */
export default class SettingsController {
  async show({ inertia, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    return inertia.render('settings/profile', {
      settings: { timeZone: user.timeZone, dateOrder: user.dateOrder, country: user.country },
    })
  }

  async update({ request, auth, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const settings = await request.validateUsing(profileSettingsValidator)
    user.merge({
      timeZone: validTimeZone(settings.timeZone) ?? null,
      dateOrder: settings.dateOrder || null,
      country: settings.country || null,
    })
    await user.save()
    session.flash('success', 'Settings saved')
    return response.redirect().toRoute('settings.profile')
  }
}
