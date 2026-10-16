// Who may do what (design.md §2.4, §7). One rights function feeds what is offered and what is enforced.
import { and, eq } from 'drizzle-orm'
import { isSupportedCountry } from 'libphonenumber-js/max'
import type { DateOrder, Right } from '../../shared/types'
import type { ReadingDefaults } from '../cells'
import type { Executor } from '../db/client'
import { moduleGrants, tableGrants, tables } from '../db/schema'

export type Actor = {
  id: string
  name: string
  email: string
  isAdmin: boolean
  timeZone?: string | null
  dateOrder?: string | null
  country?: string | null
}

export type Rights = Record<Right, boolean>
const NONE: Rights = { view: false, add: false, edit: false, change_columns: false, own: false }
const ALL: Rights = { view: true, add: true, edit: true, change_columns: true, own: true }

/** The named roles are presets of the rights set (Q1). */
export const PRESETS = {
  viewer: ['view'],
  editor: ['view', 'add', 'edit'],
  owner: ['view', 'add', 'edit', 'change_columns', 'own'],
} satisfies Record<string, Right[]>

export async function rightsOn(db: Executor, actor: Actor, tableId: number): Promise<Rights> {
  const [t] = await db.select({ ownerId: tables.ownerId, trashedAt: tables.trashedAt }).from(tables).where(eq(tables.id, tableId))
  if (!t) return NONE
  if (actor.isAdmin) return ALL
  if (t.trashedAt) return NONE
  if (t.ownerId === actor.id) return ALL
  const [g] = await db.select({ rights: tableGrants.rights }).from(tableGrants)
    .where(and(eq(tableGrants.tableId, tableId), eq(tableGrants.userId, actor.id)))
  if (!g) return NONE
  const r = { ...NONE }
  for (const right of g.rights as Right[]) r[right] = true
  if (r.add || r.edit || r.change_columns || r.own) r.view = true
  return r
}

export async function canCreateTablesIn(db: Executor, actor: Actor, moduleId: number): Promise<boolean> {
  if (actor.isAdmin) return true
  const [g] = await db.select({ can: moduleGrants.canCreateTables }).from(moduleGrants)
    .where(and(eq(moduleGrants.moduleId, moduleId), eq(moduleGrants.userId, actor.id)))
  return Boolean(g?.can)
}

/** Profile settings, else the browser's (time zone header, language), else sensible fallbacks. */
export function readingDefaults(actor: Actor, hints: { timeZone?: string | null; locale?: string | null }): ReadingDefaults {
  const locale = hints.locale?.split(',')[0]?.trim() || 'en-IN'
  // a stored setting the app can't read falls back to the browser's, never to an error (F15)
  const timeZone = validZone(actor.timeZone) || validZone(hints.timeZone) || 'UTC'
  const dateOrder = actor.dateOrder === 'day/month' || actor.dateOrder === 'month/day' ? actor.dateOrder : orderOf(locale)
  const country = validCountry(actor.country) ?? validCountry(regionOf(locale))
  return { timeZone, dateOrder, country }
}

/** Defaults stored with an import, checked the same way before they are used. */
export function storedDefaults(stored: unknown): ReadingDefaults {
  const s = (stored ?? {}) as Partial<ReadingDefaults>
  return {
    timeZone: validZone(s.timeZone) || 'UTC',
    dateOrder: s.dateOrder === 'month/day' ? 'month/day' : 'day/month',
    country: validCountry(s.country),
  }
}

export const validCountry = (c?: string | null) => (c && isSupportedCountry(c) ? c : undefined)
export const isTimeZone = (tz: string) => validZone(tz) === tz

function validZone(tz?: string | null): string | undefined {
  if (!tz) return undefined
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return tz
  } catch {
    return undefined
  }
}

function orderOf(locale: string): DateOrder {
  try {
    const parts = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(new Date(Date.UTC(2026, 0, 15)))
    const types = parts.map((p) => p.type)
    return types.indexOf('month') < types.indexOf('day') ? 'month/day' : 'day/month'
  } catch {
    return 'day/month'
  }
}

function regionOf(locale: string): string | undefined {
  try {
    return new Intl.Locale(locale).maximize().region
  } catch {
    return undefined
  }
}

export { accessPlugin } from './plugin'
