import vine from '@vinejs/vine'

/** A time zone the platform knows ("Asia/Kolkata"), or blank. */
const knownTimeZone = vine.createRule((value, _options, field) => {
  if (typeof value !== 'string' || value === '') return
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
  } catch {
    field.report('Choose a time zone from the list', 'knownTimeZone', field)
  }
})

/** Profile settings; a blank field means "use my browser's". */
export const profileSettingsValidator = vine.create({
  timeZone: vine.string().trim().maxLength(64).use(knownTimeZone()).optional(),
  dateOrder: vine.enum(['', 'dmy', 'mdy', 'ymd'] as const).optional(),
  country: vine
    .string()
    .trim()
    .regex(/^([A-Z]{2})?$/)
    .optional(),
})
