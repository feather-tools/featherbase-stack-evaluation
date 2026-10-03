import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { IMPORT_MODES, REVIEW_STEPS } from '#shared/review'
import { COLUMN_TYPES } from '#shared/types'
import { CURRENCIES } from '#shared/currencies'
import { getCountries } from 'libphonenumber-js'

const CURRENCY_CODES = CURRENCIES.map((c) => c.code)
const COUNTRY_CODES = getCountries()

/**
 * The upload: presence and size only. The format is decided from the bytes
 * by the Workbook reader, because the body parser reports .xls and locked
 * workbooks as "cfb" (FRAMEWORK-USAGE.md).
 */
export const uploadValidator = vine.create({
  file: vine.file({ size: '50mb' }),
})
uploadValidator.messagesProvider = new SimpleMessagesProvider({
  'file.required': 'Choose a file to upload.',
  'file.file.size': 'This file is larger than 50 MB.',
})

const columnOverride = vine.object({
  skip: vine.boolean().optional(),
  mapTo: vine
    .union([
      vine.union.if((value) => typeof value === 'number', vine.number().withoutDecimals()),
      vine.union.else(vine.enum(['add', 'skip'] as const)),
    ])
    .optional(),
  mapToName: vine.string().maxLength(100).optional(),
  name: vine.string().trim().minLength(1).maxLength(100).optional(),
  type: vine.enum(COLUMN_TYPES).optional(),
  required: vine.boolean().optional(),
  unique: vine.boolean().optional(),
  key: vine.boolean().optional(),
  linkTableId: vine.number().withoutDecimals().optional(),
  decimalPlaces: vine.number().withoutDecimals().min(0).max(10).optional(),
  currency: vine.enum(CURRENCY_CODES).optional(),
  dateOrder: vine.enum(['dmy', 'mdy', 'ymd'] as const).optional(),
  timeZone: vine.string().maxLength(64).optional(),
  phoneCountry: vine.enum(COUNTRY_CODES).optional(),
  percentReading: vine.enum(['percentages', 'fractions'] as const).optional(),
  timePrecision: vine.enum(['minute', 'second', 'millisecond'] as const).optional(),
  keepAsWritten: vine
    .array(vine.enum(['spaces', 'spellings', 'links', 'phones'] as const))
    .optional(),
})

export const draft = vine.object({
  uploadId: vine.string().uuid(),
  revision: vine.number().withoutDecimals().min(0),
  moduleId: vine.number().withoutDecimals(),
  sheet: vine.string().maxLength(255).optional(),
  headerRow: vine.number().withoutDecimals().min(1).nullable().optional(),
  destination: vine
    .union([
      vine.union.if(
        (value) => vine.helpers.isObject(value) && value.kind === 'existing',
        vine.object({ kind: vine.literal('existing'), tableId: vine.number().withoutDecimals() })
      ),
      vine.union.else(
        vine.object({
          kind: vine.literal('new'),
          moduleId: vine.number().withoutDecimals().optional(),
          name: vine.string().trim().maxLength(100).optional(),
        })
      ),
    ])
    .optional(),
  columns: vine.record(columnOverride).optional(),
  displayColumn: vine.number().withoutDecimals().min(1).optional(),
  mode: vine.enum(IMPORT_MODES).optional(),
  matchColumnId: vine.number().withoutDecimals().optional(),
  browser: vine.object({
    timeZone: vine.string().maxLength(64),
    locale: vine.string().maxLength(35),
  }),
})

export const reviewValidator = vine.create({
  step: vine.enum(REVIEW_STEPS),
  draft,
})

export const startValidator = vine.create({
  draft,
  /** The number of updates, typed to confirm more than 1,000. */
  confirmUpdates: vine.string().trim().maxLength(20).optional(),
})

export const tableSearchValidator = vine.create({ q: vine.string().trim().maxLength(100) })

/** The wizard opened on a file I already have, into a table ("Import into <table>"). */
export const wizardStartValidator = vine.create({
  upload: vine.string().uuid().optional(),
  into: vine.number().withoutDecimals().optional(),
})
