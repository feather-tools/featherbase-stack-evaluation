import { useQuery } from '@tanstack/react-query'
import type { Viewer } from '@shared/types'
import { api, unwrap } from './api'

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => unwrap(api.me.get()) })

/** How values are shown to me: my profile settings, else my browser's. */
export function useViewer(): Viewer | undefined {
  const me = useMe().data
  return me ? { timeZone: me.reading.timeZone, dateOrder: me.reading.dateOrder, country: me.reading.country } : undefined
}

export const useModules = () => useQuery({ queryKey: ['modules'], queryFn: () => unwrap(api.modules.get()) })
