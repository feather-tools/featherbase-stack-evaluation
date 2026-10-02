import { usePage } from '@inertiajs/react'
import type { Viewer } from '@shared/display'
import { browserDateOrder, validTimeZone } from '@shared/person'

/** How I see dates and times: my profile settings, else my browser's. */
export function useViewer(): Viewer {
  const { props } = usePage()
  const me = (props as any).me as
    { timeZone: string | null; dateOrder: Viewer['dateOrder'] | null } | undefined
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return {
    timeZone: validTimeZone(me?.timeZone) ?? browserZone ?? 'UTC',
    dateOrder: me?.dateOrder ?? browserDateOrder(navigator.language),
  }
}

export function browserSettings() {
  return {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
    locale: navigator.language || 'en-US',
  }
}
