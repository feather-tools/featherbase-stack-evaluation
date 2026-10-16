// The app's Imports page, for admins: every import, removed tables included.
import { useQuery } from '@tanstack/react-query'
import { api, unwrap } from '@/lib/api'
import { ImportLines } from './ImportLines'

export function AdminImportsPage() {
  const lines = useQuery({ queryKey: ['admin-imports'], queryFn: () => unwrap(api.admin.imports.get()) })
  if (lines.error) return <p role="alert" className="text-bad">{lines.error.message}</p>
  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold">Imports</h1>
      {lines.data ? <ImportLines lines={lines.data} showTable onChanged={() => lines.refetch()} /> : <p className="text-muted-foreground">Loading…</p>}
    </div>
  )
}
